// rulesync.jsonc turns on each feature a template ships at top level (relying on rulesync to skip
// unsupported features per target cleanly), drops features once no source remains, and emits
// user-scope preservation flags when `global: true`.
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import {
  activeTargets,
  CONFIG_FILE,
  droppedFeatures,
  globalConfig,
  LOCAL_CONFIG,
  OWNCTX_CONFIG_KEYS,
  readConfig,
  readLocalConfig,
  storedLocalTargets,
  writeConfig,
  writeLocalConfig,
  type WriteConfigInput,
} from "./rulesync-config.ts";
import { readJsonc } from "../../core/jsonc.ts";
import { openTree } from "../../core/tree.ts";

const BASE = ["rules", "skills", "subagents", "commands"];
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

async function written(
  config: unknown,
  targets: readonly string[],
  template: WriteConfigInput["template"],
  excluded: readonly string[] = [],
  options?: Pick<WriteConfigInput, "global" | "omitTargets">,
) {
  await using project = await createFixture(config === null ? {} : { [CONFIG_FILE]: json(config) });
  const tree = await openTree(project.path);
  writeConfig(tree, {
    existing: readConfig(tree),
    targets,
    excluded,
    template,
    ...options,
  });
  return { config: readJsonc(tree.read(CONFIG_FILE) ?? "null", CONFIG_FILE), tree };
}

describe("the features a template ships in rulesync.jsonc", () => {
  it("turns each shipped feature on at top level, including checks, workflows, and models", async () => {
    const { config } = await written(null, ["antigravity-cli", "claudecode", "opencode"], {
      shipped: [...BASE, "mcp", "permissions", "checks", "workflows", "models"],
      dropped: [],
    });
    expect(config).toMatchObject({
      targets: ["antigravity-cli", "claudecode", "opencode"],
      features: [...BASE, "mcp", "permissions", "checks", "workflows", "models"],
      global: false,
      deriveSubprojectPathFromGlobs: true,
      preserveUnownedHooks: true,
    });
  });

  it("uses object-form targets with gitexclude only when an excluded target is requested", async () => {
    const { config } = await written(
      null,
      ["antigravity-cli", "cursor"],
      { shipped: ["rules", "checks"], dropped: [] },
      ["antigravity-cli"],
    );
    expect(config).toMatchObject({
      targets: {
        "antigravity-cli": {
          rules: true,
          skills: true,
          subagents: true,
          commands: true,
          checks: true,
          gitignoreDestination: "gitexclude",
        },
        cursor: [...BASE, "checks"],
      },
    });
    expect(config).not.toHaveProperty("features");
  });
});

describe("the features base shipped and next does not", () => {
  const base = [".rulesync/rules/core.md", ".rulesync/mcp.jsonc", ".rulesync/permissions.jsonc"];
  const next = [".rulesync/rules/core.md", ".rulesync/permissions.jsonc"];

  it("are dropped when no source of them is left under .rulesync/", () => {
    expect(droppedFeatures(base, next, [".rulesync/rules/core.md"])).toEqual(["mcp"]);
  });

  it("stay while a source of them is left under .rulesync/", () => {
    const left = [".rulesync/rules/core.md", ".rulesync/mcp.jsonc"];
    expect(droppedFeatures(base, next, left)).toEqual([]);
  });
});

describe("the features across renders", () => {
  it("turns off a dropped feature, the project's kept", async () => {
    const before = { targets: ["claudecode"], features: [...BASE, "mcp", "permissions", "ignore"] };
    const { config } = await written(before, ["claudecode"], {
      shipped: ["rules", "permissions"],
      dropped: ["mcp"],
    });
    expect(config).toMatchObject({ features: [...BASE, "permissions", "ignore"] });
  });

  it("writes nothing on a re-run", async () => {
    const template = { shipped: ["rules", "checks", "mcp"], dropped: [] };
    await using project = await createFixture();
    const tree = await openTree(project.path);
    writeConfig(tree, { existing: readConfig(tree), targets: ["cursor"], excluded: [], template });
    await tree.flush();
    const again = await openTree(project.path);
    writeConfig(again, {
      existing: readConfig(again),
      targets: ["cursor"],
      excluded: [],
      template,
    });
    expect(again.listChanges()).toEqual([]);
  });
});

describe("user-scope global rulesync.jsonc", () => {
  it("writes global: true and all user-scope preservation flags idempotently", async () => {
    const template = { shipped: ["rules", "hooks", "mcp"], dropped: [] };
    await using userDir = await createFixture();
    const tree = await openTree(userDir.path);
    writeConfig(tree, {
      existing: readConfig(tree),
      targets: ["claudecode", "codexcli"],
      excluded: ["antigravity-cli"],
      template,
      global: true,
    });
    const config = readJsonc(tree.read(CONFIG_FILE) ?? "null", CONFIG_FILE);
    expect(config).toMatchObject({
      targets: ["claudecode", "codexcli"],
      features: [...BASE, "hooks", "mcp"],
      global: true,
      delete: false,
      preserveUnmanagedRuleContent: true,
      preserveUnownedHooks: true,
      preserveUnownedSkills: true,
      preserveUnownedMcpServers: true,
    });
    expect(config).not.toHaveProperty("deriveSubprojectPathFromGlobs");

    await tree.flush();
    const again = await openTree(userDir.path);
    writeConfig(again, {
      existing: readConfig(again),
      targets: ["claudecode", "codexcli"],
      excluded: [],
      template,
      global: true,
    });
    expect(again.listChanges()).toEqual([]);
  });

  it("builds canonical globalConfig preserving custom keys and explicit safety-flag overrides, covered by OWNCTX_CONFIG_KEYS", () => {
    const canonical = globalConfig(["claudecode"], [...BASE, "hooks"]);
    expect(canonical).toMatchObject({
      $schema: expect.stringMatching(/config-schema\.json$/u),
      targets: ["claudecode"],
      features: [...BASE, "hooks"],
      global: true,
      delete: false,
      preserveUnmanagedRuleContent: true,
      preserveUnownedHooks: true,
      preserveUnownedSkills: true,
      preserveUnownedMcpServers: true,
    });
    expect(canonical).not.toHaveProperty("deriveSubprojectPathFromGlobs");

    const overridden = globalConfig(["cursor"], [...BASE, "mcp"], {
      $schema: "https://example.com/custom-schema.json",
      targets: ["old"],
      features: ["rules"],
      global: false,
      deriveSubprojectPathFromGlobs: true,
      delete: true,
      preserveUnownedHooks: false,
      customKey: "keep-me",
    });
    expect(overridden).toEqual({
      $schema: "https://example.com/custom-schema.json",
      targets: ["cursor"],
      features: [...BASE, "mcp"],
      global: true,
      delete: true,
      preserveUnmanagedRuleContent: true,
      preserveUnownedHooks: false,
      preserveUnownedSkills: true,
      preserveUnownedMcpServers: true,
      customKey: "keep-me",
    });

    expect(OWNCTX_CONFIG_KEYS).toEqual(
      new Set([...Object.keys(canonical), "deriveSubprojectPathFromGlobs"]),
    );
  });
});

describe("Arch 2B omitTargets and rulesync.local.jsonc", () => {
  it("omits targets from rulesync.jsonc when omitTargets is true, migrating legacy targets idempotently", async () => {
    const template = { shipped: ["rules", "hooks"], dropped: [] };
    await using project = await createFixture({
      [CONFIG_FILE]: '{\n  // keep comment\n  "targets": ["claudecode"],\n  "global": false\n}\n',
    });
    const tree = await openTree(project.path);
    writeConfig(tree, {
      existing: readConfig(tree),
      targets: [],
      excluded: [],
      template,
      omitTargets: true,
    });
    const text = tree.read(CONFIG_FILE) ?? "";
    expect(text).toContain("// keep comment");
    const parsed = readJsonc(text, CONFIG_FILE);
    expect(parsed).toMatchObject({
      features: [...BASE, "hooks"],
      global: false,
      deriveSubprojectPathFromGlobs: true,
      preserveUnownedHooks: true,
    });
    expect(parsed).not.toHaveProperty("targets");

    await tree.flush();
    const again = await openTree(project.path);
    writeConfig(again, {
      existing: readConfig(again),
      targets: [],
      excluded: [],
      template,
      omitTargets: true,
    });
    expect(again.listChanges()).toEqual([]);
  });

  it("writes rulesync.local.jsonc matching array/omitted or object-form rulesync.jsonc with optional gitexclude", async () => {
    await using arrayProject = await createFixture({
      [CONFIG_FILE]: json({ features: [...BASE, "mcp"], global: false }),
    });
    const arrayTree = await openTree(arrayProject.path);
    writeLocalConfig(arrayTree, readConfig(arrayTree), ["cursor", "codexcli"]);
    expect(readJsonc(arrayTree.read(LOCAL_CONFIG) ?? "null", LOCAL_CONFIG)).toEqual({
      targets: ["cursor", "codexcli"],
      gitignoreDestination: "gitexclude",
    });

    await arrayTree.flush();
    const arrayAgain = await openTree(arrayProject.path);
    writeLocalConfig(arrayAgain, readConfig(arrayAgain), ["cursor", "codexcli"]);
    expect(arrayAgain.listChanges()).toEqual([]);

    // Outside a git root, omit gitignoreDestination.
    writeLocalConfig(arrayAgain, readConfig(arrayAgain), ["cursor"], { gitexclude: false });
    expect(readJsonc(arrayAgain.read(LOCAL_CONFIG) ?? "null", LOCAL_CONFIG)).toEqual({
      targets: ["cursor"],
    });

    // When rulesync.jsonc uses object-form targets, preserve features in object-form local targets.
    await using objProject = await createFixture({
      [CONFIG_FILE]: json({
        targets: { claudecode: [...BASE, "hooks", "mcp"] },
        global: false,
      }),
    });
    const objTree = await openTree(objProject.path);
    writeLocalConfig(objTree, readConfig(objTree), ["cursor"]);
    expect(readJsonc(objTree.read(LOCAL_CONFIG) ?? "null", LOCAL_CONFIG)).toEqual({
      targets: { cursor: [...BASE, "hooks", "mcp"] },
      gitignoreDestination: "gitexclude",
    });
    expect(readLocalConfig(objTree)).toMatchObject({
      targets: { cursor: [...BASE, "hooks", "mcp"] },
    });
  });

  it("resolves storedLocalTargets and activeTargets with exact precedence", () => {
    expect(
      storedLocalTargets({
        local: { targets: ["cursor"] },
        recordedHarnesses: ["claudecode"],
        existing: { targets: ["copilot"] },
      }),
    ).toEqual(["cursor"]);
    expect(
      storedLocalTargets({
        local: {},
        recordedHarnesses: ["claudecode"],
        existing: { targets: ["copilot"] },
      }),
    ).toEqual(["claudecode"]);
    expect(
      storedLocalTargets({
        local: {},
        recordedHarnesses: [],
        existing: { targets: ["copilot"] },
      }),
    ).toEqual(["copilot"]);
    expect(storedLocalTargets({ local: {}, recordedHarnesses: [], existing: {} })).toEqual([]);

    expect(
      activeTargets({
        flagHarnesses: ["cursor"],
        answerHarnesses: ["codexcli"],
        preferAnswers: true,
        stored: ["claudecode"],
      }),
    ).toEqual(["cursor"]);
    expect(
      activeTargets({
        answerHarnesses: ["codexcli"],
        preferAnswers: true,
        stored: ["claudecode"],
      }),
    ).toEqual(["codexcli"]);
    expect(
      activeTargets({
        answerHarnesses: ["codexcli"],
        preferAnswers: false,
        stored: ["claudecode"],
      }),
    ).toEqual(["claudecode"]);
    expect(activeTargets({ answerHarnesses: [], preferAnswers: true, stored: [] })).toEqual([
      "agentsmd",
    ]);
  });
});
