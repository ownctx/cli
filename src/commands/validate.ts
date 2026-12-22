// `ownctx validate [path]`: deterministic, zero-side-effect validation of a template directory
// (manifest schema, Liquid syntax, variables, modules, collisions, and in-memory dry render).
import { resolve } from "node:path";
import { EXIT } from "../core/exit.ts";
import { okDocument, type Output } from "../core/output.ts";
import {
  type ValidateDiagnostic,
  type ValidateOptions,
  validateTemplate,
} from "../features/validate/validate-template.ts";

function formatDiagnostic(item: ValidateDiagnostic): string {
  const location = item.file === undefined ? "" : ` (${item.file})`;
  const head = `  - [${item.severity}] ${item.code}${location}: ${item.message}`;
  return item.remediation === undefined ? head : `${head}\n    Remediation: ${item.remediation}`;
}

/** Runs `ownctx validate [path]` in `cwd`, setting exit code 1 when validation fails. */
export function validateCommand(
  cwd: string,
  path: string | undefined,
  options: ValidateOptions,
  out: Output,
): void {
  const result = validateTemplate(resolve(cwd, path ?? "."), options);
  if (out.json) {
    out.print({
      ...okDocument(out, {
        applied: false,
        changes: [],
        rulesync: [],
        written: [],
        report: result,
      }),
      ok: result.valid,
    });
  } else if (result.diagnostics.length === 0) {
    out.say(`Valid template: ${result.path}`);
  } else {
    const errors = result.diagnostics.filter((item) => item.severity === "error").length;
    const warnings = result.diagnostics.length - errors;
    const summary = result.valid
      ? `Valid template with ${String(warnings)} warning${warnings === 1 ? "" : "s"}: ${result.path}`
      : `Validation failed (${String(errors)} error${errors === 1 ? "" : "s"}, ${String(warnings)} warning${warnings === 1 ? "" : "s"}): ${result.path}`;
    out.say([summary, ...result.diagnostics.map(formatDiagnostic)].join("\n"));
  }
  if (!result.valid) process.exitCode = EXIT.failure;
}
