// Plans a single-template upgrade before preview: 3-way file reconciliation from
// `.ownctx/bases/<id>.json`, dropped-source cleanup preserving other templates' shared entries,
// updated record/base/local config files, and `$GIT_COMMON_DIR/info/exclude` updates.
import pkg from "../../../package.json" with { type: "json" };
import { filesUnder } from "../../core/files.ts";
import { type ExternalFileEdit, planGitExcludeUpdate } from "../../core/ignore-block.ts";
import type { Output, WriteFlags } from "../../core/output.ts";
import { otherTemplateBases, writeTemplateBase } from "../../core/record.ts";
import { effectiveScope } from "../../core/scope.ts";
import type { Manifest } from "../../core/schemas/manifest-schema.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type AllRecords,
  type Answers,
  baseFile,
  ignoresGenerated,
  type InstalledTemplate,
  type Persistence,
  type TemplatePin,
  type TemplateRecordView,
  RECORD_LOCAL_FILE,
  templateSetupDir,
} from "../../core/schemas/record-schema.ts";
import { openTree, type Tree } from "../../core/tree.ts";
import { checkTrackedCollisions } from "../install/install-gitignored.ts";
import { toTemplateView, upsertDirectoryRecord } from "../install/install-reconcile.ts";
import { isRootSource } from "../template-render/template-render-entries.ts";
import type { Rulesync } from "../rulesync/rulesync-install.ts";
import {
  RULESYNC_CONFIG_FILE,
  RULESYNC_LOCAL_CONFIG_FILE,
  rulesyncGeneratedPathsIfAvailable,
} from "../rulesync/rulesync-plan.ts";
import { copiesOf } from "../rulesync/rulesync-reconcile-copies.ts";
import {
  checkFileOwnershipCollisions,
  otherRulesyncBasePaths,
  syncUpgradeLocalConfig,
  upgradeTargetContext,
} from "../rulesync/rulesync-reconcile-sources.ts";
import { planUpgrade } from "./reconcile-files.ts";
import { resolveRulesyncForUpgrade } from "./reconcile-next.ts";
import type { Plan } from "./reconcile-plan.ts";
import { type RecordedSide, type Renders, rendersOf } from "./reconcile-renders.ts";
import { warnIfUnreviewable } from "./reconcile-review.ts";
import { upgradeAnswers } from "./reconcile-upgrade-answers.ts";

/** Subset of upgrade CLI flags required for planning one template's upgrade. */
export interface UpgradePlanFlags extends WriteFlags {
  readonly var?: Readonly<Record<string, string>>;
  readonly rulesyncVersion?: string | undefined;
  readonly scope?: TargetScope | undefined;
  readonly user?: boolean;
}

export interface PlannedUpgrade {
  /** The installed rulesync; null for a template in a harness's own format, which runs none. */
  readonly rulesync: Rulesync | null;
  readonly tree: Tree;
  readonly plan: Plan;
  /** Synthetic single-template record view for trust and report builders. */
  readonly state: TemplateRecordView;
  /** The template ID being upgraded. */
  readonly templateId: string;
  /** Persistence store (`"committed"` or `"gitignored"`) for this template. */
  readonly persistence: Persistence;
  /** The previous merge base map (used for reverse-merging dropped user-scope shared configs). */
  readonly base: ReadonlyMap<string, string>;
  /** The template's side of the write, stored as the next merge base. */
  readonly next: ReadonlyMap<string, string>;
  /** Generated copies of removed sources, deleted with them. */
  readonly copies: readonly string[];
  /** Planned external-to-`Tree` edits (such as `$GIT_COMMON_DIR/info/exclude` for gitignored templates). */
  readonly externalEdits: readonly ExternalFileEdit[];
  /** The answers it renders with and records: the recorded ones, each variable they lacked filled. */
  readonly answers: Answers;
  /** Effective target scope (`"user"` or `"project"`). */
  readonly scope: TargetScope;
}

interface NextTemplate {
  readonly dir: string;
  readonly manifest: Manifest;
  readonly pin: TemplatePin;
}

// Generated copies of dropped sources in mode rulesync; empty in mode native or without rulesync.
function droppedCopies(options: {
  readonly root: string;
  readonly answers: Answers;
  readonly rulesyncTargets: readonly string[];
  readonly rulesync: Rulesync | null;
  readonly removed: readonly string[];
  readonly renders: Pick<Renders, "base" | "next">;
  readonly tree: Tree;
  readonly otherRulesyncPaths: readonly string[];
  readonly otherBases: readonly ReadonlyMap<string, string>[];
}) {
  const {
    root,
    answers,
    rulesyncTargets,
    rulesync,
    removed,
    renders,
    tree,
    otherRulesyncPaths,
    otherBases,
  } = options;
  if (answers.mode === "native" || rulesync === null) {
    return Promise.resolve({ deleted: [] as string[], kept: [] as string[] });
  }
  const remaining = new Set([...renders.next.keys(), ...otherRulesyncPaths]);
  return copiesOf({
    root,
    removed,
    base: renders.base,
    targets: rulesyncTargets,
    rulesync,
    tree,
    remaining,
    otherBases,
  });
}

function collectOtherGitignoredPaths(
  root: string,
  records: AllRecords,
  excludeId: string,
): Set<string> {
  const otherGitignored = records.templates.filter(
    (entry) => entry.id !== excludeId && entry.persistence === "gitignored",
  );
  const paths = new Set<string>(otherGitignored.map((entry) => baseFile(entry.id)));
  for (const base of otherTemplateBases(root, { templates: otherGitignored })) {
    for (const path of base.keys()) paths.add(path);
  }
  return paths;
}

// Plans updated `$GIT_COMMON_DIR/info/exclude` entries when upgrading a personal gitignored template.
async function planGitignoredExcludeForUpgrade(options: {
  readonly root: string;
  readonly installed: InstalledTemplate;
  readonly records: AllRecords;
  readonly answers: Answers;
  readonly activeTargets: readonly string[];
  readonly base: ReadonlyMap<string, string>;
  readonly next: ReadonlyMap<string, string>;
  readonly force: boolean;
  readonly out: Pick<Output, "warn">;
}): Promise<readonly ExternalFileEdit[]> {
  const { root, installed, records, answers, activeTargets, base, next, force, out } = options;
  const generatedNext =
    answers.mode === "rulesync"
      ? await rulesyncGeneratedPathsIfAvailable(root, next, activeTargets)
      : [];
  const nextOwned = [...next.keys(), ...generatedNext];
  const { tracked } = await checkTrackedCollisions({ root, paths: nextOwned, force, out });
  const otherGitignoredPaths = collectOtherGitignoredPaths(root, records, installed.id);

  const droppedPaths = new Set<string>();
  for (const path of base.keys()) {
    if (!next.has(path) && !otherGitignoredPaths.has(path)) droppedPaths.add(path);
  }

  const additions = new Set<string>([RECORD_LOCAL_FILE, baseFile(installed.id)]);
  const setupDir = templateSetupDir(installed.id);
  if (filesUnder(root, setupDir).length > 0) additions.add(`${setupDir}/`);
  for (const path of nextOwned) {
    if (!tracked.has(path)) additions.add(path);
  }
  if (answers.mode === "rulesync") {
    if (!tracked.has(RULESYNC_CONFIG_FILE)) additions.add(RULESYNC_CONFIG_FILE);
    if (!tracked.has(RULESYNC_LOCAL_CONFIG_FILE)) additions.add(RULESYNC_LOCAL_CONFIG_FILE);
  }

  return planGitExcludeUpdate(root, { remove: droppedPaths, add: additions });
}

interface PlannedOptions {
  readonly root: string;
  readonly installed: InstalledTemplate;
  readonly records: AllRecords;
  readonly next: NextTemplate;
  readonly flags: UpgradePlanFlags;
  readonly out: Output;
}

async function prepareUpgradeContext(options: PlannedOptions) {
  const { root, installed, records, next, flags, out } = options;
  const rawState = toTemplateView(installed, records);
  // Personal gitignored mode never edits package.json: restrict any new rulesync install to global.
  const state: TemplateRecordView =
    installed.persistence === "gitignored" && rawState.answers.mode === "rulesync"
      ? { ...rawState, answers: { ...rawState.answers, channel: "global" } }
      : rawState;
  const scope = effectiveScope({ scope: flags.scope, user: flags.user }, records);
  const rulesync = await resolveRulesyncForUpgrade(root, state, {
    flags,
    format: next.manifest.format,
    range: next.manifest.rulesync,
    version: flags.rulesyncVersion,
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  const tree = await openTree(root);
  const targetCtx = upgradeTargetContext(tree, state, scope);
  const resolvedAnswers = await upgradeAnswers(root, state.answers, next.manifest, flags.var);
  // Keep `.rulesync/` and `.ownctx/bases/<id>.json` harness-invariant in `ignore` mode across
  // contributors with different local harnesses.
  const usesLocalHarnesses = scope !== "user" && ignoresGenerated(resolvedAnswers);
  const answers: Answers = usesLocalHarnesses
    ? { ...resolvedAnswers, harnesses: [] }
    : resolvedAnswers;
  return { state, scope, rulesync, tree, targetCtx, answers };
}

type PreparedContext = Awaited<ReturnType<typeof prepareUpgradeContext>>;

async function finalizeUpgradePlan(
  options: PlannedOptions,
  prepared: PreparedContext,
  renders: Renders,
  plan: Plan,
): Promise<PlannedUpgrade> {
  const { root, installed, records, next, flags, out } = options;
  const { state, scope, rulesync, tree, targetCtx, answers } = prepared;
  const { persistence } = installed;
  const copies =
    scope === "user"
      ? { deleted: [] as string[], kept: [] as string[] }
      : await droppedCopies({
          root,
          answers,
          rulesyncTargets: targetCtx.stored.length > 0 ? targetCtx.stored : targetCtx.active,
          rulesync,
          removed: plan.removed,
          renders,
          tree,
          otherRulesyncPaths: otherRulesyncBasePaths(root, records, installed.id),
          otherBases: renders.otherBases ?? [],
        });

  upsertDirectoryRecord(tree, {
    version: pkg.version,
    persistence,
    scope,
    templateId: installed.id,
    pin: next.pin,
    format: next.manifest.format,
    answers,
    importTarget: installed.record.importTarget,
    rulesyncVersion: rulesync?.version ?? records.rulesync,
    records,
    existingBase: installed.record.base,
  });
  // Write the updated base into the tree before review so warnIfUnreviewable sees every metadata change.
  writeTemplateBase(tree, installed.id, renders.next, persistence);
  await warnIfUnreviewable({
    root,
    paths: tree.listChanges().map((change) => change.path),
    flags,
    out,
    skipIgnored: persistence === "gitignored",
  });
  for (const path of copies.deleted) tree.delete(path);
  await syncUpgradeLocalConfig({ root, tree, targetCtx, state, answers, scope });

  const externalEdits =
    persistence === "gitignored" && scope !== "user"
      ? await planGitignoredExcludeForUpgrade({
          root,
          installed,
          records,
          answers,
          activeTargets: targetCtx.active,
          base: renders.base,
          next: renders.next,
          force: flags.force === true,
          out,
        })
      : [];

  return {
    rulesync,
    tree,
    plan: { ...plan, kept: [...new Set([...plan.kept, ...copies.kept])] },
    state,
    templateId: installed.id,
    persistence,
    base: renders.base,
    next: renders.next,
    copies: copies.deleted,
    externalEdits,
    answers,
    scope,
  };
}

/**
 * Plans the upgrade of one installed template `installed` in `root` to `next`, recorded in a Tree
 * with multi-template metadata, ownership, and base protection.
 */
export async function planSingleUpgrade(options: PlannedOptions): Promise<PlannedUpgrade> {
  const { root, installed, records, next, flags, out } = options;
  const prepared = await prepareUpgradeContext(options);
  const { state, scope, rulesync, tree, targetCtx, answers } = prepared;
  const recorded: RecordedSide = {
    id: installed.id,
    ownctx: state.ownctx,
    base: installed.record.base,
    answers: state.answers,
    importTarget: installed.record.importTarget,
  };
  const renders = await rendersOf(root, { answers, recorded }, rulesync, {
    out,
    templateDir: next.dir,
    importTarget: installed.record.importTarget,
    scope,
    otherBases: otherTemplateBases(root, records, installed.id),
  });

  if (records.templates.length > 1) {
    await checkFileOwnershipCollisions({
      root,
      templateId: installed.id,
      mode: answers.mode,
      next: renders.next,
      records,
      isMerged: (path) => renders.shapes?.has(path) === true || isRootSource(path),
      rulesync,
      activeTargets: targetCtx.active,
      scope,
      force: flags.force === true,
      tree,
      out,
    });
  }

  const plan = await planUpgrade({
    root,
    renders,
    tree,
    rulesync,
    targetsOverride: targetCtx.active,
  });
  return finalizeUpgradePlan(options, prepared, renders, plan);
}
