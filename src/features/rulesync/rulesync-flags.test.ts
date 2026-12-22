// Syntax validation for canonical harness IDs (passthrough for future targets, no `rulesync:`
// prefix) and `--rulesync-version` install specifiers.
import { describe, expect, it } from "vite-plus/test";
import { isValidHarness, isValidRulesyncVersion } from "./rulesync-flags.ts";

describe("isValidHarness", () => {
  it("accepts canonical Rulesync targets and unlisted/future lowercase targets", () => {
    for (const id of ["claudecode", "codexcli", "antigravity-cli", "cursor", "future-tool", "orca"])
      expect(isValidHarness(id)).toBe(true);
  });

  it("rejects rulesync: prefixes and non-lowercase syntax", () => {
    for (const bad of ["rulesync:cursor", "ClaudeCode", "1bad", "", "foo_bar", "foo/bar"])
      expect(isValidHarness(bad)).toBe(false);
  });
});

describe("isValidRulesyncVersion", () => {
  it("accepts latest and valid semver versions or ranges without whitespace", () => {
    for (const spec of ["latest", "50.0.0", "^48.0.0", ">=45.0.0", "48.x", "50.0.0-beta.1"])
      expect(isValidRulesyncVersion(spec)).toBe(true);
  });

  it("rejects empty strings, whitespace, and invalid version specifiers", () => {
    for (const bad of ["", " ", ">=45.0.0 <50.0.0", "not-a-version", "latest; rm -rf /"])
      expect(isValidRulesyncVersion(bad)).toBe(false);
  });
});
