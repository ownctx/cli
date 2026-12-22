// The files the commands list, read, write into a folder, and prune.
import { existsSync, readdirSync, readFileSync, rmdirSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { CliError } from "./output.ts";
import { isInside } from "./schemas/file-entry-schema.ts";
import { lf, posix } from "./text.ts";

/** Refuses `path` when it leaves its folder, with `message`. */
export function checkPathInside(path: string, message: string): void {
  if (!isInside(path)) throw new CliError("PATH_OUTSIDE", `${message}; nothing was written`);
}

/**
 * Every file under `dir` of `root`, relative to `dir`, `/`-separated, sorted; none when `dir` is
 * missing.
 */
export function filesUnder(root: string, dir: string): string[] {
  const full = join(root, dir);
  if (!existsSync(full)) return [];
  return readdirSync(full, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => posix(relative(full, join(entry.parentPath, entry.name))))
    .toSorted();
}

/**
 * Writes `files` (path relative to `dir`, content) into `dir`, each folder made. Every write settles
 * before the first failure is thrown: an in-flight `mkdir -p` would recreate a temporary folder
 * `withTemp` removes.
 */
export async function writeFiles(
  dir: string,
  files: Iterable<readonly [string, string]>,
): Promise<void> {
  const writes = await Promise.allSettled(
    [...files].map(async ([path, content]) => {
      const file = join(dir, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content);
    }),
  );
  const failed = writes.find((write) => write.status === "rejected");
  if (failed !== undefined) throw failed.reason;
}

export const textOf = (root: string, path: string): string | null =>
  existsSync(join(root, path)) ? lf(readFileSync(join(root, path), "utf8")) : null;

/**
 * Deletes the folders the deleted `paths` left empty, walking up toward `root` and stopping before
 * `root`, `stopAt`, or any directory listed in `protectedRoots`.
 */
export function pruneFolders(
  root: string,
  paths: readonly string[],
  options: {
    readonly protectedRoots?: ReadonlySet<string>;
    readonly stopAt?: string;
  } = {},
): void {
  const resolvedRoot = resolve(root);
  const stop = options.stopAt === undefined ? null : resolve(root, options.stopAt);
  const protectedRoots =
    options.protectedRoots === undefined
      ? null
      : new Set([...options.protectedRoots].map((dir) => resolve(dir)));
  for (const path of paths) {
    for (let dir = dirname(path); dir !== "."; dir = dirname(dir)) {
      const full = resolve(root, dir);
      if (full === resolvedRoot || full === stop || protectedRoots?.has(full) === true) break;
      if (!existsSync(full) || readdirSync(full).length > 0) break;
      rmdirSync(full);
    }
  }
}
