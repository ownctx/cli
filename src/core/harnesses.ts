// Canonical harness identifiers: Rulesync's targets (generated from rulesync's public API) plus
// lowercase native harness IDs without any `rulesync:` prefix.
import * as v from "valibot";
import { CliError } from "./output.ts";
import { RULESYNC_TARGETS } from "./rulesync-targets.generated.ts";
import { lowerName, RECORD_FILE, type TemplateRecordView } from "./schemas/record-schema.ts";
import { DataError } from "./schemas/schema-validate.ts";

/** The format of a template written in rulesync's own format. */
export const RULESYNC_FORMAT = "rulesync";

/**
 * The canonical template formats suggested for JSON Schema completion: `rulesync` plus Rulesync's
 * targets. Any unlisted lowercase native harness ID remains valid without appearing here.
 */
export const KNOWN_FORMATS: readonly string[] = [RULESYNC_FORMAT, ...RULESYNC_TARGETS];

const RULESYNC_TARGET_SET = new Set(RULESYNC_TARGETS);

/** Whether `id` is a canonical Rulesync target name (from Rulesync's `ALL_TOOL_TARGETS`). */
export const isRulesyncTarget = (id: string): boolean => RULESYNC_TARGET_SET.has(id);

/**
 * The refusal of invalid harness names: `usage` for a flag's value, else a failure.
 * Harnesses are lowercase names (`[a-z][a-z0-9-]*`) with no `rulesync:` prefix.
 */
export function invalidHarness(names: readonly string[], exit?: "usage"): CliError {
  return new CliError(
    "INVALID_HARNESS",
    `invalid harness: ${names.join(", ")} (expected lowercase letters, digits, and hyphens, such as claudecode or codexcli, with no rulesync: prefix); nothing was written`,
    exit,
  );
}

/**
 * Refuses a record whose harnesses are not valid lowercase identifiers; targets absent from the
 * bundled Rulesync list are not blocked so newer Rulesync versions remain usable.
 */
export function checkHarnessSyntax(record: TemplateRecordView): void {
  const invalid = record.answers.harnesses.filter((harness) => !v.is(lowerName, harness));
  if (invalid.length > 0)
    throw new DataError(
      `${RECORD_FILE} records invalid harnesses (${invalid.join(", ")}): expected lowercase target identifiers with no rulesync: prefix; fix it or restore it from git; nothing was written`,
    );
}
