// Harness and Rulesync version flag syntax validation: canonical lowercase harness IDs pass through
// without static target-list blocking (Rulesync validates unknown targets at runtime) and with no
// `rulesync:` prefix.
import * as v from "valibot";
import { valid, validRange } from "semver";
import { lowerName } from "../../core/schemas/record-schema.ts";

/**
 * Whether `harness` has valid canonical harness ID syntax (`lowerName`, no `rulesync:` prefix).
 * Unlisted or future Rulesync targets pass through and are validated by Rulesync at runtime.
 */
export const isValidHarness = (harness: string): boolean => v.is(lowerName, harness);

/**
 * Whether `spec` is a valid Rulesync install specifier: `"latest"`, or a valid semver version or
 * range with no whitespace.
 */
export function isValidRulesyncVersion(spec: string): boolean {
  if (spec === "latest") return true;
  if (spec === "" || /\s/u.test(spec)) return false;
  return valid(spec) !== null || validRange(spec) !== null;
}
