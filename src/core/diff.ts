// Unified diff builders shared by `--diff` terminal previews and `--diff --json` structured output.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createTwoFilesPatch, FILE_HEADERS_ONLY } from "diff";
import type { Tree } from "./tree.ts";

/** One structured unified diff entry emitted in `--diff --json` and formatted on terminals. */
export interface FileDiff {
  readonly path: string;
  readonly patch: string;
}

/** One file's before and after text used to construct a unified patch. */
export interface DiffEntry {
  readonly path: string;
  readonly before: string;
  readonly after: string;
}

/** Builds a unified diff patch for a single file change. */
export function buildDiff(entry: DiffEntry): FileDiff {
  const patch = createTwoFilesPatch(
    `a/${entry.path}`,
    `b/${entry.path}`,
    entry.before,
    entry.after,
    undefined,
    undefined,
    { headerOptions: FILE_HEADERS_ONLY },
  );
  return { path: entry.path, patch };
}

/** Builds structured unified diffs for `entries` in order. */
export const buildDiffs = (entries: readonly DiffEntry[]): FileDiff[] => entries.map(buildDiff);

/** Builds structured unified diffs for every pending change in `tree` against files on disk at `root`. */
export function treeDiffs(root: string, tree: Pick<Tree, "listChanges" | "read">): FileDiff[] {
  return tree.listChanges().map((change) => {
    const file = join(root, change.path);
    const before = change.kind === "create" || !existsSync(file) ? "" : readFileSync(file, "utf8");
    const after = tree.read(change.path) ?? "";
    return buildDiff({ path: change.path, before, after });
  });
}

/** Formats one `FileDiff` for terminal output (`=== <path>` followed by its unified patch). */
export function formatDiffBlock(diff: FileDiff): string {
  const body = diff.patch.endsWith("\n") ? diff.patch.slice(0, -1) : diff.patch;
  return `=== ${diff.path}\n${body}`;
}
