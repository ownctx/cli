// A template's files: each file under its `files/` given the first manifest entry that holds it, and kept
// where that entry's module is installed and its `when` holds; its partials and layouts, read for the
// engine.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { evalLiquid } from "./template-render-liquid.ts";
import { MANIFEST } from "../../core/schemas/manifest-schema.ts";
import type { RenderContext } from "./template-render-variables.ts";
import { filesUnder } from "../../core/files.ts";
import type { FileEntry, Manifest } from "../../core/schemas/manifest-schema.ts";
import { DataError } from "../../core/schemas/schema-validate.ts";
import { lf } from "../../core/text.ts";

// The folder of the files a template renders.
const FILES = "files";

/** A file under the template's `files/`: its path there, where it renders, and the entry holding it. */
export interface TemplateFile {
  readonly id: string;
  /** Under the engine's sources, its Liquid not yet rendered. */
  readonly path: string;
  readonly entry: FileEntry;
}

const isFolder = (source: string): boolean => source === "" || source.endsWith("/");

const holds = ({ source }: FileEntry, id: string): boolean =>
  source === "" || (source.endsWith("/") ? id.startsWith(source) : id === source);

// Where `id` under `files/` renders for `entry`: relocates folder entries under `entry.path`.
function entryOutputPath(entry: FileEntry, id: string): string {
  if (entry.path === undefined) return id;
  if (!isFolder(entry.source)) return entry.path;
  const relative = id.slice(entry.source.length);
  const prefix = entry.path.replace(/\/$/u, "");
  return prefix === "" ? relative : `${prefix}/${relative}`;
}

// All manifest entries reachable for `id`: the first matching entry, plus any later entries
// declaring the same `source` while earlier matches in that group are conditional (`when` or
// `module`), stopping after the first unconditional one so mutually exclusive `when` variants
// (e.g. dual-scope folder relocation) all stay checked and selectable without falling through
// to broader catch-all entries.
function entriesFor(entries: readonly FileEntry[], id: string): FileEntry[] {
  const firstIndex = entries.findIndex((entry) => holds(entry, id));
  if (firstIndex === -1) return [];
  const first = entries[firstIndex];
  if (first === undefined) return [];
  const matched: FileEntry[] = [first];
  if (first.when === undefined && first.module === undefined) return matched;
  for (const entry of entries.slice(firstIndex + 1)) {
    if (entry.source !== first.source) continue;
    matched.push(entry);
    if (entry.when === undefined && entry.module === undefined) break;
  }
  return matched;
}

/** Every file under the template's `files/`, each with the manifest entries reachable for it. */
export function templateFiles(templateDir: string, manifest: Manifest): TemplateFile[] {
  const dir = join(templateDir, FILES);
  if (!existsSync(dir)) throw new Error(`the template has no ${FILES} folder at ${dir}`);
  const files = filesUnder(dir, "").flatMap((id) => {
    const matched = entriesFor(manifest.files, id);
    if (matched.length === 0)
      throw new DataError(`${MANIFEST}: files: no entry holds ${FILES}/${id}`);
    return matched.map((entry) => ({ id, path: entryOutputPath(entry, id), entry }));
  });
  // An entry no file takes is a typo, or one an earlier entry hides: its files would go elsewhere.
  const empty = manifest.files.findIndex((entry) => !files.some((file) => file.entry === entry));
  if (empty >= 0)
    throw new DataError(`${MANIFEST}: files.${String(empty)}: holds no file under ${FILES}/`);
  return files;
}

/** The text of the template file `id`, as written. */
export const templateText = (templateDir: string, id: string): string =>
  readFileSync(join(templateDir, FILES, id), "utf8");

// The folders of the files a template's files reach through `render` and `layout`, never output.
const PARTS = ["partials", "layouts"] as const;

/** The template's partials and layouts, each by its path in the template's folder; none is required. */
export function templateParts(templateDir: string): Record<string, string> {
  return Object.fromEntries(
    PARTS.flatMap((folder) => {
      const dir = join(templateDir, folder);
      if (!existsSync(dir)) return [];
      return filesUnder(dir, "").map(
        (id) => [`${folder}/${id}`, lf(readFileSync(join(dir, id), "utf8"))] as const,
      );
    }),
  );
}

/** The label naming the template file `id` in an error. */
export const fileLabel = (id: string): string => `${FILES}/${id}`;

function readTemplateFile(templateDir: string, relativePath: string): string | undefined {
  const file = join(templateDir, ...relativePath.split("/"));
  return statSync(file, { throwIfNoEntry: false })?.isFile() === true
    ? lf(readFileSync(file, "utf8"))
    : undefined;
}

/** The optional `manifest.setup` file text in `templateDir`, normalized to LF, or undefined. */
export function readSetup(templateDir: string, manifest: Manifest): string | undefined {
  return manifest.setup === undefined ? undefined : readTemplateFile(templateDir, manifest.setup);
}

/** Optional `modules.<name>.setup` file texts in `templateDir`, keyed by module name. */
export function readModuleSetups(
  templateDir: string,
  manifest: Manifest,
): Readonly<Record<string, string | undefined>> {
  return Object.fromEntries(
    Object.entries(manifest.modules).flatMap(([name, entry]) =>
      entry.setup === undefined
        ? []
        : [[name, readTemplateFile(templateDir, entry.setup)] as const],
    ),
  );
}

/** A manifest entry's `when` as the Liquid template that renders "true" where it holds. */
export const whenTemplate = (when: string): string => `{% if ${when} %}true{% endif %}`;

/** Whether `entry` selects its files in `context`: its module (if set) installed and its `when` (if set) true. */
export function holdsIn(entry: FileEntry, context: RenderContext, label: string): boolean {
  const { module, when } = entry;
  if (module !== undefined && !context.ownctx.modules.includes(module)) return false;
  if (when === undefined) return true;
  const value = evalLiquid(when, context, label);
  if (typeof value !== "boolean")
    throw new DataError(`${label}: expected an expression that evaluates to a boolean`);
  return value;
}

/** The files whose first matching entry selects them in `context` (`holdsIn`). */
export function selectedFiles(
  manifest: Manifest,
  files: readonly TemplateFile[],
  context: RenderContext,
): TemplateFile[] {
  const holding = new Map(
    manifest.files.map(
      (entry, i) =>
        [entry, holdsIn(entry, context, `${MANIFEST}: files.${String(i)}.when`)] as const,
    ),
  );
  const seen = new Set<string>();
  return files.filter((file) => {
    if (holding.get(file.entry) !== true || seen.has(file.id)) return false;
    seen.add(file.id);
    return true;
  });
}
