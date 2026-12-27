// The conflicts a reconcile leaves to the agent:
// staged after the yes and before the flush, so a staging failure writes nothing, and the failure naming
// them, exit 1, raised only once rulesync ran on the consistent tree.
import { type ConflictBatch, type StagedConflict, stageConflicts } from "../../core/conflicts.ts";
import { CliError, type Output } from "../../core/output.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";

/** Stages `conflicts` under the project's run folder, the procedure last, and says them written. */
export async function stage(options: {
  readonly root: string;
  readonly answers: Answers;
  readonly conflicts: readonly StagedConflict[];
  readonly out: Output;
  readonly templateId?: string | undefined;
  readonly batch?: ConflictBatch | undefined;
}): Promise<string[]> {
  const { root, answers, conflicts, out, templateId, batch } = options;
  const generate = answers.mode === "native" ? null : "rulesync generate";
  const tagged =
    templateId === undefined
      ? conflicts
      : conflicts.map((entry): StagedConflict => ({
          path: entry.path,
          content: entry.content,
          binary: entry.binary,
          templateId,
        }));
  const staged = await stageConflicts(root, tagged, {
    generate,
    command: out.command(),
    kind: "reconcile",
    batch,
  });
  out.wrote(staged);
  return staged;
}

/** Once rulesync ran: exit 1 while a conflict is left, `done` saying what was written. */
export function checkStaged(
  done: string,
  conflicts: readonly StagedConflict[],
  staged: readonly string[],
): void {
  const procedure = staged.at(-1);
  if (procedure !== undefined)
    throw new CliError(
      "CONFLICTS",
      `${done}, but the project's edits conflict with the new render in ${conflicts.map(({ path }) => path).join(", ")}, left as they were: ask your agent to follow ${procedure}`,
    );
}
