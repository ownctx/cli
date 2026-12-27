// Planning helpers for `ownctx uninstall`: base verification, Rulesync teardown or recomputation,
// and `$GIT_COMMON_DIR/info/exclude` pruning for personal gitignored templates.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { StagedConflict } from "../../core/conflicts.ts";
import type { StoredUserOutputEntry } from "../../core/user-outputs.ts";
import { type ExternalFileEdit, planGitExcludeUpdate } from "../../core/ignore-block.ts";
import { CliError, type Output } from "../../core/output.ts";
import {
  installedToAnswers,
  otherTemplateBases,
  readVerifiedBase,
  removeTemplateMetadata,
} from "../../core/record.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type AllRecords,
  baseFile,
  GENERATED_FILE,
  type InstalledTemplate,
} from "../../core/schemas/record-schema.ts";
import { openTree, type Tree } from "../../core/tree.ts";
import { collectExcludeRemovalSets } from "../install/install-gitignored.ts";
import { toTemplateView } from "../install/install-reconcile.ts";
import type { PostWrite } from "../plan/plan.ts";
import {
  planProjectRulesyncCopies,
  planUserScopeUninstall,
  type UserScopeUninstallPlan,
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
  type VerifiedTemplate,
} from "./uninstall-reverse.ts";

export interface BuiltUninstallPlan {
  readonly tree: Tree;
  readonly staged: readonly StagedConflict[];
  readonly modified: readonly TaggedModified[];
  readonly userScopePlan: UserScopeUninstallPlan;
  readonly externalEdits: readonly ExternalFileEdit[];
  readonly postWrite: PostWrite | null;
  readonly kept: readonly string[];
  readonly warnings: readonly string[];
}

const EMPTY_USER_SCOPE_PLAN: UserScopeUninstallPlan = {
  actions: [],
  kept: [],
  warnings: [],
  nextTracked: new Map<string, StoredUserOutputEntry>(),
};

/** Verifies each selected template's `.ownctx/bases/<id>.json` before any deletion is planned. */
export function verifyInstalledBases(
  root: string,
  selected: readonly InstalledTemplate[],
  force: boolean,
  out: Pick<Output, "warn">,
): VerifiedTemplate[] {
  const verified: VerifiedTemplate[] = [];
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

// Updates `$GIT_COMMON_DIR/info/exclude` for uninstalled gitignored templates, composing cleanly
// with any external Rulesync ignore-block strip targeting the same file in linked worktrees.
async function planGitignoredExcludeForUninstall(options: {
  readonly root: string;
  readonly uninstalledGitignored: readonly VerifiedTemplate[];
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

  return planGitExcludeUpdate(root, {
    remove: removedPaths,
    keep: remainingPaths,
    existingEdits: rulesyncExternalEdits,
  });
}

function collectRemainingState(
  root: string,
  remaining: readonly InstalledTemplate[],
  remainingRulesync: readonly InstalledTemplate[],
) {
  const remainingBases = otherTemplateBases(root, { templates: remaining });
  const remainingRulesyncSources = new Map<string, string>();
  for (const base of otherTemplateBases(root, { templates: remainingRulesync })) {
    for (const [path, text] of base) {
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
  readonly uninstalledRulesync: readonly VerifiedTemplate[];
  readonly remainingRulesync: readonly InstalledTemplate[];
  readonly remainingBases: readonly ReadonlyMap<string, string>[];
  readonly remainingRulesyncSources: ReadonlyMap<string, string>;
}

async function planRulesyncCopiesOrUserScope(
  ctx: RulesyncUninstallContext,
  combinedUninstalledBase: ReadonlyMap<string, string>,
): Promise<{
  readonly userScopePlan: UserScopeUninstallPlan;
  readonly kept: readonly string[];
  readonly warnings: readonly string[];
}> {
  const primary = ctx.uninstalledRulesync[0];
  if (primary === undefined)
    return { userScopePlan: EMPTY_USER_SCOPE_PLAN, kept: [], warnings: [] };
  const primaryView = toTemplateView(primary.entry, ctx.records);
  if (ctx.scope === "user") {
    const userScopePlan = await planUserScopeUninstall({
      root: ctx.root,
      state: primaryView,
      base: combinedUninstalledBase,
      tree: ctx.tree,
      uninstalledIds: ctx.uninstalledRulesync.map((target) => target.entry.id),
      keepFences: ctx.remainingRulesync.length > 0,
    });
    return { userScopePlan, kept: userScopePlan.kept, warnings: userScopePlan.warnings };
  }
  const copies = await planProjectRulesyncCopies({
    root: ctx.root,
    state: primaryView,
    base: combinedUninstalledBase,
    tree: ctx.tree,
    remainingRulesyncSources: ctx.remainingRulesyncSources,
    otherBases: ctx.remainingBases,
  });
  return { userScopePlan: EMPTY_USER_SCOPE_PLAN, kept: copies.kept, warnings: copies.warnings };
}

async function planRulesyncUninstall(ctx: RulesyncUninstallContext): Promise<{
  readonly userScopePlan: UserScopeUninstallPlan;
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
    userScopePlan,
    kept: copyKept,
    warnings: copyWarnings,
  } = await planRulesyncCopiesOrUserScope(ctx, combinedUninstalledBase);
  const kept = [...copyKept];
  const warnings = [...copyWarnings];

  if (ctx.remainingRulesync.length === 0) {
    const rulesyncExternalEdits =
      ctx.scope === "user" ? [] : await stripRulesyncIgnoreBlocks(ctx.root, ctx.tree);
    kept.push(...planRulesyncConfigUninstall(ctx.tree).kept);
    return { userScopePlan, rulesyncExternalEdits, postWrite: null, kept, warnings };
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
    generated: ctx.records.generated ?? "ignore",
    scope: ctx.scope,
  });
  const primaryRemaining = ctx.remainingRulesync[0];
  if (primaryRemaining === undefined) {
    return { userScopePlan, rulesyncExternalEdits: [], postWrite: null, kept, warnings };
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
  return { userScopePlan, rulesyncExternalEdits: [], postWrite: post.postWrite, kept, warnings };
}

/** Builds the complete in-memory uninstall plan (tree edits, Rulesync teardown, exclude edits). */
export async function buildUninstallPlan(options: {
  readonly root: string;
  readonly records: AllRecords;
  readonly targets: readonly VerifiedTemplate[];
  readonly remaining: readonly InstalledTemplate[];
  readonly scope: TargetScope;
  readonly discardEdits: boolean;
}): Promise<BuiltUninstallPlan> {
  const { root, records, targets, remaining, scope, discardEdits } = options;
  const tree = await openTree(root);
  const remainingRulesync = remaining.filter((entry) => entry.record.mode === "rulesync");
  const { remainingBases, remainingRulesyncSources } = collectRemainingState(
    root,
    remaining,
    remainingRulesync,
  );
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
  let userScopePlan: UserScopeUninstallPlan = EMPTY_USER_SCOPE_PLAN;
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
    userScopePlan = rs.userScopePlan;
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
      (scope === "user" && uninstalledRulesync.length > 0 && userScopePlan.nextTracked.size === 0))
  ) {
    tree.delete(GENERATED_FILE);
  }

  const externalEdits =
    scope === "user"
      ? rulesyncExternalEdits
      : await planGitignoredExcludeForUninstall({
          root,
          uninstalledGitignored: targets.filter((t) => t.entry.persistence === "gitignored"),
          remainingGitignored: remaining.filter((entry) => entry.persistence === "gitignored"),
          tree,
          rulesyncExternalEdits,
        });

  return { tree, staged, modified, userScopePlan, externalEdits, postWrite, kept, warnings };
}
