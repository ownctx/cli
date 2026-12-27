// What every level's tests read of a project: its files, the rulesync versions in force, the project
// most tests start from, and whether this machine honors a folder's mode bits. It imports nothing
// from `src/`, so the e2e tests can share it.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { major, minor, minVersion } from "semver";
import pkg from "../../package.json" with { type: "json" };

export const read = (root: string, path: string): string => readFileSync(join(root, path), "utf8");
export const has = (root: string, path: string): boolean => existsSync(join(root, path));

/**
 * Every file under `root` by its `/`-separated path, sorted; `.git` left out but the `gitPaths` named.
 * A symlink counts as the file it points to, a dangling one not at all.
 */
export function filesOf(root: string, gitPaths: readonly string[] = []): string[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => statSync(join(root, path), { throwIfNoEntry: false })?.isFile() === true)
    .map((path) => path.split(sep).join("/"))
    .filter((path) => !/^\.git(?:\/|$)/u.test(path) || gitPaths.includes(path))
    .toSorted();
}

export interface ContentsOptions {
  /** `latin1` keeps every byte, for a tree that may hold binary files; `utf8` by default. */
  readonly encoding?: "utf8" | "latin1";
  /** Paths under `.git/` to keep, e.g. `.git/info/exclude`. */
  readonly gitPaths?: readonly string[];
}

/** Every file of `root` with its content, as `filesOf` lists them: a byte-identical tree compares equal. */
export function contents(root: string, options: ContentsOptions = {}): Record<string, string> {
  const { encoding = "utf8", gitPaths = [] } = options;
  return Object.fromEntries(
    filesOf(root, gitPaths).map((path) => [path, readFileSync(join(root, path), encoding)]),
  );
}

/** `contents` with `.git/info/exclude`, where install writes a gitexclude target's entries. */
export const withExclude = (root: string): Record<string, string> =>
  contents(root, { gitPaths: [".git/info/exclude"] });

/** A rulesync output recorded in `test/fixtures/rulesync/<name>`. */
export const recordedOutput = (name: string): string =>
  readFileSync(new URL(`../fixtures/rulesync/${name}`, import.meta.url), "utf8");

const PINNED_RULESYNC = minVersion(pkg.devDependencies.rulesync) ?? "0.0.0";
/** The tested rulesync major, for the e2e tests, which import no value from `src/`. */
export const TESTED_MAJOR = major(PINNED_RULESYNC);

/**
 * A rulesync version older than the repository's installed one, for a record to hold: the minor before
 * its devDependency's, or the previous major's first release at a pin of x.0.0, which has no older
 * release in its major. Only the install offer reads a recorded major, which these tests never reach.
 */
export function previousRulesyncVersion(): string {
  const pinned = major(PINNED_RULESYNC);
  if (minor(PINNED_RULESYNC) === 0) return `${String(pinned - 1)}.0.0`;
  return `${String(pinned)}.${String(minor(PINNED_RULESYNC) - 1)}.0`;
}

/** A Go project: no harness of its own, so install proposes the defaults. */
export const PROJECT: Readonly<Record<string, string>> = {
  "go.mod": "module example.com/app\n\ngo 1.22\n",
};

// Windows does not apply the mode bits to a folder, and root writes through them.
export const MODE_BITS_HOLD = process.platform !== "win32" && process.getuid?.() !== 0;
