// Shared write-plan executor: previews Tree and external edits (with `--diff`), confirms and
// flushes writes, records per-template merge bases, and runs optional post-write steps.
import { existsSync, mkdirSync } from "node:fs";
import { checkNoConflicts, clearConflicts, type ConflictBatch } from "../../core/conflicts.ts";
import { type FileDiff, formatDiffBlock, treeDiffs } from "../../core/diff.ts";
import { pruneFolders } from "../../core/files.ts";
import {
  applyExternalFileEdits,
  type ExternalFileEdit,
  externalEditDiffs,
} from "../../core/ignore-block.ts";
import {
  canceled,
  checkCanConfirm,
  okDocument,
  type Output,
  previewOnly,
  type WriteFlags,
} from "../../core/output.ts";
import { writeTemplateBase } from "../../core/record.ts";
import type { Persistence } from "../../core/schemas/record-schema.ts";
import type { Change, Tree } from "../../core/tree.ts";

/**
 * Optional post-write and reporting orchestration (for example, rulesync retirement/generate/gitignore,
 * conversion warnings, and external tool run reporting).
 */
export interface PostWrite {
  /** Warnings emitted before the preview (even when there are no file changes). */
  readonly warnings: () => readonly string[];
  /**
   * Commands shown under `Then runs:` and in `--json`'s `postWriteCommands` field when there are
   * changes; may emit warnings to `out`.
   */
  readonly commands: (
    out: Pick<Output, "warn" | "warnings">,
  ) => Promise<readonly string[]> | readonly string[];
  /** Runs the post-write commands after files are flushed and empty folders pruned. */
  readonly run: (out: Pick<Output, "spin" | "warn" | "wrote">) => Promise<void>;
  /**
   * Returns entries for `--json`'s `ran` field (omitted when empty) and notes them on `out`.
   */
  readonly ran: (out: Pick<Output, "note">) => readonly unknown[];
}

/** Structured per-plan execution result returned by `applyPlanDetailed` and batch callbacks. */
export interface PlanResult {
  readonly applied: boolean;
  readonly changes: readonly Change[];
  readonly postWriteCommands: readonly string[];
  readonly diffs?: readonly FileDiff[] | undefined;
  readonly ran: readonly unknown[];
  readonly written: readonly string[];
  readonly warnings: readonly string[];
  readonly report?: unknown;
}

/** Batch execution options for multi-template runs emitting one unified `results[]` JSON document. */
export interface BatchPlanOptions {
  /**
   * Caller already checked conflicts (and cleared them once under `--force`) before the batch;
   * skips both per-template `checkNoConflicts` and per-template `clearConflicts` so earlier
   * templates' newly staged conflicts are preserved.
   */
  readonly skipConflictChecks?: boolean | undefined;
  /** Skip calling `out.print` per template so the batch caller emits one unified JSON document. */
  readonly deferPrint?: boolean | undefined;
  /** Shared conflict batch accumulator forwarded to `stageConflicts`. */
  readonly conflictBatch?: ConflictBatch | undefined;
  /** Receives the structured per-template result object. */
  readonly onResult?: (result: PlanResult) => void;
}

export interface PlanOptions {
  /** The project the command runs in. */
  readonly root: string;
  readonly tree: Readonly<Tree>;
  readonly flags: WriteFlags;
  /** The command's own data, the `report` field of the JSON document. */
  readonly report?: unknown;
  /**
   * Runs after the yes and before the flush, never on a dry run: a step that must fail before any
   * file is written (init untracks the imported originals there).
   */
  readonly before?: () => Promise<void>;
  /**
   * Deleted paths whose folders are removed once empty, before post-write runs: rulesync fails on a
   * skill folder left without its SKILL.md, even an empty one.
   */
  readonly pruned?: readonly string[];
  /** Optional directory-pruning guard options forwarded to `pruneFolders`. */
  readonly pruneOptions?: Parameters<typeof pruneFolders>[2] | undefined;
  /**
   * Runs after `tree.flush()`, `applyExternalFileEdits()`, and `pruneFolders()`, and before
   * `postWrite.run(out)`. Returns extra written paths included in `out.wrote(...)`.
   */
  readonly afterFlush?: (() => readonly string[]) | undefined;
  /** Runs last, once post-write ran. */
  readonly after?: () => void;
  /**
   * The template's side of the write, by path: next before any merge with the project's edits, stored
   * as the merge base the next command reconciles from (`writeTemplateBase`, requiring `templateId`);
   * none is stored without it.
   */
  readonly next?: ReadonlyMap<string, string>;
  /** Owning template ID for `.ownctx/bases/<id>.json` storage. */
  readonly templateId?: string | undefined;
  /** Target persistence file for `templateId`'s record hash (default `"committed"`). */
  readonly persistence?: Persistence | undefined;
  /** Planned external-to-`Tree` edits (such as `$GIT_COMMON_DIR/info/exclude` in linked worktrees). */
  readonly externalEdits?: readonly ExternalFileEdit[] | undefined;
  /** Extra planned changes outside `Tree` and `externalEdits` (such as user-scope global cleanups). */
  readonly extraChanges?: readonly Change[] | undefined;
  /** Lazy unified diffs for `extraChanges`, evaluated only when `flags.diff === true`. */
  readonly extraDiffs?: (() => readonly FileDiff[]) | undefined;
  /** Custom dry-run completion message (defaults to `"Dry run: nothing was written."`). */
  readonly dryRunMessage?: string | undefined;
  /** Skip calling `out.preview` when the caller already displayed the preview before confirming. */
  readonly skipPreview?: boolean | undefined;
  /** Optional post-write commands, pre-preview warnings, and run reporting (`rulesync-plan.ts`). */
  readonly postWrite?: PostWrite | undefined;
  /** Multi-template batch mode options (hoisted conflict handling and deferred JSON printing). */
  readonly batch?: BatchPlanOptions | undefined;
}

/** A unified diff of each change, between the file on disk and the tree's (plus any external edits). */
export function sayDiffs(
  root: string,
  tree: Readonly<Tree>,
  out: Pick<Output, "diff">,
  externalEdits: readonly ExternalFileEdit[] = [],
): readonly FileDiff[] {
  const diffs = [...treeDiffs(root, tree), ...externalEditDiffs(externalEdits)];
  for (const diff of diffs) out.diff(formatDiffBlock(diff));
  return diffs;
}

function sayPlanDiffs(
  out: Pick<Output, "diff">,
  options: {
    readonly root: string;
    readonly tree: Readonly<Tree>;
    readonly externalEdits: readonly ExternalFileEdit[];
    readonly extraDiffs: readonly FileDiff[];
  },
): readonly FileDiff[] {
  const { root, tree, externalEdits, extraDiffs } = options;
  const diffs = [...sayDiffs(root, tree, out, externalEdits), ...extraDiffs];
  for (const diff of extraDiffs) out.diff(formatDiffBlock(diff));
  return diffs;
}

interface PlanExecutionContext {
  readonly changes: readonly Change[];
  readonly treeChanges: readonly Change[];
  readonly externalEdits: readonly ExternalFileEdit[];
  readonly postWriteCommands: readonly string[];
  readonly writtenBefore: number;
  readonly warningsBefore: number;
}

function buildFinish(
  out: Output,
  options: PlanOptions,
  ctx: PlanExecutionContext,
): (applied: boolean, diffs?: readonly FileDiff[]) => PlanResult {
  const { report, postWrite, batch } = options;
  const { changes, postWriteCommands, writtenBefore, warningsBefore } = ctx;
  return (applied: boolean, diffs?: readonly FileDiff[]): PlanResult => {
    const ran = postWrite?.ran(out) ?? [];
    const result: PlanResult = {
      applied,
      changes,
      postWriteCommands,
      ...(diffs === undefined ? {} : { diffs }),
      ran,
      written: out.written().slice(writtenBefore),
      warnings: out.warnings().slice(warningsBefore),
      ...(report === undefined ? {} : { report }),
    };
    if (batch?.deferPrint !== true) {
      out.print(
        okDocument(out, {
          applied,
          changes,
          postWriteCommands,
          ...(diffs === undefined ? {} : { diffs }),
          ran,
          ...(report === undefined ? {} : { report }),
        }),
      );
    }
    batch?.onResult?.(result);
    return result;
  };
}

async function confirmAndFlush(
  out: Output,
  options: PlanOptions,
  ctx: PlanExecutionContext,
): Promise<void> {
  const { root, tree, flags, postWrite, batch } = options;
  checkCanConfirm(flags);
  if (flags.yes !== true) {
    const { confirm } = await import("../../core/prompts.ts");
    if (!(await confirm("Write these files?"))) throw canceled();
  }
  if (flags.force === true && batch?.skipConflictChecks !== true) await clearConflicts(root);
  // First user-scope init may target a folder that does not exist yet (never created on dry-run).
  if (!existsSync(root)) mkdirSync(root, { recursive: true });
  await options.before?.();
  await tree.flush();
  const wrotePaths = ctx.treeChanges.map((change) => change.path);
  if (ctx.externalEdits.length > 0) {
    wrotePaths.push(...applyExternalFileEdits(ctx.externalEdits));
  }
  pruneFolders(root, options.pruned ?? [], options.pruneOptions);
  if (options.afterFlush !== undefined) {
    wrotePaths.push(...options.afterFlush());
  }
  out.wrote(wrotePaths);
  await postWrite?.run(out);
  options.after?.();
}

async function preparePlanContext(
  out: Output,
  options: PlanOptions,
): Promise<PlanExecutionContext> {
  const { root, tree, flags, postWrite, batch } = options;
  const externalEdits = options.externalEdits ?? [];
  // No write while conflicts are staged, unless --force bypasses them or a batch caller hoisted it.
  if (batch?.skipConflictChecks !== true) {
    checkNoConflicts(root, {
      force: flags.force === true,
      onWarn: (message) => {
        if (!out.warnings().includes(message)) out.warn([message]);
      },
    });
  }
  // In the tree before the preview, so it lists the base and a dry run writes none of it.
  if (options.next !== undefined) {
    if (options.templateId === undefined)
      throw new Error("applyPlan received next without templateId");
    writeTemplateBase(tree, options.templateId, options.next, options.persistence ?? "committed");
  }
  const treeChanges: readonly Change[] = tree.listChanges();
  const externalChanges: readonly Change[] = externalEdits.map((edit) => ({
    kind: edit.kind,
    path: edit.displayPath,
  }));
  const changes: readonly Change[] = [
    ...treeChanges,
    ...externalChanges,
    ...(options.extraChanges ?? []),
  ];
  const postWriteCommands =
    changes.length === 0 || postWrite === undefined ? [] : await postWrite.commands(out);
  // Said before the preview, so before any write; kept for a failure's document too.
  if (postWrite !== undefined) out.warn(postWrite.warnings());

  return {
    changes,
    treeChanges,
    externalEdits,
    postWriteCommands,
    writtenBefore: out.written().length,
    warningsBefore: out.warnings().length,
  };
}

/**
 * Shows the plan (each create, update, and delete, including any external-to-`Tree` edits, extra
 * changes, and post-write commands), then writes it on `--yes` or the developer's yes; `--dry-run`
 * only shows it, and `--diff` shows it with unified diffs (and emits `diffs` under `--json`).
 * Returns the structured `PlanResult`.
 */
export async function applyPlanDetailed(out: Output, options: PlanOptions): Promise<PlanResult> {
  const { root, tree, flags } = options;
  const ctx = await preparePlanContext(out, options);
  const finish = buildFinish(out, options, ctx);

  if (ctx.changes.length === 0) {
    out.say("Nothing to change: all files are up to date.");
    return finish(false, flags.diff === true ? [] : undefined);
  }
  if (options.skipPreview !== true) out.preview(ctx.changes, ctx.postWriteCommands);
  if (previewOnly(flags)) {
    const diffs =
      flags.diff === true
        ? sayPlanDiffs(out, {
            root,
            tree,
            externalEdits: ctx.externalEdits,
            extraDiffs: options.extraDiffs?.() ?? [],
          })
        : undefined;
    out.say(options.dryRunMessage ?? "Dry run: nothing was written.");
    return finish(false, diffs);
  }
  await confirmAndFlush(out, options, ctx);
  return finish(true);
}

/**
 * Applies a plan through `out` and returns whether it wrote.
 */
export async function applyPlan(out: Output, options: PlanOptions): Promise<boolean> {
  return (await applyPlanDetailed(out, options)).applied;
}
