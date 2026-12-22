// `ownctx module add|remove|list` in process with real git and rulesync: multi-template listing,
// `add` with setup guide, `--template` disambiguation/picker, user scope, shared JSON
// preservation, and safe removal protecting edited/stray files unless `--force`.
import { existsSync, mkdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import * as v from "valibot";
import { describe, expect, it, vi } from "vite-plus/test";
import { cli, terminal } from "../../test/helpers/in-process.ts";
import { edit } from "../../test/helpers/modes-project.ts";
import { contents, has, PROJECT, read } from "../../test/helpers/project.ts";
import { RECORD, v3RecordedIn } from "../../test/helpers/record.ts";
import { sandbox } from "../../test/helpers/sandbox.ts";
import { confirm, select } from "../core/prompts.ts";

vi.mock(import("../core/prompts.ts"));

const McpSchema = v.looseObject({
  mcpServers: v.record(v.string(), v.unknown()),
});

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const KIT_A = {
  "kit-a/manifest.json": JSON.stringify({
    id: "kit-a",
    version: "1.0.0",
    format: "rulesync",
    scope: "both",
    modules: {
      alpha: { description: "Alpha skill and mcp", setup: "alpha-setup.md" },
      shared: { description: "Shared module name in kit A" },
    },
    files: [
      { source: "rules/a-core.md" },
      { source: "skills/a-alpha/SKILL.md", module: "alpha" },
      { source: "mcp.jsonc", module: "alpha" },
      { source: "rules/a-shared.md", module: "shared" },
    ],
  }),
  "kit-a/files/rules/a-core.md":
    '---\nroot: true\ntargets: ["*"]\ndescription: "A core"\n---\n\n# Kit A Core\n',
  "kit-a/files/skills/a-alpha/SKILL.md":
    '---\nname: a-alpha\ndescription: "Alpha"\ntargets: ["*"]\n---\n\n# Alpha Skill\n',
  "kit-a/files/mcp.jsonc": json({ mcpServers: { sharedServer: { command: "shared-mcp" } } }),
  "kit-a/files/rules/a-shared.md":
    '---\ntargets: ["*"]\ndescription: "A shared"\n---\n\n# A Shared\n',
  "kit-a/alpha-setup.md": "Configure alpha for kit-a.\n",
};

const KIT_B = {
  "kit-b/manifest.json": JSON.stringify({
    id: "kit-b",
    version: "1.0.0",
    format: "claudecode",
    scope: "both",
    modules: {
      beta: { description: "Beta native rule" },
      shared: { description: "Shared module name in kit B" },
    },
    files: [
      { source: "mcp.json", path: ".mcp.json", merge: { mcpServers: { "*": "keyed" } } },
      { source: "beta.md", path: ".claude/rules/beta.md", module: "beta" },
      { source: "b-shared.md", path: ".claude/rules/b-shared.md", module: "shared" },
    ],
  }),
  "kit-b/files/mcp.json": json({
    mcpServers: {
      sharedServer: { command: "shared-mcp" },
      betaOnly: { command: "beta-mcp" },
    },
  }),
  "kit-b/files/beta.md": "# Beta Rule\n",
  "kit-b/files/b-shared.md": "# B Shared\n",
};

describe("ownctx module list, add, and multi-template resolution", () => {
  it("refuses module list without a record and lists available/active modules read-only across templates", async () => {
    await using empty = await createFixture(PROJECT);
    await expect(cli(empty.path, ["module", "list"])).rejects.toMatchObject({
      code: "NO_RECORD",
      exitCode: 1,
    });

    await using project = await sandbox({ files: { ...PROJECT, ...KIT_A, ...KIT_B } });
    const root = project.project;
    await cli(root, [
      "install",
      "./kit-a",
      "--generated",
      "commit",
      "--harness",
      "claudecode",
      "--yes",
    ]);
    await cli(root, ["install", "./kit-b", "--modules", "beta", "--yes", "--trust"]);
    await project.commit("installed kit-a and kit-b");

    const before = contents(root);
    const listed = await cli(root, ["module", "list"]);
    expect(listed.exitCode()).toBe(0);
    expect(listed.stdout()).toContain("kit-a [committed]:");
    expect(listed.stdout()).toContain("- alpha [off]");
    expect(listed.stdout()).toContain("kit-b [committed]:");
    expect(listed.stdout()).toContain("- beta [on]");
    expect(contents(root)).toEqual(before);

    const listedJson = await cli(root, ["module", "list", "--template", "kit-b", "--json"]);
    expect(listedJson.document()).toMatchObject({
      ok: true,
      command: "module list",
      applied: false,
      report: {
        templates: [
          {
            id: "kit-b",
            persistence: "committed",
            modules: [
              { name: "beta", active: true },
              { name: "shared", active: false },
            ],
          },
        ],
      },
    });
  });

  it("auto-resolves a unique module, writes setup prompt once, preserves native shared JSON, and disambiguates shared names via --template or TTY", async () => {
    await using project = await sandbox({ files: { ...PROJECT, ...KIT_A, ...KIT_B } });
    const root = project.project;
    await cli(root, [
      "install",
      "./kit-a",
      "--generated",
      "commit",
      "--harness",
      "claudecode",
      "--yes",
    ]);
    await cli(root, ["install", "./kit-b", "--yes", "--trust"]);
    await project.commit("installed kit-a and kit-b");

    // Unique module `alpha` auto-resolves to `kit-a`, writes setup prompt, runs Rulesync, preserves kit-b's `.mcp.json` entry.
    const added = await cli(root, ["module", "add", "alpha", "--yes", "--trust"]);
    expect(added.exitCode()).toBe(0);
    expect(added.stdout()).toContain("alpha is on.");
    expect(added.stdout()).toContain(".ownctx/setup/kit-a/alpha.md");
    expect(read(root, ".ownctx/setup/kit-a/alpha.md")).toContain("Configure alpha for kit-a.");
    expect(has(root, ".rulesync/skills/a-alpha/SKILL.md")).toBe(true);
    expect(has(root, ".claude/skills/a-alpha/SKILL.md")).toBe(true);
    expect(v3RecordedIn(root, RECORD).templates["kit-a"]?.modules).toEqual(["alpha"]);
    expect(v.parse(McpSchema, JSON.parse(read(root, ".mcp.json"))).mcpServers).toMatchObject({
      sharedServer: { command: "shared-mcp" },
      betaOnly: { command: "beta-mcp" },
    });

    // Ambiguous module `shared` refuses off-TTY naming `--template <id>` (exit 2).
    await project.commit("added alpha");
    const ambiguous = cli(root, ["module", "add", "shared", "--yes"]);
    await expect(ambiguous).rejects.toMatchObject({ code: "AMBIGUOUS_TEMPLATE", exitCode: 2 });
    await expect(ambiguous).rejects.toThrow("--template <id>");

    // Explicit `--template kit-b` resolves cleanly.
    await cli(root, ["module", "add", "shared", "--template", "kit-b", "--yes"]);
    expect(has(root, ".claude/rules/b-shared.md")).toBe(true);
    expect(v3RecordedIn(root, RECORD).templates["kit-b"]?.modules).toEqual(["shared"]);

    // On a TTY without `--template`, prompts via `select` to pick the template.
    await project.commit("added shared on kit-b");
    terminal(true);
    vi.mocked(select).mockResolvedValueOnce("kit-a");
    vi.mocked(confirm).mockResolvedValueOnce(true);
    await cli(root, ["module", "add", "shared"]);
    expect(has(root, ".rulesync/rules/a-shared.md")).toBe(true);
  });

  it("supports --scope user / -u for module add and remove", async () => {
    await using repo = await sandbox({ files: KIT_A });
    const userDir = join(repo.home, "mod-user");
    const claudeDir = join(repo.home, "mod-claude");
    mkdirSync(claudeDir, { recursive: true });
    vi.stubEnv("OWNCTX_USER_DIR", userDir);
    vi.stubEnv("CLAUDE_CONFIG_DIR", claudeDir);

    await cli(repo.project, ["install", "./kit-a", "-u", "--harness", "claudecode", "--yes"]);
    await cli(repo.project, ["module", "add", "alpha", "--scope", "user", "--yes", "--trust"]);
    expect(existsSync(join(claudeDir, "skills/a-alpha/SKILL.md"))).toBe(true);
    expect(has(userDir, ".ownctx/setup/kit-a/alpha.md")).toBe(true);

    await cli(repo.project, ["module", "remove", "alpha", "-u", "--yes"]);
    expect(existsSync(join(claudeDir, "skills/a-alpha/SKILL.md"))).toBe(false);
    expect(has(userDir, ".ownctx/setup/kit-a/alpha.md")).toBe(false);
  });
});

describe("ownctx module remove safety and shared JSON preservation", () => {
  it("deletes unmodified module files, dropped copies, and setup prompt while preserving shared JSON owned by another template", async () => {
    await using project = await sandbox({ files: { ...PROJECT, ...KIT_A, ...KIT_B } });
    const root = project.project;
    await cli(root, [
      "install",
      "./kit-a",
      "--generated",
      "commit",
      "--harness",
      "claudecode",
      "--modules",
      "alpha",
      "--yes",
      "--trust",
    ]);
    await cli(root, ["install", "./kit-b", "--yes", "--trust"]);
    await project.commit("installed kit-a (alpha) and kit-b");

    expect(has(root, ".rulesync/skills/a-alpha/SKILL.md")).toBe(true);
    expect(has(root, ".claude/skills/a-alpha/SKILL.md")).toBe(true);
    expect(has(root, ".ownctx/setup/kit-a/alpha.md")).toBe(true);

    const removed = await cli(root, ["module", "remove", "alpha", "--yes"]);
    expect(removed.exitCode()).toBe(0);
    expect(removed.stdout()).toContain("alpha is off.");
    expect(has(root, ".rulesync/skills/a-alpha")).toBe(false);
    expect(has(root, ".claude/skills/a-alpha")).toBe(false);
    expect(has(root, ".ownctx/setup/kit-a/alpha.md")).toBe(false);
    expect(v3RecordedIn(root, RECORD).templates["kit-a"]?.modules).toEqual([]);

    // `sharedServer` and `betaOnly` remain in `.mcp.json` because `kit-b` still owns them!
    expect(v.parse(McpSchema, JSON.parse(read(root, ".mcp.json"))).mcpServers).toMatchObject({
      sharedServer: { command: "shared-mcp" },
      betaOnly: { command: "beta-mcp" },
    });

    // Removing a module that is already off is a clean no-op (exit 0).
    const noop = await cli(root, ["module", "remove", "alpha", "--yes"]);
    expect(noop.exitCode()).toBe(0);
    expect(noop.stdout()).toContain("alpha is not on: nothing to remove.");
  });

  it("refuses to delete edited module files and stray files in removed skill folders unless --force is passed", async () => {
    await using project = await sandbox({ files: { ...PROJECT, ...KIT_A } });
    const root = project.project;
    await cli(root, [
      "install",
      "./kit-a",
      "--generated",
      "commit",
      "--harness",
      "claudecode",
      "--modules",
      "alpha",
      "--yes",
      "--trust",
    ]);

    // 1. User-edited module file refuses without --force.
    await edit(root, ".rulesync/skills/a-alpha/SKILL.md", (text) => `${text}\nTeam note.\n`);
    await project.commit("edit alpha skill");
    const beforeEdit = contents(root);
    const editedRefused = cli(root, ["module", "remove", "alpha", "--yes"]);
    await expect(editedRefused).rejects.toMatchObject({ code: "EDITED_FILES", exitCode: 1 });
    await expect(editedRefused).rejects.toThrow("a-alpha/SKILL.md");
    expect(contents(root)).toEqual(beforeEdit);

    // 2. Stray file inside removed skill folder also refuses without --force.
    await writeFile(join(root, ".rulesync/skills/a-alpha/stray.md"), "# Team stray note\n");
    await project.commit("add stray file");
    const beforeStray = contents(root);
    const strayRefused = cli(root, ["module", "remove", "alpha", "--yes"]);
    await expect(strayRefused).rejects.toMatchObject({ code: "EDITED_FILES", exitCode: 1 });
    await expect(strayRefused).rejects.toThrow("stray.md");
    expect(contents(root)).toEqual(beforeStray);

    // 3. Passing --force warns and removes both edited and stray files cleanly.
    const forced = await cli(root, ["module", "remove", "alpha", "--force", "--yes"]);
    expect(forced.exitCode()).toBe(0);
    expect(forced.warnings().join("\n")).toContain("stray.md");
    expect(has(root, ".rulesync/skills/a-alpha")).toBe(false);
  });
});
