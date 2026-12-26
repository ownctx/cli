// The readers detection shares: a path's kind, a file's text or table, a folder's entries, the names a
// project has. Each answers null or nothing for what is missing or does not parse; none throws.
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { parse as parseToml } from "smol-toml";
import { parse as parseYaml } from "yaml";
import { type JsonRecord, isJsonRecord } from "../../core/jsonc.ts";
import { sepToSlash } from "../../core/text.ts";

export const present = <Item>(items: readonly (Item | null)[]): Item[] =>
  items.filter((item): item is Item => item !== null);

export async function kindOf(path: string): Promise<"file" | "dir" | null> {
  try {
    const found = await stat(path);
    if (found.isFile()) return "file";
    return found.isDirectory() ? "dir" : null;
  } catch {
    return null;
  }
}

export async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

/** The text of `path` parsed by `read` as a table, null when it is missing, does not parse, or is no table. */
export async function readTable(
  path: string,
  read: (text: string) => unknown,
): Promise<JsonRecord | null> {
  const text = await readText(path);
  if (text === null) return null;
  try {
    const value = read(text);
    return isJsonRecord(value) ? value : null;
  } catch {
    // a file that does not parse lists no workspace and no task
    return null;
  }
}

export const json = (text: string): unknown => JSON.parse(text);
export const toml = (text: string): unknown => parseToml(text);
export const yaml = (text: string): unknown => parseYaml(text);

interface Listed {
  /** Relative to the root `list` was given. */
  readonly path: string;
  readonly name: string;
  readonly file: boolean;
  readonly dir: boolean;
}

/** The entries of `rel` under `root`, none for a folder that does not exist. */
export async function list(root: string, rel: string): Promise<readonly Listed[]> {
  let entries;
  try {
    entries = await readdir(join(root, rel), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.map((entry) => ({
    path: sepToSlash(relative(root, join(entry.parentPath, entry.name))),
    name: entry.name,
    file: entry.isFile(),
    dir: entry.isDirectory(),
  }));
}

/** The names among `names` the project has: a root name by exact case, a nested path by stat. */
export async function have(root: string, names: readonly string[]): Promise<string[]> {
  const top = new Set((await list(root, "")).map((entry) => entry.name));
  return present(
    await Promise.all(
      names.map(async (name) =>
        (name.includes("/") ? (await kindOf(join(root, name))) !== null : top.has(name))
          ? name
          : null,
      ),
    ),
  );
}
