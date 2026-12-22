// Layered settings: system < managed defaults < user < `OWNCTX_*`, with managed `policy` on top,
// independent `officialCatalog`/`communityCatalog` controls, `OWNCTX_NO_SYSTEM_CONFIG=1`,
// unknown-key handling, deduplicated `catalogs`, and `template` validation incl. `ownctx/<id>`.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { unitFixture } from "../../../test/helpers/unit-fixture.ts";
import { BUILTIN_CATALOG } from "../../core/official.ts";
import { userConfigFile, withConfigPaths } from "../../core/scope.ts";
import { userSettings } from "./templates-config.ts";

async function isolate(): Promise<string> {
  const fixture = await unitFixture({ env: {} });
  onTestFinished(() => fixture[Symbol.asyncDispose]());
  return fixture.home;
}

function writeJson(file: string, content: object): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(content));
  return file;
}

function configure(config: object): string {
  return writeJson(userConfigFile(), config);
}

describe("the default template and source validation", () => {
  it("reads the configuration's template including ownctx/<id>, OWNCTX_TEMPLATE over it", async () => {
    await isolate();
    configure({ template: "ownctx/spec-driven" });
    expect(userSettings().template).toBe("ownctx/spec-driven");
    vi.stubEnv("OWNCTX_TEMPLATE", "npm:@beta/kit");
    expect(userSettings().template).toBe("npm:@beta/kit");
  });

  it("refuses invalid template source syntax (including bundled:<id> and malformed ownctx/) naming source and valid forms", async () => {
    await isolate();
    const file = configure({ template: "not a valid source!" });
    expect(() => userSettings()).toThrow(
      new RegExp(
        `${file.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&")}:.*not a valid source!.*pass <id>, ownctx/<id>`,
        "u",
      ),
    );

    configure({ template: "bundled:spec-driven" });
    expect(() => userSettings()).toThrow(/bundled:spec-driven/u);

    configure({});
    vi.stubEnv("OWNCTX_TEMPLATE", "ownctx/BadId");
    expect(() => userSettings()).toThrow(/OWNCTX_TEMPLATE:.*ownctx\/BadId/u);
  });
});

describe("layered precedence, OWNCTX_NO_SYSTEM_CONFIG, and unknown keys", () => {
  it("follows system config.json < managed.json defaults < user config.json < env and skips only system on OWNCTX_NO_SYSTEM_CONFIG=1", async () => {
    const home = await isolate();
    vi.stubEnv("OWNCTX_NO_SYSTEM_CONFIG", undefined);
    const systemFile = writeJson(join(home, "etc", "config.json"), {
      template: "@sys/kit",
    });
    const managedFile = writeJson(join(home, "etc", "managed.json"), {
      defaults: { template: "@managed/kit", mode: "native" },
      policy: { allowedModes: ["native"] },
    });

    withConfigPaths({ systemFile, managedFile }, () => {
      expect(userSettings()).toMatchObject({
        template: "@managed/kit",
        defaults: { template: "@managed/kit", mode: "native" },
        policy: { allowedModes: ["native"] },
        managedFile,
      });

      configure({ template: "@user/kit" });
      expect(userSettings().template).toBe("@user/kit");

      vi.stubEnv("OWNCTX_TEMPLATE", "@env/kit");
      expect(userSettings().template).toBe("@env/kit");
    });

    configure({});
    vi.stubEnv("OWNCTX_TEMPLATE", undefined);
    const managedPolicyOnly = writeJson(join(home, "etc", "managed-policy.json"), {
      policy: { allowedModes: ["rulesync"] },
    });
    withConfigPaths({ systemFile, managedFile: managedPolicyOnly }, () => {
      expect(userSettings().template).toBe("@sys/kit");
      vi.stubEnv("OWNCTX_NO_SYSTEM_CONFIG", "1");
      const settings = userSettings();
      expect(settings.template).toBeUndefined();
      expect(settings.policy.allowedModes).toEqual(["rulesync"]);
      expect(settings.managedFile).toBe(managedPolicyOnly);
    });
  });

  it("refuses unknown keys in user config.json while warning and ignoring unknown keys in system and managed configs", async () => {
    const home = await isolate();
    vi.stubEnv("OWNCTX_NO_SYSTEM_CONFIG", undefined);
    const file = configure({ registries: { acme: "npm:@acme/index" }, template: "@acme/web" });
    expect(() => userSettings()).toThrow(`${file}: registries: unknown key`);

    configure({});
    const systemFile = writeJson(join(home, "etc", "sys.json"), {
      template: "@sys/kit",
      futureSystemKey: true,
    });
    const managedFile = writeJson(join(home, "etc", "managed.json"), {
      futureRoot: 1,
      defaults: { mode: "native", futureDefault: "x" },
      policy: { allowNoMetadata: false, futurePolicy: ["a"] },
    });

    withConfigPaths({ systemFile, managedFile }, () => {
      const settings = userSettings();
      expect(settings.template).toBe("@sys/kit");
      expect(settings.defaults.mode).toBe("native");
      expect(settings.policy.allowNoMetadata).toBe(false);
      expect(settings.warnings).toEqual([
        `${systemFile}: ignoring unknown key "futureSystemKey"`,
        `${managedFile}: ignoring unknown key "futureRoot"`,
        `${managedFile}: ignoring unknown key "defaults.futureDefault"`,
        `${managedFile}: ignoring unknown key "policy.futurePolicy"`,
      ]);
    });
  });

  it("defaults both officialCatalog and communityCatalog to gh:ownctx/catalog and ignores OWNCTX_REGISTRIES", async () => {
    await isolate();
    vi.stubEnv("OWNCTX_REGISTRIES", "Not an alias=");
    vi.stubEnv("OWNCTX_OFFICIAL_CATALOG", "");
    vi.stubEnv("OWNCTX_COMMUNITY_CATALOG", "");
    expect(userSettings()).toMatchObject({
      template: undefined,
      catalogs: [],
      official: BUILTIN_CATALOG,
      officialCatalog: true,
      community: BUILTIN_CATALOG,
      communityCatalog: true,
    });
  });
});

describe("the catalogs declared", () => {
  it("merges system, managed defaults, and user catalogs as a deduplicated union and keeps policy.catalogs over OWNCTX_CATALOGS", async () => {
    const home = await isolate();
    vi.stubEnv("OWNCTX_NO_SYSTEM_CONFIG", undefined);
    const systemFile = writeJson(join(home, "etc", "sys.json"), {
      catalogs: ["gh:sys/cat", "gh:shared/cat"],
    });
    const managedFile = writeJson(join(home, "etc", "managed.json"), {
      defaults: { catalogs: ["gh:shared/cat", "gh:default/cat"] },
      policy: { catalogs: ["gh:policy/cat"] },
    });
    configure({ catalogs: ["gh:default/cat", "gh:user/cat"] });

    withConfigPaths({ systemFile, managedFile }, () => {
      const merged = userSettings();
      expect(merged.catalogs).toEqual([
        "gh:sys/cat",
        "gh:shared/cat",
        "gh:default/cat",
        "gh:user/cat",
        "gh:policy/cat",
      ]);
      expect(merged.policyCatalogs).toEqual(["gh:policy/cat"]);

      vi.stubEnv("OWNCTX_CATALOGS", "gh:env/cat, https://git.example.com/c.git#v1");
      const overridden = userSettings();
      expect(overridden.catalogs).toEqual([
        "gh:env/cat",
        "https://git.example.com/c.git#v1",
        "gh:policy/cat",
      ]);
      expect(overridden.policyCatalogs).toEqual(["gh:policy/cat"]);
    });
  });

  it("refuses a location that is no git repository, naming where it was declared", async () => {
    await isolate();
    const file = configure({ catalogs: ["@acme/catalog"] });
    expect(() => userSettings()).toThrow(
      `${file}: catalogs.0: expected a git repository, gh:<org>/<repo>[#<ref>] or a git URL[#<ref>]`,
    );
    configure({});
    vi.stubEnv("OWNCTX_CATALOGS", "./catalog");
    expect(() => userSettings()).toThrow(
      "OWNCTX_CATALOGS: 0: expected a git repository, gh:<org>/<repo>[#<ref>] or a git URL[#<ref>]",
    );
  });
});

describe("officialCatalog and communityCatalog precedence and policy enforcement", () => {
  it("layers system < managed defaults < user < env independently for officialCatalog and communityCatalog", async () => {
    const home = await isolate();
    vi.stubEnv("OWNCTX_NO_SYSTEM_CONFIG", undefined);
    vi.stubEnv("OWNCTX_OFFICIAL_CATALOG", "");
    vi.stubEnv("OWNCTX_COMMUNITY_CATALOG", "");

    const systemFile = writeJson(join(home, "etc", "sys.json"), {
      officialCatalog: false,
      communityCatalog: false,
    });
    const managedDefaults = writeJson(join(home, "etc", "managed-defaults.json"), {
      defaults: { officialCatalog: true, communityCatalog: false },
    });

    withConfigPaths({ systemFile, managedFile: managedDefaults }, () => {
      // managed.defaults enables officialCatalog while keeping communityCatalog disabled
      expect(userSettings()).toMatchObject({
        officialCatalog: true,
        official: BUILTIN_CATALOG,
        communityCatalog: false,
        community: "",
      });

      // user overrides managed.defaults independently
      configure({ officialCatalog: false, communityCatalog: true });
      expect(userSettings()).toMatchObject({
        officialCatalog: false,
        official: "",
        communityCatalog: true,
        community: BUILTIN_CATALOG,
      });

      // env overrides user with boolean strings or git URL
      vi.stubEnv("OWNCTX_OFFICIAL_CATALOG", "file:///nowhere/official.git");
      vi.stubEnv("OWNCTX_COMMUNITY_CATALOG", "0");
      expect(userSettings()).toMatchObject({
        officialCatalog: true,
        official: "file:///nowhere/official.git",
        communityCatalog: false,
        community: "",
      });

      vi.stubEnv("OWNCTX_OFFICIAL_CATALOG", "false");
      vi.stubEnv("OWNCTX_COMMUNITY_CATALOG", "file:///nowhere/community.git");
      expect(userSettings()).toMatchObject({
        officialCatalog: false,
        official: "",
        communityCatalog: true,
        community: "file:///nowhere/community.git",
      });
    });

    // policy.officialCatalog: false and policy.communityCatalog: false override user and env
    const managedDisabled = writeJson(join(home, "etc", "managed-off.json"), {
      policy: { officialCatalog: false, communityCatalog: false },
    });
    configure({ officialCatalog: true, communityCatalog: true });
    vi.stubEnv("OWNCTX_OFFICIAL_CATALOG", "file:///nowhere/official.git");
    vi.stubEnv("OWNCTX_COMMUNITY_CATALOG", "file:///nowhere/community.git");
    withConfigPaths({ managedFile: managedDisabled }, () => {
      expect(userSettings()).toMatchObject({
        officialCatalog: false,
        official: "",
        communityCatalog: false,
        community: "",
      });
    });
  });

  it("rejects policy.officialCatalog: true and policy.communityCatalog: true by schema validation", async () => {
    const home = await isolate();
    const badOfficial = writeJson(join(home, "etc", "managed-bad-official.json"), {
      policy: { officialCatalog: true },
    });
    withConfigPaths({ managedFile: badOfficial }, () => {
      expect(() => userSettings()).toThrow(`${badOfficial}: policy.officialCatalog`);
    });

    const badCommunity = writeJson(join(home, "etc", "managed-bad-community.json"), {
      policy: { communityCatalog: true },
    });
    withConfigPaths({ managedFile: badCommunity }, () => {
      expect(() => userSettings()).toThrow(`${badCommunity}: policy.communityCatalog`);
    });
  });
});

describe("userDir in config.json", () => {
  it("accepts userDir in config.json without failing strict schema validation", async () => {
    await isolate();
    configure({ template: "@acme/web", userDir: "~/dotfiles/ownctx" });
    expect(userSettings().template).toBe("@acme/web");
  });
});
