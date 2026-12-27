// Applies a reconcile plan: stages conflicts after confirmation and before any write so a staging
// failure writes nothing, saves `next` as the new merge base, and raises conflict exit 1 only after
// rulesync finishes on the consistent tree.
import type { ExternalFileEdit } from "../../core/ignore-block.ts";
import type { Output, WriteFlags } from "../../core/output.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import type { Answers, Persistence } from "../../core/schemas/record-schema.ts";
import type { Tree } from "../../core/tree.ts";
import type { Rulesync } from "../rulesync/rulesync-install.ts";
import { applyPlan, type BatchPlanOptions, type PlanOptions } from "../plan/plan.ts";
import { conversionOf } from "../../engines/engines.ts";
import { templateManifest } from "../template-render/template-render.ts";
import { type RetiredTargets, rulesyncPostWrite } from "../rulesync/rulesync-plan.ts";
import { checkStaged, stage } from "./reconcile-conflicts.ts";
import type { Plan } from "./reconcile-plan.ts";

export interface ApplyReconcileOptions {
  readonly root: string;
  readonly tree: Tree;
  readonly flags: WriteFlags;
  readonly answers: Answers;
  readonly rulesync: Rulesync | null;
  readonly plan: Plan;
  /** The template's side of this write, stored as the next merge base. */
  readonly next: ReadonlyMap<string, string>;
  /** Owning template ID for `.ownctx/bases/<id>.json` and `.ownctx/generated.json`. */
  readonly templateId?: string | undefined;
  /** Target persistence mode for `templateId` (default `"committed"`). */
  readonly persistence?: Persistence | undefined;
  /** Planned external-to-`Tree` edits (such as `$GIT_COMMON_DIR/info/exclude`). */
  readonly externalEdits?: readonly ExternalFileEdit[] | undefined;
  /** Multi-template batch mode options. */
  readonly batch?: BatchPlanOptions | undefined;
  /** Deleted paths whose folders are removed once empty. */
  readonly pruned: readonly string[];
  /** The command's own data, the `report` field of the JSON document. */
  readonly report: unknown;
  /** What was written, the start of the failure a conflict left raises. */
  readonly done: string;
  /** The command's own step after the yes, before the conflicts are staged and any file is written. */
  readonly before?: PlanOptions["before"];
  readonly retired?: RetiredTargets;
  /** The folder of the template next renders from (determines whether answers convert through rulesync). */
  readonly templateDir: string;
  /** Effective target scope (`"user"` tracks `.ownctx/generated.json` and diff-cleans global outputs). */
  readonly scope?: TargetScope | undefined;
  /** Previous merge base map for reverse-merging dropped user-scope shared configs. */
  readonly previousBase?: ReadonlyMap<string, string> | undefined;
  /** Targets active before this write (used with `previousBase` in user scope). */
  readonly previousTargets?: readonly string[] | undefined;
}

/** Applies the reconciled tree through `out`; returns whether it wrote. */
export function applyReconcile(out: Output, reconciled: ApplyReconcileOptions): Promise<boolean> {
  const { root, answers, plan } = reconciled;
  const staged: string[] = [];
  const conversion = conversionOf(templateManifest(reconciled.templateDir).format, answers);
  const postWrite =
    reconciled.rulesync !== null || conversion !== null
      ? rulesyncPostWrite({
          root,
          tree: reconciled.tree,
          answers,
          rulesync: reconciled.rulesync,
          conversion,
          ...(reconciled.templateId === undefined ? {} : { templateId: reconciled.templateId }),
          templateBase: reconciled.next,
          ...(reconciled.retired === undefined ? {} : { retired: reconciled.retired }),
          ...(reconciled.scope === undefined ? {} : { scope: reconciled.scope }),
          ...(reconciled.previousBase === undefined
            ? {}
            : { previousBase: reconciled.previousBase }),
          ...(reconciled.previousTargets === undefined
            ? {}
            : { previousTargets: reconciled.previousTargets }),
        })
      : undefined;
  return applyPlan(out, {
    root,
    tree: reconciled.tree,
    flags: reconciled.flags,
    report: reconciled.report,
    next: reconciled.next,
    ...(reconciled.templateId === undefined ? {} : { templateId: reconciled.templateId }),
    ...(reconciled.persistence === undefined ? {} : { persistence: reconciled.persistence }),
    ...(reconciled.externalEdits === undefined ? {} : { externalEdits: reconciled.externalEdits }),
    ...(reconciled.batch === undefined ? {} : { batch: reconciled.batch }),
    pruned: reconciled.pruned,
    postWrite,
    before: async () => {
      await reconciled.before?.();
      staged.push(
        ...(await stage({
          root,
          answers,
          conflicts: plan.conflicts,
          out,
          templateId: reconciled.templateId,
          batch: reconciled.batch?.conflictBatch,
        })),
      );
    },
    after: () => {
      checkStaged(reconciled.done, plan.conflicts, staged);
    },
  });
}
