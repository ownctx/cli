// Builds the two reconcile sides: the stored merge base (`.ownctx/bases/<id>.json`, empty on first
// write or hash mismatch) and the next render for the current answers, converting base and project
// files when switching modes (`rulesync-reconcile-convert.ts`).
import pkg from "../../../package.json" with { type: "json" };
import type { Shape } from "../../core/entries.ts";
import type { Output } from "../../core/output.ts";
import { readVerifiedBase } from "../../core/record.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";
import { declaredMergeShapes } from "./reconcile-entries.ts";
import type { Rulesync } from "../rulesync/rulesync-install.ts";
import { harnessHooks, sayKinds } from "../rulesync/rulesync-install-native.ts";
import { type ConvertedSides, convertModeSides } from "../rulesync/rulesync-reconcile-convert.ts";
import { renderNextFiles } from "./reconcile-next.ts";

export interface Renders {
  /** The base in next's form. */
  readonly base: ReadonlyMap<string, string>;
  /** The base as `.ownctx/bases/<id>.json` stores it, in the mode of the last write; `base` when absent. */
  readonly stored?: ReadonlyMap<string, string>;
  /** The project's files converted into next's form, when the mode changes (rulesync-reconcile-convert.ts). */
  readonly ours?: ConvertedSides["ours"];
  /** Whether a file next drops, unedited, stays: the caller's guard on a deletion (reconcile-plan.ts). */
  readonly keep?: (path: string) => boolean;
  readonly next: ReadonlyMap<string, string>;
  readonly versions: { readonly from: string; readonly to: string };
  /** The tool's hooks file in mode native, beside which a switch to it deletes rulesync's stale lock. */
  readonly hooks: string | null;
  readonly answers: Answers;
  /** The folder of the template the next render comes from. */
  readonly templateDir: string;
  /** Declarative JSON merge shapes computed from the template manifest for native templates. */
  readonly shapes?: ReadonlyMap<string, Shape>;
  /** Resolved Rulesync import target when converting a native template with a non-Rulesync format. */
  readonly importTarget?: string;
  /** Effective target scope (`"user"` or `"project"`). */
  readonly scope?: TargetScope;
  /** Verified bases of other installed templates protecting shared JSON entries from removal. */
  readonly otherBases?: readonly ReadonlyMap<string, string>[];
}

/** Recorded template side passed into `rendersOf`. */
export interface RecordedSide {
  readonly id: string;
  readonly ownctx: string;
  readonly base?: string | undefined;
  readonly answers: Answers;
  readonly importTarget?: string | undefined;
}

/** What a command reconciles: its answers, and the record of the last write, null before the first. */
export interface Sides {
  readonly answers: Answers;
  readonly recorded: RecordedSide | null;
}

const EMPTY = new Map<string, string>();

function convertAnswersForSwitch(
  answers: Answers,
  recorded: RecordedSide,
  importTarget: string | undefined,
): Answers {
  if (answers.mode !== "rulesync" || answers.harnesses.length > 0) return answers;
  return {
    ...answers,
    harnesses: importTarget !== undefined ? [importTarget] : recorded.answers.harnesses,
  };
}

async function resolveConvertedSides(options: {
  readonly root: string;
  readonly stored: ReadonlyMap<string, string>;
  readonly files: ReadonlyMap<string, string>;
  readonly answers: Answers;
  readonly recorded: RecordedSide | null;
  readonly importTarget: string | undefined;
  readonly resolved: Rulesync | null;
}): Promise<ConvertedSides | null> {
  const { root, stored, files, answers, recorded, importTarget, resolved } = options;
  if (recorded === null || recorded.answers.mode === answers.mode || resolved === null) return null;
  // A mode switch runs rulesync, a template in a harness's own format's included (rulesync-install-targets.ts
  // `ensureRulesyncForRun`), so `resolved` is null only without a switch.
  return convertModeSides({
    root,
    stored,
    next: files,
    answers: convertAnswersForSwitch(answers, recorded, importTarget),
    rulesync: resolved,
  });
}

/**
 * The stored base (empty on a first write) and the next render of the project at `root` for
 * `sides.answers`, from the template in `templateDir`; tells `out` why a
 * stored base is empty when it is, and, in mode native, each kind next ships that the tool does not take.
 */
export async function rendersOf(
  root: string,
  sides: Sides,
  resolved: Rulesync | null,
  context: {
    readonly out: Output;
    readonly templateDir: string;
    readonly importTarget?: string | undefined;
    readonly scope?: TargetScope | undefined;
    readonly otherBases?: readonly ReadonlyMap<string, string>[] | undefined;
  },
): Promise<Renders> {
  const { answers, recorded } = sides;
  const { out, templateDir, importTarget, scope, otherBases } = context;
  const stored =
    recorded === null
      ? EMPTY
      : readVerifiedBase(root, recorded.id, recorded.base, {
          onWarn: (message) => {
            out.warn([message]);
          },
        }).files;
  // A conversion into rulesync sources runs rulesync in mode rulesync too.
  const next = await renderNextFiles(answers, resolved, { templateDir, importTarget, scope });
  const shapes = declaredMergeShapes({ answers, templateDir, scope });
  const files = new Map(next.doc.files.map((file) => [file.path, file.content]));
  const converted = await resolveConvertedSides({
    root,
    stored,
    files,
    answers,
    recorded,
    importTarget,
    resolved,
  });
  sayKinds(out, next.warnings);
  const hooks =
    answers.mode !== "native"
      ? null
      : (next.hooks ?? (resolved === null ? null : await harnessHooks(answers, resolved)));
  return {
    base: converted?.base ?? stored,
    stored,
    ...(converted === null ? {} : { ours: converted.ours }),
    next: files,
    versions: { from: recorded?.ownctx ?? pkg.version, to: pkg.version },
    hooks,
    answers,
    templateDir,
    ...(shapes === undefined ? {} : { shapes }),
    ...(importTarget === undefined ? {} : { importTarget }),
    ...(scope === undefined ? {} : { scope }),
    ...(otherBases === undefined ? {} : { otherBases }),
  };
}
