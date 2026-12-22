// What a project's stack holds, without inferring one: the package manager and lockfiles, manifests,
// task runners and their tasks, workspaces, CI files, git hooks, and rulesync's own files; the
// folders a template's variables name are detect-folders.ts's.
import { MISE_FILES, TASKFILES } from "./detect-lists.ts";
import { ciFiles, gitHooks, manifestsOf } from "./detect-named-files.ts";
import { lockfilesIn, type PackageManager, packageManager } from "./detect-package-manager.ts";
import { have, toml, yaml } from "./detect-read.ts";
import { hasRootRule } from "../rulesync/rulesync-detect.ts";
import { runnersOf, type TaskFile, taskFile } from "./detect-runners.ts";
import { type Workspace, workspacesOf } from "./detect-workspaces.ts";

export interface StackReport {
  /** The JS package manager, looking no higher than the git top level. */
  readonly packageManager: PackageManager | null;
  readonly manifests: readonly string[];
  /** Every lockfile found, from the project up to the git top level, relative to the project. */
  readonly lockfiles: readonly string[];
  /** Task runner files, `package.json scripts (…)` first. */
  readonly runners: readonly string[];
  readonly mise: TaskFile | null;
  readonly taskfile: TaskFile | null;
  readonly workspaces: readonly Workspace[];
  readonly ci: readonly string[];
  readonly gitHooks: readonly string[];
  /** `.rulesync/` or `rulesync.jsonc` exists. */
  readonly rulesync: boolean;
  /** `.rulesync/rules/` already holds a root rule, so nothing is imported. */
  readonly rootRule: boolean;
}

/** The stack of the project at `real`, the package manager and lockfiles looked up to `stop`. */
export async function stackReport(real: string, stop: string): Promise<StackReport> {
  const [manager, lockfiles, manifests, runners, mise, taskfile, workspaces] = await Promise.all([
    packageManager(real, stop),
    lockfilesIn(real, stop),
    manifestsOf(real),
    runnersOf(real),
    taskFile(real, MISE_FILES, toml),
    taskFile(real, TASKFILES, yaml),
    workspacesOf(real),
  ]);
  const [ci, hooks, rulesync, rootRule] = await Promise.all([
    ciFiles(real),
    gitHooks(real),
    have(real, [".rulesync", "rulesync.jsonc"]),
    hasRootRule(real),
  ]);
  return {
    packageManager: manager,
    manifests,
    lockfiles,
    runners,
    mise,
    taskfile,
    workspaces,
    ci,
    gitHooks: hooks,
    rulesync: rulesync.length > 0,
    rootRule,
  };
}
