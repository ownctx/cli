// `ownctx persist <committed|gitignored> [templates...]`: promotes personal gitignored templates
// into committed `.ownctx/record.json` or demotes committed templates into `.ownctx/record.local.json`.
import type { Output } from "../core/output.ts";
import type { Persistence } from "../core/schemas/record-schema.ts";
import { type PersistFlags, persistTemplates } from "../features/persist/persist.ts";
import { openWriteCommand, outroFor } from "./scoped-command.ts";

/** Runs `ownctx persist <committed|gitignored> [templates...]` in `cwd`. */
export async function persist(
  cwd: string,
  targetPersistence: Persistence,
  flags: PersistFlags & { readonly templates?: readonly string[] | undefined },
  out: Output,
): Promise<void> {
  const { root: target } = openWriteCommand(cwd, "ownctx persist", flags, out);
  const { templates, ...persistFlags } = flags;
  const result = await persistTemplates({
    root: target,
    target: targetPersistence,
    templates: templates !== undefined && templates.length > 0 ? templates : undefined,
    flags: persistFlags,
    out,
  });
  out.outro(
    outroFor(result.applied, flags, {
      applied: `Moved ${result.moved.join(", ")} to ${targetPersistence}.`,
      noop: "Nothing to change.",
    }),
  );
}
