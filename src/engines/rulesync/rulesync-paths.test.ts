import { readdir } from "node:fs/promises";
import { createFixture } from "fs-fixture";
import * as v from "valibot";
import { describe, expect, it, vi } from "vite-plus/test";
import { recordedOutput } from "../../../test/helpers/project.ts";
import { repositoryRulesync } from "../../../test/helpers/repository-rulesync.ts";
import { namesIn } from "../../../test/helpers/watch.ts";
import {
  featurePathsFromPlan,
  probeTargetPaths,
  writtenFeaturesFromPlan,
} from "./rulesync-paths.ts";
import { generateFileMap } from "./rulesync-native.ts";
import { type Rulesync } from "./rulesync-run.ts";

// The recorded document's parts a test rewrites.
const Doc = v.looseObject({
  data: v.looseObject({
    features: v.record(v.string(), v.unknown()),
    plan: v.looseObject({ version: v.number() }),
  }),
});

describe("the dry-run JSON", () => {
  it("reads each feature's paths from a recorded output's plan, in its order", () => {
    const paths = featurePathsFromPlan(recordedOutput("dry-run-claudecode.json"));
    expect(paths.rules).toEqual([
      ".claude/rules/dir.md",
      ".claude/rules/plain.md",
      ".claude/rules/ts.md",
      "CLAUDE.md",
    ]);
    expect(paths.skills).toEqual([".claude/skills/sample-skill/SKILL.md"]);
    expect(paths.hooks).toEqual([".claude/settings.json"]);
  });

  // The documented plan (`reference/cli-commands` § "Mutation plan in JSON output"), never the
  // undocumented `data.features.*.paths`, which is emptied here.
  it("reads the plan's write operations, of any kind, and not the features summary", () => {
    const recorded = v.parse(Doc, JSON.parse(recordedOutput("dry-run-claudecode.json")));
    const empty = { count: 0, paths: [] };
    const features = Object.fromEntries(Object.keys(recorded.data.features).map((f) => [f, empty]));
    const stdout = JSON.stringify({ ...recorded, data: { ...recorded.data, features } });
    expect(featurePathsFromPlan(stdout).skills).toEqual([".claude/skills/sample-skill/SKILL.md"]);
    expect(writtenFeaturesFromPlan(stdout)).toEqual([
      "mcp",
      "commands",
      "subagents",
      "skills",
      "hooks",
      "permissions",
      "checks",
      "workflows",
      "rules",
    ]);
  });

  it.each([5, 3])(
    "refuses unsupported plan version %i with a plan v4 wire-contract error",
    (version) => {
      const recorded = v.parse(Doc, JSON.parse(recordedOutput("dry-run-claudecode.json")));
      const plan = { ...recorded.data.plan, version };
      const stdout = JSON.stringify({ ...recorded, data: { ...recorded.data, plan } });
      const expected = new RegExp(
        `returned unsupported plan version ${String(version)} \\(ownctx requires Rulesync JSON plan v4; install a compatible rulesync or upgrade ownctx\\)`,
        "u",
      );
      expect(() => featurePathsFromPlan(stdout)).toThrow(expected);
      expect(() => writtenFeaturesFromPlan(stdout)).toThrow(expected);
    },
  );

  it("refuses a successful document missing data.plan with a plan v4 wire-contract error", () => {
    const recorded = v.parse(Doc, JSON.parse(recordedOutput("dry-run-claudecode.json")));
    const { plan: _omitted, ...dataWithoutPlan } = recorded.data;
    const stdout = JSON.stringify({ ...recorded, data: dataWithoutPlan });
    const expected =
      /returned no JSON plan v4 \(ownctx requires Rulesync JSON plan v4; install a compatible rulesync or upgrade ownctx\)/u;
    expect(() => featurePathsFromPlan(stdout)).toThrow(expected);
    expect(() => writtenFeaturesFromPlan(stdout)).toThrow(expected);
  });

  it("reports an unexpected shape for malformed operations on plan version 4", () => {
    const recorded = v.parse(Doc, JSON.parse(recordedOutput("dry-run-claudecode.json")));
    const plan = { ...recorded.data.plan, operations: [{ action: "invalid" }] };
    const stdout = JSON.stringify({ ...recorded, data: { ...recorded.data, plan } });
    expect(() => featurePathsFromPlan(stdout)).toThrow(
      /unexpected shape \(data\.plan\.operations\./u,
    );
    expect(() => writtenFeaturesFromPlan(stdout)).toThrow(
      /unexpected shape \(data\.plan\.operations\./u,
    );
  });

  // The win32 file is the Linux recording with the skill paths rulesync joins natively on Windows.
  it("names every path with / when rulesync on Windows lists a skill's with \\", () => {
    expect(featurePathsFromPlan(recordedOutput("dry-run-claudecode-win32.json"))).toEqual(
      featurePathsFromPlan(recordedOutput("dry-run-claudecode.json")),
    );
  });
});

describe("probeTargetPaths, derived live from rulesync generate --dry-run --json", () => {
  it("derives each target's paths and hooks file live from the installed rulesync, returning null for unknown targets", async () => {
    const rulesync = await repositoryRulesync();
    const paths = await probeTargetPaths(
      ["claudecode", "codexcli", "copilot", "unknown-target"],
      rulesync,
    );
    expect(paths.get("claudecode")).toMatchObject({
      roots: ["CLAUDE.md"],
      features: { hooks: [".claude/settings.json"] },
    });
    expect(paths.get("claudecode")?.writes).toEqual(
      expect.arrayContaining(["rules", "skills", "hooks"]),
    );
    expect(paths.get("codexcli")).toMatchObject({ roots: ["AGENTS.md"], nested: ["AGENTS.md"] });
    expect(paths.get("copilot")?.features.hooks).toEqual([".github/hooks/copilot-hooks.json"]);
    expect(paths.get("unknown-target")).toBeNull();
  });

  it("derives global-scope paths, hooks, and writes live from the installed rulesync", async () => {
    const rulesync = await repositoryRulesync();
    const paths = await probeTargetPaths(["claudecode", "unknown-target"], rulesync, {
      global: true,
    });
    expect(paths.get("claudecode")).toMatchObject({
      roots: ["CLAUDE.md"],
      features: { hooks: [".claude/settings.json"] },
    });
    expect(paths.get("claudecode")?.writes).toEqual(
      expect.arrayContaining(["rules", "skills", "hooks"]),
    );
    expect(paths.get("unknown-target")).toBeNull();
  });

  it("isolates global probes from ambient tool-home variables and excludes YAML configs from roots", async () => {
    const rulesync = await repositoryRulesync();
    vi.stubEnv("OMP_PROFILE", "work");
    vi.stubEnv("PI_CONFIG_DIR", ".custom-omp");
    try {
      const paths = await probeTargetPaths(["omp"], rulesync, { global: true });
      const omp = paths.get("omp");
      expect(omp).not.toBeNull();
      expect(omp?.features.rules).toContain(".omp/AGENTS.md");
      expect(omp?.roots).toContain(".omp/AGENTS.md");
      expect(omp?.roots).not.toContain("AGENTS.md");
      expect(omp?.roots.some((path) => /\.ya?ml$/iu.test(path))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

// A rulesync the refusal must never start: it would exit 1.
const neverRun: Rulesync = {
  origin: "repo",
  version: "50.0.0",
  file: process.execPath,
  prefix: ["-e", "process.exitCode = 1;"],
  env: {},
  said: "",
};

describe("generateFileMap", () => {
  it("refuses a path outside .rulesync/ before it creates a temporary folder", async () => {
    await using temporary = await createFixture();
    vi.stubEnv("TMPDIR", temporary.path);
    vi.stubEnv("TEMP", temporary.path);
    vi.stubEnv("TMP", temporary.path);
    // Valid entries first, so their writes would be in flight when the bad one throws.
    const sources = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [`.rulesync/rules/a/b/c/rule-${String(i)}.md`, "x\n"]),
    );
    const created = await namesIn(temporary.path, async () => {
      await expect(
        generateFileMap({ ...sources, ".rulesync/../escape.md": "x\n" }, ["claudecode"], neverRun),
      ).rejects.toThrow("not a rulesync source path: .rulesync/../escape.md");
    });

    expect(created).toEqual([]);
    expect(await readdir(temporary.path)).toEqual([]);
  });
});
