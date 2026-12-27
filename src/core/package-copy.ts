// Which copy of a package belongs to a project: the
// one Node resolves from the root's package.json, and only when it is the root's own
// `node_modules/<name>` or a workspace root's, never one a parent folder happens to hold.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import * as v from "valibot";
import { isJsonRecord } from "./jsonc.ts";

/**
 * Whether `dir` is a workspace root: it declares workspaces (npm, yarn, pnpm), and its members share its
 * node_modules and its lockfile.
 */
export function workspaceRoot(dir: string): boolean {
  if (existsSync(join(dir, "pnpm-workspace.yaml"))) return true;
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    return isJsonRecord(manifest) && manifest["workspaces"] !== undefined;
  } catch {
    return false;
  }
}

/** The nearest workspace root holding `root`, itself included, else `root`; both real paths. */
export function workspaceOf(root: string): string {
  const real = realpathSync(root);
  for (let dir = real; ; dir = dirname(dir)) {
    if (workspaceRoot(dir)) return dir;
    if (dirname(dir) === dir) return real;
  }
}

// Node's resolution walks every parent folder's node_modules: a copy is the project's only when it is
// the root's own `node_modules/<name>` or a workspace root's, linked there or not (pnpm, `npm link`).
// Returns that folder, relative to the root and `/`-separated, else null.
function ownedBy(name: string, root: string, found: string): string | null {
  const copy = realpathSync(dirname(found));
  const real = realpathSync(root);
  for (let dir = real; ; dir = dirname(dir)) {
    const linked = join(dir, "node_modules", name);
    if ((dir === real || workspaceRoot(dir)) && existsSync(linked) && realpathSync(linked) === copy)
      return relative(real, linked).replaceAll(sep, "/");
    if (dirname(dir) === dir) return null;
  }
}

// The package.json of the package Node resolves from the root's package.json; a package whose `exports`
// has no `./package.json` cannot be reached by `require.resolve`, `findPackageJSON` can.
function resolvedFrom(name: string, root: string): string | undefined {
  try {
    return findPackageJSON(name, pathToFileURL(join(root, "package.json")));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ERR_MODULE_NOT_FOUND")
      return undefined;
    throw error;
  }
}

/** A project's own copy of a package. */
export interface PackageCopy {
  /** The copy's package.json. */
  readonly manifest: string;
  /** The copy's folder, relative to the root and `/`-separated (`node_modules/<name>`). */
  readonly where: string;
  /** The copy's real folder, to compare with another copy's. */
  readonly folder: string;
}

/** The copy of `name` that belongs to the project at `root`, else null. */
export function projectCopy(name: string, root: string): PackageCopy | null {
  const manifest = resolvedFrom(name, root);
  if (manifest === undefined) return null;
  const where = ownedBy(name, root, manifest);
  return where === null ? null : { manifest, where, folder: realpathSync(dirname(manifest)) };
}

/** Whether the root's package.json names `name` among its dependencies or devDependencies. */
export function declares(name: string, root: string): boolean {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    if (!isJsonRecord(manifest)) return false;
    return ["dependencies", "devDependencies"].some((field) => {
      const deps = manifest[field];
      return isJsonRecord(deps) && Object.hasOwn(deps, name);
    });
  } catch {
    return false;
  }
}

const MANIFEST = v.object({
  version: v.string(),
  bin: v.union([v.string(), v.record(v.string(), v.string())]),
});

/** What a copy's package.json says of its version and its `name` bin. */
export interface CopyBin {
  readonly version: string;
  /** The bin's file, absolute; undefined when the copy has no bin named `name`. */
  readonly file: string | undefined;
}

/** Reads `copy`'s version and bin; throws on a package.json that is not JSON or lacks either. */
export function readCopy(name: string, copy: PackageCopy): CopyBin {
  const { version, bin } = v.parse(MANIFEST, JSON.parse(readFileSync(copy.manifest, "utf8")));
  const entry = typeof bin === "string" ? bin : bin[name];
  return { version, file: entry === undefined ? undefined : join(dirname(copy.manifest), entry) };
}
