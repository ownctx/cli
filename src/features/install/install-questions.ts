// Install question orchestration and flag validation: routes interactive prompts or flag/default
// resolution into `resolveAnswers`.
import { RULESYNC_FORMAT } from "../../core/harnesses.ts";
import { type Channel, checkNative, type Generated, type Mode, MODES } from "../../core/modes.ts";
import { canAsk, CliError, type WriteFlags } from "../../core/output.ts";
import { select } from "../../core/prompts.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import { type Answers, RECORD_FILE } from "../../core/schemas/record-schema.ts";
import { checkModules } from "../template-render/template-render-variables.ts";
import { filterAllowedModes } from "../templates/templates-policy.ts";
import { type AnswerContext, type AnswerInput, resolveAnswers } from "./install-answers.ts";
import { checkGitignoredFlags } from "./install-gitignored.ts";
import {
  askHarnesses,
  askMode,
  askModules,
  askNativeHarness,
  askRulesync,
  askVariablesOf,
} from "./install-setup-prompts.ts";

/** The flags of `ownctx install`, as commander reads them. */
export interface InstallFlags extends WriteFlags {
  /** Template argument (official ID, `ownctx/<id>`, npm, git, or local folder). */
  readonly template?: string | undefined;
  readonly mode?: Mode | undefined;
  /** `--rulesync-install <channel>`, mode rulesync only. */
  readonly rulesyncInstall?: Channel | undefined;
  /** `--rulesync-version <spec>`, Rulesync version or range to install when none is installed. */
  readonly rulesyncVersion?: string | undefined;
  /** `--from <target>`, Rulesync target ID to import a native template's files as. */
  readonly from?: string | undefined;
  readonly harness?: readonly string[] | undefined;
  readonly modules?: readonly string[] | undefined;
  /** `--generated ignore|commit`, mode rulesync only. */
  readonly generated?: Generated | undefined;
  /** `--var <name>=<value>`, the template's own variables. */
  readonly var?: Readonly<Record<string, string>> | undefined;
  readonly rootRule?: string | undefined;
  /** mode's `--prune`: prunes retired Rulesync sources when switching the last rulesync template to native. */
  readonly prune?: boolean | undefined;
  /** `--scope <project|user>`: target project or user scope. */
  readonly scope?: TargetScope | undefined;
  /** `-u, --user`: target the user-scope directory instead of the current directory. */
  readonly user?: boolean | undefined;
  /** `--gitignored`: store personal state in `.ownctx/record.local.json` fenced in `$GIT_COMMON_DIR/info/exclude`. */
  readonly gitignored?: boolean | undefined;
  /** `--no-metadata`: one-shot render without `.ownctx/` metadata. */
  readonly noMetadata?: boolean | undefined;
}

/**
 * Whether `flags` keep a harness-format template on its own harness with no Rulesync opt-in:
 * `format` is not `rulesync` and no flag asks for mode rulesync, a rulesync option, or another
 * harness.
 */
export function isDirectHarness(flags: InstallFlags, format: string): boolean {
  return (
    format !== RULESYNC_FORMAT &&
    flags.mode !== "rulesync" &&
    flags.rulesyncInstall === undefined &&
    flags.generated === undefined &&
    (flags.harness === undefined || (flags.harness.length === 1 && flags.harness[0] === format))
  );
}

function fromFlags(flags: InstallFlags): AnswerInput {
  const { mode, rulesyncInstall: channel, harness: harnesses, modules, generated } = flags;
  return { mode, channel, harnesses, modules, generated, variables: flags.var };
}

/** Refuses, before any question, what mode native or mutually exclusive flags cannot take. */
export const checkFlags = (flags: InstallFlags): void => {
  checkGitignoredFlags(flags);
  checkNative(flags.mode, fromFlags(flags));
};

/** Refuses, before detection runs rulesync, a module `--modules` names that the template does not declare. */
export const checkModuleFlags = (
  flags: InstallFlags,
  manifest: Parameters<typeof checkModules>[0],
): void => {
  checkModules(manifest, flags.modules ?? []);
};

/**
 * Refuses a re-run whose flags change the mode or the channel the record holds (`recorded`) unless
 * `--force` is passed, in which case it warns and returns true so install routes through mode-switch
 * conversion.
 */
export function checkSameMode(
  flags: InstallFlags,
  recorded: Answers,
  onWarn?: (message: string) => void,
): boolean {
  const channel = recorded.mode === "rulesync" ? recorded.channel : null;
  const changed = [
    flags.mode !== undefined && flags.mode !== recorded.mode ? `--mode ${flags.mode}` : null,
    flags.rulesyncInstall !== undefined && flags.rulesyncInstall !== channel
      ? `--rulesync-install ${flags.rulesyncInstall}`
      : null,
  ].filter((flag) => flag !== null);
  if (changed.length === 0) return false;
  const now = channel === null ? "mode native" : `mode rulesync, channel ${channel}`;
  if (flags.force === true) {
    onWarn?.(
      `Warning: ${changed.join(" and ")} changes what ${RECORD_FILE} records (${now}); switching because --force was passed.`,
    );
    return true;
  }
  throw new CliError(
    "MODE_ON_RERUN",
    `${changed.join(" and ")} changes what ${RECORD_FILE} records (${now}), which install does not change without --force: run ownctx mode <mode> [--rulesync-install <channel>] instead; nothing was written`,
  );
}

async function askTargeting(
  given: AnswerInput,
  context: AnswerContext,
  gitignored = false,
): Promise<AnswerInput> {
  const policy = context.policy ?? {};
  const allowedModes = filterAllowedModes(MODES, policy);
  const onlyNative = allowedModes.length === 1 && allowedModes[0] === "native";
  const harnessed = onlyNative
    ? await askNativeHarness(given, resolveAnswers(given, context), policy)
    : await askHarnesses(given, resolveAnswers(given, context), policy);
  const withMode = await askMode(harnessed, resolveAnswers(harnessed, context), policy);
  return askRulesync(withMode, resolveAnswers(withMode, context), context, gitignored);
}

// Each step proposes what `resolveAnswers` gives for the answers so far; a harness-format template
// with no Rulesync opt-in skips the Harnesses, Mode, and Rulesync prompts.
async function ask(flags: InstallFlags, context: AnswerContext): Promise<Answers> {
  const given = fromFlags(flags);
  const scoped = isDirectHarness(flags, context.manifest.format)
    ? given
    : await askTargeting(given, context, flags.gitignored === true);
  const listed = await askModules(scoped, resolveAnswers(scoped, context), context);
  return resolveAnswers(
    await askVariablesOf(listed, resolveAnswers(listed, context), context),
    context,
  );
}

/**
 * Re-runs interactive project questions pre-filled with the recorded values (`ownctx reconfigure`),
 * keeping the recorded mode/channel unless `--force` switches them.
 */
export async function askReconfigure(
  flags: InstallFlags,
  context: AnswerContext,
): Promise<Answers> {
  const given = fromFlags(flags);
  const policy = context.policy ?? {};
  const proposed = resolveAnswers(given, context);
  const modeSwitched =
    flags.force === true && flags.mode !== undefined && flags.mode !== context.recorded?.mode;
  let scoped = given;
  if (proposed.mode === "rulesync") {
    if (context.scope === "user" || proposed.generated === "commit")
      scoped = await askHarnesses(scoped, resolveAnswers(scoped, context), policy);
    if (modeSwitched) scoped = await askRulesync(scoped, resolveAnswers(scoped, context), context);
  } else if (context.manifest.format === RULESYNC_FORMAT || modeSwitched) {
    scoped = await askNativeHarness(scoped, resolveAnswers(scoped, context), policy);
  }
  const listed = await askModules(scoped, resolveAnswers(scoped, context), context);
  return resolveAnswers(
    await askVariablesOf(listed, resolveAnswers(listed, context), context),
    context,
  );
}

function resolveEffectiveMode(given: AnswerInput, context: AnswerContext): Mode {
  if (given.mode !== undefined) return given.mode;
  if (context.recorded !== undefined) return context.recorded.mode;
  const rawMode: Mode =
    context.manifest.format === RULESYNC_FORMAT ? (context.defaults?.mode ?? "rulesync") : "native";
  const allowedModes = filterAllowedModes(MODES, context.policy ?? {});
  return allowedModes.includes(rawMode) ? rawMode : (allowedModes[0] ?? rawMode);
}

/**
 * The answers of this run: asked on a terminal on a first install, else derived from flags,
 * recorded answers, and defaults.
 */
export async function answersFor(flags: InstallFlags, context: AnswerContext): Promise<Answers> {
  if (context.recorded === undefined && canAsk(flags)) return ask(flags, context);
  const given = fromFlags(flags);
  const effectiveMode = resolveEffectiveMode(given, context);
  // Personal `--gitignored` mode never uses channel `repo` or `generated: "commit"`.
  const normalized =
    flags.gitignored === true && effectiveMode === "rulesync"
      ? { ...given, channel: "global" as const, generated: "ignore" as const }
      : given;
  return resolveAnswers(normalized, context);
}

/**
 * Which root file's content the project rule keeps when they differ: asked on a terminal, else
 * `--root-rule`, else both.
 */
export function chooseRoot(flags: InstallFlags) {
  return (files: readonly string[]): Promise<string> => {
    if (flags.rootRule !== undefined || !canAsk(flags))
      return Promise.resolve(flags.rootRule ?? "both");
    const choices = [
      { value: "both", label: "both", hint: "each file's text, AGENTS.md first" },
      ...files.map((file) => ({ value: file, label: file, hint: "this file's text only" })),
    ];
    return select(
      "The project's root files differ: which content does the project rule keep?",
      choices,
      "both",
    );
  };
}
