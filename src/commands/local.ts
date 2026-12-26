// `ownctx local [harnesses...]`: configures or switches per-developer local harnesses in
// gitignored `rulesync.local.jsonc` without touching committed files or tracked `.gitignore`.
import type { Output } from "../core/output.ts";
import { configureLocal, type LocalFlags } from "../features/install/install-local.ts";
import { openWriteCommand, outroFor } from "./scoped-command.ts";

/** Runs `ownctx local [harnesses...]` in `cwd`. */
export async function local(
  cwd: string,
  harnesses: readonly string[],
  flags: LocalFlags,
  out: Output,
): Promise<void> {
  const { root: target } = openWriteCommand(cwd, "ownctx local", flags, out);
  const effectiveFlags = harnesses.length > 0 ? { ...flags, harnesses } : flags;
  const result = await configureLocal(target, effectiveFlags, out);
  if (result.applied) {
    out.say(`Configured local harnesses: ${result.targets.join(", ")}.`);
    out.outro("Done.");
    return;
  }
  out.outro(outroFor(false, flags, { applied: "Done.", noop: "Already up to date." }));
}
