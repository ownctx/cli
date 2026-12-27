// One template file rendered in pure Liquid: its path through Liquid, checked for containment under
// its engine's output root, and its entire text (including any front matter) rendered directly
// through Liquid.
import { checkPathInside } from "../../core/files.ts";
import { MANIFEST, type Manifest } from "../../core/schemas/manifest-schema.ts";
import { lf } from "../../core/text.ts";
import { engineFor } from "../../engines/engines.ts";
import type { RenderLiquid } from "./template-render-liquid.ts";
import { fileLabel, type TemplateFile, templateText } from "./template-render-files.ts";

type RenderContext = Readonly<Record<string, unknown>>;

/**
 * The template being rendered: its folder, its manifest, and the render that reads its partials and
 * layouts.
 */
export interface FileSource {
  readonly dir: string;
  readonly manifest: Manifest;
  readonly render: RenderLiquid;
}

// A variable's value can carry a `..` segment into the path: refused before any output is returned.
function checkPath(rendered: string, where: string): void {
  checkPathInside(
    rendered,
    `${where} renders ${rendered}, which leaves the folder it renders into`,
  );
}

/**
 * The template file `file` rendered with `scope`: its project-relative path and pure-Liquid
 * content; refused if the rendered path escapes the folder it renders into.
 */
export function renderFile(
  source: FileSource,
  file: TemplateFile,
  scope: RenderContext,
): { readonly path: string; readonly content: string } {
  const { id, path, entry } = file;
  const engine = engineFor(source.manifest.format);
  const label = fileLabel(id);
  const liquid = (template: string): string => source.render(template, scope, label);
  const rendered = liquid(path);
  const where = `${MANIFEST}: files.${String(source.manifest.files.indexOf(entry))}: ${label}`;
  checkPath(rendered, where);
  const text = lf(templateText(source.dir, id));
  const content = liquid(text);
  return { path: `${engine.sources}${rendered}`, content };
}
