// In-memory dry-render checks across declared scopes and module combinations for `ownctx validate`,
// synthesizing sample variable values and detecting runtime output path collisions.
import * as v from "valibot";
import { type FileEntry, MANIFEST, type Manifest } from "../../core/schemas/manifest-schema.ts";
import { type TargetScope } from "../../core/schemas/record-schema.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";
import type { Engine } from "../../engines/engine.ts";
import { engineFor } from "../../engines/engines.ts";
import { render, renderModuleSetups, renderSetup } from "../template-render/template-render.ts";
import {
  groupCollisions,
  hasCompatibleMerge,
} from "../template-render/template-render-check-collisions.ts";
import type { TemplateDiagnostic } from "../template-render/template-render-check.ts";
import type { TemplateFile } from "../template-render/template-render-files.ts";
import {
  ownVariables,
  resolveVariables,
  valueSchema,
} from "../template-render/template-render-variables.ts";

const SAMPLE_PROJECT = "sample-project";
const SAMPLE_STRINGS = [
  "sample",
  "project",
  "a",
  "A",
  "1",
  "0",
  "foo-bar",
  "foo_bar",
  "v1.0.0",
  "1.0.0",
  "",
] as const;

type VariableValue = Answers["variables"][string];
type VariableDef = Manifest["variables"][string];

interface DryRenderContext {
  readonly templateDir: string;
  readonly manifest: Manifest;
  readonly engine: Engine;
  readonly entriesById: ReadonlyMap<string, readonly FileEntry[]>;
  readonly seenErrors: Set<string>;
  readonly seenCollisions: Set<string>;
  readonly warnedVars: Set<string>;
}

function scopesFor(manifest: Manifest): readonly TargetScope[] {
  return manifest.scope === "both" ? ["project", "user"] : [manifest.scope];
}

function isVariableValue(value: unknown): value is VariableValue {
  return (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    (Array.isArray(value) && value.every((item) => typeof item === "string"))
  );
}

function sampleVariableValue(variable: VariableDef): VariableValue | undefined {
  if (variable.type === "number") return 1;
  if (variable.type === "boolean") return true;
  if (variable.type === "folder") return "sample";
  if (variable.type === "list") return [variable.choices?.[0] ?? "sample"];
  const firstChoice = variable.choices?.[0];
  if (firstChoice !== undefined) return firstChoice;
  const schema = valueSchema(variable);
  return SAMPLE_STRINGS.find((candidate) => v.is(schema, candidate));
}

function sampleVariablesFor(
  manifest: Manifest,
  modules: readonly string[],
): { readonly variables: Answers["variables"]; readonly unmatched?: string } {
  const resolved = resolveVariables({
    manifest,
    modules,
    detected: {},
    project: SAMPLE_PROJECT,
  });
  const variables: Record<string, VariableValue> = {};
  for (const [name, value] of Object.entries(resolved)) {
    if (isVariableValue(value)) variables[name] = value;
  }
  for (const [name, variable] of ownVariables(manifest, modules)) {
    if (Object.hasOwn(variables, name)) continue;
    const sample = sampleVariableValue(variable);
    if (sample === undefined) return { variables, unmatched: name };
    variables[name] = sample;
  }
  return { variables };
}

function dryRenderAnswers(
  manifest: Manifest,
  scope: TargetScope,
  modules: readonly string[],
  variables: Answers["variables"],
): Answers {
  if (engineFor(manifest.format).runsRulesync) {
    return {
      mode: "rulesync",
      channel: scope === "user" ? "global" : "repo",
      generated: "ignore",
      harnesses: ["agentsmd"],
      modules,
      variables,
    };
  }
  return {
    mode: "native",
    harnesses: [manifest.format],
    modules,
    variables,
  };
}

function fileFromError(message: string, manifest: Manifest): string {
  const colon = message.indexOf(":");
  if (colon <= 0) return MANIFEST;
  const prefix = message.slice(0, colon).trim();
  if (
    prefix === MANIFEST ||
    prefix.startsWith("files/") ||
    prefix.startsWith("partials/") ||
    prefix.startsWith("layouts/") ||
    prefix === manifest.setup ||
    Object.values(manifest.modules).some((mod) => mod.setup === prefix)
  )
    return prefix;
  return MANIFEST;
}

function checkDynamicCollisions(
  rendered: readonly { readonly id: string; readonly path: string }[],
  entriesById: ReadonlyMap<string, readonly FileEntry[]>,
  seenCollisions: Set<string>,
): TemplateDiagnostic[] {
  return groupCollisions({
    items: rendered,
    seen: seenCollisions,
    isCompatible: (a, b) => {
      const firstEntries = entriesById.get(a.id) ?? [];
      const secondEntries = entriesById.get(b.id) ?? [];
      return firstEntries.some((entryA) =>
        secondEntries.some((entryB) => hasCompatibleMerge(entryA, entryB)),
      );
    },
  });
}

function runDryRenderCombo(
  ctx: DryRenderContext,
  scope: TargetScope,
  modules: readonly string[],
): TemplateDiagnostic[] {
  const sample = sampleVariablesFor(ctx.manifest, modules);
  if (sample.unmatched !== undefined) {
    if (ctx.warnedVars.has(sample.unmatched)) return [];
    ctx.warnedVars.add(sample.unmatched);
    return [
      {
        severity: "warning",
        code: "DRY_RENDER_SKIPPED",
        file: MANIFEST,
        message: `${MANIFEST}: variables.${sample.unmatched}: no default or choices to synthesize a sample value matching its pattern; dry-render skipped for combinations requiring it`,
        remediation: `Add a "default" or "choices" for "${sample.unmatched}" in ${MANIFEST} so dry-render can exercise it automatically.`,
      },
    ];
  }
  const answers = dryRenderAnswers(ctx.manifest, scope, modules, sample.variables);
  const renderOptions = {
    answers,
    scope,
    ...(ctx.engine.layout === null ? {} : { layout: ctx.engine.layout }),
    templateDir: ctx.templateDir,
  };
  try {
    const rendered = render(renderOptions);
    const collisions = checkDynamicCollisions(rendered, ctx.entriesById, ctx.seenCollisions);
    if (ctx.manifest.setup !== undefined) renderSetup(renderOptions);
    if (modules.length > 0) renderModuleSetups(renderOptions, modules);
    return collisions;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    if (ctx.seenErrors.has(detail)) return [];
    ctx.seenErrors.add(detail);
    return [
      {
        severity: "error",
        code: "DRY_RENDER_ERROR",
        file: fileFromError(detail, ctx.manifest),
        message: `dry-render (${scope}, modules: ${modules.join(",") || "none"}): ${detail}`,
        remediation: "Fix the template render error and re-run ownctx validate.",
      },
    ];
  }
}

/** Dry-renders `manifest` in memory across its declared scopes and module combinations. */
export function dryRenderChecks(
  templateDir: string,
  manifest: Manifest,
  files: readonly TemplateFile[],
): TemplateDiagnostic[] {
  const entriesById = new Map<string, FileEntry[]>();
  for (const file of files) {
    const list = entriesById.get(file.id) ?? [];
    list.push(file.entry);
    entriesById.set(file.id, list);
  }
  const ctx: DryRenderContext = {
    templateDir,
    manifest,
    engine: engineFor(manifest.format),
    entriesById,
    seenErrors: new Set(),
    seenCollisions: new Set(),
    warnedVars: new Set(),
  };
  const allModules = Object.keys(manifest.modules);
  const moduleSets: readonly (readonly string[])[] =
    allModules.length === 0 ? [[]] : [[], allModules];
  const diagnostics: TemplateDiagnostic[] = [];
  for (const scope of scopesFor(manifest)) {
    for (const modules of moduleSets) {
      diagnostics.push(...runDryRenderCombo(ctx, scope, modules));
    }
  }
  return diagnostics;
}
