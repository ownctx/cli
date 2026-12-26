// A project's agent files, detected pre-install from the short-list markers and from probed TargetPaths.
import { describe, expect, it } from "vite-plus/test";
import { type UnitFiles, unitFixture } from "../../../test/helpers/unit-fixture.ts";
import type { TargetPaths } from "../../engines/rulesync/rulesync-paths.ts";
import { factsFromTargets, shortTargetFacts } from "../rulesync/rulesync-detect.ts";
import { detect } from "./detect.ts";

const SHORT_LIST = [
  "claudecode",
  "codexcli",
  "antigravity-cli",
  "copilot",
  "cursor",
  "opencode",
  "cline",
  "kilo",
  "junie",
  "agentsmd",
  "not-a-target",
];

async function detectIn(files: UnitFiles) {
  await using fixture = await unitFixture({ files });
  return await detect(fixture.project, {
    facts: shortTargetFacts(SHORT_LIST),
    stop: fixture.project,
  });
}

describe("detection from the short-list markers", () => {
  it("detects agentsmd from AGENTS.md alone, root or nested", async () => {
    expect((await detectIn({ "AGENTS.md": "# a\n" })).harnesses).toEqual(["agentsmd"]);
    const nested = await detectIn({ "packages/api/AGENTS.md": "# a\n" });
    expect(nested.harnesses).toEqual(["agentsmd"]);
    expect(nested.nested).toEqual(["packages/api/AGENTS.md"]);
  });

  it("detects claudecode from .claude/ and CLAUDE.md, not agentsmd", async () => {
    const report = await detectIn({
      "CLAUDE.md": "# c\n",
      ".claude/settings.json": "{}",
      ".claude/skills/x/SKILL.md": "x",
    });
    expect(report.harnesses).toEqual(["claudecode"]);
    expect(report.agentFiles).toEqual(["CLAUDE.md", ".claude/settings.json", ".claude/skills/"]);
    expect(report.folderFiles).toEqual([".claude/settings.json", ".claude/skills/x/SKILL.md"]);
  });

  it("detects Copilot, Antigravity, and OpenCode by their own files", async () => {
    expect((await detectIn({ ".github/copilot-instructions.md": "x" })).harnesses).toEqual([
      "copilot",
    ]);
    expect((await detectIn({ ".agents/rules/plain.md": "x" })).harnesses).toEqual([
      "antigravity-cli",
    ]);
    expect((await detectIn({ "opencode.jsonc": "{}" })).harnesses).toEqual(["opencode"]);
  });
});

describe("shared folders, personal files, and a name that is no target", () => {
  it("shows a folder several targets write as shared and detects none of them", async () => {
    const report = await detectIn({ ".agents/skills/own/SKILL.md": "x" });
    expect(report.harnesses).toEqual([]);
    expect(report.shared).toEqual([
      { path: ".agents/skills/", dir: true, targets: ["codexcli", "antigravity-cli"] },
    ]);
  });

  it("lists a developer's own CLAUDE.local.md beside the team file", async () => {
    const report = await detectIn({ "CLAUDE.md": "x", "CLAUDE.local.md": "y" });
    expect(report.personal).toEqual(["CLAUDE.local.md"]);
  });

  it("makes no marker of a path a target derives from a scope (pkg/api/)", async () => {
    const none = { rules: [], skills: [], subagents: [], commands: [], hooks: [] };
    const fake: TargetPaths = {
      features: { ...none, rules: ["FAKE.md", "pkg/api/CLAUDE.md"] },
      roots: ["FAKE.md"],
      nested: ["CLAUDE.md"],
      writes: ["rules"],
    };
    await using fixture = await unitFixture({ files: { "pkg/api/CLAUDE.md": "x" } });
    const report = await detect(fixture.project, {
      facts: factsFromTargets(new Map([["fake", fake]])),
      stop: fixture.project,
    });
    expect(report.harnesses).toEqual([]);
    expect(report.agentFiles).toEqual(["pkg/api/CLAUDE.md"]);
  });

  it("detects no target when none was asked, and treats a name outside the short list as none", async () => {
    await using fixture = await unitFixture({ files: { "CLAUDE.md": "x" } });
    expect((await detect(fixture.project, { stop: fixture.project })).harnesses).toEqual([]);
    expect(shortTargetFacts(["not-a-target"])).toEqual([]);
    const only = new Map([["not-a-target", null]]);
    expect(
      (await detect(fixture.project, { facts: factsFromTargets(only), stop: fixture.project }))
        .harnesses,
    ).toEqual([]);
  });
});
