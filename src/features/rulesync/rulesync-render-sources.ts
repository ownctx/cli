// A template's `.rulesync/` sources, whatever its format: a rulesync template's render as it is;
// a template in a harness's own format rendered as that harness's files, then imported by rulesync
// into sources (rulesync-convert.ts), which take a rulesync template's path from there on.
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";
import type { Layout } from "../../engines/engine.ts";
import { engineFor } from "../../engines/engines.ts";
import { importedSources } from "../../engines/rulesync/rulesync-convert.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import { render, type RenderedFile, templateManifest } from "../template-render/template-render.ts";

/**
 * The `.rulesync/` sources of the template in `templateDir` for `answers`,
 * the skills' paths from `layout`; a harness template's imported by `rulesync` via `importTarget` (or
 * `manifest.format` when already a Rulesync target), each file its own id.
 */
export async function templateSources(
  answers: Answers,
  rulesync: Rulesync,
  options: {
    readonly layout?: Layout;
    readonly templateDir: string;
    readonly importTarget?: string | undefined;
    readonly scope?: TargetScope | undefined;
  },
): Promise<RenderedFile[]> {
  const { layout, templateDir, importTarget, scope } = options;
  const base = { answers, templateDir, ...(scope === undefined ? {} : { scope }) };
  const { format } = templateManifest(templateDir);
  if (engineFor(format).runsRulesync)
    return render({ ...base, ...(layout === undefined ? {} : { layout }) });
  const files = render(base);
  const target = importTarget ?? format;
  const sources = await importedSources(files, target, rulesync);
  return Object.entries(sources).map(([path, content]) => ({
    id: path,
    module: undefined,
    path,
    content,
  }));
}
