// Every kind rendered and features follow the render: init's writes in mode rulesync for a fixture template
// shipping `mcp.jsonc`, `permissions.jsonc` and `hooks.jsonc`, checked by the repository's rulesync first.
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { jsoncIn } from "../../../test/helpers/jsonc-tree.ts";
import { recording } from "../../../test/helpers/recording.ts";
import { repositoryRulesync } from "../../../test/helpers/repository-rulesync.ts";
import { templateFixture } from "../../../test/helpers/template.ts";
import { writeTemplate } from "./rulesync-init-source.ts";
import { checkedRender } from "./rulesync-render-validate.ts";
import { openTree } from "../../core/tree.ts";

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const ANSWERS = {
  mode: "rulesync",
  channel: "repo",
  harnesses: ["claudecode"],
  modules: [],
  generated: "commit",
  variables: { prefix: "ol" },
} as const;
const TEMPLATE = {
  "rules/a.md": '---\ntargets: ["*"]\ndescription: "a"\n---\nA.\n',
  "mcp.jsonc": json({ mcpServers: { docs: { command: "docs-mcp" } } }),
  "permissions.jsonc": json({ permission: { bash: { "git status": "allow" } } }),
  "hooks.jsonc": json({ version: 1, hooks: { stop: [{ command: "echo template" }] } }),
};
const PROJECT = {
  ".rulesync/mcp.jsonc": json({ mcpServers: { own: { command: "own-mcp" } } }),
  ".rulesync/permissions.jsonc": json({ permission: { bash: { "npm test": "allow" } } }),
};

describe("init's writes for a template shipping root files", () => {
  it("merges the entries into the project's files, turns the features on, and records them", async () => {
    await using template = await templateFixture(TEMPLATE);
    await using project = await createFixture(PROJECT);
    const rulesync = await repositoryRulesync();
    const render = await checkedRender(ANSWERS, ["claudecode"], rulesync, {
      templateDir: template.path,
    });
    const tree = await openTree(project.path);
    const init = {
      root: project.path,
      tree,
      answers: ANSWERS,
      existing: {},
      targets: ["claudecode"],
      excluded: [],
      state: null,
      templateId: "fixture",
      template: {
        id: "fixture",
        version: "1.0.0",
        source: "npm" as const,
        package: "@ownctx/template-fixture",
      },
      version: "0.1.0",
      rulesync,
      templateDir: template.path,
    };
    await writeTemplate(init, render, [], recording());

    expect(jsoncIn(tree, ".ownctx/record.json")).not.toHaveProperty("features");
    expect(jsoncIn(tree, "rulesync.jsonc")).toMatchObject({
      features: ["rules", "skills", "subagents", "commands", "mcp", "permissions", "hooks"],
    });
    expect(jsoncIn(tree, ".rulesync/mcp.jsonc")).toEqual({
      mcpServers: { own: { command: "own-mcp" }, docs: { command: "docs-mcp" } },
    });
    expect(jsoncIn(tree, ".rulesync/permissions.jsonc")).toEqual({
      permission: { bash: { "npm test": "allow", "git status": "allow" } },
    });
    expect(tree.read(".rulesync/hooks.jsonc")).toBe(TEMPLATE["hooks.jsonc"]);
  }, 60_000);
});
