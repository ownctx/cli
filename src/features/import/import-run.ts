// Runs `rulesync import --json` for one target in a temporary copy of the project's files, never in place,
// and keeps its documented `warnings` as rulesync wrote them (src/engines/rulesync/rulesync-start.ts).
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { isJsonRecord } from "../../core/jsonc.ts";
import type { Config } from "../../engines/rulesync/rulesync-config.ts";
import { filesUnder, writeFiles } from "../../core/files.ts";
import { splitFrontMatter, YAML_READ } from "../../core/front-matter.ts";
import { CliError } from "../../core/output.ts";
import { failureLine, run } from "../../core/process.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import { checkImported, startImport } from "../../engines/rulesync/rulesync-start.ts";
import { lf } from "../../core/text.ts";

const withoutFrontMatter = (text: string): string => {
  const split = splitFrontMatter(lf(text));
  return split === null ? lf(text) : split.body.replace(/^\n/u, "");
};
export const bodyOf = (text: string): string => withoutFrontMatter(text).trim();

/**
 * The project root rule the import makes from the root files' text, in modes rulesync and native.
 */
export const rootRuleFile = (text: string): string =>
  `---\nroot: true\ntargets: ["*"]\ndescription: "The project rule: its stack, commands, and conventions"\nglobs: ["**/*"]\n---\n\n${text}\n`;

/** The front matter's data, `{}` without one, null when it does not parse as YAML 1.1. */
export function dataOf(text: string): Config | null {
  const split = splitFrontMatter(lf(text));
  if (split === null) return {};
  try {
    const data: unknown = parseYaml(split.yaml, YAML_READ);
    if (data === null || data === undefined) return {};
    return isJsonRecord(data) ? data : null;
  } catch {
    return null;
  }
}

/** Whether `path` exists and resolves to a regular file. */
export async function isFile(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => null);
  return info?.isFile() === true;
}

/** What `rulesync import` gave for one target: the `.rulesync/` files and its warnings, as it wrote them. */
export interface ImportResult {
  readonly files: readonly (readonly [string, string])[];
  readonly warnings: readonly string[];
}

/** The project files one import reads; its root files are copied without their own front matter. */
export interface ImportFileSet {
  readonly paths: readonly string[];
  readonly roots: readonly string[];
}

async function copyInto(root: string, dir: string, sources: ImportFileSet): Promise<void> {
  const texts = await Promise.all(sources.paths.map((path) => readFile(join(root, path), "utf8")));
  await writeFiles(
    dir,
    sources.paths.map((path, i) => {
      const text = texts[i] ?? "";
      // A root file's own front matter would stay in the rule's body.
      return [path, sources.roots.includes(path) ? withoutFrontMatter(text) : text] as const;
    }),
  );
}

interface Attempt {
  readonly rulesync: Rulesync;
  readonly dir: string;
  readonly target: string;
}

// One import, refused with rulesync's output when its --json document does not say `success`; what it
// skipped is read from no message: its warnings are passed on as they are.
async function attempt(job: Attempt): Promise<ImportResult> {
  const result = await startImport(job.rulesync, job.dir, job.target);
  checkImported(result);
  const paths = filesUnder(job.dir, ".rulesync").map((path) => `.rulesync/${path}`);
  const files = await Promise.all(
    paths.map(async (path) => [path, lf(await readFile(join(job.dir, path), "utf8"))] as const),
  );
  return { files, warnings: result.warnings };
}

/** The paths among `paths` git tracks; none outside a repository. Paths are literal, not pathspecs. */
export async function trackedOf(root: string, paths: readonly string[]): Promise<string[]> {
  if (paths.length === 0) return [];
  // Every tracked file, filtered here: ls-files reads no pathspec from stdin, and Windows' command
  // line holds 32,767 characters at most.
  const result = await run("git", ["ls-files", "-z"], { cwd: root });
  const wanted = new Set(paths);
  return result.ok ? result.stdout.split("\0").filter((path) => wanted.has(path)) : [];
}

const quoted = (path: string): string => `'${path.replaceAll("'", String.raw`'\''`)}'`;

/**
 * Untracks `paths` with `git rm --cached`, keeping them on disk: init runs it after the yes and
 * before any file is written (`applyPlan`'s `before`), so a git failure leaves the project unwritten.
 * No-ops when `options.gitignored` is true so personal gitignored mode never stages upstream deletions.
 */
export async function untrack(
  root: string,
  paths: readonly string[],
  options: { readonly gitignored?: boolean | undefined } = {},
): Promise<void> {
  if (options.gitignored === true || paths.length === 0) return;
  // On stdin, past Windows' 32,767-character command line; git reads them as literal pathspecs too.
  const result = await run(
    "git",
    ["rm", "--cached", "-q", "--pathspec-from-file=-", "--pathspec-file-nul"],
    { cwd: root, env: { GIT_LITERAL_PATHSPECS: "1" }, input: paths.join("\0") },
  );
  if (!result.ok)
    throw new CliError(
      "GIT_FAILED",
      `untracking the imported originals failed (${failureLine(result)}); nothing was written: untrack them by hand with git --literal-pathspecs rm --cached -- ${paths.map((p) => quoted(p)).join(" ")}, then run ownctx install again`,
    );
}

/** Imports `sources` for `target` in `dir`, an empty folder of the temporary copy. */
export async function importIn(
  rulesync: Rulesync,
  paths: { readonly root: string; readonly dir: string },
  sources: ImportFileSet,
  target: string,
): Promise<ImportResult> {
  await copyInto(paths.root, paths.dir, sources);
  return attempt({ rulesync, dir: paths.dir, target });
}
