// Install reconciliation bridge: renders next against an empty base on first install or the
// stored base on re-runs, updates directory records and template bases, and applies the plan.
import pkg from "../../../package.json" with { type: "json" };
import { stagingDir } from "../../core/conflicts.ts";
import type { Channel, Generated } from "../../core/modes.ts";
import type { Output } from "../../core/output.ts";
import {
  installedToAnswers,
  readVerifiedBase,
  writeDirectoryRecord,
  writeTemplateBase,
} from "../../core/record.ts";
import type { TargetScope } from "../../core/schemas/manifest-schema.ts";
import {
  type AllRecords,
  type Answers,
  type DirectoryRecord,
  ignoresGenerated,
  type InstalledTemplate,
  type InstalledTemplateRecord,
  type Persistence,
  type ProjectRecord,
  type TemplatePin,
} from "../../core/schemas/record-schema.ts";
import type { Tree } from "../../core/tree.ts";
import { planFiles } from "../reconcile/reconcile-files.ts";
import { type RecordedSide, rendersOf } from "../reconcile/reconcile-renders.ts";
import { checkReviewable, sayPlan } from "../reconcile/reconcile-review.ts";
import { applyReconcile, type Reconciled } from "../reconcile/reconcile-run.ts";
import { retiredOf } from "../rulesync/rulesync-init-retire.ts";
import { droppedIn, otherRulesyncBasePaths } from "../rulesync/rulesync-reconcile-sources.ts";
import type { InitPlan, InitRun } from "./init-types.ts";

/** Builds a synthetic single-template `ProjectRecord` view from a format-3 `InstalledTemplate`. */
export function toProjectRecordView(
  installed: InstalledTemplate,
  records: AllRecords,
): ProjectRecord {
  const sourceRecord = installed.persistence === "gitignored" ? records.local : records.committed;
  return {
    ownctx: sourceRecord?.ownctx ?? pkg.version,
    template: installed.record.template,
    format: installed.record.format,
    ...(records.scope === "user" ? { scope: "user" as const } : {}),
    ...(installed.record.importTarget === undefined
      ? {}
      : { importTarget: installed.record.importTarget }),
    ...(records.rulesync === undefined ? {} : { rulesync: records.rulesync }),
    answers: installedToAnswers(installed.record, records),
    ...(installed.record.base === undefined ? {} : { base: installed.record.base }),
  };
}

/** Reads verified bases for every installed template other than `excludeId`. */
export function otherTemplateBases(
  root: string,
  records: AllRecords | undefined,
  excludeId: string | undefined,
): readonly ReadonlyMap<string, string>[] {
  if (records === undefined) return [];
  const bases: ReadonlyMap<string, string>[] = [];
  for (const entry of records.templates) {
    if (entry.id === excludeId) continue;
    const verified = readVerifiedBase(root, entry.id, entry.record.base);
    if (verified.files.size > 0) bases.push(verified.files);
  }
  return bases;
}

function resolveDirectorySettings(
  answers: Answers,
  templates: Readonly<Record<string, InstalledTemplateRecord>>,
  existingRecord: DirectoryRecord | null,
  records: AllRecords | undefined,
): { readonly channel: Channel | undefined; readonly generated: Generated | undefined } {
  if (answers.mode === "rulesync") {
    return { channel: answers.channel, generated: answers.generated };
  }
  const hasRulesync = Object.values(templates).some((t) => t.mode === "rulesync");
  if (!hasRulesync) return { channel: undefined, generated: undefined };
  return {
    channel: existingRecord?.channel ?? records?.channel,
    generated: existingRecord?.generated ?? records?.generated,
  };
}

function buildInstalledEntry(options: {
  readonly scope: TargetScope;
  readonly pin: TemplatePin;
  readonly format: string;
  readonly answers: Answers;
  readonly importTarget?: string | undefined;
  readonly existingBase?: string | undefined;
}): InstalledTemplateRecord {
  const { scope, pin, format, answers, importTarget, existingBase } = options;
  const omitHarnesses =
    answers.mode === "rulesync" && scope !== "user" && ignoresGenerated(answers);
  return {
    template: pin,
    format,
    mode: answers.mode,
    ...(omitHarnesses ? {} : { harnesses: answers.harnesses }),
    ...(importTarget !== undefined && importTarget !== format ? { importTarget } : {}),
    modules: answers.modules,
    variables: answers.variables,
    ...(existingBase === undefined ? {} : { base: existingBase }),
  };
}

/**
 * Updates or inserts one template entry into the format-3 directory record for `persistence`
 * (`.ownctx/record.json` or `.ownctx/record.local.json`), preserving all other installed templates
 * and maintaining directory-level `channel`, `generated`, `rulesync`, and `scope` invariants.
 */
export function upsertDirectoryRecord(
  tree: Readonly<Pick<Tree, "read" | "write" | "delete">>,
  options: {
    readonly version: string;
    readonly persistence: Persistence;
    readonly scope: TargetScope;
    readonly templateId: string;
    readonly pin: TemplatePin;
    readonly format: string;
    readonly answers: Answers;
    readonly importTarget?: string | undefined;
    readonly rulesyncVersion?: string | undefined;
    readonly records?: AllRecords | undefined;
    readonly existingBase?: string | undefined;
  },
): void {
  const { version, persistence, scope, templateId, answers, rulesyncVersion, records } = options;
  const existingRecord: DirectoryRecord | null =
    persistence === "gitignored" ? (records?.local ?? null) : (records?.committed ?? null);
  const templates: Record<string, InstalledTemplateRecord> = {
    ...existingRecord?.templates,
    [templateId]: buildInstalledEntry(options),
  };
  const { channel, generated } = resolveDirectorySettings(
    answers,
    templates,
    existingRecord,
    records,
  );
  const rulesync = rulesyncVersion ?? existingRecord?.rulesync;
  const nextRecord: DirectoryRecord = {
    ownctx: version,
    ...(scope === "user" || existingRecord?.scope === "user" ? { scope: "user" as const } : {}),
    ...(rulesync === undefined ? {} : { rulesync }),
    ...(channel === undefined ? {} : { channel }),
    ...(generated === undefined ? {} : { generated }),
    templates,
  };
  writeDirectoryRecord(tree, nextRecord, persistence);
}

function toRecordedSide(init: Omit<InitRun, "flags">): RecordedSide | null {
  const { installed, records, state, answers } = init;
  if (installed !== undefined && installed !== null) {
    const sourceRecord =
      installed.persistence === "gitignored" ? records?.local : records?.committed;
    return {
      id: installed.id,
      ownctx: sourceRecord?.ownctx ?? pkg.version,
      base: installed.record.base,
      answers:
        records !== undefined
          ? installedToAnswers(installed.record, records)
          : (state?.answers ?? answers),
      importTarget: installed.record.importTarget,
    };
  }
  if (state === null) return null;
  return {
    id: init.templateId,
    ownctx: state.ownctx,
    base: state.base,
    answers: state.answers,
    importTarget: state.importTarget,
  };
}

/** Records in `tree` the move from base to next, prints the summary, and returns the plan. */
export async function planInit(init: Omit<InitRun, "flags">, out: Output): Promise<InitPlan> {
  const { root, answers, records, templateDir, importTarget, scope } = init;
  const recorded = toRecordedSide(init);
  const otherBases = init.otherBases ?? otherTemplateBases(root, records, init.templateId);
  const rendered = await rendersOf(root, { answers, recorded }, init.rulesync, {
    out,
    templateDir,
    importTarget,
    scope,
    otherBases,
  });
  const renders = init.keep === undefined ? rendered : { ...rendered, keep: init.keep };
  const plan = await planFiles(root, renders, init.tree);
  await init.checkPlan?.(plan, init.tree, renders);
  sayPlan(plan, stagingDir(root), out);
  const { base, next, hooks } = renders;
  const otherRulesync =
    records === undefined ? [] : otherRulesyncBasePaths(root, records, init.templateId);
  const dropped = droppedIn(root, init.tree, renders, otherRulesync);
  return {
    plan,
    base,
    next,
    pruned: [...plan.removed, ...(init.pruned ?? [])],
    stored: renders.stored ?? base,
    hooks,
    dropped,
  };
}

/**
 * Writes `next` into the tree as the template's base (`.ownctx/bases/<id>.json`), then on re-runs
 * warns without `--force` about writes Git could not review (`checkReviewable`).
 */
export async function checkRerun(
  init: Pick<
    InitRun,
    "root" | "tree" | "flags" | "state" | "templateId" | "persistence" | "installed"
  >,
  planned: Pick<InitPlan, "next" | "unignored">,
  out: Output,
): Promise<void> {
  writeTemplateBase(init.tree, init.templateId, planned.next, init.persistence ?? "committed");
  const isRerun = init.installed !== undefined ? init.installed !== null : init.state !== null;
  if (!isRerun) return;
  const paths = init.tree.listChanges().map((change) => change.path);
  await checkReviewable({
    root: init.root,
    paths,
    flags: init.flags,
    out,
    unignored: planned.unignored,
  });
}

/**
 * Applies install's plan through `out`, with `report` as its part of the JSON document; returns
 * whether it wrote. Any remaining conflict is staged and fails the run (exit 1) once rulesync ran.
 */
export function applyInit(
  out: Output,
  init: InitRun,
  planned: InitPlan,
  options: Pick<Reconciled, "before"> & { readonly report: object },
): Promise<boolean> {
  const { plan } = planned;
  const { root, tree, flags, answers, rulesync } = init;
  const retired = retiredOf(init, planned);
  const pruned =
    init.pruned === undefined ? planned.pruned : [...new Set([...planned.pruned, ...init.pruned])];
  const externalEdits = [...(init.externalEdits ?? []), ...(planned.externalEdits ?? [])];
  return applyReconcile(out, {
    root,
    tree,
    flags,
    answers,
    rulesync,
    plan,
    next: planned.next,
    templateId: init.templateId,
    ...(init.persistence === undefined ? {} : { persistence: init.persistence }),
    ...(externalEdits.length === 0 ? {} : { externalEdits }),
    ...(init.batch === undefined ? {} : { batch: init.batch }),
    pruned,
    report: {
      ...options.report,
      merged: plan.merged,
      conflicts: plan.conflicts.map(({ path }) => path),
      kept: plan.kept,
      deleted: plan.deleted,
    },
    done: "init wrote the context",
    templateDir: init.templateDir,
    ...(init.scope === undefined ? {} : { scope: init.scope }),
    previousBase: planned.base,
    previousTargets: init.state?.answers.harnesses ?? answers.harnesses,
    ...(retired === undefined ? {} : { retired }),
    ...(options.before === undefined ? {} : { before: options.before }),
  });
}
