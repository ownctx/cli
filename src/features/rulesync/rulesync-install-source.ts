// Writes mode-rulesync sources, `rulesync.jsonc`, and directory record into the Tree, reconciling
// beside imported files and collecting generated copies of dropped sources for cleanup.
import { CliError, type Output } from "../../core/output.ts";
import { otherTemplateBases } from "../../core/record.ts";
import { ignoresGenerated, type TemplatePin } from "../../core/schemas/record-schema.ts";
import { type Config, writeConfig } from "../../engines/rulesync/rulesync-config.ts";
import type { InstallFlags } from "../install/install-questions.ts";
import { planInstall, upsertDirectoryRecord } from "../install/install-reconcile.ts";
import type { InstallPlan, InstallRunContext } from "../install/install-types.ts";
import { entryMergeOf } from "../reconcile/reconcile-entries.ts";
import { templateManifest } from "../template-render/template-render.ts";
import { droppedCopies } from "./rulesync-install-dropped-copies.ts";
import type { Survey } from "./rulesync-install-targets.ts";
import {
  applyTransferredConflicts,
  checkFileOwnershipCollisions,
  otherRulesyncBasePaths,
  unionShippedFeatures,
} from "./rulesync-reconcile-sources.ts";
import type { CheckedRender } from "./rulesync-render-validate.ts";
import { stripRulesyncIgnoreBlocks } from "./rulesync-uninstall.ts";

export interface SourceInstallInput extends InstallRunContext {
  /** The installed rulesync, which mode rulesync always runs. */
  readonly rulesync: NonNullable<InstallRunContext["rulesync"]>;
  readonly version: string;
  /** init's flags, `--trust` among them. */
  readonly flags: InstallFlags;
  readonly found: Survey;
  /** The harnesses detection found, by id: the JSON report's `detected`. */
  readonly detected: readonly string[];
  readonly existing: Config;
  /** rulesync.jsonc's targets, in its order. */
  readonly targets: readonly string[];
  /** The pin the state records of the template. */
  readonly template: TemplatePin;
  /** Resolved Rulesync import target when converting a native template with a non-Rulesync format. */
  readonly importTarget?: string | undefined;
  /** Whether to write/sync gitignored `rulesync.local.jsonc` after `checkRerun` (`rulesync` + `ignore` project scope). */
  readonly syncLocal?: boolean | undefined;
}

type WriteTemplateInit = Omit<SourceInstallInput, "flags" | "found" | "detected"> & {
  readonly flags?: Pick<InstallFlags, "force"> | undefined;
};

// A path the import of the project's own files (`imported`) and the render both write.
function checkClash(rendered: CheckedRender["files"], imported: readonly string[]): void {
  const both = rendered.filter((file) => imported.includes(file.path)).map((file) => file.path);
  if (both.length > 0)
    throw new CliError(
      "IMPORT_RENDER_CLASH",
      `the import and ownctx's own files both write ${both.join(", ")}; rename the project's file, then run ownctx install again; nothing was written`,
    );
}

type PlannedSources = InstallPlan & {
  readonly copies: readonly string[];
};

async function checkAndTransferOwnership(
  init: WriteTemplateInit,
  render: CheckedRender,
  out: Output,
): Promise<InstallPlan> {
  const { root, tree, answers, records, templateId } = init;
  let transferred: ReadonlyMap<string, string> = new Map();
  if (records !== undefined) {
    const merger = entryMergeOf(answers, init.templateDir);
    transferred = await checkFileOwnershipCollisions({
      root,
      templateId,
      mode: "rulesync",
      next: new Map(render.files.map((file) => [file.path, file.content])),
      records,
      isMerged: (path) => merger(path) !== null,
      rulesync: init.rulesync,
      activeTargets: init.targets,
      scope: init.scope ?? "project",
      force: init.flags?.force === true,
      tree,
      out,
    });
  }
  const planned = await planInstall(init, out);
  applyTransferredConflicts(tree, planned, transferred);
  return planned;
}

async function resolveDroppedCopies(
  init: WriteTemplateInit,
  planned: InstallPlan,
  isUser: boolean,
): Promise<readonly string[]> {
  const { root, tree, answers, state, records, templateId } = init;
  const same = state !== null && state.answers.mode === answers.mode;
  if (isUser || state === null || !same) return [];
  const otherBases = init.otherBases ?? otherTemplateBases(root, records, templateId);
  return droppedCopies(root, planned, {
    state,
    existing: init.existing,
    rulesync: init.rulesync,
    tree,
    activeTargets: init.targets,
    otherBases,
  });
}

function writeRulesyncConfig(
  init: WriteTemplateInit,
  render: CheckedRender,
  planned: InstallPlan,
  isUser: boolean,
): void {
  const { root, tree, answers, records, templateId } = init;
  const usesLocalTargets = !isUser && ignoresGenerated(answers);
  const otherRulesync =
    records === undefined ? [] : otherRulesyncBasePaths(root, records, templateId);
  const shipped = unionShippedFeatures(render.features, otherRulesync);
  writeConfig(tree, {
    existing: init.existing,
    targets: usesLocalTargets ? [] : [...init.targets],
    template: { shipped, dropped: planned.dropped ?? [] },
    global: isUser,
    omitTargets: usesLocalTargets,
  });
}

/**
 * The template's sources reconciled beside the import (`imported`), rulesync.jsonc with the
 * features the render ships and those of the sources left, then the state; returns the plan, with
 * the generated copies of the sources a re-run drops.
 */
export async function writeTemplate(
  init: WriteTemplateInit,
  render: CheckedRender,
  imported: readonly string[],
  out: Output,
): Promise<PlannedSources> {
  const { root, tree, answers, state, records, templateId } = init;
  checkClash(render.files, imported);
  const planned = await checkAndTransferOwnership(init, render, out);

  const isUser = init.scope === "user";
  writeRulesyncConfig(init, render, planned, isUser);

  const copies = await resolveDroppedCopies(init, planned, isUser);
  const switchedToCommit =
    !isUser && state !== null && ignoresGenerated(state.answers) && !ignoresGenerated(answers);
  const externalEdits = switchedToCommit ? await stripRulesyncIgnoreBlocks(root, tree) : [];
  const { format } = templateManifest(init.templateDir);
  // The base's hash stays until applyPlan records next's, so an unchanged base leaves the record as it is.
  upsertDirectoryRecord(tree, {
    version: init.version,
    persistence: init.persistence ?? "committed",
    scope: init.scope ?? "project",
    templateId,
    pin: init.template,
    format,
    answers,
    importTarget: init.importTarget,
    rulesyncVersion: init.recordRulesync ?? init.rulesync.version,
    records,
    existingBase: init.installed?.record.base ?? state?.base,
  });
  return {
    ...planned,
    copies,
    pruned: [...planned.pruned, ...copies],
    ...(externalEdits.length === 0
      ? {}
      : { externalEdits: [...(planned.externalEdits ?? []), ...externalEdits] }),
  };
}
