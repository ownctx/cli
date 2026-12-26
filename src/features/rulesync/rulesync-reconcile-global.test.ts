import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { isolatedUserScopeEnv, HARNESS_HOME_ENV_VARS } from "../../core/harness-homes.ts";
import { repositoryRulesync } from "../../../test/helpers/repository-rulesync.ts";
import { generateGlobalBase } from "./rulesync-reconcile-global.ts";

describe("generateGlobalBase", () => {
  it("regenerates previous .rulesync/ sources in a scratch home and maps outputs to real home paths", async () => {
    await using realHome = await createFixture();
    const rulesync = await repositoryRulesync();
    // Populate every tool-home env var so `isolatedUserScopeEnv` cannot inherit a host directory.
    const toolHomes = Object.fromEntries(
      HARNESS_HOME_ENV_VARS.map((name) => [name, join(realHome.path, name)]),
    );
    const sourceEnv: NodeJS.ProcessEnv = {
      HOME: realHome.path,
      USERPROFILE: realHome.path,
      XDG_CONFIG_HOME: join(realHome.path, ".config"),
      APPDATA: join(realHome.path, "AppData", "Roaming"),
      ...toolHomes,
    };
    const previousBase = new Map<string, string>([
      [
        ".rulesync/rules/core.md",
        '---\nroot: true\ntargets: ["*"]\ndescription: "core rule"\n---\n\n# Core Rule\n',
      ],
      [
        ".rulesync/hooks.jsonc",
        JSON.stringify({
          version: 1,
          hooks: { stop: [{ command: "sh ownctx-global-base-test.sh", timeout: 600 }] },
        }),
      ],
    ]);

    const outputs = await generateGlobalBase(
      previousBase,
      ["claudecode", "claudecode"],
      rulesync,
      sourceEnv,
    );

    const claudeDir = resolve(realHome.path, "CLAUDE_CONFIG_DIR");
    expect(outputs.get(join(claudeDir, "settings.json"))).toContain("ownctx-global-base-test.sh");
    expect(outputs.get(join(claudeDir, "CLAUDE.md"))).toContain("# Core Rule");
    expect(await readdir(realHome.path)).toEqual([]);
  });

  it("isolates active KIMCHI_CODING_AGENT_DIR back to the real tool home and ignores derived values", async () => {
    await using realHome = await createFixture();
    await using scratch = await createFixture();
    const rulesync = await repositoryRulesync();
    const kimchiDir = join(realHome.path, "custom-kimchi");
    const previousBase = new Map<string, string>([
      [
        ".rulesync/rules/core.md",
        '---\nroot: true\ntargets: ["*"]\ndescription: "core rule"\n---\n\n# Kimchi Rule\n',
      ],
    ]);

    const activeSourceEnv: NodeJS.ProcessEnv = {
      HOME: realHome.path,
      USERPROFILE: realHome.path,
      XDG_CONFIG_HOME: join(realHome.path, ".config"),
      APPDATA: join(realHome.path, "AppData", "Roaming"),
      KIMCHI_CODING_AGENT_DIR: kimchiDir,
      KIMCHI_CODING_AGENT_DIR_DERIVED: join(realHome.path, "other-derived"),
    };
    const activeIso = isolatedUserScopeEnv(join(scratch.path, "active"), activeSourceEnv);
    expect(activeIso.env["KIMCHI_CODING_AGENT_DIR_DERIVED"]).toBe("");
    expect([...activeIso.harnessDirMap.values()]).toEqual([resolve(kimchiDir)]);

    const activeOutputs = await generateGlobalBase(
      previousBase,
      ["kimchi"],
      rulesync,
      activeSourceEnv,
    );
    expect(activeOutputs.get(join(resolve(kimchiDir), "AGENTS.md"))).toContain("# Kimchi Rule");
    expect(await readdir(realHome.path)).toEqual([]);

    const derivedSourceEnv: NodeJS.ProcessEnv = {
      HOME: realHome.path,
      USERPROFILE: realHome.path,
      XDG_CONFIG_HOME: join(realHome.path, ".config"),
      APPDATA: join(realHome.path, "AppData", "Roaming"),
      KIMCHI_CODING_AGENT_DIR: kimchiDir,
      KIMCHI_CODING_AGENT_DIR_DERIVED: kimchiDir,
    };
    const derivedIso = isolatedUserScopeEnv(join(scratch.path, "derived"), derivedSourceEnv);
    expect(derivedIso.env["KIMCHI_CODING_AGENT_DIR"]).toBe("");
    expect(derivedIso.env["KIMCHI_CODING_AGENT_DIR_DERIVED"]).toBe("");
    expect(derivedIso.harnessDirMap.size).toBe(0);

    const derivedOutputs = await generateGlobalBase(
      previousBase,
      ["kimchi"],
      rulesync,
      derivedSourceEnv,
    );
    expect(
      derivedOutputs.get(join(resolve(realHome.path), ".config/kimchi/harness/AGENTS.md")),
    ).toContain("# Kimchi Rule");
    expect(await readdir(realHome.path)).toEqual([]);
  });

  it("isolates OMP_PROFILE and HOME_DIR and maps omp outputs back to the real profile directory", async () => {
    await using realHome = await createFixture();
    const rulesync = await repositoryRulesync();
    const sourceEnv: NodeJS.ProcessEnv = {
      HOME_DIR: realHome.path,
      OMP_PROFILE: "work",
    };
    const previousBase = new Map<string, string>([
      [
        ".rulesync/rules/core.md",
        '---\nroot: true\ntargets: ["*"]\ndescription: "core rule"\n---\n\n# OMP Rule\n',
      ],
    ]);

    const outputs = await generateGlobalBase(previousBase, ["omp"], rulesync, sourceEnv);

    expect(
      outputs.get(join(resolve(realHome.path), ".omp/profiles/work/agent/AGENTS.md")),
    ).toContain("# OMP Rule");
    expect(await readdir(realHome.path)).toEqual([]);
  });
});
