// Reference sections for `.ownctx/record.json`, `.ownctx/record.local.json`,
// `.ownctx/bases/<id>.json`, and `.ownctx/generated.json`, derived from their core schemas.
import { toJsonSchema } from "@valibot/to-json-schema";
import { baseSchema } from "../src/core/schemas/base-schema.ts";
import { directoryRecordSchema } from "../src/core/schemas/record-schema.ts";
import { table, wrap } from "./docs-markdown.ts";
import { describedFields, fieldTable } from "./docs-schema.ts";

export function recordDoc(): string[] {
  const fields = describedFields(
    toJsonSchema(directoryRecordSchema, { errorMode: "ignore" }),
    "src/core/schemas/record-schema.ts",
  );
  return [
    "## The `.ownctx/record.json` and `.ownctx/record.local.json` records",
    "",
    ...wrap(
      "`.ownctx/record.json` (committed) and `.ownctx/record.local.json` (personal gitignored, fenced inside `$GIT_COMMON_DIR/info/exclude`) use format version 3 to record installed templates, their pinned sources, answers, and the SHA-256 hash of each template's `.ownctx/bases/<id>.json` merge base. When both files exist, committed `.ownctx/record.json` governs shared directory-level `channel`, `generated`, and `rulesync` settings. ownctx checks each field as it reads the file.",
    ),
    "",
    ...fieldTable(fields),
    "",
    ...baseDoc(),
    ...generatedDoc(),
  ];
}

function baseDoc(): string[] {
  const fields = describedFields(
    toJsonSchema(baseSchema, { errorMode: "ignore" }),
    "src/core/schemas/base-schema.ts",
  );
  return [
    "## The `.ownctx/bases/<id>.json` merge base",
    "",
    ...wrap(
      "`.ownctx/bases/<id>.json`, stored per installed template (committed beside `.ownctx/record.json` or gitignored beside `.ownctx/record.local.json`), holds that template's side of the last write: each file as the template rendered it, before any merge with the project's edits. The next writing command merges from it. The template's entry in the record holds the SHA-256 of its parsed content, keys sorted and no whitespace, so a formatter or a checkout with CRLF line endings leaves it valid; when the file is missing, fails its schema, or its hash differs from the record's, ownctx warns and merges from an empty base on upgrade (or refuses without deleting project files on `uninstall` unless `--force` is passed).",
    ),
    "",
    ...fieldTable(fields),
    "",
  ];
}

function generatedDoc(): string[] {
  return [
    "## The `.ownctx/generated.json` user-scope tracker",
    "",
    ...wrap(
      "`.ownctx/generated.json` stores machine-local paths, SHA-256 hashes, Rulesync feature names, and owning template IDs (`templates[]`) for `rulesync --global` outputs in `--scope user` scope so upgrading or removing one template deletes only outputs no remaining template owns.",
    ),
    "",
    ...table(
      ["Field", "Type", "Required", "Description"],
      [
        ["`version`", "`1`", "yes", "Format version of `.ownctx/generated.json` (`1`)."],
        [
          "`files`",
          "object",
          "yes",
          "Generated global output files keyed by resolved output path.",
        ],
        [
          "`files.<path>.sha256`",
          "string",
          "yes",
          "Lowercase hexadecimal SHA-256 hash of the generated file.",
        ],
        [
          "`files.<path>.feature`",
          "string",
          "yes",
          "Rulesync feature name that generated the file.",
        ],
        [
          "`files.<path>.templates`",
          "list of strings",
          "yes",
          "Sorted template IDs that currently own this output path.",
        ],
      ],
    ),
    "",
  ];
}
