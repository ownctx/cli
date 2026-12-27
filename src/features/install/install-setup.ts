// Install runtime preparation: surveys pre-prompt project state, resolves the Rulesync runtime,
// and plans `.ownctx/setup/` prompt writes and removals for added/removed template modules.
import { existsSync } from "node:fs";
import { inGit as isInsideGit } from "../../core/git.ts";
import { canAsk, type Output } from "../../core/output.ts";
import type { ManagedPolicy } from "../../core/schemas/config-schema.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type AllRecords,
  type Answers,
  type InstalledTemplate,
  type Persistence,
  type TemplateRecordView,
  templateModuleSetupFile,
  templateSetupFile,
} from "../../core/schemas/record-schema.ts";
import type { Tree } from "../../core/tree.ts";
import type { Layout } from "../../engines/engine.ts";
import { engineFor, usesRulesync } from "../../engines/engines.ts";
import type { DetectReport } from "../detect/detect.ts";
import { renderModuleSetups, renderSetup } from "../template-render/template-render.ts";
import { harnessLayout } from "../rulesync/rulesync-install-native.ts";
import type { installSources } from "../rulesync/rulesync-install-source-plan.ts";
import {
  ensureRulesyncForRun,
  readRulesyncConfigs,
  survey,
} from "../rulesync/rulesync-install-targets.ts";
import { type Rulesync, ensureRulesync } from "../rulesync/rulesync-install.ts";
import type { ChosenTemplate } from "../templates/templates-choice.ts";
import { type CoexistenceResolution, resolveGitignoredCoexistence } from "./install-gitignored.ts";
import { askNativeHarnessChoice } from "./install-setup-prompts.ts";
import { type InstallFlags, isDirectHarness } from "./install-questions.ts";
import { checkRootRule } from "./install-select.ts";

const EMPTY_REPORT: DetectReport = {
  harnesses: [],
  shared: [],
  agentFiles: [],
  personal: [],
  nested: [],
  folderFiles: [],
  packageManager: null,
  manifests: [],
  lockfiles: [],
  runners: [],
  mise: null,
  taskfile: null,
  workspaces: [],
  ci: [],
  gitHooks: [],
  rulesync: false,
  rootRule: false,
};

const EMPTY_PROJECT_CONFIG: ReturnType<typeof readRulesyncConfigs> = {
  existing: {},
  own: [],
  local: {},
  localTargets: [],
  hasLocal: false,
};

/** Pre-prompt project state prepared before resolving answers. */
export interface PreparedRunState {
  readonly projectConfig: ReturnType<typeof readRulesyncConfigs>;
  readonly report: DetectReport;
  readonly inGit: boolean;
  readonly effectiveFlags: InstallFlags;
}

function resolveEffectiveFlags(options: {
  readonly flags: InstallFlags;
  readonly persistence: Persistence;
  readonly installed: InstalledTemplate | null;
  readonly records: AllRecords;
  readonly coexistence: CoexistenceResolution;
  readonly direct: boolean;
}): InstallFlags {
  const { flags, persistence, installed, records, coexistence, direct } = options;
  const baseFlags: InstallFlags =
    persistence === "gitignored" && flags.gitignored === undefined
      ? { ...flags, gitignored: true }
      : flags;
  if (coexistence.forcedMode !== undefined) {
    return { ...baseFlags, mode: coexistence.forcedMode, harness: coexistence.forcedHarness };
  }
  // When adding another `rulesync` template to a directory that already has `rulesync` settings,
  // default to the directory's channel and generated mode unless explicitly overridden.
  const adoptDirectoryRulesync =
    installed === null &&
    !direct &&
    persistence !== "gitignored" &&
    records.channel !== undefined &&
    records.generated !== undefined &&
    flags.mode !== "native";
  if (adoptDirectoryRulesync) {
    return {
      ...baseFlags,
      rulesyncInstall: flags.rulesyncInstall ?? records.channel,
      generated: flags.generated ?? records.generated,
    };
  }
  return baseFlags;
}

function isDirectInstall(options: {
  readonly flags: InstallFlags;
  readonly state: TemplateRecordView | null;
  readonly format: string;
  readonly switching: Parameters<typeof installSources>[0]["switching"];
}): boolean {
  const { flags, state, format, switching } = options;
  if (switching !== undefined) return false;
  if (!isDirectHarness(flags, format)) return false;
  if (state === null) return true;
  return state.answers.mode === "native" && !usesRulesync(format, state.answers);
}

async function detectInGit(
  root: string,
  scope: TargetScope,
  flags: InstallFlags,
  rootExists: boolean,
): Promise<boolean> {
  if (scope === "user" || !rootExists) return false;
  if (!canAsk(flags)) return true;
  return isInsideGit(root);
}

/** Surveys pre-prompt project state, git context, and `--gitignored` coexistence rules. */
export async function prepareRunState(options: {
  readonly root: string;
  readonly tree: Tree;
  readonly flags: InstallFlags;
  readonly records: AllRecords;
  readonly installed: InstalledTemplate | null;
  readonly state: TemplateRecordView | null;
  readonly persistence: Persistence;
  readonly template: ChosenTemplate;
  readonly switching: Parameters<typeof installSources>[0]["switching"];
  readonly scope: TargetScope;
  readonly policy: ManagedPolicy;
}): Promise<PreparedRunState> {
  const {
    root,
    tree,
    flags,
    records,
    installed,
    state,
    persistence,
    template,
    switching,
    scope,
    policy,
  } = options;
  const { manifest } = template;
  const rootExists = existsSync(root);
  const direct = isDirectInstall({ flags, state, format: manifest.format, switching });
  const skipScan = direct || !rootExists;
  const projectConfig = skipScan ? EMPTY_PROJECT_CONFIG : readRulesyncConfigs(tree);
  // Pre-install detection reads the minimal marker table so rulesync never runs before prompts.
  const { report } = skipScan ? { report: EMPTY_REPORT } : await survey(root, { records, state });
  const inGit = await detectInGit(root, scope, flags, rootExists);
  const coexistence =
    persistence === "gitignored" && switching === undefined
      ? await resolveGitignoredCoexistence({
          root,
          flags,
          manifest,
          records,
          report,
          localTargets: projectConfig.localTargets,
          askHarness: (initial, only) => askNativeHarnessChoice(initial, only, policy),
        })
      : { committedRulesync: false };
  checkRootRule(
    flags.rootRule,
    report,
    direct ? "native" : (coexistence.forcedMode ?? flags.mode ?? state?.answers.mode),
  );
  return {
    projectConfig,
    report,
    inGit,
    effectiveFlags: resolveEffectiveFlags({
      flags,
      persistence,
      installed,
      records,
      coexistence,
      direct,
    }),
  };
}

/** Resolves the Rulesync binary for an install run, keeping `--gitignored` installs on `global`. */
export async function resolveRunRulesync(options: {
  readonly root: string;
  readonly flags: InstallFlags;
  readonly persistence: Persistence;
  readonly template: ChosenTemplate;
  readonly switching: Parameters<typeof installSources>[0]["switching"];
  readonly answers: Answers;
  readonly out: Output;
}): Promise<Rulesync | null> {
  const { root, flags, persistence, template, switching, answers, out } = options;
  const onWarn = (message: string): void => {
    out.warn([message]);
  };
  if (persistence === "gitignored") {
    // Personal `--gitignored` mode reuses an installed repo-local binary read-only while
    // restricting any new Rulesync install to `global` so `package.json` is never modified.
    if (switching === undefined && !usesRulesync(template.manifest.format, answers)) {
      return null;
    }
    return ensureRulesync(root, {
      flags,
      channel: "global",
      range: template.manifest.rulesync,
      version: flags.rulesyncVersion,
      onWarn,
    });
  }
  return ensureRulesyncForRun(root, answers, {
    flags,
    format: template.manifest.format,
    range: template.manifest.rulesync,
    version: flags.rulesyncVersion,
    switching,
    onWarn,
  });
}

async function setupLayout(
  format: string,
  answers: Answers,
  rulesync: Rulesync | null,
): Promise<Layout | undefined> {
  if (!engineFor(format).runsRulesync) return undefined;
  if (answers.mode === "rulesync") return engineFor("rulesync").layout ?? undefined;
  if (rulesync === null) return undefined;
  return harnessLayout(answers, rulesync);
}

async function writeSetupFiles(options: {
  readonly template: ChosenTemplate;
  readonly scope: TargetScope;
  readonly tree: Tree;
  readonly setupAnswers: Answers;
  readonly rulesync: Rulesync | null;
  readonly needRootSetup: boolean;
  readonly addedModules: readonly string[];
  readonly needModuleSetups: boolean;
}): Promise<readonly string[]> {
  const {
    template,
    scope,
    tree,
    setupAnswers,
    rulesync,
    needRootSetup,
    addedModules,
    needModuleSetups,
  } = options;
  const templateId = template.manifest.id;
  const layout = await setupLayout(template.manifest.format, setupAnswers, rulesync);
  const renderOptions = {
    answers: setupAnswers,
    scope,
    ...(layout === undefined ? {} : { layout }),
    templateDir: template.dir,
  };
  const written: string[] = [];
  if (needRootSetup) {
    const content = renderSetup(renderOptions);
    if (content !== null) {
      const path = templateSetupFile(templateId);
      tree.write(path, content);
      written.push(path);
    }
  }
  if (needModuleSetups) {
    for (const [module, content] of renderModuleSetups(renderOptions, addedModules)) {
      const path = templateModuleSetupFile(templateId, module);
      tree.write(path, content);
      written.push(path);
    }
  }
  return written;
}

function pruneRemovedSetupFiles(
  tree: Tree,
  templateId: string,
  removedModules: readonly string[],
): readonly string[] {
  const pruned: string[] = [];
  for (const module of removedModules) {
    const path = templateModuleSetupFile(templateId, module);
    if (tree.read(path) !== null) {
      tree.delete(path);
      pruned.push(path);
    }
  }
  return pruned;
}

/** Renders root/module setup prompts into `tree` and deletes setup prompts for removed modules. */
export async function planSetupFiles(options: {
  readonly flags: InstallFlags;
  readonly installed: InstalledTemplate | null;
  readonly template: ChosenTemplate;
  readonly scope: TargetScope;
  readonly tree: Tree;
  readonly answers: Answers;
  readonly active: readonly string[];
  readonly usesLocalTargets: boolean;
  readonly rulesync: Rulesync | null;
}): Promise<{ readonly setupFiles: readonly string[]; readonly prunedSetup: readonly string[] }> {
  const { flags, installed, template, scope, tree, answers, active, usesLocalTargets, rulesync } =
    options;
  const { manifest } = template;
  const previousModules = new Set(installed?.record.modules ?? []);
  const addedModules = answers.modules.filter((module) => !previousModules.has(module));
  const removedModules = (installed?.record.modules ?? []).filter(
    (module) => !answers.modules.includes(module),
  );
  const needRootSetup =
    flags.noMetadata !== true && installed === null && manifest.setup !== undefined;
  const needModuleSetups =
    flags.noMetadata !== true &&
    addedModules.some((module) => manifest.modules[module]?.setup !== undefined);
  const setupFiles =
    needRootSetup || needModuleSetups
      ? await writeSetupFiles({
          template,
          scope,
          tree,
          setupAnswers: usesLocalTargets ? { ...answers, harnesses: active } : answers,
          rulesync,
          needRootSetup,
          addedModules,
          needModuleSetups,
        })
      : [];
  const prunedSetup = pruneRemovedSetupFiles(tree, manifest.id, removedModules);
  return { setupFiles, prunedSetup };
}
