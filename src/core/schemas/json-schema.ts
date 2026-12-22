import { toJsonSchema } from "@valibot/to-json-schema";
import { catalogEntrySchema, catalogSchema } from "./catalog-schema.ts";
import { managedConfigSchema, userConfigSchema } from "./config-schema.ts";
import { manifestSchema } from "./manifest-schema.ts";

/**
 * The JSON Schema `schemas/<name>.json` of each data file an editor opens, from the schema the CLI
 * validates with: template manifests, catalog `catalog.json` and entries, per-user `config.json`,
 * and admin-enforced `managed.json`. The cross-key checks have no JSON Schema form and are left to
 * the CLI.
 */
export function jsonSchemas(): Record<string, object> {
  return {
    manifest: toJsonSchema(manifestSchema, { errorMode: "ignore" }),
    catalog: toJsonSchema(catalogSchema, { errorMode: "ignore" }),
    "catalog-entry": toJsonSchema(catalogEntrySchema, { errorMode: "ignore" }),
    config: toJsonSchema(userConfigSchema, { errorMode: "ignore" }),
    managed: toJsonSchema(managedConfigSchema, { errorMode: "ignore" }),
  };
}
