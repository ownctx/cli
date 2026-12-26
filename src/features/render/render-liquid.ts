// LiquidJS wrapper with strict variables/filters and an in-memory `templates` map (MapFS) so
// nothing reads from disk; rethrows LiquidError as DataError naming the template file.
import { Liquid, LiquidError, type Template } from "liquidjs";
import { DataError } from "../../core/schemas/schema-validate.ts";

/** `template` rendered with `scope`; a DataError naming `file` and the line where it fails. */
export type RenderLiquid = (
  template: string,
  scope: Readonly<Record<string, unknown>>,
  file: string,
) => string;

function naming<T>(file: string, run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof LiquidError)
      throw new DataError(`${file}: ${error.message}`, { cause: error });
    throw error;
  }
}

/**
 * A Liquid instance whose `render` and `layout` tags read only `parts`, each named by its path in the
 * template's folder (`{% render "partials/x.md" %}`, `{% layout "layouts/x.md" %}`); a path starting
 * with `./` or `../` is relative to the partial or layout that names it. `render` renders with it.
 */
export function liquidOf(parts: Readonly<Record<string, string>>): {
  readonly liquid: Liquid;
  readonly render: RenderLiquid;
} {
  // With no prototype, a name such as `toString` or `__proto__` finds no template.
  const templates: Record<string, string> = { ...parts };
  Object.setPrototypeOf(templates, null);
  // `root: []` reads nothing should `templates` ever go: with it, liquidjs ignores `root`.
  const liquid = new Liquid({ strictVariables: true, strictFilters: true, root: [], templates });
  const render: RenderLiquid = (template, scope, file) =>
    naming(file, () => String(liquid.parseAndRenderSync(template, scope)));
  return { liquid, render };
}

const manifestEngine = liquidOf({});

/** The instance for the manifest's own Liquid (`when`, `value`), which reads no partial or layout. */
export const { liquid } = manifestEngine;

/** Renders the manifest's own Liquid. */
export const renderLiquid: RenderLiquid = manifestEngine.render;

/** The Liquid `expression` (a computed value of type boolean or list) evaluated with `scope`. */
export const evalLiquid = (
  expression: string,
  scope: Readonly<Record<string, unknown>>,
  file: string,
): unknown => naming(file, (): unknown => liquid.evalValueSync(expression, scope));

/** `text` parsed, its `render` and `layout` tags not followed; a DataError naming `file` otherwise. */
export const parseLiquid = (text: string, file: string): Template[] =>
  naming(file, () => liquid.parse(text));
