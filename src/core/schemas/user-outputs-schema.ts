// `.ownctx/generated.json`: machine-local tracker of `rulesync --global` generated outputs and
// their owning templates, keeping `.ownctx/bases/<id>.json` machine-independent for dotfiles repos.
import * as v from "valibot";
import { lowerName } from "./record-schema.ts";

const userOutputEntrySchema = v.strictObject({
  sha256: v.pipe(
    v.string(),
    v.regex(/^[0-9a-f]{64}$/u, "expected a SHA-256 in hexadecimal"),
    v.description(
      "Lowercase hexadecimal SHA-256 digest of the generated file after the last write.",
    ),
  ),
  feature: v.pipe(
    v.string(),
    v.minLength(1),
    v.description("Rulesync feature name that produced this user-scope output file."),
  ),
  templates: v.pipe(
    v.array(lowerName),
    v.description("Sorted template IDs that currently own this user-scope output file."),
  ),
});

export const userOutputsSchema = v.strictObject({
  files: v.pipe(
    v.record(v.string(), userOutputEntrySchema),
    v.description(
      "Each tracked user-scope output file by its absolute path on disk: its post-generate SHA-256, Rulesync feature, and owning template IDs.",
    ),
  ),
});
