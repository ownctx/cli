// With the installed rulesync: mode native's files
// are exactly the write operations of rulesync's JSON plan.
import { describe, expect, it } from "vite-plus/test";
import { repositoryRulesync } from "../../../test/helpers/repository-rulesync.ts";
import { generateFileMap, runNativeGenerate } from "./rulesync-native.ts";

const rule = (name: string, extra = ""): string =>
  `---\ntargets: ["*"]\ndescription: "${name}"\n${extra}---\n\n# ${name}\n`;

// One source of each shape the layout names: the root rule, a plain and a folder-scoped rule, a skill,
// and a Stop hook.
const SOURCES = {
  ".rulesync/rules/root.md": rule("root", "root: true\n"),
  ".rulesync/rules/plain.md": rule("plain"),
  ".rulesync/rules/dir.md": rule("dir", 'globs: ["pkg/api/**"]\n'),
  ".rulesync/skills/sample/SKILL.md":
    '---\nname: sample\ndescription: "A skill"\ntargets: ["*"]\n---\n\n# Skill\n',
  ".rulesync/hooks.jsonc": '{ "version": 1, "hooks": { "stop": [{ "command": "sh stop.sh" }] } }\n',
};

const byName = (a: string, b: string): number => a.localeCompare(b);

describe("mode native's files, from rulesync's plan", () => {
  it("are exactly the plan's written paths, with no source or config among them", async () => {
    const rulesync = await repositoryRulesync();
    const { files, written } = await runNativeGenerate(SOURCES, ["claudecode"], rulesync);
    const planned = [...new Set([...written.values()].flat())].toSorted(byName);
    expect([...files.keys()].toSorted(byName)).toEqual(planned);
    expect(planned).toEqual([
      ".claude/rules/dir.md",
      ".claude/rules/plain.md",
      ".claude/settings.json",
      ".claude/skills/sample/SKILL.md",
      "CLAUDE.md",
    ]);
    expect(files.get("CLAUDE.md")).toContain("# root");
  });
});

describe("generateFileMap, the installed rulesync", () => {
  it("generates the files a source tree gives", async () => {
    const rulesync = await repositoryRulesync();
    const skill = "---\nname: demo\ndescription: A demo\ntargets: ['*']\n---\n\n# Demo\n";
    const files = await generateFileMap(
      { ".rulesync/skills/demo/SKILL.md": skill },
      ["claudecode"],
      rulesync,
    );
    expect([...files.keys()]).toEqual([".claude/skills/demo/SKILL.md"]);
    expect(files.get(".claude/skills/demo/SKILL.md")).toContain("# Demo");
  });
});
