// Converts harness-native template files into `.rulesync/` sources via `rulesync import` in a temp
// folder (avoiding `rulesync convert`, which only reports counts and writes into its cwd).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { filesUnder, writeFiles } from "../../core/files.ts";
import { withTemp } from "../../core/temp.ts";
import { lf } from "../../core/text.ts";
import { KIND_FEATURES, SOURCES } from "./rulesync-kinds.ts";
import type { Rulesync } from "./rulesync-run.ts";
import {
  checkImported,
  commandContext,
  noteConversionWarnings,
  startImport,
} from "./rulesync-start.ts";

interface HarnessFile {
  readonly path: string;
  readonly content: string;
}

type Sources = Readonly<Record<string, string>>;

// The imports of each command by their input, so a command that renders the same files twice (init's
// check, then its reconcile) runs one import.
const imports = new WeakMap<object, Map<string, Promise<Sources>>>();

async function importIn(
  dir: string,
  files: readonly HarnessFile[],
  target: string,
  rulesync: Rulesync,
): Promise<Sources> {
  await writeFiles(
    dir,
    files.map((file) => [file.path, file.content] as const),
  );
  // Every kind a template ships, named: without --features rulesync imports rules only, and `*` takes
  // the deprecated ignore.
  const result = await startImport(rulesync, dir, target, KIND_FEATURES);
  checkImported(result);
  // rulesync's warnings as it wrote them, said in the conversion's one warning: a loss is warned of,
  // never refused.
  noteConversionWarnings(result.warnings);
  const paths = filesUnder(dir, SOURCES.slice(0, -1));
  const texts = await Promise.all(
    paths.map(async (path) => lf(await readFile(join(dir, SOURCES, path), "utf8"))),
  );
  return Object.fromEntries(paths.map((path, i) => [`${SOURCES}${path}`, texts[i] ?? ""]));
}

/**
 * The `.rulesync/` sources, by path, that rulesync imports from `files`, a harness's own files for its
 * rulesync `target`, in a temporary folder; once per command for the same files.
 */
export function importedSources(
  files: readonly HarnessFile[],
  target: string,
  rulesync: Rulesync,
): Promise<Sources> {
  const key = JSON.stringify([target, rulesync.version, files.map((f) => [f.path, f.content])]);
  const context = commandContext();
  const known = imports.get(context) ?? new Map<string, Promise<Sources>>();
  imports.set(context, known);
  const found = known.get(key);
  if (found !== undefined) return found;
  const imported = withTemp("convert", (dir) => importIn(dir, files, target, rulesync));
  known.set(key, imported);
  return imported;
}
