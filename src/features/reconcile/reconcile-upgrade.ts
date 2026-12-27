// `ownctx upgrade [template...]` use case: upgrades one or all installed committed and gitignored
// templates against `.ownctx/bases/<id>.json`, hoisting pre-existing conflict checks before batch
// runs and refusing single-template flags (`--to`, `--var`) when targeting 2+ templates.
import pkg from "../../../package.json" with { type: "json" };
import { checkNoConflicts, stagingDir } from "../../core/conflicts.ts";
import { checkNotSplitMode } from "../../core/ignored.ts";
import { CliError, okDocument, type Output, previewOnly } from "../../core/output.ts";
import { readAllRecords } from "../../core/record.ts";
import { effectiveScope } from "../../core/scope.ts";
import type { ManagedPolicy } from "../../core/schemas/config-schema.ts";
import {
  type AllRecords,
  type InstalledTemplate,
  RECORD_FILE,
  RECORD_LOCAL_FILE,
} from "../../core/schemas/record-schema.ts";
import { toTemplateView } from "../install/install-reconcile.ts";
import { type EffectiveSettings, loadSettings } from "../templates/templates-config.ts";
import {
  checkPolicyScope,
  checkSourceAllowed,
  pinToSource,
} from "../templates/templates-policy.ts";
import { upgradeTrust } from "../templates/templates-trust-upgrade.ts";
import { sayPlan } from "./reconcile-review.ts";
import { applyReconcile } from "./reconcile-run.ts";
import { resolveExplicitTemplates } from "./reconcile-select.ts";
import { upgradeTarget } from "./reconcile-target.ts";
import {
  blockedVersionMessage,
  buildUpgradeReport,
  upgradeBatch,
  upgradeReconcileInput,
} from "./reconcile-upgrade-batch.ts";
import { planSingleUpgrade, type UpgradePlanFlags } from "./reconcile-upgrade-plan.ts";

export interface UpgradeFlags extends UpgradePlanFlags {
  /** The template version to move to, an exact one or `latest`; the latest of its major without. */
  readonly to?: string;
  /** Optional explicit template IDs to upgrade; defaults to all installed templates when omitted. */
  readonly templates?: readonly string[] | undefined;
}

// The update check of a target that needs another ownctx: what it found, upgrade guidance and the
// npx command included, exiting 0; any other run refuses it.
function reportBlocked(
  from: string,
  target: Extract<Awaited<ReturnType<typeof upgradeTarget>>, { template: null }>,
  flags: UpgradeFlags,
  out: Output,
): null {
  if (!previewOnly(flags)) throw target.refusal;
  out.say(blockedVersionMessage(target.versions));
  out.print(
    okDocument(out, {
      applied: false,
      changes: [],
      postWriteCommands: [],
      ...(flags.diff === true ? { diffs: [] } : {}),
      report: { from, to: pkg.version, template: target.versions },
    }),
  );
  return null;
}

function selectTemplatesToUpgrade(
  records: AllRecords,
  requested: readonly string[] | undefined,
): readonly InstalledTemplate[] {
  if (records.templates.length === 0) {
    throw new CliError(
      "NO_RECORD",
      `no ${RECORD_FILE} or ${RECORD_LOCAL_FILE} here: run ownctx install first; nothing was written`,
    );
  }
  const explicit = requested?.filter((id) => id.trim() !== "") ?? [];
  return explicit.length === 0 ? records.templates : resolveExplicitTemplates(records, explicit);
}

function checkMultiTemplateUpgradeFlags(flags: UpgradeFlags, count: number): void {
  if (count < 2) return;
  if (flags.to !== undefined) {
    throw new CliError(
      "MULTI_TEMPLATE_FLAG",
      "--to targets a single template version and cannot be used when upgrading multiple templates: specify one template id; nothing was written",
      "usage",
    );
  }
  if (flags.var !== undefined && Object.keys(flags.var).length > 0) {
    throw new CliError(
      "MULTI_TEMPLATE_FLAG",
      "--var targets a single template and cannot be used when upgrading multiple templates: specify one template id; nothing was written",
      "usage",
    );
  }
}

async function upgradeSingle(options: {
  readonly root: string;
  readonly installed: InstalledTemplate;
  readonly records: AllRecords;
  readonly flags: UpgradeFlags;
  readonly out: Output;
  readonly policy: ManagedPolicy;
}): Promise<string | null> {
  const { root, installed, records, flags, out, policy } = options;
  checkSourceAllowed(pinToSource(installed.record.template, root), policy, root);
  const state = toTemplateView(installed, records);
  const target = await upgradeTarget(root, installed.record.template, flags.to, out);
  if (target.template === null) return reportBlocked(state.ownctx, target, flags, out);
  await using template = target.template;
  const upgrading = await planSingleUpgrade({
    root,
    installed,
    records,
    next: template,
    flags,
    out,
  });
  const staging = stagingDir(root);
  sayPlan(upgrading.plan, staging, out);
  const trust = await upgradeTrust(
    {
      root,
      state: upgrading.state,
      next: template,
      answers: upgrading.answers,
      rulesync: upgrading.rulesync,
    },
    flags,
    out,
  );
  const report = buildUpgradeReport({
    installed,
    upgrading,
    targetVersions: target.versions,
    staging,
    trust,
  });
  const applied = await applyReconcile(
    out,
    upgradeReconcileInput({
      root,
      installed,
      upgrading,
      flags,
      templateDir: template.dir,
      report,
    }),
  );
  return applied ? upgrading.state.ownctx : null;
}

/**
 * Upgrades one or more installed templates in `root`; returns the `ownctx` version upgraded from,
 * or null when nothing was written.
 */
export async function runUpgrade(
  root: string,
  flags: UpgradeFlags,
  out: Output,
  settings?: EffectiveSettings,
): Promise<string | null> {
  const records = readAllRecords(root, pkg.version, {
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  const policy = (settings ?? loadSettings()).policy ?? {};
  const scope = effectiveScope({ scope: flags.scope, user: flags.user }, records);
  checkPolicyScope(scope, policy);
  const selectedTemplates = selectTemplatesToUpgrade(records, flags.templates);
  checkMultiTemplateUpgradeFlags(flags, selectedTemplates.length);
  if (scope !== "user" && selectedTemplates.some((entry) => entry.persistence === "committed")) {
    await checkNotSplitMode(root);
  }
  checkNoConflicts(root, {
    force: flags.force === true,
    onWarn: (message) => {
      out.warn([message]);
    },
  });

  if (selectedTemplates.length === 1 && selectedTemplates[0] !== undefined) {
    return upgradeSingle({ root, installed: selectedTemplates[0], records, flags, out, policy });
  }
  return upgradeBatch({ root, selectedTemplates, flags, out, policy });
}
