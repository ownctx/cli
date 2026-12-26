// Static Liquid validation before rendering: syntax, undefined globals (rejecting
// `ownctx.layout.*` on native templates), unused variable warnings, and path collisions.
// Partials/layouts are syntax-checked only because callers pass their arguments at render time.
import { MANIFEST, type Manifest } from "../../core/schemas/manifest-schema.ts";
import { DataError } from "../../core/schemas/schema-validate.ts";
import { isLiquid } from "../../core/schemas/variable-schema.ts";
import { engineFor } from "../../engines/engines.ts";
import { detectPathCollisions } from "./template-render-check-collisions.ts";
import { fileLabel, type TemplateFile, whenTemplate } from "./template-render-files.ts";
import { liquid, parseLiquid } from "./template-render-liquid.ts";
import { ownctxKeys } from "./template-render-provided.ts";
import { computed } from "./template-render-variables.ts";

interface CheckedFile extends TemplateFile {
  readonly text: string;
}

export interface CheckInput {
  readonly manifest: Manifest;
  readonly files: readonly CheckedFile[];
  /** The partials and layouts, each by its path in the template's folder. */
  readonly parts: Readonly<Record<string, string>>;
  /** The optional `manifest.setup` prompt text, when declared. */
  readonly setup?: string | undefined;
  /** Optional `modules.<name>.setup` prompt texts by module name, when declared. */
  readonly moduleSetups?: Readonly<Record<string, string | undefined>> | undefined;
}

/** Severity level for structured template diagnostics. */
export type CheckSeverity = "error" | "warning";

/** A structured diagnostic produced by static template analysis or dry-render validation. */
export interface TemplateDiagnostic {
  readonly severity: CheckSeverity;
  readonly code: string;
  readonly file?: string | undefined;
  readonly message: string;
  readonly remediation?: string | undefined;
}

interface CheckSource {
  readonly label: string;
  readonly file: string;
  readonly text: string;
  /** Characters wrapped before the field on its first line (e.g. `when` inside `{% if ... %}`). */
  readonly shift: number;
  /** A variable's default renders before answers, with `ownctx.project.name` as its one value. */
  readonly isDefault?: boolean;
}

interface UndefinedVar {
  readonly variable: string;
  readonly message: string;
  readonly remediation: string;
}

interface SourceAnalysis {
  readonly syntaxError?: string;
  readonly undefinedVars: readonly UndefinedVar[];
  readonly referenced: ReadonlySet<string>;
  readonly usesRootRule: boolean;
}

const OWNCTX = "ownctx";
const PROJECT_NAME = "project.name";
const ROOT_RULE = "layout.rootRule";
const WHEN_SHIFT = whenTemplate("\0").indexOf("\0");
const EXPRESSION = (expression: string): string => `{{ ${expression} }}`;
const EXPRESSION_SHIFT = EXPRESSION("\0").indexOf("\0");

const placeOf = (source: CheckSource, row: number, col: number): string =>
  `line:${String(row)}, col:${String(row === 1 ? col - source.shift : col)}`;

function keysOf(segments: readonly unknown[]): string[] {
  const end = segments.findIndex((segment) => typeof segment !== "string");
  return segments.slice(0, end === -1 ? undefined : end).filter((s) => typeof s === "string");
}

function unknownOwnctx(
  keys: readonly string[],
  allowed: Readonly<Record<string, unknown>>,
): string | undefined {
  let node: unknown = allowed;
  for (const [i, key] of keys.entries()) {
    if (node === null) return undefined;
    if (typeof node !== "object" || !Object.hasOwn(node, key))
      return [OWNCTX, ...keys.slice(0, i + 1)].join(".");
    node = Object.entries(node).find(([name]) => name === key)?.[1];
  }
  return undefined;
}

function sourcesOf(
  manifest: Manifest,
  files: readonly CheckedFile[],
  setup: string | undefined,
  moduleSetups: Readonly<Record<string, string | undefined>> | undefined,
): CheckSource[] {
  return [
    ...files.flatMap((file) => {
      const label = fileLabel(file.id);
      return [
        { label, file: label, text: file.text, shift: 0 },
        { label: `${label} (path)`, file: label, text: file.path, shift: 0 },
      ];
    }),
    ...(manifest.setup === undefined || setup === undefined
      ? []
      : [{ label: manifest.setup, file: manifest.setup, text: setup, shift: 0 }]),
    ...Object.entries(manifest.modules).flatMap(([name, entry]) => {
      const text = moduleSetups?.[name];
      return entry.setup === undefined || text === undefined
        ? []
        : [{ label: entry.setup, file: entry.setup, text, shift: 0 }];
    }),
    ...manifest.files.flatMap(({ when }, i) =>
      when === undefined
        ? []
        : [
            {
              label: `${MANIFEST}: files.${String(i)}.when`,
              file: MANIFEST,
              text: whenTemplate(when),
              shift: WHEN_SHIFT,
            },
          ],
    ),
    ...Object.entries(manifest.variables).flatMap(([name, variable]) => {
      const value = computed(variable);
      if (value === undefined) return [];
      const label = `${MANIFEST}: variables.${name}.value`;
      return variable.type === "string"
        ? [{ label, file: MANIFEST, text: value, shift: 0 }]
        : [{ label, file: MANIFEST, text: EXPRESSION(value), shift: EXPRESSION_SHIFT }];
    }),
    ...Object.entries(manifest.variables).flatMap(([name, variable]) => {
      const value =
        variable.type === "string" || variable.type === "folder" ? variable.default : undefined;
      if (value === undefined || !isLiquid(value)) return [];
      return [
        {
          label: `${MANIFEST}: variables.${name}.default`,
          file: MANIFEST,
          text: value,
          shift: 0,
          isDefault: true,
        },
      ];
    }),
  ];
}

function checkVariableRef(
  source: CheckSource,
  ref: Readonly<{ name: string; keys: readonly string[]; place: string }>,
  declared: ReadonlySet<string>,
  allowedOwnctx: Readonly<Record<string, unknown>>,
): UndefinedVar | undefined {
  const { name, keys, place } = ref;
  if (source.isDefault === true) {
    if (name === OWNCTX && keys.join(".") === PROJECT_NAME) return undefined;
    const full = [name, ...keys].join(".");
    return {
      variable: full,
      message: `${source.label}: undefined variable: ${full}, ${place}`,
      remediation: "Variable defaults may only reference ownctx.project.name.",
    };
  }
  if (!declared.has(name)) {
    return {
      variable: name,
      message: `${source.label}: undefined variable: ${name}, ${place}`,
      remediation: `Declare "${name}" under variables in ${MANIFEST} or fix the variable name.`,
    };
  }
  const unknown = name === OWNCTX ? unknownOwnctx(keys, allowedOwnctx) : undefined;
  if (unknown === undefined) return undefined;
  return {
    variable: unknown,
    message: `${source.label}: undefined variable: ${unknown}, ${place}`,
    remediation:
      "Use a supported ownctx.* property for this template format (run ownctx docs authoring).",
  };
}

function analyzeSource(
  source: CheckSource,
  declared: ReadonlySet<string>,
  allowedOwnctx: Readonly<Record<string, unknown>>,
): SourceAnalysis {
  let parsed: ReturnType<typeof parseLiquid>;
  try {
    parsed = parseLiquid(source.text, source.label);
  } catch (error) {
    if (error instanceof DataError) {
      return {
        syntaxError: error.message,
        undefinedVars: [],
        referenced: new Set(),
        usesRootRule: false,
      };
    }
    throw error;
  }
  const { globals } = liquid.analyzeSync(parsed, { partials: false });
  const referenced = new Set<string>();
  const undefinedVars: UndefinedVar[] = [];
  let usesRootRule = false;

  for (const [name, variables] of Object.entries(globals)) {
    if (source.isDefault !== true) referenced.add(name);
    for (const { segments, location } of variables) {
      const keys = keysOf(segments).slice(1);
      if (name === OWNCTX && keys.join(".") === ROOT_RULE) usesRootRule = true;
      const place = placeOf(source, location.row, location.col);
      const issue = checkVariableRef(source, { name, keys, place }, declared, allowedOwnctx);
      if (issue !== undefined) undefinedVars.push(issue);
    }
  }
  return { undefinedVars, referenced, usesRootRule };
}

const missingSetupIssue = (field: string, path: string): TemplateDiagnostic => ({
  severity: "error",
  code: "MISSING_SETUP_FILE",
  file: MANIFEST,
  message: `${MANIFEST}: ${field}: file not found: ${path}`,
  remediation: `Create ${path} or remove ${field} from ${MANIFEST}.`,
});

function missingSetupIssues(
  manifest: Manifest,
  setup: string | undefined,
  moduleSetups: Readonly<Record<string, string | undefined>> | undefined,
): TemplateDiagnostic[] {
  const issues: TemplateDiagnostic[] = [];
  if (manifest.setup !== undefined && setup === undefined)
    issues.push(missingSetupIssue("setup", manifest.setup));
  for (const [name, entry] of Object.entries(manifest.modules)) {
    if (entry.setup !== undefined && moduleSetups?.[name] === undefined)
      issues.push(missingSetupIssue(`modules.${name}.setup`, entry.setup));
  }
  return issues;
}

function referencesRootRule(
  variables: readonly { readonly segments: readonly unknown[] }[],
): boolean {
  return variables.some(({ segments }) => keysOf(segments).slice(1).join(".") === ROOT_RULE);
}

function analyzePart(
  label: string,
  text: string,
  referenced: Set<string>,
): { readonly issue?: TemplateDiagnostic; readonly usesRootRule: boolean } {
  let parsed: ReturnType<typeof parseLiquid>;
  try {
    parsed = parseLiquid(text, label);
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return {
      issue: {
        severity: "error",
        code: "LIQUID_SYNTAX",
        file: label,
        message: error.message,
        remediation: "Fix the Liquid syntax error in this partial or layout.",
      },
      usesRootRule: false,
    };
  }
  const { globals } = liquid.analyzeSync(parsed, { partials: false });
  let usesRootRule = false;
  for (const [name, variables] of Object.entries(globals)) {
    referenced.add(name);
    if (name === OWNCTX && referencesRootRule(variables)) usesRootRule = true;
  }
  return { usesRootRule };
}

function analyzeParts(parts: Readonly<Record<string, string>>): {
  readonly issues: TemplateDiagnostic[];
  readonly referenced: Set<string>;
  readonly usesRootRule: boolean;
} {
  const issues: TemplateDiagnostic[] = [];
  const referenced = new Set<string>();
  let usesRootRule = false;
  for (const [label, text] of Object.entries(parts)) {
    const result = analyzePart(label, text, referenced);
    if (result.issue !== undefined) issues.push(result.issue);
    if (result.usesRootRule) usesRootRule = true;
  }
  return { issues, referenced, usesRootRule };
}

function unusedVariableIssues(
  manifest: Manifest,
  referenced: ReadonlySet<string>,
  usesRootRule: boolean,
): TemplateDiagnostic[] {
  const issues: TemplateDiagnostic[] = [];
  for (const name of Object.keys(manifest.variables)) {
    // `ownctx.layout.rootRule` implicitly reads `prefix` via layoutValues when present.
    if (referenced.has(name) || (name === "prefix" && usesRootRule)) continue;
    issues.push({
      severity: "warning",
      code: "UNUSED_VARIABLE",
      file: MANIFEST,
      message: `${MANIFEST}: variables.${name}: declared variable "${name}" is never referenced`,
      remediation: `Reference {{ ${name} }} in a template file or expression, or remove "${name}" from ${MANIFEST}.`,
    });
  }
  return issues;
}

/**
 * Collects all static template issues without throwing on the first error: missing setup files,
 * Liquid syntax errors across files/parts/manifest expressions, undeclared variables (including
 * `ownctx.layout.*` on native templates), unused declared variables (warning), and internal output
 * path collisions.
 */
export function collectTemplateIssues({
  manifest,
  files,
  parts,
  setup,
  moduleSetups,
}: CheckInput): TemplateDiagnostic[] {
  const issues: TemplateDiagnostic[] = [...missingSetupIssues(manifest, setup, moduleSetups)];
  const allowedOwnctx = ownctxKeys(engineFor(manifest.format).runsRulesync);
  const declared = new Set([...Object.keys(manifest.variables), OWNCTX]);
  const partResult = analyzeParts(parts);
  issues.push(...partResult.issues);
  const { referenced } = partResult;
  let { usesRootRule } = partResult;

  const seenUndefined = new Set<string>();
  for (const source of sourcesOf(manifest, files, setup, moduleSetups)) {
    const analysis = analyzeSource(source, declared, allowedOwnctx);
    if (analysis.syntaxError !== undefined) {
      issues.push({
        severity: "error",
        code: "LIQUID_SYNTAX",
        file: source.file,
        message: analysis.syntaxError,
        remediation: "Fix the Liquid syntax error.",
      });
      continue;
    }
    for (const name of analysis.referenced) referenced.add(name);
    if (analysis.usesRootRule) usesRootRule = true;
    for (const item of analysis.undefinedVars) {
      if (seenUndefined.has(item.message)) continue;
      seenUndefined.add(item.message);
      issues.push({
        severity: "error",
        code: "UNDECLARED_VARIABLE",
        file: source.file,
        message: item.message,
        remediation: item.remediation,
      });
    }
  }

  issues.push(...unusedVariableIssues(manifest, referenced, usesRootRule));
  issues.push(...detectPathCollisions(files));
  return issues;
}

/**
 * Validates Liquid syntax across all template sources and parts, and refuses any global variable
 * not declared by `manifest` or provided under `ownctx` (including `ownctx.layout.*` on native
 * templates).
 */
export function checkTemplate({ manifest, files, parts, setup, moduleSetups }: CheckInput): void {
  const missing = missingSetupIssues(manifest, setup, moduleSetups)[0];
  if (missing !== undefined) throw new DataError(missing.message);
  const allowedOwnctx = ownctxKeys(engineFor(manifest.format).runsRulesync);
  const declared = new Set([...Object.keys(manifest.variables), OWNCTX]);
  for (const [label, text] of Object.entries(parts)) parseLiquid(text, label);
  const issues = sourcesOf(manifest, files, setup, moduleSetups).flatMap((source) => {
    const analysis = analyzeSource(source, declared, allowedOwnctx);
    if (analysis.syntaxError !== undefined) throw new DataError(analysis.syntaxError);
    return analysis.undefinedVars.map((item) => item.message);
  });
  if (issues.length > 0) throw new DataError([...new Set(issues)].join("\n"));
}
