// Schemas for per-user `config.json` (strict), system `config.json`, and `managed.json`
// (`defaults` + `policy`, forward-compatible); `schemas/{config,managed}.json` are generated from
// these definitions.
import * as v from "valibot";
import { CHANNELS, GENERATED, MODES } from "../modes.ts";
import { TARGET_SCOPES } from "./manifest-schema.ts";
import { lowerName, PERSISTENCE_MODES } from "./record-schema.ts";
import type { DeepReadonly } from "./validate.ts";
import { VALUE_FLOOR } from "./variable-schema.ts";

const schemaField = v.optional(v.pipe(v.string(), v.description("The JSON Schema of this file.")));

const templateField = v.optional(
  v.pipe(
    VALUE_FLOOR,
    v.minLength(1, "expected a template source"),
    v.description(
      "Default template source used by `ownctx install` when no template argument is passed (official id, `ownctx/<id>`, npm package, git repository, or local folder).",
    ),
  ),
);

const catalogListField = (description: string) =>
  v.optional(
    v.pipe(
      v.array(v.pipe(VALUE_FLOOR, v.minLength(1, "expected a git catalog repository"))),
      v.description(description),
    ),
  );

const softOfficialCatalogField = v.optional(
  v.pipe(
    v.boolean(),
    v.description(
      "Whether to include verified official templates from the built-in catalog (defaults to true; set to false for offline or air-gapped workstations).",
    ),
  ),
);

const softCommunityCatalogField = v.optional(
  v.pipe(
    v.boolean(),
    v.description(
      "Whether to include community templates from the built-in catalog (defaults to true; set to false for offline or air-gapped workstations).",
    ),
  ),
);

const userDirField = v.optional(
  v.pipe(
    VALUE_FLOOR,
    v.minLength(1, "expected a directory path"),
    v.description(
      "Directory storing user-scope templates and `.ownctx/` metadata (supports a leading `~/`).",
    ),
  ),
);

const softConfigEntries = {
  $schema: schemaField,
  template: templateField,
  catalogs: catalogListField(
    "Organization template catalog Git repositories (`gh:<org>/<repo>[#<ref>]` or a Git URL).",
  ),
  officialCatalog: softOfficialCatalogField,
  communityCatalog: softCommunityCatalogField,
  userDir: userDirField,
};

/** Per-user `config.json` schema: strict, rejecting unknown keys. */
export const userConfigSchema = v.strictObject(softConfigEntries);

/** System-wide `config.json` schema: ignores unknown keys for forward-compatible MDM rollouts. */
export const systemConfigSchema = v.object(softConfigEntries);

const managedDefaultsSchema = v.object({
  template: templateField,
  catalogs: catalogListField(
    "Default organization template catalog Git repositories merged with system and user catalogs.",
  ),
  officialCatalog: softOfficialCatalogField,
  communityCatalog: softCommunityCatalogField,
  userDir: userDirField,
  harnesses: v.optional(
    v.pipe(
      v.array(lowerName),
      v.minLength(1, "expected at least one harness"),
      v.description("Default target harnesses (canonical lowercase ids) used when not specified."),
    ),
  ),
  mode: v.optional(
    v.pipe(
      v.picklist(MODES),
      v.description('Default project mode when not specified: "rulesync" or "native".'),
    ),
  ),
  generated: v.optional(
    v.pipe(
      v.picklist(GENERATED),
      v.description(
        'Default handling of generated harness files in rulesync mode: "ignore" or "commit".',
      ),
    ),
  ),
  rulesyncInstall: v.optional(
    v.pipe(
      v.picklist(CHANNELS),
      v.description('Default Rulesync install channel in rulesync mode: "repo" or "global".'),
    ),
  ),
  persistence: v.optional(
    v.pipe(
      v.picklist(PERSISTENCE_MODES),
      v.description(
        'Default persistence mode for installed templates: "committed" or "gitignored".',
      ),
    ),
  ),
});

const sourcePatternList = (description: string) =>
  v.optional(
    v.pipe(
      v.array(v.pipe(VALUE_FLOOR, v.minLength(1, "expected a source pattern"))),
      v.description(description),
    ),
  );

const managedPolicySchema = v.object({
  officialCatalog: v.optional(
    v.pipe(
      v.literal(false),
      v.description(
        "Set to false to unconditionally disable the built-in official catalog across all layers.",
      ),
    ),
  ),
  communityCatalog: v.optional(
    v.pipe(
      v.literal(false),
      v.description(
        "Set to false to unconditionally disable the built-in community catalog across all layers.",
      ),
    ),
  ),
  catalogs: catalogListField(
    "Mandatory organization catalog Git repositories always included on top of user and environment catalogs.",
  ),
  allowedSources: sourcePatternList(
    'Allowlist of permitted template source patterns (keywords "official", "local", or canonical exact/prefix patterns ending in `/`). Filters templates only, never catalog URLs.',
  ),
  blockedSources: sourcePatternList(
    "Blocklist of forbidden template and non-policy catalog source patterns, evaluated before allowedSources.",
  ),
  allowedHarnesses: v.optional(
    v.pipe(
      v.array(lowerName),
      v.minLength(1, "expected at least one harness"),
      v.description(
        "Permitted target harness ids; narrows interactive pickers and refuses others.",
      ),
    ),
  ),
  allowedModes: v.optional(
    v.pipe(
      v.array(v.picklist(MODES)),
      v.minLength(1, "expected at least one mode"),
      v.description('Permitted project modes ("rulesync", "native").'),
    ),
  ),
  allowedGenerated: v.optional(
    v.pipe(
      v.array(v.picklist(GENERATED)),
      v.minLength(1, "expected at least one generated setting"),
      v.description('Permitted generated-file settings in rulesync mode ("ignore", "commit").'),
    ),
  ),
  allowedRulesyncInstall: v.optional(
    v.pipe(
      v.array(v.picklist(CHANNELS)),
      v.minLength(1, "expected at least one rulesync install channel"),
      v.description('Permitted Rulesync install channels ("repo", "global").'),
    ),
  ),
  allowedPersistence: v.optional(
    v.pipe(
      v.array(v.picklist(PERSISTENCE_MODES)),
      v.minLength(1, "expected at least one persistence mode"),
      v.description('Permitted persistence modes ("committed", "gitignored").'),
    ),
  ),
  allowedScopes: v.optional(
    v.pipe(
      v.array(v.picklist(TARGET_SCOPES)),
      v.minLength(1, "expected at least one target scope"),
      v.description('Permitted target scopes for writes ("project", "user").'),
    ),
  ),
  allowNoMetadata: v.optional(
    v.pipe(
      v.boolean(),
      v.description("Whether `--no-metadata` installs are permitted (defaults to true)."),
    ),
  ),
  allowUntrusted: v.optional(
    v.pipe(
      v.boolean(),
      v.description(
        "Whether writing non-official templates carrying sensitive artifacts (hooks, MCP, scripts) is permitted (defaults to true; set to false to allow previews while refusing writes).",
      ),
    ),
  ),
});

/** Admin-enforced `managed.json` schema: overridable `defaults` and enforced `policy`. */
export const managedConfigSchema = v.object({
  $schema: schemaField,
  defaults: v.optional(
    v.pipe(
      managedDefaultsSchema,
      v.description(
        "Overridable machine-wide preset defaults applied when user config, environment variables, and CLI flags do not specify them.",
      ),
    ),
  ),
  policy: v.optional(
    v.pipe(
      managedPolicySchema,
      v.description(
        "Non-overridable enterprise constraints enforced above user config, environment variables, and CLI flags.",
      ),
    ),
  ),
});

export type UserConfig = DeepReadonly<v.InferOutput<typeof userConfigSchema>>;
export type SystemConfig = DeepReadonly<v.InferOutput<typeof systemConfigSchema>>;
export type ManagedDefaults = DeepReadonly<v.InferOutput<typeof managedDefaultsSchema>>;
export type ManagedPolicy = DeepReadonly<v.InferOutput<typeof managedPolicySchema>>;
export type ManagedConfig = DeepReadonly<v.InferOutput<typeof managedConfigSchema>>;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function unknownKeysOf(
  raw: Record<string, unknown>,
  entries: Readonly<Record<string, unknown>>,
  prefix: string,
): string[] {
  const unknown: string[] = [];
  for (const key of Object.keys(raw)) {
    if (!Object.hasOwn(entries, key)) unknown.push(prefix === "" ? key : `${prefix}.${key}`);
  }
  return unknown;
}

/**
 * Collects unknown keys on forward-compatible system or managed config objects at root and inside
 * `defaults` and `policy` (using `Object.hasOwn`) so callers can emit non-blocking warnings.
 */
export function collectUnknownKeys(
  raw: unknown,
  schema: typeof systemConfigSchema | typeof managedConfigSchema,
): readonly string[] {
  if (!isPlainObject(raw)) return [];
  const unknown = unknownKeysOf(raw, schema.entries, "");
  if (schema === managedConfigSchema) {
    if (Object.hasOwn(raw, "defaults") && isPlainObject(raw["defaults"]))
      unknown.push(...unknownKeysOf(raw["defaults"], managedDefaultsSchema.entries, "defaults"));
    if (Object.hasOwn(raw, "policy") && isPlainObject(raw["policy"]))
      unknown.push(...unknownKeysOf(raw["policy"], managedPolicySchema.entries, "policy"));
  }
  return unknown;
}
