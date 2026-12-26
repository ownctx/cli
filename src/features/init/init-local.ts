// `ownctx local [harnesses...]` feature: configures gitignored `rulesync.local.jsonc` harnesses
// without touching committed `.ownctx/record.json`, `.rulesync/`, `rulesync.jsonc`, or `.gitignore`,
// cleaning unmodified copies of switched-away harnesses and preserving native shared JSONC entries.
import { checkNoConflicts } from "../../core/conflicts.ts";
import { isGitRepoRoot } from "../../core/git.ts";
import type { Channel } from "../../core/modes.ts";
import { canAsk, CliError, type Output, type WriteFlags } from "../../core/output.ts";
import type { ManagedDefaults, ManagedPolicy } from "../../core/schemas/config-schema.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import type { AllRecords, Answers } from "../../core/schemas/record-schema.ts";
import { openTree } from "../../core/tree.ts";
import { applyPlan } from "../plan/plan.ts";
import {
  initRulesync,
  orderTargets,
  probeKnownTargets,
  readProjectConfig,
  survey,
  writeLocalTargets,
} from "../rulesync/rulesync-init-targets.ts";
import { rulesyncPostWrite } from "../rulesync/rulesync-plan.ts";
import { droppedTargetCopies } from "../rulesync/rulesync-reconcile-copies.ts";
import { type EffectiveSettings, loadSettings } from "../templates/templates-config.ts";
import { checkPolicyHarnesses, filterAllowedHarnesses } from "../templates/templates-policy.ts";
import { NEUTRAL_HARNESS, SHORT_TARGETS } from "./init-answers.ts";
import { askLocalHarnesses } from "./init-prompts.ts";
import { loadInstalledRecords } from "./init-targets.ts";

/** Flags accepted by `ownctx local [harnesses...]`. */
export interface LocalFlags extends WriteFlags {
  /** Target harnesses passed positionally or via `--harness`. */
  readonly harnesses?: readonly string[] | undefined;
  readonly harness?: readonly string[] | undefined;
  readonly rulesyncVersion?: string | undefined;
  readonly scope?: TargetScope | undefined;
  readonly user?: boolean | undefined;
}

/** Result of `configureLocal`. */
export interface LocalConfigured {
  readonly applied: boolean;
  readonly targets: readonly string[];
}

function validateLocalPreconditions(
  root: string,
  flags: LocalFlags,
  policy: ManagedPolicy,
  out: Output,
): { readonly records: AllRecords; readonly channel: Channel } {
  const { records } = loadInstalledRecords({
    root,
    out,
    scopeFlags: { scope: flags.scope, user: flags.user },
    policy,
    beforeCheck: (scope) => {
      if (scope === "user") {
        throw new CliError(
          "LOCAL_IN_USER_SCOPE",
          "ownctx local configures project-local harnesses in rulesync.local.jsonc and cannot be used in user scope; nothing was written",
          "usage",
        );
      }
    },
  });
  const rulesyncTemplate = records.templates.find((entry) => entry.record.mode === "rulesync");
  if (
    rulesyncTemplate === undefined ||
    records.generated !== "ignore" ||
    records.channel === undefined
  ) {
    throw new CliError(
      "LOCAL_NEEDS_IGNORE",
      "ownctx local requires an installed rulesync template with --generated ignore; nothing was written",
    );
  }
  checkNoConflicts(root, {
    force: flags.force === true,
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  return { records, channel: records.channel };
}

function explicitLocalHarnesses(flags: LocalFlags): readonly string[] | undefined {
  if (flags.harnesses !== undefined && flags.harnesses.length > 0) return flags.harnesses;
  if (flags.harness !== undefined && flags.harness.length > 0) return flags.harness;
  return undefined;
}

async function chooseLocalTargets(options: {
  readonly root: string;
  readonly flags: LocalFlags;
  readonly records: AllRecords;
  readonly defaults: ManagedDefaults;
  readonly policy: ManagedPolicy;
  readonly localTargets: readonly string[];
  readonly hasLocal: boolean;
}): Promise<readonly string[]> {
  const { root, flags, records, defaults, policy, localTargets, hasLocal } = options;
  const explicit = explicitLocalHarnesses(flags);
  if (explicit !== undefined) return explicit;
  if (canAsk(flags)) {
    const { report } = await survey(root, { records });
    const detected = SHORT_TARGETS.filter((target) => report.harnesses.includes(target));
    const defaultHarnesses =
      defaults.harnesses !== undefined && defaults.harnesses.length > 0
        ? defaults.harnesses
        : undefined;
    const initial =
      localTargets.length > 0
        ? localTargets
        : (defaultHarnesses ?? (detected.length > 0 ? detected : [NEUTRAL_HARNESS]));
    return askLocalHarnesses(initial, policy);
  }
  if (hasLocal && localTargets.length > 0) return localTargets;
  if (defaults.harnesses !== undefined && defaults.harnesses.length > 0) {
    const allowedDefaults = filterAllowedHarnesses(defaults.harnesses, policy);
    return allowedDefaults.length > 0 ? allowedDefaults : defaults.harnesses;
  }
  throw new CliError(
    "LOCAL_NEEDS_HARNESS",
    "no rulesync.local.jsonc found here: pass harness ids (e.g. ownctx local cursor --yes) to configure your local harnesses non-interactively, or run ownctx local on a terminal; nothing was written",
    "usage",
  );
}

/**
 * Configures or switches per-developer harnesses in `rulesync.local.jsonc` for a `rulesync` +
 * `ignore` project repository, leaving committed project files and `.gitignore` untouched.
 */
export async function configureLocal(
  root: string,
  flags: LocalFlags,
  out: Output,
  settings?: EffectiveSettings,
): Promise<LocalConfigured> {
  const activeSettings = settings ?? loadSettings();
  const policy = activeSettings.policy ?? {};
  const defaults = activeSettings.defaults ?? {};
  const { records, channel } = validateLocalPreconditions(root, flags, policy, out);

  const tree = await openTree(root);
  const { localTargets, hasLocal } = readProjectConfig(tree);
  const chosen = await chooseLocalTargets({
    root,
    flags,
    records,
    defaults,
    policy,
    localTargets,
    hasLocal,
  });
  checkPolicyHarnesses(chosen, policy);

  const answers: Answers = {
    mode: "rulesync",
    channel,
    generated: "ignore",
    harnesses: [],
    modules: [],
    variables: {},
  };
  const rulesync = await initRulesync(root, answers, {
    flags,
    format: "rulesync",
    version: flags.rulesyncVersion,
    switching: undefined,
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  if (rulesync === null) throw new Error("mode rulesync with no rulesync found");
  const known = await probeKnownTargets(chosen, rulesync);
  const { targets } = orderTargets(chosen, { known });
  const dropped = localTargets.filter((target) => !targets.includes(target));
  const copies =
    dropped.length > 0
      ? await droppedTargetCopies({
          root,
          droppedTargets: dropped,
          nextTargets: targets,
          rulesync,
          tree,
        })
      : { deleted: [] as string[], kept: [] as string[] };
  for (const path of copies.deleted) tree.delete(path);
  writeLocalTargets(tree, targets, { gitexclude: await isGitRepoRoot(root) });
  const postWrite = rulesyncPostWrite({ root, tree, answers, rulesync, scope: "project" });
  const applied = await applyPlan(out, {
    root,
    tree,
    flags,
    pruned: copies.deleted,
    postWrite,
    report: { local: true, targets },
  });
  return { applied, targets };
}
