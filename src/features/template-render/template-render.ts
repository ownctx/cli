// Renders a template's files, setup prompts, and entry-level JSON merge shapes through LiquidJS
// under the format engine's output root using `ownctx` values and declared template variables.
import type { Shape } from "../../core/entries.ts";
import { checkPathInside } from "../../core/files.ts";
import { mergeShape } from "../../core/schemas/file-entry-schema.ts";
import { MANIFEST, type Manifest } from "../../core/schemas/manifest-schema.ts";
import { type TargetScope } from "../../core/schemas/record-schema.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";
import { DataError } from "../../core/schemas/schema-validate.ts";
import { byCodePoint, lf } from "../../core/text.ts";
import type { Engine, Layout } from "../../engines/engine.ts";
import { engineFor } from "../../engines/engines.ts";
import { checkTemplate } from "./template-render-check.ts";
import { type FileSource, renderFile } from "./template-render-file.ts";
import {
  holdsIn,
  readModuleSetups,
  readSetup,
  selectedFiles,
  templateFiles,
  templateParts,
  templateText,
} from "./template-render-files.ts";
import { liquidOf, renderLiquid } from "./template-render-liquid.ts";
import { readManifest } from "./template-render-manifest.ts";
import { ownctxValues } from "./template-render-provided.ts";
import { type RenderContext, renderContextOf } from "./template-render-variables.ts";

export interface RenderOptions {
  readonly answers: Answers;
  /** Active target scope exposed as `ownctx.scope`; defaults to `"project"`. */
  readonly scope?: TargetScope | undefined;
  /** Mode native's layout for a `rulesync`-format template; unused for native-format templates. */
  readonly layout?: Layout;
  /** The template's folder. */
  readonly templateDir: string;
}

export interface RenderedFile {
  /** The path under the template's `files/`, `{{prefix}}` kept, so a prefix change still pairs a file across renders. */
  readonly id: string;
  /** The module its entry names; undefined for a file every render or its entry's `when` selects. */
  readonly module: string | undefined;
  readonly path: string;
  readonly content: string;
}

/** The manifest of the template in `templateDir`. */
export const templateManifest = (templateDir: string): Manifest => readManifest(templateDir);

function requireLayout(engine: Engine, answers: Answers, layout: Layout | undefined): void {
  if (engine.runsRulesync && answers.mode === "native" && layout === undefined)
    throw new Error(
      "mode native renders with the harness's own layout, which only mode native reads",
    );
}

interface PreparedRender {
  readonly templateDir: string;
  readonly manifest: Manifest;
  readonly engine: Engine;
  readonly context: () => RenderContext;
}

function prepareRender(options: RenderOptions): PreparedRender {
  const { answers, scope: targetScope = "project", layout, templateDir } = options;
  const manifest = readManifest(templateDir);
  const engine = engineFor(manifest.format);
  requireLayout(engine, answers, layout);
  return {
    templateDir,
    manifest,
    engine,
    context: () =>
      renderContextOf(
        manifest,
        ownctxValues(manifest.format, answers, { layout, scope: targetScope }),
        answers.variables,
      ),
  };
}

/** Every file of the template for `answers`, each under its engine's sources, sorted by path. */
export function render(options: RenderOptions): RenderedFile[] {
  const prepared = prepareRender(options);
  const { templateDir, manifest } = prepared;
  const files = templateFiles(templateDir, manifest);
  const parts = templateParts(templateDir);
  checkTemplate({
    manifest,
    files: files.map((file) => ({ ...file, text: lf(templateText(templateDir, file.id)) })),
    parts,
    setup: readSetup(templateDir, manifest),
    moduleSetups: readModuleSetups(templateDir, manifest),
  });
  const context = prepared.context();
  const source: FileSource = {
    dir: templateDir,
    manifest,
    render: liquidOf(parts).render,
  };
  return selectedFiles(manifest, files, context)
    .map((file): RenderedFile => {
      const { path, content } = renderFile(source, file, context);
      return { id: file.id, module: file.entry.module, path, content };
    })
    .toSorted((a, b) => byCodePoint(a.path, b.path));
}

/**
 * Renders the template's optional `manifest.setup` prompt with `answers`, returning null when the
 * manifest declares none. Kept separate from `render()` so `.ownctx/setup/<id>/setup.md` never
 * enters `.ownctx/bases/<id>.json` or `--trust`.
 */
export function renderSetup(options: RenderOptions): string | null {
  const prepared = prepareRender(options);
  const { templateDir, manifest } = prepared;
  if (manifest.setup === undefined) return null;
  const parts = templateParts(templateDir);
  const text = readSetup(templateDir, manifest);
  const moduleSetups = readModuleSetups(templateDir, manifest);
  checkTemplate({ manifest, files: [], parts, setup: text, moduleSetups });
  if (text === undefined) return null;
  return liquidOf(parts).render(text, prepared.context(), manifest.setup);
}

/**
 * Renders optional `modules.<name>.setup` prompts for `modules` with `answers`, keyed by module
 * name (omitting modules that declare no `setup`). Kept separate from `render()` so
 * `.ownctx/setup/<id>/<module>.md` never enters `.ownctx/bases/<id>.json` or `--trust`.
 */
export function renderModuleSetups(
  options: RenderOptions,
  modules: readonly string[],
): ReadonlyMap<string, string> {
  const prepared = prepareRender(options);
  const { templateDir, manifest } = prepared;
  const requested = modules.filter((name) => manifest.modules[name]?.setup !== undefined);
  if (requested.length === 0) return new Map();
  const parts = templateParts(templateDir);
  const setup = readSetup(templateDir, manifest);
  const moduleSetups = readModuleSetups(templateDir, manifest);
  checkTemplate({ manifest, files: [], parts, setup, moduleSetups });
  const context = prepared.context();
  const engine = liquidOf(parts);
  const rendered = new Map<string, string>();
  for (const name of requested) {
    const path = manifest.modules[name]?.setup;
    const text = moduleSetups[name];
    if (path !== undefined && text !== undefined)
      rendered.set(name, engine.render(text, context, path));
  }
  return rendered;
}

/**
 * Entry-level JSON merge shapes declared via `merge` across all `manifest.files[]` entries, keyed
 * by rendered target-relative path (`${engine.sources}${rendered}`). Uses `render`'s exact
 * `context` and covers both active and inactive entries (skipping inactive entries whose templated
 * path references a dropped module variable) so removing a module still reconciles its merged file
 * entry by entry.
 */
export function mergeShapes(options: RenderOptions): ReadonlyMap<string, Shape> {
  const prepared = prepareRender(options);
  const { manifest, engine } = prepared;
  const context = prepared.context();
  const shapes = new Map<string, Shape>();
  for (const [i, entry] of manifest.files.entries()) {
    if (entry.merge === undefined) continue;
    const label = `${MANIFEST}: files.${String(i)}`;
    const active = holdsIn(entry, context, `${label}.when`);
    let rendered: string;
    try {
      rendered = renderLiquid(entry.path ?? entry.source, context, label);
    } catch (error) {
      if (!active && error instanceof DataError) continue;
      throw error;
    }
    checkPathInside(
      rendered,
      `${label} renders ${rendered}, which leaves the folder it renders into`,
    );
    const fullPath = `${engine.sources}${rendered}`;
    if (!shapes.has(fullPath) || active) shapes.set(fullPath, mergeShape(entry.merge));
  }
  return shapes;
}
