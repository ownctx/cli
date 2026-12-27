// Maps imported project files to `.rulesync/` outputs, formats skip reasons and previews,
// and detects front-matter keys lost across the `rulesync import` / `generate` round trip.
import { isDeepStrictEqual } from "node:util";
import { splitFrontMatter } from "../../core/front-matter.ts";
import { formatSection, lf } from "../../core/text.ts";
import type { Marker } from "../detect/detect-markers.ts";
import { bodyOf, dataOf, type ImportResult } from "./import-run.ts";

export const ROOT_RULE = ".rulesync/rules/project.md";

/** A project file with its text. */
export interface ProjectSourceFile {
  readonly path: string;
  readonly text: string;
}

export const markerOf = (markers: readonly Marker[], source: string): Marker | undefined =>
  markers.find((m) => (m.dir ? source.startsWith(m.path) : source === m.path));

const stem = (path: string): string => path.replace(/[^/]+$/u, (name) => name.split(".")[0] ?? "");

/**
 * The `.rulesync/` file the import made from `source`: the same body, or the same name in the
 * feature's folder (a skill's files by their path inside the skill); none for a skipped file.
 */
export function outputOf(
  source: ProjectSourceFile,
  imported: ImportResult,
  marker: Marker | undefined,
): string | undefined {
  const text = bodyOf(source.text);
  const same = imported.files.find(([, content]) => text !== "" && bodyOf(content) === text);
  if (same !== undefined) return same[0];
  if (marker?.dir !== true) return undefined;
  const inside = source.path.slice(marker.path.length);
  for (const feature of marker.features) {
    const folder = `.rulesync/${feature}/`;
    const found = imported.files.find(([path]) =>
      feature === "skills"
        ? path === `${folder}${inside}`
        : path.startsWith(folder) && stem(path.slice(folder.length)) === stem(inside),
    );
    if (found !== undefined) return found[0];
  }
  return undefined;
}

// Where a skipped file's content goes in .rulesync/ once fixed, by hand: an import runs once.
function destinationOf(source: string, marker: Marker | undefined): string {
  if (marker === undefined || marker.features.includes("root")) return ROOT_RULE;
  const inside = source.slice(marker.path.length);
  if (marker.features.includes("skills")) return `.rulesync/skills/${inside.split("/")[0] ?? ""}/`;
  return `.rulesync/${marker.features[0] ?? "rules"}/${stem(inside)}.md`;
}

function copyHint(destination: string): string {
  if (destination === ROOT_RULE) return `add its lines by hand to ${destination}`;
  if (destination.endsWith("/")) return `copy its skill folder by hand to ${destination}`;
  return `copy it by hand to ${destination}`;
}

/**
 * The action for a file rulesync's import wrote nothing from; why is rulesync's to say, in its warnings,
 * which the preview passes on as they are.
 */
export function skipReason(source: ProjectSourceFile, marker?: Marker): string {
  const hint = copyHint(destinationOf(source.path, marker));
  if (marker?.features.includes("rules") === true && !source.path.endsWith(".md"))
    return `not a .md file, and rulesync imports .md rules only; give it a frontmatter and ${hint}`;
  return `rulesync import wrote nothing from it; ${hint}`;
}

/** What an import plans, as the preview and `--json` show it. */
export interface ImportPlan {
  /** The `.rulesync/` files written into the Tree. */
  readonly files: readonly string[];
  /** The root files whose text the project rule holds, AGENTS.md first. */
  readonly roots: readonly string[];
  /** The project's files the import made a copy of. */
  readonly imported: readonly string[];
  readonly notImported: readonly { readonly path: string; readonly reason: string }[];
  /** Agent files found that no import reads. */
  readonly leftAsIs: readonly string[];
  /** Nested files a target derives from a rule's scope (`src/AGENTS.md`). */
  readonly derived: readonly string[];
  /** Imported originals git tracks and a selected harness writes back: untracked once written. */
  readonly untrack: readonly string[];
  /** Imported originals git tracks that no selected harness writes back: they stay tracked. */
  readonly keptTracked: readonly string[];
  readonly notes: readonly string[];
}

/** The import's part of the preview, shown before the yes. */
export function importLines(plan: ImportPlan): string[] {
  return [
    "",
    "Import of the project's agent files (rulesync import, run in a temporary copy):",
    ...formatSection("Imported:", plan.imported),
    ...formatSection(`The project rule (${ROOT_RULE}) holds the text of:`, plan.roots),
    ...formatSection(
      "Not imported, kept tracked as they are (rulesync import skipped them):",
      plan.notImported.map((n) => `${n.path} — ${n.reason}`),
    ),
    ...formatSection("Found, not imported, left as is:", plan.leftAsIs),
    ...formatSection("Derived from a rule's scope:", plan.derived),
    ...formatSection(
      "Imported, so untracked with git rm --cached and kept on disk; rulesync generates them from their .rulesync/ copy:",
      plan.untrack,
    ),
    ...formatSection(
      "Imported, kept tracked: no selected harness writes them back (select their harness to have rulesync generate them):",
      plan.keptTracked,
    ),
    ...plan.notes.map((note) => `  ${note}`),
  ];
}

/**
 * The keys of a harness file's front matter whose value the round trip loses: `after` is what
 * `rulesync generate` writes back at the same path from the import. Keys are compared as parsed
 * data, so a reformatting (quotes, a flow list) loses nothing.
 */
export function lostKeys(before: string, after: string): string[] {
  const was = dataOf(before);
  const is = dataOf(after);
  if (was !== null && is !== null)
    return Object.keys(was).filter((key) => !sameValue(key, was[key], is[key]));
  const [a, b] = [plainKeys(before), plainKeys(after)];
  return Object.keys(a).filter((key) => a[key] !== b[key]);
}

// Claude Code's `argument-hint: [env]`, a YAML list, comes back from rulesync as the string
// `'[env]'`, which Claude Code shows the same: for that key only, a list of strings matches it.
const asText = (value: unknown): string | null =>
  Array.isArray(value) && value.every((item) => typeof item === "string")
    ? `[${value.join(", ")}]`
    : null;
const sameValue = (key: string, a: unknown, b: unknown): boolean =>
  isDeepStrictEqual(a, b) || (key === "argument-hint" && typeof b === "string" && asText(a) === b);

const KEY_LINE = /^([^\s#:'"-][^:]*):[ \t]*(.*)$/u;
const unquote = (raw: string): string => raw.trim().replace(/^(["'])(.*)\1$/u, "$2");

// A Cursor rule's front matter is not always YAML (rulesync writes `globs: *.ts`, which YAML reads
// as an alias): when a side does not parse, each top-level key's text is compared, unquoted. A
// value on the following lines is not compared then.
function plainKeys(text: string): Readonly<Record<string, string>> {
  const lines = (splitFrontMatter(lf(text))?.yaml ?? "").split("\n");
  return Object.fromEntries(
    lines.flatMap((line) => {
      const match = KEY_LINE.exec(line);
      return match === null ? [] : [[(match[1] ?? "").trim(), unquote(match[2] ?? "")]];
    }),
  );
}
