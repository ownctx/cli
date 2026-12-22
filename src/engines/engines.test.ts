// The engine a template's format picks, plus conversion and Rulesync-usage detection.
import { describe, expect, it } from "vite-plus/test";
import { conversionOf, engineFor, usesRulesync } from "./engines.ts";

describe("engineFor", () => {
  it("picks rulesyncEngine for rulesync and an adapterless native engine for any lowercase harness id", () => {
    const rulesync = engineFor("rulesync");
    expect(rulesync.format).toBe("rulesync");
    expect(rulesync.sources).toBe(".rulesync/");
    expect(rulesync.runsRulesync).toBe(true);
    expect(rulesync.layout?.root).toBe(".rulesync/rules/<name>.md");

    // Known Rulesync targets and unlisted lowercase native harnesses alike render at project root with no layout.
    for (const format of [
      "claudecode",
      "antigravity-cli",
      "codexcli",
      "cursor",
      "orca",
      "windsurf",
      "openclaw",
    ]) {
      const native = engineFor(format);
      expect(native.format).toBe(format);
      expect(native.sources).toBe("");
      expect(native.runsRulesync).toBe(false);
      expect(native.layout).toBeNull();
    }
  });

  it("refuses invalid or prefixed formats with the manifest format schema message", () => {
    for (const bad of ["", "Claude", "rulesync:cursor", "bad_name", "1tool"])
      expect(() => engineFor(bad)).toThrow(
        "manifest.json: format: expected a template format: rulesync, or a lowercase harness id (letters, digits, and hyphens)",
      );
  });
});

describe("conversionOf and usesRulesync", () => {
  it("runs no conversion or Rulesync when a native template targets its own harness", () => {
    for (const format of ["claudecode", "orca"]) {
      const own = { mode: "native", harnesses: [format] };
      expect(conversionOf(format, own)).toBeNull();
      expect(usesRulesync(format, own)).toBe(false);
    }
  });

  it("requests conversion through Rulesync when a native template switches mode or targets another harness", () => {
    expect(conversionOf("orca", { mode: "rulesync", harnesses: ["claudecode"] })).toEqual({
      from: "orca",
      to: "rulesync",
    });
    expect(usesRulesync("orca", { mode: "rulesync", harnesses: ["claudecode"] })).toBe(true);

    expect(conversionOf("orca", { mode: "native", harnesses: ["codexcli"] })).toEqual({
      from: "orca",
      to: "codexcli",
    });
    expect(usesRulesync("orca", { mode: "native", harnesses: ["codexcli"] })).toBe(true);

    expect(conversionOf("rulesync", { mode: "native", harnesses: ["claudecode"] })).toBeNull();
    expect(usesRulesync("rulesync", { mode: "native", harnesses: ["claudecode"] })).toBe(true);
  });
});
