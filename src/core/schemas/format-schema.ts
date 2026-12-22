// The format a template is written in, which its manifest names first: `rulesync` for Rulesync's own
// sources, or any lowercase native harness id (suggesting Rulesync's targets in JSON Schema completion
// without blocking unlisted native harnesses).
import * as v from "valibot";
import { KNOWN_FORMATS } from "../harnesses.ts";
import { LOWER_NAME } from "./record-schema.ts";

const FORMAT_MESSAGE =
  "expected a template format: rulesync, or a lowercase harness id (letters, digits, and hyphens)";

const lowerFormat = v.pipe(v.string(), v.regex(LOWER_NAME, FORMAT_MESSAGE));

/**
 * The manifest's `format` key: `rulesync`, a canonical Rulesync target, or any lowercase harness id.
 * Combining `KNOWN_FORMATS` with `lowerFormat` gives JSON Schema `anyOf` editor completion without
 * blocking unlisted native harness formats.
 */
export const formatField = v.pipe(
  v.union([v.picklist(KNOWN_FORMATS), lowerFormat], FORMAT_MESSAGE),
  v.description(
    "The format the template's files are written in: rulesync, a canonical Rulesync target id, or any lowercase native harness id.",
  ),
);

/**
 * The manifest's `format` alone, read before the rest so that a missing or invalid value is refused
 * cleanly before checking the remaining keys.
 */
export const formatSchema = v.pipe(
  v.looseObject({ format: v.optional(v.unknown()) }),
  v.forward(
    v.check(({ format }) => v.safeParse(formatField, format).success, FORMAT_MESSAGE),
    ["format"],
  ),
);
