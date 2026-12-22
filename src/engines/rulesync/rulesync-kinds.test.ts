import { describe, expect, it } from "vite-plus/test";
import { entriesOf } from "../../core/entries.ts";
import { rulesyncEngine } from "./rulesync-engine.ts";
import { featureOf, shapeOf, trustOf } from "./rulesync-kinds.ts";

describe("the kinds a template renders", () => {
  it("gives each known path under .rulesync/ its feature, undefined outside the built-in kinds", () => {
    expect(
      [
        "rules/a.md",
        "skills/x/SKILL.md",
        "skills/x/scripts/run.mjs",
        "subagents/a.md",
        "commands/a.md",
        "checks/a.md",
        "workflows/audit.js",
        "mcp.jsonc",
        "permissions.jsonc",
        "hooks.jsonc",
        "models.jsonc",
        ".aiignore",
        "notes/a.md",
        "future/config.jsonc",
      ].map((path) => featureOf(path)),
    ).toEqual([
      "rules",
      "skills",
      "skills",
      "subagents",
      "commands",
      "checks",
      "workflows",
      "mcp",
      "permissions",
      "hooks",
      "models",
      undefined,
      undefined,
      undefined,
    ]);
  });
});

const modelEntries = (doc: unknown): string[] => {
  const shape = shapeOf("models.jsonc");
  if (shape === undefined) throw new Error("missing models.jsonc shape");
  return entriesOf(shape, doc).map((entry) => entry.at.join("."));
};

describe("trust classification and root merge shapes", () => {
  it("classifies known kinds and falls back to file for non-Markdown unknown .rulesync/ paths", () => {
    expect(trustOf("rules/a.md")).toBeUndefined();
    expect(trustOf("skills/x/SKILL.md")).toBeUndefined();
    expect(trustOf("skills/x/scripts/run.mjs")).toBe("script");
    expect(trustOf("commands/a.md")).toBe("command");
    expect(trustOf("checks/a.md")).toBe("check");
    expect(trustOf("workflows/audit.js")).toBe("workflow");
    expect(trustOf("mcp.jsonc")).toBe("server");
    expect(trustOf("permissions.jsonc")).toBe("grant");
    expect(trustOf("hooks.jsonc")).toBe("hook");
    expect(trustOf("models.jsonc")).toBe("model");

    // Unknown future .rulesync/ paths: non-Markdown falls back to "file", Markdown stays unlisted.
    expect(trustOf("future/config.jsonc")).toBe("file");
    expect(trustOf("future/run.sh")).toBe("file");
    expect(trustOf("future/README.md")).toBeUndefined();
    expect(trustOf("future/NOTES.MD")).toBeUndefined();

    // rulesyncEngine.trustOf lists root file entries by kind and unknown non-Markdown at file level only.
    expect(rulesyncEngine.trustOf("mcp.jsonc", ["mcpServers", "api"])).toBe("server");
    expect(rulesyncEngine.trustOf("future/config.jsonc", [])).toBe("file");
    expect(rulesyncEngine.trustOf("future/config.jsonc", ["key"])).toBeUndefined();
  });

  it("merges models.jsonc entry by entry", () => {
    const doc = {
      providers: {
        local: { name: "Local", api: "http://127.0.0.1:5678/v1" },
        corp: { name: "Corp", api: "https://models.example.com/v1" },
      },
      default: { provider: "local", model: "coder" },
      opencode: {
        providers: { local: { name: "OpenCode Local" } },
        default: { provider: "corp", model: "opus" },
      },
    };
    expect(modelEntries(doc)).toEqual([
      "providers.local",
      "providers.corp",
      "default",
      "opencode.providers.local",
      "opencode.default",
    ]);
  });
});
