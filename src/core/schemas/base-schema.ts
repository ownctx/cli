// `.ownctx/bases/<id>.json`: each template's pre-merge rendered files from the last write (never
// merged bytes, so later commands preserve project edits). Record entries pin its canonical JSON
// SHA-256 (sorted keys, no whitespace) so formatters and CRLF checkouts leave the hash valid.
import { createHash } from "node:crypto";
import * as v from "valibot";
import type { DeepReadonly } from "./schema-validate.ts";

// A file the base holds, relative to the target root and inside it, in `/` form.
const relativePath = v.pipe(
  v.string(),
  v.check(
    (path) =>
      path.split("/").every((s) => s !== "" && s !== "." && s !== ".." && !/[\\:]/u.test(s)),
    'expected a relative path inside the target root, "/"-separated, with no "..", ".", or empty segment, no backslash, and no drive',
  ),
);

export const baseSchema = v.strictObject({
  files: v.pipe(
    v.record(relativePath, v.string()),
    v.description(
      "Each file of the template's side of the last write, by its path from the target root: its text as that write rendered it, before any merge with local edits.",
    ),
  ),
});

export type Base = DeepReadonly<v.InferOutput<typeof baseSchema>>;

// `value` with each object's keys sorted, so its JSON text depends on its content alone.
const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map((item) => sorted(item));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => [key, sorted(item)]),
  );
};

/** The SHA-256 of `base`'s canonical JSON: keys sorted, no whitespace. */
export const baseHash = (base: Base): string =>
  createHash("sha256")
    .update(JSON.stringify(sorted(base)))
    .digest("hex");

/** The base holding `next`, its paths sorted. */
export const baseOf = (next: ReadonlyMap<string, string>): Base => ({
  files: Object.fromEntries([...next].toSorted(([a], [b]) => (a < b ? -1 : 1))),
});
