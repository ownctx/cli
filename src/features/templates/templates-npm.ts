// A template from an npm package, fetched by npm's own CLI from the project, so its `.npmrc`, per-scope
// registries, auth, and proxy apply, into a temporary folder (no HTTP client in ownctx), then unpacked
// by ownctx: npm's tarball is a gzipped tar, whose few entry kinds this reads without a library.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import * as v from "valibot";
import { lastLine, run, type RunFailure } from "../../core/process.ts";

/** An npm call that failed, its message npm's reason. */
export class NpmError extends Error {}

const Packed = v.tuple([v.object({ name: v.string(), version: v.string(), filename: v.string() })]);
const Failed = v.object({ error: v.object({ code: v.string(), summary: v.string() }) });

// npm's own reason: its `--json` error, else the last line it printed.
function reasonOf(result: RunFailure): string {
  if (result.reason === "missing") return "npm was not found on PATH";
  if (result.reason === "timeout") return `npm did not answer within ${String(result.timeout)} ms`;
  try {
    const { error } = v.parse(Failed, JSON.parse(result.stdout));
    return `${error.code}: ${error.summary}`;
  } catch {
    const last = lastLine(result.stderr);
    return last === "" ? `npm exited with ${result.reason}` : last;
  }
}

const text = (block: Readonly<Buffer>, start: number, length: number): string => {
  const field = block.subarray(start, start + length);
  const end = field.indexOf(0);
  return field.subarray(0, end < 0 ? length : end).toString("utf8");
};

// The `path` record of a pax extended header, `<length> <key>=<value>\n` records.
function paxPath(data: Readonly<Buffer>): string | undefined {
  for (const record of data.toString("utf8").split("\n")) {
    const match = /^\d+ path=(?<path>.*)$/u.exec(record);
    if (match?.groups?.["path"] !== undefined) return match.groups["path"];
  }
  return undefined;
}

// An entry's size: an octal number; a base-256 field (high bit set) or anything else is refused, since
// a wrong size would misread every header after it.
function sizeOf(header: Readonly<Buffer>): number {
  const field = text(header, 124, 12).trim();
  if (((header[124] ?? 0) & 0x80) !== 0 || !/^[0-7]*$/u.test(field))
    throw new NpmError(`the archive holds a tar header ownctx does not read: size ${field}`);
  return Number.parseInt(field || "0", 8);
}

// Refuses a name that would land outside the folder: absolute, a `..` or empty segment, a backslash.
function partsOf(name: string): string[] {
  const [first = "", ...parts] = name.split("/");
  if (
    first === "" ||
    parts.length === 0 ||
    parts.some((part) => part === ".." || part === "" || part.includes("\\"))
  )
    throw new NpmError(`the archive holds a path ownctx does not unpack: ${name}`);
  return parts;
}

/**
 * Writes the regular files of the gzipped tar `tarball` into `into`, its first path segment dropped;
 * silently skips non-regular entries (folders, links, special types) and refuses paths outside `into`
 * or unreadable size headers.
 */
export const unpack = (tarball: Readonly<Buffer>, into: string): void => {
  unpackTar(gunzipSync(tarball), into);
};

/** `unpack` for a tar that is not gzipped, as `git archive` writes one. */
export function unpackTar(tar: Readonly<Buffer>, into: string): void {
  let offset = 0;
  let long: string | undefined;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const size = sizeOf(header);
    const type = String.fromCodePoint(header[156] ?? 0);
    const data = tar.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === "x" || type === "L") {
      long = type === "x" ? paxPath(data) : text(data, 0, data.length);
      continue;
    }
    const prefix = text(header, 345, 155);
    const name =
      long ?? (prefix === "" ? text(header, 0, 100) : `${prefix}/${text(header, 0, 100)}`);
    long = undefined;
    // Only regular files are unpacked; folders, links, and special entries are silently skipped.
    if (type !== "0" && type !== "\0") continue;
    const path = join(into, ...partsOf(name));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
  }
}

/**
 * The package `pkg` at `range` as npm resolves it from `root`, unpacked under `into`: its folder
 * and its exact version; refuses if npm returns a different package name, or throws an `NpmError`
 * with npm's reason.
 */
export async function fetchPackage(
  root: string,
  pkg: string,
  range: string,
  into: string,
): Promise<{ readonly dir: string; readonly version: string }> {
  // No package script runs: the package is data until it is rendered.
  const args = [
    "pack",
    `${pkg}@${range}`,
    "--json",
    "--ignore-scripts",
    "--pack-destination",
    into,
  ];
  const result = await run("npm", args, { cwd: root });
  if (!result.ok) throw new NpmError(reasonOf(result));
  const [{ name, version, filename }] = v.parse(Packed, JSON.parse(result.stdout));
  if (name !== pkg) throw new NpmError(`npm returned package ${name} instead of ${pkg}`);
  const dir = join(into, "package");
  unpack(readFileSync(join(into, filename)), dir);
  return { dir, version };
}

/**
 * Bounded npm limits for official `@ownctx/*` version lookups: one try of at most 10 s per request
 * (where npm's defaults retry for minutes) with a 30 s process timeout. Explicit third-party sources
 * keep npm's defaults.
 */
export const OFFICIAL_NPM_LIMITS = {
  args: ["--fetch-retries=0", "--fetch-timeout=10000"],
  timeout: 30_000,
};

/**
 * The versions npm lists for the package `name` from `root`, through the project's `.npmrc`; throws an
 * `NpmError` with npm's reason. `limits` adds npm flags and bounds the run, npm's defaults otherwise.
 */
export async function versionsOf(
  root: string,
  name: string,
  limits?: { readonly args: readonly string[]; readonly timeout: number },
): Promise<string[]> {
  const args = ["view", name, "versions", "--json", "--ignore-scripts", ...(limits?.args ?? [])];
  const result = await run("npm", args, {
    cwd: root,
    ...(limits === undefined ? {} : { timeout: limits.timeout }),
  });
  if (!result.ok) throw new NpmError(reasonOf(result));
  // npm prints a lone version as a string.
  const listed = v.parse(v.union([v.string(), v.array(v.string())]), JSON.parse(result.stdout));
  return typeof listed === "string" ? [listed] : listed;
}
