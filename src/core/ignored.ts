// Mode native commits the tool's own files, so a file it writes that git ignores would be left out of
// the commit: warns via `out.warn` and proceeds without blocking. Also detects split mode (committed
// installs when `.ownctx/record.json` is ignored by Git), which is refused explicitly.
import { CliError, type Output, type WriteFlags } from "./output.ts";
import { run } from "./process.ts";
import { type Persistence, RECORD_FILE } from "./schemas/record-schema.ts";
import type { Change } from "./tree.ts";

export interface Ignored {
  readonly path: string;
  /** The ignore file, line, and pattern, as `git check-ignore -v` prints them. */
  readonly by: string;
}

/** The paths among `paths` git ignores in the project at `root`; none outside a repository. */
export async function ignoredOf(root: string, paths: readonly string[]): Promise<Ignored[]> {
  if (paths.length === 0) return [];
  const result = await run("git", ["check-ignore", "-v", "-z", "--stdin"], {
    cwd: root,
    input: `${paths.join("\0")}\0`,
  });
  // Exit 1: nothing ignored; 128: no repository, where nothing is ignored either.
  if (!result.ok) return [];
  const fields = result.stdout.split("\0");
  const found: Ignored[] = [];
  for (let i = 0; i + 3 < fields.length; i += 4) {
    const [source = "", line = "", pattern = "", path = ""] = fields.slice(i, i + 4);
    // -v also prints a path whose last match is a `!` pattern, which includes it again.
    if (!pattern.startsWith("!")) found.push({ path, by: `${source}:${line}: ${pattern}` });
  }
  return found;
}

/** Returns the Git ignore rule matching `.ownctx/record.json` at `root`, or null if not ignored. */
export async function isRecordIgnored(root: string): Promise<Ignored | null> {
  const [match] = await ignoredOf(root, [RECORD_FILE]);
  return match ?? null;
}

/**
 * Refuses split persistence mode (committed renders with gitignored `.ownctx/record.json`):
 * split mode breaks fresh clones, teammates, worktrees, and CI, so committed installs refuse
 * without writing and point to supported alternatives.
 */
export async function checkNotSplitMode(root: string): Promise<void> {
  const match = await isRecordIgnored(root);
  if (match === null) return;
  throw new CliError(
    "SPLIT_MODE",
    `${RECORD_FILE} is ignored by Git (${match.by}): split mode (committed renders with gitignored ${RECORD_FILE}) breaks fresh clones, teammates, worktrees, and CI; stop ignoring ${RECORD_FILE} for committed .ownctx/, pass --gitignored for personal context, or use --no-metadata / ownctx detach; nothing was written`,
  );
}

/** Inputs for `checkIgnored`. */
export interface CheckIgnoredOptions {
  readonly root: string;
  readonly changes: readonly Change[];
  readonly flags: WriteFlags;
  readonly out: Pick<Output, "warn">;
  readonly persistence?: Persistence | undefined;
}

/**
 * Warns before writing files git ignores, and proceeds without blocking. Skips warnings in
 * personal `--gitignored` mode where rendered files are intentionally excluded from Git.
 */
export async function checkIgnored(options: CheckIgnoredOptions): Promise<void> {
  const { root, changes, flags, out, persistence } = options;
  if (flags.force === true || persistence === "gitignored") return;
  const writes = changes.filter((change) => change.kind !== "delete").map((change) => change.path);
  const ignored = await ignoredOf(root, writes);
  if (ignored.length === 0) return;
  const list = ignored.map(({ path, by }) => `${path} (${by})`).join(", ");
  out.warn([`Warning: Git ignores ${list}: a commit of the harness's files would leave them out.`]);
}
