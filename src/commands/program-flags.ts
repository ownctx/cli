// How each flag's value is read: checked as commander reads it, so a bad value is invalid usage (exit
// 2) before any command runs.
import { InvalidArgumentError } from "@commander-js/extra-typings";
import * as v from "valibot";
import { invalidHarness } from "../core/harnesses.ts";
import { CliError } from "../core/output.ts";
import { lowerName, variableName } from "../core/schemas/record-schema.ts";
import { isValidHarness, isValidRulesyncVersion } from "../features/rulesync/rulesync-flags.ts";

const list = (value: string): string[] =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");

// `--harness <ids>`: canonical lowercase harness ids with no `rulesync:` prefix; unknown future
// rulesync targets pass through and are validated by rulesync at runtime.
export function harnessList(value: string): string[] {
  const harnesses = list(value);
  const invalid = harnesses.filter((harness) => !isValidHarness(harness));
  if (harnesses.length === 0) invalid.push(`"${value}"`);
  if (invalid.length > 0) throw invalidHarness(invalid, "usage");
  return harnesses;
}

// `--from <target>`: canonical lowercase rulesync target id to import a native template's files as.
export function fromTarget(value: string): string {
  const target = value.trim();
  if (!isValidHarness(target))
    throw invalidHarness([target === "" ? `"${value}"` : target], "usage");
  return target;
}

// `--rulesync-version <spec>`: `"latest"` or a valid semver version/range with no whitespace.
export function rulesyncVersion(value: string): string {
  if (!isValidRulesyncVersion(value))
    throw new InvalidArgumentError(
      `--rulesync-version ${value}: expected "latest" or a valid semver version or range with no whitespace`,
    );
  return value;
}

// `--modules none` is the empty list, as the recap's command prints it. The names are checked against
// the template's manifest once it is read (src/features/template-render/template-render-variables.ts `checkModules`).
export function moduleList(value: string): string[] {
  if (value.trim() === "none") return [];
  const modules = list(value);
  if (modules.some((item) => !v.is(lowerName, item)))
    throw new InvalidArgumentError(
      `expected module names separated by commas, or none, not "${value}"`,
    );
  return modules;
}

// `--var <name>=<value>`, repeated: its value is checked against the template's manifest at render
// (src/features/template-render/template-render-variables.ts `checkVariables`).
export function variable(
  value: string,
  previous: Readonly<Record<string, string>> = {},
): Record<string, string> {
  const at = value.indexOf("=");
  const name = value.slice(0, Math.max(at, 0));
  if (!v.is(variableName, name))
    throw new InvalidArgumentError(
      `--var ${value}: expected <name>=<value>, the name a template variable's`,
    );
  return { ...previous, [name]: value.slice(at + 1) };
}

/** Variadic positional harness parser (`local [harnesses...]`), accepting space- or comma-separated IDs. */
export function harnessArg(value: string, previous: readonly string[] = []): string[] {
  return [...previous, ...harnessList(value)];
}

/**
 * Refuses single-template flags (`--to`, `--var`, `--modules`, `--from`) with exit 2 when 2+
 * templates are passed in one variadic invocation.
 */
export function checkMultiTemplateFlags(
  templates: readonly string[],
  flags: {
    readonly to?: string | undefined;
    readonly var?: Readonly<Record<string, string>> | undefined;
    readonly modules?: readonly string[] | undefined;
    readonly from?: string | undefined;
  },
): void {
  if (templates.length <= 1) return;
  const present: string[] = [];
  if (flags.to !== undefined) present.push("--to");
  if (flags.var !== undefined && Object.keys(flags.var).length > 0) present.push("--var");
  if (flags.modules !== undefined) present.push("--modules");
  if (flags.from !== undefined) present.push("--from");
  if (present.length === 0) return;
  const verb = present.length === 1 ? "targets" : "target";
  throw new CliError(
    "MULTI_TEMPLATE_FLAG",
    `${present.join(", ")} ${verb} a single template and cannot be used with multiple templates: pass one template at a time; nothing was written`,
    "usage",
  );
}
