// Mode-rulesync source reconciliation helpers: `rulesync.jsonc` / `rulesync.local.jsonc` target
// and feature sync, cross-template file ownership collision checks, and force-transfer cleanup.
import { filesUnder } from "../../core/files.ts";
import { isGitRepoRoot } from "../../core/git.ts";
import { CliError, type Output } from "../../core/output.ts";
import { readVerifiedBase } from "../../core/record.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type AllRecords,
  type Answers,
  ignoresGenerated,
  type InstalledTemplate,
  type TemplateRecordView,
} from "../../core/schemas/record-schema.ts";
import type { Tree } from "../../core/tree.ts";
import {
  activeTargets,
  type Config,
  droppedFeatures,
  LOCAL_CONFIG_FILE,
  readConfig,
  readLocalConfig,
  storedLocalTargets,
  targetsOf,
  writeConfig,
  writeLocalConfig,
} from "../../engines/rulesync/rulesync-config.ts";
import { shippedFeatures } from "../../engines/rulesync/rulesync-kinds.ts";
import type { PlanWrite } from "../../engines/rulesync/rulesync-paths.ts";
import { findRulesync, type Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import { isShared } from "../../engines/rulesync/rulesync-shared.ts";
import type { InstallPlan } from "../install/install-types.ts";
import { isRootSource } from "../template-render/template-render-entries.ts";
import { dryRunGeneratedPaths } from "./rulesync-reconcile-copies.ts";
import { type CheckedRender, checkedRender } from "./rulesync-render-validate.ts";

/** Snapshot of `rulesync.jsonc` / `rulesync.local.jsonc` targets read before an upgrade mutates `tree`. */
export interface UpgradeTargetContext {
  readonly existingBefore: Config;
  readonly hasLocalBefore: boolean;
  readonly stored: readonly string[];
  readonly active: readonly string[];
}

/** Resolves stored and active targets for an upgrade before `tree` edits `rulesync.jsonc`. */
export function upgradeTargetContext(
  tree: Pick<Tree, "read">,
  state: TemplateRecordView,
  scope: TargetScope,
): UpgradeTargetContext {
  const existingBefore = readConfig(tree);
  const local = readLocalConfig(tree);
  const hasLocalBefore = tree.read(LOCAL_CONFIG_FILE) !== null;
  if (scope === "user" || !ignoresGenerated(state.answers)) {
    const targets = [...new Set([...targetsOf(existingBefore), ...state.answers.harnesses])];
    return { existingBefore, hasLocalBefore, stored: targets, active: targets };
  }
  const stored = storedLocalTargets({
    local,
    recordedHarnesses: state.answers.harnesses,
    existing: existingBefore,
  });
  const active = activeTargets({ stored });
  return { existingBefore, hasLocalBefore, stored, active };
}

/** Resolves the effective project or user Rulesync targets for `answers` from `tree`. */
export function effectiveTargetsFor(
  tree: Pick<Tree, "read">,
  answers: Answers,
  options: {
    readonly scope?: TargetScope | undefined;
    readonly fallback?: boolean | undefined;
    readonly existing?: Config | undefined;
  } = {},
): string[] {
  const existing = options.existing ?? readConfig(tree);
  if (options.scope !== "user" && ignoresGenerated(answers)) {
    const stored = storedLocalTargets({
      local: readLocalConfig(tree),
      recordedHarnesses: answers.harnesses,
      existing,
    });
    return options.fallback === true ? activeTargets({ stored }) : stored;
  }
  return [...new Set([...targetsOf(existing), ...answers.harnesses])];
}

/**
 * The sources under `.rulesync/` once `tree`'s changes are applied to the project at `root`: those on
 * disk the tree does not delete, and those it creates.
 */
export function sourcesLeft(root: string, tree: Pick<Tree, "listChanges">): string[] {
  const changes = tree.listChanges().filter((change) => change.path.startsWith(".rulesync/"));
  const deleted = new Set(changes.filter((c) => c.kind === "delete").map((c) => c.path));
  const created = changes.filter((c) => c.kind === "create").map((c) => c.path);
  const disk = filesUnder(root, ".rulesync").map((rel) => `.rulesync/${rel}`);
  return [...new Set([...disk.filter((path) => !deleted.has(path)), ...created])];
}

/**
 * Records in `tree` rulesync.jsonc for `answers` with the features `render` ships and needs, and those
 * it turns off (`droppedFeatures`).
 */
export function carryConfig(options: {
  readonly tree: Tree;
  readonly answers: Answers;
  readonly render: Pick<CheckedRender, "features">;
  readonly dropped: readonly string[];
  readonly global?: boolean | undefined;
}): void {
  const { tree, answers, render, dropped, global } = options;
  const isUser = global === true;
  const usesLocalTargets = !isUser && ignoresGenerated(answers);
  const targets = usesLocalTargets
    ? []
    : effectiveTargetsFor(tree, answers, {
        scope: isUser ? "user" : "project",
        fallback: true,
      });
  writeConfig(tree, {
    existing: readConfig(tree),
    targets,
    template: {
      shipped: render.features,
      dropped,
    },
    global: isUser,
    omitTargets: usesLocalTargets,
  });
}

/**
 * Synchronizes gitignored `rulesync.local.jsonc` after `warnIfUnreviewable` on an upgrade in
 * `rulesync` + `ignore` project scope when `rulesync.local.jsonc` already existed or existing
 * `record.json`/`rulesync.jsonc` targets existed (migrating repositories with committed targets
 * and syncing features without creating `rulesync.local.jsonc` on a fresh clone with none).
 */
export async function syncUpgradeLocalConfig(options: {
  readonly root: string;
  readonly tree: Tree;
  readonly targetCtx: UpgradeTargetContext;
  readonly state: TemplateRecordView;
  readonly answers: Answers;
  readonly scope: TargetScope;
}): Promise<void> {
  const { root, tree, targetCtx, state, answers, scope } = options;
  if (scope === "user" || !ignoresGenerated(answers)) return;
  const shouldSync =
    targetCtx.hasLocalBefore ||
    state.answers.harnesses.length > 0 ||
    targetsOf(targetCtx.existingBefore).length > 0;
  if (!shouldSync) return;
  const gitexclude = await isGitRepoRoot(root);
  writeLocalConfig(tree, readConfig(tree), targetCtx.active, { gitexclude });
}

/**
 * The features of the sources at `base` that next's (`next`) turns off, those of a source left in the
 * project at `root` once `tree`'s changes are applied (and any other installed `rulesync` templates'
 * bases) kept.
 */
export const droppedIn = (
  root: string,
  tree: Pick<Tree, "listChanges">,
  sides: { readonly base: ReadonlyMap<string, string>; readonly next: ReadonlyMap<string, string> },
  otherPaths: readonly string[] = [],
): string[] =>
  droppedFeatures(
    [...sides.base.keys()],
    [...sides.next.keys()],
    [...sourcesLeft(root, tree), ...otherPaths],
  );

/** Returns all `.rulesync/` base paths owned by installed `rulesync` templates other than `excludeId`. */
export function otherRulesyncBasePaths(
  root: string,
  records: AllRecords,
  excludeId?: string,
): string[] {
  const paths: string[] = [];
  for (const entry of records.templates) {
    if (entry.id === excludeId || entry.record.mode !== "rulesync") continue;
    const base = readVerifiedBase(root, entry.id, entry.record.base).files;
    for (const path of base.keys()) {
      if (path.startsWith(".rulesync/")) paths.push(path);
    }
  }
  return paths;
}

/** Unions shipped Rulesync features across the current render and all other installed `rulesync` templates. */
export const unionShippedFeatures = (
  renderFeatures: readonly string[],
  otherPaths: readonly string[],
): string[] => [...new Set([...renderFeatures, ...shippedFeatures(otherPaths)])];

/**
 * Resolves conflicts for paths whose ownership was force-transferred (`--force`): when disk still
 * matches the previous owner's base, drops the staged conflict and writes the incoming template's
 * content directly into `tree`.
 */
export function applyTransferredConflicts(
  tree: Pick<Tree, "read" | "write">,
  planned: Pick<InstallPlan, "plan" | "next">,
  transferred: ReadonlyMap<string, string>,
): void {
  if (transferred.size === 0 || planned.plan.conflicts.length === 0) return;
  for (const [path, ownerBase] of transferred) {
    const idx = planned.plan.conflicts.findIndex((c) => c.path === path);
    const disk = tree.read(path);
    const nextContent = planned.next.get(path);
    if (idx >= 0 && disk === ownerBase && nextContent !== undefined) {
      planned.plan.conflicts.splice(idx, 1);
      tree.write(path, nextContent);
    }
  }
}

function collisionForWrites(
  writes: readonly PlanWrite[],
  against: ReadonlyMap<string, string>,
  isMerged: (path: string) => boolean,
  onCollision: (path: string) => void,
): void {
  for (const { path, feature } of writes) {
    if (!against.has(path)) continue;
    if (isShared(path, feature) || isMerged(path)) continue;
    onCollision(path);
  }
}

interface FileOwnershipOptions {
  readonly root: string;
  readonly templateId: string;
  readonly mode: "rulesync" | "native";
  readonly next: ReadonlyMap<string, string>;
  readonly records: AllRecords;
  readonly isMerged: (path: string) => boolean;
  readonly rulesync: Rulesync | null;
  readonly activeTargets: readonly string[];
  readonly scope: TargetScope;
  readonly force: boolean;
  readonly tree: Pick<Tree, "read">;
  readonly out: Pick<Output, "warn">;
}

async function collectCrossModeCollisions(
  options: Pick<FileOwnershipOptions, "mode" | "next" | "isMerged" | "tree" | "activeTargets">,
  other: InstalledTemplate,
  otherBase: ReadonlyMap<string, string>,
  helpers: {
    readonly ensureRulesync: () => Promise<Rulesync | null>;
    readonly getIncomingGenerated: () => Promise<readonly PlanWrite[]>;
  },
): Promise<string[]> {
  const collided: string[] = [];
  if (other.record.mode === "rulesync" && options.mode === "native") {
    const bin = await helpers.ensureRulesync();
    if (bin === null) return collided;
    const targets = resolveCollisionTargets(
      options.tree,
      options.activeTargets,
      other.record.harnesses,
    );
    const writes = await dryRunGeneratedPaths(otherBase, targets, bin);
    collisionForWrites(writes, options.next, options.isMerged, (path) => collided.push(path));
    return collided;
  }
  if (other.record.mode === "native" && options.mode === "rulesync") {
    const writes = await helpers.getIncomingGenerated();
    collisionForWrites(writes, otherBase, options.isMerged, (path) => collided.push(path));
  }
  return collided;
}

function resolveCollisionTargets(
  tree: Pick<Tree, "read">,
  currentTargets: readonly string[],
  entryHarnesses: readonly string[] | undefined,
): string[] {
  if (currentTargets.length > 0) return [...currentTargets];
  const fromLocal = targetsOf(readLocalConfig(tree));
  if (fromLocal.length > 0) return fromLocal;
  if (entryHarnesses !== undefined && entryHarnesses.length > 0) return [...entryHarnesses];
  const fromConfig = targetsOf(readConfig(tree));
  return fromConfig.length > 0 ? fromConfig : ["agentsmd"];
}

function createRulesyncResolver(
  root: string,
  initial: Rulesync | null,
): () => Promise<Rulesync | null> {
  let pending: Promise<Rulesync | null> | null = initial === null ? null : Promise.resolve(initial);
  return (): Promise<Rulesync | null> => {
    pending ??= findRulesync(root).then((found) => (found.origin === null ? null : found));
    return pending;
  };
}

/**
 * Enforces strict file ownership on non-merged files across all installed templates (both committed
 * `.ownctx/record.json` and gitignored `.ownctx/record.local.json`), combining direct base paths AND
 * runtime `rulesync generate --dry-run --json` output paths for installed `rulesync` templates.
 * Refuses naming the owning template ID and colliding path unless `force` is passed.
 */
export async function checkFileOwnershipCollisions(
  options: FileOwnershipOptions,
): Promise<ReadonlyMap<string, string>> {
  const { root, templateId, next, records, isMerged, scope, force, tree, out } = options;
  const others = records.templates.filter((entry) => entry.id !== templateId);
  if (others.length === 0) return new Map();

  const collisions: { readonly path: string; readonly owner: string }[] = [];
  const transferred = new Map<string, string>();
  const seen = new Set<string>();
  const addCollision = (path: string, owner: string, ownerContent?: string): void => {
    const key = `${owner}\0${path}`;
    if (seen.has(key)) return;
    seen.add(key);
    collisions.push({ path, owner });
    if (ownerContent !== undefined && !transferred.has(path)) transferred.set(path, ownerContent);
  };

  const ensureRulesync = createRulesyncResolver(root, options.rulesync);
  let incomingGenerated: Promise<readonly PlanWrite[]> | null = null;
  const getIncomingGenerated = (): Promise<readonly PlanWrite[]> => {
    incomingGenerated ??= (async () => {
      const bin = await ensureRulesync();
      if (bin === null) return [];
      const targets = resolveCollisionTargets(tree, options.activeTargets, undefined);
      return dryRunGeneratedPaths(next, targets, bin, { global: scope === "user" });
    })();
    return incomingGenerated;
  };

  const otherEntries = others.map((other) => ({
    other,
    otherBase: readVerifiedBase(root, other.id, other.record.base).files,
  }));
  const crossModeByOther =
    scope === "user"
      ? otherEntries.map(() => [] as string[])
      : await Promise.all(
          otherEntries.map(({ other, otherBase }) =>
            collectCrossModeCollisions(options, other, otherBase, {
              ensureRulesync,
              getIncomingGenerated,
            }),
          ),
        );

  for (const [index, { other, otherBase }] of otherEntries.entries()) {
    for (const [path, ownerContent] of otherBase) {
      if (!next.has(path) || isRootSource(path) || isMerged(path)) continue;
      addCollision(path, other.id, ownerContent);
    }
    for (const path of crossModeByOther[index] ?? []) addCollision(path, other.id);
  }

  if (collisions.length === 0) return new Map();
  const detail = collisions.map(({ path, owner }) => `${path} (owned by ${owner})`).join(", ");
  if (force) {
    out.warn([
      `Warning: ${templateId} collides on ${detail}; transferring ownership because --force was passed.`,
    ]);
    return transferred;
  }
  throw new CliError(
    "FILE_OWNERSHIP_COLLISION",
    `template ${templateId} cannot write ${detail}: pass --force to transfer ownership; nothing was written`,
  );
}

/**
 * The render of the template in `templateDir` for `answers`, once `rulesync` accepts it; the
 * config then takes its features (`carryConfig`).
 */
export function carrySources(options: {
  readonly tree: Pick<Tree, "read">;
  readonly answers: Answers;
  readonly rulesync: Rulesync;
  readonly templateDir: string;
  readonly importTarget?: string | undefined;
  readonly scope?: TargetScope | undefined;
  readonly targetsOverride?: readonly string[] | undefined;
}): Promise<CheckedRender> {
  const { tree, answers, rulesync, templateDir, importTarget, scope, targetsOverride } = options;
  const targets =
    targetsOverride !== undefined && targetsOverride.length > 0
      ? [...targetsOverride]
      : effectiveTargetsFor(tree, answers, { scope, fallback: true });
  return checkedRender(answers, targets, rulesync, { templateDir, importTarget, scope });
}
