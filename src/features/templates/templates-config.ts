// Layered settings for templates, catalogs, and managed presets/policies: system `config.json` <
// `managed.json` `defaults` < user `config.json` < `OWNCTX_*` env vars, with `managed.json`
// `policy` always enforced on top. Validates source and catalog syntax without network fetches.
import * as v from "valibot";
import { BUILTIN_CATALOG } from "../../core/official.ts";
import { CliError } from "../../core/output.ts";
import type { ManagedDefaults, ManagedPolicy } from "../../core/schemas/config-schema.ts";
import { parseData } from "../../core/schemas/schema-validate.ts";
import { VALUE_FLOOR } from "../../core/schemas/variable-schema.ts";
import { readLayeredConfig } from "../../core/scope.ts";
import { parseOfficialShorthand, parseSource } from "./templates-source.ts";

/** Effective merged settings across system, managed, user, and environment layers. */
export interface EffectiveSettings {
  readonly template: string | undefined;
  /** Effective organization catalogs (soft/env plus `policy.catalogs`), deduplicated. */
  readonly catalogs: readonly string[];
  /**
   * Built-in official catalog git source, or `""` when disabled (`officialCatalog: false`,
   * `OWNCTX_OFFICIAL_CATALOG=false|0`, `managed.json` `policy.officialCatalog: false`, or omitted
   * in partial test fixtures).
   */
  readonly official?: string;
  /** Whether the built-in official catalog is enabled after applying all layers and policy. */
  readonly officialCatalog?: boolean;
  /**
   * Built-in community catalog git source, or `""` when disabled (`communityCatalog: false`,
   * `OWNCTX_COMMUNITY_CATALOG=false|0`, or `managed.json` `policy.communityCatalog: false`).
   */
  readonly community: string;
  /** Whether the built-in community catalog is enabled after applying all layers and policy. */
  readonly communityCatalog?: boolean;
  /** Overridable preset defaults from `managed.json` `defaults`. */
  readonly defaults?: ManagedDefaults;
  /** Non-overridable constraints from `managed.json` `policy`. */
  readonly policy?: ManagedPolicy;
  /** Catalog URLs mandated by `managed.json` `policy.catalogs` (always trusted and included). */
  readonly policyCatalogs?: readonly string[];
  /** Non-blocking warnings collected while reading system or managed config files. */
  readonly warnings?: readonly string[];
  /** Path of the active `managed.json` file, if loaded. */
  readonly managedFile?: string | undefined;
}

/** Fully resolved settings returned by `loadSettings()`. */
export interface ResolvedSettings extends EffectiveSettings {
  readonly official: string;
  readonly officialCatalog: boolean;
  readonly communityCatalog: boolean;
  readonly defaults: ManagedDefaults;
  readonly policy: ManagedPolicy;
  readonly policyCatalogs: readonly string[];
  readonly warnings: readonly string[];
  readonly managedFile: string | undefined;
}

function isGit(given: string): boolean {
  try {
    return parseSource(given).kind === "git";
  } catch {
    return false;
  }
}

const catalogLocation = v.pipe(
  VALUE_FLOOR,
  v.check(isGit, "expected a git repository, gh:<org>/<repo>[#<ref>] or a git URL[#<ref>]"),
);
const catalogList = v.array(catalogLocation);

const fromEnv = (name: string): string | undefined => {
  const value = process.env[name] ?? "";
  return value === "" ? undefined : value;
};

function validateTemplate(source: string | undefined, label: string): string | undefined {
  if (source === undefined) return undefined;
  if (parseOfficialShorthand(source) !== null) return source;
  try {
    parseSource(source);
    return source;
  } catch (error) {
    if (error instanceof CliError) throw new CliError(error.code, `${label}: ${error.message}`);
    throw error;
  }
}

function validateCatalogs(
  catalogs: readonly string[] | undefined,
  label: string,
  fieldPath?: string,
): readonly string[] {
  if (catalogs === undefined) return [];
  if (fieldPath === undefined) return parseData(catalogList, catalogs, label);
  return parseData(v.object({ [fieldPath]: catalogList }), { [fieldPath]: catalogs }, label)[
    fieldPath
  ]!;
}

const envCatalogs = (value: string): readonly string[] =>
  parseData(
    catalogList,
    value
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== ""),
    "OWNCTX_CATALOGS",
  );

function dedupe(items: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

interface BuiltinSlotInput {
  readonly envName: string;
  readonly systemValue: boolean | undefined;
  readonly defaultValue: boolean | undefined;
  readonly userValue: boolean | undefined;
  readonly policyDisabled: boolean;
}

function resolveBuiltinSlot(input: BuiltinSlotInput): {
  readonly enabled: boolean;
  readonly url: string;
} {
  let enabled = input.userValue ?? input.defaultValue ?? input.systemValue ?? true;
  let url: string = BUILTIN_CATALOG;
  const envValue = fromEnv(input.envName);
  if (envValue !== undefined) {
    const lower = envValue.toLowerCase();
    if (lower === "false" || lower === "0") {
      enabled = false;
    } else if (lower === "true" || lower === "1") {
      enabled = true;
    } else {
      enabled = true;
      url = parseData(catalogLocation, envValue, input.envName);
    }
  }
  if (input.policyDisabled) enabled = false;
  return { enabled, url: enabled ? url : "" };
}

/**
 * Resolves effective settings across system `config.json` < `managed.json` `defaults` < user
 * `config.json` < `OWNCTX_*` environment variables, with `managed.json` `policy` always enforced
 * on top. Re-read live on every call (zero policy caching).
 */
export function loadSettings(): ResolvedSettings {
  const layered = readLayeredConfig();
  const defaults: ManagedDefaults = layered.managed.defaults ?? {};
  const policy: ManagedPolicy = layered.managed.policy ?? {};

  const systemLabel = layered.systemFile ?? "system config.json";
  const managedLabel = layered.managedFile ?? "managed.json";
  const userLabel = layered.userFile;

  const systemTemplate = validateTemplate(layered.system.template, systemLabel);
  const managedTemplate = validateTemplate(defaults.template, managedLabel);
  const userTemplate = validateTemplate(layered.user.template, userLabel);
  const envTemplate = validateTemplate(fromEnv("OWNCTX_TEMPLATE"), "OWNCTX_TEMPLATE");

  const systemCatalogs = validateCatalogs(layered.system.catalogs, systemLabel, "catalogs");
  const managedDefaultCatalogs = validateCatalogs(
    defaults.catalogs,
    managedLabel,
    "defaults.catalogs",
  );
  const userCatalogs = validateCatalogs(layered.user.catalogs, userLabel, "catalogs");
  const policyCatalogs = dedupe(validateCatalogs(policy.catalogs, managedLabel, "policy.catalogs"));

  const listed = fromEnv("OWNCTX_CATALOGS");
  const softCatalogs =
    listed === undefined
      ? dedupe([...systemCatalogs, ...managedDefaultCatalogs, ...userCatalogs])
      : dedupe(envCatalogs(listed));
  const catalogs = dedupe([...softCatalogs, ...policyCatalogs]);

  const officialSlot = resolveBuiltinSlot({
    envName: "OWNCTX_OFFICIAL_CATALOG",
    systemValue: layered.system.officialCatalog,
    defaultValue: defaults.officialCatalog,
    userValue: layered.user.officialCatalog,
    policyDisabled: policy.officialCatalog === false,
  });
  const communitySlot = resolveBuiltinSlot({
    envName: "OWNCTX_COMMUNITY_CATALOG",
    systemValue: layered.system.communityCatalog,
    defaultValue: defaults.communityCatalog,
    userValue: layered.user.communityCatalog,
    policyDisabled: policy.communityCatalog === false,
  });

  return {
    template: envTemplate ?? userTemplate ?? managedTemplate ?? systemTemplate,
    catalogs,
    official: officialSlot.url,
    officialCatalog: officialSlot.enabled,
    community: communitySlot.url,
    communityCatalog: communitySlot.enabled,
    defaults,
    policy,
    policyCatalogs,
    warnings: layered.warnings,
    managedFile: layered.managedFile,
  };
}
