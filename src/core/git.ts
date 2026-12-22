// Shared read-only Git queries through `core/process.ts` so callers across core, engines, and
// features share one normalized interface for repo detection, top-level/prefix resolution, git-path
// lookup (including linked worktree common-dir paths), and tracked-file listing.
import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { type Env, run } from "./process.ts";
import { forwardSlashes } from "./text.ts";

const runOpts = (cwd: string, env?: Env) => (env === undefined ? { cwd } : { cwd, env });

/** Whether `root` sits inside a Git working tree or repository. */
export async function inGit(root: string, env?: Env): Promise<boolean> {
  return (await run("git", ["rev-parse", "--git-dir"], runOpts(root, env))).ok;
}

/** The canonical top-level working tree directory containing `root`, or null outside Git. */
export async function gitTopLevel(root: string, env?: Env): Promise<string | null> {
  const result = await run("git", ["rev-parse", "--show-toplevel"], runOpts(root, env));
  const raw = result.ok ? result.stdout.trim() : "";
  if (raw === "") return null;
  try {
    return await realpath(raw);
  } catch {
    return null;
  }
}

/**
 * The path of `root` relative to its Git working tree top level (`""` at repo root, `"sub/"` in a
 * subdirectory), or null outside a Git working tree.
 */
export async function gitPrefix(root: string, env?: Env): Promise<string | null> {
  const result = await run("git", ["rev-parse", "--show-prefix"], runOpts(root, env));
  return result.ok ? result.stdout.trim() : null;
}

/** Whether `root` is the top-level root of a Git working tree (main checkout or linked worktree). */
export async function isGitRepoRoot(root: string, env?: Env): Promise<boolean> {
  return (await gitPrefix(root, env)) === "";
}

/**
 * The resolved absolute filesystem path for Git path `path` (such as `"info/exclude"`), handling
 * both main checkouts and linked Git worktrees where `$GIT_COMMON_DIR` lives outside `root`; null
 * outside Git.
 */
export async function gitPath(root: string, path: string, env?: Env): Promise<string | null> {
  const result = await run("git", ["rev-parse", "--git-path", path], runOpts(root, env));
  const raw = result.ok ? result.stdout.trim() : "";
  return raw === "" ? null : resolve(root, raw);
}

/**
 * Tracked file paths under `root` (`/`-separated, relative to `root`), optionally restricted to
 * `paths`; returns an empty set outside Git or when `paths` is empty.
 */
export async function gitTrackedFiles(
  root: string,
  paths?: readonly string[],
  env?: Env,
): Promise<ReadonlySet<string>> {
  if (paths?.length === 0) return new Set();
  const args = paths === undefined ? ["ls-files", "-z"] : ["ls-files", "-z", "--", ...paths];
  const result = await run("git", args, runOpts(root, env));
  if (!result.ok || result.stdout === "") return new Set();
  return new Set(
    result.stdout
      .split("\0")
      .filter((entry) => entry !== "")
      .map(forwardSlashes),
  );
}
