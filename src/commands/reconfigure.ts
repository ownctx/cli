// `ownctx reconfigure [template]`: interactively re-prompts pre-filled template answers on a TTY
// and reconciles changes via stored-base 3-way merge.
import type { Output } from "../core/output.ts";
import type { InstallFlags } from "../features/install/install-questions.ts";
import { reconfigureTemplate } from "../features/install/install-reconfigure.ts";
import { loadSettings } from "../features/templates/templates-config.ts";
import { openScopedCommand, outroFor } from "./scoped-command.ts";

/** Runs `ownctx reconfigure [template]` in `cwd` (or user scope when `--scope user` / `-u` is passed). */
export async function reconfigure(
  cwd: string,
  template: string | undefined,
  flags: InstallFlags,
  out: Output,
): Promise<void> {
  const { root: target } = openScopedCommand(cwd, "ownctx reconfigure", flags, out);
  const effectiveFlags = template === undefined ? flags : { ...flags, template };
  const done = await reconfigureTemplate(target, effectiveFlags, out, loadSettings());
  out.outro(outroFor(done !== null, flags, { applied: "Done.", noop: "Already up to date." }));
}
