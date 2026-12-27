// Multi-template batch upgrade runner and shared upgrade report/reconcile builders.
import { join } from "node:path";
import pkg from "../../../package.json" with { type: "json" };
import {
  clearConflicts,
  type ConflictBatch,
  createConflictBatch,
  stagingDir,
} from "../../core/conflicts.ts";
import type { FileDiff } from "../../core/diff.ts";
import {
  BatchError,
  canceled,
  checkCanConfirm,
  CliError,
  okDocument,
  type Output,
  previewOnly,
} from "../../core/output.ts";
import { findTemplate, readAllRecords } from "../../core/record.ts";
import type { ManagedPolicy } from "../../core/schemas/config-schema.ts";
import type { InstalledTemplate, Persistence } from "../../core/schemas/record-schema.ts";
import type { Change } from "../../core/tree.ts";
import { toTemplateView } from "../install/install-reconcile.ts";
import type { BatchPlanOptions, PlanResult } from "../plan/plan.ts";
import { checkSourceAllowed, pinToSource } from "../templates/templates-policy.ts";
import { upgradeTrust } from "../templates/templates-trust-upgrade.ts";
import { sayPlan } from "./reconcile-review.ts";
import { applyReconcile, type ApplyReconcileOptions } from "./reconcile-run.ts";
import { upgradeTarget } from "./reconcile-target.ts";
import {
  planSingleUpgrade,
  type PlannedUpgrade,
  type UpgradePlanFlags,
} from "./reconcile-upgrade-plan.ts";

interface UpgradeResultItem {
  readonly id: string;
  readonly persistence: Persistence;
  readonly ok: boolean;
  readonly applied: boolean;
  readonly changes?: readonly Change[] | undefined;
  readonly written?: readonly string[] | undefined;
  readonly report?: unknown;
  readonly error?: { readonly code: string; readonly message: string } | undefined;
}

interface BatchState {
  readonly results: UpgradeResultItem[];
  readonly allChanges: Change[];
  readonly allPostWriteCommands: string[];
  readonly allDiffs: FileDiff[];
  readonly allRan: unknown[];
  readonly failed: { readonly id: string; readonly code: string; readonly message: string }[];
  anyApplied: boolean;
  fromOwnctxVersion: string | null;
}

interface BatchContext {
  readonly root: string;
  readonly flags: UpgradePlanFlags;
  readonly out: Output;
  readonly policy: ManagedPolicy;
  readonly conflictBatch: ConflictBatch;
  readonly staging: string;
  readonly batchState: BatchState;
}

/** Formats the dry-run notice when a template version requires a different `ownctx` version. */
export function blockedVersionMessage(
  versions: { readonly target: string; readonly ownctx: string; readonly command: string },
  prefix?: string,
): string {
  const lead = prefix === undefined ? "the template's version" : `${prefix}: template version`;
  return `${lead} ${versions.target} renders with ownctx ${versions.ownctx}; this is ownctx ${pkg.version}: upgrade your global or local ownctx install, or run ${versions.command}; nothing was written`;
}

/** Builds the structured JSON report payload for one upgraded template. */
export function buildUpgradeReport(options: {
  readonly installed: InstalledTemplate;
  readonly upgrading: PlannedUpgrade;
  readonly targetVersions: unknown;
  readonly staging: string;
  readonly trust?: Readonly<Record<string, unknown>> | undefined;
}): Record<string, unknown> {
  const { installed, upgrading, targetVersions, staging, trust } = options;
  const { merged, kept, deleted } = upgrading.plan;
  return {
    id: installed.id,
    persistence: installed.persistence,
    from: upgrading.state.ownctx,
    to: pkg.version,
    template: targetVersions,
    merged,
    conflicts: upgrading.plan.conflicts.map(({ path }) => path),
    kept,
    deleted,
    staging,
    ...trust,
  };
}

/** Builds `applyReconcile` input for one planned template upgrade. */
export function upgradeReconcileInput(options: {
  readonly root: string;
  readonly installed: InstalledTemplate;
  readonly upgrading: PlannedUpgrade;
  readonly flags: UpgradePlanFlags;
  readonly templateDir: string;
  readonly report: unknown;
  readonly batch?: BatchPlanOptions | undefined;
}): ApplyReconcileOptions {
  const { root, installed, upgrading, flags, templateDir, report, batch } = options;
  return {
    root,
    tree: upgrading.tree,
    flags,
    answers: upgrading.answers,
    rulesync: upgrading.rulesync,
    plan: upgrading.plan,
    next: upgrading.next,
    templateId: installed.id,
    persistence: installed.persistence,
    externalEdits: upgrading.externalEdits,
    ...(batch === undefined ? {} : { batch }),
    templateDir,
    scope: upgrading.scope,
    previousBase: upgrading.base,
    previousTargets: upgrading.state.answers.harnesses,
    pruned: [...upgrading.plan.removed, ...upgrading.copies],
    report,
    done: `upgraded ${installed.id} to ownctx ${pkg.version}`,
  };
}

function recordBatchSuccess(options: {
  readonly batchState: BatchState;
  readonly installed: InstalledTemplate;
  readonly upgrading: PlannedUpgrade;
  readonly applied: boolean;
  readonly lastPlan: PlanResult | undefined;
}): void {
  const { batchState, installed, upgrading, applied, lastPlan } = options;
  if (lastPlan !== undefined) {
    batchState.allChanges.push(...lastPlan.changes);
    batchState.allPostWriteCommands.push(...lastPlan.postWriteCommands);
    if (lastPlan.diffs !== undefined) batchState.allDiffs.push(...lastPlan.diffs);
    batchState.allRan.push(...lastPlan.ran);
  }
  if (applied) {
    batchState.anyApplied = true;
    batchState.fromOwnctxVersion ??= upgrading.state.ownctx;
  }
  batchState.results.push({
    id: installed.id,
    persistence: installed.persistence,
    ok: true,
    applied,
    ...(lastPlan === undefined
      ? {}
      : { changes: lastPlan.changes, written: lastPlan.written, report: lastPlan.report }),
  });
}

function recordBatchFailure(options: {
  readonly error: unknown;
  readonly installed: InstalledTemplate;
  readonly stateOwnctx: string;
  readonly upgrading: PlannedUpgrade | undefined;
  readonly targetVersions: unknown;
  readonly ctx: BatchContext;
}): void {
  const { error, installed, stateOwnctx, upgrading, targetVersions, ctx } = options;
  const { batchState, staging } = ctx;
  const code = error instanceof CliError ? error.code : "ERROR";
  const message = error instanceof Error ? error.message : String(error);
  const conflicted = error instanceof CliError && error.code === "CONFLICTS";
  if (conflicted) {
    batchState.anyApplied = true;
    batchState.fromOwnctxVersion ??= stateOwnctx;
    if (upgrading !== undefined) {
      batchState.allChanges.push(
        ...upgrading.tree.listChanges(),
        ...upgrading.externalEdits.map((edit) => ({ kind: edit.kind, path: edit.displayPath })),
      );
    }
  }
  batchState.failed.push({ id: installed.id, code, message });
  batchState.results.push({
    id: installed.id,
    persistence: installed.persistence,
    ok: false,
    applied: conflicted,
    ...(conflicted && upgrading !== undefined
      ? { report: buildUpgradeReport({ installed, upgrading, targetVersions, staging }) }
      : {}),
    error: { code, message },
  });
}

function recordBlockedInBatch(
  installed: InstalledTemplate,
  stateOwnctx: string,
  target: Extract<Awaited<ReturnType<typeof upgradeTarget>>, { template: null }>,
  ctx: BatchContext,
): void {
  if (!previewOnly(ctx.flags)) throw target.refusal;
  ctx.out.say(blockedVersionMessage(target.versions, installed.id));
  ctx.batchState.results.push({
    id: installed.id,
    persistence: installed.persistence,
    ok: true,
    applied: false,
    changes: [],
    written: [],
    report: { from: stateOwnctx, to: pkg.version, template: target.versions },
  });
}

type ResolvedUpgradeTarget = Exclude<Awaited<ReturnType<typeof upgradeTarget>>, { template: null }>;

async function applyOneBatchUpgrade(
  installed: InstalledTemplate,
  upgrading: PlannedUpgrade,
  target: ResolvedUpgradeTarget,
  ctx: BatchContext,
): Promise<void> {
  const { root, flags, out, conflictBatch, staging, batchState } = ctx;
  sayPlan(upgrading.plan, staging, out);
  const { state, answers, rulesync } = upgrading;
  const trust = await upgradeTrust(
    { root, state, next: target.template, answers, rulesync },
    flags,
    out,
  );
  const report = buildUpgradeReport({
    installed,
    upgrading,
    targetVersions: target.versions,
    staging,
    trust,
  });
  let lastPlan: PlanResult | undefined;
  const applied = await applyReconcile(
    out,
    upgradeReconcileInput({
      root,
      installed,
      upgrading,
      flags: previewOnly(flags) ? flags : { ...flags, yes: true },
      templateDir: target.template.dir,
      report,
      batch: {
        skipConflictChecks: true,
        deferPrint: true,
        conflictBatch,
        onResult: (planResult) => {
          lastPlan = planResult;
        },
      },
    }),
  );
  recordBatchSuccess({ batchState, installed, upgrading, applied, lastPlan });
}

async function upgradeOneInBatch(
  installedEntry: InstalledTemplate,
  ctx: BatchContext,
): Promise<void> {
  const { root, flags, out, policy } = ctx;
  const records = readAllRecords(root, pkg.version);
  const installed = findTemplate(records, installedEntry.id) ?? installedEntry;
  const state = toTemplateView(installed, records);
  let upgrading: PlannedUpgrade | undefined;
  let targetVersions: unknown;
  try {
    checkSourceAllowed(pinToSource(installed.record.template, root), policy, root);
    const target = await upgradeTarget(root, installed.record.template, undefined, out);
    targetVersions = target.versions;
    if (target.template === null) {
      recordBlockedInBatch(installed, state.ownctx, target, ctx);
      return;
    }
    await using template = target.template;
    upgrading = await planSingleUpgrade({ root, installed, records, next: template, flags, out });
    await applyOneBatchUpgrade(installed, upgrading, target, ctx);
  } catch (error) {
    recordBatchFailure({
      error,
      installed,
      stateOwnctx: state.ownctx,
      upgrading,
      targetVersions,
      ctx,
    });
  }
}

function summarizeBatchFailure(ctx: BatchContext): BatchError {
  const { batchState, conflictBatch, staging, flags } = ctx;
  const code = batchState.failed.every((entry) => entry.code === "CONFLICTS")
    ? "CONFLICTS"
    : "UPGRADE_PARTIAL_FAILURE";
  const summary = batchState.failed.map((e) => `${e.id} (${e.code}: ${e.message})`).join("; ");
  const hint =
    conflictBatch.staged.length > 0
      ? ` — ask your agent to follow ${join(staging, "PROCEDURE.md")}`
      : "";
  return new BatchError(
    code,
    `upgrade failed for ${summary}${hint}`,
    batchState.results,
    flags.diff === true ? batchState.allDiffs : undefined,
  );
}

/** Upgrades multiple installed templates sequentially, emitting one unified `results[]` envelope. */
export async function upgradeBatch(options: {
  readonly root: string;
  readonly selectedTemplates: readonly InstalledTemplate[];
  readonly flags: UpgradePlanFlags;
  readonly out: Output;
  readonly policy: ManagedPolicy;
}): Promise<string | null> {
  const { root, selectedTemplates, flags, out, policy } = options;
  if (!previewOnly(flags)) {
    checkCanConfirm(flags);
    if (flags.yes !== true) {
      const { confirm } = await import("../../core/prompts.ts");
      const names = selectedTemplates.map((entry) => entry.id).join(", ");
      if (!(await confirm(`Upgrade ${String(selectedTemplates.length)} templates (${names})?`)))
        throw canceled();
    }
    // Clear pre-existing conflicts once before the batch loop so earlier templates' newly staged
    // conflicts are never deleted by later templates in the same batch.
    if (flags.force === true) await clearConflicts(root);
  }

  const ctx: BatchContext = {
    root,
    flags,
    out,
    policy,
    conflictBatch: createConflictBatch(),
    staging: stagingDir(root),
    batchState: {
      results: [],
      allChanges: [],
      allPostWriteCommands: [],
      allDiffs: [],
      allRan: [],
      failed: [],
      anyApplied: false,
      fromOwnctxVersion: null,
    },
  };

  for (const installedEntry of selectedTemplates)
    // oxlint-disable-next-line no-await-in-loop -- sequential per-template upgrades update shared records and bases atomically.
    await upgradeOneInBatch(installedEntry, ctx);

  const { batchState } = ctx;
  if (batchState.failed.length > 0) throw summarizeBatchFailure(ctx);
  out.print(
    okDocument(out, {
      applied: batchState.anyApplied,
      changes: batchState.allChanges,
      postWriteCommands: batchState.allPostWriteCommands,
      ...(flags.diff === true ? { diffs: batchState.allDiffs } : {}),
      ran: batchState.allRan,
      results: batchState.results,
    }),
  );
  return batchState.anyApplied ? (batchState.fromOwnctxVersion ?? pkg.version) : null;
}
