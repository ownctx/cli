// Pure answer resolution for install/reconfigure: derives validated answers from CLI flags,
// recorded state, detection, and template manifest; interactive prompts only fill its input.
import * as v from "valibot";
import { RULESYNC_FORMAT } from "../../core/harnesses.ts";
import {
  type Channel,
  CHANNELS,
  checkNative,
  type Generated,
  GENERATED,
  type Mode,
  MODES,
  rulesyncChannel,
} from "../../core/modes.ts";
import type { ManagedDefaults, ManagedPolicy } from "../../core/schemas/config-schema.ts";
import type { Manifest } from "../../core/schemas/manifest-schema.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import { type Answers, answersSchema } from "../../core/schemas/record-schema.ts";
import { parseData } from "../../core/schemas/schema-validate.ts";
import {
  checkModules,
  checkVariables,
  resolveVariables,
} from "../template-render/template-render-variables.ts";
import {
  checkPolicyGenerated,
  checkPolicyHarnesses,
  checkPolicyMode,
  checkPolicyRulesyncInstall,
  filterAllowedRulesyncInstall,
  filterAllowedGenerated,
  filterAllowedHarnesses,
  filterAllowedModes,
} from "../templates/templates-policy.ts";

const SHORT_LIST = [
  { target: "claudecode", label: "Claude Code" },
  { target: "codexcli", label: "Codex CLI" },
  { target: "antigravity-cli", label: "Antigravity CLI" },
  { target: "copilot", label: "GitHub Copilot" },
  { target: "cursor", label: "Cursor" },
  { target: "opencode", label: "OpenCode" },
  { target: "cline", label: "Cline" },
  { target: "kilo", label: "Kilo Code" },
  { target: "junie", label: "JetBrains Junie" },
  { target: "agentsmd", label: "other harnesses that read AGENTS.md" },
] as const;

/** The rulesync targets of the short list that detection looks for. */
export const SHORT_HARNESSES: readonly string[] = SHORT_LIST.map((harness) => harness.target);
/** Neutral default harness proposed when no short-list harness is detected. */
export const NEUTRAL_HARNESS = "agentsmd";

/** The short list's harnesses, each by its canonical id and label. */
export const shortList = (): { id: string; label: string }[] =>
  SHORT_LIST.map(({ target, label }) => ({ id: target, label }));

/** The answers a run gives, each undefined where flags or prompts left it to the default. */
export interface AnswerInput {
  readonly mode?: Mode | undefined;
  readonly channel?: Channel | undefined;
  readonly harnesses?: readonly string[] | undefined;
  readonly modules?: readonly string[] | undefined;
  readonly generated?: Generated | undefined;
  /** The template's own variables: a flag's or a question's text, read as each one's type. */
  readonly variables?: Readonly<Record<string, unknown>> | undefined;
}

export interface AnswerContext {
  /** The answers `.ownctx/record.json` records, on a re-run. */
  readonly recorded: Answers | undefined;
  /** The detection's rulesync targets and manifests (`detect.ts` `DetectReport`). */
  readonly report: {
    readonly harnesses: readonly string[];
    readonly manifests?: readonly string[];
  };
  /** The template's manifest: its modules, and its own variables. */
  readonly manifest: Manifest;
  /** What the detection found for the template's variables, by name (detect-folders.ts). */
  readonly detected: Readonly<Record<string, string>>;
  /** The folder's name, which a variable's default may read (`template-render-provided.ts` `projectName`). */
  readonly folderName: string;
  /** Active target scope; defaults to `"project"`. */
  readonly scope?: TargetScope | undefined;
  /** Whether the target directory sits inside a Git repository; defaults to `true` when omitted. */
  readonly inGit?: boolean | undefined;
  /** Local targets read from `rulesync.local.jsonc`, used as fallback when recorded harnesses are empty. */
  readonly localTargets?: readonly string[] | undefined;
  /** Optional overridable preset defaults from `managed.json` `defaults`. */
  readonly defaults?: ManagedDefaults | undefined;
  /** Optional non-overridable constraints from `managed.json` `policy`. */
  readonly policy?: ManagedPolicy | undefined;
}

function pickAllowed<T extends string>(allowed: readonly T[], candidate: T): T {
  return allowed.includes(candidate) ? candidate : (allowed[0] ?? candidate);
}

function modulesOf(manifest: Manifest, chosen: readonly string[]): string[] {
  checkModules(manifest, chosen);
  return Object.keys(manifest.modules).filter((module) => chosen.includes(module));
}

// Undeclared given values stay for validation to refuse; disabled module variables are dropped.
function variablesOf(
  input: AnswerInput,
  context: AnswerContext,
  modules: readonly string[],
): Record<string, unknown> {
  const { manifest, recorded, detected, folderName } = context;
  return checkVariables(
    manifest,
    modules,
    resolveVariables({
      manifest,
      modules,
      given: input.variables,
      recorded: recorded?.variables,
      detected,
      project: folderName,
    }),
  );
}

function resolveMode(
  input: AnswerInput,
  context: AnswerContext,
  defaults: ManagedDefaults,
  policy: ManagedPolicy,
): Mode {
  const rawDefault: Mode =
    context.manifest.format === RULESYNC_FORMAT ? (defaults.mode ?? "rulesync") : "native";
  const defaultMode = pickAllowed(filterAllowedModes(MODES, policy), rawDefault);
  return input.mode ?? context.recorded?.mode ?? defaultMode;
}

function resolveGenerated(options: {
  readonly mode: Mode;
  readonly input: AnswerInput;
  readonly recorded: Answers | undefined;
  readonly defaults: ManagedDefaults;
  readonly policy: ManagedPolicy;
}): { readonly generated: Generated | undefined; readonly defaultGenerated: Generated } {
  const { mode, input, recorded, defaults, policy } = options;
  const defaultGenerated = pickAllowed(
    filterAllowedGenerated(GENERATED, policy),
    defaults.generated ?? "ignore",
  );
  if (mode !== "rulesync") return { generated: undefined, defaultGenerated };
  const recordedGenerated = recorded?.mode === "rulesync" ? recorded.generated : undefined;
  return {
    generated: input.generated ?? recordedGenerated ?? defaultGenerated,
    defaultGenerated,
  };
}

function defaultHarnessesFor(
  report: AnswerContext["report"],
  defaults: ManagedDefaults,
  policy: ManagedPolicy,
): readonly string[] {
  if (defaults.harnesses !== undefined) {
    const allowedDefaults = filterAllowedHarnesses(defaults.harnesses, policy);
    if (allowedDefaults.length > 0) return allowedDefaults;
  }
  const found = SHORT_HARNESSES.filter((target) => report.harnesses.includes(target));
  const allowedDetected = filterAllowedHarnesses(found, policy);
  if (allowedDetected.length > 0) return allowedDetected;
  const [firstAllowed] = policy.allowedHarnesses ?? [];
  return [firstAllowed ?? NEUTRAL_HARNESS];
}

function resolveHarnesses(options: {
  readonly mode: Mode;
  readonly generated: Generated | undefined;
  readonly input: AnswerInput;
  readonly context: AnswerContext;
  readonly defaults: ManagedDefaults;
  readonly policy: ManagedPolicy;
}): readonly string[] {
  const { mode, generated, input, context, defaults, policy } = options;
  if (input.harnesses !== undefined) return input.harnesses;
  const { recorded, localTargets, manifest, report } = context;
  if (recorded !== undefined && recorded.harnesses.length > 0) return recorded.harnesses;
  const needsHarnesses = mode === "native" || generated === "commit" || context.scope === "user";
  if (recorded !== undefined && !needsHarnesses) return recorded.harnesses;
  if (localTargets !== undefined && localTargets.length > 0) return localTargets;
  if (manifest.format !== RULESYNC_FORMAT) return [manifest.format];
  const fallback = defaultHarnessesFor(report, defaults, policy);
  return mode === "native" ? fallback.slice(0, 1) : fallback;
}

function resolveChannel(options: {
  readonly mode: Mode;
  readonly input: AnswerInput;
  readonly context: AnswerContext;
  readonly defaults: ManagedDefaults;
  readonly policy: ManagedPolicy;
}): { readonly channel: Channel | undefined; readonly defaultChannel: Channel } {
  const { mode, input, context, defaults, policy } = options;
  const hasPackageJson =
    context.scope === "user"
      ? false
      : (context.report.manifests?.includes("package.json") ?? false);
  const builtInChannel = rulesyncChannel({}, hasPackageJson);
  const rawDefault: Channel =
    context.scope === "user" ? "global" : (defaults.rulesyncInstall ?? builtInChannel);
  const defaultChannel = pickAllowed(filterAllowedRulesyncInstall(CHANNELS, policy), rawDefault);
  if (mode !== "rulesync") return { channel: undefined, defaultChannel };
  const recordedChannel =
    context.recorded?.mode === "rulesync" ? context.recorded.channel : undefined;
  return {
    channel: input.channel ?? recordedChannel ?? defaultChannel,
    defaultChannel,
  };
}

/**
 * Resolves and validates answers from flags, recorded answers, detection, and template manifest
 * defaults, refusing invalid mode/native combinations and policy violations. Both interactive
 * prompts and `--yes` route through this function.
 */
export function resolveAnswers(input: AnswerInput, context: AnswerContext): Answers {
  const defaults: ManagedDefaults = context.defaults ?? {};
  const policy: ManagedPolicy = context.policy ?? {};
  const mode = resolveMode(input, context, defaults, policy);
  const { generated, defaultGenerated } = resolveGenerated({
    mode,
    input,
    recorded: context.recorded,
    defaults,
    policy,
  });
  const harnesses = resolveHarnesses({ mode, generated, input, context, defaults, policy });
  checkNative(mode, { ...input, harnesses });
  checkPolicyMode(mode, policy);
  if (harnesses.length > 0) checkPolicyHarnesses(harnesses, policy);

  const modules = modulesOf(context.manifest, input.modules ?? context.recorded?.modules ?? []);
  const { channel, defaultChannel } = resolveChannel({ mode, input, context, defaults, policy });
  if (mode === "rulesync") {
    if (channel !== undefined) checkPolicyRulesyncInstall(channel, policy);
    if (generated !== undefined) checkPolicyGenerated(generated, policy);
  }
  const rulesync =
    mode === "rulesync"
      ? { channel: channel ?? defaultChannel, generated: generated ?? defaultGenerated }
      : {};
  const requireNonEmpty = input.harnesses !== undefined || context.scope === "user";
  const schema = requireNonEmpty
    ? v.pipe(
        answersSchema,
        v.forward(
          v.check((a) => a.harnesses.length >= 1, "expected at least one harness"),
          ["harnesses"],
        ),
      )
    : answersSchema;
  return parseData(
    schema,
    { mode, ...rulesync, harnesses, modules, variables: variablesOf(input, context, modules) },
    "the answers",
  );
}
