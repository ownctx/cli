// `ownctx uninstall [template...]` use case: safe-by-default multi-template uninstall across
// project and user scopes. Verifies `.ownctx/bases/<id>.json`, preserves user and sibling shared
// JSONC entries, and stages modified template files in `.ownctx/conflicts/` unless `--discard-edits`/`--force`.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import pkg from "../../../package.json" with { type: "json" };
import {
  checkNoConflicts,
  clearConflicts,
  type Staged,
  stageConflicts,
  stagingDir,
} from "../../core/conflicts.ts";
import { buildDiffs, type FileDiff, formatDiffBlock } from "../../core/diff.ts";
import { pruneFolders } from "../../core/files.ts";
import {
  applyGlobalCleanPlan,
  type GlobalCleanPlan,
  isProtectedUserRoot,
} from "../../core/generated-clean.ts";
import { writeGenerated } from "../../core/generated.ts";
import { applyExternalFileEdits, type ExternalFileEdit } from "../../core/ignore-block.ts";
import {
  canAsk,
  canceled,
  checkCanConfirm,
  CliError,
  okDocument,
  type Output,
  previewOnly,
  type WriteFlags,
} from "../../core/output.ts";
import { cleanupEmptyOwnctx, readAllRecords } from "../../core/record.ts";
import { effectiveScope } from "../../core/scope.ts";
import type { TargetScope } from "../../core/schemas/manifest-schema.ts";
import {
  type AllRecords,
  GENERATED_FILE,
  type InstalledTemplate,
} from "../../core/schemas/record-schema.ts";
import type { Change, Tree } from "../../core/tree.ts";
import { sayDiffs } from "../plan/plan.ts";
import { selectInstalledTemplates } from "../reconcile/reconcile-select.ts";
import { buildUninstallPlan, type BuiltUninstallPlan, verifyTargets } from "./uninstall-plan.ts";
import type { TaggedModified, VerifiedTarget } from "./uninstall-reverse.ts";

/** Flags accepted by `ownctx uninstall [template...]`. */
export interface UninstallFlags extends Omit<WriteFlags, "trust"> {
  /** Explicit template IDs to uninstall. */
  readonly templates?: readonly string[] | undefined;
  /** Uninstall all installed templates. */
  readonly all?: boolean | undefined;
  /** Delete locally modified template-owned files instead of preserving and staging them. */
  readonly discardEdits?: boolean | undefined;
  /** Target scope (`"project"` or `"user"`). */
  readonly scope?: TargetScope | undefined;
  /** Target user scope. */
  readonly user?: boolean | undefined;
}

interface UninstallContext {
  readonly root: string;
  readonly records: AllRecords;
  readonly scope: TargetScope;
  readonly selected: readonly InstalledTemplate[];
  readonly targets: readonly VerifiedTarget[];
  readonly remaining: readonly InstalledTemplate[];
  readonly uninstalledIds: readonly string[];
  readonly flags: UninstallFlags;
  readonly out: Output;
}

function sayGlobalDiffs(plan: GlobalCleanPlan, out: Pick<Output, "diff">): readonly FileDiff[] {
  const diffs = buildDiffs(
    plan.actions.map((action) => ({
      path: action.path,
      before: existsSync(action.path) ? readFileSync(action.path, "utf8") : "",
      after: action.kind === "delete" ? "" : action.content,
    })),
  );
  for (const diff of diffs) out.diff(formatDiffBlock(diff));
  return diffs;
}

function discardWarning(modified: readonly TaggedModified[]): string {
  const noun = modified.length === 1 ? "file" : "files";
  return `Warning: ${String(modified.length)} template-owned ${noun} modified locally will be deleted: ${modified.map((entry) => entry.path).join(", ")}.`;
}

function combinedChanges(
  tree: Readonly<Tree>,
  externalEdits: readonly ExternalFileEdit[],
  globalPlan: GlobalCleanPlan,
): Change[] {
  return [
    ...tree.listChanges(),
    ...externalEdits.map((edit): Change => ({ kind: edit.kind, path: edit.displayPath })),
    ...globalPlan.actions.map(({ kind, path }): Change => ({ kind, path })),
  ];
}

function buildUninstallReport(
  ctx: UninstallContext,
  built: BuiltUninstallPlan,
  staged: readonly Staged[],
): Record<string, unknown> {
  const { scope, selected, remaining, targets, uninstalledIds } = ctx;
  const metadataOnlyIds = targets.filter((target) => target.metadataOnly).map((t) => t.entry.id);
  return {
    scope,
    templates: uninstalledIds,
    remaining: remaining.map((entry) => entry.id),
    ...(uninstalledIds.length === 1 && selected[0] !== undefined
      ? { template: selected[0].id, mode: selected[0].record.mode }
      : {}),
    modified: built.modified.map((entry) => entry.path),
    ...(staged.length === 0 ? {} : { staged: staged.map((entry) => entry.path) }),
    ...(built.kept.length === 0 ? {} : { kept: [...new Set(built.kept)] }),
    ...(metadataOnlyIds.length === 0 ? {} : { metadataOnly: metadataOnlyIds }),
  };
}

async function confirmUninstall(
  ctx: UninstallContext,
  discardEdits: boolean,
  built: BuiltUninstallPlan,
): Promise<{ readonly built: BuiltUninstallPlan; readonly rebuilt: boolean }> {
  const { root, records, targets, remaining, scope, flags, out, uninstalledIds } = ctx;
  if (flags.yes === true || !canAsk(flags)) return { built, rebuilt: false };

  if (!discardEdits && built.modified.length > 0) {
    const { select } = await import("../../core/prompts.ts");
    const noun = built.modified.length === 1 ? "file" : "files";
    const choice = await select(
      `Uninstall ${uninstalledIds.join(", ")} (${String(built.modified.length)} modified ${noun})?`,
      [
        {
          value: "keep-edits",
          label: "Keep local edits (stage in .ownctx/conflicts/)",
          hint: "default: leaves modified files intact with PROCEDURE.md",
        },
        {
          value: "discard",
          label: "Discard local edits and delete modified template files",
          hint: "permanently deletes locally modified template files",
        },
        { value: "cancel", label: "Cancel", hint: "delete nothing" },
      ],
      "keep-edits",
    );
    if (choice === "cancel") throw canceled();
    if (choice === "discard") {
      out.warn([discardWarning(built.modified)]);
      const nextBuilt = await buildUninstallPlan({
        root,
        records,
        targets,
        remaining,
        scope,
        discardEdits: true,
      });
      return { built: nextBuilt, rebuilt: true };
    }
    return { built, rebuilt: false };
  }

  const { confirm } = await import("../../core/prompts.ts");
  if (!(await confirm(`Uninstall ${uninstalledIds.join(", ")}?`, true))) throw canceled();
  return { built, rebuilt: false };
}

async function flushUninstall(
  ctx: UninstallContext,
  built: BuiltUninstallPlan,
): Promise<readonly unknown[]> {
  const { root, scope, flags, out, uninstalledIds, remaining } = ctx;
  if (flags.force === true) await clearConflicts(root);

  const stagedWritten =
    built.staged.length > 0
      ? await stageConflicts(root, built.staged, {
          generate: null,
          command: "uninstall",
          kind: "uninstall",
        })
      : [];

  const treeChanges = built.tree.listChanges();
  await built.tree.flush();
  const externalWritten = applyExternalFileEdits(built.externalEdits);
  const globalResult = applyGlobalCleanPlan(built.globalPlan);
  if (
    scope === "user" &&
    remaining.length > 0 &&
    built.globalPlan.nextTracked.size > 0 &&
    writeGenerated(root, built.globalPlan.nextTracked)
  ) {
    out.wrote([GENERATED_FILE]);
  }
  const deletedPaths = treeChanges.filter((c) => c.kind === "delete").map((c) => c.path);
  pruneFolders(
    root,
    deletedPaths,
    scope === "user"
      ? { isProtected: (dir) => dir !== resolve(root, ".rulesync") && isProtectedUserRoot(dir) }
      : undefined,
  );
  cleanupEmptyOwnctx(root, uninstalledIds, {
    removeConflicts: built.staged.length === 0 && remaining.length === 0,
  });

  if (built.postWrite !== null) await built.postWrite.run(out);
  const ran = built.postWrite?.ran(out) ?? [];

  out.wrote([
    ...treeChanges.map((c) => c.path),
    ...externalWritten,
    ...globalResult.deleted,
    ...globalResult.updated,
    ...stagedWritten,
  ]);

  if (built.staged.length > 0) {
    const procedure = stagedWritten.at(-1) ?? join(stagingDir(root), "PROCEDURE.md");
    throw new CliError(
      "CONFLICTS",
      `uninstalled ${uninstalledIds.join(", ")}, but kept locally modified template files in ${built.staged.map((s) => s.path).join(", ")}: ask your agent to follow ${procedure}`,
    );
  }
  return ran;
}

function emitUninstallDryRun(
  ctx: UninstallContext,
  built: BuiltUninstallPlan,
  changes: readonly Change[],
  rulesyncCommands: readonly string[],
): void {
  const { root, flags, out } = ctx;
  const diffs =
    flags.diff === true
      ? [
          ...sayDiffs(root, built.tree, out, built.externalEdits),
          ...sayGlobalDiffs(built.globalPlan, out),
        ]
      : undefined;
  out.say("Dry run: nothing was deleted.");
  out.print(
    okDocument(out, {
      applied: false,
      changes,
      rulesync: rulesyncCommands,
      ...(diffs === undefined ? {} : { diffs }),
      report: buildUninstallReport(ctx, built, built.staged),
    }),
  );
}

function reportNothingToUninstall(
  scope: TargetScope,
  records: AllRecords,
  flags: UninstallFlags,
  out: Output,
): false {
  out.say("Nothing to uninstall.");
  out.print(
    okDocument(out, {
      applied: false,
      changes: [],
      ...(flags.diff === true ? { diffs: [] } : {}),
      report: { scope, templates: [], remaining: records.templates.map((entry) => entry.id) },
    }),
  );
  return false;
}

/**
 * Runs `ownctx uninstall` in `root`, returning true when changes were applied and false on dry-run.
 * Safe by default: preserves locally modified template files and stages them under
 * `.ownctx/conflicts/` with one batch uninstall `PROCEDURE.md` (exiting 1 via `CliError("CONFLICTS")`)
 * unless `--discard-edits` or `--force` is passed.
 */
export async function uninstallProject(
  root: string,
  flags: UninstallFlags,
  out: Output,
): Promise<boolean> {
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
    verb: "uninstall",
  });
  if (selected.length === 0) return reportNothingToUninstall(scope, records, flags, out);

  checkNoConflicts(root, { force: flags.force === true, onWarn });
  const targets = verifyTargets(root, selected, flags.force === true, out);
  const selectedIds = new Set(selected.map((entry) => entry.id));
  const remaining = records.templates.filter((entry) => !selectedIds.has(entry.id));
  const uninstalledIds = selected.map((entry) => entry.id);
  const ctx: UninstallContext = {
    root,
    records,
    scope,
    selected,
    targets,
    remaining,
    uninstalledIds,
    flags,
    out,
  };

  // Safe by default: preserve locally modified files and stage them unless `--discard-edits` or `--force`.
  const discardEdits = flags.discardEdits === true || flags.force === true;
  let built = await buildUninstallPlan({ root, records, targets, remaining, scope, discardEdits });
  if (built.warnings.length > 0) out.warn(built.warnings);
  if (discardEdits && built.modified.length > 0) out.warn([discardWarning(built.modified)]);

  let rulesyncCommands = built.postWrite === null ? [] : await built.postWrite.commands(out);
  let changes = combinedChanges(built.tree, built.externalEdits, built.globalPlan);
  out.preview(changes, rulesyncCommands);
  if (!discardEdits && built.staged.length > 0) {
    out.say(
      `Modified template files kept on disk and staged under .ownctx/conflicts/files/: ${built.staged.map((s) => s.path).join(", ")}`,
    );
  }

  if (previewOnly(flags)) {
    emitUninstallDryRun(ctx, built, changes, rulesyncCommands);
    return false;
  }

  checkCanConfirm(flags);
  const confirmed = await confirmUninstall(ctx, discardEdits, built);
  built = confirmed.built;
  if (confirmed.rebuilt) {
    rulesyncCommands = built.postWrite === null ? [] : await built.postWrite.commands(out);
    changes = combinedChanges(built.tree, built.externalEdits, built.globalPlan);
  }

  const ran = await flushUninstall(ctx, built);
  out.say(`Uninstalled ${uninstalledIds.join(", ")}.`);
  out.print(
    okDocument(out, {
      applied: true,
      changes,
      rulesync: rulesyncCommands,
      ran,
      report: buildUninstallReport(ctx, built, []),
    }),
  );
  return true;
}
