// Pure reverse-planning of template-owned files in `.ownctx/bases/<id>.json` for `ownctx uninstall`:
// reverse-merges shared JSON/JSONC, strips Rulesync fences when no rulesync template remains,
// deletes unmodified files, and stages modified files in `.ownctx/conflicts/` unless discarding edits.
import type { StagedConflict } from "../../core/conflicts.ts";
import { mergeEntries, type Shape } from "../../core/entries.ts";
import { stripRulesyncFence } from "../../core/user-outputs-clean.ts";
import { isBinary } from "../../core/merge.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import type { Answers, TemplatePin } from "../../core/schemas/record-schema.ts";
import { DataError } from "../../core/schemas/schema-validate.ts";
import { lf } from "../../core/text.ts";
import { onDisk, type Tree } from "../../core/tree.ts";
import { engineFor, usesRulesync } from "../../engines/engines.ts";
import { toTemplateView } from "../install/install-reconcile.ts";
import { declaredMergeShapes } from "../reconcile/reconcile-entries.ts";
import { localTemplateDir } from "../reconcile/reconcile-select.ts";
import type { AllRecords, InstalledTemplate } from "../../core/schemas/record-schema.ts";
import { isRootSource, mergeRootFile } from "../template-render/template-render-entries.ts";
import {
  isEmptyOrSchemaOnly,
  isRulesyncSharedFile,
  reverseMergeRulesyncShared,
} from "../rulesync/rulesync-uninstall.ts";

interface ModifiedTemplateFile {
  readonly path: string;
  readonly binary: boolean;
  /** The template's original rendered base text from `.ownctx/bases/<id>.json`. */
  readonly base: string;
}

interface ReverseUpdate {
  readonly path: string;
  readonly content: string;
}

/** Pure plan of actions on template-owned files from `.ownctx/bases/<id>.json`. */
export interface ReversePlan {
  /** Files deleted unconditionally (unmodified template files, empty project shared JSON, empty fenced files). */
  readonly toDelete: readonly string[];
  /** Files updated in place (reverse-merged shared JSONC or fence-stripped files). */
  readonly toUpdate: readonly ReverseUpdate[];
  /** Shared JSONC or remaining-template-owned files left untouched. */
  readonly kept: readonly string[];
  /** Locally modified template-owned files (`current !== base`). */
  readonly modified: readonly ModifiedTemplateFile[];
}

interface ReverseOptions {
  readonly root: string;
  readonly base: ReadonlyMap<string, string>;
  readonly scope: TargetScope;
  /** Declarative `manifest.files[].merge` shapes keyed by target-relative path. */
  readonly shapes?: ReadonlyMap<string, Shape> | undefined;
  /** Whether Rulesync shared JSON/JSONC reverse-merge applies to non-declared JSON/JSONC files. */
  readonly rulesyncShared?: boolean | undefined;
  /** Verified bases of remaining installed templates protecting shared JSON entries and files. */
  readonly otherBases?: readonly ReadonlyMap<string, string>[] | undefined;
  /** When true, another `rulesync` template remains installed so shared Rulesync fences stay intact. */
  readonly keepFences?: boolean | undefined;
  /** Optional file reader (e.g. reading from an in-flight `Tree`) before falling back to disk. */
  readonly readFile?: ((path: string) => Buffer | null) | undefined;
}

interface UninstallShapeTarget {
  readonly template: TemplatePin;
  readonly format: string;
  readonly answers: Answers;
}

interface MutableReversePlan {
  readonly toDelete: string[];
  readonly toUpdate: ReverseUpdate[];
  readonly kept: string[];
  readonly modified: ModifiedTemplateFile[];
}

function loadUninstallShapes(
  root: string,
  state: UninstallShapeTarget,
  scope: TargetScope,
): { readonly shapes: ReadonlyMap<string, Shape>; readonly rulesyncShared: boolean } {
  const { template, answers, format } = state;
  const templateDir = localTemplateDir(root, template);
  const rulesync = usesRulesync(format, answers);
  if (templateDir === undefined) {
    // Offline/deleted external template: fall back to generic shared JSON reverse-merge.
    return { shapes: new Map(), rulesyncShared: true };
  }
  try {
    const shapes = declaredMergeShapes({ answers, templateDir, scope }) ?? new Map<string, Shape>();
    return { shapes, rulesyncShared: rulesync };
  } catch {
    return { shapes: new Map(), rulesyncShared: true };
  }
}

function resolveRootSourceMerge(
  path: string,
  now: string,
  baseText: string,
  protectedBases: readonly string[],
): string | null {
  if (protectedBases.length === 0) return mergeRootFile(path, now, baseText, null);
  const engine = engineFor("rulesync");
  const shape = engine.shapeOf(
    path.startsWith(engine.sources) ? path.slice(engine.sources.length) : path,
  );
  if (shape === undefined) return mergeRootFile(path, now, baseText, null);
  return mergeEntries({ file: path, now, base: baseText, next: null, shape, protectedBases });
}

function computeSharedReverseMerge(options: {
  readonly path: string;
  readonly now: string;
  readonly baseText: string;
  readonly declaredShape: Shape | undefined;
  readonly rootSource: boolean;
  readonly protectedBases: readonly string[];
}): string | null | undefined {
  const { path, now, baseText, declaredShape, rootSource, protectedBases } = options;
  try {
    if (declaredShape !== undefined) {
      return mergeEntries({
        file: path,
        now,
        base: baseText,
        next: null,
        shape: declaredShape,
        protectedBases: protectedBases.length === 0 ? undefined : protectedBases,
      });
    }
    if (rootSource) return resolveRootSourceMerge(path, now, baseText, protectedBases);
    return reverseMergeRulesyncShared({ path, now, base: baseText, protectedBases });
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return undefined;
  }
}

function tryReverseMergeShared(options: {
  readonly path: string;
  readonly now: string;
  readonly baseText: string;
  readonly scope: TargetScope;
  readonly declaredShape: Shape | undefined;
  readonly rulesyncShared: boolean;
  readonly protectedBases: readonly string[];
  readonly result: MutableReversePlan;
}): boolean {
  const { path, now, baseText, scope, declaredShape, rulesyncShared, protectedBases, result } =
    options;
  const rootSource = isRootSource(path);
  const sharedFallback =
    declaredShape === undefined && !rootSource && rulesyncShared && isRulesyncSharedFile(path);
  if (declaredShape === undefined && !rootSource && !sharedFallback) return false;

  const merged = computeSharedReverseMerge({
    path,
    now,
    baseText,
    declaredShape,
    rootSource,
    protectedBases,
  });
  if (merged === undefined || merged === null) return false;
  // Delete empty/schema-only shared JSON in project scope or `.rulesync/` source files only
  // when no remaining template owns it; never delete shared user-scope config files.
  const canDeleteWhenEmpty = (scope === "project" || rootSource) && protectedBases.length === 0;
  if (canDeleteWhenEmpty && isEmptyOrSchemaOnly(merged, path)) {
    result.toDelete.push(path);
  } else if (merged !== now) {
    result.toUpdate.push({ path, content: merged });
  } else {
    result.kept.push(path);
  }
  return true;
}

function tryStripRulesyncFence(options: {
  readonly path: string;
  readonly now: string;
  readonly keepFences: boolean;
  readonly result: MutableReversePlan;
}): boolean {
  const { path, now, keepFences, result } = options;
  const fenced = stripRulesyncFence(now);
  if (!fenced.hadFence) return false;
  if (keepFences) {
    result.kept.push(path);
  } else if (fenced.remaining === null) {
    result.toDelete.push(path);
  } else {
    result.toUpdate.push({ path, content: fenced.remaining });
  }
  return true;
}

/**
 * Computes the uninstall reverse plan over every file recorded in `options.base` without modifying
 * disk. Precedence: shared JSON/JSONC reverse-merge -> fenced Rulesync block strip -> unmodified
 * deletion -> modified file detection.
 */
export function planReverse(options: ReverseOptions): ReversePlan {
  const {
    root,
    base,
    scope,
    shapes,
    rulesyncShared = false,
    otherBases = [],
    keepFences = false,
    readFile = (path: string) => onDisk(root, path),
  } = options;
  const result: MutableReversePlan = { toDelete: [], toUpdate: [], kept: [], modified: [] };

  for (const [path, baseText] of base) {
    const raw = readFile(path);
    if (raw === null) continue;
    const protectedBases = otherBases
      .map((other) => other.get(path))
      .filter((text): text is string => text !== undefined);
    const binary = isBinary(raw);

    if (
      !binary &&
      tryReverseMergeShared({
        path,
        now: raw.toString("utf8"),
        baseText,
        scope,
        declaredShape: shapes?.get(path),
        rulesyncShared,
        protectedBases,
        result,
      })
    ) {
      continue;
    }

    // Never delete or flag a non-shared file that another remaining installed template owns.
    if (protectedBases.length > 0) {
      result.kept.push(path);
      continue;
    }

    if (!binary && tryStripRulesyncFence({ path, now: raw.toString("utf8"), keepFences, result })) {
      continue;
    }

    const unchanged = binary
      ? raw.equals(Buffer.from(baseText))
      : lf(raw.toString("utf8")) === lf(baseText);
    if (unchanged) result.toDelete.push(path);
    else result.modified.push({ path, binary, base: baseText });
  }

  return result;
}

/** Verified uninstall target with its loaded `.ownctx/bases/<id>.json` map. */
export interface VerifiedTarget {
  readonly entry: InstalledTemplate;
  readonly metadataOnly: boolean;
  readonly base: ReadonlyMap<string, string>;
}

/** Locally modified template file tagged with its owning template ID. */
export interface TaggedModified extends ModifiedTemplateFile {
  readonly templateId: string;
}

/** Runs `planReverse` and `applyReversePlanToTree` sequentially across all verified targets. */
export function planReverseTargets(options: {
  readonly root: string;
  readonly records: AllRecords;
  readonly targets: readonly VerifiedTarget[];
  readonly remainingBases: readonly ReadonlyMap<string, string>[];
  readonly hasRemainingRulesync: boolean;
  readonly scope: TargetScope;
  readonly discardEdits: boolean;
  readonly tree: Tree;
}): {
  readonly staged: StagedConflict[];
  readonly modified: TaggedModified[];
  readonly kept: string[];
} {
  const {
    root,
    records,
    targets,
    remainingBases,
    hasRemainingRulesync,
    scope,
    discardEdits,
    tree,
  } = options;
  const staged: StagedConflict[] = [];
  const modified: TaggedModified[] = [];
  const kept: string[] = [];
  const deletedInTree = new Set<string>();
  const writtenInTree = new Map<string, string>();
  const readCurrent = (path: string): Buffer | null => {
    if (deletedInTree.has(path)) return null;
    const updated = writtenInTree.get(path);
    return updated !== undefined ? Buffer.from(updated, "utf8") : onDisk(root, path);
  };

  for (const target of targets) {
    if (target.metadataOnly) continue;
    const view = toTemplateView(target.entry, records);
    const reverse = planReverse({
      root,
      base: target.base,
      scope,
      ...loadUninstallShapes(root, view, scope),
      otherBases: remainingBases,
      keepFences: hasRemainingRulesync,
      readFile: readCurrent,
    });
    for (const mod of reverse.modified) modified.push({ ...mod, templateId: target.entry.id });
    staged.push(...applyReversePlanToTree(reverse, tree, !discardEdits, target.entry.id));
    kept.push(...reverse.kept);
    for (const path of reverse.toDelete) {
      deletedInTree.add(path);
      writtenInTree.delete(path);
    }
    for (const { path, content } of reverse.toUpdate) {
      deletedInTree.delete(path);
      writtenInTree.set(path, content);
    }
    if (discardEdits) {
      for (const { path } of reverse.modified) {
        deletedInTree.add(path);
        writtenInTree.delete(path);
      }
    }
  }
  return { staged, modified, kept };
}

/**
 * Records `plan` in `tree` for either safe default staging (`keepEdits: true`) or `--discard-edits`
 * deletion (`keepEdits: false`). Returns the staged base copies to write under `.ownctx/conflicts/`
 * when `keepEdits` is true (empty otherwise).
 */
export function applyReversePlanToTree(
  plan: ReversePlan,
  tree: Pick<Tree, "write" | "delete">,
  keepEdits = true,
  templateId?: string,
): StagedConflict[] {
  for (const path of plan.toDelete) tree.delete(path);
  for (const { path, content } of plan.toUpdate) tree.write(path, content);
  if (!keepEdits) {
    for (const { path } of plan.modified) tree.delete(path);
    return [];
  }
  return plan.modified.map(({ path, binary, base }) => ({
    path,
    content: binary ? Buffer.from(base) : base,
    binary,
    ...(templateId === undefined ? {} : { templateId }),
  }));
}
