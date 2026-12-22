// Unit tests for src/core/scope.ts: OS config file paths, user-scope root precedence
// (`OWNCTX_USER_DIR` > `config.json` `userDir` > `<dirname(userConfigFile())>/user`), effective
// scope resolution, and manifest scope compatibility guard.
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { unitFixture } from "../../test/helpers/unit-fixture.ts";
import {
  checkTemplateScope,
  effectiveScope,
  managedConfigFile,
  readLayeredConfig,
  resolveScope,
  systemConfigFile,
  userConfigFile,
  userScopeDir,
  withConfigPaths,
} from "./scope.ts";

async function isolate(): Promise<string> {
  const fixture = await unitFixture({ env: {} });
  onTestFinished(() => fixture[Symbol.asyncDispose]());
  return dirname(userConfigFile());
}

describe("userConfigFile", () => {
  it("uses APPDATA on win32 and falls back to AppData/Roaming when unset or empty", () => {
    vi.stubEnv("APPDATA", "/win/roaming");
    expect(userConfigFile("win32")).toBe(join("/win/roaming", "ownctx", "config.json"));

    vi.stubEnv("APPDATA", "");
    expect(userConfigFile("win32")).toBe(
      join(homedir(), "AppData", "Roaming", "ownctx", "config.json"),
    );

    vi.stubEnv("APPDATA", undefined);
    expect(userConfigFile("win32")).toBe(
      join(homedir(), "AppData", "Roaming", "ownctx", "config.json"),
    );
  });

  it("uses Library/Application Support on darwin", () => {
    expect(userConfigFile("darwin")).toBe(
      join(homedir(), "Library", "Application Support", "ownctx", "config.json"),
    );
  });

  it("uses XDG_CONFIG_HOME on linux and falls back to .config when unset or empty", () => {
    vi.stubEnv("XDG_CONFIG_HOME", "/xdg/config");
    expect(userConfigFile("linux")).toBe(join("/xdg/config", "ownctx", "config.json"));

    vi.stubEnv("XDG_CONFIG_HOME", "");
    expect(userConfigFile("linux")).toBe(join(homedir(), ".config", "ownctx", "config.json"));

    vi.stubEnv("XDG_CONFIG_HOME", undefined);
    expect(userConfigFile("linux")).toBe(join(homedir(), ".config", "ownctx", "config.json"));
  });
});

describe("systemConfigFile and managedConfigFile", () => {
  it("resolves OS-standard paths on linux, darwin, and win32 with ProgramData/ProgramFiles fallbacks", () => {
    expect(systemConfigFile("linux")).toBe("/etc/ownctx/config.json");
    expect(managedConfigFile("linux")).toBe("/etc/ownctx/managed.json");

    expect(systemConfigFile("darwin")).toBe("/Library/Application Support/ownctx/config.json");
    expect(managedConfigFile("darwin")).toBe("/Library/Application Support/ownctx/managed.json");

    vi.stubEnv("ProgramData", "D:\\ProgramData");
    vi.stubEnv("ProgramFiles", "D:\\Program Files");
    expect(systemConfigFile("win32")).toBe(join("D:\\ProgramData", "ownctx", "config.json"));
    expect(managedConfigFile("win32")).toBe(join("D:\\Program Files", "ownctx", "managed.json"));

    vi.stubEnv("ProgramData", "");
    vi.stubEnv("PROGRAMDATA", "");
    vi.stubEnv("ProgramFiles", "");
    vi.stubEnv("PROGRAMFILES", "");
    expect(systemConfigFile("win32")).toBe(join("C:\\ProgramData", "ownctx", "config.json"));
    expect(managedConfigFile("win32")).toBe(join("C:\\Program Files", "ownctx", "managed.json"));
  });
});

describe("readLayeredConfig and userScopeDir precedence", () => {
  it("layers OWNCTX_USER_DIR > user config > managed defaults > system config > default and respects OWNCTX_NO_SYSTEM_CONFIG=1", async () => {
    const dir = await isolate();
    vi.stubEnv("OWNCTX_NO_SYSTEM_CONFIG", undefined);
    const systemFile = join(dir, "sys-config.json");
    const managedFile = join(dir, "managed.json");
    const sysUser = join(dir, "sys-user");
    const managedUser = join(dir, "managed-user");

    mkdirSync(dir, { recursive: true });
    writeFileSync(systemFile, JSON.stringify({ userDir: sysUser, futureSys: 1 }));
    withConfigPaths({ systemFile }, () => {
      expect(userScopeDir()).toBe(resolve(sysUser));
      const layered = readLayeredConfig();
      expect(layered.warnings).toEqual([`${systemFile}: ignoring unknown key "futureSys"`]);

      // OWNCTX_NO_SYSTEM_CONFIG=1 skips system config
      vi.stubEnv("OWNCTX_NO_SYSTEM_CONFIG", "1");
      expect(userScopeDir()).toBe(join(dirname(userConfigFile()), "user"));
    });

    // managed.json defaults.userDir overrides system and is never bypassed by OWNCTX_NO_SYSTEM_CONFIG=1
    writeFileSync(
      managedFile,
      JSON.stringify({
        defaults: { userDir: managedUser, futureDef: true },
        policy: { allowedScopes: ["project"], futurePol: true },
      }),
    );
    withConfigPaths({ systemFile, managedFile }, () => {
      expect(userScopeDir()).toBe(resolve(managedUser));
      const layered = readLayeredConfig();
      expect(layered.managed.policy?.allowedScopes).toEqual(["project"]);
      expect(layered.warnings).toEqual([
        `${managedFile}: ignoring unknown key "defaults.futureDef"`,
        `${managedFile}: ignoring unknown key "policy.futurePol"`,
      ]);
    });
  });

  it("refuses unknown keys in user config.json and invalid values on known keys in managed.json", async () => {
    const dir = await isolate();
    const userPath = userConfigFile();
    mkdirSync(dirname(userPath), { recursive: true });
    writeFileSync(userPath, JSON.stringify({ unknownUserKey: true }));
    expect(() => readLayeredConfig()).toThrow(`${userPath}: unknownUserKey: unknown key`);

    writeFileSync(userPath, JSON.stringify({}));
    const badManaged = join(dir, "bad-managed.json");
    writeFileSync(badManaged, JSON.stringify({ defaults: { mode: "invalid-mode" } }));
    withConfigPaths({ managedFile: badManaged }, () => {
      expect(() => readLayeredConfig()).toThrow(`${badManaged}: defaults.mode`);
    });
  });
});

describe("userScopeDir and resolveScope", () => {
  it("follows OWNCTX_USER_DIR > config.json userDir > <dirname(userConfigFile())>/user", async () => {
    const dir = await isolate();
    const defaultUser = join(dirname(userConfigFile()), "user");
    expect(userScopeDir()).toBe(defaultUser);
    expect(resolveScope("/work/app", { user: false })).toEqual({
      root: "/work/app",
      scope: "project",
    });
    expect(resolveScope("/work/app", { scope: "project" })).toEqual({
      root: "/work/app",
      scope: "project",
    });
    expect(resolveScope("/work/app", { user: true })).toEqual({
      root: defaultUser,
      scope: "user",
    });
    expect(resolveScope("/work/app", { scope: "user" })).toEqual({
      root: defaultUser,
      scope: "user",
    });

    const configPath = userConfigFile();
    mkdirSync(dirname(configPath), { recursive: true });
    const dotfilesUser = join(dir, "dotfiles", "ownctx-user");
    writeFileSync(configPath, JSON.stringify({ userDir: dotfilesUser }));
    expect(userScopeDir()).toBe(resolve(dotfilesUser));

    const envUser = join(dir, "env-user");
    vi.stubEnv("OWNCTX_USER_DIR", envUser);
    expect(userScopeDir()).toBe(resolve(envUser));
    expect(resolveScope("/work/app", { user: true })).toEqual({
      root: resolve(envUser),
      scope: "user",
    });
  });

  it("expands a leading ~/ in OWNCTX_USER_DIR", async () => {
    await isolate();
    vi.stubEnv("OWNCTX_USER_DIR", "~/my-dotfiles/ownctx");
    expect(userScopeDir()).toBe(resolve(homedir(), "my-dotfiles/ownctx"));
  });
});

describe("effectiveScope", () => {
  it("returns user when --scope user / -u is set or record.scope is user, else project", () => {
    expect(effectiveScope(true, null)).toBe("user");
    expect(effectiveScope("user", null)).toBe("user");
    expect(effectiveScope({ scope: "user" }, null)).toBe("user");
    expect(effectiveScope({ user: true }, null)).toBe("user");
    expect(effectiveScope({ scope: "project" }, { scope: "user" })).toBe("user");
    expect(effectiveScope(false, { scope: "user" })).toBe("user");
    expect(effectiveScope(undefined, { scope: "user" })).toBe("user");
    expect(effectiveScope(false, { scope: "project" })).toBe("project");
    expect(effectiveScope({ scope: "project" }, null)).toBe("project");
    expect(effectiveScope(undefined, null)).toBe("project");
  });
});

describe("checkTemplateScope", () => {
  it("accepts matching scopes and refuses mismatched scopes naming --scope user / -u unless --force is passed", () => {
    expect(() => {
      checkTemplateScope("kit", "both", "user");
      checkTemplateScope("kit", "both", "project");
      checkTemplateScope("kit", "user", "user");
      checkTemplateScope("kit", "project", "project");
    }).not.toThrow();

    expect(() => checkTemplateScope("proj-only", "project", "user")).toThrow(
      /proj-only supports project scope only, not user scope.*--scope user \/ -u/u,
    );
    expect(() => checkTemplateScope("user-only", "user", "project")).toThrow(
      /user-only supports user scope only, not project scope.*--scope user \(or -u\)/u,
    );

    const warnings: string[] = [];
    checkTemplateScope("proj-only", "project", "user", {
      force: true,
      onWarn: (message) => warnings.push(message),
    });
    expect(warnings).toEqual([
      expect.stringMatching(/proj-only declares scope "project".*--force/u),
    ]);
  });
});
