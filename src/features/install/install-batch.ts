// Variadic batch installation: hoists conflict checks and `--force` confirmation once ahead of the
// batch, installs each template sequentially into shared `.ownctx/` and `.rulesync/` state, and
// emits one unified `results[]` JSON document or `BatchError`.
import { join, resolve } from "node:path";
import {
  checkNoConflicts,
  clearConflicts,
  createConflictBatch,
  stagingDir,
} from "../../core/conflicts.ts";
import type { FileDiff } from "../../core/diff.ts";
import {
  BatchError,
  canAsk,
  canceled,
  checkCanConfirm,
  CliError,
  okDocument,
  type Output,
  previewOnly,
} from "../../core/output.ts";
import type { Change } from "../../core/tree.ts";
import type { PlanResult } from "../plan/plan.ts";
import type { InstallTemplateChoice } from "../templates/templates-choice.ts";
import { outsideGit } from "../templates/templates-local.ts";
import { checkSourceAllowed } from "../templates/templates-policy.ts";
import { prepareInstallPreflight, runInstallTemplate } from "./install-template.ts";
import type { InstallFlags } from "./install-questions.ts";
import type { InstallResult } from "./install-run.ts";

interface BatchInstallItem {
  readonly template: string;
  readonly id?: string | undefined;
  readonly ok: boolean;
  readonly applied: boolean;
  readonly initialized?: InstallResult | null | undefined;
  readonly plan?: PlanResult | undefined;
  readonly error?: { readonly code: string; readonly message: string } | undefined;
}

/** Combined outcome of variadic `installTemplates`. */
export interface BatchInstallResult {
  readonly ok: boolean;
  readonly results: readonly BatchInstallItem[];
}

/** Options for variadic `installTemplates`. */
export interface InstallTemplatesOptions {
  readonly root: string;
  readonly templates: readonly string[];
  readonly flags: InstallFlags;
  readonly out: Output;
  readonly settings: InstallTemplateChoice["settings"];
}

interface BatchAccumulator {
  readonly changes: Change[];
  readonly postWriteCommands: string[];
  readonly diffs: FileDiff[];
  readonly ran: unknown[];
  anyApplied: boolean;
}

async function confirmBatchForce(
  root: string,
  templates: readonly string[],
  flags: InstallFlags,
): Promise<void> {
  if (previewOnly(flags)) return;
  checkCanConfirm(flags);
  if (flags.force !== true) return;
  if (flags.yes !== true && canAsk(flags)) {
    const { confirm } = await import("../../core/prompts.ts");
    const names = templates.join(", ");
    if (
      !(await confirm(
        `Install ${String(templates.length)} templates (${names}) and clear existing staged conflicts?`,
      ))
    ) {
      throw canceled();
    }
  }
  await clearConflicts(root);
}

async function runSingleBatchInstall(options: {
  readonly root: string;
  readonly name: string;
  readonly flags: InstallFlags;
  readonly out: Output;
  readonly settings: InstallTemplateChoice["settings"];
  readonly conflictBatch: ReturnType<typeof createConflictBatch>;
  readonly acc: BatchAccumulator;
}): Promise<BatchInstallItem> {
  const { root, name, flags, out, settings, conflictBatch, acc } = options;
  let lastPlan: PlanResult | undefined;
  try {
    const initialized = await runInstallTemplate({
      root,
      flags: { ...flags, template: name },
      out,
      settings,
      change: {
        batch: {
          skipConflictChecks: true,
          deferPrint: true,
          conflictBatch,
          onResult: (plan) => {
            lastPlan = plan;
          },
        },
      },
    });
    if (lastPlan !== undefined) {
      acc.changes.push(...lastPlan.changes);
      acc.postWriteCommands.push(...lastPlan.postWriteCommands);
      if (lastPlan.diffs !== undefined) acc.diffs.push(...lastPlan.diffs);
      acc.ran.push(...lastPlan.ran);
      if (lastPlan.applied) acc.anyApplied = true;
    }
    if (
      initialized?.template.source === "local" &&
      (await outsideGit(resolve(root, initialized.template.path)))
    ) {
      out.warn([
        `${initialized.template.path} is outside a git repository: once its files change, an upgrade has no base to merge from and refuses; keep the folder in a git repository.`,
      ]);
    }
    return {
      template: name,
      id: initialized?.id,
      ok: true,
      applied: initialized !== null,
      initialized,
      plan: lastPlan,
    };
  } catch (error) {
    const code = error instanceof CliError ? error.code : "ERROR";
    const message = error instanceof Error ? error.message : String(error);
    return { template: name, ok: false, applied: false, error: { code, message } };
  }
}

function formatBatchResults(results: readonly BatchInstallItem[]) {
  return results.map((item) => ({
    template: item.template,
    ...(item.id === undefined ? {} : { id: item.id }),
    ok: item.ok,
    applied: item.applied,
    ...(item.plan === undefined
      ? {}
      : {
          changes: item.plan.changes,
          written: item.plan.written,
          ...(item.plan.report === undefined ? {} : { report: item.plan.report }),
        }),
    ...(item.error === undefined ? {} : { error: item.error }),
  }));
}

function formatBatchError(options: {
  readonly root: string;
  readonly results: readonly BatchInstallItem[];
  readonly formattedResults: ReturnType<typeof formatBatchResults>;
  readonly conflictBatch: ReturnType<typeof createConflictBatch>;
  readonly diffs: readonly FileDiff[] | undefined;
}): BatchError {
  const { root, results, formattedResults, conflictBatch, diffs } = options;
  const failed = results.filter((item) => !item.ok && item.error !== undefined);
  const allConflicts =
    failed.length > 0 && failed.every((item) => item.error?.code === "CONFLICTS");
  const code = allConflicts ? "CONFLICTS" : "INSTALL_PARTIAL_FAILURE";
  const summary = failed
    .map(
      (item) => `${item.template} (${item.error?.code ?? "ERROR"}: ${item.error?.message ?? ""})`,
    )
    .join("; ");
  const procedureHint =
    conflictBatch.staged.length > 0
      ? ` — ask your agent to follow ${join(stagingDir(root), "PROCEDURE.md")}`
      : "";
  return new BatchError(
    code,
    `install failed for ${summary}${procedureHint}`,
    formattedResults,
    diffs,
  );
}

/**
 * Installs multiple templates sequentially in one variadic invocation: hoists conflict checks
 * (and `--force` clearing after confirmation) once before the batch, accumulates any conflicts into
 * one `.ownctx/conflicts/PROCEDURE.md`, and emits one unified `results[]` JSON document under
 * `--json` (throwing `BatchError` when any template fails so `fail()` emits `ok: false` and exits 1).
 */
export async function installTemplates(
  options: InstallTemplatesOptions,
): Promise<BatchInstallResult> {
  const { root, templates, flags, out, settings } = options;
  const { policy } = prepareInstallPreflight({ root, flags, out, settings, warnRecords: false });
  for (const name of templates) checkSourceAllowed(name, policy, root);
  checkNoConflicts(root, {
    force: flags.force === true,
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  await confirmBatchForce(root, templates, flags);

  const conflictBatch = createConflictBatch();
  const results: BatchInstallItem[] = [];
  const acc: BatchAccumulator = {
    changes: [],
    postWriteCommands: [],
    diffs: [],
    ran: [],
    anyApplied: false,
  };
  let allOk = true;
  for (const name of templates) {
    // oxlint-disable-next-line no-await-in-loop -- sequential multi-template installs share `.ownctx/record.json` and `.rulesync/` deterministically.
    const item = await runSingleBatchInstall({
      root,
      name,
      flags,
      out,
      settings,
      conflictBatch,
      acc,
    });
    if (!item.ok) allOk = false;
    results.push(item);
  }

  const formattedResults = formatBatchResults(results);
  if (!allOk) {
    throw formatBatchError({
      root,
      results,
      formattedResults,
      conflictBatch,
      diffs: flags.diff === true ? acc.diffs : undefined,
    });
  }

  out.print(
    okDocument(out, {
      applied: acc.anyApplied,
      changes: acc.changes,
      postWriteCommands: acc.postWriteCommands,
      ...(flags.diff === true ? { diffs: acc.diffs } : {}),
      ran: acc.ran,
      results: formattedResults,
    }),
  );
  return { ok: allOk, results };
}
