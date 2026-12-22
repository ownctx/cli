// The reference's catalog section: each field of a catalog's `catalog.json` and of its entries, from the
// schemas the CLI reads a catalog with (src/core/schemas/catalog-schema.ts), whose every field carries its
// description.
import { toJsonSchema } from "@valibot/to-json-schema";
import { catalogEntrySchema, catalogSchema } from "../src/core/schemas/catalog-schema.ts";
import { wrap } from "./docs-markdown.ts";
import { describedFields, fieldTable } from "./docs-schema.ts";

const SOURCE = "src/core/schemas/catalog-schema.ts";

export function catalogDoc(): string[] {
  const head = describedFields(toJsonSchema(catalogSchema, { errorMode: "ignore" }), SOURCE);
  const entry = describedFields(toJsonSchema(catalogEntrySchema, { errorMode: "ignore" }), SOURCE);
  return [
    "## The catalog files",
    "",
    ...wrap(
      "A catalog is a git repository that lists templates: `catalog.json` at its root, and one `templates/<namespace>/<format>/<id>.json` entry per template, its folders the entry's namespace, the format its template's manifest declares, and that manifest's id. ownctx checks each file as it reads the catalog and lists a file that does not match as skipped, with the reason; `schemas/catalog.json` and `schemas/catalog-entry.json` (also via `ownctx docs schema catalog` and `ownctx docs schema catalog-entry`) describe the same fields for an editor or a catalog's CI. [Host a catalog repository](templates/catalog-repository.md) gives the layout and the files to copy.",
    ),
    "",
    "### `catalog.json`",
    "",
    ...fieldTable(head),
    "",
    "### `templates/<namespace>/<format>/<id>.json`",
    "",
    ...fieldTable(entry),
    "",
  ];
}
