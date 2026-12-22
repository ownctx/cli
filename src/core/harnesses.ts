// Canonical harness identifiers: Rulesync's targets (generated from rulesync's public API) plus
// lowercase native harness IDs without any `rulesync:` prefix.
import { RULESYNC_TARGETS } from "./harnesses.generated.ts";
import { CliError } from "./output.ts";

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
