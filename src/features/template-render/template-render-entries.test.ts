import { describe, expect, it } from "vite-plus/test";
import { mergeRootFile } from "./template-render-entries.ts";
import { readJsonc } from "../../core/jsonc.ts";

const MCP = ".rulesync/mcp.jsonc";
const PERMISSIONS = ".rulesync/permissions.jsonc";
const HOOKS = ".rulesync/hooks.jsonc";
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const valueOf = (text: string | null, file: string): unknown =>
  text === null ? null : readJsonc(text, file);

describe("a template's root file merged into the project's", () => {
  const ownMcp = [
    "{",
    "  // The team's own server.",
    '  "mcpServers": {',
    '    "own": { "command": "own-mcp" }',
    "  }",
    "}",
    "",
  ].join("\n");
  const template = json({ mcpServers: { docs: { command: "docs-mcp", envVars: ["DOCS"] } } });

  it("adds the template's entries beside the project's, its comments kept", () => {
    const merged = mergeRootFile(MCP, ownMcp, null, template);
    expect(valueOf(merged, MCP)).toEqual({
      mcpServers: { own: { command: "own-mcp" }, docs: { command: "docs-mcp", envVars: ["DOCS"] } },
    });
    expect(merged).toContain("// The team's own server.");
    expect(mergeRootFile(MCP, merged, null, template)).toBe(merged);
  });

  it("keeps the project's server where it holds the template's key with another value", () => {
    const project = json({ mcpServers: { docs: { command: "mine" } } });
    expect(mergeRootFile(MCP, project, null, template)).toBe(project);
  });

  it("writes the template's file as rendered where the project has none", () => {
    expect(mergeRootFile(MCP, null, null, template)).toBe(template);
    expect(mergeRootFile(MCP, null, null, null)).toBeNull();
  });

  it("refuses a project file holding another kind of value where an entry goes", () => {
    expect(() => mergeRootFile(MCP, json({ mcpServers: [] }), null, template)).toThrow(
      ".rulesync/mcp.jsonc: mcpServers is not what this file holds there, so ownctx cannot merge the template's entries into it; fix it or move it aside, then run the command again; nothing was written",
    );
  });
});

// Root-file entries follow the template's versions
const RULES_BASE = json({
  permission: { bash: { "git status": "allow", "git log *": "allow" } },
  claudecode: { defaultMode: "default" },
});
const RULES_NEXT = json({
  permission: { bash: { "git status": "allow", "git diff *": "allow" } },
  claudecode: { defaultMode: "acceptEdits" },
});

describe("a root file's entries across template versions", () => {
  it("removes the dropped entry, adds the new one, updates a changed one, and keeps the project's", () => {
    const project = json({
      permission: { bash: { "git status": "allow", "git log *": "allow", "npm test": "allow" } },
      claudecode: { defaultMode: "default" },
    });
    const merged = mergeRootFile(PERMISSIONS, project, RULES_BASE, RULES_NEXT);
    expect(valueOf(merged, PERMISSIONS)).toEqual({
      permission: { bash: { "git status": "allow", "npm test": "allow", "git diff *": "allow" } },
      claudecode: { defaultMode: "acceptEdits" },
    });
    expect(mergeRootFile(PERMISSIONS, merged, RULES_NEXT, RULES_NEXT)).toBe(merged);
  });

  it("keeps an entry the project edited, and leaves one it deleted deleted", () => {
    const project = json({
      permission: { bash: { "git log *": "ask" } },
      claudecode: { defaultMode: "plan" },
    });
    expect(
      valueOf(mergeRootFile(PERMISSIONS, project, RULES_BASE, RULES_NEXT), PERMISSIONS),
    ).toEqual({
      permission: { bash: { "git log *": "ask", "git diff *": "allow" } },
      claudecode: { defaultMode: "plan" },
    });
  });

  it("removes every entry of a file the template no longer ships, the containers it empties too", () => {
    const project = json({
      permission: { bash: { "git status": "allow", "git log *": "allow" }, edit: { "*": "ask" } },
      claudecode: { defaultMode: "default" },
    });
    expect(valueOf(mergeRootFile(PERMISSIONS, project, RULES_BASE, null), PERMISSIONS)).toEqual({
      permission: { edit: { "*": "ask" } },
    });
  });

  it("moves an MCP server by its key, never duplicating it", () => {
    const old = json({ mcpServers: { docs: { command: "docs-mcp" } } });
    const fresh = json({ mcpServers: { docs: { command: "docs-mcp", args: ["--v2"] } } });
    const merged = mergeRootFile(MCP, old, old, fresh);
    expect(valueOf(merged, MCP)).toEqual({
      mcpServers: { docs: { command: "docs-mcp", args: ["--v2"] } },
    });
  });
});

// Template hooks beside the `hooks` module;
// a Stop entry the base does not hold is the project's, whatever
// script it runs.
describe("a template's hook entries beside a Stop entry the base does not hold", () => {
  const moduleStop = {
    command: "node",
    args: [".rulesync/skills/ol-hooks/scripts/stop-check.mjs"],
  };
  const oldHook = { command: "echo old" };
  const newHook = { command: "echo new" };

  it("moves the template's entries in each event list, the lookalike Stop entry and the team's kept", () => {
    const base = json({
      version: 1,
      hooks: { stop: [oldHook] },
      claudecode: { hooks: { stop: [oldHook] } },
    });
    const next = json({
      version: 1,
      hooks: { stop: [newHook] },
      claudecode: { hooks: { stop: [newHook] } },
    });
    const team = { command: "echo team" };
    const project = json({
      version: 1,
      hooks: { stop: [oldHook, team] },
      claudecode: { hooks: { stop: [oldHook, moduleStop] } },
    });
    const merged = mergeRootFile(HOOKS, project, base, next);
    expect(valueOf(merged, HOOKS)).toEqual({
      version: 1,
      hooks: { stop: [team, newHook] },
      claudecode: { hooks: { stop: [moduleStop, newHook] } },
    });
    expect(mergeRootFile(HOOKS, merged, next, next)).toBe(merged);
  });

  it("adds an entry the project already holds only once", () => {
    const next = json({ version: 1, hooks: { stop: [newHook] } });
    const project = json({ version: 1, hooks: { stop: [newHook, moduleStop] } });
    expect(mergeRootFile(HOOKS, project, null, next)).toBe(project);
  });
});
