import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import spawn from "nano-spawn";
import * as v from "valibot";
import type { TestProject } from "vite-plus/test/node";

export interface Installed {
  /** The repository the tarball was packed from. */
  readonly repository: string;
  /** The packed `.tgz`. */
  readonly tarball: string;
  /** The paths `npm pack` put in the tarball, relative to its `package/` folder, `/`-separated. */
  readonly files: readonly string[];
  /** The installed package folder, `<prefix>/node_modules/ownctx`. */
  readonly packageDir: string;
  /** The `ownctx` bin shim npm linked for the installed package. */
  readonly bin: string;
  /** npm's cache, shared with the children so a run downloads a package once. */
  readonly npmCache: string;
}

// `vite-plus/test` re-exports Vitest, so the augmentation targets the module that declares it.
declare module "vitest" {
  export interface ProvidedContext {
    ownctx: Installed;
  }
}

const Packed = v.tuple([
  v.object({ filename: v.string(), files: v.array(v.object({ path: v.string() })) }),
]);

const repository = fileURLToPath(new URL("../../../", import.meta.url));

// Packs the tarball once per run (its `prepack` builds `dist/`) and installs it in a folder outside
// the repository, as a host would get it. `files` keeps the tarball's list as packed.
export default async function setup(
  project: Readonly<Pick<TestProject, "provide">>,
): Promise<() => Promise<void>> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ownctx-e2e-")));
  try {
    return await install(project, root);
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}

async function install(
  project: Readonly<Pick<TestProject, "provide">>,
  root: string,
): Promise<() => Promise<void>> {
  const prefix = join(root, "install");
  await mkdir(prefix);
  const packed = await spawn("npm", ["pack", "--json", "--pack-destination", root], {
    cwd: repository,
  });
  // `prepack` prints the build's report on stdout before npm's JSON.
  const [report] = v.parse(Packed, JSON.parse(packed.stdout.slice(packed.stdout.search(/^\[/mu))));
  const tarball = join(root, report.filename);
  await writeFile(join(prefix, "package.json"), `{ "private": true }\n`);
  await spawn("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", tarball], {
    cwd: prefix,
  });
  const packageDir = join(prefix, "node_modules", "ownctx");
  const npmCache = (await spawn("npm", ["config", "get", "cache"], { cwd: prefix })).stdout.trim();
  const shim = process.platform === "win32" ? "ownctx.cmd" : "ownctx";
  project.provide("ownctx", {
    repository,
    tarball,
    files: report.files.map((file) => file.path.replaceAll("\\", "/")),
    packageDir,
    bin: join(prefix, "node_modules", ".bin", shim),
    npmCache,
  });
  return () => rm(root, { recursive: true, force: true });
}
