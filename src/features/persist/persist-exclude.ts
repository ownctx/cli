// Exclude-block planning and non-destructive Git next-step formatting for `ownctx persist`.
import { gitTrackedFiles } from "../../core/git.ts";
import { type ExternalFileEdit, planGitExcludeUpdate } from "../../core/ignore-block.ts";
import type { Output } from "../../core/output.ts";
import {
  baseFile,
  type InstalledTemplate,
  type InstalledTemplateRecord,
  type Persistence,
  RECORD_FILE,
  RECORD_LOCAL_FILE,
} from "../../core/schemas/record-schema.ts";
import { byCodePoint } from "../../core/text.ts";
import type { Tree } from "../../core/tree.ts";
import {
  collectExcludeRemovalSets,
  GITIGNORED_WARNINGS,
  type TemplateOwnedPaths,
} from "../install/install-gitignored.ts";
import { RULESYNC_CONFIG_FILE, RULESYNC_LOCAL_CONFIG_FILE } from "../rulesync/rulesync-plan.ts";

const PLAIN_SHELL_ARG = /^[A-Za-z0-9_@./:+-]+$/u;
const shellQuote = (value: string): string =>
  PLAIN_SHELL_ARG.test(value) ? value : `'${value.replaceAll("'", String.raw`'\''`)}'`;

const formatGitCommand = (subcommand: string, paths: readonly string[]): string =>
  `git ${subcommand} ${[...new Set(paths)].toSorted(byCodePoint).map(shellQuote).join(" ")}`;

/** Plans `$GIT_COMMON_DIR/info/exclude` edits for `ownctx persist` and returns owned path maps. */
export async function planGitignoredExcludeForPersist(options: {
  readonly root: string;
  readonly persistence: Persistence;
  readonly selected: readonly InstalledTemplate[];
  readonly gitignoredTemplates: Readonly<Record<string, InstalledTemplateRecord>>;
  readonly tree: Pick<Tree, "read">;
  readonly out: Pick<Output, "warn">;
}): Promise<{
  readonly selectedOwned: ReadonlyMap<string, TemplateOwnedPaths>;
  readonly externalEdits: readonly ExternalFileEdit[];
}> {
  const { root, persistence, selected, gitignoredTemplates, tree, out } = options;
  const remainingGitignored = Object.entries(gitignoredTemplates).map(([id, record]) => ({
    id,
    persistence: "gitignored" as const,
    record,
  }));
  const {
    removedOwned: selectedOwned,
    removedPaths,
    remainingPaths,
  } = await collectExcludeRemovalSets({
    root,
    removed: selected.map((entry) => ({ entry })),
    remaining: persistence === "committed" ? remainingGitignored : [],
    tree,
  });

  if (persistence === "committed") {
    const externalEdits = await planGitExcludeUpdate(root, {
      remove: removedPaths,
      keep: remainingPaths,
      add: remainingPaths,
    });
    return { selectedOwned, externalEdits };
  }

  const demotedPaths = new Set<string>([RECORD_LOCAL_FILE]);
  for (const owned of selectedOwned.values()) {
    for (const path of owned.all) demotedPaths.add(path);
  }
  if (selected.some((entry) => entry.record.mode === "rulesync")) {
    demotedPaths.add(RULESYNC_CONFIG_FILE);
    demotedPaths.add(RULESYNC_LOCAL_CONFIG_FILE);
  }
  const externalEdits = await planGitExcludeUpdate(root, { add: demotedPaths });
  out.warn(GITIGNORED_WARNINGS);
  return { selectedOwned, externalEdits };
}

/** Builds explicit, non-destructive `git add` / `git rm --cached` next-step commands. */
export async function buildPersistNextSteps(options: {
  readonly root: string;
  readonly persistence: Persistence;
  readonly selected: readonly InstalledTemplate[];
  readonly selectedOwned: ReadonlyMap<string, TemplateOwnedPaths>;
  readonly committedTemplates: Readonly<Record<string, InstalledTemplateRecord>>;
}): Promise<readonly string[]> {
  const { root, persistence, selected, selectedOwned, committedTemplates } = options;
  if (persistence === "committed") {
    const addPaths: string[] = [RECORD_FILE];
    if (selected.some((entry) => entry.record.mode === "rulesync")) {
      addPaths.push(RULESYNC_CONFIG_FILE);
    }
    for (const owned of selectedOwned.values()) {
      addPaths.push(...owned.metadata, ...owned.rendered);
    }
    return [formatGitCommand("add", addPaths)];
  }

  const tracked = await gitTrackedFiles(root);
  const candidateUntrack: string[] = [];
  const committedEmpty = Object.keys(committedTemplates).length === 0;
  if (committedEmpty) candidateUntrack.push(RECORD_FILE);
  if (selected.some((entry) => entry.record.mode === "rulesync")) {
    candidateUntrack.push(RULESYNC_CONFIG_FILE);
  }
  for (const [id, owned] of selectedOwned) {
    candidateUntrack.push(baseFile(id), ...owned.setupFiles, ...owned.rendered);
  }
  const trackedToUntrack = candidateUntrack.filter((path) => tracked.has(path));
  const untrackList = trackedToUntrack.length > 0 ? trackedToUntrack : candidateUntrack;
  const nextSteps: string[] = [];
  if (untrackList.length > 0) nextSteps.push(formatGitCommand("rm --cached", untrackList));
  if (!committedEmpty) nextSteps.push(formatGitCommand("add", [RECORD_FILE]));
  return nextSteps;
}
