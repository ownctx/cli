// Exclude-block planning and non-destructive Git next-step formatting for `ownctx persist`.
import { gitTrackedFiles } from "../../core/git.ts";
import {
  type ExternalFileEdit,
  OWNCTX_IGNORE_MARKERS,
  planGitExcludeStrip,
  planGitExcludeUpsert,
  readGitExclude,
  readIgnoreBlockEntries,
} from "../../core/ignore-block.ts";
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
  GITIGNORED_WARNINGS,
  normalizeExcludePattern,
  templateOwnedPaths,
  type TemplateOwnedPaths,
  toExcludePattern,
} from "../init/init-gitignored.ts";
import { RULESYNC_CONFIG_FILE, RULESYNC_LOCAL_CONFIG } from "../rulesync/rulesync-plan.ts";

const PLAIN_SHELL_ARG = /^[A-Za-z0-9_@./:+-]+$/u;
const shellQuote = (value: string): string =>
  PLAIN_SHELL_ARG.test(value) ? value : `'${value.replaceAll("'", String.raw`'\''`)}'`;

const formatGitCommand = (subcommand: string, paths: readonly string[]): string =>
  `git ${subcommand} ${[...new Set(paths)].toSorted(byCodePoint).map(shellQuote).join(" ")}`;

async function collectOwnedMaps(options: {
  readonly root: string;
  readonly selected: readonly InstalledTemplate[];
  readonly localTemplates: Readonly<Record<string, InstalledTemplateRecord>>;
  readonly tree: Pick<Tree, "read">;
}) {
  const { root, selected, localTemplates, tree } = options;
  const remainingLocalEntries = Object.entries(localTemplates).map(([id, record]) => ({
    id,
    persistence: "gitignored" as const,
    record,
  }));
  const [selectedList, remainingList] = await Promise.all([
    Promise.all(selected.map((entry) => templateOwnedPaths(root, entry, tree))),
    Promise.all(remainingLocalEntries.map((entry) => templateOwnedPaths(root, entry, tree))),
  ]);

  const selectedOwned = new Map<string, TemplateOwnedPaths>();
  for (const [index, entry] of selected.entries()) {
    const owned = selectedList[index];
    if (owned !== undefined) selectedOwned.set(entry.id, owned);
  }

  const remainingLocalHasRulesync = remainingLocalEntries.some(
    (entry) => entry.record.mode === "rulesync",
  );
  const remainingLocalPaths = new Set<string>();
  if (remainingLocalEntries.length > 0) {
    remainingLocalPaths.add(RECORD_LOCAL_FILE);
    for (const owned of remainingList) {
      for (const path of owned.all) remainingLocalPaths.add(path);
    }
    if (remainingLocalHasRulesync) {
      remainingLocalPaths.add(RULESYNC_CONFIG_FILE);
      remainingLocalPaths.add(RULESYNC_LOCAL_CONFIG);
    }
  }
  return { selectedOwned, remainingLocalEntries, remainingLocalHasRulesync, remainingLocalPaths };
}

function collectSelectedPaths(
  selectedOwned: ReadonlyMap<string, TemplateOwnedPaths>,
  initial: readonly string[] = [],
): Set<string> {
  const paths = new Set<string>(initial);
  for (const owned of selectedOwned.values()) {
    for (const path of [...owned.metadata, ...owned.rendered, ...owned.generated]) paths.add(path);
  }
  return paths;
}

async function planPromoteExclude(options: {
  readonly root: string;
  readonly selectedOwned: ReadonlyMap<string, TemplateOwnedPaths>;
  readonly existingExcludeEntries: readonly string[];
  readonly remainingLocalEntries: readonly InstalledTemplate[];
  readonly remainingLocalHasRulesync: boolean;
  readonly remainingLocalPaths: ReadonlySet<string>;
}): Promise<readonly ExternalFileEdit[]> {
  const {
    root,
    selectedOwned,
    existingExcludeEntries,
    remainingLocalEntries,
    remainingLocalHasRulesync,
    remainingLocalPaths,
  } = options;
  const promotedPaths = collectSelectedPaths(selectedOwned);
  if (remainingLocalEntries.length === 0) promotedPaths.add(RECORD_LOCAL_FILE);
  if (!remainingLocalHasRulesync) {
    promotedPaths.add(RULESYNC_CONFIG_FILE);
    promotedPaths.add(RULESYNC_LOCAL_CONFIG);
  }
  const keptEntries = existingExcludeEntries.filter((pattern) => {
    const normalized = normalizeExcludePattern(pattern);
    return !promotedPaths.has(normalized) || remainingLocalPaths.has(normalized);
  });
  const nextPatterns = [
    ...keptEntries,
    ...[...remainingLocalPaths].map((path) => toExcludePattern(path)),
  ];
  if (nextPatterns.length === 0) {
    const stripped = await planGitExcludeStrip(root);
    return stripped.edit === null ? [] : [stripped.edit];
  }
  const edit = await planGitExcludeUpsert(root, nextPatterns);
  return edit === null ? [] : [edit];
}

/** Plans `$GIT_COMMON_DIR/info/exclude` edits for `ownctx persist` and returns owned path maps. */
export async function planPersistExclude(options: {
  readonly root: string;
  readonly target: Persistence;
  readonly selected: readonly InstalledTemplate[];
  readonly localTemplates: Readonly<Record<string, InstalledTemplateRecord>>;
  readonly tree: Pick<Tree, "read">;
  readonly out: Pick<Output, "warn">;
}): Promise<{
  readonly selectedOwned: ReadonlyMap<string, TemplateOwnedPaths>;
  readonly externalEdits: readonly ExternalFileEdit[];
}> {
  const { root, target, selected, localTemplates, tree, out } = options;
  const { selectedOwned, remainingLocalEntries, remainingLocalHasRulesync, remainingLocalPaths } =
    await collectOwnedMaps({ root, selected, localTemplates, tree });

  const currentExclude = await readGitExclude(root);
  const excludeText = currentExclude?.text ?? null;
  const existingExcludeEntries =
    excludeText === null ? [] : readIgnoreBlockEntries(excludeText, OWNCTX_IGNORE_MARKERS);

  if (target === "committed") {
    const externalEdits = await planPromoteExclude({
      root,
      selectedOwned,
      existingExcludeEntries,
      remainingLocalEntries,
      remainingLocalHasRulesync,
      remainingLocalPaths,
    });
    return { selectedOwned, externalEdits };
  }

  const demotedPaths = collectSelectedPaths(selectedOwned, [RECORD_LOCAL_FILE]);
  if (selected.some((entry) => entry.record.mode === "rulesync")) {
    demotedPaths.add(RULESYNC_CONFIG_FILE);
    demotedPaths.add(RULESYNC_LOCAL_CONFIG);
  }
  const nextPatterns = [
    ...existingExcludeEntries,
    ...[...demotedPaths].map((path) => toExcludePattern(path)),
  ];
  const edit = await planGitExcludeUpsert(root, nextPatterns);
  out.warn(GITIGNORED_WARNINGS);
  return { selectedOwned, externalEdits: edit === null ? [] : [edit] };
}

/** Builds explicit, non-destructive `git add` / `git rm --cached` next-step commands. */
export async function buildPersistNextSteps(options: {
  readonly root: string;
  readonly target: Persistence;
  readonly selected: readonly InstalledTemplate[];
  readonly selectedOwned: ReadonlyMap<string, TemplateOwnedPaths>;
  readonly committedTemplates: Readonly<Record<string, InstalledTemplateRecord>>;
}): Promise<readonly string[]> {
  const { root, target, selected, selectedOwned, committedTemplates } = options;
  if (target === "committed") {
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
