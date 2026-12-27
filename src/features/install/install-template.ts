// Single-template install entry point and shared preflight validation (records, scope, persistence,
// managed policy, template resolution, and mode/scope guards).
import pkg from "../../../package.json" with { type: "json" };
import { checkNotSplitMode } from "../../core/ignored.ts";
import { canAsk, type Output } from "../../core/output.ts";
import { findTemplate, readAllRecords } from "../../core/record.ts";
import type { ManagedDefaults, ManagedPolicy } from "../../core/schemas/config-schema.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import type {
  AllRecords,
  InstalledTemplate,
  Persistence,
  TemplateRecordView,
} from "../../core/schemas/record-schema.ts";
import { checkTemplateScope, effectiveScope } from "../../core/scope.ts";
import { foldersOf } from "../detect/detect-folders.ts";
import { projectName } from "../template-render/template-render-provided.ts";
import {
  type ChosenTemplate,
  chooseTemplateForInstall,
  type InstallTemplateChoice,
} from "../templates/templates-choice.ts";
import {
  checkPolicyGenerated,
  checkPolicyHarnesses,
  checkPolicyMode,
  checkPolicyNoMetadata,
  checkPolicyPersistence,
  checkPolicyRulesyncInstall,
  checkPolicyScope,
  checkSourceAllowed,
  pinToSource,
} from "../templates/templates-policy.ts";
import { resolveTemplate } from "../templates/templates-resolve.ts";
import { checkGitignoredFlags, requireGitRepoRoot } from "./install-gitignored.ts";
import {
  checkFlags,
  checkModuleFlags,
  checkSameMode,
  type InstallFlags,
} from "./install-questions.ts";
import { toTemplateView } from "./install-reconcile.ts";
import { type InstallChange, type InstallResult, runInstall } from "./install-run.ts";

/** Shared preflight state validated ahead of both single and batch installs. */
export interface InstallPreflight {
  readonly records: AllRecords;
  readonly policy: ManagedPolicy;
  readonly defaults: ManagedDefaults;
  readonly scope: TargetScope;
  readonly persistence: Persistence;
}

/** Options for `runInstallTemplate`. */
export interface InstallTemplateOptions {
  readonly root: string;
  readonly flags: InstallFlags;
  readonly out: Output;
  readonly settings: InstallTemplateChoice["settings"];
  readonly change?: InstallChange | undefined;
}

async function resolveTargetTemplate(
  root: string,
  target: InstalledTemplate,
  out: Pick<Output, "say" | "note" | "warn" | "spin">,
): Promise<ChosenTemplate> {
  const template = await resolveTemplate(root, { pinned: target.record.template }, out);
  try {
    const variables = Object.entries(template.manifest.variables);
    return {
      ...template,
      detected: await foldersOf(root, variables),
      project: projectName(root),
    };
  } catch (error) {
    await template[Symbol.asyncDispose]();
    throw error;
  }
}

function resolvePersistence(options: {
  readonly scope: TargetScope;
  readonly defaults: InstallTemplateChoice["settings"]["defaults"];
  readonly policy: ManagedPolicy;
  readonly flags: InstallFlags;
  readonly existing?: Persistence | undefined;
}): Persistence {
  const { scope, defaults, policy, flags, existing } = options;
  if (existing !== undefined) return existing;
  if (flags.gitignored === true) return "gitignored";
  if (flags.gitignored === false) return "committed";
  const rawDefault: Persistence =
    scope === "user" ? "committed" : (defaults?.persistence ?? "committed");
  if (policy.allowedPersistence !== undefined && !policy.allowedPersistence.includes(rawDefault)) {
    return policy.allowedPersistence[0] ?? rawDefault;
  }
  return rawDefault;
}

function checkExplicitFlagPolicy(flags: InstallFlags, policy: ManagedPolicy): void {
  if (flags.mode !== undefined) checkPolicyMode(flags.mode, policy);
  if (flags.harness !== undefined && flags.harness.length > 0)
    checkPolicyHarnesses(flags.harness, policy);
  if (flags.generated !== undefined) checkPolicyGenerated(flags.generated, policy);
  if (flags.rulesyncInstall !== undefined)
    checkPolicyRulesyncInstall(flags.rulesyncInstall, policy);
}

/** Validates flags, records, scope, persistence, and explicit managed policy checks ahead of install. */
export function prepareInstallPreflight(options: {
  readonly root: string;
  readonly flags: InstallFlags;
  readonly out: Pick<Output, "warn">;
  readonly settings: InstallTemplateChoice["settings"];
  readonly existingPersistence?: Persistence | undefined;
  readonly warnRecords?: boolean | undefined;
}): InstallPreflight {
  const { root, flags, out, settings, existingPersistence, warnRecords } = options;
  checkFlags(flags);
  const records = readAllRecords(
    root,
    pkg.version,
    warnRecords === true
      ? {
          onWarn: (message) => {
            out.warn([message]);
          },
        }
      : undefined,
  );
  const policy = settings.policy ?? {};
  const defaults = settings.defaults ?? {};
  const scope = effectiveScope({ scope: flags.scope, user: flags.user }, records);
  checkPolicyScope(scope, policy);
  checkPolicyNoMetadata(flags.noMetadata === true, policy);
  const persistence = resolvePersistence({
    scope,
    defaults,
    policy,
    flags,
    existing: existingPersistence,
  });
  if (scope !== "user") checkPolicyPersistence(persistence, policy);
  checkExplicitFlagPolicy(flags, policy);
  return { records, policy, defaults, scope, persistence };
}

async function checkPersistencePrerequisites(
  root: string,
  preflight: InstallPreflight,
  flags: InstallFlags,
  change: InstallChange | undefined,
): Promise<void> {
  if (preflight.persistence === "gitignored") {
    if (change?.targetTemplate === undefined) {
      checkGitignoredFlags({ ...flags, gitignored: true });
    }
    await requireGitRepoRoot(root);
    return;
  }
  if (preflight.scope !== "user" && flags.noMetadata !== true) {
    await checkNotSplitMode(root);
  }
}

async function resolveTemplateForRun(options: {
  readonly root: string;
  readonly flags: InstallFlags;
  readonly preflight: InstallPreflight;
  readonly installed: InstalledTemplate | null;
  readonly settings: InstallTemplateChoice["settings"];
  readonly out: Output;
}): Promise<ChosenTemplate> {
  const { root, flags, preflight, installed, settings, out } = options;
  if (installed !== null) {
    checkSourceAllowed(pinToSource(installed.record.template, root), preflight.policy, root);
    return resolveTargetTemplate(root, installed, out);
  }
  const emptyRecords: AllRecords = {
    committed: null,
    local: null,
    scope: preflight.scope,
    channel: undefined,
    generated: undefined,
    rulesync: undefined,
    templates: [],
  };
  return chooseTemplateForInstall(
    root,
    {
      template: flags.template,
      records: flags.noMetadata === true ? emptyRecords : preflight.records,
      persistence: preflight.persistence,
      ask: canAsk(flags),
      settings,
      harnesses: flags.harness ?? [],
      force: flags.force === true,
      scope: preflight.scope,
    },
    out,
  );
}

function validateTemplateForRun(options: {
  readonly flags: InstallFlags;
  readonly scope: TargetScope;
  readonly installed: InstalledTemplate | null;
  readonly state: TemplateRecordView | null;
  readonly template: ChosenTemplate;
  readonly change: InstallChange | undefined;
  readonly out: Output;
}): InstallChange | undefined {
  const { flags, scope, installed, state, template, change, out } = options;
  const onWarn = (message: string): void => {
    out.warn([message]);
  };
  const switchingSameMode =
    state !== null &&
    change?.switching === undefined &&
    checkSameMode(flags, state.answers, onWarn);
  const effectiveChange = switchingSameMode
    ? { ...change, switching: { from: state.answers.mode } }
    : change;
  if (
    change?.targetTemplate === undefined &&
    (installed === null || flags.template !== undefined)
  ) {
    checkTemplateScope(template.manifest.id, template.manifest.scope, scope, {
      force: flags.force === true,
      onWarn,
    });
  }
  // Refuse unknown `--modules` before detection runs rulesync.
  checkModuleFlags(flags, template.manifest);
  return effectiveChange;
}

/**
 * Installs or updates one template in `root` using multi-template metadata, returning what
 * it wrote with or null when nothing changed.
 */
export function installTemplate(
  root: string,
  flags: InstallFlags,
  out: Output,
  settings: InstallTemplateChoice["settings"],
): Promise<InstallResult | null> {
  return runInstallTemplate({ root, flags, out, settings });
}

/** Internal install entry point supporting `InstallChange` overrides from `module`, `mode`, `reconfigure`, and batch install. */
export async function runInstallTemplate(
  options: InstallTemplateOptions,
): Promise<InstallResult | null> {
  const { root, flags, out, settings, change } = options;
  const preflight = prepareInstallPreflight({
    root,
    flags,
    out,
    settings,
    existingPersistence: change?.targetTemplate?.persistence,
    warnRecords: change === undefined,
  });
  await checkPersistencePrerequisites(root, preflight, flags, change);
  let installed: InstalledTemplate | null = change?.targetTemplate ?? null;
  const template = await resolveTemplateForRun({
    root,
    flags,
    preflight,
    installed,
    settings,
    out,
  });
  try {
    if (installed === null && flags.noMetadata !== true) {
      installed = findTemplate(preflight.records, template.manifest.id);
    }
    const state = installed === null ? null : toTemplateView(installed, preflight.records);
    const effectiveChange = validateTemplateForRun({
      flags,
      scope: preflight.scope,
      installed,
      state,
      template,
      change,
      out,
    });
    return await runInstall(
      {
        root,
        flags,
        records: preflight.records,
        installed,
        state,
        persistence: preflight.persistence,
        template,
        change: effectiveChange,
        scope: preflight.scope,
        settings,
      },
      out,
    );
  } finally {
    await template[Symbol.asyncDispose]();
  }
}
