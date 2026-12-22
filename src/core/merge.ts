// The three-way merge upgrade runs itself: `git merge-file` over the project's file, the recorded
// version's render (the base) and this version's, in the project's line endings, since git compares
// lines byte for byte and a CRLF file against LF renders would conflict whole.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { run } from "./process.ts";
import { withTemp } from "./temp.ts";

/** Whether `content` is binary, as git decides it: a NUL byte. */
export const isBinary = (content: Readonly<Buffer>): boolean => content.includes(0);

/** `text` (LF) in the line endings of `like`: CRLF when `like` holds one. */
export const endingsOf = (like: string, text: string): string =>
  like.includes("\r\n") ? text.replaceAll(/\r?\n/gu, "\r\n") : text;

export interface Merged {
  readonly text: string;
  /** Whether the result holds conflict markers. */
  readonly conflicted: boolean;
}

/** Inputs for `mergeFile`. */
export interface MergeFileInput {
  readonly path: string;
  readonly current: string;
  readonly base: string;
  readonly next: string;
  readonly versions: { readonly from: string; readonly to: string };
}

/**
 * The merge of `base` → `next` into `current`, labeled with `path`; `base` and `next` are LF and
 * take `current`'s line endings. An empty base merges a path both sides added.
 */
export function mergeFile(input: MergeFileInput): Promise<Merged> {
  const { path, current, base, next, versions } = input;
  return withTemp("merge", async (folder) => {
    const files = {
      current: join(folder, "current"),
      base: join(folder, "base"),
      next: join(folder, "next"),
    };
    await Promise.all([
      writeFile(files.current, current),
      writeFile(files.base, endingsOf(current, base)),
      writeFile(files.next, endingsOf(current, next)),
    ]);
    const labels = [
      `${path} (project)`,
      `${path} (ownctx ${versions.from})`,
      `${path} (ownctx ${versions.to})`,
    ];
    const result = await run("git", [
      "merge-file",
      ...labels.flatMap((label) => ["-L", label]),
      files.current,
      files.base,
      files.next,
    ]);
    // The exit code counts the conflicts; 128 and above (a negative code) is an error.
    if (!result.ok && (result.reason !== "exit" || result.exitCode >= 128))
      throw new Error(`git merge-file failed on ${path}: ${result.stderr || result.reason}`);
    return { text: await readFile(files.current, "utf8"), conflicted: !result.ok };
  });
}
