// A template manifest's file entries: which files under `files/` an entry holds, where they render under
// the format's output root, for which answers, what they belong to, and optional entry-level JSON merge
// shapes (manifest-schema.ts holds the rest).
import * as v from "valibot";
import type { Shape } from "../entries.ts";
import { lowerName } from "./record-schema.ts";
import type { DeepReadonly } from "./schema-validate.ts";

const SEGMENT = /^[^/\\:]+$/u;
/**
 * Whether `path` is "/"-separated, with no empty, ".", or ".." segment: a folder ends with "/". A file
 * entry reads it as a path under `files/`, where "" is `files/` itself, and a variable's `detect` as a
 * folder in the project.
 */
export const isInside = (path: string): boolean =>
  path
    .replace(/\/$/u, "")
    .split("/")
    .every((s) => SEGMENT.test(s) && s !== "." && s !== "..");

const isFolder = (source: string): boolean => source === "" || source.endsWith("/");

const sourcePath = v.pipe(
  v.string(),
  v.check(
    (path) => path === "" || isInside(path),
    'expected a path under files/, "/"-separated, with no "..", ".", or empty segment; a folder ends with "/"',
  ),
);
const targetPath = v.pipe(
  v.string(),
  v.check(
    (path) => path === "" || isInside(path),
    'expected a path, "/"-separated, with no "..", ".", or empty segment',
  ),
);

const entryShape = v.picklist(["keyed", "items"]);
// A JSON file's key, or `*` for any other.
const jsonKey = v.pipe(v.string(), v.regex(/^(?:\*|\$?[\w-]+)$/u, "expected a JSON key, or *"));
// Bounded to 2 nesting levels without v.lazy so @valibot/to-json-schema emits clean JSON Schema.
const mergeShapeSchema = v.record(jsonKey, v.union([entryShape, v.record(jsonKey, entryShape)]));
const mergeField = v.optional(
  v.pipe(
    v.union([v.literal("json"), mergeShapeSchema]),
    v.description(
      'Entry-level JSON/JSONC merge strategy for a shared file: "json" (top-level keyed entries, equivalent to { "*": "keyed" }) or a 2-level shape object mapping keys (or "*") to "keyed", "items", or a nested key map; omit for standard 3-way text merge.',
    ),
  ),
);

/** Declarative entry-level JSON merge value accepted on a manifest file entry. */
export type MergeOption = DeepReadonly<NonNullable<v.InferOutput<typeof mergeField>>>;

/** Normalizes a file entry's `merge` option into an entry-merge `Shape`: `"json"` becomes `{ "*": "keyed" }`. */
export const mergeShape = (merge: MergeOption): Shape =>
  merge === "json" ? { "*": "keyed" } : merge;

/** A manifest's entry of `files`: the files it holds, where they render, for which answers, and how they merge. */
export const fileEntry = v.pipe(
  v.strictObject({
    source: v.pipe(
      sourcePath,
      v.description(
        'A file or a folder (ending with "/", "" for every file) under files/; a file takes the first entry that holds it.',
      ),
    ),
    path: v.optional(
      v.pipe(
        targetPath,
        v.description(
          "Where the entry renders under the template format's output root (.rulesync/ in rulesync format, the target root in native harness formats), when not at its source path; for a folder entry, relocates the folder's contents under this prefix (\"\" for the output root).",
        ),
      ),
    ),
    when: v.optional(
      v.pipe(
        v.string(),
        v.minLength(1),
        v.description(
          'A boolean Liquid expression on the values ownctx provides and the variables (`ownctx.mode == "native"`); the files render only where it holds. May be combined with module (logical AND: both must hold).',
        ),
      ),
    ),
    module: v.optional(
      v.pipe(
        lowerName,
        v.description(
          "The module the files belong to, one the manifest declares: they render while it is installed, and remove takes them away. May be combined with when (logical AND: both must hold); an entry with neither renders for every answer.",
        ),
      ),
    ),
    merge: mergeField,
  }),
  v.forward(
    v.check(
      (entry) =>
        entry.path === undefined ||
        isFolder(entry.source) ||
        (!entry.path.endsWith("/") && isInside(entry.path)),
      'expected a file path, "/"-separated, with no "..", ".", or empty segment',
    ),
    ["path"],
  ),
  v.forward(
    v.check(
      (entry) => entry.merge === undefined || !isFolder(entry.source),
      "expected merge only on a file entry, not on a folder",
    ),
    ["merge"],
  ),
);
