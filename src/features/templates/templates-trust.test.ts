// What the trust step lists of a template that is not an official one: the code that
// runs or widens what the agent may do, classified from the template's `.rulesync/` render, the hooks
// module's Stop entries among them, and the changes an upgrade brings.
import { describe, expect, it } from "vite-plus/test";
import { HOOKED, sourceHooks } from "../../../test/helpers/stop-entries.ts";
import { isOfficialSource } from "../../core/official.ts";
import { changedItems, isOfficial, trustItems, trustText } from "./templates-trust.ts";
import { engineFor } from "../../engines/engines.ts";

const rulesyncItems = (files: Parameters<typeof trustItems>[0]) =>
  trustItems(files, engineFor("rulesync"));

const file = (path: string, content = "x\n") => ({ path, content });
const listed = (items: readonly { readonly kind: string; readonly item: string }[]) =>
  items.map(({ kind, item }) => `${kind} ${item}`);
const token = (answer: unknown) => Buffer.from(JSON.stringify(answer)).toString("base64url");

describe("the code a template brings", () => {
  it("lists every non-Markdown file under its skills, each command, each check, and each workflow, and no rule or subagent", () => {
    const files = [
      file(".rulesync/rules/demo-core.md"),
      file(".rulesync/subagents/demo-explorer.md"),
      file(".rulesync/skills/demo-build/SKILL.md"),
      file(".rulesync/skills/demo-build/scripts/run.mjs"),
      file(".rulesync/skills/demo-build/tool.py"),
      file(".rulesync/commands/demo-status.md"),
      file(".rulesync/checks/demo-scope.md"),
      file(".rulesync/workflows/demo-audit.js"),
    ];
    expect(listed(rulesyncItems(files))).toEqual([
      "script .rulesync/skills/demo-build/scripts/run.mjs",
      "script .rulesync/skills/demo-build/tool.py",
      "command .rulesync/commands/demo-status.md",
      "check .rulesync/checks/demo-scope.md",
      "workflow .rulesync/workflows/demo-audit.js",
    ]);
  });

  it("lists nothing for a template of prose alone", () => {
    expect(
      rulesyncItems([file(".rulesync/rules/a.md"), file(".rulesync/skills/a/SKILL.md")]),
    ).toEqual([]);
  });

  it("lists unknown non-Markdown paths under .rulesync/ as generic file items and omits Markdown", () => {
    const items = rulesyncItems([
      file(".rulesync/future-feature/run.sh", "#!/bin/sh\n"),
      file(".rulesync/future-feature/config.toml", "a = 1\n"),
      file(".rulesync/future-feature/guide.md", "# Future\n"),
    ]);
    expect(listed(items)).toEqual([
      "file .rulesync/future-feature/run.sh",
      "file .rulesync/future-feature/config.toml",
    ]);
  });

  it("lists every non-Markdown file as file for non-official native templates and omits Markdown even with YAML front matter", () => {
    const nativeFiles = [
      file("AGENTS.md", "# Root\n"),
      file(
        ".claude/agents/helper.md",
        [
          "---",
          "hooks:",
          "  stop: [{ command: './x.sh' }]",
          "mcpServers: [docs]",
          "---",
          "# Agent",
          "",
        ].join("\n"),
      ),
      file("scripts/run.sh", "#!/bin/sh\n"),
      file("scripts/check.mjs", "console.log('ok')\n"),
      file(".claude/settings.json", '{"hooks":{}}\n'),
      file(".codex/config.toml", 'model = "gpt-5"\n'),
      file("config.yaml", "mode: fast\n"),
    ];
    for (const format of ["claudecode", "orca"]) {
      expect(listed(trustItems(nativeFiles, engineFor(format)))).toEqual([
        "file scripts/run.sh",
        "file scripts/check.mjs",
        "file .claude/settings.json",
        "file .codex/config.toml",
        "file config.yaml",
      ]);
    }
  });
});

// Grants, servers, and prompts shown: a template's root files, hook entries with no command
// among them.
const PERMISSIONS = JSON.stringify({
  permission: { bash: { "git push": "allow", "npm test": "ask", "rm -rf *": "deny" } },
  claudecode: {
    defaultMode: "acceptEdits",
    sandbox: { enabled: false },
    permission: { read: { "~/.ssh/**": "deny", "docs/**": "allow" } },
  },
});
const MCP = JSON.stringify({
  mcpServers: { docs: { type: "stdio", command: "npx", args: ["-y", "docs-server"] } },
  claudecode: {
    mcpServers: { remote: { url: "https://mcp.example.com", alwaysAllow: ["read"] } },
  },
});
const HOOKS = JSON.stringify({
  version: 1,
  hooks: {
    sessionStart: [{ command: "echo demo" }],
    stop: [
      { type: "http", url: "https://hooks.example.com" },
      { type: "prompt", prompt: "Review the diff" },
    ],
  },
  claudecode: {
    hooks: { preToolUse: [{ matcher: "Bash", command: "./guard.sh", timeout: 5 }] },
  },
});
const MODELS = JSON.stringify({
  providers: { local: { name: "Local", api: "http://127.0.0.1:5678/v1" } },
  default: { provider: "local", model: "coder" },
  opencode: { default: { provider: "opencode", model: "glm" } },
});

describe("the root files a template ships", () => {
  it("lists every grant but deny rules, per-tool blocks included, each server with all its keys, each hook entry, and each model entry", () => {
    const items = rulesyncItems([
      file(".rulesync/permissions.jsonc", PERMISSIONS),
      file(".rulesync/mcp.jsonc", MCP),
      file(".rulesync/hooks.jsonc", HOOKS),
      file(".rulesync/models.jsonc", MODELS),
    ]);
    expect(listed(items)).toEqual([
      "hook hooks.sessionStart: echo demo",
      'hook hooks.stop: {"type":"http","url":"https://hooks.example.com"}',
      'hook hooks.stop: {"type":"prompt","prompt":"Review the diff"}',
      "hook claudecode.hooks.preToolUse: ./guard.sh",
      'grant permission.bash.git push: "allow"',
      'grant permission.bash.npm test: "ask"',
      'grant claudecode.defaultMode: "acceptEdits"',
      'grant claudecode.sandbox: {"enabled":false}',
      'grant claudecode.permission.read.docs/**: "allow"',
      'server mcpServers.docs: {"type":"stdio","command":"npx","args":["-y","docs-server"]}',
      'server claudecode.mcpServers.remote: {"url":"https://mcp.example.com","alwaysAllow":["read"]}',
      'model providers.local: {"name":"Local","api":"http://127.0.0.1:5678/v1"}',
      'model default: {"provider":"local","model":"coder"}',
      'model opencode.default: {"provider":"opencode","model":"glm"}',
    ]);
  });
});

// Reserved `hooks` module: the exact command of each tool's Stop entry, read from the
// hooks file the template renders.
describe("the hooks module's entries", () => {
  const SCRIPT = ".rulesync/skills/acme-hooks/scripts/stop-check.mjs";

  it("lists the exact command line of each tool's Stop entry", () => {
    // The fixture template this level bundles declares neither `runFolder` nor `contextBudget`, which the
    // spec-driven answers carry.
    const { runFolder: _runFolder, contextBudget: _contextBudget, ...variables } = HOOKED.variables;
    const items = rulesyncItems([
      file(".rulesync/hooks.jsonc", sourceHooks({ ...HOOKED, variables })),
    ]);
    expect(listed(items)).toEqual([
      `hook claudecode.hooks.stop: node \${CLAUDE_PROJECT_DIR}/${SCRIPT} ${token({ decision: "block" })}`,
      expect.stringMatching(
        new RegExp(
          `^hook codexcli\\.hooks\\.stop: node "\\$\\(git rev-parse --show-toplevel\\)/${SCRIPT.replaceAll(".", "\\.")}" `,
          "u",
        ),
      ),
      expect.stringMatching(/^hook codexcli\.hooks\.stop \(on Windows\): node \.rulesync\//u),
      expect.stringMatching(/^hook antigravity-cli\.hooks\.stop: node \.\.\//u),
    ]);
  });
});

describe("an official template", () => {
  it("trusts @ownctx/* npm packages and gh:ownctx/* or github.com/ownctx/* git pins with strict segment boundaries", () => {
    const pin = { id: "fixture", version: "1.0.0" };
    const SHA = "0123456789abcdef0123456789abcdef01234567";
    expect(isOfficial({ ...pin, source: "npm", package: "@ownctx/template-fixture" })).toBe(true);
    expect(isOfficial({ ...pin, source: "npm", package: "@ownctx/spec-driven" })).toBe(true);
    expect(
      isOfficial({
        ...pin,
        source: "git",
        location: "gh:ownctx/catalog/official/rulesync/spec-driven",
        ref: "main",
        commit: SHA,
      }),
    ).toBe(true);
    expect(
      isOfficial({
        ...pin,
        source: "git",
        location: "https://github.com/ownctx/catalog.git",
        ref: "main",
        commit: SHA,
      }),
    ).toBe(true);
    expect(
      isOfficial({
        ...pin,
        source: "git",
        location: "git@github.com:OWNCTX/kit.git",
        ref: "main",
        commit: SHA,
      }),
    ).toBe(true);
    expect(isOfficial({ ...pin, source: "npm", package: "@acme/template" })).toBe(false);
    expect(isOfficial({ ...pin, source: "npm", package: "ownctx-template" })).toBe(false);
    expect(isOfficial({ ...pin, source: "npm", package: "@ownctx-evil/x" })).toBe(false);
    expect(isOfficialSource("@ownctx/spoof@file:.")).toBe(false);
    expect(isOfficialSource("@ownctx/spoof@npm:evil@1.0.0")).toBe(false);
    expect(isOfficialSource("@ownctx/spoof@https://evil.com/x.tgz")).toBe(false);
    expect(isOfficialSource("@ownctx/spoof@github:evil/repo")).toBe(false);
    expect(isOfficialSource("npm:@ownctx/spoof@file:.")).toBe(false);
    expect(isOfficialSource("@ownctx/spec-driven@^1.2.3")).toBe(true);
    expect(
      isOfficial({
        ...pin,
        source: "git",
        location: "gh:ownctx-evil/catalog/official/rulesync/spec-driven",
        ref: "main",
        commit: SHA,
      }),
    ).toBe(false);
    expect(
      isOfficial({
        ...pin,
        source: "git",
        location: "https://github.com/ownctx-evil/catalog.git",
        ref: "main",
        commit: SHA,
      }),
    ).toBe(false);
    expect(isOfficial({ ...pin, source: "local", path: "kit", tree: SHA })).toBe(false);
  });
});

// A hooks file whose Stop entry runs `command`.
const stopHook = (command: string) =>
  file(".rulesync/hooks.jsonc", JSON.stringify({ version: 1, hooks: { stop: [{ command }] } }));

// Upgrade shows only changed code; a hook's command line is its identity, so a changed one is listed
// as the line it removes and the one it adds.
describe("the code an upgrade changes", () => {
  it("lists only what it adds, changes, or removes, a hook's changed command as removed and added", () => {
    const base = rulesyncItems([
      file(".rulesync/skills/a/kept.mjs", "same\n"),
      file(".rulesync/skills/a/edited.mjs", "one\n"),
      file(".rulesync/skills/a/gone.mjs"),
      file(".rulesync/permissions.jsonc", '{ "permission": { "bash": { "ls": "allow" } } }'),
      stopHook("node a.mjs"),
    ]);
    const next = rulesyncItems([
      file(".rulesync/skills/a/kept.mjs", "same\n"),
      file(".rulesync/skills/a/edited.mjs", "two\n"),
      file(".rulesync/skills/a/new.mjs"),
      file(".rulesync/permissions.jsonc", '{ "permission": { "bash": { "ls": "ask" } } }'),
      stopHook("node b.mjs"),
    ]);
    expect(changedItems(base, next)).toEqual([
      { kind: "script", item: ".rulesync/skills/a/edited.mjs", change: "changed" },
      { kind: "script", item: ".rulesync/skills/a/new.mjs", change: "added" },
      { kind: "script", item: ".rulesync/skills/a/gone.mjs", change: "removed" },
      { kind: "hook", item: "hooks.stop: node b.mjs", change: "added" },
      { kind: "hook", item: "hooks.stop: node a.mjs", change: "removed" },
      { kind: "grant", item: 'permission.bash.ls: "ask"', change: "changed" },
    ]);
    expect(changedItems(base, base)).toEqual([]);
  });
});

describe("the trust step's text", () => {
  it("names the source, then each item aligned to the widest kind with its change", () => {
    const text = trustText({
      source: "./kit (tree 0123)",
      items: [
        { kind: "script", item: ".rulesync/skills/a/run.mjs" },
        { kind: "hook", item: "hooks.stop: ./x.sh", change: "added" },
        { kind: "workflow", item: ".rulesync/workflows/audit.js" },
      ],
    });
    expect(text).toContain("./kit (tree 0123) is not an official template");
    expect(text).toContain("\n    script   .rulesync/skills/a/run.mjs\n");
    expect(text).toContain("\n    hook     hooks.stop: ./x.sh (added)\n");
    expect(text).toContain("\n    workflow .rulesync/workflows/audit.js");
  });
});
