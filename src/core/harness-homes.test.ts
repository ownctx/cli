// Unit tests for src/core/harness-homes.ts: `HOME_DIR` precedence, per-variable tilde expansion,
// `KIRO_HOME` filtering, `omp` profile/config resolution, global output path resolution, and
// isolated global environment construction.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, parse, resolve } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { isProtectedUserRoot } from "./user-outputs-clean.ts";
import {
  configuredHarnessHomeEntries,
  configuredHarnessHomes,
  homeOf,
  isolatedUserScopeEnv,
  resolveUserOutputPaths,
  HARNESS_HOME_ENV_VARS,
} from "./harness-homes.ts";

describe("homeOf", () => {
  it("honors non-empty HOME_DIR before HOME and USERPROFILE", () => {
    const env: NodeJS.ProcessEnv = {
      HOME_DIR: "/custom/home-dir",
      HOME: "/custom/home",
      USERPROFILE: "/custom/profile",
    };
    expect(homeOf(env)).toBe(resolve("/custom/home-dir"));
    expect(homeOf({ HOME_DIR: "", HOME: "/custom/home" })).toBe(resolve("/custom/home"));
    expect(homeOf({ HOME: "", USERPROFILE: "/custom/profile" })).toBe(resolve("/custom/profile"));
  });
});

describe("configuredHarnessHomeEntries and resolveUserOutputPaths", () => {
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
    expect(configuredHarnessHomes(derivedEnv)).toEqual([resolve(dshHome)]);
    expect(resolveUserOutputPaths("skills/s1/SKILL.md", derivedEnv)).toEqual([
      resolve(home, "skills/s1/SKILL.md"),
    ]);
    expect(isProtectedUserRoot(dshHome, derivedEnv)).toBe(true);
    expect(isProtectedUserRoot(derivedKimchi, derivedEnv)).toBe(false);

    const activeEnv: NodeJS.ProcessEnv = {
      HOME: home,
      KIMCHI_CODING_AGENT_DIR: derivedKimchi,
      KIMCHI_CODING_AGENT_DIR_DERIVED: join(dir.path, "other-derived"),
    };
    expect(configuredHarnessHomes(activeEnv)).toEqual([resolve(derivedKimchi)]);
    expect(resolveUserOutputPaths("skills/s1/SKILL.md", activeEnv)).toEqual([
      resolve(derivedKimchi, "skills/s1/SKILL.md"),
    ]);
    expect(isProtectedUserRoot(derivedKimchi, activeEnv)).toBe(true);
  });

  it("expands tilde relative to homeOf(env) strictly for DEEPAGENTS_HOME, DSH_HOME, and KIMCHI_CODING_AGENT_DIR", () => {
    const home = resolve("/virtual/home-dir");
    const expanding = configuredHarnessHomeEntries({
      HOME_DIR: home,
      DEEPAGENTS_HOME: "~/da",
      DSH_HOME: "~/dsh",
      KIMCHI_CODING_AGENT_DIR: "~/kimchi",
    });
    expect(expanding).toEqual([
      ["DEEPAGENTS_HOME", resolve(home, "da")],
      ["DSH_HOME", resolve(home, "dsh")],
      ["KIMCHI_CODING_AGENT_DIR", resolve(home, "kimchi")],
    ]);

    const nonExpanding = configuredHarnessHomeEntries({
      HOME_DIR: home,
      CLAUDE_CONFIG_DIR: "~/claude",
      FREEHAND_HOME: "~/freehand",
      HERMES_HOME: "~/hermes",
      KIMI_CODE_HOME: "~/kimi",
      PI_CODING_AGENT_DIR: "~/omp-agent",
    });
    expect(nonExpanding).toEqual([
      ["CLAUDE_CONFIG_DIR", resolve("~/claude")],
      ["HERMES_HOME", resolve("~/hermes")],
      ["KIMI_CODE_HOME", resolve("~/kimi")],
      ["FREEHAND_HOME", resolve("~/freehand")],
      ["PI_CODING_AGENT_DIR", resolve("~/omp-agent")],
    ]);
  });

  it("ignores relative, root, home, and home-ancestor KIRO_HOME values while accepting valid absolute paths", () => {
    const home = resolve("/virtual/users/alice");
    const root = parse(home).root;
    expect(configuredHarnessHomeEntries({ HOME: home, KIRO_HOME: "relative/kiro" })).toEqual([]);
    expect(
      configuredHarnessHomeEntries({ HOME: home, KIRO_HOME: ` ${join(home, ".kiro")}` }),
    ).toEqual([]);
    expect(configuredHarnessHomeEntries({ HOME: home, KIRO_HOME: root })).toEqual([]);
    expect(configuredHarnessHomeEntries({ HOME: home, KIRO_HOME: home })).toEqual([]);
    expect(
      configuredHarnessHomeEntries({ HOME: home, KIRO_HOME: resolve("/virtual/users") }),
    ).toEqual([]);

    const valid = resolve("/virtual/custom-kiro");
    expect(configuredHarnessHomeEntries({ HOME: home, KIRO_HOME: valid })).toEqual([
      ["KIRO_HOME", valid],
    ]);
  });

  it("resolves omp profile and config overrides without double-emitting PI_CODING_AGENT_DIR", () => {
    const home = resolve("/virtual/home");

    // OMP_PROFILE wins over PI_PROFILE and PI_CODING_AGENT_DIR, emitting PI_CODING_AGENT_DIR once.
    const both = configuredHarnessHomeEntries({
      HOME: home,
      OMP_PROFILE: "work",
      PI_PROFILE: "other",
      PI_CODING_AGENT_DIR: resolve("/virtual/manual-omp"),
    });
    expect(both).toEqual([["PI_CODING_AGENT_DIR", resolve(home, ".omp/profiles/work/agent")]]);

    // PI_CONFIG_DIR renames `.omp` under homeOf(env) for both profiles and default agent dir.
    expect(
      configuredHarnessHomeEntries({
        HOME_DIR: home,
        PI_CONFIG_DIR: ".custom-omp",
      }),
    ).toEqual([["PI_CODING_AGENT_DIR", resolve(home, ".custom-omp/agent")]]);

    // PI_PROFILE-derived PI_CODING_AGENT_DIR is ignored when OMP_PROFILE resets to default.
    expect(
      configuredHarnessHomeEntries({
        HOME: home,
        OMP_PROFILE: "default",
        PI_PROFILE: "work",
        PI_CODING_AGENT_DIR: join(home, ".omp", "profiles", "work", "agent"),
      }),
    ).toEqual([]);

    // Default `<home>/.omp/agent` and invalid profile names yield no override.
    expect(
      configuredHarnessHomeEntries({
        HOME: home,
        PI_CODING_AGENT_DIR: resolve(home, ".omp/agent"),
      }),
    ).toEqual([]);
    expect(configuredHarnessHomeEntries({ HOME: home, OMP_PROFILE: "../escape" })).toEqual([]);
    expect(configuredHarnessHomeEntries({ HOME: home, OMP_PROFILE: "CON" })).toEqual([]);
  });

  it.each(HARNESS_HOME_ENV_VARS)(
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
      expect(resolveUserOutputPaths("skills/s1/SKILL.md", env)).toEqual([resolve(expected)]);
      expect(resolveUserOutputPaths(".codex/AGENTS.md", env)).toEqual([
        resolve(home, ".codex/AGENTS.md"),
      ]);
    },
  );
});

describe("isolatedUserScopeEnv", () => {
  it("sets fake HOME_DIR/HOME, clears all tool-home and companion vars, and maps active overrides", async () => {
    await using tmp = await createFixture({});
    const realHome = resolve("/virtual/real-home");
    const claudeDir = resolve("/virtual/claude");
    const iso = isolatedUserScopeEnv(tmp.path, {
      HOME_DIR: realHome,
      CLAUDE_CONFIG_DIR: claudeDir,
      OMP_PROFILE: "work",
      PI_PROFILE: "ignored",
      PI_CONFIG_DIR: ".custom-omp",
      KIMCHI_CODING_AGENT_DIR: "/virtual/kimchi",
      KIMCHI_CODING_AGENT_DIR_DERIVED: "/virtual/kimchi",
    });

    expect(iso.realHome).toBe(realHome);
    expect(iso.env["HOME"]).toBe(iso.fakeHome);
    expect(iso.env["USERPROFILE"]).toBe(iso.fakeHome);
    expect(iso.env["HOME_DIR"]).toBe(iso.fakeHome);
    expect(iso.env["OMP_PROFILE"]).toBe("");
    expect(iso.env["PI_PROFILE"]).toBe("");
    expect(iso.env["PI_CONFIG_DIR"]).toBe("");
    expect(iso.env["KIMCHI_CODING_AGENT_DIR"]).toBe("");
    expect(iso.env["KIMCHI_CODING_AGENT_DIR_DERIVED"]).toBe("");
    expect(iso.env["KIRO_HOME"]).toBe("");

    const fakeClaude = resolve(join(tmp.path, "CLAUDE_CONFIG_DIR"));
    const fakeOmp = resolve(join(tmp.path, "PI_CODING_AGENT_DIR"));
    expect(iso.env["CLAUDE_CONFIG_DIR"]).toBe(fakeClaude);
    expect(iso.env["PI_CODING_AGENT_DIR"]).toBe(fakeOmp);
    expect(iso.harnessDirMap.get(fakeClaude)).toBe(claudeDir);
    expect(iso.harnessDirMap.get(fakeOmp)).toBe(
      resolve(realHome, ".custom-omp/profiles/work/agent"),
    );
  });
});
