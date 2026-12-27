// `ownctx detach [template...]` use case: removes `.ownctx/` tracking metadata and exclude-block
// ownership for selected installed templates while preserving all rendered context files and
// `.ownctx/templates/`.
import pkg from "../../../package.json" with { type: "json" };
import { checkNoConflicts } from "../../core/conflicts.ts";
import {
  readUserOutputs,
  removeUserOutputsForTemplate,
  serializeUserOutputs,
} from "../../core/user-outputs.ts";
import { type ExternalFileEdit, planGitExcludeUpdate } from "../../core/ignore-block.ts";
import { okDocument, type Output, previewOnly, type WriteFlags } from "../../core/output.ts";
import { cleanupEmptyOwnctx, readAllRecords, removeTemplateMetadata } from "../../core/record.ts";
import { effectiveScope } from "../../core/scope.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import { GENERATED_FILE, type InstalledTemplate } from "../../core/schemas/record-schema.ts";
import { openTree, type Tree } from "../../core/tree.ts";
import { collectExcludeRemovalSets } from "../install/install-gitignored.ts";
import { applyPlanDetailed } from "../plan/plan.ts";
import { selectInstalledTemplates } from "../reconcile/reconcile-select.ts";

/** Flags accepted by `ownctx detach [template...]`. */
export interface DetachFlags extends Omit<WriteFlags, "trust"> {
  /** Explicit template IDs to detach. */
  readonly templates?: readonly string[] | undefined;
  /** Detach all installed templates. */
  readonly all?: boolean | undefined;
  /** Target scope (`"project"` or `"user"`). */
  readonly scope?: TargetScope | undefined;
  /** Target user scope. */
  readonly user?: boolean | undefined;
}

interface DetachResult {
  readonly applied: boolean;
  readonly detached: readonly string[];
  readonly remaining: readonly string[];
  readonly deleted: readonly string[];
}

function updateGeneratedForDetach(options: {
  readonly root: string;
  readonly tree: Tree;
  readonly detachedIds: readonly string[];
  readonly remainingCount: number;
  readonly deleted: string[];
}): void {
  const { root, tree, detachedIds, remainingCount, deleted } = options;
  const generated = readUserOutputs(root);
  if (generated.size === 0) {
    if (remainingCount === 0 && tree.read(GENERATED_FILE) !== null) {
      tree.delete(GENERATED_FILE);
      deleted.push(GENERATED_FILE);
    }
    return;
  }
  let nextGenerated = new Map(generated);
  for (const id of detachedIds) {
    nextGenerated = removeUserOutputsForTemplate(nextGenerated, id).next;
  }
  if (remainingCount === 0 || nextGenerated.size === 0) {
    tree.delete(GENERATED_FILE);
    deleted.push(GENERATED_FILE);
    return;
  }
  tree.write(GENERATED_FILE, serializeUserOutputs(nextGenerated));
}

async function planGitignoredExcludeForDetach(options: {
  readonly root: string;
  readonly detachedGitignored: readonly InstalledTemplate[];
  readonly remainingGitignored: readonly InstalledTemplate[];
  readonly tree: Pick<Tree, "read">;
}): Promise<readonly ExternalFileEdit[]> {
  const { root, detachedGitignored, remainingGitignored, tree } = options;
  if (detachedGitignored.length === 0) return [];

  const { removedPaths, remainingPaths } = await collectExcludeRemovalSets({
    root,
    removed: detachedGitignored.map((entry) => ({ entry })),
    remaining: remainingGitignored,
    tree,
  });

  return planGitExcludeUpdate(root, { remove: removedPaths, keep: remainingPaths });
}

function reportNothingToDetach(
  scope: TargetScope,
  remaining: readonly string[],
  flags: DetachFlags,
  out: Output,
): DetachResult {
  out.say("Nothing to detach.");
  out.print(
    okDocument(out, {
      applied: false,
      changes: [],
      ...(flags.diff === true ? { diffs: [] } : {}),
      report: { scope, detached: [], remaining },
    }),
  );
  return { applied: false, detached: [], remaining, deleted: [] };
}

/**
 * Detaches one, several, or all installed templates from `ownctx` tracking while keeping all
 * rendered context files and `.ownctx/templates/` untouched.
 */
export async function detachTemplates(
  root: string,
  flags: DetachFlags,
  out: Output,
): Promise<DetachResult> {
  const onWarn = (message: string) => {
    out.warn([message]);
  };
  const records = readAllRecords(root, pkg.version, { onWarn });
  const scope = effectiveScope({ scope: flags.scope, user: flags.user }, records);
  const selected = await selectInstalledTemplates({
    records,
    templates: flags.templates,
    all: flags.all,
    flags,
    verb: "detach",
  });
  if (selected.length === 0) {
    return reportNothingToDetach(
      scope,
      records.templates.map((entry) => entry.id),
      flags,
      out,
    );
  }

  checkNoConflicts(root, { force: flags.force === true, onWarn });

  const selectedIds = new Set(selected.map((entry) => entry.id));
  const remaining = records.templates.filter((entry) => !selectedIds.has(entry.id));
  const detachedIds = selected.map((entry) => entry.id);
  const remainingIds = remaining.map((entry) => entry.id);

  const tree = await openTree(root);
  const deleted = selected.flatMap((entry) =>
    removeTemplateMetadata(tree, root, entry.id, entry.persistence),
  );
  updateGeneratedForDetach({ root, tree, detachedIds, remainingCount: remaining.length, deleted });

  const externalEdits =
    scope === "user"
      ? []
      : await planGitignoredExcludeForDetach({
          root,
          detachedGitignored: selected.filter((entry) => entry.persistence === "gitignored"),
          remainingGitignored: remaining.filter((entry) => entry.persistence === "gitignored"),
          tree,
        });

  const planResult = await applyPlanDetailed(out, {
    root,
    tree,
    flags,
    externalEdits,
    pruned: deleted,
    report: { scope, detached: detachedIds, remaining: remainingIds, deleted },
  });

  if (planResult.applied && !previewOnly(flags)) {
    cleanupEmptyOwnctx(root, detachedIds, {
      removeConflicts: remaining.length === 0 && flags.force === true,
    });
    out.say(`Detached ${detachedIds.join(", ")}. Rendered context files were kept.`);
  }

  return { applied: planResult.applied, detached: detachedIds, remaining: remainingIds, deleted };
}
