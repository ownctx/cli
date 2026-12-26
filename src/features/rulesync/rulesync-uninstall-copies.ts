// Rulesync generated-copy uninstall planners for project scope (fenced strip, shared JSONC
// reverse-merge, unmodified copy deletion) and user global scope (`.ownctx/generated.json`
// per-template ownership tracking).
import {
  type UserOutputCleanPlan,
  isSharedConfig,
  JSON_EXT,
  planCleanDroppedUserOutputs,
  stripRulesyncFence,
} from "../../core/user-outputs-clean.ts";
import {
  readUserOutputs,
  removeUserOutputsForTemplate,
  type StoredUserOutputEntry,
} from "../../core/user-outputs.ts";
import { isBinary } from "../../core/merge.ts";
import type { TemplateRecordView } from "../../core/schemas/record-schema.ts";
import { DataError } from "../../core/schemas/schema-validate.ts";
import { lf } from "../../core/text.ts";
import { onDisk, type Tree } from "../../core/tree.ts";
import {
  generationFeatures,
  readConfig,
  targetsOf,
} from "../../engines/rulesync/rulesync-config.ts";
import { shippedFeatures } from "../../engines/rulesync/rulesync-kinds.ts";
import { runNativeGenerate } from "../../engines/rulesync/rulesync-native.ts";
import { findRulesync } from "../../engines/rulesync/rulesync-run.ts";
import { isShared, mergeShared } from "../../engines/rulesync/rulesync-shared.ts";
import { hooksLock } from "./rulesync-init-native.ts";
import { featureByPath } from "./rulesync-reconcile-copies.ts";
import { generateGlobalBase } from "./rulesync-reconcile-global.ts";
import { projectTargetsFor } from "./rulesync-reconcile-sources.ts";
import { isEmptyOrSchemaOnly } from "./rulesync-uninstall.ts";

function extractRulesyncSources(
  entries: Iterable<readonly [string, string]>,
): Record<string, string> {
  const sources: Record<string, string> = {};
  for (const [path, text] of entries) {
    if (path.startsWith(".rulesync/")) sources[path] = text;
  }
  return sources;
}

function reconcileSharedProjectCopy(options: {
  readonly root: string;
  readonly path: string;
  readonly now: string;
  readonly content: string;
  readonly feature: string | undefined;
  readonly ownedByRemaining: boolean;
  readonly remainingHasHooks: boolean;
  readonly otherBases: readonly ReadonlyMap<string, string>[];
  readonly tree: Pick<Tree, "write" | "delete">;
  readonly kept: string[];
}): void {
  const {
    root,
    path,
    now,
    content,
    feature,
    ownedByRemaining,
    remainingHasHooks,
    otherBases,
    tree,
    kept,
  } = options;
  const protectedBases = otherBases
    .map((other) => other.get(path))
    .filter((text): text is string => text !== undefined);
  let merged: string | null = null;
  try {
    merged = mergeShared({
      path,
      now,
      base: content,
      next: null,
      feature,
      ...(protectedBases.length === 0 ? {} : { protectedBases }),
    });
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    kept.push(path);
    return;
  }
  if (merged !== null && !ownedByRemaining && isEmptyOrSchemaOnly(merged, path)) {
    tree.delete(path);
  } else if (merged !== null && merged !== now) {
    tree.write(path, merged);
  } else {
    kept.push(path);
  }
  if (feature === "hooks" && !remainingHasHooks) {
    const lock = hooksLock(path);
    if (lock !== null && onDisk(root, lock) !== null) tree.delete(lock);
  }
}

function reconcileProjectCopy(options: {
  readonly root: string;
  readonly path: string;
  readonly content: string;
  readonly feature: string | undefined;
  readonly hasRemainingRulesync: boolean;
  readonly remainingHasHooks: boolean;
  readonly otherBases: readonly ReadonlyMap<string, string>[];
  readonly tree: Pick<Tree, "read" | "write" | "delete">;
  readonly kept: string[];
}): void {
  const {
    root,
    path,
    content,
    feature,
    hasRemainingRulesync,
    remainingHasHooks,
    otherBases,
    tree,
    kept,
  } = options;
  const treeContent = tree.read(path);
  const raw = treeContent !== null ? Buffer.from(treeContent, "utf8") : onDisk(root, path);
  if (raw === null) return;
  const now = raw.toString("utf8");
  const ownedByRemaining = otherBases.some((other) => other.has(path));

  // (a) Fenced Rulesync block precedence on root files.
  const fenced = stripRulesyncFence(now);
  if (fenced.hadFence) {
    if (hasRemainingRulesync) kept.push(path);
    else if (fenced.remaining === null && !ownedByRemaining) tree.delete(path);
    else if (fenced.remaining !== null) tree.write(path, fenced.remaining);
    return;
  }

  // (b) Shared JSON/JSONC config precedence: reverse-merge preserving remaining templates' entries.
  if (isShared(path, feature)) {
    reconcileSharedProjectCopy({
      root,
      path,
      now,
      content,
      feature,
      ownedByRemaining,
      remainingHasHooks,
      otherBases,
      tree,
      kept,
    });
    return;
  }

  // (c) Non-shared, non-fenced copy: never delete if another remaining template owns it.
  if (!ownedByRemaining && !isBinary(raw) && lf(now) === lf(content)) tree.delete(path);
  else kept.push(path);
}

interface ProjectRulesyncCopyOptions {
  readonly root: string;
  readonly state: TemplateRecordView;
  readonly base: ReadonlyMap<string, string>;
  readonly tree: Pick<Tree, "read" | "write" | "delete">;
  /** Combined `.rulesync/` sources still owned by remaining installed `rulesync` templates. */
  readonly remainingRulesyncSources?: ReadonlyMap<string, string> | undefined;
  /** Verified bases of all remaining templates (native + rulesync) protecting shared entries/files. */
  readonly otherBases?: readonly ReadonlyMap<string, string>[] | undefined;
}

/**
 * Plans cleanup of project-scope Rulesync generated copies in `tree`:
 * - When `remainingRulesyncSources` is non-empty (partial `rulesync` uninstall): keeps shared
 *   `<!-- Generated by Rulesync -->` fences, `hooksLock` when hooks remain, and any copy still
 *   generated by remaining `rulesync` templates (to be regenerated by `rulesyncPostWrite`).
 * - When removing the last `rulesync` template:
 *   (a) strips `<!-- Generated by Rulesync -->` fenced blocks (deleting only if whitespace remains);
 *   (b) reverse-merges shared JSON/JSONC configs preserving remaining templates' and user entries;
 *   (c) deletes unmodified non-shared generated copies not owned by any remaining template.
 */
export async function planProjectRulesyncCopies(
  options: ProjectRulesyncCopyOptions,
): Promise<{ readonly kept: readonly string[]; readonly warnings: readonly string[] }> {
  const { root, state, base, tree, remainingRulesyncSources, otherBases = [] } = options;
  const sources = extractRulesyncSources(base);
  const sourcePaths = Object.keys(sources);
  if (sourcePaths.length === 0) return { kept: [], warnings: [] };
  const targets = projectTargetsFor(tree, state.answers, { fallback: true });
  if (targets.length === 0) return { kept: [], warnings: [] };

  const found = await findRulesync(root);
  if (found.origin === null) {
    return {
      kept: [],
      warnings: [
        "Warning: rulesync is not installed, so generated harness copies could not be inspected or deleted.",
      ],
    };
  }

  const features = generationFeatures(sourcePaths);
  const generated = await runNativeGenerate(sources, targets, found, features);
  const pathFeatures = featureByPath(generated.written);

  const remainingSourcesObj = extractRulesyncSources(remainingRulesyncSources ?? []);
  const remainingSourcePaths = Object.keys(remainingSourcesObj);
  const hasRemainingRulesync = remainingSourcePaths.length > 0;
  const remainingGenerated = hasRemainingRulesync
    ? await runNativeGenerate(
        remainingSourcesObj,
        targets,
        found,
        generationFeatures(remainingSourcePaths),
      )
    : null;
  const remainingHasHooks =
    hasRemainingRulesync && shippedFeatures(remainingSourcePaths).includes("hooks");

  const kept: string[] = [];
  for (const [path, content] of generated.files) {
    if (base.has(path)) continue;
    // Skip any output path that remaining `rulesync` templates will regenerate via `rulesyncPostWrite`.
    if (remainingGenerated?.files.has(path) === true) {
      kept.push(path);
      continue;
    }
    reconcileProjectCopy({
      root,
      path,
      content,
      feature: pathFeatures.get(path),
      hasRemainingRulesync,
      remainingHasHooks,
      otherBases,
      tree,
      kept,
    });
  }
  return { kept, warnings: [] };
}

/** Result of planning user-scope global Rulesync cleanup with updated `.ownctx/generated.json` ownership. */
export interface UserGlobalUninstallPlan extends UserOutputCleanPlan {
  /** Surviving `.ownctx/generated.json` entries still owned by remaining templates. */
  readonly nextTracked: ReadonlyMap<string, StoredUserOutputEntry>;
}

function partitionDroppedTracked(
  tracked: ReadonlyMap<string, StoredUserOutputEntry>,
  uninstalledIds: readonly string[] | undefined,
): {
  readonly nextTracked: Map<string, StoredUserOutputEntry>;
  readonly dropped: Map<string, StoredUserOutputEntry>;
} {
  if (uninstalledIds === undefined || uninstalledIds.length === 0) {
    return { nextTracked: new Map(), dropped: new Map(tracked) };
  }
  let nextTracked = new Map(tracked);
  const dropped = new Map<string, StoredUserOutputEntry>();
  for (const id of uninstalledIds) {
    const removed = removeUserOutputsForTemplate(nextTracked, id);
    nextTracked = removed.next;
    for (const [absPath, entry] of removed.dropped) dropped.set(absPath, entry);
  }
  return { nextTracked, dropped };
}

async function loadSharedGlobalBases(options: {
  readonly root: string;
  readonly state: TemplateRecordView;
  readonly base: ReadonlyMap<string, string>;
  readonly tree: Pick<Tree, "read">;
  readonly dropped: ReadonlyMap<string, StoredUserOutputEntry>;
  readonly env: NodeJS.ProcessEnv;
  readonly warnings: string[];
}): Promise<ReadonlyMap<string, string>> {
  const { root, state, base, tree, dropped, env, warnings } = options;
  const needsBase = [...dropped.entries()].some(
    ([absPath, entry]) => isSharedConfig(absPath, entry.feature) && JSON_EXT.test(absPath),
  );
  if (!needsBase) return new Map();
  const found = await findRulesync(root);
  const targets = [...new Set([...state.answers.harnesses, ...targetsOf(readConfig(tree))])];
  if (found.origin !== null && targets.length > 0) {
    return generateGlobalBase(base, targets, found, { ...env, ...found.env });
  }
  if (found.origin === null) {
    warnings.push(
      "Warning: rulesync is not installed, so shared user-scope config files could not be reverse-merged automatically.",
    );
  }
  return new Map();
}

interface UserRulesyncGlobalUninstallOptions {
  readonly root: string;
  readonly state: TemplateRecordView;
  readonly base: ReadonlyMap<string, string>;
  readonly tree: Pick<Tree, "read">;
  readonly uninstalledIds?: readonly string[] | undefined;
  readonly keepFences?: boolean | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}

/**
 * Plans cleanup of user-scope global outputs tracked in `.ownctx/generated.json` for
 * `uninstalledIds` (or all tracked entries when omitted), removing only outputs no remaining
 * template owns, without mutating disk or invoking `rulesync --delete`. Enforces strict category
 * precedence (fenced strip -> shared JSON/JSONC reverse-merge without deleting shared user configs
 * -> SHA-256 hash match).
 */
export async function planUserRulesyncGlobalUninstall(
  options: UserRulesyncGlobalUninstallOptions,
): Promise<UserGlobalUninstallPlan> {
  const {
    root,
    state,
    base,
    tree,
    uninstalledIds,
    keepFences = false,
    env = process.env,
  } = options;
  const tracked = readUserOutputs(root);
  if (tracked.size === 0) {
    return { actions: [], kept: [], warnings: [], nextTracked: new Map() };
  }
  const { nextTracked, dropped } = partitionDroppedTracked(tracked, uninstalledIds);
  if (dropped.size === 0) {
    return { actions: [], kept: [], warnings: [], nextTracked };
  }

  const warnings: string[] = [];
  const baseContents = await loadSharedGlobalBases({
    root,
    state,
    base,
    tree,
    dropped,
    env,
    warnings,
  });

  // When another rulesync template remains installed, skip fenced global files so remaining
  // templates' fences stay intact for `rulesyncPostWrite` to regenerate.
  const effectiveDropped = new Map<string, StoredUserOutputEntry>();
  const keptFenced: string[] = [];
  for (const [absPath, entry] of dropped) {
    if (keepFences && entry.feature === "rules") keptFenced.push(absPath);
    else effectiveDropped.set(absPath, entry);
  }

  const plan = await planCleanDroppedUserOutputs(effectiveDropped, {
    env,
    reverseMerge: (absPath, now, feature) => {
      const generatedBase = baseContents.get(absPath);
      if (generatedBase === undefined) return null;
      try {
        return mergeShared({ path: absPath, now, base: generatedBase, next: null, feature });
      } catch (error) {
        if (error instanceof DataError) {
          warnings.push(
            `Warning: keeping shared user config ${absPath} (could not parse as JSONC).`,
          );
          return null;
        }
        throw error;
      }
    },
  });

  return {
    actions: plan.actions,
    kept: [...keptFenced, ...plan.kept],
    warnings: [...warnings, ...plan.warnings],
    nextTracked,
  };
}
