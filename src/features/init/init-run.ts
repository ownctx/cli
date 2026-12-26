// Single-template install execution pipeline: resolves answers, active targets, Rulesync runtime,
// and setup prompts, then dispatches to native or rulesync reconciliation.
import pkg from "../../../package.json" with { type: "json" };
import { isRulesyncTarget } from "../../core/harnesses.ts";
import type { Output } from "../../core/output.ts";
import { otherTemplateBases } from "../../core/record.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type AllRecords,
  type Answers,
  ignoresGenerated,
  type InstalledTemplate,
  type Persistence,
  type TemplatePin,
  type TemplateRecordView,
} from "../../core/schemas/record-schema.ts";
import { openTree, type Tree } from "../../core/tree.ts";
import type { BatchPlanOptions } from "../plan/plan.ts";
import { resolveImportTarget } from "../rulesync/rulesync-import-target.ts";
import { initSources } from "../rulesync/rulesync-init-source-plan.ts";
import {
  probeKnownTargets,
  projectTargets,
  type readProjectConfig,
  resolveLocalTargets,
} from "../rulesync/rulesync-init-targets.ts";
import type { Rulesync } from "../rulesync/rulesync-install.ts";
import type { ChosenTemplate, InstallTemplateChoice } from "../templates/templates-choice.ts";
import { initHarness } from "./init-harness.ts";
import { answersFor, type InitFlags } from "./init-questions.ts";
import {
  planSetupFiles,
  type PreparedRunState,
  prepareRunState,
  resolveRunRulesync,
} from "./init-setup.ts";
import { checkRootRule } from "./init-targets.ts";

/** What install wrote with: the answers, whether this was the template's first install, and setup prompt paths written. */
export interface Initialized {
  readonly id: string;
  readonly persistence: Persistence;
  readonly answers: Awaited<ReturnType<typeof answersFor>>;
  readonly first: boolean;
  /** Setup prompt paths written by this run (`.ownctx/setup/<id>/setup.md` and/or `.ownctx/setup/<id>/<module>.md`). */
  readonly setupFiles: readonly string[];
  /** The template's pin, as the record keeps it. */
  readonly template: TemplatePin;
}

/**
 * Extra options a follow-up command (`module add`/`remove`, `mode`, `reconfigure`, or batch install)
 * supplies when delegating to `runInitProject`.
 */
export interface InitChange {
  /** Existing installed template targeted by `module`, `mode`, or `reconfigure`. */
  readonly targetTemplate?: InstalledTemplate | undefined;
  /** Answer provider for the run; defaults to `answersFor`. */
  readonly answersOf?: typeof answersFor;
  readonly checkPlan?: Parameters<typeof initSources>[0]["checkPlan"];
  /** Mode-switch context from `init-mode.ts` or `--force` mode change on re-run. */
  readonly switching?: Parameters<typeof initSources>[0]["switching"];
  /** Multi-template batch execution options from `installTemplates`. */
  readonly batch?: BatchPlanOptions | undefined;
}

/** Prepared single-template install run inputs passed to `initWith`. */
export interface Run {
  readonly root: string;
  readonly flags: InitFlags;
  readonly records: AllRecords;
  readonly installed: InstalledTemplate | null;
  readonly state: TemplateRecordView | null;
  readonly persistence: Persistence;
  readonly template: ChosenTemplate;
  readonly change: InitChange | undefined;
  readonly scope: TargetScope;
  readonly settings: InstallTemplateChoice["settings"];
}

interface ResolvedAnswers {
  readonly answers: Answers;
  readonly sourceAnswers: Answers;
  readonly usesLocalTargets: boolean;
  readonly active: readonly string[];
  readonly importTarget: string | undefined;
}

function applyUnlistedImportTarget(
  answers: Answers,
  format: string,
  importTarget: string | undefined,
): Answers {
  // Converting an unlisted native format into mode rulesync without an explicit --harness targets
  // the chosen Rulesync import target instead of the unlisted native format name.
  if (
    importTarget === undefined ||
    isRulesyncTarget(format) ||
    answers.mode !== "rulesync" ||
    answers.harnesses.length !== 1 ||
    answers.harnesses[0] !== format
  ) {
    return answers;
  }
  return { ...answers, harnesses: [importTarget] };
}

function resolveActiveTargets(
  run: Run,
  answers: Answers,
  projectConfig: ReturnType<typeof readProjectConfig>,
): { readonly usesLocalTargets: boolean; readonly active: readonly string[] } {
  const usesLocalTargets = run.scope !== "user" && ignoresGenerated(answers);
  if (!usesLocalTargets) return { usesLocalTargets: false, active: answers.harnesses };
  const preferAnswers =
    (run.installed === null && !projectConfig.hasLocal && projectConfig.own.length === 0) ||
    run.change?.switching?.from === "native";
  const { active } = resolveLocalTargets({
    existing: projectConfig.existing,
    local: projectConfig.local,
    recordedHarnesses: run.state?.answers.harnesses,
    flagHarnesses: run.flags.harness,
    answerHarnesses: answers.harnesses,
    preferAnswers,
  });
  return { usesLocalTargets: true, active };
}

async function resolveRunAnswers(run: Run, runState: PreparedRunState): Promise<ResolvedAnswers> {
  const { flags, installed, state, template, change, scope, settings } = run;
  const { projectConfig, report, inGit, effectiveFlags } = runState;
  const { manifest, detected, project } = template;
  const context = {
    recorded: state?.answers,
    report,
    manifest,
    detected,
    project,
    scope,
    inGit,
    localTargets: projectConfig.localTargets,
    defaults: settings.defaults ?? {},
    policy: settings.policy ?? {},
  };
  let answers = await (change?.answersOf ?? answersFor)(effectiveFlags, context);
  checkRootRule(flags.rootRule, report, answers.mode);
  const importTarget = await resolveImportTarget({
    format: manifest.format,
    answers,
    from: flags.from,
    recorded: installed?.record.importTarget ?? state?.importTarget,
    flags,
  });
  answers = applyUnlistedImportTarget(answers, manifest.format, importTarget);
  const { usesLocalTargets, active } = resolveActiveTargets(run, answers, projectConfig);
  // In harness-neutral `ignore` mode, `.rulesync/` sources and `.ownctx/record.json` stay
  // harness-invariant; active developer targets go only to `rulesync.local.jsonc`, Rulesync
  // commands, and setup prompts.
  const sourceAnswers: Answers = usesLocalTargets ? { ...answers, harnesses: [] } : answers;
  return { answers, sourceAnswers, usesLocalTargets, active, importTarget };
}

function shouldSyncLocal(
  usesLocalTargets: boolean,
  run: Run,
  projectConfig: ReturnType<typeof readProjectConfig>,
): boolean {
  if (!usesLocalTargets) return false;
  if (run.installed === null || run.change?.switching?.from === "native") return true;
  if (run.flags.harness !== undefined && run.flags.harness.length > 0) return true;
  return (
    projectConfig.hasLocal ||
    (run.state?.answers.harnesses.length ?? 0) > 0 ||
    projectConfig.own.length > 0
  );
}

async function dispatchInit(options: {
  readonly run: Run;
  readonly tree: Tree;
  readonly runState: PreparedRunState;
  readonly resolved: ResolvedAnswers;
  readonly rulesync: Rulesync | null;
  readonly known: Awaited<ReturnType<typeof probeKnownTargets>>;
  readonly setupFiles: readonly string[];
  readonly prunedSetup: readonly string[];
  readonly out: Output;
}): Promise<Initialized | null> {
  const { run, tree, runState, resolved, rulesync, known, setupFiles, prunedSetup, out } = options;
  const { root, flags, records, installed, state, persistence, template, change, scope } = run;
  const { projectConfig, report } = runState;
  const { answers, sourceAnswers, usesLocalTargets, active, importTarget } = resolved;
  const templateId = template.manifest.id;
  const init = {
    root,
    version: pkg.version,
    tree,
    state,
    records,
    installed,
    templateId,
    persistence,
    otherBases: otherTemplateBases(root, records, templateId),
    flags,
    templateDir: template.dir,
    importTarget,
    scope,
    batch: change?.batch,
    answers: sourceAnswers,
    rulesync,
    checkPlan: change?.checkPlan,
    switching: change?.switching,
    recordRulesync: change?.targetTemplate === undefined ? undefined : records.rulesync,
    ...(setupFiles.length === 0 ? {} : { setupFiles }),
    ...(prunedSetup.length === 0 ? {} : { pruned: prunedSetup }),
  };
  const done: Initialized = {
    id: templateId,
    persistence,
    answers: sourceAnswers,
    first: installed === null,
    setupFiles,
    template: template.pin,
  };
  const detected = [...new Set(report.harnesses)];
  if (answers.mode === "native") {
    return (await initHarness({ ...init, detected, template: template.pin }, out)) ? done : null;
  }
  // Mode rulesync always runs rulesync (`usesRulesync`, engines.ts), so `resolveRunRulesync` found one.
  if (rulesync === null) throw new Error("mode rulesync with no rulesync found");

  const found = { known, report, rulesync };
  const { targets } = projectTargets({
    answers: sourceAnswers,
    recorded: state?.answers ?? null,
    own: projectConfig.own,
    found,
    chosenOverride: active,
  });
  const sources = {
    ...init,
    rulesync,
    found,
    existing: projectConfig.existing,
    targets,
    syncLocal: shouldSyncLocal(usesLocalTargets, run, projectConfig),
    template: template.pin,
    detected,
  };
  return (await initSources(sources, out)) ? done : null;
}

/** Executes a prepared single-template install run, returning what it wrote or null when unchanged. */
export async function initWith(run: Run, out: Output): Promise<Initialized | null> {
  const { root, flags, records, installed, state, persistence, template, change, scope, settings } =
    run;
  const tree = await openTree(root);
  const runState = await prepareRunState({
    root,
    tree,
    flags,
    records,
    installed,
    state,
    persistence,
    template,
    switching: change?.switching,
    scope,
    policy: settings.policy ?? {},
  });
  const resolved = await resolveRunAnswers(run, runState);
  const rulesync = await resolveRunRulesync({
    root,
    flags,
    persistence,
    template,
    switching: change?.switching,
    answers: resolved.answers,
    out,
  });
  const probeTargets = [
    ...new Set([
      ...resolved.active,
      ...runState.projectConfig.own,
      ...runState.report.harnesses,
      ...runState.report.shared.flatMap((folder) => folder.targets),
    ]),
  ];
  const known = await probeKnownTargets(probeTargets, rulesync, { global: scope === "user" });
  const { setupFiles, prunedSetup } = await planSetupFiles({
    flags,
    installed,
    template,
    scope,
    tree,
    answers: resolved.answers,
    active: resolved.active,
    usesLocalTargets: resolved.usesLocalTargets,
    rulesync,
  });
  return dispatchInit({
    run,
    tree,
    runState,
    resolved,
    rulesync,
    known,
    setupFiles,
    prunedSetup,
    out,
  });
}
