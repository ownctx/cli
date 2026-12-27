// Each kind of file a template renders, non-blocking future `.rulesync/` kinds, and path containment.
import { describe, expect, it } from "vite-plus/test";
import { createTempTemplate } from "../../../test/helpers/temp-template.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";
import { render } from "./template-render.ts";

const answers: Answers = {
  mode: "rulesync",
  channel: "repo",
  harnesses: ["claudecode", "codexcli"],
  modules: [],
  generated: "ignore",
  variables: { prefix: "ol" },
};
const renderOf = (templateDir: string) => () => render({ templateDir, answers });

const KINDS = {
  "rules/a.md": '---\ntargets: ["*"]\ndescription: "a"\n---\nA.\n',
  "skills/x/SKILL.md": '---\nname: "x"\ndescription: d\ntargets: ["*"]\n---\nX.\n',
  "subagents/s.md": '---\nname: "s"\ndescription: d\ntargets: ["*"]\n---\nS.\n',
  "commands/{{prefix}}-ship.md":
    '---\ndescription: "Ship {{ prefix }}"\ntargets: ["*"]\n---\nShip.\n',
  "checks/review.md": '---\ndescription: "Review"\ntargets: ["*"]\nseverity: high\n---\nCheck.\n',
  "mcp.jsonc":
    '{ "mcpServers": { "docs": { "command": "docs-mcp", "envVars": ["DOCS_TOKEN"] } } }\n',
  "permissions.jsonc": '{ "permission": { "bash": { "git status": "allow" } } }\n',
  "hooks.jsonc": '{ "version": 1, "hooks": { "stop": [{ "command": "echo {{ prefix }}" }] } }\n',
};

describe("every rulesync kind in a template", () => {
  it("renders each kind under .rulesync/, the root files at its root", async () => {
    await using dir = await createTempTemplate(KINDS);
    const rendered = renderOf(dir.path)();
    expect(rendered.map((file) => file.path)).toEqual([
      ".rulesync/checks/review.md",
      ".rulesync/commands/ol-ship.md",
      ".rulesync/hooks.jsonc",
      ".rulesync/mcp.jsonc",
      ".rulesync/permissions.jsonc",
      ".rulesync/rules/a.md",
      ".rulesync/skills/x/SKILL.md",
      ".rulesync/subagents/s.md",
    ]);
    const hooks = rendered.find((file) => file.path === ".rulesync/hooks.jsonc");
    expect(hooks?.content).toContain('"echo ol"');
  });

  it("renders mcp.jsonc with literal env values without secret scanning", async () => {
    const server = '{ "mcpServers": { "docs": { "command": "d", "env": { "T": "abc123" } } } }\n';
    await using dir = await createTempTemplate({ "mcp.jsonc": server });
    expect(renderOf(dir.path)()).toEqual([
      expect.objectContaining({ path: ".rulesync/mcp.jsonc", content: server }),
    ]);
  });
});

describe("future rulesync kinds and path containment", () => {
  it("does not block paths outside the 10 built-in kinds under .rulesync/", async () => {
    const files = [
      { source: "rules/" },
      { source: "future/config.jsonc" },
      { source: "notes.md", path: "notes/{{ prefix }}.md" },
    ];
    await using dir = await createTempTemplate(
      { "rules/a.md": "a\n", "future/config.jsonc": "{}\n", "notes.md": "n\n" },
      { files },
    );
    expect(renderOf(dir.path)().map((file) => file.path)).toEqual([
      ".rulesync/future/config.jsonc",
      ".rulesync/notes/ol.md",
      ".rulesync/rules/a.md",
    ]);
  });

  it("refuses a rendered path that escapes its output folder", async () => {
    const variables = { prefix: { type: "string" } };
    await using dir = await createTempTemplate(
      { "rules/a.md": "a\n" },
      { variables, files: [{ source: "rules/a.md", path: "{{ prefix }}/a.md" }] },
    );
    expect(() =>
      render({
        templateDir: dir.path,
        answers: { ...answers, variables: { prefix: ".." } },
      }),
    ).toThrow(
      "manifest.json: files.0: files/rules/a.md renders ../a.md, which leaves the folder it renders into",
    );
  });
});
