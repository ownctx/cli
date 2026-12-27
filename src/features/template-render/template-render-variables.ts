// A template's variables at render time: the answers checked against them (the one check of a template
// variable's value, from a flag, a question, the detection, or the record), a default rendered where it
// reads the project folder's name, and the computed ones rendered into the render's scope.
import * as v from "valibot";
import { evalLiquid, renderLiquid } from "./template-render-liquid.ts";
import { MANIFEST } from "../../core/schemas/manifest-schema.ts";
import type { OwnctxValues } from "./template-render-provided.ts";
import type { Manifest, Variable } from "../../core/schemas/manifest-schema.ts";
import { FOLDER, isLiquid, VALUE_FLOOR } from "../../core/schemas/variable-schema.ts";
import { DataError, parseData } from "../../core/schemas/schema-validate.ts";
import { CliError } from "../../core/output.ts";

// What the answers are named in an error: the values the CLI gives the render, and the template's own.
const ANSWERS = `${MANIFEST} (the answers)`;
const COMPUTED = `${MANIFEST} (the computed values)`;

/** The checks a value of the template variable `variable` passes, from any entry. */
export function valueSchema(variable: Variable): v.GenericSchema<unknown, unknown> {
  if (variable.type === "number") return v.number();
  if (variable.type === "boolean") return v.boolean();
  const choices = variable.type === "folder" ? undefined : variable.choices;
  const allowed = (value: string): boolean => choices === undefined || choices.includes(value);
  const expected = `expected one of ${String(choices?.join(", "))}`;
  if (variable.type === "list") return v.array(v.pipe(VALUE_FLOOR, v.check(allowed, expected)));
  if (variable.type === "folder") return v.pipe(VALUE_FLOOR, FOLDER);
  const { pattern, patternMessage } = variable;
  return v.pipe(
    VALUE_FLOOR,
    v.check(allowed, expected),
    v.check(
      (value) => pattern === undefined || new RegExp(pattern, "u").test(value),
      `expected ${patternMessage ?? `a value matching ${String(pattern)}`}`,
    ),
  );
}

// A `--var` value as its variable's type reads it: a number, `true` or `false`, a list separated by
// commas; text otherwise. The reason it does not parse, as a string, where it does not.
function typedValue(variable: Variable, text: string): { readonly value: unknown } | string {
  if (variable.type === "number") {
    const value = Number(text);
    return text.trim() === "" || !Number.isFinite(value) ? "expected a number" : { value };
  }
  if (variable.type === "boolean")
    return text === "true" || text === "false"
      ? { value: text === "true" }
      : "expected true or false";
  if (variable.type === "list")
    return {
      value: text
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item !== ""),
    };
  return { value: text };
}

const invalidVar = (name: string, why: string): CliError =>
  new CliError("INVALID_VAR", `--var ${name}: ${why}; nothing was written`, "usage");

function flagValues(
  manifest: Manifest,
  given: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(given).map(([name, text]) => {
      const variable = Object.hasOwn(manifest.variables, name)
        ? manifest.variables[name]
        : undefined;
      if (variable === undefined || typeof text !== "string") return [name, text];
      const typed = typedValue(variable, text);
      if (typeof typed === "string") throw invalidVar(name, typed);
      const result = v.safeParse(valueSchema(variable), typed.value);
      if (!result.success) throw invalidVar(name, result.issues[0].message);
      return [name, typed.value];
    }),
  );
}

/** The `value` of a computed variable: a Liquid template for a string, an expression otherwise. */
export const computed = (variable: Variable): string | undefined =>
  variable.type === "number" || variable.type === "folder" ? undefined : variable.value;

/**
 * The value init proposes for `variable` when nothing else gives one: its default, rendered where it
 * reads the project folder's name, `projectName` (render-provided.ts), the one value ownctx provides
 * before the answers.
 */
export function defaultOf(name: string, variable: Variable, project: string): string | undefined {
  if (variable.type !== "string" && variable.type !== "folder") return undefined;
  const value = variable.default;
  if (value === undefined || !isLiquid(value)) return value;
  return renderLiquid(
    value,
    { ownctx: { project: { name: project } } },
    `${MANIFEST}: variables.${name}.default`,
  );
}

function proposedValue(
  name: string,
  variable: Variable,
  found: string | undefined,
  project: string,
): string | undefined {
  if (found !== undefined && v.is(valueSchema(variable), found)) return found;
  return defaultOf(name, variable, project);
}

export interface VariableSources {
  readonly manifest: Manifest;
  readonly modules: readonly string[];
  /** Values from `--var` or questions; unknown names stay for `checkVariables` to refuse. */
  readonly given?: Readonly<Record<string, unknown>> | undefined;
  /** Recorded values; names no longer in `ownVariables` are dropped. */
  readonly recorded?: Readonly<Record<string, unknown>> | undefined;
  /** Values detected from the project, by variable name. */
  readonly detected: Readonly<Record<string, string>>;
  /** The project folder's name, which a default may read. */
  readonly project: string;
}

/**
 * Resolves the template's own variables for `modules` in precedence order: given, else recorded, else
 * detected (when valid), else default. Recorded names no longer declared by `manifest` are dropped;
 * unknown `given` names are kept for `checkVariables` to refuse.
 */
export function resolveVariables(sources: VariableSources): Record<string, unknown> {
  const { manifest, modules, detected, project } = sources;
  const given = flagValues(manifest, sources.given ?? {});
  const recorded = sources.recorded ?? {};
  const own = ownVariables(manifest, modules);
  const values = own.flatMap(([name, variable]) => {
    const value =
      (Object.hasOwn(given, name) ? given[name] : undefined) ??
      (Object.hasOwn(recorded, name) ? recorded[name] : undefined) ??
      proposedValue(
        name,
        variable,
        Object.hasOwn(detected, name) ? detected[name] : undefined,
        project,
      );
    return value === undefined ? [] : [[name, value] as const];
  });
  const others = Object.entries(given).filter(([name]) => !own.some(([n]) => n === name));
  return Object.fromEntries([...values, ...others]);
}

function installedOf(manifest: Manifest, modules: readonly string[]): readonly string[] {
  const names = Object.keys(manifest.modules);
  const module = v.pipe(
    v.string(),
    v.check((name) => names.includes(name), `expected one of ${names.join(", ") || "none"}`),
  );
  return parseData(v.object({ modules: v.array(module) }), { modules }, ANSWERS).modules;
}

// A computed boolean or list, as its expression evaluates.
const TYPED = {
  boolean: v.boolean("expected an expression that evaluates to a boolean"),
  list: v.array(v.string(), "expected an expression that evaluates to a list of strings"),
} as const;

function computedValue(
  name: string,
  variable: Variable,
  value: string,
  scope: Readonly<Record<string, unknown>>,
): unknown {
  const label = `${MANIFEST}: variables.${name}`;
  if (variable.type !== "boolean" && variable.type !== "list")
    return renderLiquid(value, scope, label);
  const schema = v.object({ [name]: TYPED[variable.type] });
  const typed = parseData(schema, { [name]: evalLiquid(value, scope, label) }, COMPUTED);
  return typed[name];
}

class UnknownModuleError extends DataError {
  readonly code = "UNKNOWN_MODULE";
}

/**
 * Refuses a module name the template's manifest does not declare, naming its modules.
 */
export function checkModules(manifest: Manifest, names: readonly string[]): void {
  const declared = Object.keys(manifest.modules);
  const unknown = names.filter((name) => !declared.includes(name));
  if (unknown.length > 0)
    throw new UnknownModuleError(
      `the template ${manifest.id} has no module ${unknown.join(", ")}: choose among ${declared.join(", ") || "none"}; nothing was written`,
    );
}

type Declared = readonly (readonly [string, Variable])[];

const inScope = (manifest: Manifest, installed: readonly string[]): Declared =>
  Object.entries(manifest.variables).filter(
    ([, variable]) => variable.module === undefined || installed.includes(variable.module),
  );

/**
 * The template's own variables for the modules `installed`: those it declares, a module's only while
 * it is installed, that are not computed.
 */
export const ownVariables = (manifest: Manifest, installed: readonly string[]): Declared =>
  inScope(manifest, installed).filter(([, variable]) => computed(variable) === undefined);

/**
 * `variables`, the values of the template's own variables, checked against the manifest: a name it
 * does not declare refused; a module's variable dropped while the module is not installed.
 */
export function checkVariables(
  manifest: Manifest,
  installed: readonly string[],
  variables: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const own = ownVariables(manifest, installed);
  const outside = (name: string): boolean => {
    const module = Object.hasOwn(manifest.variables, name)
      ? manifest.variables[name]?.module
      : undefined;
    return module !== undefined && !installed.includes(module);
  };
  const given = Object.fromEntries(Object.entries(variables).filter(([name]) => !outside(name)));
  const schema = v.object({
    variables: v.strictObject(
      Object.fromEntries(own.map(([name, variable]) => [name, valueSchema(variable)])),
    ),
  });
  return { ...parseData(schema, { variables: given }, ANSWERS).variables };
}

/** A render's context: the values ownctx provides, and the template's own and computed variables. */
export type RenderContext = Readonly<Record<string, unknown>> & { readonly ownctx: OwnctxValues };

/**
 * The render context the template's files render with: the values ownctx `provided`, under
 * `ownctx`, its modules each one the manifest declares; the template's own `variables`
 * (`checkVariables`); then each computed variable in its order, of its type.
 */
export function renderContextOf(
  manifest: Manifest,
  provided: OwnctxValues,
  variables: Readonly<Record<string, unknown>>,
): RenderContext {
  const installed = installedOf(manifest, provided.modules);
  const context: Record<string, unknown> & RenderContext = {
    ...checkVariables(manifest, installed, variables),
    ownctx: { ...provided, modules: installed },
  };
  for (const [name, variable] of inScope(manifest, installed)) {
    const value = computed(variable);
    if (value !== undefined) context[name] = computedValue(name, variable, value, context);
  }
  return context;
}
