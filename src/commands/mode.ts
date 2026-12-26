// `ownctx mode <rulesync|native> [template]`: switches a template's tracking mode (or Rulesync
// install channel) via Rulesync runtime generate/import and stored-base 3-way merge.
import type { Mode } from "../core/modes.ts";
import type { Output } from "../core/output.ts";
import { type ModeFlags, switchMode } from "../features/install/install-mode.ts";
import { loadSettings } from "../features/templates/templates-config.ts";
import { openWriteCommand, outroFor, printNoOp } from "./scoped-command.ts";

/** Runs `ownctx mode <mode> [template]` in `cwd` (or user scope when `--scope user` / `-u` is passed). */
export async function mode(cwd: string, to: Mode, flags: ModeFlags, out: Output): Promise<void> {
  const { root: target } = openWriteCommand(cwd, "ownctx mode", flags, out);
  if (
    await switchMode({
      root: target,
      to,
      flags,
      out,
      settings: loadSettings(),
    })
  ) {
    out.outro("Done.");
    return;
  }
  const channel =
    flags.rulesyncInstall === undefined ? "" : ` with --rulesync-install ${flags.rulesyncInstall}`;
  printNoOp(out, `Already in mode ${to}${channel}: nothing to change.`, { diff: flags.diff });
  out.outro(outroFor(false, flags, { applied: "Done.", noop: "Already in that mode." }));
}
