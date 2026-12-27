// Orchestrates mode-rulesync install/re-run plans: validates renders, imports existing agent
// files, reconciles sources and config, handles trust/gitignored fencing, and runs `rulesync`.
import { isGitRepoRoot } from "../../core/git.ts";
import type { ExternalFileEdit } from "../../core/ignore-block.ts";
import type { Output } from "../../core/output.ts";
import { ignoresGenerated } from "../../core/schemas/record-schema.ts";
import { conversionOf } from "../../engines/engines.ts";
import {
  CONFIG_FILE,
  LOCAL_CONFIG_FILE,
  readConfig,
  writeConfig,
  writeLocalConfig,
} from "../../engines/rulesync/rulesync-config.ts";
import {
  checkTrackedCollisions,
  GITIGNORED_WARNINGS,
  NO_METADATA_WARNINGS,
  planGitignoredExcludeForInstall,
} from "../install/install-gitignored.ts";
import { applyInstall, checkRerun } from "../install/install-reconcile.ts";
import { applyPlan } from "../plan/plan.ts";
import { entryMergeOf } from "../reconcile/reconcile-entries.ts";
import { templateManifest } from "../template-render/template-render.ts";
import { installTrust } from "../templates/templates-trust-install.ts";
import { checkNoSources, retractHooks } from "./rulesync-install-from-native.ts";
import { importFor } from "./rulesync-install-import.ts";
import { harnessHooks } from "./rulesync-install-native.ts";
import { type SourceInstallInput, writeTemplate } from "./rulesync-install-source.ts";
import { rulesyncPostWrite } from "./rulesync-plan.ts";
import { dryRunGeneratedPaths } from "./rulesync-reconcile-copies.ts";
import { type CheckedRender, checkedRender } from "./rulesync-render-validate.ts";

// A switch from mode native refuses a project with its own rulesync source or hooks lock unless
// `--force` is passed; returns the harness's hooks file, or undefined on any other run.
async function fromNative(
  init: SourceInstallInput,
  out: Output,
): Promise<string | null | undefined> {
  const { state, switching, records, templateId } = init;
  if (state === null || switching?.from !== "native") return undefined;
  const hooks = await harnessHooks(state.answers, init.rulesync);
  const hasOtherRulesync =
    records?.templates.some(
      (entry) => entry.id !== templateId && entry.record.mode === "rulesync",
    ) ?? false;
  checkNoSources({
    root: init.root,
    tree: init.tree,
    to: init.answers.mode,
    hooks,
    force: init.flags.force === true,
    hasOtherRulesync,
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  return hooks;
}

// The report's part of a mode switch: the modes, the channel, and where the rulesync that ran came from.
function movedOf(init: SourceInstallInput) {
  const { switching, answers, rulesync } = init;
  return switching === undefined || answers.mode !== "rulesync"
    ? {}
    : { from: switching.from, to: answers.mode, channel: answers.channel, ran: rulesync.origin };
}

// Collects all target paths a mode-rulesync `--gitignored` install writes (direct `.rulesync/`
// files, imported `.rulesync/` files, `rulesync*.jsonc`, and runtime `rulesync generate` outputs),
// checks tracked Git collisions, and plans `$GIT_COMMON_DIR/info/exclude` fencing.
async function planGitignoredSources(options: {
  readonly init: SourceInstallInput;
  readonly sources: ReadonlyMap<string, string>;
  readonly importedFiles: readonly string[];
  readonly out: Output;
  readonly noMetadata: boolean;
}): Promise<readonly ExternalFileEdit[]> {
  const { init, sources, importedFiles, out, noMetadata } = options;
  const { root, tree, flags, rulesync } = init;
  const allSources = new Map(sources);
  for (const path of importedFiles) {
    const text = tree.read(path);
    if (text !== null && !allSources.has(path)) allSources.set(path, text);
  }
  const generated = await dryRunGeneratedPaths(allSources, init.targets, rulesync, {
    global: init.scope === "user",
  });
  const generatedPaths = generated.map((entry) => entry.path);
  const renderedPaths = [...new Set([...allSources.keys(), ...generatedPaths])];
  const candidatePaths = [
    ...renderedPaths,
    CONFIG_FILE,
    ...(init.syncLocal === true ? [LOCAL_CONFIG_FILE] : []),
  ];
  const { tracked } = await checkTrackedCollisions({
    root,
    paths: candidatePaths,
    force: flags.force === true,
    out,
  });
  return planGitignoredExcludeForInstall({
    root,
    templateId: init.templateId,
    mode: "rulesync",
    renderedPaths,
    setupFiles: init.setupFiles,
    tracked,
    noMetadata,
  });
}

// Writes or deletes gitignored `rulesync.local.jsonc` after `checkRerun` so review warnings never
// fire on a gitignored local config while preview/--dry-run/flush still include it.
async function syncLocalConfigIfNeeded(init: SourceInstallInput): Promise<void> {
  const { root, tree, answers, state } = init;
  const switchedToCommit =
    init.scope !== "user" &&
    state !== null &&
    ignoresGenerated(state.answers) &&
    !ignoresGenerated(answers);
  if (switchedToCommit) {
    if (tree.read(LOCAL_CONFIG_FILE) !== null) tree.delete(LOCAL_CONFIG_FILE);
    return;
  }
  if (init.syncLocal === true) {
    const gitexclude = await isGitRepoRoot(root);
    writeLocalConfig(tree, readConfig(tree), init.targets, { gitexclude });
  }
}

async function renderAndMergeNoMetadata(
  init: SourceInstallInput,
  render: CheckedRender,
): Promise<ReadonlyMap<string, string>> {
  const { root, tree, answers } = init;
  const merger = entryMergeOf(answers, init.templateDir);
  const sourceMap = new Map<string, string>();
  for (const file of render.files) {
    sourceMap.set(file.path, file.content);
    const merge = merger(file.path);
    const current = tree.read(file.path);
    if (merge !== null && current !== null) {
      const merged = merge(current, null, file.content);
      if (merged !== null && merged !== current) tree.write(file.path, merged);
    } else if (current !== file.content) {
      tree.write(file.path, file.content);
    }
  }
  const isUser = init.scope === "user";
  const usesLocalTargets = !isUser && ignoresGenerated(answers);
  writeConfig(tree, {
    existing: init.existing,
    targets: usesLocalTargets ? [] : [...init.targets],
    template: { shipped: render.features, dropped: [] },
    global: isUser,
    omitTargets: usesLocalTargets,
  });
  if (init.syncLocal === true) {
    const gitexclude = await isGitRepoRoot(root);
    writeLocalConfig(tree, readConfig(tree), init.targets, { gitexclude });
  }
  return sourceMap;
}

// One-shot `--no-metadata` write in mode rulesync: writes `.rulesync/`, `rulesync.jsonc`, and
// optional `rulesync.local.jsonc` without `.ownctx/` metadata files, fencing outputs in
// `$GIT_COMMON_DIR/info/exclude` when `--gitignored` is also set.
async function installSourcesNoMetadata(init: SourceInstallInput, out: Output): Promise<boolean> {
  const { root, tree, answers, flags, rulesync } = init;
  const render = await checkedRender(answers, init.targets, rulesync, {
    templateDir: init.templateDir,
    importTarget: init.importTarget,
    scope: init.scope,
  });
  const { plan: imported, untrack } = await importFor(init, render, undefined, out);
  const sourceMap = await renderAndMergeNoMetadata(init, render);
  const excludeEdits =
    init.persistence === "gitignored"
      ? await planGitignoredSources({
          init,
          sources: sourceMap,
          importedFiles: imported?.files ?? [],
          out,
          noMetadata: true,
        })
      : [];
  const trust = await installTrust(
    { pin: init.template, answers, templateDir: init.templateDir, root, state: null, rulesync },
    flags,
    out,
  );
  out.warn(NO_METADATA_WARNINGS);
  if (init.persistence === "gitignored") out.warn(GITIGNORED_WARNINGS);
  const conversion = conversionOf(templateManifest(init.templateDir).format, answers);
  const postWrite = rulesyncPostWrite({
    root,
    tree,
    answers,
    rulesync,
    conversion,
    scope: init.scope,
    persistence: init.persistence,
    noMetadata: true,
  });
  const externalEdits = [...(init.externalEdits ?? []), ...excludeEdits];
  const before = untrack === undefined || init.persistence === "gitignored" ? undefined : untrack;
  return applyPlan(out, {
    root,
    tree,
    flags,
    ...(externalEdits.length === 0 ? {} : { externalEdits }),
    ...(init.batch === undefined ? {} : { batch: init.batch }),
    postWrite,
    ...(before === undefined ? {} : { before }),
    report: {
      answers,
      detected: init.detected,
      noMetadata: true,
      rulesync: rulesync.said,
      ...(imported === null ? {} : { import: imported }),
      ...trust,
    },
  });
}

/** Writes mode rulesync's files and applies the plan; returns whether it wrote. */
export async function installSources(init: SourceInstallInput, out: Output): Promise<boolean> {
  const { root, tree, answers, flags, rulesync } = init;
  if (flags.noMetadata === true) return installSourcesNoMetadata(init, out);
  const hooks = await fromNative(init, out);
  // rulesync checks the template's sources before anything is written.
  const render = await checkedRender(answers, init.targets, rulesync, {
    templateDir: init.templateDir,
    importTarget: init.importTarget,
    scope: init.scope,
  });
  const { plan: imported, untrack } = await importFor(init, render, hooks, out);
  const planned = await writeTemplate(init, render, imported?.files ?? [], out);
  if (hooks !== undefined && init.state !== null)
    retractHooks(tree, hooks, planned.stored ?? planned.base);
  await checkRerun(init, planned, out);
  for (const path of planned.copies) tree.delete(path);
  await syncLocalConfigIfNeeded(init);
  const excludeEdits =
    init.persistence === "gitignored"
      ? await planGitignoredSources({
          init,
          sources: planned.next,
          importedFiles: imported?.files ?? [],
          out,
          noMetadata: false,
        })
      : [];
  const trust = await installTrust(
    {
      pin: init.template,
      answers,
      templateDir: init.templateDir,
      root,
      state: init.state,
      rulesync,
    },
    flags,
    out,
  );
  if (init.persistence === "gitignored") out.warn(GITIGNORED_WARNINGS);
  const report = buildInstallReport(init, imported, trust);
  const nextInit = withExternalEdits(init, excludeEdits);
  const before = untrack === undefined || init.persistence === "gitignored" ? undefined : untrack;
  return applyInstall(out, nextInit, planned, {
    report,
    ...(before === undefined ? {} : { before }),
  });
}

function buildInstallReport(
  init: SourceInstallInput,
  imported: Awaited<ReturnType<typeof importFor>>["plan"],
  trust: Awaited<ReturnType<typeof installTrust>>,
) {
  return {
    answers: init.answers,
    detected: init.detected,
    rulesync: init.rulesync.said,
    ...(imported === null ? {} : { import: imported }),
    ...trust,
    ...movedOf(init),
  };
}

function withExternalEdits(
  init: SourceInstallInput,
  edits: readonly ExternalFileEdit[],
): SourceInstallInput {
  if (edits.length === 0) return init;
  return { ...init, externalEdits: [...(init.externalEdits ?? []), ...edits] };
}
