// Unit tests for src/core/generated.ts: `.ownctx/generated.json` read/write, global output path
// resolution across Rulesync's tool-home env vars, fenced block stripping, and strict category
// precedence during dropped global output cleanup.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import {
  cleanDroppedGlobal,
  isProtectedUserRoot,
  isSharedConfig,
  stripRulesyncFence,
} from "./generated-clean.ts";
import {
  configuredToolHomes,
  droppedGenerated,
  pathsOwnedOnlyBy,
  readGenerated,
  removeGeneratedForTemplate,
  resolveGlobalOutputPaths,
  sha256Of,
  type StoredGeneratedEntry,
  TOOL_HOME_ENV_VARS,
  updateGeneratedForTemplate,
  writeGenerated,
} from "./generated.ts";

describe("readGenerated and writeGenerated", () => {
  it("round-trips entries sorted by path with normalized templates arrays and is idempotent when unchanged", async () => {
    await using dir = await createFixture({});
    expect(readGenerated(dir.path).size).toBe(0);

    const entries = new Map([
      [
        "/b/file.md",
        { sha256: sha256Of("b"), feature: "rules", templates: ["beta", "alpha", "beta"] },
      ],
      ["/a/file.md", { sha256: sha256Of("a"), feature: "skills", templates: ["alpha"] }],
    ]);
    expect(writeGenerated(dir.path, entries)).toBe(true);
    expect(writeGenerated(dir.path, entries)).toBe(false);

    const raw = readFileSync(join(dir.path, ".ownctx/generated.json"), "utf8");
    expect(JSON.parse(raw)).not.toHaveProperty("version");
    expect(raw.indexOf("/a/file.md")).toBeLessThan(raw.indexOf("/b/file.md"));
    expect(readGenerated(dir.path)).toEqual(
      new Map([
        ["/a/file.md", { sha256: sha256Of("a"), feature: "skills", templates: ["alpha"] }],
        ["/b/file.md", { sha256: sha256Of("b"), feature: "rules", templates: ["alpha", "beta"] }],
      ]),
    );
  });

  it("refuses generated.json entries missing the required templates array", async () => {
    await using dir = await createFixture({
      ".ownctx/generated.json": JSON.stringify({
        files: { "/a/file.md": { sha256: sha256Of("a"), feature: "rules" } },
      }),
    });
    expect(() => readGenerated(dir.path)).toThrow(/templates/u);
  });
});

describe("multi-template generated ownership helpers", () => {
  it("tracks shared paths across templates and drops paths only once their last owner leaves", () => {
    const initial = updateGeneratedForTemplate(
      new Map<string, StoredGeneratedEntry>(),
      "alpha",
      new Map([
        ["/home/CLAUDE.md", { sha256: sha256Of("a"), feature: "rules" }],
        ["/home/skills/a/SKILL.md", { sha256: sha256Of("sa"), feature: "skills" }],
      ]),
    );
    expect(initial.dropped.size).toBe(0);

    const withBeta = updateGeneratedForTemplate(
      initial.next,
      "beta",
      new Map([
        ["/home/CLAUDE.md", { sha256: sha256Of("ab"), feature: "rules" }],
        ["/home/skills/b/SKILL.md", { sha256: sha256Of("sb"), feature: "skills" }],
      ]),
    );
    expect(withBeta.next.get("/home/CLAUDE.md")?.templates).toEqual(["alpha", "beta"]);
    expect([...pathsOwnedOnlyBy(withBeta.next, "alpha").keys()]).toEqual([
      "/home/skills/a/SKILL.md",
    ]);

    const afterRemoveAlpha = removeGeneratedForTemplate(withBeta.next, "alpha");
    expect([...afterRemoveAlpha.dropped.keys()]).toEqual(["/home/skills/a/SKILL.md"]);
    expect(afterRemoveAlpha.next.get("/home/CLAUDE.md")?.templates).toEqual(["beta"]);

    const afterRemoveBeta = removeGeneratedForTemplate(afterRemoveAlpha.next, "beta");
    expect([...afterRemoveBeta.dropped.keys()].toSorted()).toEqual([
      "/home/CLAUDE.md",
      "/home/skills/b/SKILL.md",
    ]);
    expect(afterRemoveBeta.next.size).toBe(0);
  });
});

describe("resolveGlobalOutputPaths", () => {
  it("includes FREEHAND_HOME, DSH_HOME, and KIMCHI_CODING_AGENT_DIR in TOOL_HOME_ENV_VARS", () => {
    expect(TOOL_HOME_ENV_VARS).toContain("FREEHAND_HOME");
    expect(TOOL_HOME_ENV_VARS).toContain("DSH_HOME");
    expect(TOOL_HOME_ENV_VARS).toContain("KIMCHI_CODING_AGENT_DIR");
  });

  it("ignores KIMCHI_CODING_AGENT_DIR when it matches KIMCHI_CODING_AGENT_DIR_DERIVED and honors it when distinct", async () => {
    await using dir = await createFixture({});
    const home = join(dir.path, "home");
    const derivedKimchi = join(dir.path, "kimchi-derived/nested");
    const dshHome = join(dir.path, "dsh-home/nested");
    mkdirSync(join(derivedKimchi, "skills/s1"), { recursive: true });
    writeFileSync(join(derivedKimchi, "skills/s1/SKILL.md"), "# Derived\n");

    const derivedEnv: NodeJS.ProcessEnv = {
      HOME: home,
      DSH_HOME: dshHome,
      KIMCHI_CODING_AGENT_DIR: derivedKimchi,
      KIMCHI_CODING_AGENT_DIR_DERIVED: derivedKimchi,
    };
    expect(configuredToolHomes(derivedEnv)).toEqual([resolve(dshHome)]);
    expect(resolveGlobalOutputPaths("skills/s1/SKILL.md", derivedEnv)).toEqual([
      resolve(home, "skills/s1/SKILL.md"),
    ]);
    expect(isProtectedUserRoot(dshHome, derivedEnv)).toBe(true);
    expect(isProtectedUserRoot(derivedKimchi, derivedEnv)).toBe(false);

    const activeEnv: NodeJS.ProcessEnv = {
      HOME: home,
      KIMCHI_CODING_AGENT_DIR: derivedKimchi,
      KIMCHI_CODING_AGENT_DIR_DERIVED: join(dir.path, "other-derived"),
    };
    expect(configuredToolHomes(activeEnv)).toEqual([resolve(derivedKimchi)]);
    expect(resolveGlobalOutputPaths("skills/s1/SKILL.md", activeEnv)).toEqual([
      resolve(derivedKimchi, "skills/s1/SKILL.md"),
    ]);
    expect(isProtectedUserRoot(derivedKimchi, activeEnv)).toBe(true);
  });

  it.each(TOOL_HOME_ENV_VARS)(
    "resolves global paths under %s before homedir when the file exists there",
    async (envVar) => {
      await using dir = await createFixture({});
      const home = join(dir.path, "home");
      const toolHome = join(dir.path, envVar.toLowerCase());
      mkdirSync(join(home, ".claude"), { recursive: true });
      mkdirSync(join(toolHome, "skills/s1"), { recursive: true });
      const expected = join(toolHome, "skills/s1/SKILL.md");
      writeFileSync(expected, "# Skill\n");

      const env: NodeJS.ProcessEnv = { HOME: home, [envVar]: toolHome };
      expect(resolveGlobalOutputPaths("skills/s1/SKILL.md", env)).toEqual([resolve(expected)]);
      expect(resolveGlobalOutputPaths(".codex/AGENTS.md", env)).toEqual([
        resolve(home, ".codex/AGENTS.md"),
      ]);
    },
  );
});

describe("stripRulesyncFence", () => {
  it("strips only the fenced block while keeping unmanaged user text and returns null when whitespace remains", () => {
    const onlyFence = "<!-- Generated by Rulesync -->\n# Template\n<!-- End of Rulesync -->\n";
    expect(stripRulesyncFence(onlyFence)).toEqual({ hadFence: true, remaining: null });

    const withUser =
      "# Personal top\n\n<!-- Generated by Rulesync -->\n# Template\n<!-- End of Rulesync -->\n\n# Personal bottom\n";
    expect(stripRulesyncFence(withUser)).toEqual({
      hadFence: true,
      remaining: "# Personal top\n\n# Personal bottom\n",
    });

    const plain = "# No fence here\n";
    expect(stripRulesyncFence(plain)).toEqual({ hadFence: false, remaining: plain });
  });
});

describe("cleanDroppedGlobal category precedence", () => {
  it("enforces (a) fenced strip before hash match, (b) shared JSON reverse-merge / non-JSON warning without whole-delete, and (c) hash-matched non-shared delete with protected roots", async () => {
    await using dir = await createFixture({});
    const home = join(dir.path, "home");
    const claudeDir = join(dir.path, "claude-home");
    mkdirSync(join(home, ".codex"), { recursive: true });
    mkdirSync(join(claudeDir, "skills/dropped-clean"), { recursive: true });
    mkdirSync(join(claudeDir, "skills/dropped-edited"), { recursive: true });

    const env: NodeJS.ProcessEnv = { HOME: home, CLAUDE_CONFIG_DIR: claudeDir };

    // (a1) Fenced file with personal notes whose SHA-256 STILL matches generated.json: must strip fence only, never delete!
    const fencedWithPersonal = join(claudeDir, "CLAUDE.md");
    const fencedText =
      "# My personal notes\n\n<!-- Generated by Rulesync -->\n# Managed\n<!-- End of Rulesync -->\n";
    writeFileSync(fencedWithPersonal, fencedText);

    // (a2) Fenced file with only managed content: must delete file without removing $CLAUDE_CONFIG_DIR.
    const fencedOnly = join(home, ".codex/AGENTS.md");
    const fencedOnlyText = "<!-- Generated by Rulesync -->\n# Managed\n<!-- End of Rulesync -->\n";
    writeFileSync(fencedOnly, fencedOnlyText);

    // (b1) Shared JSON config whose SHA-256 matches generated.json: must reverse-merge, NEVER whole-delete!
    const sharedJson = join(claudeDir, "settings.json");
    const sharedJsonText = '{\n  "theme": "dark",\n  "hooks": { "stop": ["tpl"] }\n}\n';
    writeFileSync(sharedJson, sharedJsonText);

    // (b2) Non-JSON shared config (TOML) whose SHA-256 matches generated.json: must keep with warning!
    const sharedToml = join(home, ".codex/config.toml");
    const sharedTomlText = '[mcp_servers.demo]\ncommand = "demo"\n';
    writeFileSync(sharedToml, sharedTomlText);

    // (c1) Unmodified non-shared copy: must whole-delete and prune empty skill folder (keeping $CLAUDE_CONFIG_DIR).
    const cleanSkill = join(claudeDir, "skills/dropped-clean/SKILL.md");
    const cleanSkillText = "# Clean skill\n";
    writeFileSync(cleanSkill, cleanSkillText);

    // (c2) Locally edited non-shared copy: hash mismatch -> must keep on disk!
    const editedSkill = join(claudeDir, "skills/dropped-edited/SKILL.md");
    writeFileSync(editedSkill, "# Edited by user\n");

    const previous = new Map([
      [fencedWithPersonal, { sha256: sha256Of(fencedText), feature: "rules" }],
      [fencedOnly, { sha256: sha256Of(fencedOnlyText), feature: "rules" }],
      [sharedJson, { sha256: sha256Of(sharedJsonText), feature: "hooks" }],
      [sharedToml, { sha256: sha256Of(sharedTomlText), feature: "mcp" }],
      [cleanSkill, { sha256: sha256Of(cleanSkillText), feature: "skills" }],
      [editedSkill, { sha256: sha256Of("# Original skill\n"), feature: "skills" }],
    ]);

    const dropped = droppedGenerated(previous, new Map());
    const result = await cleanDroppedGlobal(dropped, {
      env,
      reverseMerge: (absPath, now) => {
        if (absPath === sharedJson) return '{\n  "theme": "dark"\n}\n';
        return now;
      },
    });

    // (a1) personal notes preserved
    expect(existsSync(fencedWithPersonal)).toBe(true);
    expect(readFileSync(fencedWithPersonal, "utf8")).toBe("# My personal notes\n");
    // (a2) empty fenced file deleted, protected ~/.codex preserved
    expect(existsSync(fencedOnly)).toBe(false);
    expect(existsSync(join(home, ".codex"))).toBe(true);
    // (b1) shared JSON reverse-merged, never deleted
    expect(existsSync(sharedJson)).toBe(true);
    expect(readFileSync(sharedJson, "utf8")).toBe('{\n  "theme": "dark"\n}\n');
    // (b2) shared TOML kept with warning
    expect(existsSync(sharedToml)).toBe(true);
    expect(result.warnings).toEqual([
      expect.stringMatching(/keeping shared user config.*config\.toml/u),
    ]);
    // (c1) unmodified skill deleted and its empty folder pruned, protected $CLAUDE_CONFIG_DIR preserved
    expect(existsSync(cleanSkill)).toBe(false);
    expect(existsSync(join(claudeDir, "skills/dropped-clean"))).toBe(false);
    expect(existsSync(claudeDir)).toBe(true);
    // (c2) edited skill kept untouched
    expect(existsSync(editedSkill)).toBe(true);
    expect(readFileSync(editedSkill, "utf8")).toBe("# Edited by user\n");
  });

  it("protects $HOME, arbitrary direct child harness roots, and $XDG_CONFIG_HOME even with a trailing slash on $HOME", async () => {
    await using dir = await createFixture({});
    const home = join(dir.path, "home");
    const xdg = join(home, "xdg/nested");
    const files = [
      join(home, ".freehand/skills/s1/SKILL.md"),
      join(home, ".rovo/rules/r1.md"),
      join(home, ".future-harness/sub/note.md"),
      join(xdg, "app/config.txt"),
    ];
    for (const file of files) {
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, "# generated\n");
    }
    const env: NodeJS.ProcessEnv = { HOME: `${home}/`, XDG_CONFIG_HOME: xdg };
    const previous = new Map(
      files.map((file) => [file, { sha256: sha256Of("# generated\n"), feature: "skills" }]),
    );

    await cleanDroppedGlobal(droppedGenerated(previous, new Map()), { env });

    for (const file of files) expect(existsSync(file)).toBe(false);
    expect(existsSync(join(home, ".freehand/skills"))).toBe(false);
    expect(existsSync(join(home, ".freehand"))).toBe(true);
    expect(existsSync(join(home, ".rovo/rules"))).toBe(false);
    expect(existsSync(join(home, ".rovo"))).toBe(true);
    expect(existsSync(join(home, ".future-harness/sub"))).toBe(false);
    expect(existsSync(join(home, ".future-harness"))).toBe(true);
    expect(existsSync(join(xdg, "app"))).toBe(false);
    expect(existsSync(xdg)).toBe(true);
    expect(existsSync(home)).toBe(true);
  });

  it("handles filesystem root $HOME without protecting arbitrary top-level directories", () => {
    const rootHome = resolve("/");
    expect(isProtectedUserRoot(rootHome, { HOME: rootHome })).toBe(true);
    expect(isProtectedUserRoot(resolve(rootHome, "tmp"), { HOME: rootHome })).toBe(false);
  });
});

describe("isSharedConfig", () => {
  it("protects settings and config.toml by basename while excluding metadata files and speculative settings feature", () => {
    expect(isSharedConfig("/home/alice/.claude/settings.json", "other")).toBe(true);
    expect(isSharedConfig("/home/alice/.claude/settings.jsonc", "other")).toBe(true);
    expect(isSharedConfig("/home/alice/.codex/config.toml", "other")).toBe(true);
    expect(isSharedConfig("/home/alice/.tool/custom.json", "settings")).toBe(false);

    for (const feature of ["hooks", "mcp", "permissions", "models"]) {
      expect(isSharedConfig("/home/alice/.tool/custom.json", feature)).toBe(true);
    }
    for (const base of ["rulesync.jsonc", "rulesync.local.jsonc", ".rulesync-hooks-lock.json"]) {
      expect(isSharedConfig(`/home/alice/${base}`, "hooks")).toBe(false);
    }
  });
});
