// Stages unresolved merge conflicts and uninstall base copies under `.ownctx/conflicts/files/`
// with a generated `PROCEDURE.md` and self-ignoring `.gitignore`, bypassing `Tree` directly via
// `node:fs`; writing commands refuse while staged copies remain unless `--force` is passed.
import { existsSync } from "node:fs";
import { mkdir, readdir, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { filesUnder } from "./files.ts";
import { CliError } from "./output.ts";
import { BASES_DIR, OWNCTX_DIR, RECORD_FILE, RECORD_LOCAL_FILE } from "./schemas/record-schema.ts";

/** `<root>/.ownctx/conflicts`, where the conflicts are staged. */
export const stagingDir = (root: string): string => join(root, OWNCTX_DIR, "conflicts");
// The folder of the staged copies, under the staging folder.
const FILES = "files";

export interface ConflictsOptions {
  readonly force?: boolean | undefined;
  readonly onWarn?: ((message: string) => void) | undefined;
}

/** Refuses a writing command while staged conflicts remain, unless `--force` is passed. */
export function checkNoConflicts(root: string, options: ConflictsOptions = {}): void {
  const stage = stagingDir(root);
  const pending = filesUnder(stage, FILES);
  if (pending.length === 0) return;
  if (options.force === true) {
    options.onWarn?.(
      `Warning: bypassing unresolved conflicts in ${pending.join(", ")} because --force was passed.`,
    );
    return;
  }
  throw new CliError(
    "PENDING_CONFLICTS",
    `ownctx left conflicts in ${pending.join(", ")}: ask your agent to follow ${join(stage, "PROCEDURE.md")}, or pass --force to continue anyway; nothing was written`,
  );
}

/** Removes stale staged conflict copies and `PROCEDURE.md`, and `.ownctx/conflicts/` if empty. */
export async function clearConflicts(root: string): Promise<void> {
  const stage = stagingDir(root);
  if (!existsSync(stage)) return;
  await rm(join(stage, FILES), { recursive: true, force: true });
  await rm(join(stage, "PROCEDURE.md"), { force: true });
  const remaining = await readdir(stage);
  if (remaining.length === 0) await rmdir(stage);
}

export interface StagedConflict {
  readonly path: string;
  readonly content: string | Buffer;
  /** A binary file is staged without text merge. */
  readonly binary: boolean;
  /** Optional owning template id shown in `PROCEDURE.md` during multi-template runs. */
  readonly templateId?: string | undefined;
}

/** Shared batch accumulator so multi-template runs emit one combined `PROCEDURE.md`. */
export interface ConflictBatch {
  readonly staged: StagedConflict[];
  generate: string | null;
}

/** Creates an empty conflict batch accumulator for a multi-template run. */
export const createConflictBatch = (): ConflictBatch => ({ staged: [], generate: null });

type ConflictKind = "reconcile" | "uninstall";

const entryLabel = ({ path, templateId }: Pick<StagedConflict, "path" | "templateId">): string =>
  templateId === undefined ? `\`${path}\`` : `\`${path}\` (${templateId})`;

function uninstallProcedure(stage: string, staged: readonly StagedConflict[]): string {
  const list = staged.map(
    (entry) =>
      `- ${entryLabel(entry)}: \`${join(stage, FILES, entry.path)}\`${entry.binary ? " (binary: template base copy; decide whether to keep or delete the file on disk)" : ""}`,
  );
  return `# Local edits kept during ownctx uninstall

ownctx uninstall removed unmodified template files and metadata, but left the locally modified
template files below intact on disk (pass \`--discard-edits\` or \`--force\` to delete modified files).
Each staged copy under \`${FILES}/\` is the template's original rendered base from
\`${BASES_DIR}/<id>.json\`, so you can diff it against the file on disk to separate team or user
edits from template content. Paths are from the target root.

${list.join("\n")}

## Procedure

For each file:

1. Compare the file on disk against the staged template base (\`git diff --no-index <staged copy> <path>\`).
2. Keep any desired team or user edits in \`<path>\` and remove template remnants (or delete \`<path>\`
   if nothing needs to stay). For a binary file, decide whether to keep or delete \`<path>\` on disk.
3. Delete the staged copy under \`${FILES}/\`.

Once \`${FILES}/\` holds no file, delete this file and remove \`.ownctx/\` (if no other templates or
\`.ownctx/templates/\` remain) to finish uninstalling.
`;
}

/** Options for `stageConflicts`. */
export interface StageConflictsOptions {
  /** Command that regenerates harness files, or null in mode native / uninstall. */
  readonly generate: string | null;
  /** The ownctx command that staged the conflicts. */
  readonly command: string;
  readonly kind?: ConflictKind | undefined;
  /** Shared batch accumulator so multi-template runs emit one combined `PROCEDURE.md`. */
  readonly batch?: ConflictBatch | undefined;
}

function procedure(
  stage: string,
  staged: readonly StagedConflict[],
  options: Pick<StageConflictsOptions, "generate" | "command" | "kind">,
): string {
  const { generate, command, kind = "reconcile" } = options;
  if (kind === "uninstall") return uninstallProcedure(stage, staged);
  const list = staged.map(
    (entry) =>
      `- ${entryLabel(entry)}: \`${join(stage, FILES, entry.path)}\`${entry.binary ? " (binary: the new render's file, not merged)" : ""}`,
  );
  const after =
    generate === null
      ? `Once \`${FILES}/\` holds no file, delete this file.`
      : `Once \`${FILES}/\` holds no file, delete this file and regenerate the harness files (\`${generate}\`).`;
  return `# Conflicts of ownctx ${command}

ownctx ${command} wrote every other file and recorded its change in ${RECORD_FILE} (or
${RECORD_LOCAL_FILE} for gitignored templates); the files on disk below are as they were. Each
staged copy is the three-way merge of the file on disk with ownctx's new render against its base
in \`${BASES_DIR}/<id>.json\`, conflict markers included. Paths are from the target root. Every
ownctx command that writes refuses until \`${FILES}/\` is empty.

${list.join("\n")}

## Procedure

For each file:

1. Resolve each conflict block of the staged copy: keep the local edit and ownctx's change
   together when both can hold; when they cannot, ask the developer one closed question with both sides
   quoted, the recommended one first with its reason. Leave no conflict marker. For a binary file, ask
   which of the two files to keep.
2. Show \`git diff --no-index <path> <staged copy>\`, write the staged copy over the file on disk on the
   developer's yes, then delete the staged copy. On a no, leave both for a later run.

${after}
`;
}

function mergeBatchEntries(
  batch: ConflictBatch,
  added: readonly StagedConflict[],
): readonly StagedConflict[] {
  const byPath = new Map<string, number>();
  for (const [index, entry] of batch.staged.entries()) byPath.set(entry.path, index);
  for (const entry of added) {
    const existing = byPath.get(entry.path);
    if (existing !== undefined) {
      batch.staged[existing] = entry;
    } else {
      byPath.set(entry.path, batch.staged.length);
      batch.staged.push(entry);
    }
  }
  return batch.staged;
}

/**
 * Writes each conflicted merge (or uninstall base copy) and the procedure; returns the files written,
 * by absolute path, the procedure last. `generate` is the command that regenerates the harness
 * files, null in mode native or uninstall; `command` is the ownctx command that staged them. Pass
 * `batch` across templates in a multi-template run to accumulate all staged conflicts into one
 * `PROCEDURE.md`.
 */
export async function stageConflicts(
  root: string,
  staged: readonly StagedConflict[],
  options: StageConflictsOptions,
): Promise<string[]> {
  if (staged.length === 0) return [];
  const { generate, command, kind = "reconcile", batch } = options;
  const stage = stagingDir(root);
  // The files this call wrote, removed if any write fails.
  const written: string[] = [];
  try {
    await mkdir(stage, { recursive: true });
    // Never overwritten: a project may have written its own.
    const ignore = join(stage, ".gitignore");
    if (!existsSync(ignore)) {
      await writeFile(ignore, "*\n");
      written.push(ignore);
    }
    // Settled, not `Promise.all`: no write may land after the refusal and its cleanup.
    const writes = await Promise.allSettled(
      staged.map(async ({ path, content }) => {
        const file = join(stage, FILES, ...path.split("/"));
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, content);
        return file;
      }),
    );
    const files = writes.flatMap((write) => (write.status === "fulfilled" ? [write.value] : []));
    written.push(...files);
    const failed = writes.find((write) => write.status === "rejected");
    if (failed !== undefined) throw failed.reason;
    const allStaged = batch === undefined ? staged : mergeBatchEntries(batch, staged);
    const effectiveGenerate = batch === undefined ? generate : (batch.generate ??= generate);
    const file = join(stage, "PROCEDURE.md");
    await writeFile(
      file,
      procedure(stage, allStaged, { generate: effectiveGenerate, command, kind }),
    );
    return [...files, file];
  } catch (error) {
    await Promise.all(written.map((file) => rm(file, { force: true })));
    if (!(error instanceof Error && "code" in error && typeof error.code === "string")) throw error;
    throw new CliError(
      "STAGE_UNWRITABLE",
      `could not stage the conflicts of ownctx ${command} in ${stage} (${error.code}): make it writable and run ownctx ${command} again; the files on disk were left as they were`,
    );
  }
}
