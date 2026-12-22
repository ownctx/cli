// With the installed rulesync: harness files become `.rulesync/` sources via `rulesync import`
// with an explicit feature list (never deprecated `ignore`). CLI tests: src/commands/install.test.ts.
import { describe, expect, it } from "vite-plus/test";
import { repositoryRulesync } from "../../../test/helpers/repository-rulesync.ts";
import { importedSources } from "./rulesync-convert.ts";
import { conversionWarnings, type RulesyncRun, withRulesync } from "./rulesync-start.ts";

// Claude Code's own files, one of each kind the import reads.
const FILES = [
  { path: "CLAUDE.md", content: "# The core team\n" },
  {
    path: ".claude/rules/testing.md",
    content:
      '---\npaths:\n  - "src/**/*.test.ts"\n---\n# Testing\n\nWrite the failing test first.\n',
  },
  {
    path: ".claude/skills/review/SKILL.md",
    content: "---\nname: review\ndescription: Reviews the diff.\n---\n# Review\n",
  },
  {
    path: ".claude/agents/reviewer.md",
    content: "---\nname: reviewer\ndescription: Reviews a change.\n---\nReview it.\n",
  },
  { path: ".claude/commands/ship.md", content: "---\ndescription: Ships.\n---\nShip it.\n" },
  {
    path: ".claude/settings.json",
    content: `${JSON.stringify({
      permissions: { allow: ["Bash(npm test)"] },
      hooks: { Stop: [{ hooks: [{ type: "command", command: "sh stop.sh" }] }] },
    })}\n`,
  },
  {
    path: ".mcp.json",
    content: `${JSON.stringify({ mcpServers: { tracker: { type: "http", url: "https://t.example/mcp" } } })}\n`,
  },
];

describe("a harness's own files imported into rulesync sources", () => {
  it("gives the .rulesync/ sources of every kind, through one import with an explicit feature list", async () => {
    const rulesync = await repositoryRulesync();
    const runs: RulesyncRun[] = [];
    const onRun = (run: RulesyncRun) => {
      runs.push(run);
    };
    const sources = await withRulesync({ onRun }, async () => {
      const first = await importedSources(FILES, "claudecode", rulesync);
      // The same files again in the same command: rulesync's import ran once.
      expect(await importedSources(FILES, "claudecode", rulesync)).toBe(first);
      return first;
    });
    expect(Object.keys(sources).toSorted()).toEqual([
      ".rulesync/commands/ship.md",
      ".rulesync/hooks.jsonc",
      ".rulesync/mcp.jsonc",
      ".rulesync/permissions.jsonc",
      ".rulesync/rules/CLAUDE.md",
      ".rulesync/rules/testing.md",
      ".rulesync/skills/review/SKILL.md",
      ".rulesync/subagents/reviewer.md",
    ]);
    expect(sources[".rulesync/rules/testing.md"]).toContain("Write the failing test first.");
    expect(sources[".rulesync/hooks.jsonc"]).toContain("sh stop.sh");
    expect(runs.map((run) => run.args)).toEqual([
      [
        "import",
        "--targets",
        "claudecode",
        "--features",
        "rules,skills,subagents,commands,checks,workflows,mcp,permissions,hooks,models",
        "--json",
      ],
    ]);
  });
});

// Rulesync 45 exits 0 and skips schema/YAML-rejected files, emitting `--json` warnings verbatim.
// Unparsable front matter is refused earlier by the harness engine (harness-engine.test.ts).
describe("a harness file rulesync import leaves out", () => {
  it.each([
    [
      "a skill with no name, which Claude Code names after its folder",
      { path: ".claude/skills/plain/SKILL.md", content: "---\ndescription: Plain.\n---\nX\n" },
      ".rulesync/skills/plain/SKILL.md",
      /^Skipping "\.claude[/\\]+skills[/\\]+plain": /u,
    ],
    [
      "a skill whose YAML rulesync rejects",
      { path: ".claude/skills/bad/SKILL.md", content: "---\nname: [bad\n---\nX\n" },
      ".rulesync/skills/bad/SKILL.md",
      /skills[/\\]+bad\b/u,
    ],
    [
      "an agent",
      { path: ".claude/agents/bad.md", content: "---\nname: [bad\n---\nX\n" },
      ".rulesync/subagents/bad.md",
      /agents[/\\]+bad\.md/u,
    ],
  ])("goes on without %s, keeping rulesync's warning as it is", async (_, file, gone, warning) => {
    const rulesync = await repositoryRulesync();
    const { sources, warned } = await withRulesync({}, async () => ({
      sources: await importedSources([...FILES, file], "claudecode", rulesync),
      warned: conversionWarnings(),
    }));
    expect(Object.keys(sources)).not.toContain(gone);
    expect(Object.keys(sources)).toContain(".rulesync/commands/ship.md");
    expect(warned).toContainEqual(expect.stringMatching(warning));
  });
});
