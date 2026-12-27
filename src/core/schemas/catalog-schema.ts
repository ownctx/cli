// Catalog repository schemas (`catalog.json` and `templates/<namespace>/<format>/<id>.json`).
// Generates `schemas/catalog.json` and `schemas/catalog-entry.json`; path and category checks live in `catalogs-read.ts`.
import * as v from "valibot";
import { TEMPLATE_SCOPES } from "./manifest-schema.ts";
import { lowerName } from "./record-schema.ts";
import { VALUE_FLOOR } from "./variable-schema.ts";
import type { DeepReadonly } from "./schema-validate.ts";

/** The file at a catalog repository's root. */
export const CATALOG_FILE = "catalog.json";

/** The folder of a catalog's entries, `templates/<namespace>/<format>/<id>.json`. */
export const CATALOG_ENTRIES_DIR = "templates";

const schemaField = v.optional(v.pipe(v.string(), v.description("The JSON Schema of this file.")));

// Printed on the terminal and in install's question: one bounded line.
const line = (description: string) => v.pipe(VALUE_FLOOR, v.description(description));

/** `catalog.json`: the catalog's name, what it holds, and the closed list of its categories. */
export const catalogSchema = v.strictObject({
  $schema: schemaField,
  name: v.pipe(
    VALUE_FLOOR,
    v.minLength(1, "expected a name"),
    v.description("The catalog's name, as `ownctx templates` shows it in the CATALOG column."),
  ),
  description: line("What the catalog holds and who maintains it."),
  categories: v.pipe(
    v.array(lowerName),
    v.minLength(1, "expected at least one category"),
    v.description(
      "The closed list of categories an entry may name, each in lowercase letters, digits, and hyphens.",
    ),
  ),
});

/** An entry, `templates/<namespace>/<format>/<id>.json`. */
export const catalogEntrySchema = v.strictObject({
  $schema: schemaField,
  source: v.pipe(
    VALUE_FLOOR,
    v.minLength(1, "expected a source"),
    v.description(
      "What `ownctx install <source>` takes for the template: an unversioned npm package (@<scope>/<name> or npm:<package>), or a git repository (gh:<org>/<repo>[/<path>], a git URL) with an optional #<branch>, else its default branch.",
    ),
  ),
  description: line("What the template holds, as `ownctx templates` lists it."),
  scope: v.optional(
    v.pipe(
      v.picklist(TEMPLATE_SCOPES),
      v.description(
        'Where the template is meant to install: "project" (default), "user", or "both".',
      ),
    ),
    "project",
  ),
  categories: v.pipe(
    v.array(lowerName),
    v.minLength(1, "expected at least one category"),
    v.description("The template's categories, each one of catalog.json's categories."),
  ),
  tags: v.optional(
    v.pipe(
      v.array(v.pipe(VALUE_FLOOR, v.minLength(1, "expected a tag"))),
      v.description("Free words a search may match, beside the categories."),
    ),
    [],
  ),
  license: v.optional(
    v.pipe(
      VALUE_FLOOR,
      v.minLength(1, "expected an SPDX license expression"),
      v.description("The template's license, an SPDX expression such as MIT."),
    ),
  ),
});

export type CatalogFile = DeepReadonly<v.InferOutput<typeof catalogSchema>>;
