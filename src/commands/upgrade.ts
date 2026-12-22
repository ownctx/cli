// `ownctx upgrade [templates...]`: reconciles one, several, or all installed templates against
// their stored `.ownctx/bases/<id>.json` bases with per-template atomic updates and conflict staging.
import pkg from "../../package.json" with { type: "json" };
import type { Output } from "../core/output.ts";
import { runUpgrade, type UpgradeFlags } from "../features/reconcile/reconcile-upgrade.ts";
import { checkMultiTemplateFlags } from "./program-flags.ts";
import { openWriteCommand, outroFor } from "./scoped-command.ts";

/** Runs `ownctx upgrade [templates...]` in `cwd` (or the user-scope directory when `--scope user` / `-u` is passed). */
export async function upgrade(
  cwd: string,
  templates: readonly string[],
  flags: UpgradeFlags,
  out: Output,
): Promise<void> {
  checkMultiTemplateFlags(templates, { to: flags.to, var: flags.var });
  const { root: target } = openWriteCommand(cwd, "ownctx upgrade", flags, out);
  const from = await runUpgrade(
    target,
    templates.length > 0 ? { ...flags, templates } : flags,
    out,
  );
  if (from === null) {
    out.outro(outroFor(false, flags, { applied: "Done.", noop: "Already up to date." }));
    return;
  }
  out.say(`Upgraded from ownctx ${from} to ${pkg.version}.`);
  out.outro("Done.");
}
