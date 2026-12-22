// `ownctx uninstall [templates...]`: removes one, several, or all installed templates, reverse-merging
// shared JSON/JSONC and preserving locally modified template files by default unless `--discard-edits`
// or `--force` is passed.
import type { Output } from "../core/output.ts";
import { type UninstallFlags, uninstallProject } from "../features/uninstall/uninstall-project.ts";
import { openWriteCommand, outroFor } from "./scoped-command.ts";

/** Runs `ownctx uninstall [templates...]` in `cwd` (or the user-scope directory when `--scope user` / `-u` is passed). */
export async function uninstall(
  cwd: string,
  templates: readonly string[],
  flags: UninstallFlags,
  out: Output,
): Promise<void> {
  const { root: target } = openWriteCommand(cwd, "ownctx uninstall", flags, out);
  const applied = await uninstallProject(
    target,
    templates.length > 0 ? { ...flags, templates } : flags,
    out,
  );
  out.outro(
    outroFor(applied, flags, {
      applied: "Uninstalled.",
      dryRun: "Dry run — nothing was deleted.",
      noop: "Nothing to uninstall.",
    }),
  );
}
