// Install in mode native: generates one harness's files, reconciles against an empty base on first
// install or the stored base on re-runs, enforces cross-template file ownership, runs trust review,
// and applies the plan.
import { stagingDir } from "../../core/conflicts.ts";
import type { ExternalFileEdit } from "../../core/ignore-block.ts";
import { checkIgnored } from "../../core/ignored.ts";
import type { Output } from "../../core/output.ts";
import { applyPlan } from "../plan/plan.ts";
import { entryMergeOf } from "../reconcile/reconcile-entries.ts";
import { sayPlan } from "../reconcile/reconcile-review.ts";
import { render, templateManifest } from "../template-render/template-render.ts";
import {
  checkOwnRulesync,
  type HarnessInstallInput,
  writeHarness,
} from "../rulesync/rulesync-install-harness-files.ts";
import { generateNativeNext, sayKinds } from "../rulesync/rulesync-install-native.ts";
import { switchPlan } from "../rulesync/rulesync-install-switch-native.ts";
import {
  applyTransferredConflicts,
  checkFileOwnershipCollisions,
} from "../rulesync/rulesync-reconcile-sources.ts";
import { installTrust } from "../templates/templates-trust-install.ts";
import {
  checkTrackedCollisions,
  GITIGNORED_WARNINGS,
  NO_METADATA_WARNINGS,
  planGitignoredExcludeForInstall,
} from "./install-gitignored.ts";
import {
  applyInstall,
  checkRerun,
  planInstall,
  upsertDirectoryRecord,
} from "./install-reconcile.ts";
import type { InstallPlan, InstallRunContext } from "./install-types.ts";

type NativeInstall = HarnessInstallInput &
  Pick<InstallRunContext, "recordRulesync" | "switching" | "setupFiles">;

// A first native install reconciles against an empty base so shared JSON files merge entry by entry
// and colliding files stage under `.ownctx/conflicts/`. Native-format templates skip rulesync.
async function firstPlan(init: HarnessInstallInput, out: Output): Promise<InstallPlan> {
  const { rulesync } = init;
  if (rulesync === null) return planInstall(init, out);
  const { plan, next, hooks } = await writeHarness(init, rulesync, out);
  sayPlan(plan, stagingDir(init.root), out);
  return { plan, base: new Map(), next, pruned: [], hooks };
}

async function renderNoMetadataFiles(
  init: NativeInstall,
  out: Output,
): Promise<ReadonlyMap<string, string>> {
  const { answers, rulesync, templateDir, scope, importTarget } = init;
  if (rulesync === null) {
    const rendered = render({
      answers,
      templateDir,
      ...(scope === undefined ? {} : { scope }),
    });
    return new Map(rendered.map((file) => [file.path, file.content]));
  }
  const generated = await generateNativeNext(answers, rulesync, {
    templateDir,
    ...(importTarget === undefined ? {} : { importTarget }),
    ...(scope === undefined ? {} : { scope }),
  });
  sayKinds(out, generated.warnings);
  return new Map(generated.files.map((file) => [file.path, file.content]));
}

function writeNoMetadataFiles(init: NativeInstall, next: ReadonlyMap<string, string>): void {
  const merger = entryMergeOf(init.answers, init.templateDir);
  for (const [path, content] of next) {
    const merge = merger(path);
    const current = init.tree.read(path);
    if (merge !== null && current !== null) {
      const merged = merge(current, null, content);
      if (merged !== null && merged !== current) init.tree.write(path, merged);
    } else if (current !== content) {
      init.tree.write(path, content);
    }
  }
}

async function planGitignoredIfNeeded(options: {
  readonly init: NativeInstall;
  readonly paths: readonly string[];
  readonly noMetadata: boolean;
  readonly out: Output;
}): Promise<readonly ExternalFileEdit[]> {
  const { init, paths, noMetadata, out } = options;
  if (init.persistence !== "gitignored") return [];
  const { tracked } = await checkTrackedCollisions({
    root: init.root,
    paths,
    force: init.flags.force === true,
    out,
  });
  return planGitignoredExcludeForInstall({
    root: init.root,
    templateId: init.templateId,
    mode: "native",
    renderedPaths: paths,
    setupFiles: noMetadata ? undefined : init.setupFiles,
    tracked,
    noMetadata,
  });
}

async function checkOwnershipAndApplyTransfers(
  init: NativeInstall,
  planned: InstallPlan,
  out: Output,
): Promise<void> {
  const { root, tree, answers, flags, records, templateId, rulesync } = init;
  if (records === undefined) return;
  const merger = entryMergeOf(answers, init.templateDir);
  const transferred = await checkFileOwnershipCollisions({
    root,
    templateId,
    mode: "native",
    next: planned.next,
    records,
    isMerged: (path) => merger(path) !== null,
    rulesync,
    activeTargets: answers.harnesses,
    scope: init.scope ?? "project",
    force: flags.force === true,
    tree,
    out,
  });
  applyTransferredConflicts(tree, planned, transferred);
}

async function installNativeNoMetadata(init: NativeInstall, out: Output): Promise<boolean> {
  const { root, tree, answers, flags, detected, rulesync, templateDir } = init;
  const next = await renderNoMetadataFiles(init, out);
  const excludeEdits = await planGitignoredIfNeeded({
    init,
    paths: [...next.keys()],
    noMetadata: true,
    out,
  });
  writeNoMetadataFiles(init, next);
  const trust = await installTrust(
    { pin: init.template, answers, templateDir, root, state: null, rulesync },
    flags,
    out,
  );
  out.warn(NO_METADATA_WARNINGS);
  if (init.persistence === "gitignored") out.warn(GITIGNORED_WARNINGS);
  const said = rulesync === null ? {} : { rulesync: rulesync.said };
  const externalEdits = [...(init.externalEdits ?? []), ...excludeEdits];
  return applyPlan(out, {
    root,
    tree,
    flags,
    ...(externalEdits.length === 0 ? {} : { externalEdits }),
    ...(init.batch === undefined ? {} : { batch: init.batch }),
    report: { answers, detected, noMetadata: true, ...said, ...trust },
  });
}

async function planNativeRun(init: NativeInstall, out: Output) {
  const { root, flags, state, records, templateId, switching } = init;
  if (switching === undefined) {
    const hasInstalledRulesync =
      records?.templates.some(
        (entry) => entry.id !== templateId && entry.record.mode === "rulesync",
      ) ?? false;
    checkOwnRulesync(
      root,
      flags.force === true,
      out,
      hasInstalledRulesync || init.persistence === "gitignored",
    );
  }
  const switched = switching === undefined ? null : await switchPlan(init, out);
  const planned =
    switched?.planned ??
    (state === null ? await firstPlan(init, out) : await planInstall(init, out));
  return { switched, planned };
}

function buildNativeReport(
  init: NativeInstall,
  switched: Awaited<ReturnType<typeof switchPlan>> | null,
  trust: Awaited<ReturnType<typeof installTrust>>,
): Record<string, unknown> {
  const { answers, detected, rulesync, switching } = init;
  const moved =
    switching === undefined
      ? {}
      : { from: switching.from, to: answers.mode, ignoreLines: switched?.ignoreLines ?? [] };
  const said = rulesync === null ? {} : { rulesync: rulesync.said };
  return { answers, detected, ...said, ...trust, ...moved };
}

/**
 * Mode native: refuses a host with unmanaged rulesync sources unless switching from mode rulesync
 * or another installed rulesync template manages them, enforces strict non-merged file ownership
 * across installed templates, writes the tool's files and the state, and applies the plan;
 * rulesync runs before the preview only, in a temporary folder. Returns whether it wrote.
 */
export async function installNative(init: NativeInstall, out: Output): Promise<boolean> {
  const { root, version, tree, answers, flags, state, records, templateId, rulesync } = init;
  if (flags.noMetadata === true) return installNativeNoMetadata(init, out);
  const { switched, planned } = await planNativeRun(init, out);
  await checkOwnershipAndApplyTransfers(init, planned, out);
  const gitignoredExclude = await planGitignoredIfNeeded({
    init,
    paths: [...planned.next.keys()],
    noMetadata: false,
    out,
  });
  upsertDirectoryRecord(tree, {
    version,
    persistence: init.persistence ?? "committed",
    scope: init.scope ?? "project",
    templateId,
    pin: init.template,
    format: templateManifest(init.templateDir).format,
    answers,
    importTarget: init.importTarget,
    rulesyncVersion: init.recordRulesync ?? rulesync?.version,
    records,
    existingBase: init.installed?.record.base ?? state?.base,
  });
  // Store the base in `tree` before guards run so `checkRerun` and `checkIgnored` see every change.
  await checkRerun(init, planned, out);
  if (state === null && init.scope !== "user") {
    await checkIgnored({
      root,
      changes: tree.listChanges(),
      flags,
      out,
      persistence: init.persistence,
    });
  }
  const trust = await installTrust(
    { pin: init.template, answers, templateDir: init.templateDir, root, state, rulesync },
    flags,
    out,
  );
  if (init.persistence === "gitignored") out.warn(GITIGNORED_WARNINGS);
  const nextInit =
    gitignoredExclude.length === 0
      ? init
      : { ...init, externalEdits: [...(init.externalEdits ?? []), ...gitignoredExclude] };
  return applyInstall(out, nextInit, planned, { report: buildNativeReport(init, switched, trust) });
}
