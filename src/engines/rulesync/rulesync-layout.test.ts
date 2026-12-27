import { describe, expect, it } from "vite-plus/test";
import { repositoryRulesync } from "../../../test/helpers/repository-rulesync.ts";
import { hooksFile, layoutFrom, nativeLayout } from "./rulesync-layout.ts";
import type { TargetPaths } from "./rulesync-paths.ts";

const empty: TargetPaths = {
  features: { rules: [], skills: [], subagents: [], commands: [], hooks: [] },
  roots: [],
  nested: [],
  writes: [],
};

describe("runtime target layout derivation", () => {
  it.each([
    [
      "claudecode",
      {
        root: "CLAUDE.md",
        rule: ".claude/rules/<name>.md",
        skills: ".claude/skills",
        hooks: ".claude/settings.json",
        entries: [".claude", "CLAUDE.md"],
      },
    ],
    [
      "codexcli",
      {
        root: "AGENTS.md",
        rule: null,
        skills: ".agents/skills",
        hooks: ".codex/hooks.json",
        entries: [".agents", ".codex", "AGENTS.md"],
      },
    ],
    [
      "antigravity-cli",
      {
        root: "AGENTS.md",
        rule: ".agents/rules/<name>.md",
        skills: ".agents/skills",
        hooks: ".agents/hooks.json",
        entries: [".agents", "AGENTS.md"],
      },
    ],
    [
      "cursor",
      {
        root: ".cursor/rules/root.mdc",
        rule: ".cursor/rules/<name>.mdc",
        skills: ".cursor/skills",
        hooks: ".cursor/hooks.json",
        entries: [".cursor"],
      },
    ],
  ] as const)(
    "derives %s's exact layout live from rulesync generate --dry-run --json",
    async (target, expected) => {
      const rulesync = await repositoryRulesync();
      expect(await nativeLayout(target, rulesync)).toEqual(expected);
      expect(await hooksFile(target, rulesync)).toBe(expected.hooks);
    },
  );

  it("excludes SAMPLE_SUBPROJECT_DIR pkg/api/ paths from entries and falls back to generic when null", () => {
    expect(
      layoutFrom({
        ...empty,
        roots: ["AGENTS.md"],
        features: { ...empty.features, rules: ["AGENTS.md", "pkg/api/AGENTS.md"] },
      }).entries,
    ).toEqual(["AGENTS.md"]);

    expect(layoutFrom(null)).toEqual({
      root: "AGENTS.md",
      rule: null,
      skills: ".agents/skills",
      hooks: null,
      entries: [".agents", "AGENTS.md"],
    });
  });
});

describe("layoutFrom root, rule, and skills fallbacks", () => {
  it("picks a top-level root over nested roots, derives rule from plain.<ext>, and falls back cleanly", () => {
    expect(
      layoutFrom({
        ...empty,
        roots: [".acme/AGENTS.md", "AGENTS.md"],
        features: { ...empty.features, skills: [".acme/skills/sample-skill/SKILL.md"] },
      }),
    ).toMatchObject({
      root: "AGENTS.md",
      rule: null,
      skills: ".acme/skills",
      entries: [".acme", "AGENTS.md"],
    });

    expect(
      layoutFrom({
        ...empty,
        features: { ...empty.features, rules: [".tool/rules/plain.md", ".tool/rules/root.md"] },
      }),
    ).toMatchObject({
      root: ".tool/rules/root.md",
      rule: ".tool/rules/<name>.md",
      skills: ".agents/skills",
      hooks: null,
      entries: [".tool"],
    });

    expect(
      layoutFrom({
        ...empty,
        features: { ...empty.features, rules: [".tool/rules/plain.mdc"] },
      }),
    ).toMatchObject({
      root: "AGENTS.md",
      rule: ".tool/rules/<name>.mdc",
      skills: ".agents/skills",
      entries: [".tool"],
    });
  });
});
