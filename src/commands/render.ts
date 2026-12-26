// `ownctx render <template> --out <dir>`: renders a template's files in its own format into an
// empty folder without creating `.ownctx/` metadata or running Rulesync.
import { okDocument, type Output } from "../core/output.ts";
import { type PreviewFlags, previewTemplate } from "../features/preview/preview.ts";
import { userSettings } from "../features/templates/templates-config.ts";
import { type ScopeFlags, scopeFlagOf } from "./scoped-command.ts";

/** Flags accepted by `ownctx render <template> --out <dir>`. */
export interface RenderCommandFlags extends PreviewFlags, ScopeFlags {}

/** Runs `ownctx render <template> --out <dir>` in `cwd`. */
export async function renderCommand(
  cwd: string,
  template: string,
  flags: RenderCommandFlags,
  out: Output,
): Promise<void> {
  const scope = scopeFlagOf(flags);
  const settings = userSettings();
  if (settings.warnings.length > 0) out.warn(settings.warnings);
  const written = await previewTemplate({
    root: cwd,
    source: template,
    flags: { ...flags, scope },
    out,
    settings,
  });
  out.wrote(written);
  const changes = written.map((path) => ({ kind: "create" as const, path }));
  out.print(okDocument(out, { applied: true, changes, postWriteCommands: [], written }));
  out.say(written.join("\n"));
}
