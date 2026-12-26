// Templates in folders: one `ownctx init ./<path>` names, pinned by its path in forward slashes and the
// git tree hash of its current files, and those
// the host keeps in `.ownctx/templates/`, which init lists among its choices.
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { readManifest } from "../template-render/template-render-manifest.ts";
import { gitTopLevel } from "../../core/git.ts";
import { run } from "../../core/process.ts";
import { withTemp } from "../../core/temp.ts";
import { unusable } from "./templates-source.ts";

/** The folder the host keeps its templates in, one subfolder each. */
export const TEMPLATES_FOLDER = ".ownctx/templates";

/** What `.ownctx/templates/` holds: the subfolders with a valid manifest, and the others with why. */
export interface Detected {
  readonly found: readonly {
    readonly id: string;
    readonly source: string;
    readonly version: string;
  }[];
  readonly skipped: readonly { readonly id: string; readonly reason: string }[];
}

/** Lists the templates in `root`'s `.ownctx/templates/`; reads their manifests, runs nothing. */
export function scanLocalTemplates(root: string): Detected {
  const folder = join(root, TEMPLATES_FOLDER);
  if (!existsSync(folder)) return { found: [], skipped: [] };
  const found: Detected["found"][number][] = [];
  const skipped: Detected["skipped"][number][] = [];
  const ids = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted();
  for (const id of ids)
    try {
      const { version } = readManifest(join(folder, id));
      found.push({ id, source: `./${TEMPLATES_FOLDER}/${id}`, version });
    } catch (error) {
      skipped.push({ id, reason: error instanceof Error ? error.message : String(error) });
    }
  return { found, skipped };
}

async function git(
  source: string,
  args: readonly string[],
  cwd: string,
  env: Readonly<Record<string, string>>,
): Promise<string> {
  const result = await run("git", args, { cwd, env });
  if (!result.ok) throw unusable(source, `has no git tree hash: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/**
 * The tree hash of `dir`'s files as they are, through an index of its own: in the repository holding
 * `dir`, whose objects then keep it for an upgrade's merge base, else in a throwaway one.
 */
export function gitTreeHash(source: string, dir: string): Promise<string> {
  return withTemp("tree", async (temp) => {
    const index = { GIT_INDEX_FILE: join(temp, "index") };
    const top = await gitTopLevel(dir);
    if (top === null) {
      const alone = { ...index, GIT_DIR: join(temp, "repo"), GIT_WORK_TREE: dir };
      await git(source, ["init", "--quiet", "--bare", join(temp, "repo")], temp, {});
      await git(source, ["add", "--all", "--force", "."], dir, alone);
      return git(source, ["write-tree"], dir, alone);
    }
    // git prints the repository's real path (macOS's TMPDIR is a symbolic link).
    const prefix = relative(top, realpathSync(dir)).split(sep).join("/");
    // The template's files whatever ignores them: the folder may sit under an ignored path.
    await git(source, ["add", "--all", "--force", "."], dir, index);
    return git(
      source,
      ["write-tree", ...(prefix === "" ? [] : [`--prefix=${prefix}/`])],
      dir,
      index,
    );
  });
}

/** The folder `path` names from `root`, its path from `root` in forward slashes and its tree hash. */
export async function localTemplate(
  root: string,
  path: string,
): Promise<{ readonly dir: string; readonly path: string; readonly tree: string }> {
  const dir = resolve(root, path);
  if (!existsSync(dir)) throw unusable(path, `names no folder: ${dir}`);
  const recorded = relative(root, dir).split(sep).join("/") || ".";
  return { dir, path: recorded, tree: await gitTreeHash(path, dir) };
}

/** Whether the folder `dir` sits outside any git repository, so no object keeps it for an upgrade's merge base. */
export async function outsideGit(dir: string): Promise<boolean> {
  return (await gitTopLevel(dir)) === null;
}
