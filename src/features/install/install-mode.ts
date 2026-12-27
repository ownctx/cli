// `ownctx mode <rulesync|native> [template]` use case: converts and reconciles a template's files
// via Rulesync generate/import and 3-way merge, keeping `.rulesync/` configs by default when
// switching to `native` unless `--prune` or `--force` is passed and no `rulesync` template remains.
import { checkNoConflicts } from "../../core/conflicts.ts";
import { textOf } from "../../core/files.ts";
import {
  type Channel,
  checkNative,
  type Generated,
  type Mode,
  rulesyncChannel,
} from "../../core/modes.ts";
import { canAsk, CliError, type Output, type WriteFlags } from "../../core/output.ts";
import { installedToAnswers } from "../../core/record.ts";
import type { ManagedPolicy } from "../../core/schemas/config-schema.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type AllRecords,
  type Answers,
  ignoresGenerated,
  type InstalledTemplate,
  RECORD_FILE,
  recordedChannel,
} from "../../core/schemas/record-schema.ts";
import { openTree } from "../../core/tree.ts";
import { sayRulesync } from "../rulesync/rulesync-install-from-native.ts";
import { readRulesyncConfigs } from "../rulesync/rulesync-install-targets.ts";
import { sayNative } from "../rulesync/rulesync-install-to-native.ts";
import type { InstallTemplateChoice } from "../templates/templates-choice.ts";
import {
  checkPolicyGenerated,
  checkPolicyHarnesses,
  checkPolicyMode,
  checkPolicyRulesyncInstall,
  checkSourceAllowed,
  pinToSource,
} from "../templates/templates-policy.ts";
import { NEUTRAL_HARNESS } from "./install-answers.ts";
import { checkGitignoredFlags, hasCommittedRulesync } from "./install-gitignored.ts";
import { runInstallTemplate } from "./install-template.ts";
import { askNativeHarnessChoice } from "./install-setup-prompts.ts";
import { loadInstalledRecords, pickInstalledTemplate } from "./install-select.ts";

export interface ModeFlags extends WriteFlags {
  /** Target template ID when 2+ templates are installed. */
  readonly template?: string | undefined;
  /** Prunes retired Rulesync sources when switching the last rulesync template to mode native. */
  readonly prune?: boolean | undefined;
  /** `--rulesync-install <channel>`, mode rulesync only. */
  readonly rulesyncInstall?: Channel | undefined;
  /** `--rulesync-version <spec>`, Rulesync version or range to install when none is installed. */
  readonly rulesyncVersion?: string | undefined;
  /** `--from <target>`, Rulesync target ID to import a native template's files as. */
  readonly from?: string | undefined;
  /** `--generated ignore|commit`, on a switch from mode native only. */
  readonly generated?: "ignore" | "commit" | undefined;
  /** `--harness <id>`, target harness when switching `rulesync` + `ignore` to mode native. */
  readonly harness?: readonly string[] | undefined;
  /** `--scope <project|user>`: target scope. */
  readonly scope?: TargetScope | undefined;
  /** `--user`: target user scope. */
  readonly user?: boolean | undefined;
}

/** Options for `switchMode`. */
export interface SwitchModeOptions {
  readonly root: string;
  readonly to: Mode;
  readonly flags: ModeFlags;
  readonly out: Output;
  readonly settings: InstallTemplateChoice["settings"];
}

function checkFlags(flags: ModeFlags, from: Mode, to: Mode, out: Output): void {
  if (flags.generated !== undefined && from !== "native")
    out.warn([
      `Warning: --generated goes with a switch from mode native only; ignoring --generated ${flags.generated} and keeping the recorded answer.`,
    ]);
  if (flags.harness !== undefined && to !== "native")
    out.warn(["Warning: --harness goes with a switch to mode native only; ignoring --harness."]);
}

function checkOneHarness(harnesses: readonly string[]): void {
  if (harnesses.length !== 1)
    throw new CliError(
      "SEVERAL_HARNESSES",
      `mode native takes one harness, and this project has ${harnesses.join(", ")}; keep mode rulesync for several harnesses; nothing was written`,
    );
}

async function checkGitignoredModeSwitch(options: {
  readonly root: string;
  readonly target: InstalledTemplate;
  readonly to: Mode;
  readonly flags: ModeFlags;
  readonly records: AllRecords;
}): Promise<void> {
  const { root, target, to, flags, records } = options;
  if (target.persistence !== "gitignored") return;
  checkGitignoredFlags({
    gitignored: true,
    generated: flags.generated,
    rulesyncInstall: flags.rulesyncInstall,
  });
  if (to === "rulesync" && (await hasCommittedRulesync(root, records))) {
    throw new CliError(
      "GITIGNORED_COEXISTENCE_MODE",
      `cannot switch gitignored template "${target.id}" to mode rulesync while a committed rulesync.jsonc or committed rulesync template exists (that would modify committed .rulesync/ and rulesync.jsonc); keep mode native or run ownctx persist committed ${target.id} first; nothing was written`,
    );
  }
}

function resolveSwitchChannel(options: {
  readonly root: string;
  readonly to: Mode;
  readonly isGitignored: boolean;
  readonly scope: TargetScope;
  readonly flags: ModeFlags;
  readonly recordedAnswers: Answers;
  readonly records: AllRecords;
}): Channel | undefined {
  const { root, to, isGitignored, scope, flags, recordedAnswers, records } = options;
  if (to === "native") return undefined;
  // Gitignored templates always restrict channel to `global` so `package.json` is never modified.
  if (isGitignored) return "global";
  return rulesyncChannel(
    { channel: flags.rulesyncInstall ?? recordedChannel(recordedAnswers) ?? records.channel },
    scope === "user" ? false : textOf(root, "package.json") !== null,
  );
}

function resolveSwitchGenerated(options: {
  readonly to: Mode;
  readonly from: Mode;
  readonly isGitignored: boolean;
  readonly flags: ModeFlags;
  readonly records: AllRecords;
}): Generated | undefined {
  const { to, from, isGitignored, flags, records } = options;
  if (to === "native" || from !== "native") return undefined;
  if (isGitignored) return "ignore";
  return flags.generated ?? records.generated ?? "commit";
}

async function resolveNativeSwitchHarness(options: {
  readonly root: string;
  readonly to: Mode;
  readonly scope: TargetScope;
  readonly flags: ModeFlags;
  readonly recordedAnswers: Answers;
  readonly policy: ManagedPolicy;
}): Promise<readonly string[] | undefined> {
  const { root, to, scope, flags, recordedAnswers, policy } = options;
  if (to !== "native") return undefined;
  if (flags.harness !== undefined && flags.harness.length > 0) {
    checkOneHarness(flags.harness);
    return flags.harness;
  }
  if (scope === "user" || !ignoresGenerated(recordedAnswers)) {
    checkOneHarness(recordedAnswers.harnesses);
    return undefined;
  }
  const { localTargets } = readRulesyncConfigs(await openTree(root));
  const candidates = localTargets.length > 0 ? localTargets : recordedAnswers.harnesses;
  if (candidates.length === 1) return candidates;
  if (canAsk(flags)) {
    const picked = await askNativeHarnessChoice(
      candidates[0] ?? NEUTRAL_HARNESS,
      candidates.length > 1 ? candidates : undefined,
      policy,
    );
    return [picked];
  }
  if (candidates.length > 1) {
    throw new CliError(
      "SEVERAL_HARNESSES",
      `mode native takes one harness, and rulesync.local.jsonc has ${candidates.join(", ")}; pass --harness <id> or keep mode rulesync for several harnesses; nothing was written`,
    );
  }
  throw new CliError(
    "NO_LOCAL_HARNESS",
    "mode native takes one harness, and no local harness is configured in rulesync.local.jsonc: pass --harness <id>; nothing was written",
  );
}

function sayModeOutcome(options: {
  readonly root: string;
  readonly to: Mode;
  readonly from: Mode;
  readonly channel: Channel | undefined;
  readonly answers: Answers;
  readonly out: Output;
}): void {
  const { root, to, from, channel, answers, out } = options;
  if (to === "native") {
    sayNative({ read: (path) => textOf(root, path) }, out);
    return;
  }
  if (from === "native") {
    sayRulesync(answers, out);
    return;
  }
  out.say(
    `Mode ${to} with --rulesync-install ${String(channel)}. Commit ${RECORD_FILE} and the files the channel changes.`,
  );
}

/**
 * Switches a template in `root` to mode `to` (or to another channel in mode rulesync) through
 * `runInstallTemplate`; returns false when the template is already in that mode and channel.
 */
export async function switchMode(options: SwitchModeOptions): Promise<boolean> {
  const { root, to, flags, out, settings } = options;
  checkNative(to, { channel: flags.rulesyncInstall, generated: flags.generated });
  const policy = settings.policy ?? {};
  const { records, scope } = loadInstalledRecords({
    root,
    out,
    scopeFlags: { scope: flags.scope, user: flags.user },
    policy,
  });
  checkPolicyMode(to, policy);
  const installedList = records.templates.map((entry) => entry.id).join(", ");
  const target = await pickInstalledTemplate({
    records,
    templateId: flags.template,
    flags,
    prompt: `Template — which installed template to switch to mode ${to}`,
    ambiguousMessage: `multiple templates are installed (${installedList}): pass <template> (e.g. ownctx mode ${to} <template>); nothing was written`,
  });
  checkSourceAllowed(pinToSource(target.record.template, root), policy, root);
  await checkGitignoredModeSwitch({ root, target, to, flags, records });

  const recordedAnswers = installedToAnswers(target.record, records);
  const from = recordedAnswers.mode;
  checkFlags(flags, from, to, out);
  const isGitignored = target.persistence === "gitignored";
  const channel = resolveSwitchChannel({
    root,
    to,
    isGitignored,
    scope,
    flags,
    recordedAnswers,
    records,
  });
  if (channel !== undefined) checkPolicyRulesyncInstall(channel, policy);
  if (to === from && channel === recordedChannel(recordedAnswers)) return false;

  const nativeHarness = await resolveNativeSwitchHarness({
    root,
    to,
    scope,
    flags,
    recordedAnswers,
    policy,
  });
  if (nativeHarness !== undefined) checkPolicyHarnesses(nativeHarness, policy);
  // Before any process: a staged conflict refuses ahead of every other check unless --force.
  checkNoConflicts(root, {
    force: flags.force === true,
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  const generated = resolveSwitchGenerated({ to, from, isGitignored, flags, records });
  if (generated !== undefined) checkPolicyGenerated(generated, policy);

  const written = await runInstallTemplate({
    root,
    flags: {
      ...flags,
      template: undefined,
      mode: to,
      rulesyncInstall: channel,
      generated,
      ...(nativeHarness === undefined ? {} : { harness: nativeHarness }),
    },
    out,
    settings,
    change: { targetTemplate: target, switching: { from } },
  });
  if (written !== null) sayModeOutcome({ root, to, from, channel, answers: written.answers, out });
  return true;
}
