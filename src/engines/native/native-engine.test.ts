// The adapterless native engine: arbitrary project-root paths across any lowercase harness id,
// declarative-only merge shapes, and generic non-Markdown trust classification.
import { describe, expect, it } from "vite-plus/test";
import { engineFor } from "../engines.ts";

describe("nativeEngine", () => {
  it("accepts arbitrary project-root paths for Rulesync targets and unlisted lowercase harnesses", () => {
    for (const [format, paths] of [
      ["codexcli", [".codex/config.toml", "AGENTS.md", ".codex/agents/reviewer.toml"]],
      ["antigravity-cli", [".agents/workflows/run.md", ".agents/hooks.json", "AGENTS.md"]],
      ["openclaw", ["SOUL.md", "openclaw.json", "config.yaml"]],
      ["orca", ["orca.toml", ".orca/prompts/review.md", "scripts/check.sh"]],
    ] as const) {
      const engine = engineFor(format);
      expect(engine.sources).toBe("");
      expect(engine.layout).toBeNull();
      expect(engine.runsRulesync).toBe(false);
      for (const path of paths) expect(engine.shapeOf(path)).toBeUndefined();
    }
  });

  it("lists every non-Markdown file as file and leaves Markdown and entry-level paths unlisted", () => {
    const engine = engineFor("orca");
    for (const file of [
      "scripts/check.sh",
      "hooks/stop.mjs",
      "openclaw.json",
      ".codex/config.toml",
      "config.yaml",
      "Makefile",
    ])
      expect(engine.trustOf(file, [])).toBe("file");

    for (const prose of ["CLAUDE.md", "SOUL.md", ".agents/workflows/run.md", "README.MD"])
      expect(engine.trustOf(prose, [])).toBeUndefined();

    expect(engine.trustOf(".claude/settings.json", ["hooks", "Stop"])).toBeUndefined();
    expect(engine.trustOf(".mcp.json", ["mcpServers", "api"])).toBeUndefined();
  });
});
