// The targets init writes for through rulesync: each one rulesync knows, in the order rulesync.jsonc
// needs, pre-install survey from short-list markers, and resolving the installed rulesync binary.
import { detect, type DetectReport } from "../detect/detect.ts";
import { CliError, type WriteFlags } from "../../core/output.ts";
import {
  activeTargets,
  type Config,
  LOCAL_CONFIG_FILE,
  readConfig,
  readLocalConfig,
  storedLocalTargets,
  targetsOf,
  writeLocalConfig,
  type WriteLocalConfigOptions,
} from "../../engines/rulesync/rulesync-config.ts";
import { probeTargetPaths, type TargetPaths } from "../../engines/rulesync/rulesync-paths.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import { ensureRulesync } from "./rulesync-install.ts";
import { shortTargetFacts } from "./rulesync-detect.ts";
import { installedToAnswers } from "../../core/record.ts";
import {
  type AllRecords,
  type Answers,
  type TemplateRecordView,
} from "../../core/schemas/record-schema.ts";
import { checkHarnessSyntax } from "../../core/harnesses.ts";
import type { Tree } from "../../core/tree.ts";
import { SHORT_HARNESSES } from "../install/install-answers.ts";
import { usesRulesync } from "../../engines/engines.ts";

type Known = ReadonlyMap<string, TargetPaths | null>;

/** Reads `rulesync.jsonc` and `rulesync.local.jsonc` (empty objects when absent) and their targets. */
export function readRulesyncConfigs(tree: Pick<Tree, "read">): {
  readonly existing: Config;
  readonly own: readonly string[];
  readonly local: Config;
  readonly localTargets: readonly string[];
  readonly hasLocal: boolean;
} {
  const existing = readConfig(tree);
  const local = readLocalConfig(tree);
  return {
    existing,
    own: targetsOf(existing),
    local,
    localTargets: targetsOf(local),
    hasLocal: tree.read(LOCAL_CONFIG_FILE) !== null,
  };
}

/** Resolves stored and active targets for harness-neutral local targets (`rulesync` + `ignore`). */
export function resolveLocalTargets(sources: {
  readonly existing: Config;
  readonly local: Config;
  readonly recordedHarnesses?: readonly string[] | undefined;
  readonly flagHarnesses?: readonly string[] | undefined;
  readonly answerHarnesses?: readonly string[] | undefined;
  readonly preferAnswers?: boolean | undefined;
}): { readonly stored: readonly string[]; readonly active: readonly string[] } {
  const stored = storedLocalTargets({
    local: sources.local,
    recordedHarnesses: sources.recordedHarnesses,
    existing: sources.existing,
  });
  const active = activeTargets({
    flagHarnesses: sources.flagHarnesses,
    answerHarnesses: sources.answerHarnesses,
    preferAnswers: sources.preferAnswers,
    stored,
  });
  return { stored, active };
}

/** Writes `rulesync.local.jsonc` matching `rulesync.jsonc`'s form (used by local-only init). */
export function writeLocalTargets(
  tree: Pick<Tree, "read" | "write">,
  targets: readonly string[],
  options?: WriteLocalConfigOptions,
): void {
  writeLocalConfig(tree, readConfig(tree), targets, options);
}

/** Refuses a recorded harness whose syntax is not a valid canonical lowercase identifier. */
export function checkRecordedHarnesses(state: TemplateRecordView): void {
  checkHarnessSyntax(state);
}

// A target that writes no file per rule folds every rule into its root file (rulesync's
// `collisionPolicy: "fold"`): the sample's `plain` rule has no file of its own.
const folds = (paths: TargetPaths | null): boolean =>
  paths !== null &&
  paths.features.rules.length > 0 &&
  !paths.features.rules.some((path) =>
    path.split("/").some((part) => part.split(".")[0] === "plain"),
  );

/**
 * The targets in rulesync.jsonc's order, each folding target after every other one, since the last
 * writer of a shared root file wins it; refuses two folding targets of the same root file.
 */
export function orderTargets(
  requested: readonly string[],
  { known }: Pick<Survey, "known">,
): { targets: string[] } {
  const last = requested.filter((target) => folds(known.get(target) ?? null));
  const byRoot = new Map<string, string[]>();
  for (const target of last)
    for (const file of known.get(target)?.roots ?? [])
      byRoot.set(file, [...(byRoot.get(file) ?? []), target]);
  for (const [file, both] of byRoot)
    if (both.length > 1)
      throw new CliError(
        "FOLD_CONFLICT",
        `${both.join(" and ")} both fold every rule into ${file}, and only the target written last keeps them; choose one of them; nothing was written`,
      );
  const targets = [...requested.filter((target) => !last.includes(target)), ...last];
  return { targets };
}

/**
 * The targets init writes, in `orderTargets`' order: the chosen harnesses', then those rulesync.jsonc
 * names (`own`) except any target only the `recorded` answers chose, which goes.
 */
export function configTargets(options: {
  readonly answers: Answers;
  readonly recorded: Pick<Answers, "harnesses"> | null;
  readonly own: readonly string[];
  readonly found: Pick<Survey, "known">;
  readonly chosenOverride?: readonly string[] | undefined;
}): { targets: string[] } {
  const { answers, recorded, own, found, chosenOverride } = options;
  const chosen = chosenOverride ?? answers.harnesses;
  const before = recorded?.harnesses ?? [];
  const kept = own.filter((t) => !chosen.includes(t) && !before.includes(t));
  return orderTargets([...chosen, ...kept], found);
}

export interface SurveyOptions {
  readonly state?: TemplateRecordView | null | undefined;
  readonly records?: AllRecords | undefined;
}

export interface Survey {
  readonly rulesync: Rulesync;
  /** What rulesync writes for each probed target, null for one rulesync writes nothing for. */
  readonly known: Known;
  readonly report: DetectReport;
}

/**
 * Validates recorded harness syntax and detects the project among the short-list markers without
 * running Rulesync: init resolves Rulesync and probes live paths once the answers are known.
 */
export async function survey(
  root: string,
  options: SurveyOptions,
): Promise<{ readonly report: DetectReport }> {
  const { state, records } = options;
  if (state !== null && state !== undefined) checkRecordedHarnesses(state);
  if (records !== undefined) {
    for (const entry of records.templates) {
      checkHarnessSyntax({
        ownctx: "",
        template: entry.record.template,
        format: entry.record.format,
        answers: installedToAnswers(entry.record, records),
      });
    }
  }
  const report = await detect(root, {
    facts: shortTargetFacts(SHORT_HARNESSES),
  });
  return { report };
}

/** Probes live target paths via `rulesync generate --dry-run --json` for all active/detected targets. */
export const probeKnownTargets = (
  targets: readonly string[],
  rulesync: Rulesync | null,
  options?: { readonly global?: boolean | undefined },
): Promise<Known> =>
  rulesync === null ? Promise.resolve(new Map()) : probeTargetPaths(targets, rulesync, options);

/**
 * The installed rulesync init runs, found once the answers name the mode and the channel (none runs
 * before the questions); the install offer when none is. A template in a harness's own `format`
 * renders for that harness alone with none: null, except where the answers convert it through
 * rulesync, and on a mode switch, whose other mode converts it.
 */
export function ensureRulesyncForRun(
  root: string,
  answers: Answers,
  need: {
    readonly flags: WriteFlags;
    readonly format: string;
    /** Optional Rulesync semver range declared by the template (`manifest.rulesync`). */
    readonly range?: string | undefined;
    /** Explicit Rulesync install spec passed via `--rulesync-version <spec>`. */
    readonly version?: string | undefined;
    /** The mode command's switch, which runs init again; undefined for init itself. */
    readonly switching: object | undefined;
    readonly onWarn?: (message: string) => void;
  },
): Promise<Rulesync | null> {
  const { format, switching, ...found } = need;
  if (switching === undefined && !usesRulesync(format, answers)) return Promise.resolve(null);
  return ensureRulesync(root, {
    ...found,
    channel: answers.mode === "rulesync" ? answers.channel : undefined,
  });
}
