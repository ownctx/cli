// What each target's `rulesync import` gives (import-run.ts), collected into the files init writes:
// a skill another target's files already gave is kept from those, the root files' text becomes one
// project rule.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isRootRule } from "../../engines/rulesync/rulesync-rules.ts";
import { CliError } from "../../core/output.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import * as reasons from "./import-plan.ts";
import { bodyOf, importIn, type ImportResult, rootRuleFile } from "./import-run.ts";
import type { ImportSourceInput, ImportSources } from "./import-sources.ts";

export const AGAIN = "then run ownctx install again; nothing was written";

export interface ImportInput extends ImportSourceInput {
  readonly rulesync: Rulesync;
  /**
   * Which content the project rule keeps when root files differ: `both`, or one of `files` (root
   * files, AGENTS.md first); not asked when they do not differ, which keeps both. Init asks it on a
   * terminal, else passes `--root-rule`. Any other answer is refused.
   */
  readonly chooseRoot: (files: readonly string[]) => Promise<string>;
  readonly ignoreGenerated: boolean;
  /** Personal `--gitignored` mode: never plans or runs `git rm --cached` on tracked files. */
  readonly gitignored?: boolean | undefined;
  /**
   * On init's re-run, the `.rulesync/` paths ownctx renders: the import of their generated copies is
   * ownctx's own file coming back, never the project's, which the reconcile carries instead.
   */
  readonly ours?: ReadonlySet<string>;
  readonly force?: boolean | undefined;
  readonly onWarn?: ((message: string) => void) | undefined;
}

export interface CollectedImport {
  readonly files: Map<string, string>;
  /** Each root file's own text, by the root file. */
  readonly roots: Map<string, string>;
  readonly imported: Set<string>;
  readonly copied: Set<string>;
  readonly notImported: Map<string, string>;
  /**
   * Each imported rule's own text and its target, by its path, for the round trip.
   */
  readonly rules: Map<string, { readonly text: string; readonly target: string }>;
  readonly notes: string[];
}

function addFile(c: CollectedImport, file: readonly [string, string], from: string): void {
  const [path, content] = file;
  if (c.files.has(path) && c.files.get(path) !== content)
    throw new CliError(
      "IMPORT_COLLISION",
      `the import writes ${path} twice with other content (${from}); rename one of the sources, ${AGAIN}`,
    );
  c.files.set(path, content);
}

// Records what the import made of one source, and keeps an imported rule for the round trip.
function recordOne(
  c: CollectedImport,
  job: Readonly<{ sources: ImportSources; result: ImportResult; taken: ReadonlySet<string> }>,
  source: reasons.ProjectSourceFile,
): void {
  const { sources, result, taken } = job;
  c.copied.add(source.path);
  const marker = reasons.markerOf(sources.markers, source.path);
  const name = source.path.slice(marker?.path.length ?? 0).split("/")[0] ?? "";
  if (taken.has(`.rulesync/skills/${name}`)) {
    c.notImported.set(
      source.path,
      `a skill named ${name} is imported from another target's files; rename this one and copy its skill folder by hand to .rulesync/skills/<new name>/`,
    );
    return;
  }
  const output = reasons.outputOf(source, result, marker);
  if (output === undefined) {
    if (!c.notImported.has(source.path))
      c.notImported.set(source.path, reasons.skipReason(source, marker));
    return;
  }
  c.imported.add(source.path);
  if (output.startsWith(".rulesync/rules/") && !sources.roots.includes(source.path))
    c.rules.set(source.path, { text: source.text, target: sources.target });
}

const group = (path: string): string =>
  path.startsWith(".rulesync/skills/") ? path.split("/").slice(0, 3).join("/") : path;

/** Options for importing one target's or shared folder's sources into a `CollectedImport` accumulator. */
export interface ImportOneOptions {
  readonly dir: string;
  readonly sources: ImportSources;
  /** True when importing a folder shared across multiple targets. */
  readonly shared: boolean;
}

/** Imports `options.sources` in `options.dir` and collects what it gives into `c`. */
export async function importOne(
  c: CollectedImport,
  input: ImportInput,
  options: ImportOneOptions,
): Promise<void> {
  const { dir, sources, shared } = options;
  const result = await importIn(input.rulesync, { root: input.root, dir }, sources, sources.target);
  const own = sources.roots[0] ?? sources.target;
  for (const warning of result.warnings) c.notes.push(`rulesync import warned: ${warning}`);
  // A skill a shared folder gives that another target's files already gave is kept from those.
  const taken = new Set(
    shared
      ? result.files
          .filter(([p, text]) => c.files.has(p) && c.files.get(p) !== text)
          .map(([p]) => group(p))
      : [],
  );
  for (const file of result.files)
    if (file[0].startsWith(".rulesync/rules/") && isRootRule(file[1])) {
      // rulesync's front matter, then any the root file still held.
      if (!c.roots.has(own)) c.roots.set(own, bodyOf(bodyOf(file[1])));
    } else if (!taken.has(group(file[0]))) addFile(c, file, `${sources.target}'s files`);
  const texts = await Promise.all(
    sources.paths.map((path) => readFile(join(input.root, path), "utf8")),
  );
  for (const [i, path] of sources.paths.entries())
    recordOne(c, { sources, result, taken }, { path, text: texts[i] ?? "" });
}

/**
 * The project rule: every imported root file's own text, AGENTS.md first, or the one chosen when
 * they differ; returns the root files it keeps.
 */
export async function projectRule(c: CollectedImport, input: ImportInput): Promise<string[]> {
  const entries = [...c.roots]
    .map(([file, text]) => ({ file, text }))
    .toSorted((a, b) => Number(b.file === "AGENTS.md") - Number(a.file === "AGENTS.md"))
    .filter((e, i, all) => e.text !== "" && all.findIndex((o) => o.text === e.text) === i);
  const files = entries.map((e) => e.file);
  const choice = entries.length > 1 ? await input.chooseRoot(files) : "both";
  const chosen = entries.find((e) => e.file === choice);
  if (choice !== "both" && chosen === undefined)
    throw new CliError(
      "INVALID_ROOT_RULE",
      `--root-rule ${choice} names no root file the import found with other content; choose among both, ${files.join(", ")}; nothing was written`,
    );
  const kept = chosen === undefined ? entries : [chosen];
  if (chosen !== undefined)
    c.notes.push(`The project rule keeps ${chosen.file} only; the others stay in git history.`);
  if (kept.length > 0)
    addFile(
      c,
      [reasons.ROOT_RULE, rootRuleFile(kept.map((e) => e.text).join("\n\n"))],
      "the root rule",
    );
  return kept.map((e) => e.file);
}
