// Harness mode and template hooks beside the `hooks` module, using the repository's rulesync:
// per-tool generation, entry-by-entry merging into shared files, and warnings for unsupported kinds
// or files ownctx does not write.
import { createFixture, type FsFixture } from "fs-fixture";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { repositoryRulesync } from "../../../test/helpers/repository-rulesync.ts";
import { createTempTemplate } from "../../../test/helpers/temp-template.ts";
import { type HarnessInstallInput, writeHarness } from "./rulesync-install-harness-files.ts";
import { readJsonc } from "../../core/jsonc.ts";
import { openTree, type Tree } from "../../core/tree.ts";

type Answers = HarnessInstallInput["answers"];

const SETTINGS = ".claude/settings.json";
const MCP = ".mcp.json";
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const ANSWERS: Answers = {
  mode: "native",
  harnesses: ["claudecode"],
  modules: [],
  variables: { prefix: "ol" },
};
const HOOKED: Answers = { ...ANSWERS, modules: ["hooks"] };
// The project's own settings and server, beside which the template's land.
const PROJECT = {
  [SETTINGS]: json({
    statusLine: { type: "command", command: "echo hi" },
    permissions: { allow: ["Bash(npm test)"] },
  }),
  [MCP]: json({ mcpServers: { own: { command: "own-mcp" } } }),
};
const TEMPLATE_HOOK = { type: "command", command: "echo template" };

let template: FsFixture | undefined;

async function makeTemplate(): Promise<void> {
  template = await createTempTemplate(
    {
      "rules/a.md": '---\ntargets: ["*"]\nroot: true\ndescription: "a"\n---\n# A\n',
      "checks/c.md": '---\ndescription: "c"\n---\nCheck it.\n',
      "mcp.jsonc": json({ mcpServers: { docs: { command: "docs-mcp" } } }),
      "permissions.jsonc": json({ permission: { bash: { "git status": "allow" } } }),
      // The hooks module's Stop entry beside the template's, in Claude Code's block.
      "hooks.jsonc": `{ "version": 1, "hooks": { "stop": [{ "command": "echo template" }] }{% if ownctx.modules contains "hooks" %},
  "claudecode": { "hooks": { "stop": [{ "command": "echo template" },
    { "command": "node", "args": ["\${CLAUDE_PROJECT_DIR}/{{ ownctx.layout.skillsFolder }}/{{ prefix }}-hooks/scripts/stop-check.mjs"] }] } }{% endif %} }
`,
      "skills/{{prefix}}-hooks/SKILL.md":
        '---\nname: "ol-hooks"\ndescription: h\ntargets: ["*"]\n---\nH.\n',
      "skills/{{prefix}}-hooks/scripts/stop-check.mjs": "// the stop check\n",
    },
    {
      modules: { hooks: { description: "hooks" } },
      files: [{ source: "skills/{{prefix}}-hooks/", module: "hooks" }, { source: "" }],
    },
  );
}

async function written(root: string, answers: Answers = ANSWERS) {
  if (template === undefined) throw new Error("template fixture not initialized");
  const rulesync = await repositoryRulesync();
  const tree = await openTree(root);
  const out = recording();
  const init: HarnessInstallInput = {
    root,
    version: "0.1.0",
    tree,
    state: null,
    templateId: "fixture",
    template: {
      source: "npm",
      package: "@ownctx/template-fixture",
      id: "fixture",
      version: "0.1.0",
    },
    answers,
    rulesync,
    flags: { yes: true },
    detected: [],
    templateDir: template.path,
  };
  const { plan } = await writeHarness(init, rulesync, out);
  return { tree, out, plan, paths: tree.listChanges().map((change) => change.path) };
}

const valueIn = (tree: Tree, path: string): unknown => readJsonc(String(tree.read(path)), path);

describe("mode native with every kind a template ships", () => {
  beforeAll(makeTemplate);
  afterAll(async () => {
    await template?.rm();
  });

  it("merges the template's server, permission rule, and hook into the project's files", async () => {
    await using project = await createFixture(PROJECT);
    const { tree } = await written(project.path);
    expect(valueIn(tree, MCP)).toEqual({
      mcpServers: { own: { command: "own-mcp" }, docs: { command: "docs-mcp" } },
    });
    expect(valueIn(tree, SETTINGS)).toEqual({
      statusLine: { type: "command", command: "echo hi" },
      permissions: { allow: ["Bash(npm test)", "Bash(git status)"] },
      hooks: { Stop: [{ hooks: [TEMPLATE_HOOK] }] },
    });
  });

  it.each([
    ["the project's settings", PROJECT],
    ["no settings yet", {}],
  ])(
    "lands the template's Stop entry and the module's, generated from the template's hooks file, over %s",
    async (_, files) => {
      await using project = await createFixture(files);
      const { tree } = await written(project.path, HOOKED);
      // The group holds the hooks module's Stop entry beside the template's, in Claude Code's exec form,
      // pointing at the tool's own skills folder.
      const settings = valueIn(tree, SETTINGS);
      expect(settings).toMatchObject({
        hooks: { Stop: [{ hooks: [TEMPLATE_HOOK, { command: "node" }] }] },
      });
      expect(JSON.stringify(settings)).toContain(".claude/skills/ol-hooks/scripts/stop-check.mjs");
    },
  );
});

describe("the kinds mode native does not write for the tool", () => {
  beforeAll(makeTemplate);
  afterAll(async () => {
    await template?.rm();
  });

  it("warns for checks, which Antigravity CLI does not take, writing nothing for them", async () => {
    await using project = await createFixture({});
    const { out, paths } = await written(project.path, {
      ...ANSWERS,
      harnesses: ["antigravity-cli"],
    });
    expect(out.stdout()).toMatch(
      /antigravity-cli: the template's [a-z, ]*checks[a-z, ]* are not written: rulesync writes none for antigravity-cli in project scope/u,
    );
    expect(paths.filter((path) => /check|REVIEW/u.test(path))).toEqual([]);
  });

  // rulesync 44 writes Claude Code's checks into REVIEW.md, its code review instructions.
  it("writes checks into Claude Code's REVIEW.md, warning of none", async () => {
    await using project = await createFixture({});
    const { out, paths } = await written(project.path);
    expect(out.stdout()).not.toContain("'checks'");
    expect(paths).toContain("REVIEW.md");
  });

  // A pre-existing REVIEW.md collides with template checks and stages as a 3-way merge conflict
  // rather than overwriting the project's file.
  it("stages a conflict when the project already has its own REVIEW.md, leaving disk text intact", async () => {
    const team = "# Our review\n\nCheck the migrations.\n";
    await using project = await createFixture({ "REVIEW.md": team });
    const { tree, plan } = await written(project.path);
    expect(tree.read("REVIEW.md")).toBe(team);
    expect(plan.conflicts.map((conflict) => conflict.path)).toEqual(["REVIEW.md"]);
    expect(plan.conflicts[0]?.content).toContain("Check the migrations.");
    expect(plan.conflicts[0]?.content).toContain("Check it.");
  });

  it("stages a conflict on a pre-existing non-JSON tool config (.codex/config.toml) while writing other Codex files", async () => {
    const teamConfig = "# the team's config\n";
    await using project = await createFixture({ ".codex/config.toml": teamConfig });
    const { tree, plan, paths } = await written(project.path, {
      ...ANSWERS,
      harnesses: ["codexcli"],
    });
    expect(tree.read(".codex/config.toml")).toBe(teamConfig);
    expect(plan.conflicts.map((conflict) => conflict.path)).toEqual([".codex/config.toml"]);
    expect(plan.conflicts[0]?.content).toContain("# the team's config");
    expect(paths).toContain(".codex/hooks.json");
  });

  it("converts an unlisted native template using importTarget into another harness's files", async () => {
    await using orca = await createTempTemplate(
      { "CLAUDE.md": "# Orca rules\n\nFollow {{ prefix }} conventions.\n" },
      { format: "orca" },
    );
    await using project = await createFixture({});
    const rulesync = await repositoryRulesync();
    const tree = await openTree(project.path);
    const out = recording();
    await writeHarness(
      {
        root: project.path,
        version: "0.1.0",
        tree,
        state: null,
        templateId: "orca-fixture",
        template: {
          source: "npm",
          package: "@ownctx/template-orca-fixture",
          id: "orca-fixture",
          version: "0.1.0",
        },
        answers: { ...ANSWERS, harnesses: ["codexcli"] },
        rulesync,
        flags: { yes: true },
        detected: [],
        templateDir: orca.path,
        importTarget: "claudecode",
      },
      rulesync,
      out,
    );
    expect(tree.read("AGENTS.md")).toContain("Follow ol conventions.");
  });
});
