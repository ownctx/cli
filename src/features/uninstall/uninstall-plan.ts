// Planning helpers for `ownctx uninstall`: base verification, Rulesync teardown or recomputation,
// and `$GIT_COMMON_DIR/info/exclude` pruning for personal gitignored templates.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Staged } from "../../core/conflicts.ts";
import type { StoredGeneratedEntry } from "../../core/generated.ts";
import {
  type ExternalFileEdit,
  OWNCTX_IGNORE_MARKERS,
  planGitExcludeStrip,
  planGitExcludeUpsert,
  readGitExclude,
  readIgnoreBlockEntries,
  stripIgnoreBlock,
  upsertIgnoreBlock,
} from "../../core/ignore-block.ts";
import { CliError, type Output } from "../../core/output.ts";
import { installedToAnswers, readVerifiedBase, removeTemplateMetadata } from "../../core/record.ts";
import type { TargetScope } from "../../core/schemas/manifest-schema.ts";
import {
  type AllRecords,
  baseFile,
  GENERATED_FILE,
  type InstalledTemplate,
} from "../../core/schemas/record-schema.ts";
import { openTree, type Tree } from "../../core/tree.ts";
import { collectExcludeRemovalSets, normalizeExcludePattern } from "../init/init-gitignored.ts";
import { toProjectRecordView } from "../init/init-reconcile.ts";
import type { PostWrite } from "../plan/plan.ts";
import {
  planProjectRulesyncCopies,
  planUserRulesyncGlobalUninstall,
  type UserGlobalUninstallPlan,
} from "../rulesync/rulesync-uninstall-copies.ts";
import {
  planRemainingRulesyncPostWrite,
  planRulesyncConfigRecompute,
  planRulesyncConfigUninstall,
  stripRulesyncIgnoreBlocks,
} from "../rulesync/rulesync-uninstall.ts";
import {
  planReverseTargets,
  type TaggedModified,
  type VerifiedTarget,
} from "./uninstall-reverse.ts";

export interface BuiltUninstallPlan {
  readonly tree: Tree;
  readonly staged: readonly Staged[];
  readonly modified: readonly TaggedModified[];
  readonly globalPlan: UserGlobalUninstallPlan;
  readonly externalEdits: readonly ExternalFileEdit[];
  readonly postWrite: PostWrite | null;
  readonly kept: readonly string[];
  readonly warnings: readonly string[];
}

const EMPTY_USER_GLOBAL: UserGlobalUninstallPlan = {
  actions: [],
  kept: [],
  warnings: [],
  nextTracked: new Map<string, StoredGeneratedEntry>(),
};

/** Verifies each selected template's `.ownctx/bases/<id>.json` before any deletion is planned. */
export function verifyTargets(
  root: string,
  selected: readonly InstalledTemplate[],
  force: boolean,
  out: Pick<Output, "warn">,
): VerifiedTarget[] {
  const verified: VerifiedTarget[] = [];
  for (const entry of selected) {
    const result = readVerifiedBase(root, entry.id, entry.record.base);
    if (result.status === "ok") {
      verified.push({ entry, metadataOnly: false, base: result.files });
    } else if (force) {
      out.warn([
        `Warning: ${result.reason ?? `${baseFile(entry.id)} is invalid`}; removing only .ownctx/ metadata for ${entry.id} because --force was passed (project files were left untouched).`,
      ]);
      verified.push({ entry, metadataOnly: true, base: new Map() });
    } else {
      throw new CliError(
        "INVALID_BASE",
        `${result.reason ?? `${baseFile(entry.id)} is invalid`}: ownctx uninstall cannot verify which files belong to ${entry.id}; pass --force to remove only .ownctx/ metadata and leave project files untouched; nothing was written`,
      );
    }
  }
  return verified;
}

function mergeComposedExcludeEdit(
  edits: readonly ExternalFileEdit[],
  index: number,
  keptEntries: readonly string[],
  exclude: { readonly displayPath: string; readonly filePath: string; readonly text: string },
): readonly ExternalFileEdit[] {
  const existing = edits[index];
  const baseText = existing?.after ?? exclude.text;
  const originalBefore = existing?.before ?? exclude.text;
  const after =
    keptEntries.length === 0
      ? stripIgnoreBlock(baseText, OWNCTX_IGNORE_MARKERS).text
      : upsertIgnoreBlock(baseText, keptEntries, OWNCTX_IGNORE_MARKERS);
  const merged = [...edits];
  if (after === originalBefore) merged.splice(index, 1);
  else {
    merged[index] = {
      displayPath: exclude.displayPath,
      filePath: exclude.filePath,
      kind: "update",
      before: originalBefore,
      after,
    };
  }
  return merged;
}

// Updates `$GIT_COMMON_DIR/info/exclude` for uninstalled gitignored templates, composing cleanly
// with any external Rulesync ignore-block strip targeting the same file in linked worktrees.
async function planGitignoredUninstallExclude(options: {
  readonly root: string;
  readonly uninstalledGitignored: readonly VerifiedTarget[];
  readonly remainingGitignored: readonly InstalledTemplate[];
  readonly tree: Pick<Tree, "read">;
  readonly rulesyncExternalEdits: readonly ExternalFileEdit[];
}): Promise<readonly ExternalFileEdit[]> {
  const { root, uninstalledGitignored, remainingGitignored, tree, rulesyncExternalEdits } = options;
  if (uninstalledGitignored.length === 0) return rulesyncExternalEdits;

  const { removedPaths, remainingPaths } = await collectExcludeRemovalSets({
    root,
    removed: uninstalledGitignored.map((target) => ({ entry: target.entry, base: target.base })),
    remaining: remainingGitignored,
    tree,
  });

  const currentExclude = await readGitExclude(root);
  const excludeText = currentExclude?.text ?? null;
  if (currentExclude === null || excludeText === null) return rulesyncExternalEdits;

  const existingIndex = rulesyncExternalEdits.findIndex(
    (edit) => edit.filePath === currentExclude.filePath,
  );
  const baseText =
    existingIndex >= 0 ? (rulesyncExternalEdits[existingIndex]?.after ?? excludeText) : excludeText;
  const existingEntries = readIgnoreBlockEntries(baseText, OWNCTX_IGNORE_MARKERS);
  if (existingEntries.length === 0) return rulesyncExternalEdits;

  const keptEntries = existingEntries.filter((pattern) => {
    const normalized = normalizeExcludePattern(pattern);
    return !removedPaths.has(normalized) || remainingPaths.has(normalized);
  });

  if (existingIndex >= 0) {
    return mergeComposedExcludeEdit(rulesyncExternalEdits, existingIndex, keptEntries, {
      displayPath: currentExclude.displayPath,
      filePath: currentExclude.filePath,
      text: excludeText,
    });
  }
  if (keptEntries.length === 0) {
    const stripped = await planGitExcludeStrip(root);
    return stripped.edit === null
      ? rulesyncExternalEdits
      : [...rulesyncExternalEdits, stripped.edit];
  }
  const edit = await planGitExcludeUpsert(root, keptEntries);
  return edit === null ? rulesyncExternalEdits : [...rulesyncExternalEdits, edit];
}

function collectRemainingState(root: string, remaining: readonly InstalledTemplate[]) {
  const remainingBases: ReadonlyMap<string, string>[] = [];
  const remainingRulesyncSources = new Map<string, string>();
  for (const entry of remaining) {
    const verified = readVerifiedBase(root, entry.id, entry.record.base);
    if (verified.files.size > 0) remainingBases.push(verified.files);
    if (entry.record.mode !== "rulesync") continue;
    for (const [path, text] of verified.files) {
      if (path.startsWith(".rulesync/")) remainingRulesyncSources.set(path, text);
    }
  }
  return { remainingBases, remainingRulesyncSources };
}

interface RulesyncUninstallContext {
  readonly root: string;
  readonly records: AllRecords;
  readonly tree: Tree;
  readonly scope: TargetScope;
  readonly uninstalledRulesync: readonly VerifiedTarget[];
  readonly remainingRulesync: readonly InstalledTemplate[];
  readonly remainingBases: readonly ReadonlyMap<string, string>[];
  readonly remainingRulesyncSources: ReadonlyMap<string, string>;
}

async function planRulesyncCopiesOrGlobal(
  ctx: RulesyncUninstallContext,
  combinedUninstalledBase: ReadonlyMap<string, string>,
): Promise<{
  readonly globalPlan: UserGlobalUninstallPlan;
  readonly kept: readonly string[];
  readonly warnings: readonly string[];
}> {
  const primary = ctx.uninstalledRulesync[0];
  if (primary === undefined) return { globalPlan: EMPTY_USER_GLOBAL, kept: [], warnings: [] };
  const primaryView = toProjectRecordView(primary.entry, ctx.records);
  if (ctx.scope === "user") {
    const globalPlan = await planUserRulesyncGlobalUninstall({
      root: ctx.root,
      state: primaryView,
      base: combinedUninstalledBase,
      tree: ctx.tree,
      uninstalledIds: ctx.uninstalledRulesync.map((target) => target.entry.id),
      keepFences: ctx.remainingRulesync.length > 0,
    });
    return { globalPlan, kept: globalPlan.kept, warnings: globalPlan.warnings };
  }
  const copies = await planProjectRulesyncCopies({
    root: ctx.root,
    state: primaryView,
    base: combinedUninstalledBase,
    tree: ctx.tree,
    remainingRulesyncSources: ctx.remainingRulesyncSources,
    otherBases: ctx.remainingBases,
  });
  return { globalPlan: EMPTY_USER_GLOBAL, kept: copies.kept, warnings: copies.warnings };
}

async function planRulesyncUninstall(ctx: RulesyncUninstallContext): Promise<{
  readonly globalPlan: UserGlobalUninstallPlan;
  readonly rulesyncExternalEdits: readonly ExternalFileEdit[];
  readonly postWrite: PostWrite | null;
  readonly kept: readonly string[];
  readonly warnings: readonly string[];
}> {
  const combinedUninstalledBase = new Map<string, string>();
  for (const target of ctx.uninstalledRulesync) {
    for (const [path, text] of target.base) combinedUninstalledBase.set(path, text);
  }
  const {
    globalPlan,
    kept: copyKept,
    warnings: copyWarnings,
  } = await planRulesyncCopiesOrGlobal(ctx, combinedUninstalledBase);
  const kept = [...copyKept];
  const warnings = [...copyWarnings];

  if (ctx.remainingRulesync.length === 0) {
    const rulesyncExternalEdits =
      ctx.scope === "user" ? [] : await stripRulesyncIgnoreBlocks(ctx.root, ctx.tree);
    kept.push(...planRulesyncConfigUninstall(ctx.tree).kept);
    return { globalPlan, rulesyncExternalEdits, postWrite: null, kept, warnings };
  }

  const remainingTargets = [
    ...new Set(ctx.remainingRulesync.flatMap((entry) => entry.record.harnesses ?? [])),
  ];
  await planRulesyncConfigRecompute({
    root: ctx.root,
    tree: ctx.tree,
    uninstalledBase: combinedUninstalledBase,
    remainingPaths: [...ctx.remainingRulesyncSources.keys()],
    remainingTargets,
    generatedMode: ctx.records.generated ?? "ignore",
    scope: ctx.scope,
  });
  const primaryRemaining = ctx.remainingRulesync[0];
  if (primaryRemaining === undefined) {
    return { globalPlan, rulesyncExternalEdits: [], postWrite: null, kept, warnings };
  }
  const post = await planRemainingRulesyncPostWrite({
    root: ctx.root,
    tree: ctx.tree,
    answers: installedToAnswers(primaryRemaining.record, ctx.records),
    scope: ctx.scope,
    persistence: primaryRemaining.persistence,
    templateId: primaryRemaining.id,
    templateBase: readVerifiedBase(ctx.root, primaryRemaining.id, primaryRemaining.record.base)
      .files,
  });
  warnings.push(...post.warnings);
  return { globalPlan, rulesyncExternalEdits: [], postWrite: post.postWrite, kept, warnings };
}

/** Builds the complete in-memory uninstall plan (tree edits, Rulesync teardown, exclude edits). */
export async function buildUninstallPlan(options: {
  readonly root: string;
  readonly records: AllRecords;
  readonly targets: readonly VerifiedTarget[];
  readonly remaining: readonly InstalledTemplate[];
  readonly scope: TargetScope;
  readonly discardEdits: boolean;
}): Promise<BuiltUninstallPlan> {
  const { root, records, targets, remaining, scope, discardEdits } = options;
  const tree = await openTree(root);
  const { remainingBases, remainingRulesyncSources } = collectRemainingState(root, remaining);
  const remainingRulesync = remaining.filter((entry) => entry.record.mode === "rulesync");
  const { staged, modified, kept } = planReverseTargets({
    root,
    records,
    targets,
    remainingBases,
    hasRemainingRulesync: remainingRulesync.length > 0,
    scope,
    discardEdits,
    tree,
  });

  const warnings: string[] = [];
  let globalPlan: UserGlobalUninstallPlan = EMPTY_USER_GLOBAL;
  let rulesyncExternalEdits: readonly ExternalFileEdit[] = [];
  let postWrite: PostWrite | null = null;

  const uninstalledRulesync = targets.filter(
    (target) => !target.metadataOnly && target.entry.record.mode === "rulesync",
  );
  if (uninstalledRulesync.length > 0) {
    const rs = await planRulesyncUninstall({
      root,
      records,
      tree,
      scope,
      uninstalledRulesync,
      remainingRulesync,
      remainingBases,
      remainingRulesyncSources,
    });
    globalPlan = rs.globalPlan;
    rulesyncExternalEdits = rs.rulesyncExternalEdits;
    postWrite = rs.postWrite;
    kept.push(...rs.kept);
    warnings.push(...rs.warnings);
  }

  for (const target of targets) {
    removeTemplateMetadata(tree, root, target.entry.id, target.entry.persistence);
  }
  const hasGeneratedFile = existsSync(join(root, ...GENERATED_FILE.split("/")));
  if (
    hasGeneratedFile &&
    (remaining.length === 0 ||
      (scope === "user" && uninstalledRulesync.length > 0 && globalPlan.nextTracked.size === 0))
  ) {
    tree.delete(GENERATED_FILE);
  }

  const externalEdits =
    scope === "user"
      ? rulesyncExternalEdits
      : await planGitignoredUninstallExclude({
          root,
          uninstalledGitignored: targets.filter((t) => t.entry.persistence === "gitignored"),
          remainingGitignored: remaining.filter((entry) => entry.persistence === "gitignored"),
          tree,
          rulesyncExternalEdits,
        });

  return { tree, staged, modified, globalPlan, externalEdits, postWrite, kept, warnings };
}
