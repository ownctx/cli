// `ownctx install [templates...]` (alias `init`) in process with real git and rulesync:
// multi-template batches, native rendering, user scope, non-Git dirs, `--gitignored` coexistence,
// `--no-metadata`, managed policy refusals, and collision/ownership guards.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as v from "valibot";
import { describe, expect, it, vi } from "vite-plus/test";
import { pathWithoutRulesync } from "../../test/helpers/env.ts";
import { FIXTURE_TEMPLATE } from "../../test/helpers/fixture-template.ts";
import { bareRepo } from "../../test/helpers/git-repos.ts";
import { cli, documentOf, terminal } from "../../test/helpers/in-process.ts";
import { contents, has, PROJECT, read } from "../../test/helpers/project.ts";
import { RECORD, RECORD_LOCAL, v3RecordedIn } from "../../test/helpers/record.ts";
import { sandbox } from "../../test/helpers/sandbox.ts";
import { basePathFor, hashOf } from "../../test/helpers/upgrade-older.ts";
import { confirm, multiselect, select, text } from "../core/prompts.ts";
import { withConfigPaths } from "../core/scope.ts";

vi.mock(import("../core/prompts.ts"));

const BaseFileSchema = v.object({
  files: v.record(v.string(), v.string()),
});

const GeneratedSchema = v.object({
  files: v.record(
    v.string(),
    v.object({
      sha256: v.string(),
      feature: v.string(),
      templates: v.array(v.string()),
    }),
  ),
});

const SettingsSchema = v.looseObject({
  env: v.optional(v.record(v.string(), v.string())),
  hooks: v.optional(v.record(v.string(), v.unknown())),
});

const McpSchema = v.looseObject({
  mcpServers: v.record(v.string(), v.unknown()),
});

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const PACK_A = {
  "pack-a/manifest.json": JSON.stringify({
    id: "pack-a",
    version: "1.0.0",
    format: "claudecode",
    setup: "setup.md",
    modules: {
      extras: { description: "extra rule", setup: "extras-setup.md" },
    },
    variables: {
      tag: { type: "string", default: "alpha" },
    },
    files: [
      { source: "CLAUDE.md" },
      { source: "extra.md", path: ".claude/rules/extra.md", module: "extras" },
    ],
  }),
  "pack-a/files/CLAUDE.md": "# Pack A ({{ tag }})\n",
  "pack-a/files/extra.md": "# Extra ({{ tag }})\n",
  "pack-a/setup.md": "Setup pack A for {{ tag }}.\n",
  "pack-a/extras-setup.md": "Setup extras for {{ tag }}.\n",
};

const PACK_B = {
  "pack-b/manifest.json": JSON.stringify({
    id: "pack-b",
    version: "1.0.0",
    format: "cursor",
    files: [{ source: "rule.mdc", path: ".cursor/rules/pack-b.mdc" }],
  }),
  "pack-b/files/rule.mdc": "# Pack B\n",
};

const RULESYNC_KIT = {
  "rs-kit/manifest.json": JSON.stringify({
    id: "rs-kit",
    version: "1.0.0",
    format: "rulesync",
    files: [{ source: "rules/rs-core.md" }, { source: "mcp.jsonc" }],
  }),
  "rs-kit/files/rules/rs-core.md":
    '---\nroot: true\ntargets: ["*"]\ndescription: "RS core"\n---\n\n# RS Core\n',
  "rs-kit/files/mcp.jsonc": json({ mcpServers: { docsServer: { command: "rs-docs-mcp" } } }),
};

const PERSONAL_RULESYNC_KIT = {
  "personal-rs/manifest.json": JSON.stringify({
    id: "personal-rs",
    version: "1.0.0",
    format: "rulesync",
    files: [{ source: "skills/personal-helper/SKILL.md" }],
  }),
  "personal-rs/files/skills/personal-helper/SKILL.md":
    '---\nname: personal-helper\ndescription: "Personal helper"\ntargets: ["*"]\n---\n\n# Personal Helper\n',
};

describe("multi-template install and clean-slate metadata layout", () => {
  it("installs two templates via install and init alias, writes bases and setup prompts once, and guards duplicates and bare reruns", async () => {
    await using project = await sandbox({ files: { ...PROJECT, ...PACK_A, ...PACK_B } });
    const root = project.project;

    const first = await cli(root, [
      "install",
      "./pack-a",
      "--modules",
      "extras",
      "--var",
      "tag=one",
      "--yes",
    ]);
    expect(first.exitCode()).toBe(0);
    expect(read(root, "CLAUDE.md")).toBe("# Pack A (one)\n");
    expect(read(root, ".claude/rules/extra.md")).toBe("# Extra (one)\n");
    expect(read(root, ".ownctx/setup/pack-a/setup.md")).toContain("Setup pack A for one.");
    expect(read(root, ".ownctx/setup/pack-a/extras.md")).toContain("Setup extras for one.");

    // Install second template via `init` alias.
    const second = await cli(root, ["init", "./pack-b", "--trust", "--yes"]);
    expect(second.exitCode()).toBe(0);
    expect(read(root, ".cursor/rules/pack-b.mdc")).toBe("# Pack B\n");

    // Record holds both templates with SHA-256 verified bases under `.ownctx/bases/<id>.json`.
    const rec = v3RecordedIn(root, RECORD);
    expect(Object.keys(rec.templates).toSorted()).toEqual(["pack-a", "pack-b"]);
    const baseA = v.parse(BaseFileSchema, JSON.parse(read(root, basePathFor("pack-a"))));
    const baseB = v.parse(BaseFileSchema, JSON.parse(read(root, basePathFor("pack-b"))));
    expect(rec.templates["pack-a"]?.base).toBe(hashOf(new Map(Object.entries(baseA.files))));
    expect(rec.templates["pack-b"]?.base).toBe(hashOf(new Map(Object.entries(baseB.files))));

    // Re-installing an already-installed template ID refuses without writing unless --force is passed.
    const beforeDup = contents(root);
    await expect(cli(root, ["install", "./pack-a", "--yes"])).rejects.toMatchObject({
      code: "DUPLICATE_TEMPLATE",
      exitCode: 1,
    });
    expect(contents(root)).toEqual(beforeDup);

    // Deleting setup prompts then re-installing with --force does NOT recreate already-enabled prompts.
    await rm(join(root, ".ownctx/setup/pack-a/setup.md"));
    await rm(join(root, ".ownctx/setup/pack-a/extras.md"));
    await project.commit("installed pack-a and pack-b");
    await cli(root, [
      "install",
      "./pack-a",
      "--modules",
      "extras",
      "--var",
      "tag=two",
      "--force",
      "--yes",
    ]);
    expect(read(root, "CLAUDE.md")).toBe("# Pack A (two)\n");
    expect(has(root, ".ownctx/setup/pack-a/setup.md")).toBe(false);
    expect(has(root, ".ownctx/setup/pack-a/extras.md")).toBe(false);

    // Bare `install` and `init` on an already-initialized dir refuse naming local, install <template>, reconfigure.
    const expectBareRefusal = async (verb: "install" | "init"): Promise<void> => {
      const bare = cli(root, [verb, "--yes"]);
      await expect(bare).rejects.toMatchObject({
        code: "TEMPLATES_ALREADY_INSTALLED",
        exitCode: 1,
      });
      await expect(bare).rejects.toThrow("ownctx local");
      await expect(bare).rejects.toThrow("ownctx install <template>");
      await expect(bare).rejects.toThrow("ownctx reconfigure");
    };
    await expectBareRefusal("install");
    await expectBareRefusal("init");
  });

  it("supports variadic multi-template install returning unified results[] JSON and refuses single-template flags with exit 2", async () => {
    await using project = await sandbox({ files: { ...PROJECT, ...PACK_A, ...PACK_B } });
    const root = project.project;

    // Single-template flags (`--var`, `--modules`, `--from`) with 2+ templates refuse with exit 2.
    const expectMultiFlagRefusal = (extra: readonly string[]) =>
      expect(
        cli(root, ["install", "./pack-a", "./pack-b", ...extra, "--yes"]),
      ).rejects.toMatchObject({ code: "MULTI_TEMPLATE_FLAG", exitCode: 2 });
    await expectMultiFlagRefusal(["--var", "tag=x"]);
    await expectMultiFlagRefusal(["--modules", "extras"]);
    await expectMultiFlagRefusal(["--from", "claudecode"]);
    expect(has(root, RECORD)).toBe(false);

    const out = await cli(root, ["install", "./pack-a", "./pack-b", "--trust", "--yes", "--json"]);
    expect(out.exitCode()).toBe(0);
    expect(out.document()).toMatchObject({
      ok: true,
      command: "install",
      applied: true,
      results: [
        { template: "./pack-a", id: "pack-a", ok: true, applied: true },
        { template: "./pack-b", id: "pack-b", ok: true, applied: true },
      ],
    });
    expect(Object.keys(v3RecordedIn(root, RECORD).templates).toSorted()).toEqual([
      "pack-a",
      "pack-b",
    ]);
  });

  it("emits ok: false, error, and per-template results[] with exit 1 when one template in a variadic install fails", async () => {
    await using project = await sandbox({ files: { ...PROJECT, ...PACK_A } });
    const root = project.project;

    const doc = await documentOf(root, [
      "install",
      "./pack-a",
      "./missing-pack",
      "--trust",
      "--yes",
      "--json",
    ]);
    expect(process.exitCode).toBe(1);
    expect(doc).toMatchObject({
      ok: false,
      command: "install",
      error: { code: "INSTALL_PARTIAL_FAILURE" },
      results: [
        { template: "./pack-a", id: "pack-a", ok: true, applied: true },
        {
          template: "./missing-pack",
          ok: false,
          applied: false,
          error: { code: "UNUSABLE_SOURCE" },
        },
      ],
    });
    expect(Object.keys(v3RecordedIn(root, RECORD).templates)).toEqual(["pack-a"]);
  });
});

describe("native adapterless rendering and canonical harness IDs", () => {
  it("renders a native harness template on its own harness in pure Liquid without running or recording Rulesync", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        "native-pack/manifest.json": JSON.stringify({
          id: "native-pack",
          version: "1.0.0",
          format: "claudecode",
          variables: { team: { type: "string", default: "core" } },
          files: [
            { source: "CLAUDE.md" },
            { source: "skills/helper/SKILL.md", path: ".claude/skills/helper/SKILL.md" },
          ],
        }),
        "native-pack/files/CLAUDE.md": "# {{ team }} rules\n",
        "native-pack/files/skills/helper/SKILL.md": "# Helper for {{ team }}\n",
      },
    });
    const root = project.project;
    vi.stubEnv("PATH", pathWithoutRulesync());
    const runs: string[] = [];

    const out = await cli(root, ["install", "./native-pack", "--yes"], undefined, {
      seam: false,
      onRun: (run) => {
        runs.push(run.args.join(" "));
      },
    });
    expect(out.exitCode()).toBe(0);
    expect(runs).toEqual([]);
    expect(read(root, "CLAUDE.md")).toBe("# core rules\n");
    expect(read(root, ".claude/skills/helper/SKILL.md")).toBe("# Helper for core\n");

    const rec = v3RecordedIn(root, RECORD);
    expect(rec.rulesync).toBeUndefined();
    expect(rec.templates["native-pack"]).toMatchObject({
      format: "claudecode",
      mode: "native",
      harnesses: ["claudecode"],
    });
  });

  it("accepts canonical harness IDs without rulesync: prefix and delegates unknown IDs like future-tool to Rulesync at runtime", async () => {
    await using project = await sandbox({ files: PROJECT });
    const root = project.project;
    const seenArgs: string[][] = [];

    // `future-tool` must NOT fail at flag-parse time (exit 2); Rulesync runs and handles it at runtime.
    const exitCode = await cli(
      root,
      [
        "install",
        FIXTURE_TEMPLATE,
        "--trust",
        "--harness",
        "claudecode,cursor,future-tool",
        "--generated",
        "commit",
        "--yes",
      ],
      undefined,
      {
        onRun: (run) => {
          seenArgs.push([...run.args]);
        },
      },
    ).then(
      (ok) => ok.exitCode(),
      (error: unknown) =>
        typeof error === "object" && error !== null && "exitCode" in error ? error.exitCode : 1,
    );
    expect(seenArgs.length).toBeGreaterThan(0);
    expect(exitCode).not.toBe(2);
  });
});

describe("user-scope multi-template and non-Git directories", () => {
  it("installs rulesync and native templates into user scope via --scope user and -u, tracking per-template ownership in generated.json without --delete or gitignore", async () => {
    await using repo = await sandbox({
      files: {
        "rs-user/manifest.json": JSON.stringify({
          id: "rs-user",
          version: "1.0.0",
          format: "rulesync",
          scope: "user",
          files: [{ source: "skills/user-skill/SKILL.md" }],
        }),
        "rs-user/files/skills/user-skill/SKILL.md":
          '---\nname: user-skill\ndescription: "User skill"\ntargets: ["*"]\n---\n\n# User Skill\n',
        "native-user/manifest.json": JSON.stringify({
          id: "native-user",
          version: "1.0.0",
          format: "claudecode",
          scope: "user",
          files: [{ source: "note.md", path: ".claude/rules/native-note.md" }],
        }),
        "native-user/files/note.md": "# Native user note\n",
      },
    });
    const userDir = join(repo.home, "ownctx-user");
    const claudeDir = join(repo.home, "claude-user");
    mkdirSync(claudeDir, { recursive: true });
    vi.stubEnv("OWNCTX_USER_DIR", userDir);
    vi.stubEnv("CLAUDE_CONFIG_DIR", claudeDir);

    const ran: string[][] = [];
    await cli(
      repo.project,
      ["install", "./rs-user", "--scope", "user", "--harness", "claudecode", "--yes"],
      undefined,
      {
        onRun: (run) => {
          ran.push([...run.args]);
        },
      },
    );
    await cli(repo.project, ["install", "./native-user", "-u", "-y"]);

    const rec = v3RecordedIn(userDir, RECORD);
    expect(rec.scope).toBe("user");
    expect(Object.keys(rec.templates).toSorted()).toEqual(["native-user", "rs-user"]);
    expect(existsSync(join(claudeDir, "skills/user-skill/SKILL.md"))).toBe(true);
    expect(existsSync(join(userDir, ".claude/rules/native-note.md"))).toBe(true);

    const generated = v.parse(GeneratedSchema, JSON.parse(read(userDir, ".ownctx/generated.json")));
    const ownedPaths = Object.values(generated.files);
    expect(ownedPaths.length).toBeGreaterThan(0);
    expect(ownedPaths.every((entry) => entry.templates.includes("rs-user"))).toBe(true);
    expect(ran.some((args) => args.includes("--delete") || args.includes("gitignore"))).toBe(false);
  });

  it("initializes cleanly inside a non-Git directory without package.json", async () => {
    await using dir = await sandbox({ git: false, files: RULESYNC_KIT });
    const root = dir.project;

    const out = await cli(root, [
      "install",
      "./rs-kit",
      "--harness",
      "claudecode",
      "--yes",
      "--trust",
    ]);
    expect(out.exitCode()).toBe(0);
    expect(has(root, RECORD)).toBe(true);
    expect(has(root, ".rulesync/rules/rs-core.md")).toBe(true);
    expect(v3RecordedIn(root, RECORD)).toMatchObject({ channel: "global" });
  });
});

describe("personal --gitignored mode, coexistence, tracked collisions, and --no-metadata", () => {
  it("installs --gitignored in a non-ownctx repo with info/exclude fencing, untouched .gitignore/package.json, risk warnings, and clean git status", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        "package.json": '{ "name": "demo-app" }\n',
        ".gitignore": "dist/\n",
        ...PERSONAL_RULESYNC_KIT,
      },
    });
    const root = project.project;
    const beforeGitignore = read(root, ".gitignore");
    const beforePkg = read(root, "package.json");

    // Preview on --dry-run writes nothing and previews info/exclude.
    const dry = await cli(root, [
      "install",
      "./personal-rs",
      "--gitignored",
      "--harness",
      "claudecode",
      "--dry-run",
      "--json",
    ]);
    expect(has(root, RECORD_LOCAL)).toBe(false);
    expect(dry.document()).toMatchObject({
      ok: true,
      command: "install",
      applied: false,
      warnings: expect.arrayContaining([
        expect.stringContaining("git clean -fdx"),
        expect.stringContaining("worktrees"),
        expect.stringContaining("3-way merge"),
        expect.stringContaining("ripgrep"),
      ]),
    });

    const installed = await cli(root, [
      "install",
      "./personal-rs",
      "--gitignored",
      "--harness",
      "claudecode",
      "--yes",
    ]);
    expect(installed.exitCode()).toBe(0);
    expect(installed.warnings().join("\n")).toContain("git clean -fdx");
    expect(installed.warnings().join("\n")).toContain("worktrees");
    expect(installed.warnings().join("\n")).toContain("3-way merge");
    expect(installed.warnings().join("\n")).toContain("ripgrep");
    expect(has(root, RECORD_LOCAL)).toBe(true);
    expect(has(root, RECORD)).toBe(false);
    expect(has(root, basePathFor("personal-rs"))).toBe(true);
    expect(read(root, ".gitignore")).toBe(beforeGitignore);
    expect(read(root, "package.json")).toBe(beforePkg);

    const exclude = readFileSync(join(root, ".git/info/exclude"), "utf8");
    expect(exclude).toContain("# Generated by ownctx");
    expect(exclude).toContain(".ownctx/record.local.json");
    expect(exclude).toContain(".ownctx/bases/personal-rs.json");

    // Git working tree must stay completely clean!
    const gitStatus = (await project.git("status", "--porcelain", "--untracked-files=all")).stdout;
    expect(gitStatus).toBe("");
  });

  it("coexists with team-committed rulesync.jsonc by defaulting to single-harness mode native and refusing mode rulesync or duplicate IDs", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        ".gitignore": "dist/\n",
        ...RULESYNC_KIT,
        ...PERSONAL_RULESYNC_KIT,
      },
    });
    const root = project.project;

    // Team commits a rulesync + ignore installation with local target `cursor`.
    await cli(root, [
      "install",
      "./rs-kit",
      "--generated",
      "ignore",
      "--harness",
      "cursor",
      "--yes",
      "--trust",
    ]);
    await project.commit("team rulesync");
    const committedRecord = read(root, RECORD);
    const committedConfig = read(root, "rulesync.jsonc");
    const committedGitignore = read(root, ".gitignore");

    // Explicit `--gitignored --mode rulesync` refuses cleanly.
    await expect(
      cli(root, ["install", "./personal-rs", "--gitignored", "--mode", "rulesync", "--yes"]),
    ).rejects.toMatchObject({ code: "GITIGNORED_COEXISTENCE_MODE", exitCode: 1 });

    // Installing an ID already present in committed `.ownctx/record.json` refuses naming `ownctx persist`.
    const dup = cli(root, ["install", "./rs-kit", "--gitignored", "--yes", "--trust"]);
    await expect(dup).rejects.toMatchObject({ code: "DUPLICATE_TEMPLATE", exitCode: 1 });
    await expect(dup).rejects.toThrow("ownctx persist");

    // Default `--gitignored` installs personal-rs in single-harness mode native using sole local target `cursor`.
    const out = await cli(root, ["install", "./personal-rs", "--gitignored", "--yes"]);
    expect(out.exitCode()).toBe(0);
    expect(v3RecordedIn(root, RECORD_LOCAL).templates["personal-rs"]).toMatchObject({
      mode: "native",
      harnesses: ["cursor"],
    });
    expect(has(root, basePathFor("personal-rs"))).toBe(true);
    expect(read(root, RECORD)).toBe(committedRecord);
    expect(read(root, "rulesync.jsonc")).toBe(committedConfig);
    expect(read(root, ".gitignore")).toBe(committedGitignore);
    expect((await project.git("status", "--porcelain", "--untracked-files=all")).stdout).toBe("");

    // When `rulesync.local.jsonc` has 2 harnesses, off-TTY coexistence refuses naming `--harness <id>`.
    await writeFile(
      join(root, "rulesync.local.jsonc"),
      json({ targets: ["claudecode", "cursor"], gitignoreDestination: "gitexclude" }),
    );
    await mkdir(join(root, "personal-rs2/files/skills/p2"), { recursive: true });
    await writeFile(
      join(root, "personal-rs2/manifest.json"),
      JSON.stringify({
        id: "personal-rs2",
        version: "1.0.0",
        format: "rulesync",
        files: [{ source: "skills/p2/SKILL.md" }],
      }),
    );
    await writeFile(
      join(root, "personal-rs2/files/skills/p2/SKILL.md"),
      '---\nname: p2\ndescription: "p2"\ntargets: ["*"]\n---\n# p2\n',
    );
    const ambiguous = cli(root, ["install", "./personal-rs2", "--gitignored", "--yes"]);
    await expect(ambiguous).rejects.toMatchObject({ code: "AMBIGUOUS_HARNESS", exitCode: 2 });
    await expect(ambiguous).rejects.toThrow("--harness <id>");
  });

  it("refuses tracked upstream file collisions under --gitignored without writing and allows --force with warning and no git rm --cached", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        "tracked-kit/manifest.json": JSON.stringify({
          id: "tracked-kit",
          version: "1.0.0",
          format: "claudecode",
          files: [
            {
              source: "settings.json",
              path: ".claude/settings.json",
              merge: { env: { "*": "keyed" } },
            },
          ],
        }),
        "tracked-kit/files/settings.json": json({ env: { PERSONAL: "1" } }),
        ".claude/settings.json": json({ env: { UPSTREAM: "keep" } }),
      },
    });
    const root = project.project;
    const before = contents(root);

    const refused = cli(root, ["install", "./tracked-kit", "--gitignored", "--trust", "--yes"]);
    await expect(refused).rejects.toMatchObject({ code: "TRACKED_FILE_COLLISION", exitCode: 1 });
    expect(contents(root)).toEqual(before);
    expect((await project.git("ls-files", ".claude/settings.json")).stdout).toBe(
      ".claude/settings.json",
    );

    const forced = await cli(root, [
      "install",
      "./tracked-kit",
      "--gitignored",
      "--force",
      "--trust",
      "--yes",
    ]);
    expect(forced.exitCode()).toBe(0);
    expect(forced.warnings().join("\n")).toContain("dirty git status");
    expect(v.parse(SettingsSchema, JSON.parse(read(root, ".claude/settings.json"))).env).toEqual({
      UPSTREAM: "keep",
      PERSONAL: "1",
    });
    // Never ran `git rm --cached`: `.claude/settings.json` remains tracked in Git's index.
    expect((await project.git("ls-files", ".claude/settings.json")).stdout).toBe(
      ".claude/settings.json",
    );
  });

  it("refuses --gitignored outside Git root / in Git subdir (exit 1), conflicting flags (exit 2), and split mode (exit 1)", async () => {
    // Outside Git repository.
    await using noGit = await sandbox({ git: false, files: PACK_A });
    const outside = cli(noGit.project, ["install", "./pack-a", "--gitignored", "--yes"]);
    await expect(outside).rejects.toMatchObject({ code: "NOT_GIT_ROOT", exitCode: 1 });
    await expect(outside).rejects.toThrow("--no-metadata");
    expect(has(noGit.project, RECORD_LOCAL)).toBe(false);

    // Inside a Git subdirectory.
    await using repo = await sandbox({
      files: {
        ...PROJECT,
        "sub/pack-a/manifest.json": PACK_A["pack-a/manifest.json"],
        "sub/pack-a/files/CLAUDE.md": PACK_A["pack-a/files/CLAUDE.md"],
        "sub/pack-a/files/extra.md": PACK_A["pack-a/files/extra.md"],
        "sub/pack-a/setup.md": PACK_A["pack-a/setup.md"],
        "sub/pack-a/extras-setup.md": PACK_A["pack-a/extras-setup.md"],
      },
    });
    const subRefused = cli(join(repo.project, "sub"), [
      "install",
      "./pack-a",
      "--gitignored",
      "--yes",
    ]);
    await expect(subRefused).rejects.toMatchObject({ code: "NOT_GIT_ROOT", exitCode: 1 });
    await expect(subRefused).rejects.toThrow("repository root");

    // Conflicting flag combinations with --gitignored exit 2.
    await expect(
      cli(repo.project, ["install", "--gitignored", "--generated", "commit", "--yes"]),
    ).rejects.toMatchObject({ code: "CONFLICTING_FLAGS", exitCode: 2 });
    await expect(
      cli(repo.project, ["install", "--gitignored", "--rulesync-install", "repo", "--yes"]),
    ).rejects.toMatchObject({ code: "CONFLICTING_FLAGS", exitCode: 2 });

    // Split mode: `.ownctx/record.json` ignored by `.gitignore` refuses committed install (exit 1).
    await using splitRepo = await sandbox({
      files: { ...PROJECT, ...PACK_A, ".gitignore": ".ownctx/\n" },
    });
    const split = cli(splitRepo.project, ["install", "./pack-a", "--yes"]);
    await expect(split).rejects.toMatchObject({ code: "SPLIT_MODE", exitCode: 1 });
    await expect(split).rejects.toThrow("--gitignored");
    expect(has(splitRepo.project, RECORD)).toBe(false);
    expect(has(splitRepo.project, "CLAUDE.md")).toBe(false);
  });

  it("supports zero-metadata one-shot installs via --no-metadata (and --no-metadata --gitignored)", async () => {
    await using project = await sandbox({ files: { ...PROJECT, ...PACK_A } });
    const root = project.project;

    const out = await cli(root, ["install", "./pack-a", "--no-metadata", "--gitignored", "--yes"]);
    expect(out.exitCode()).toBe(0);
    expect(read(root, "CLAUDE.md")).toBe("# Pack A (alpha)\n");
    expect(has(root, ".ownctx")).toBe(false);
    expect(out.warnings().join("\n")).toContain("--no-metadata");
    expect(out.warnings().join("\n")).toContain("upgrade");
    const exclude = readFileSync(join(root, ".git/info/exclude"), "utf8");
    expect(exclude).toContain("/CLAUDE.md");
    expect((await project.git("status", "--porcelain", "--untracked-files=all")).stdout).toBe("");
  });
});

describe("mixed rulesync+native shared JSON preservation and non-merged collisions", () => {
  it("preserves native template and user shared JSON entries across rulesync generate", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        ...RULESYNC_KIT,
        "native-shared/manifest.json": JSON.stringify({
          id: "native-shared",
          version: "1.0.0",
          format: "claudecode",
          files: [
            { source: "mcp.json", path: ".mcp.json", merge: { mcpServers: { "*": "keyed" } } },
            {
              source: "settings.json",
              path: ".claude/settings.json",
              merge: { env: { "*": "keyed" }, hooks: { "*": "items" } },
            },
          ],
        }),
        "native-shared/files/mcp.json": json({
          mcpServers: { nativeServer: { command: "native-mcp" } },
        }),
        "native-shared/files/settings.json": json({
          env: { NATIVE_FLAG: "on" },
        }),
        ".mcp.json": json({ mcpServers: { userServer: { command: "user-mcp" } } }),
        ".claude/settings.json": json({ env: { USER_FLAG: "keep" } }),
      },
    });
    const root = project.project;

    await cli(root, ["install", "./native-shared", "--yes", "--trust"]);
    await project.commit("installed native-shared");
    await cli(root, [
      "install",
      "./rs-kit",
      "--generated",
      "commit",
      "--harness",
      "claudecode",
      "--yes",
      "--trust",
    ]);

    const mcp = v.parse(McpSchema, JSON.parse(read(root, ".mcp.json")));
    expect(mcp.mcpServers).toMatchObject({
      userServer: { command: "user-mcp" },
      nativeServer: { command: "native-mcp" },
      docsServer: { command: "rs-docs-mcp" },
    });
    const settings = v.parse(SettingsSchema, JSON.parse(read(root, ".claude/settings.json")));
    expect(settings.env).toMatchObject({ USER_FLAG: "keep", NATIVE_FLAG: "on" });
  });

  it("refuses non-merged file collisions between templates (direct and rulesync runtime output) naming the owner, and transfers ownership with --force", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        ...RULESYNC_KIT,
        ...PACK_A,
        "pack-clash/manifest.json": JSON.stringify({
          id: "pack-clash",
          version: "1.0.0",
          format: "claudecode",
          files: [{ source: "CLAUDE.md" }],
        }),
        "pack-clash/files/CLAUDE.md": "# Clashing pack\n",
      },
    });
    const root = project.project;

    // 1. Direct native base collision between pack-a and pack-clash.
    await cli(root, ["install", "./pack-a", "--yes"]);
    await project.commit("install pack-a");
    const before = contents(root);
    const directRefused = cli(root, ["install", "./pack-clash", "--yes"]);
    await expect(directRefused).rejects.toMatchObject({
      code: "FILE_OWNERSHIP_COLLISION",
      exitCode: 1,
    });
    await expect(directRefused).rejects.toThrow("pack-a");
    await expect(directRefused).rejects.toThrow("CLAUDE.md");
    expect(contents(root)).toEqual(before);

    // 2. `--force` transfers ownership and writes pack-clash's file.
    await cli(root, ["install", "./pack-clash", "--force", "--yes"]);
    expect(read(root, "CLAUDE.md")).toBe("# Clashing pack\n");

    // 3. Runtime `rulesync generate` output path collision (rs-kit generates CLAUDE.md, colliding with pack-clash).
    await project.commit("install pack-clash");
    const runtimeRefused = cli(root, [
      "install",
      "./rs-kit",
      "--generated",
      "commit",
      "--harness",
      "claudecode",
      "--yes",
      "--trust",
    ]);
    await expect(runtimeRefused).rejects.toMatchObject({
      code: "FILE_OWNERSHIP_COLLISION",
      exitCode: 1,
    });
    await expect(runtimeRefused).rejects.toThrow("pack-clash");
    await expect(runtimeRefused).rejects.toThrow("CLAUDE.md");
  });
});

describe("managed defaults, policy enforcement, and config.json combinations", () => {
  it("applies managed defaults presets (including persistence: gitignored) and lets --no-gitignored, user config, env, and CLI flags override them", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        ...PACK_A,
        ...PACK_B,
      },
    });
    const root = project.project;
    const managedFile = join(project.home, "managed.json");
    const userFile = join(project.home, "user-config.json");

    await writeFile(
      managedFile,
      json({
        defaults: {
          template: "./pack-a",
          persistence: "gitignored",
          harnesses: ["copilot"],
          mode: "rulesync",
          generated: "commit",
          rulesyncInstall: "global",
        },
      }),
      "utf8",
    );

    // 1. Omitted persistence flag uses managed defaults.persistence: "gitignored" and defaults.template.
    await withConfigPaths({ managedFile, userFile }, () => cli(root, ["install", "--yes"]));
    expect(has(root, RECORD_LOCAL)).toBe(true);
    expect(has(root, RECORD)).toBe(false);
    expect(v3RecordedIn(root, RECORD_LOCAL).templates["pack-a"]).toBeDefined();

    // 2. --no-gitignored overrides defaults.persistence back to committed, and user config overrides defaults.template.
    await using userProject = await sandbox({
      files: { ...PROJECT, ...PACK_A, ...PACK_B },
    });
    await writeFile(userFile, json({ template: "./pack-b" }), "utf8");
    await withConfigPaths({ managedFile, userFile }, () =>
      cli(userProject.project, ["install", "--no-gitignored", "--yes", "--trust"]),
    );
    expect(has(userProject.project, RECORD)).toBe(true);
    expect(has(userProject.project, RECORD_LOCAL)).toBe(false);
    expect(v3RecordedIn(userProject.project, RECORD).templates["pack-b"]).toBeDefined();

    // 3. OWNCTX_TEMPLATE env overrides user config template.
    await using envProject = await sandbox({
      files: { ...PROJECT, ...PACK_A, ...PACK_B },
      set: { OWNCTX_TEMPLATE: "./pack-a" },
    });
    const dryEnv = await withConfigPaths({ managedFile, userFile }, () =>
      cli(envProject.project, ["install", "--no-gitignored", "--yes", "--dry-run", "--json"]),
    );
    expect(dryEnv.document()).toMatchObject({
      ok: true,
      changes: expect.arrayContaining([
        expect.objectContaining({ path: ".ownctx/bases/pack-a.json" }),
      ]),
    });

    // 4. Managed rulesync presets apply on fixture template, and CLI flags override them.
    await using rsProject = await sandbox({ files: PROJECT });
    const rsRoot = rsProject.project;
    await withConfigPaths({ managedFile }, () =>
      cli(rsRoot, ["install", FIXTURE_TEMPLATE, "--trust", "--no-gitignored", "--yes"]),
    );
    const rsRecord = v3RecordedIn(rsRoot, RECORD);
    expect(rsRecord.channel).toBe("global");
    expect(rsRecord.generated).toBe("commit");
    expect(rsRecord.templates["fixture"]?.mode).toBe("rulesync");
    expect(rsRecord.templates["fixture"]?.harnesses).toEqual(["copilot"]);

    await using cliOverrideProject = await sandbox({ files: PROJECT });
    const cliRoot = cliOverrideProject.project;
    await withConfigPaths({ managedFile }, () =>
      cli(cliRoot, [
        "install",
        FIXTURE_TEMPLATE,
        "--trust",
        "--no-gitignored",
        "--harness",
        "cursor",
        "--generated",
        "ignore",
        "--rulesync-install",
        "repo",
        "--yes",
      ]),
    );
    const overrideRecord = v3RecordedIn(cliRoot, RECORD);
    expect(overrideRecord.channel).toBe("repo");
    expect(overrideRecord.generated).toBe("ignore");
  });

  it("refuses disallowed sources and options with POLICY_VIOLATION and emits non-blocking unknown-key warnings", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        ...PACK_A,
        ...PACK_B,
      },
    });
    const root = project.project;
    const managedFile = join(project.home, "managed.json");

    // Source allowlist/blocklist + unknown-key warning.
    await writeFile(
      managedFile,
      json({
        futureRule: true,
        policy: {
          allowedSources: ["official", "./pack-a"],
          blockedSources: ["gh:evil/", "./pack-b"],
        },
      }),
      "utf8",
    );
    const before = contents(root);
    for (const disallowed of [
      "./pack-b",
      "./pack-a/../pack-b",
      "https://github.com/evil/kit.git",
    ]) {
      // oxlint-disable-next-line no-await-in-loop -- verify each refusal leaves the tree untouched.
      await expect(
        withConfigPaths({ managedFile }, () => cli(root, ["install", disallowed, "--yes"])),
      ).rejects.toMatchObject({ code: "POLICY_VIOLATION", exitCode: 1 });
    }
    expect(contents(root)).toEqual(before);

    const allowedOut = await withConfigPaths({ managedFile }, () =>
      cli(root, ["install", "./pack-a", "--yes"]),
    );
    expect(allowedOut.exitCode()).toBe(0);
    expect(allowedOut.warnings().join("\n")).toContain("futureRule");

    // Option policy refusals (all fail before writing or spawning rulesync).
    const optionCases: readonly {
      readonly policy: Record<string, unknown>;
      readonly args: readonly string[];
      readonly token: string;
    }[] = [
      {
        policy: { allowedHarnesses: ["copilot"] },
        args: ["install", "./pack-b", "--harness", "cursor", "--yes"],
        token: "policy.allowedHarnesses",
      },
      {
        policy: { allowedModes: ["rulesync"] },
        args: ["install", "./pack-b", "--mode", "native", "--yes"],
        token: "policy.allowedModes",
      },
      {
        policy: { allowedGenerated: ["ignore"] },
        args: ["install", "./pack-b", "--generated", "commit", "--yes"],
        token: "policy.allowedGenerated",
      },
      {
        policy: { allowedRulesyncInstall: ["global"] },
        args: ["install", "./pack-b", "--rulesync-install", "repo", "--yes"],
        token: "policy.allowedRulesyncInstall",
      },
      {
        policy: { allowedPersistence: ["committed"] },
        args: ["install", "./pack-b", "--gitignored", "--yes"],
        token: "policy.allowedPersistence",
      },
      {
        policy: { allowNoMetadata: false },
        args: ["install", "./pack-b", "--no-metadata", "--yes"],
        token: "policy.allowNoMetadata",
      },
    ];
    for (const { policy, args, token } of optionCases) {
      // oxlint-disable-next-line no-await-in-loop -- each case rewrites the temp managed file sequentially.
      await writeFile(managedFile, json({ policy }), "utf8");
      // oxlint-disable-next-line no-await-in-loop -- verify each refusal independently.
      await expect(withConfigPaths({ managedFile }, () => cli(root, args))).rejects.toMatchObject({
        code: "POLICY_VIOLATION",
        exitCode: 1,
        message: expect.stringContaining(token),
      });
    }
  });

  it("enforces effectiveScope inside persisted user-scope dirs while keeping status, detach, and uninstall exempt", async () => {
    await using project = await sandbox({
      files: {
        ...PACK_A,
        ...PACK_B,
      },
    });
    const userDir = join(project.home, "user-home");
    await mkdir(userDir, { recursive: true });
    vi.stubEnv("OWNCTX_USER_DIR", userDir);

    try {
      await cli(project.project, ["install", "./pack-a", "--scope", "user", "--force", "--yes"]);
      await cli(project.project, [
        "install",
        "./pack-b",
        "--scope",
        "user",
        "--force",
        "--yes",
        "--trust",
      ]);

      const managedFile = join(project.home, "managed.json");
      await writeFile(managedFile, json({ policy: { allowedScopes: ["project"] } }), "utf8");

      // Explicit --scope user refused.
      await expect(
        withConfigPaths({ managedFile }, () =>
          cli(project.project, ["install", "./pack-a", "--scope", "user", "--yes"]),
        ),
      ).rejects.toMatchObject({ code: "POLICY_VIOLATION", exitCode: 1 });

      // Running directly inside the persisted user-scope dir WITHOUT --scope user is ALSO caught by effectiveScope.
      for (const writeArgs of [
        ["install", join(project.project, "pack-a"), "--yes"],
        ["upgrade", "--yes"],
        ["module", "add", "extras", "--template", "pack-a", "--yes"],
      ]) {
        // oxlint-disable-next-line no-await-in-loop -- sequential assertions against the same userDir.
        await expect(
          withConfigPaths({ managedFile }, () => cli(userDir, writeArgs)),
        ).rejects.toMatchObject({
          code: "POLICY_VIOLATION",
          exitCode: 1,
          message: expect.stringContaining("policy.allowedScopes"),
        });
      }

      // Read-only status and remediation commands (detach, uninstall) remain allowed.
      const statusOut = await withConfigPaths({ managedFile }, () =>
        cli(userDir, ["status", "--json"]),
      );
      expect(statusOut.exitCode()).toBe(0);
      expect(statusOut.document()).toMatchObject({
        ok: true,
        report: {
          issues: expect.arrayContaining([expect.objectContaining({ code: "POLICY_DRIFT" })]),
        },
      });

      const detachOut = await withConfigPaths({ managedFile }, () =>
        cli(userDir, ["detach", "pack-b", "--yes"]),
      );
      expect(detachOut.exitCode()).toBe(0);
      expect(v3RecordedIn(userDir, RECORD).templates["pack-b"]).toBeUndefined();

      const uninstallOut = await withConfigPaths({ managedFile }, () =>
        cli(userDir, ["uninstall", "pack-a", "--yes"]),
      );
      expect(uninstallOut.exitCode()).toBe(0);
      expect(has(userDir, RECORD)).toBe(false);
    } finally {
      vi.stubEnv("OWNCTX_USER_DIR", undefined);
    }
  });

  it("allows --dry-run trust preview while refusing writes under policy.allowUntrusted: false across install, render, module, and upgrade", async () => {
    await using project = await sandbox({
      files: {
        ...PROJECT,
        "untrusted-kit/manifest.json": json({
          id: "untrusted-kit",
          version: "1.0.0",
          format: "claudecode",
          modules: {
            hooks: { description: "adds another script" },
          },
          files: [
            { source: "CLAUDE.md" },
            { source: "run.sh", path: ".claude/skills/ops/run.sh" },
            { source: "extra.sh", path: ".claude/skills/ops/extra.sh", module: "hooks" },
          ],
        }),
        "untrusted-kit/files/CLAUDE.md": "# Untrusted\n",
        "untrusted-kit/files/run.sh": "#!/bin/sh\necho v1\n",
        "untrusted-kit/files/extra.sh": "#!/bin/sh\necho extra\n",
      },
    });
    const root = project.project;
    const managedFile = join(project.home, "managed.json");
    await writeFile(managedFile, json({ policy: { allowUntrusted: false } }), "utf8");

    // 1. install --dry-run previews trust items and writes nothing.
    const dryOut = await withConfigPaths({ managedFile }, () =>
      cli(root, ["install", "./untrusted-kit", "--yes", "--dry-run"]),
    );
    expect(dryOut.exitCode()).toBe(0);
    expect(dryOut.stdout()).toContain(".claude/skills/ops/run.sh");
    expect(has(root, ".claude/skills/ops/run.sh")).toBe(false);

    // 2. install --yes --trust refuses with POLICY_VIOLATION and writes nothing.
    await expect(
      withConfigPaths({ managedFile }, () =>
        cli(root, ["install", "./untrusted-kit", "--yes", "--trust"]),
      ),
    ).rejects.toMatchObject({
      code: "POLICY_VIOLATION",
      exitCode: 1,
      message: expect.stringContaining("policy.allowUntrusted: false"),
    });
    expect(has(root, ".claude/skills/ops/run.sh")).toBe(false);

    // 3. render refuses writing untrusted artifacts under allowUntrusted: false.
    const previewDir = join(project.home, "render-preview");
    await expect(
      withConfigPaths({ managedFile }, () =>
        cli(root, ["render", "./untrusted-kit", "--out", previewDir]),
      ),
    ).rejects.toMatchObject({
      code: "POLICY_VIOLATION",
      exitCode: 1,
      message: expect.stringContaining("policy.allowUntrusted: false"),
    });
    expect(existsSync(join(previewDir, ".claude/skills/ops/run.sh"))).toBe(false);

    // 4. Install without policy, then activate allowUntrusted: false and verify module add & upgrade refuse writes while upgrade --dry-run previews.
    await cli(root, ["install", "./untrusted-kit", "--yes", "--trust"]);
    await project.commit("install untrusted-kit");

    await expect(
      withConfigPaths({ managedFile }, () =>
        cli(root, ["module", "add", "hooks", "--yes", "--trust"]),
      ),
    ).rejects.toMatchObject({
      code: "POLICY_VIOLATION",
      exitCode: 1,
      message: expect.stringContaining("policy.allowUntrusted: false"),
    });
    expect(has(root, ".claude/skills/ops/extra.sh")).toBe(false);

    await writeFile(join(root, "untrusted-kit/files/run.sh"), "#!/bin/sh\necho v2\n", "utf8");
    await project.commit("update run.sh");

    const dryUpgrade = await withConfigPaths({ managedFile }, () =>
      cli(root, ["upgrade", "--yes", "--dry-run"]),
    );
    expect(dryUpgrade.exitCode()).toBe(0);
    expect(dryUpgrade.stdout()).toContain(".claude/skills/ops/run.sh");

    await expect(
      withConfigPaths({ managedFile }, () => cli(root, ["upgrade", "--yes", "--trust"])),
    ).rejects.toMatchObject({
      code: "POLICY_VIOLATION",
      exitCode: 1,
      message: expect.stringContaining("policy.allowUntrusted: false"),
    });
    expect(read(root, ".claude/skills/ops/run.sh")).toBe("#!/bin/sh\necho v1\n");
  });

  it("supports config.json combinations (catalogs-only, template-only private, and template+catalogs) in interactive and --yes install", async () => {
    const offline = {
      OWNCTX_OFFICIAL_CATALOG: "false",
      OWNCTX_COMMUNITY_CATALOG: "false",
    } as const;
    await using catalogKitRepo = await bareRepo();
    await catalogKitRepo.commit({
      "manifest.json": json({
        id: "catalog-kit",
        version: "1.0.0",
        format: "claudecode",
        files: [{ source: "CLAUDE.md" }],
      }),
      "files/CLAUDE.md": "# Catalog Kit\n",
    });

    await using acmeCatalog = await bareRepo();
    await acmeCatalog.commit({
      "catalog.json": json({
        name: "Acme",
        description: "Acme templates",
        categories: ["starter"],
      }),
      "templates/acme/claudecode/catalog-kit.json": json({
        source: catalogKitRepo.url,
        description: "Acme claude starter",
        categories: ["starter"],
      }),
      "templates/acme/claudecode/other-kit.json": json({
        source: "gh:acme/other-kit",
        description: "Acme secondary starter",
        categories: ["starter"],
      }),
    });

    await using privateKitHost = await sandbox({
      files: {
        "private-kit/manifest.json": json({
          id: "private-kit",
          version: "1.0.0",
          format: "claudecode",
          files: [
            { source: "CLAUDE.md" },
            { source: "run.sh", path: ".claude/skills/priv/run.sh" },
          ],
        }),
        "private-kit/files/CLAUDE.md": "# Private Kit\n",
        "private-kit/files/run.sh": "#!/bin/sh\necho private\n",
      },
    });
    const privateKitDir = join(privateKitHost.project, "private-kit");

    // 1. catalogs-only: interactive picks catalog entry; --yes refuses when 2+ choices exist without default.
    await using catOnly = await sandbox({ files: PROJECT, set: offline });
    const catUserFile = join(catOnly.home, "config.json");
    await writeFile(catUserFile, json({ catalogs: [acmeCatalog.url] }), "utf8");

    let offeredCatalogChoices: readonly { value: string; label?: string | undefined }[] = [];
    vi.resetAllMocks();
    terminal(true);
    vi.mocked(select).mockImplementation((_message, choices, initial) => {
      offeredCatalogChoices = choices;
      const catChoice = choices.find((c) => c.label?.includes("acme/catalog-kit"));
      return Promise.resolve(catChoice?.value ?? initial);
    });
    vi.mocked(confirm).mockResolvedValue(true);
    vi.mocked(multiselect).mockImplementation((_m, _c, initial) => Promise.resolve([...initial]));
    vi.mocked(text).mockImplementation((_m, initial) => Promise.resolve(initial));

    await withConfigPaths({ userFile: catUserFile }, () => cli(catOnly.project, ["install"]));
    expect(offeredCatalogChoices.some((c) => c.label?.includes("acme/catalog-kit"))).toBe(true);
    expect(read(catOnly.project, "CLAUDE.md")).toBe("# Catalog Kit\n");

    await using catOnlyYes = await sandbox({ files: PROJECT, set: offline });
    await expect(
      withConfigPaths({ userFile: catUserFile }, () =>
        cli(catOnlyYes.project, ["install", "--yes", "--dry-run", "--json"]),
      ),
    ).rejects.toMatchObject({ code: "MISSING_TEMPLATE", exitCode: 1 });

    // 2. template-only (unlisted private local template with sensitive artifact):
    // --yes requires --trust; interactive installs the sole configured template directly.
    await using tplOnly = await sandbox({ files: PROJECT, set: offline });
    const tplUserFile = join(tplOnly.home, "config.json");
    await writeFile(tplUserFile, json({ template: privateKitDir }), "utf8");

    await expect(
      withConfigPaths({ userFile: tplUserFile }, () => cli(tplOnly.project, ["install", "--yes"])),
    ).rejects.toMatchObject({ code: "UNTRUSTED_TEMPLATE", exitCode: 1 });

    await withConfigPaths({ userFile: tplUserFile }, () =>
      cli(tplOnly.project, ["install", "--yes", "--trust"]),
    );
    expect(read(tplOnly.project, "CLAUDE.md")).toBe("# Private Kit\n");

    await using tplOnlyInteractive = await sandbox({ files: PROJECT, set: offline });
    vi.resetAllMocks();
    terminal(true);
    vi.mocked(confirm).mockResolvedValue(true);
    vi.mocked(multiselect).mockImplementation((_m, _c, initial) => Promise.resolve([...initial]));
    vi.mocked(text).mockImplementation((_m, initial) => Promise.resolve(initial));

    await withConfigPaths({ userFile: tplUserFile }, () =>
      cli(tplOnlyInteractive.project, ["install"]),
    );
    expect(read(tplOnlyInteractive.project, "CLAUDE.md")).toBe("# Private Kit\n");

    // 3. template + catalogs: interactive deduplicates and promotes catalog entry as (default);
    // --yes installs the configured template directly.
    await using bothInteractive = await sandbox({ files: PROJECT, set: offline });
    const bothUserFile = join(bothInteractive.home, "config.json");
    await writeFile(
      bothUserFile,
      json({ template: catalogKitRepo.url, catalogs: [acmeCatalog.url] }),
      "utf8",
    );

    let bothChoices: readonly { value: string; label?: string | undefined }[] = [];
    vi.resetAllMocks();
    terminal(true);
    vi.mocked(select).mockImplementation((_message, choices, initial) => {
      bothChoices = choices;
      return Promise.resolve(initial);
    });
    vi.mocked(confirm).mockResolvedValue(true);
    vi.mocked(multiselect).mockImplementation((_m, _c, initial) => Promise.resolve([...initial]));
    vi.mocked(text).mockImplementation((_m, initial) => Promise.resolve(initial));

    await withConfigPaths({ userFile: bothUserFile }, () =>
      cli(bothInteractive.project, ["install"]),
    );
    expect(bothChoices[0]?.label).toBe("acme/catalog-kit (Acme) (default)");
    expect(bothChoices.filter((c) => c.label?.includes("acme/catalog-kit"))).toHaveLength(1);
    expect(read(bothInteractive.project, "CLAUDE.md")).toBe("# Catalog Kit\n");

    await using bothYes = await sandbox({ files: PROJECT, set: offline });
    await withConfigPaths({ userFile: bothUserFile }, () =>
      cli(bothYes.project, ["install", "--yes"]),
    );
    expect(read(bothYes.project, "CLAUDE.md")).toBe("# Catalog Kit\n");
  });

  it("refuses disallowed batch sources, flags, and persistence before clearing conflicts or writing", async () => {
    await using box = await sandbox({ files: PROJECT });
    const managedFile = join(box.home, "managed.json");
    await writeFile(
      managedFile,
      json({
        policy: {
          blockedSources: ["gh:evil/"],
          allowedPersistence: ["committed"],
          allowedModes: ["rulesync"],
        },
      }),
      "utf8",
    );

    const conflictFile = join(box.project, ".ownctx", "conflicts", "PROCEDURE.md");
    await mkdir(join(box.project, ".ownctx", "conflicts"), { recursive: true });
    await writeFile(conflictFile, "# staged conflict\n", "utf8");

    // Mixed batch with a blocked source refuses before clearing conflicts or installing the first template.
    await expect(
      withConfigPaths({ managedFile }, () =>
        cli(box.project, ["install", FIXTURE_TEMPLATE, "gh:evil/kit", "--force", "--yes"]),
      ),
    ).rejects.toMatchObject({ code: "POLICY_VIOLATION", exitCode: 1 });
    expect(existsSync(conflictFile)).toBe(true);
    expect(has(box.project, RECORD)).toBe(false);

    // Batch with disallowed --gitignored refuses before clearing conflicts.
    await expect(
      withConfigPaths({ managedFile }, () =>
        cli(box.project, [
          "install",
          FIXTURE_TEMPLATE,
          "@acme/kit",
          "--gitignored",
          "--force",
          "--yes",
        ]),
      ),
    ).rejects.toMatchObject({ code: "POLICY_VIOLATION", exitCode: 1 });
    expect(existsSync(conflictFile)).toBe(true);

    // Batch with disallowed --mode refuses before clearing conflicts.
    await expect(
      withConfigPaths({ managedFile }, () =>
        cli(box.project, [
          "install",
          FIXTURE_TEMPLATE,
          "@acme/kit",
          "--mode",
          "native",
          "--force",
          "--yes",
        ]),
      ),
    ).rejects.toMatchObject({ code: "POLICY_VIOLATION", exitCode: 1 });
    expect(existsSync(conflictFile)).toBe(true);
  });
});
