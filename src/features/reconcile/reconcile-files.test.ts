// Root-file entries follow the template's
// versions: `planFiles` moves a template's root files entry by entry between its base and next renders.
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { FIXTURE_TEMPLATE } from "../../../test/helpers/fixture-template.ts";
import { readJsonc } from "../../core/jsonc.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";
import { openTree, type Tree } from "../../core/tree.ts";
import { planFiles } from "./reconcile-files.ts";
import type { Renders } from "./reconcile-renders.ts";

const ANSWERS: Answers = {
  mode: "rulesync",
  channel: "repo",
  harnesses: ["claudecode"],
  modules: ["hooks"],
  generated: "ignore",
  variables: { prefix: "ol" },
};
const PERMISSIONS = ".rulesync/permissions.jsonc";
const HOOKS = ".rulesync/hooks.jsonc";
const MCP = ".rulesync/mcp.jsonc";
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const MODULE_STOP = { command: "node", args: [".rulesync/skills/ol-hooks/scripts/stop-check.mjs"] };
const OLD_HOOK = { command: "echo old" };
const NEW_HOOK = { command: "echo new" };

const BASE_MCP = json({ mcpServers: { docs: { command: "docs-mcp" } } });
const base = new Map([
  [PERMISSIONS, json({ permission: { bash: { "git log *": "allow" } } })],
  [HOOKS, json({ version: 1, hooks: { stop: [OLD_HOOK] } })],
  [MCP, BASE_MCP],
]);
const valueIn = (tree: Tree, path: string): unknown => readJsonc(tree.read(path) ?? "null", path);
const next = new Map([
  [PERMISSIONS, json({ permission: { bash: { "git diff *": "allow" } } })],
  [HOOKS, json({ version: 1, hooks: { stop: [NEW_HOOK] } })],
]);
const renders = (from: ReadonlyMap<string, string>): Renders => ({
  base: from,
  next,
  versions: { from: "0.0.9", to: "0.1.0" },
  hooks: null,
  answers: ANSWERS,
  templateDir: FIXTURE_TEMPLATE,
});

describe("an upgrade's plan for a template's root files", () => {
  it("moves the template's entries, keeps the project's, a Stop entry the base does not hold among them, and writes nothing on a re-run", async () => {
    await using project = await createFixture({
      [PERMISSIONS]: json({ permission: { bash: { "git log *": "allow", "npm test": "allow" } } }),
      [HOOKS]: json({ version: 1, hooks: { stop: [OLD_HOOK, MODULE_STOP] } }),
      [MCP]: json({ mcpServers: { docs: { command: "docs-mcp" }, own: { command: "own" } } }),
    });
    const tree = await openTree(project.path);
    const plan = await planFiles(project.path, renders(base), tree);
    const read = (path: string): unknown => valueIn(tree, path);
    expect(read(PERMISSIONS)).toEqual({
      permission: { bash: { "npm test": "allow", "git diff *": "allow" } },
    });
    expect(read(HOOKS)).toEqual({ version: 1, hooks: { stop: [MODULE_STOP, NEW_HOOK] } });
    expect(read(MCP)).toEqual({ mcpServers: { own: { command: "own" } } });
    expect(plan).toEqual({
      merged: [PERMISSIONS, HOOKS, MCP],
      conflicts: [],
      kept: [],
      deleted: [],
      removed: [],
    });
    await tree.flush();

    const again = await openTree(project.path);
    await planFiles(project.path, renders(next), again);
    expect(again.listChanges()).toEqual([]);
  });

  it("deletes an unedited root file the template drops, and leaves a deleted one deleted", async () => {
    await using project = await createFixture({ [MCP]: BASE_MCP });
    const tree = await openTree(project.path);
    const plan = await planFiles(project.path, renders(base), tree);
    expect(tree.listChanges()).toEqual([{ kind: "delete", path: MCP }]);
    expect(plan).toEqual({
      merged: [],
      conflicts: [],
      kept: [],
      deleted: [PERMISSIONS, HOOKS],
      removed: [MCP],
    });
  });
});

// Harness mode: the files Claude Code
// shares with the team move entry by entry too; the Stop group rulesync generates from the template's
// hook and the hooks module's is one entry, ownctx's since the base holds it.
const SETTINGS = ".claude/settings.json";
const SERVERS = ".mcp.json";
const SCHEMA = "https://json.schemastore.org/claude-code-settings.json";
const moduleHook = {
  type: "command",
  command: "node",
  args: ["${CLAUDE_PROJECT_DIR}/.claude/skills/ol-hooks/scripts/stop-check.mjs", "token"],
};
const oldHook = { type: "command", command: "echo old" };
const newHook = { type: "command", command: "echo new" };
const ownHook = { type: "command", command: "./team.sh" };
const settings = (hook: unknown, rule: string): string =>
  json({
    $schema: SCHEMA,
    hooks: { Stop: [{ hooks: [hook, moduleHook] }] },
    permissions: { allow: [rule] },
  });
const { channel: _channel, generated: _generated, ...kept } = ANSWERS;
const NATIVE = { ...kept, mode: "native" } as const;
const harness = (from: ReadonlyMap<string, string>, to: ReadonlyMap<string, string>): Renders => ({
  base: from,
  next: to,
  versions: { from: "0.0.9", to: "0.1.0" },
  hooks: SETTINGS,
  answers: NATIVE,
  templateDir: FIXTURE_TEMPLATE,
});
const was = new Map([
  [SETTINGS, settings(oldHook, "Bash(git log *)")],
  [SERVERS, json({ mcpServers: { docs: { command: "docs-mcp" } } })],
]);
const now = new Map([
  [SETTINGS, settings(newHook, "Bash(git diff *)")],
  [SERVERS, json({ mcpServers: { notes: { command: "notes-mcp" } } })],
]);

describe("an upgrade's plan for the tool's shared files in mode native", () => {
  it("moves the template's rules, Stop group, and server, keeps the project's, and writes nothing on a re-run", async () => {
    await using project = await createFixture({
      [SETTINGS]: json({
        statusLine: { type: "command", command: "echo hi" },
        permissions: { allow: ["Bash(git log *)", "Bash(npm test)"] },
        hooks: { Stop: [{ hooks: [ownHook] }, { hooks: [oldHook, moduleHook] }] },
      }),
      [SERVERS]: json({ mcpServers: { docs: { command: "docs-mcp" }, own: { command: "own" } } }),
    });
    const tree = await openTree(project.path);
    await planFiles(project.path, harness(was, now), tree);
    expect(valueIn(tree, SETTINGS)).toEqual({
      statusLine: { type: "command", command: "echo hi" },
      permissions: { allow: ["Bash(npm test)", "Bash(git diff *)"] },
      hooks: { Stop: [{ hooks: [ownHook] }, { hooks: [newHook, moduleHook] }] },
    });
    expect(valueIn(tree, SERVERS)).toEqual({
      mcpServers: { own: { command: "own" }, notes: { command: "notes-mcp" } },
    });
    await tree.flush();

    const again = await openTree(project.path);
    await planFiles(project.path, harness(now, now), again);
    expect(again.listChanges()).toEqual([]);
  });
});

describe("declarative merge on a native template", () => {
  it("merges JSON/JSONC entries on init, upgrade, and module removal while keeping team entries and comments", async () => {
    await using template = await createFixture({
      "manifest.json": JSON.stringify({
        id: "orca-kit",
        version: "1.0.0",
        format: "orca",
        ownctx: ">=0.1.0",
        variables: {},
        modules: { hooks: { description: "hooks" } },
        files: [
          { source: "orca.json", merge: "json" },
          {
            source: "settings.json",
            module: "hooks",
            merge: { hooks: { "*": "items" }, permissions: { "*": "items" }, "*": "keyed" },
          },
        ],
      }),
      "files/orca.json": json({ theme: "ocean" }),
      "files/settings.json": json({
        hooks: { Stop: [{ command: "node check.mjs" }] },
        permissions: { allow: ["Bash(git status)"] },
      }),
    });
    const teamOrca = [
      "{",
      "  // team comment",
      '  "teamKey": true,',
      '  "theme": "ocean"',
      "}",
      "",
    ].join("\n");
    const teamSettings = [
      "{",
      "  // preserve this comment",
      '  "hooks": {',
      '    "Stop": [',
      '      { "command": "./team.sh" },',
      '      { "command": "node check.mjs" }',
      "    ]",
      "  },",
      '  "permissions": {',
      '    "allow": ["Bash(npm test)", "Bash(git status)"]',
      "  }",
      "}",
      "",
    ].join("\n");
    await using project = await createFixture({
      "orca.json": teamOrca,
      "settings.json": teamSettings,
    });
    const baseOrca = json({ theme: "ocean" });
    const nextOrca = json({ theme: "reef" });
    const baseSettings = json({
      hooks: { Stop: [{ command: "node check.mjs" }] },
      permissions: { allow: ["Bash(git status)"] },
    });
    const answers: Answers = {
      mode: "native",
      harnesses: ["orca"],
      modules: [],
      variables: {},
    };
    const tree = await openTree(project.path);
    const plan = await planFiles(
      project.path,
      {
        base: new Map([
          ["orca.json", baseOrca],
          ["settings.json", baseSettings],
        ]),
        next: new Map([["orca.json", nextOrca]]),
        versions: { from: "0.0.9", to: "0.1.0" },
        hooks: null,
        answers,
        templateDir: template.path,
      },
      tree,
    );
    expect(plan).toEqual({
      merged: ["orca.json", "settings.json"],
      conflicts: [],
      kept: [],
      deleted: [],
      removed: [],
    });
    expect(tree.read("orca.json")).toContain("// team comment");
    expect(valueIn(tree, "orca.json")).toEqual({ teamKey: true, theme: "reef" });
    expect(tree.read("settings.json")).toContain("// preserve this comment");
    expect(valueIn(tree, "settings.json")).toEqual({
      hooks: { Stop: [{ command: "./team.sh" }] },
      permissions: { allow: ["Bash(npm test)"] },
    });
  });
});

describe("declarative merge on a rulesync template", () => {
  it("merges JSON/JSONC entries declared in manifest.files[].merge on upgrade and module removal while keeping team entries and comments", async () => {
    await using template = await createFixture({
      "manifest.json": JSON.stringify({
        id: "rs-merge-kit",
        version: "1.0.0",
        format: "rulesync",
        ownctx: ">=0.1.0",
        variables: {},
        modules: { extra: { description: "extra" } },
        files: [
          { source: "rules/core.md" },
          { source: "custom.jsonc", merge: "json" },
          {
            source: "extra.jsonc",
            module: "extra",
            merge: { hooks: { "*": "items" }, "*": "keyed" },
          },
        ],
      }),
      "files/rules/core.md": '---\nroot: true\ntargets: ["*"]\ndescription: "core"\n---\n# Core\n',
      "files/custom.jsonc": json({ preset: "v1" }),
      "files/extra.jsonc": json({ hooks: { stop: [{ command: "echo kit" }] } }),
    });
    const teamCustom = [
      "{",
      "  // keep custom comment",
      '  "teamSetting": true,',
      '  "preset": "v1"',
      "}",
      "",
    ].join("\n");
    const teamExtra = [
      "{",
      "  // keep extra comment",
      '  "hooks": {',
      '    "stop": [{ "command": "echo team" }, { "command": "echo kit" }]',
      "  }",
      "}",
      "",
    ].join("\n");
    await using project = await createFixture({
      ".rulesync/custom.jsonc": teamCustom,
      ".rulesync/extra.jsonc": teamExtra,
    });
    const tree = await openTree(project.path);
    const plan = await planFiles(
      project.path,
      {
        base: new Map([
          [".rulesync/custom.jsonc", json({ preset: "v1" })],
          [".rulesync/extra.jsonc", json({ hooks: { stop: [{ command: "echo kit" }] } })],
        ]),
        next: new Map([[".rulesync/custom.jsonc", json({ preset: "v2" })]]),
        versions: { from: "0.0.9", to: "0.1.0" },
        hooks: null,
        answers: { ...ANSWERS, modules: [], variables: {} },
        templateDir: template.path,
      },
      tree,
    );
    expect(plan).toEqual({
      merged: [".rulesync/custom.jsonc", ".rulesync/extra.jsonc"],
      conflicts: [],
      kept: [],
      deleted: [],
      removed: [],
    });
    expect(tree.read(".rulesync/custom.jsonc")).toContain("// keep custom comment");
    expect(valueIn(tree, ".rulesync/custom.jsonc")).toEqual({ teamSetting: true, preset: "v2" });
    expect(tree.read(".rulesync/extra.jsonc")).toContain("// keep extra comment");
    expect(valueIn(tree, ".rulesync/extra.jsonc")).toEqual({
      hooks: { stop: [{ command: "echo team" }] },
    });
  });
});
