// In-process loopback npm registry for offline tests: each `fakeRegistry` call gets an isolated
// URL space, and the `empty` space returns 404 for `@ownctx/*` lookups (see `./env.ts`).
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import spawn from "nano-spawn";
import { rcompare } from "semver";
import * as v from "valibot";
import { createTempTemplate } from "./temp-template.ts";

/** A package to publish: the files of `dir` under `name` at `version`, with the `bin` of its package.json. */
export interface Published {
  readonly name: string;
  readonly version: string;
  readonly dir: string;
}

interface Version {
  readonly name: string;
  readonly version: string;
  readonly bin?: unknown;
  readonly dist: { readonly tarball: string; readonly integrity: string; readonly shasum: string };
}

interface Space {
  readonly versions: ReadonlyMap<string, readonly Version[]>;
  readonly tarballs: ReadonlyMap<string, Buffer>;
}

interface Answer {
  readonly status: number;
  readonly type: string;
  readonly body: string | Buffer;
}

const spaces = new Map<string, Space>([["empty", { versions: new Map(), tarballs: new Map() }]]);
const NOT_FOUND: Answer = {
  status: 404,
  type: "application/json",
  body: JSON.stringify({ error: "Not found" }),
};

// The answer to a GET of `url`: `/<space>/<name>` a packument, `/<space>/-/<file>` a tarball.
function answer(url: string): Answer {
  const [, space = "", ...rest] = url.split("/");
  const path = decodeURIComponent(rest.join("/"));
  const found = spaces.get(space);
  const tarball = path.startsWith("-/") ? found?.tarballs.get(path.slice(2)) : undefined;
  if (tarball !== undefined)
    return { status: 200, type: "application/octet-stream", body: tarball };
  const versions = found?.versions.get(path);
  if (versions === undefined) return NOT_FOUND;
  const [latest] = versions.map((entry) => entry.version).toSorted(rcompare);
  const packument = {
    name: path,
    "dist-tags": { latest },
    versions: Object.fromEntries(versions.map((entry) => [entry.version, entry])),
  };
  return { status: 200, type: "application/json", body: JSON.stringify(packument) };
}

// One server per module instance, whose spaces it serves: each test file re-imports this module. It
// never holds the process open.
let starting: Promise<string> | undefined;

function start(): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const { status, type, body } = answer(req.url ?? "");
      res.writeHead(status, { "content-type": type });
      res.end(body);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      server.unref();
      resolve(`http://127.0.0.1:${String(port)}/`);
    });
  });
}

/** The server's URL, `http://127.0.0.1:<port>/`, started on first use. */
export function registryBase(): Promise<string> {
  starting ??= start();
  return starting;
}

const Packed = v.tuple([v.object({ filename: v.string() })]);
let spaceCount = 0;

async function pack(
  { name, version, dir }: Published,
  index: number,
  work: string,
  url: string,
): Promise<{ readonly version: Version; readonly file: string; readonly tarball: Buffer }> {
  const folder = join(work, String(index));
  await cp(dir, folder, { recursive: true });
  // A `bin` the folder's own package.json declares stays, in the packument too: npx runs a package by
  // the bin its registry lists.
  const own: unknown = await readFile(join(folder, "package.json"), "utf8").then(
    JSON.parse,
    () => ({}),
  );
  const bin = typeof own === "object" && own !== null && "bin" in own ? { bin: own.bin } : {};
  await writeFile(join(folder, "package.json"), JSON.stringify({ name, version, ...bin }));
  const { stdout } = await spawn("npm", ["pack", "--json", "--pack-destination", folder], {
    cwd: folder,
  });
  const [{ filename }] = v.parse(Packed, JSON.parse(stdout));
  const tarball = await readFile(join(folder, filename));
  const file = `${String(index)}-${filename}`;
  const dist = {
    tarball: `${url}-/${file}`,
    integrity: `sha512-${createHash("sha512").update(tarball).digest("base64")}`,
    shasum: createHash("sha1").update(tarball).digest("hex"),
  };
  return { version: { name, version, ...bin, dist }, file, tarball };
}

/** Packs `published` with npm and serves it in a space of its own; `url` is that space's registry. */
export async function fakeRegistry(
  published: readonly Published[],
): Promise<{ readonly url: string } & AsyncDisposable> {
  const base = await registryBase();
  spaceCount += 1;
  const id = `s${String(process.pid)}-${String(spaceCount)}`;
  const url = `${base}${id}/`;
  const work = await mkdtemp(join(tmpdir(), "ownctx-registry-"));
  try {
    const packed = await Promise.all(published.map((entry, i) => pack(entry, i, work, url)));
    const versions = new Map<string, Version[]>();
    for (const { version } of packed)
      versions.set(version.name, [...(versions.get(version.name) ?? []), version]);
    spaces.set(id, {
      versions,
      tarballs: new Map(packed.map(({ file, tarball }) => [file, tarball])),
    });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  return {
    url,
    [Symbol.asyncDispose]: () => {
      spaces.delete(id);
      return Promise.resolve();
    },
  };
}

export interface TemplateRelease {
  readonly name: string;
  readonly version: string;
  readonly files: Readonly<Record<string, string>>;
  readonly manifest?: Readonly<Record<string, unknown>>;
}

/** Writes each template release into a fixture, packs and serves it on `fakeRegistry`, and cleans up the fixtures. */
export async function templateRegistry(
  releases: readonly TemplateRelease[],
): Promise<{ readonly url: string } & AsyncDisposable> {
  const dirs = await Promise.all(
    releases.map(({ files, version, manifest }) =>
      createTempTemplate(files, { version, ...manifest }),
    ),
  );
  try {
    return await fakeRegistry(
      releases.map(({ name, version }, i) => ({ name, version, dir: dirs[i]?.path ?? "" })),
    );
  } finally {
    await Promise.all(dirs.map((dir) => dir.rm()));
  }
}
