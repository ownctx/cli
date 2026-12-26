// Reads a catalog checkout (`catalog.json` and `templates/<namespace>/<format>/<id>.json`), noting
// invalid entries with reasons. Format folders accept `rulesync` or any harness id for forward compatibility.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as v from "valibot";
import { RULESYNC_FORMAT } from "../../core/harnesses.ts";
import {
  CATALOG_FILE,
  type CatalogFile,
  catalogEntrySchema,
  catalogSchema,
  CATALOG_ENTRIES_DIR,
} from "../../core/schemas/catalog-schema.ts";
import type { TemplateScope } from "../../core/schemas/manifest-schema.ts";
import { lowerName } from "../../core/schemas/record-schema.ts";
import { DataError, readJsonData } from "../../core/schemas/schema-validate.ts";
import { byCodePoint } from "../../core/text.ts";
import { catalogEntrySource } from "../templates/templates-source.ts";

/** A template a catalog lists: its name `<namespace>/<id>`, its format, and its entry's fields. */
export interface CatalogEntry {
  readonly name: string;
  readonly namespace: string;
  readonly id: string;
  readonly format: string;
  readonly scope: TemplateScope;
  readonly source: string;
  readonly description: string;
  readonly categories: readonly string[];
  readonly tags: readonly string[];
  readonly license?: string | undefined;
}

/** A file of the catalog that is no valid entry: its path in the catalog, and why. */
export interface SkippedFile {
  readonly file: string;
  readonly reason: string;
}

/** What a catalog's checkout holds. */
export interface CatalogData {
  readonly name: string;
  readonly description: string;
  readonly entries: readonly CatalogEntry[];
  readonly skipped: readonly SkippedFile[];
}

// A namespace is a GitHub login or organization in the community catalog, which may start with a digit;
// an id is the manifest's, a lowercase name.
const NAME = /^[a-z0-9][a-z0-9-]*$/u;
const NAME_RULE = "expected lowercase letters, digits, and hyphens";
const DEPTH = `expected ${CATALOG_ENTRIES_DIR}/<namespace>/<format>/<id>.json`;

// `text` as one bounded line for CLI table output.
const singleLine = (text: string): string => {
  const line = text.replaceAll(/[\r\n]+/gu, " ");
  return line.length <= 200 ? line : `${line.slice(0, 199)}…`;
};

// What a DataError says after the file it names.
const withoutFile = (error: unknown, file: string): string => {
  if (!(error instanceof DataError)) throw error;
  return error.message.startsWith(`${file}: `)
    ? error.message.slice(file.length + 2)
    : error.message;
};

const entrySchemaOf = (categories: readonly string[]) =>
  v.pipe(
    catalogEntrySchema,
    v.forward(
      v.check(
        ({ categories: named }) => named.every((category) => categories.includes(category)),
        `expected one of ${CATALOG_FILE}'s categories: ${categories.join(", ")}`,
      ),
      ["categories"],
    ),
  );

// The entry at `file`, `<namespace>/<format>/<id>.json` under the entries folder, else why not.
function entryAt(
  dir: string,
  file: string,
  catalog: CatalogFile,
): CatalogEntry | { readonly reason: string } {
  const [, namespace = "", format = "", name = ""] = file.split("/");
  const id = name.replace(/\.json$/u, "");
  if (!v.safeParse(lowerName, id).success)
    return { reason: `${id} is no template id: ${NAME_RULE}` };
  try {
    const fields = readJsonData(join(dir, file), entrySchemaOf(catalog.categories), file);
    catalogEntrySource(fields.source);
    const { $schema: _, ...kept } = fields;
    return { name: `${namespace}/${id}`, namespace, id, format, ...kept };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "UNUSABLE_SOURCE")
      return { reason: `source: ${error.message.replace(/; nothing was written$/u, "")}` };
    return { reason: withoutFile(error, file) };
  }
}

const byFile = (a: SkippedFile, b: SkippedFile): number => byCodePoint(a.file, b.file);

const children = (path: string) =>
  readdirSync(path, { withFileTypes: true }).toSorted((a, b) => byCodePoint(a.name, b.name));

interface Walked {
  readonly files: readonly string[];
  readonly skipped: readonly SkippedFile[];
}

const joined = (parts: readonly Walked[]): Walked => ({
  files: parts.flatMap((part) => part.files),
  skipped: parts.flatMap((part) => part.skipped),
});
const skip = (file: string, reason: string): Walked => ({ files: [], skipped: [{ file, reason }] });

// The `<id>.json` files of the format folder `path` (`<namespace>/<format>` under `root`).
const entryFiles = (root: string, path: string): Walked =>
  joined(
    children(join(root, path)).map((item) => {
      const file = `${CATALOG_ENTRIES_DIR}/${path}/${item.name}`;
      return item.isFile() && item.name.endsWith(".json")
        ? { files: [file], skipped: [] }
        : skip(file, "expected a <id>.json entry");
    }),
  );

// The format folders of the namespace `namespace`, each `rulesync` or a lowercase harness id.
function formatFolders(root: string, namespace: string): Walked {
  return joined(
    children(join(root, namespace)).map((format) => {
      const file = `${CATALOG_ENTRIES_DIR}/${namespace}/${format.name}`;
      if (!format.isDirectory()) return skip(file, DEPTH);
      if (v.safeParse(lowerName, format.name).success)
        return entryFiles(root, `${namespace}/${format.name}`);
      return skip(
        file,
        `${format.name} is no format: expected ${RULESYNC_FORMAT} or a lowercase harness id`,
      );
    }),
  );
}

// The entries folder's files at `<namespace>/<format>/<id>.json`, and each other path with why.
function walk(dir: string): Walked {
  const root = join(dir, CATALOG_ENTRIES_DIR);
  if (!existsSync(root)) return { files: [], skipped: [] };
  return joined(
    children(root).map((namespace) => {
      const file = `${CATALOG_ENTRIES_DIR}/${namespace.name}`;
      if (!namespace.isDirectory()) return skip(file, DEPTH);
      if (NAME.test(namespace.name)) return formatFolders(root, namespace.name);
      return skip(file, `${namespace.name} is no namespace: ${NAME_RULE}`);
    }),
  );
}

/**
 * The catalog checked out at `dir`: its name, description, valid entries, and the files skipped with
 * why; a DataError naming `catalog.json` when it is missing or invalid.
 */
export function readCatalogFolder(dir: string): CatalogData {
  const head = join(dir, CATALOG_FILE);
  if (!existsSync(head))
    throw new DataError(`${CATALOG_FILE}: missing, so this is no catalog repository`);
  const catalog = readJsonData(head, catalogSchema, CATALOG_FILE);
  const { files, skipped: walkedSkipped } = walk(dir);
  const skipped = [...walkedSkipped];
  const entries: CatalogEntry[] = [];
  for (const file of files) {
    const read = entryAt(dir, file, catalog);
    if ("reason" in read) skipped.push({ file, reason: read.reason });
    else entries.push(read);
  }
  return {
    name: catalog.name,
    description: catalog.description,
    entries,
    skipped: skipped
      .map(({ file, reason }) => ({ file: singleLine(file), reason: singleLine(reason) }))
      .toSorted(byFile),
  };
}
