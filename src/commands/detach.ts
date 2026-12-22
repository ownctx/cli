// `ownctx detach [templates...]`: removes `ownctx` tracking metadata for one, several, or all
// installed templates while preserving all rendered context files and `.ownctx/templates/`.
import type { Output } from "../core/output.ts";
import { type DetachFlags, detachProject } from "../features/detach/detach-project.ts";
import { openWriteCommand, outroFor } from "./scoped-command.ts";

/** Runs `ownctx detach [templates...]` in `cwd` (or the user-scope directory when `--scope user` / `-u` is passed). */
export async function detach(
  cwd: string,
  templates: readonly string[],
  flags: DetachFlags,
  out: Output,
): Promise<void> {
  const { root: target } = openWriteCommand(cwd, "ownctx detach", flags, out);
  const result = await detachProject(
    target,
    templates.length > 0 ? { ...flags, templates } : flags,
    out,
  );
  out.outro(
    outroFor(result.applied, flags, {
      applied: "Detached.",
      dryRun: "Dry run — nothing was deleted.",
      noop: "Nothing to detach.",
    }),
  );
}
