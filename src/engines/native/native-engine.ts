// Adapterless engine for native-format templates: renders files directly at project-root paths in
// pure Liquid with no path allowlists or rulesync execution; trust review lists every non-Markdown
// file as `file`.
import type { Engine } from "../engine.ts";

/** The adapterless native engine for any lowercase harness format `format`. */
export function nativeEngine(format: string): Engine {
  return {
    format,
    sources: "",
    layout: null,
    runsRulesync: false,
    shapeOf: () => undefined,
    trustOf: (path, at) =>
      at.length > 0 || path.toLowerCase().endsWith(".md") ? undefined : "file",
  };
}
