// Resolves entry-level JSON/JSONC mergers (`manifest.files[].merge`, `.rulesync/` root JSONC, and
// native Rulesync shared configs), using other installed templates' bases to protect shared entries
// from accidental removal when one template drops a module or entry.
import { mergeEntries, type Shape } from "../../core/entries.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";
import { engineFor, usesRulesync } from "../../engines/engines.ts";
import { isRootSource } from "../template-render/template-render-entries.ts";
import { mergeShapes, templateManifest } from "../template-render/template-render.ts";
import { rulesyncSharedMerge } from "../rulesync/rulesync-reconcile-copies.ts";
import type { EntryMerge } from "./reconcile-plan.ts";

/**
 * Returns declarative `manifest.files[].merge` shapes for `templateDir` and `answers`, or
 * `undefined` when the template declares no merges or renders a Rulesync template in native mode.
 */
export function declaredMergeShapes(options: {
  readonly answers: Answers;
  readonly templateDir: string;
  readonly scope?: TargetScope | undefined;
}): ReadonlyMap<string, Shape> | undefined {
  const { answers, templateDir, scope } = options;
  const manifest = templateManifest(templateDir);
  const hasMerge = manifest.files.some((entry) => entry.merge !== undefined);
  if (!hasMerge || (engineFor(manifest.format).runsRulesync && answers.mode === "native")) {
    return undefined;
  }
  return mergeShapes({
    answers,
    templateDir,
    ...(scope === undefined ? {} : { scope }),
  });
}

function protectedFor(
  path: string,
  otherBases: readonly ReadonlyMap<string, string>[] | undefined,
): readonly string[] | undefined {
  if (otherBases === undefined || otherBases.length === 0) return undefined;
  const bases = otherBases
    .map((base) => base.get(path))
    .filter((text): text is string => text !== undefined);
  return bases.length === 0 ? undefined : bases;
}

function rulesyncEntryMerge(path: string, protectedBases?: readonly string[]): EntryMerge | null {
  if (isRootSource(path)) {
    const engine = engineFor("rulesync");
    const rel = path.startsWith(engine.sources) ? path.slice(engine.sources.length) : path;
    const shape = engine.shapeOf(rel);
    if (shape === undefined) return null;
    return (now, base, next) =>
      now === null ? next : mergeEntries({ file: path, now, base, next, shape, protectedBases });
  }
  return rulesyncSharedMerge(path, protectedBases);
}

/**
 * `entryMerge` for the template in `templateDir` and `answers`:
 * declarative `merge` shapes from `manifest.files[]` apply to both `rulesync` and native templates
 * (except generated tool files in mode native on a rulesync template, which use `rulesyncSharedMerge`),
 * falling back to `.rulesync/` root JSONC / generic shared JSON merging or `engine.shapeOf`.
 */
export function entryMergeOf(
  answers: Answers,
  templateDir: string,
  shapes?: ReadonlyMap<string, Shape>,
  otherBases?: readonly ReadonlyMap<string, string>[],
): (path: string) => EntryMerge | null {
  const manifest = templateManifest(templateDir);
  const { format } = manifest;
  const engine = engineFor(format);
  const rulesync = usesRulesync(format, answers);
  const declared =
    shapes ?? declaredMergeShapes({ answers, templateDir }) ?? new Map<string, Shape>();
  return (path) => {
    const protectedBases = protectedFor(path, otherBases);
    const declaredShape = declared.get(path);
    if (declaredShape !== undefined) {
      return (now, base, next) =>
        now === null
          ? next
          : mergeEntries({ file: path, now, base, next, shape: declaredShape, protectedBases });
    }
    if (rulesync) return rulesyncEntryMerge(path, protectedBases);
    const engineShape = engine.shapeOf(path);
    if (engineShape === undefined) return null;
    return (now, base, next) =>
      now === null
        ? next
        : mergeEntries({ file: path, now, base, next, shape: engineShape, protectedBases });
  };
}
