// Template selection for `ownctx install`: multi-template bare-install and duplicate-ID guards,
// dynamic official resolution (`ownctx/<id>` and bare `<id>`), policy-after-resolution enforcement,
// and bare non-interactive single-candidate auto-selection or `MISSING_TEMPLATE` refusal.
import { CliError, type Output } from "../../core/output.ts";
import { findTemplate } from "../../core/record.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import type { AllRecords, Persistence } from "../../core/schemas/record-schema.ts";
import {
  askTemplate,
  checkFormat,
  collectTemplateCandidates,
} from "../catalogs/catalogs-picker.ts";
import { foldersOf } from "../detect/detect-folders.ts";
import { projectName } from "../template-render/template-render-provided.ts";
import type { EffectiveSettings } from "./templates-config.ts";
import { checkSourceAllowed } from "./templates-policy.ts";
import { type CatalogPick, resolveTemplate, resolveTemplateInput } from "./templates-resolve.ts";
import type { ResolvedTemplate } from "./templates-temp.ts";

/**
 * The template chosen, detected values for `detect`-enabled variables, and the project folder name.
 */
export interface ChosenTemplate extends ResolvedTemplate {
  readonly detected: Readonly<Record<string, string>>;
  readonly project: string;
}

/** Input for multi-template `chooseTemplateForInstall`. */
export interface InstallTemplateChoice {
  readonly template: string | undefined;
  readonly records: AllRecords;
  readonly persistence: Persistence;
  readonly ask: boolean;
  readonly settings: EffectiveSettings;
  readonly harnesses?: readonly string[];
  readonly force?: boolean | undefined;
  readonly scope?: TargetScope | undefined;
}

interface DecidedSource {
  readonly source: string;
  readonly pick?: CatalogPick;
}

const missingTemplateError = (): CliError =>
  new CliError(
    "MISSING_TEMPLATE",
    "no template specified: pass `ownctx install <template>`, set `template` in config.json (or OWNCTX_TEMPLATE), or run interactively to pick one; nothing was written",
  );

/**
 * Refuses bare `ownctx install` when templates are already installed in the directory, pointing to
 * dedicated commands for local harnesses, adding another template, or reconfiguring.
 */
export function checkBareInstall(records: AllRecords): void {
  if (records.templates.length === 0) return;
  const installed = records.templates.map((entry) => entry.id).join(", ");
  throw new CliError(
    "TEMPLATES_ALREADY_INSTALLED",
    `this directory already has ownctx templates installed (${installed}): run ownctx local to configure local harnesses, ownctx install <template> to add another template, or ownctx reconfigure to change an installed template's answers; nothing was written`,
  );
}

/**
 * Refuses installing `templateId` when it is already installed across committed or gitignored
 * records (unless `--force` is passed on the same persistence mode).
 */
export function checkNotDuplicateInstall(
  records: AllRecords,
  templateId: string,
  targetPersistence: Persistence,
  options: {
    readonly force?: boolean | undefined;
    readonly onWarn?: (message: string) => void;
  } = {},
): void {
  const existing = findTemplate(records, templateId);
  if (existing === null) return;
  if (existing.persistence !== targetPersistence) {
    throw new CliError(
      "DUPLICATE_TEMPLATE",
      `template ${templateId} is already installed as ${existing.persistence}: run ownctx persist ${targetPersistence} ${templateId} to change its persistence instead of re-installing it; nothing was written`,
    );
  }
  if (options.force === true) {
    options.onWarn?.(
      `Warning: template ${templateId} is already installed; re-installing because --force was passed.`,
    );
    return;
  }
  throw new CliError(
    "DUPLICATE_TEMPLATE",
    `template ${templateId} is already installed: pass --force to re-install it, or run ownctx upgrade ${templateId} / ownctx reconfigure ${templateId}; nothing was written`,
  );
}

async function resolveNonInteractiveBare(
  root: string,
  choice: InstallTemplateChoice,
  out: Pick<Output, "say" | "note" | "spin">,
): Promise<DecidedSource> {
  if (choice.settings.template !== undefined)
    return resolveTemplateInput(choice.settings.template, choice.settings, out);

  const candidates = await collectTemplateCandidates({
    root,
    settings: choice.settings,
    harnesses: choice.harnesses ?? [],
    out,
    scope: choice.scope,
  });
  const total = candidates.catalogPicks.length + candidates.localChoices.length;
  if (total !== 1) throw missingTemplateError();
  const [onlyCatalog] = candidates.catalogPicks;
  if (onlyCatalog !== undefined) {
    const pick: CatalogPick = {
      source: onlyCatalog.source,
      format: onlyCatalog.format,
      catalog: onlyCatalog.catalog,
    };
    return { source: pick.source, pick };
  }
  return { source: candidates.localChoices[0]!.source };
}

async function decideSource(
  root: string,
  choice: InstallTemplateChoice,
  out: Pick<Output, "say" | "note" | "spin">,
): Promise<DecidedSource> {
  if (choice.template !== undefined)
    return resolveTemplateInput(choice.template, choice.settings, out);
  if (!choice.ask) return resolveNonInteractiveBare(root, choice, out);

  const asked = await askTemplate({
    root,
    settings: choice.settings,
    harnesses: choice.harnesses ?? [],
    out,
    scope: choice.scope,
  });
  if (asked !== null) {
    if (asked.pick !== undefined) return asked;
    return resolveTemplateInput(asked.source, choice.settings, out);
  }
  if (choice.settings.template !== undefined)
    return resolveTemplateInput(choice.settings.template, choice.settings, out);
  throw missingTemplateError();
}

/**
 * Resolves the template for a multi-template `ownctx install` run:
 * refuses bare `install` on an already-initialized directory, resolves dynamic official shorthand
 * before enforcing `checkSourceAllowed`, fetches the concrete source, and enforces duplicate-ID
 * guards across committed and gitignored records.
 */
export async function chooseTemplateForInstall(
  root: string,
  choice: InstallTemplateChoice,
  out: Pick<Output, "say" | "note" | "warn" | "spin">,
): Promise<ChosenTemplate> {
  if (choice.template === undefined) checkBareInstall(choice.records);
  const decided = await decideSource(root, choice, out);
  checkSourceAllowed(decided.source, choice.settings.policy ?? {}, root);
  const template = await resolveTemplate(root, { source: decided.source }, out);
  try {
    checkNotDuplicateInstall(choice.records, template.manifest.id, choice.persistence, {
      force: choice.force,
      onWarn: (message) => {
        out.warn([message]);
      },
    });
    if (decided.pick !== undefined) checkFormat(decided.pick, template.manifest, out);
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
