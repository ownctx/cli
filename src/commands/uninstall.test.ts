// `ownctx uninstall [templates...]` in process with real git and rulesync: refusals, clean and
// partial multi-template uninstalls, conflict staging vs `--discard-edits`/TTY `select`, user-scope
// shared-config protection, `info/exclude` cleanup, and `--dry-run`/`--diff`/`--json`.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import * as v from "valibot";
import { describe, expect, it, vi } from "vite-plus/test";
import { cli, terminal } from "../../test/helpers/in-process.ts";
import { committed, edit, initializedOnce } from "../../test/helpers/modes-project.ts";
import { contents, has, PROJECT, read } from "../../test/helpers/project.ts";
import { RECORD, RECORD_LOCAL, v3RecordedIn } from "../../test/helpers/record.ts";
import { sandbox } from "../../test/helpers/sandbox.ts";
import { basePathFor } from "../../test/helpers/upgrade-older.ts";
import { confirm, select } from "../core/prompts.ts";

vi.mock(import("../core/prompts.ts"));

const ignoreOnce = initializedOnce(["--generated", "ignore", "--harness", "claudecode"]);
const commitOnce = initializedOnce(["--generated", "commit", "--harness", "claudecode"]);
const FIXTURE_BASE = basePathFor("fixture");

const FeaturesSchema = v.looseObject({ features: v.array(v.string()) });
const McpSchema = v.looseObject({ mcpServers: v.record(v.string(), v.unknown()) });
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

async function seedConflict(root: string, rel: string, content = "conflict\n"): Promise<void> {
  const file = join(root, ".ownctx/conflicts/files", ...rel.split("/"));
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(join(root, ".ownctx/conflicts/.gitignore"), "*\n");
  await writeFile(join(root, ".ownctx/conflicts/PROCEDURE.md"), "# Procedure\n");
  await writeFile(file, content);
}

describe("refusals and per-template base guard", () => {
  it("exits 1 with NO_RECORD when no record exists, writing nothing", async () => {
    await using project = await createFixture(PROJECT);
    const refused = cli(project.path, ["uninstall", "--yes"]);
    await expect(refused).rejects.toMatchObject({ code: "NO_RECORD", exitCode: 1 });
    await expect(refused).rejects.toThrow(".ownctx/record.json");
    expect(contents(project.path)).toEqual(PROJECT);
  });

  it("refuses off-TTY without --yes (exit 2) and refuses pending conflicts unless --force", async () => {
    await using project = await committed(commitOnce);
    const root = project.project;
    terminal(false);
    const before = contents(root);

    await expect(cli(root, ["uninstall"])).rejects.toMatchObject({
      code: "NO_TERMINAL",
      exitCode: 2,
    });
    expect(contents(root)).toEqual(before);

    await seedConflict(root, ".rulesync/rules/project-core.md");
    await expect(cli(root, ["uninstall", "--yes"])).rejects.toMatchObject({
      code: "PENDING_CONFLICTS",
      exitCode: 1,
    });
    expect(has(root, RECORD)).toBe(true);
  });

  it("refuses missing or mismatched .ownctx/bases/<id>.json, and --force removes only .ownctx/ metadata with a warning", async () => {
    await using project = await committed(commitOnce);
    const root = project.project;

    // Tamper with base -> hash mismatch refusal.
    await writeFile(join(root, FIXTURE_BASE), '{"files":{}}\n');
    await expect(cli(root, ["uninstall", "--yes"])).rejects.toMatchObject({
      code: "INVALID_BASE",
      exitCode: 1,
    });
    expect(has(root, ".rulesync/rules/project-core.md")).toBe(true);
    expect(has(root, RECORD)).toBe(true);

    // Missing base -> refusal without --force.
    await unlink(join(root, FIXTURE_BASE));
    await expect(cli(root, ["uninstall", "--yes"])).rejects.toMatchObject({
      code: "INVALID_BASE",
      exitCode: 1,
    });
    expect(has(root, ".rulesync/rules/project-core.md")).toBe(true);

    // With --force: warns and removes only .ownctx/ metadata, leaving project files untouched.
    const out = await cli(root, ["uninstall", "--force", "--yes"]);
    expect(out.warnings().join("\n")).toContain("Warning:");
    expect(out.warnings().join("\n")).toContain(".ownctx/");
    expect(has(root, ".ownctx")).toBe(false);
    expect(has(root, ".rulesync/rules/project-core.md")).toBe(true);
    expect(has(root, "rulesync.jsonc")).toBe(true);
    expect(has(root, "CLAUDE.md")).toBe(true);
  });
});

describe("clean project uninstall across modes", () => {
  it("uninstalls rulesync + ignore cleanly, removes rulesync.local.jsonc and .git/info/exclude block, and keeps .ownctx/templates/", async () => {
    await using project = await committed(ignoreOnce);
    const root = project.project;
    await mkdir(join(root, ".ownctx/templates/team"), { recursive: true });
    await writeFile(join(root, ".ownctx/templates/team/manifest.json"), '{"id":"team"}\n');
    await mkdir(join(root, ".ownctx/setup/fixture"), { recursive: true });
    await writeFile(join(root, ".ownctx/setup/fixture/setup.md"), "Setup prompt.\n");
    await writeFile(join(root, ".ownctx/setup/fixture/hooks.md"), "Hooks prompt.\n");
    await writeFile(
      join(root, ".gitignore"),
      "node_modules/\n\n# Generated by Rulesync\nCLAUDE.md\n# End of Rulesync\n",
    );
    expect(has(root, "rulesync.local.jsonc")).toBe(true);
    expect(read(root, ".git/info/exclude")).toContain("# Generated by Rulesync");

    await cli(root, ["uninstall", "--yes"]);

    expect(has(root, ".rulesync")).toBe(false);
    expect(has(root, "CLAUDE.md")).toBe(false);
    expect(has(root, "rulesync.jsonc")).toBe(false);
    expect(has(root, "rulesync.local.jsonc")).toBe(false);
    expect(has(root, RECORD)).toBe(false);
    expect(has(root, FIXTURE_BASE)).toBe(false);
    expect(has(root, ".ownctx/setup")).toBe(false);
    expect(read(root, ".ownctx/templates/team/manifest.json")).toBe('{"id":"team"}\n');
    expect(read(root, ".gitignore")).toBe("node_modules/\n");
    expect(read(root, ".git/info/exclude")).not.toContain("# Generated by Rulesync");
  });

  it("keeps customized rulesync.jsonc, strips fenced root files, and reverse-merges shared JSON/JSONC", async () => {
    await using project = await committed(commitOnce);
    const root = project.project;

    await edit(root, "rulesync.jsonc", (text) =>
      text.replace(/\}\s*$/u, ',\n  "verbose": true\n}\n'),
    );
    await writeFile(
      join(root, "CLAUDE.md"),
      "# Team Notes\n\n<!-- Generated by Rulesync -->\n# Template Rules\n<!-- End of Rulesync -->\n",
    );
    await writeFile(
      join(root, ".gitignore"),
      "# Generated by Rulesync\nCLAUDE.md\n# End of Rulesync\n",
    );

    await cli(root, ["uninstall", "--yes"]);

    expect(has(root, ".rulesync")).toBe(false);
    expect(has(root, ".ownctx")).toBe(false);
    expect(has(root, ".gitignore")).toBe(false);
    expect(has(root, "rulesync.jsonc")).toBe(true);
    expect(read(root, "rulesync.jsonc")).toContain('"verbose": true');
    expect(read(root, "CLAUDE.md")).toBe("# Team Notes\n");
  });

  it("uninstalls a native template with declarative merge, preserving user entries/comments and deleting empty merged JSON", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        "kit/manifest.json": JSON.stringify({
          id: "native-merge-kit",
          version: "1.0.0",
          format: "claudecode",
          files: [
            { source: "CLAUDE.md" },
            {
              source: "settings.json",
              path: ".claude/settings.json",
              merge: { hooks: { "*": "items" }, "*": "keyed" },
            },
            {
              source: "empty-merge.json",
              path: ".claude/empty-merge.json",
              merge: "json",
            },
          ],
        }),
        "kit/files/CLAUDE.md": "# Native Kit\n",
        "kit/files/settings.json": json({
          hooks: { PreToolUse: [{ matcher: "Bash", command: "kit-hook" }] },
        }),
        "kit/files/empty-merge.json": json({ tplKey: "value" }),
        ".claude/settings.json": `{
  // Keep this team comment
  "env": { "TEAM": "yes" },
  "hooks": {
    "PreToolUse": [
      { "matcher": "Write", "command": "team-hook" }
    ]
  }
}
`,
      },
    });
    const root = project.project;

    await cli(root, ["install", "./kit", "--yes", "--trust"]);
    expect(read(root, ".claude/settings.json")).toContain("kit-hook");
    expect(read(root, ".claude/settings.json")).toContain("team-hook");
    expect(has(root, ".claude/empty-merge.json")).toBe(true);

    await cli(root, ["uninstall", "--yes"]);

    expect(has(root, "CLAUDE.md")).toBe(false);
    expect(has(root, ".claude/empty-merge.json")).toBe(false);
    expect(has(root, ".ownctx")).toBe(false);
    const remaining = read(root, ".claude/settings.json");
    expect(remaining).toContain("// Keep this team comment");
    expect(remaining).toContain('"TEAM": "yes"');
    expect(remaining).toContain("team-hook");
    expect(remaining).not.toContain("kit-hook");
  });
});

describe("safe-by-default modified file staging, TTY select, and --discard-edits", () => {
  it("keeps locally modified text and binary files on disk, stages them in .ownctx/conflicts/ with uninstall PROCEDURE.md, and exits 1 by default on --yes", async () => {
    await using project = await committed(commitOnce);
    const root = project.project;
    const binaryBytes = Buffer.from([0x00, 0x7f, 0x45, 0x4c, 0x46, 0x00]);
    await edit(root, ".rulesync/rules/project-core.md", (text) => `${text}\nKeep this edit.\n`);
    await writeFile(join(root, ".rulesync/skills/project-setup/SKILL.md"), binaryBytes);

    const refused = cli(root, ["uninstall", "--yes"]);
    await expect(refused).rejects.toMatchObject({ code: "CONFLICTS", exitCode: 1 });

    expect(has(root, RECORD)).toBe(false);
    expect(has(root, FIXTURE_BASE)).toBe(false);
    expect(has(root, "rulesync.jsonc")).toBe(false);
    expect(read(root, ".rulesync/rules/project-core.md")).toContain("Keep this edit.");
    expect(readFileSync(join(root, ".rulesync/skills/project-setup/SKILL.md"))).toEqual(
      binaryBytes,
    );
    expect(has(root, ".ownctx/conflicts/files/.rulesync/rules/project-core.md")).toBe(true);
    expect(has(root, ".ownctx/conflicts/files/.rulesync/skills/project-setup/SKILL.md")).toBe(true);
    const procedure = read(root, ".ownctx/conflicts/PROCEDURE.md");
    expect(procedure).toContain("ownctx uninstall");
    expect(procedure).toContain(".rulesync/rules/project-core.md");
    expect(procedure).toContain("binary");
  });

  it("warns and deletes locally modified template files with --discard-edits --yes, exiting 0", async () => {
    await using project = await committed(commitOnce);
    const root = project.project;
    await edit(root, ".rulesync/rules/project-core.md", (text) => `${text}\nTeam customization.\n`);

    const out = await cli(root, ["uninstall", "--yes", "--discard-edits"]);
    expect(out.exitCode()).toBe(0);
    expect(out.warnings().join("\n")).toContain("Warning:");
    expect(out.warnings().join("\n")).toContain(".rulesync/rules/project-core.md");
    expect(has(root, ".rulesync/rules/project-core.md")).toBe(false);
    expect(has(root, ".ownctx")).toBe(false);
  });

  it("prompts on a TTY with keep-edits vs discard vs cancel, and confirm when clean", async () => {
    await using project = await committed(commitOnce);
    const root = project.project;
    await edit(root, ".rulesync/rules/project-core.md", (text) => `${text}\nTeam note.\n`);
    const before = contents(root);
    terminal(true);

    // Cancel -> exit 130, nothing written.
    vi.mocked(select).mockResolvedValueOnce("cancel");
    await expect(cli(root, ["uninstall"])).rejects.toMatchObject({
      code: "CANCELED",
      exitCode: 130,
    });
    expect(contents(root)).toEqual(before);

    // Choose keep-edits -> leaves modified file intact, stages in .ownctx/conflicts/, exits 1.
    vi.mocked(select).mockResolvedValueOnce("keep-edits");
    await expect(cli(root, ["uninstall"])).rejects.toMatchObject({
      code: "CONFLICTS",
      exitCode: 1,
    });
    expect(read(root, ".rulesync/rules/project-core.md")).toContain("Team note.");
    expect(has(root, ".ownctx/conflicts/files/.rulesync/rules/project-core.md")).toBe(true);
    expect(has(root, RECORD)).toBe(false);

    // Choose discard on a fresh dirty project -> deletes modified file, exits 0.
    await using dirty = await committed(commitOnce);
    await edit(dirty.project, ".rulesync/rules/project-core.md", (text) => `${text}\nEdit.\n`);
    terminal(true);
    vi.mocked(select).mockResolvedValueOnce("discard");
    await cli(dirty.project, ["uninstall"]);
    expect(has(dirty.project, ".rulesync/rules/project-core.md")).toBe(false);
    expect(has(dirty.project, ".ownctx")).toBe(false);

    // Clean project on TTY uses confirm.
    await using clean = await committed(commitOnce);
    terminal(true);
    vi.mocked(confirm).mockResolvedValueOnce(true);
    await cli(clean.project, ["uninstall"]);
    expect(has(clean.project, ".ownctx")).toBe(false);
  });
});

describe("multi-template partial uninstall and gitignored exclude cleanup", () => {
  it("partially uninstalls 1 of 2 rulesync templates preserving remaining template files/fences/shared JSON and recomputing rulesync.jsonc, then tears down on last removal", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        "rs-a/manifest.json": JSON.stringify({
          id: "rs-a",
          version: "1.0.0",
          format: "rulesync",
          files: [{ source: "rules/a-rule.md" }, { source: "mcp.jsonc" }],
        }),
        "rs-a/files/rules/a-rule.md":
          '---\nroot: true\ntargets: ["*"]\ndescription: "A root"\n---\n\n# Rule A\n',
        "rs-a/files/mcp.jsonc": json({ mcpServers: { serverA: { command: "a-mcp" } } }),
        "rs-b/manifest.json": JSON.stringify({
          id: "rs-b",
          version: "1.0.0",
          format: "rulesync",
          files: [{ source: "rules/b-rule.md" }, { source: "skills/b-skill/SKILL.md" }],
        }),
        "rs-b/files/rules/b-rule.md":
          '---\ntargets: ["*"]\ndescription: "B rule"\n---\n\n# Rule B\n',
        "rs-b/files/skills/b-skill/SKILL.md":
          '---\nname: b-skill\ndescription: "B skill"\ntargets: ["*"]\n---\n\n# Skill B\n',
        "native-c/manifest.json": JSON.stringify({
          id: "native-c",
          version: "1.0.0",
          format: "claudecode",
          files: [
            { source: "mcp.json", path: ".mcp.json", merge: { mcpServers: { "*": "keyed" } } },
          ],
        }),
        "native-c/files/mcp.json": json({ mcpServers: { serverC: { command: "c-mcp" } } }),
      },
    });
    const root = project.project;

    await cli(root, [
      "install",
      "./rs-a",
      "--generated",
      "commit",
      "--harness",
      "claudecode",
      "--yes",
      "--trust",
    ]);
    await cli(root, [
      "install",
      "./rs-b",
      "--generated",
      "commit",
      "--harness",
      "claudecode",
      "--yes",
    ]);
    await cli(root, ["install", "./native-c", "--yes", "--trust"]);
    await project.commit("installed rs-a, rs-b, native-c");

    // Off-TTY with 2+ installed templates and no target or --all refuses with exit 2.
    await expect(cli(root, ["uninstall", "--yes"])).rejects.toMatchObject({
      code: "AMBIGUOUS_TEMPLATE",
      exitCode: 2,
    });

    // Locally edit rs-a's rule, then uninstall rs-a with `--discard-edits`: rs-b and native-c stay intact!
    await edit(root, ".rulesync/rules/a-rule.md", (text) => `${text}\nEdited A.\n`);
    const partial = await cli(root, ["uninstall", "rs-a", "--yes", "--discard-edits"]);
    expect(partial.exitCode()).toBe(0);
    expect(partial.warnings().join("\n")).toContain(".rulesync/rules/a-rule.md");
    expect(has(root, ".rulesync/rules/a-rule.md")).toBe(false);
    expect(has(root, ".rulesync/mcp.jsonc")).toBe(false);
    // Remaining `rs-b` stays intact, `rulesync.jsonc` drops `mcp` feature and keeps `rules`/`skills`.
    expect(has(root, "rulesync.jsonc")).toBe(true);
    const config = v.parse(FeaturesSchema, JSON.parse(read(root, "rulesync.jsonc")));
    expect(config.features).not.toContain("mcp");
    expect(config.features).toContain("skills");
    expect(has(root, ".rulesync/rules/b-rule.md")).toBe(true);
    expect(has(root, ".claude/skills/b-skill/SKILL.md")).toBe(true);
    // Shared `.mcp.json` keeps `native-c`'s entry `serverC` while dropping `serverA`!
    expect(v.parse(McpSchema, JSON.parse(read(root, ".mcp.json"))).mcpServers).toEqual({
      serverC: { command: "c-mcp" },
    });
    expect(Object.keys(v3RecordedIn(root, RECORD).templates).toSorted()).toEqual([
      "native-c",
      "rs-b",
    ]);

    // Uninstall remaining templates via `--all --yes`: last rulesync template tears down rulesync.jsonc!
    await cli(root, ["uninstall", "--all", "--yes"]);
    expect(has(root, "rulesync.jsonc")).toBe(false);
    expect(has(root, ".rulesync")).toBe(false);
    expect(has(root, ".ownctx")).toBe(false);
  });

  it("strips only the uninstalled gitignored template's entries from .git/info/exclude", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        "git-a/manifest.json": JSON.stringify({
          id: "git-a",
          version: "1.0.0",
          format: "claudecode",
          files: [{ source: "a.md", path: ".claude/rules/git-a.md" }],
        }),
        "git-a/files/a.md": "# Git A\n",
        "git-b/manifest.json": JSON.stringify({
          id: "git-b",
          version: "1.0.0",
          format: "claudecode",
          files: [{ source: "b.md", path: ".claude/rules/git-b.md" }],
        }),
        "git-b/files/b.md": "# Git B\n",
      },
    });
    const root = project.project;

    await cli(root, ["install", "./git-a", "--gitignored", "--yes"]);
    await cli(root, ["install", "./git-b", "--gitignored", "--yes"]);
    expect(Object.keys(v3RecordedIn(root, RECORD_LOCAL).templates).toSorted()).toEqual([
      "git-a",
      "git-b",
    ]);

    await cli(root, ["uninstall", "git-a", "--yes"]);
    expect(has(root, ".claude/rules/git-a.md")).toBe(false);
    expect(has(root, ".claude/rules/git-b.md")).toBe(true);
    expect(has(root, RECORD_LOCAL)).toBe(true);
    const exclude = readFileSync(join(root, ".git/info/exclude"), "utf8");
    expect(exclude).not.toContain(".claude/rules/git-a.md");
    expect(exclude).toContain(".claude/rules/git-b.md");
    expect(exclude).toContain(".ownctx/record.local.json");
  });
});

describe("user-scope uninstall (--scope user / -u)", () => {
  it("cleans hash-matched global copies, strips fenced block, reverse-merges shared user settings without deleting it, and preserves third-party skills and user roots", async () => {
    await using project = await sandbox({
      files: {
        "kit/manifest.json": JSON.stringify({
          id: "user-uninstall-kit",
          version: "1.0.0",
          format: "rulesync",
          scope: "user",
          files: [
            { source: "rules/root.md" },
            { source: "skills/kit-skill/SKILL.md" },
            { source: "hooks.jsonc" },
          ],
        }),
        "kit/files/rules/root.md":
          '---\nroot: true\ntargets: ["*"]\ndescription: "Global root"\n---\n\n# Kit Global Rule\n',
        "kit/files/skills/kit-skill/SKILL.md":
          '---\nname: kit-skill\ndescription: "Kit skill"\ntargets: ["*"]\n---\n\n# Kit Skill\n',
        "kit/files/hooks.jsonc": json({
          version: 1,
          hooks: { sessionStart: [{ command: "kit-global-hook" }] },
        }),
      },
    });

    const userDir = join(project.home, "user-uninstall");
    const claudeDir = join(project.home, ".claude");
    mkdirSync(join(claudeDir, "skills/third-party"), { recursive: true });
    await writeFile(join(claudeDir, "settings.json"), json({ model: "opus" }));
    await writeFile(
      join(claudeDir, "skills/third-party/SKILL.md"),
      "---\nname: third-party\n---\n# Unowned Skill\n",
    );
    vi.stubEnv("OWNCTX_USER_DIR", userDir);
    vi.stubEnv("CLAUDE_CONFIG_DIR", claudeDir);

    await cli(project.project, [
      "install",
      "./kit",
      "--scope",
      "user",
      "--harness",
      "claudecode",
      "--yes",
      "--trust",
    ]);
    expect(has(userDir, ".ownctx/generated.json")).toBe(true);
    expect(existsSync(join(claudeDir, "skills/kit-skill/SKILL.md"))).toBe(true);
    const afterInitClaude = readFileSync(join(claudeDir, "CLAUDE.md"), "utf8");
    expect(afterInitClaude).toContain("<!-- Generated by Rulesync -->");
    await writeFile(
      join(claudeDir, "CLAUDE.md"),
      `# My Personal Global Rules\n\n${afterInitClaude}`,
    );
    const afterInitSettings = readFileSync(join(claudeDir, "settings.json"), "utf8");
    expect(afterInitSettings).toContain("kit-global-hook");
    await writeFile(
      join(claudeDir, "settings.json"),
      afterInitSettings.replace("{\n", "{\n  // Personal comment\n"),
    );

    const out = await cli(project.project, ["uninstall", "-u", "--yes"]);
    expect(out.stdout()).toContain(`Target: ${userDir}`);

    expect(has(userDir, ".ownctx")).toBe(false);
    expect(has(userDir, ".rulesync")).toBe(false);
    expect(has(userDir, "rulesync.jsonc")).toBe(false);
    expect(existsSync(join(claudeDir, "skills/kit-skill"))).toBe(false);
    expect(readFileSync(join(claudeDir, "skills/third-party/SKILL.md"), "utf8")).toContain(
      "Unowned Skill",
    );

    const claudeMd = readFileSync(join(claudeDir, "CLAUDE.md"), "utf8");
    expect(claudeMd).toContain("# My Personal Global Rules");
    expect(claudeMd).not.toContain("Kit Global Rule");
    expect(claudeMd).not.toContain("Generated by Rulesync");

    const settings = readFileSync(join(claudeDir, "settings.json"), "utf8");
    expect(settings).toContain("// Personal comment");
    expect(settings).toContain('"model": "opus"');
    expect(settings).not.toContain("kit-global-hook");

    expect(existsSync(project.home)).toBe(true);
    expect(existsSync(claudeDir)).toBe(true);
  });

  it("never deletes an empty shared user config file or prunes protected user roots on native --scope user uninstall", async () => {
    await using project = await sandbox({
      files: {
        "native-user/manifest.json": JSON.stringify({
          id: "native-user-kit",
          version: "1.0.0",
          format: "claudecode",
          scope: "user",
          files: [
            { source: "settings.json", path: ".claude/settings.json", merge: "json" },
            { source: "skill.md", path: ".claude/skills/only-skill/SKILL.md" },
          ],
        }),
        "native-user/files/settings.json": json({ theme: "dark" }),
        "native-user/files/skill.md": "# Only Skill\n",
      },
    });
    vi.stubEnv("OWNCTX_USER_DIR", project.home);

    await cli(project.project, ["install", "./native-user", "--scope", "user", "--yes", "--trust"]);
    expect(existsSync(join(project.home, ".claude/settings.json"))).toBe(true);
    expect(existsSync(join(project.home, ".claude/skills/only-skill/SKILL.md"))).toBe(true);

    await cli(project.project, ["uninstall", "--scope", "user", "--yes"]);

    expect(existsSync(join(project.home, ".claude/skills"))).toBe(false);
    expect(existsSync(join(project.home, ".claude"))).toBe(true);
    expect(existsSync(join(project.home, ".claude/settings.json"))).toBe(true);
    expect(readFileSync(join(project.home, ".claude/settings.json"), "utf8")).not.toContain(
      "theme",
    );
    expect(existsSync(project.home)).toBe(true);
  });
});

describe("dry-run, diff, and json modes", () => {
  it("--dry-run, --diff, and --dry-run --json write nothing to disk, and --yes --json reports applied", async () => {
    await using project = await committed(commitOnce);
    const root = project.project;
    const before = contents(root);

    const dry = await cli(root, ["uninstall", "--dry-run"]);
    expect(contents(root)).toEqual(before);
    expect(dry.stdout()).toContain("Dry run");

    const diff = await cli(root, ["uninstall", "--diff"]);
    expect(contents(root)).toEqual(before);
    expect(diff.stdout()).toContain("--- a/");
    expect(diff.stdout()).toContain("+++ b/");

    const dryJson = await cli(root, ["uninstall", "--dry-run", "--json"]);
    expect(contents(root)).toEqual(before);
    expect(dryJson.document()).toMatchObject({
      ok: true,
      command: "uninstall",
      applied: false,
      written: [],
      report: { scope: "project", mode: "rulesync" },
    });

    const appliedJson = await cli(root, ["uninstall", "--yes", "--json"]);
    expect(has(root, ".ownctx")).toBe(false);
    expect(has(root, ".rulesync")).toBe(false);
    expect(appliedJson.document()).toMatchObject({
      ok: true,
      command: "uninstall",
      applied: true,
      report: { scope: "project", mode: "rulesync" },
    });
  });
});
