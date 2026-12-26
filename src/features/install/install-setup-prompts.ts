// Interactive terminal prompts for install, reconfigure, local, and mode: each prompt narrows
// choices to managed policy constraints and auto-selects when policy leaves a single option.
import {
  type Channel,
  CHANNELS,
  type Generated,
  GENERATED,
  type Mode,
  MODES,
} from "../../core/modes.ts";
import { CliError } from "../../core/output.ts";
import { type Choice, confirm, multiselect, select } from "../../core/prompts.ts";
import type { ManagedPolicy } from "../../core/schemas/config-schema.ts";
import { type Answers, ignoresGenerated, RECORD_FILE } from "../../core/schemas/record-schema.ts";
import { ownVariables } from "../template-render/template-render-variables.ts";
import {
  filterAllowedRulesyncInstall,
  filterAllowedGenerated,
  filterAllowedHarnesses,
  filterAllowedModes,
} from "../templates/templates-policy.ts";
import {
  type AnswerContext,
  type AnswerInput,
  NEUTRAL_HARNESS,
  shortList,
} from "./install-answers.ts";
import { askVariables } from "./install-variables.ts";

const MODE_HINTS: Readonly<Record<Mode, string>> = {
  rulesync: ".rulesync/ and rulesync.jsonc, rulesync generating each harness's files",
  native: "no .rulesync/ and no rulesync: one harness's own files, committed",
};

const CHANNEL_HINTS: Readonly<Record<Channel, string>> = {
  repo: "rulesync as a devDependency, one version for the team through the lockfile",
  global: "rulesync installed globally on the machine, for a project with no package.json",
};

type RulesyncAnswers = Extract<Answers, { readonly mode: "rulesync" }>;

function harnessChoices(chosen: readonly string[], policy: ManagedPolicy = {}): Choice[] {
  const short = shortList();
  const base: Choice[] = [
    ...short.map(({ id, label }) => ({ value: id, label, hint: id })),
    ...chosen
      .filter((id) => !short.some((harness) => harness.id === id))
      .map((id) => ({ value: id, label: id, hint: "" })),
  ];
  if (policy.allowedHarnesses === undefined) return base;
  const allowed = new Set(policy.allowedHarnesses);
  const filtered = base.filter((choice) => allowed.has(choice.value));
  for (const id of policy.allowedHarnesses) {
    if (!filtered.some((choice) => choice.value === id)) {
      filtered.push({ value: id, label: id, hint: "" });
    }
  }
  return filtered;
}

/** Prompts interactively for local harness selection (`rulesync.local.jsonc`), narrowing and auto-selecting under policy. */
export function askLocalHarnesses(
  initial: readonly string[],
  policy: ManagedPolicy = {},
): Promise<string[]> {
  const choices = harnessChoices(initial, policy);
  if (choices.length === 0) {
    throw new CliError(
      "POLICY_VIOLATION",
      "managed policy leaves no allowed harnesses to select; nothing was written",
    );
  }
  if (choices.length === 1 && choices[0] !== undefined) {
    return Promise.resolve([choices[0].value]);
  }
  const allowedInitial = filterAllowedHarnesses(initial, policy);
  const fallback = choices[0] === undefined ? [] : [choices[0].value];
  const preselected = allowedInitial.length > 0 ? allowedInitial : fallback;
  return multiselect(
    "Harnesses — the agents to generate the context for (--harness takes any canonical rulesync target id)",
    choices,
    preselected,
    true,
  );
}

/** Prompts interactively for a single target harness (used by `mode native`, `reconfigure`, and coexistence), narrowing under policy. */
export function askNativeHarnessChoice(
  initial: string,
  only?: readonly string[],
  policy: ManagedPolicy = {},
): Promise<string> {
  const short = shortList();
  let choices: Choice[] =
    only !== undefined && only.length > 0
      ? only.map((id) => {
          const known = short.find((entry) => entry.id === id);
          return { value: id, label: known?.label ?? id, hint: known === undefined ? "" : id };
        })
      : harnessChoices([initial], policy);
  if (only !== undefined && only.length > 0 && policy.allowedHarnesses !== undefined) {
    const allowed = new Set(policy.allowedHarnesses);
    choices = choices.filter((choice) => allowed.has(choice.value));
  }
  if (choices.length === 0) {
    throw new CliError(
      "POLICY_VIOLATION",
      "managed policy leaves no allowed harnesses to select; nothing was written",
    );
  }
  if (choices.length === 1 && choices[0] !== undefined) {
    return Promise.resolve(choices[0].value);
  }
  const effectiveInitial = choices.some((choice) => choice.value === initial)
    ? initial
    : (choices[0]?.value ?? initial);
  return select(
    "Harness — the agent to generate the context for (--harness)",
    choices,
    effectiveInitial,
  );
}

/** Prompts for target harnesses when not already provided by flags. */
export async function askHarnesses(
  given: AnswerInput,
  proposed: Answers,
  policy: ManagedPolicy = {},
): Promise<AnswerInput> {
  const harnesses = given.harnesses ?? (await askLocalHarnesses(proposed.harnesses, policy));
  return { ...given, harnesses };
}

/** Prompts for a single native harness when not already provided by flags. */
export async function askNativeHarness(
  given: AnswerInput,
  proposed: Answers,
  policy: ManagedPolicy = {},
): Promise<AnswerInput> {
  if (given.harnesses !== undefined) return given;
  const initial = proposed.harnesses[0] ?? NEUTRAL_HARNESS;
  const picked = await askNativeHarnessChoice(initial, undefined, policy);
  return { ...given, harnesses: [picked] };
}

/** Prompts for tracking mode (`rulesync` vs `native`), offering `native` only with one harness and no rulesync flags. */
export async function askMode(
  given: AnswerInput,
  proposed: Answers,
  policy: ManagedPolicy = {},
): Promise<AnswerInput> {
  if (given.mode !== undefined) return given;
  const sourced = given.channel !== undefined || given.generated !== undefined;
  const eligible = MODES.filter(
    (mode) => mode !== "native" || (proposed.harnesses.length === 1 && !sourced),
  );
  const offered = filterAllowedModes(eligible, policy);
  if (offered.length === 0) {
    throw new CliError(
      "POLICY_VIOLATION",
      `managed policy leaves no allowed mode for these options (policy.allowedModes: ${(policy.allowedModes ?? []).join(", ")}); nothing was written`,
    );
  }
  if (offered.length === 1 && policy.allowedModes !== undefined && offered[0] !== undefined) {
    return { ...given, mode: offered[0] };
  }
  const initial = offered.includes(proposed.mode) ? proposed.mode : (offered[0] ?? proposed.mode);
  const picked = await select(
    "Mode — what the project keeps (--mode)",
    offered.map((value) => ({ value, label: value, hint: MODE_HINTS[value] })),
    initial,
  );
  return { ...given, mode: MODES.find((m) => m === picked) ?? proposed.mode };
}

async function askChannel(
  given: AnswerInput,
  proposed: RulesyncAnswers,
  context: AnswerContext,
  policy: ManagedPolicy,
): Promise<Channel> {
  const allowed = filterAllowedRulesyncInstall(CHANNELS, policy);
  if (allowed.length === 0) {
    throw new CliError(
      "POLICY_VIOLATION",
      "managed policy leaves no allowed rulesync install channel; nothing was written",
    );
  }
  const isUser = context.scope === "user";
  const hasPackageJson = context.report.manifests?.includes("package.json") ?? false;
  let picked: string;
  if (given.channel !== undefined) {
    picked = given.channel;
  } else if (isUser || !hasPackageJson) {
    picked = proposed.channel;
  } else if (allowed.length === 1 && allowed[0] !== undefined) {
    picked = allowed[0];
  } else {
    const initial = allowed.includes(proposed.channel)
      ? proposed.channel
      : (allowed[0] ?? proposed.channel);
    picked = await select(
      "rulesync — where the project installs rulesync (--rulesync-install)",
      allowed.map((value) => ({ value, label: value, hint: CHANNEL_HINTS[value] })),
      initial,
    );
  }
  return CHANNELS.find((channel) => channel === picked) ?? proposed.channel;
}

async function askGenerated(
  given: AnswerInput,
  proposed: RulesyncAnswers,
  context: AnswerContext,
  policy: ManagedPolicy,
): Promise<Generated> {
  const allowed = filterAllowedGenerated(GENERATED, policy);
  if (allowed.length === 0) {
    throw new CliError(
      "POLICY_VIOLATION",
      "managed policy leaves no allowed generated setting; nothing was written",
    );
  }
  if (given.generated !== undefined) return given.generated;
  const isUser = context.scope === "user";
  const inGit = context.inGit ?? true;
  if (isUser || !inGit) return proposed.generated;
  if (allowed.length === 1 && allowed[0] !== undefined) return allowed[0];
  const ignored = await confirm(
    `Generated files — ignore the generated harness files in git, so only .rulesync/, rulesync.jsonc, and ${RECORD_FILE} are tracked (--generated)?`,
    ignoresGenerated(proposed),
  );
  return ignored ? "ignore" : "commit";
}

/** Prompts for rulesync channel and generated-file handling when mode is `rulesync`. */
export async function askRulesync(
  given: AnswerInput,
  proposed: Answers,
  context: AnswerContext,
  gitignored = false,
): Promise<AnswerInput> {
  if (proposed.mode !== "rulesync") return given;
  if (gitignored) return { ...given, channel: "global", generated: "ignore" };
  const policy = context.policy ?? {};
  const channel = await askChannel(given, proposed, context, policy);
  const generated = await askGenerated(given, proposed, context, policy);
  return { ...given, channel, generated };
}

/** Prompts for optional template modules when the manifest declares any. */
export async function askModules(
  given: AnswerInput,
  proposed: Answers,
  context: AnswerContext,
): Promise<AnswerInput> {
  if (Object.keys(context.manifest.modules).length === 0) return given;
  const modules =
    given.modules ??
    (await multiselect(
      "Modules — added to the core",
      Object.entries(context.manifest.modules).map(([value, { description = "" }]) => ({
        value,
        label: value,
        hint: description,
      })),
      proposed.modules,
      false,
    ));
  return { ...given, modules };
}

/** Prompts for the template's own variables for the chosen modules. */
export async function askVariablesOf(
  given: AnswerInput,
  proposed: Answers,
  context: AnswerContext,
): Promise<AnswerInput> {
  const own = ownVariables(context.manifest, proposed.modules);
  const asked = await askVariables(own, proposed.variables, given.variables ?? {});
  return { ...given, variables: { ...given.variables, ...asked } };
}
