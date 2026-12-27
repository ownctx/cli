// Runtime probe of paths rulesync writes per target via `rulesync generate --dry-run --json`
// (plan v4), memoized per binary, scope, and target.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as v from "valibot";
import { writeFiles } from "../../core/files.ts";
import { isolatedUserScopeEnv } from "../../core/harness-homes.ts";
import { isJsonRecord } from "../../core/jsonc.ts";
import { withTemp } from "../../core/temp.ts";
import { forwardSlashes } from "../../core/text.ts";
import { CONFIG_EXT } from "../../core/user-outputs-clean.ts";
import { type Rulesync, RulesyncError, runRulesync } from "./rulesync-run.ts";

// The sample rules: `root` is the root rule, `dir` is scoped to SAMPLE_SUBPROJECT_DIR, `ts` to a
// file glob, `plain` has no scope.
const SAMPLE_RULES = new Set(["root", "dir", "ts", "plain"]);
// The folder of the sample's directory-glob rule (`pkg/api/**`), where a target nests a root file.
export const SAMPLE_SUBPROJECT_DIR = "pkg/api/";
// Every sample file's name: the rules above, and the skill, subagent, command, and workflow of the sample sources.
export const SAMPLE_NAMES: ReadonlySet<string> = new Set([
  ...SAMPLE_RULES,
  "sample-skill",
  "sample-agent",
  "sample-command",
  "sample-workflow",
]);

const FEATURE_NAMES = ["rules", "skills", "subagents", "commands", "hooks"] as const;

// Minimal inline sample sources covering every Rulesync feature and rule scope for dry-run probing.
const PROBE_SOURCES: readonly (readonly [string, string])[] = [
  ["rules/root.md", '---\nroot: true\ntargets: ["*"]\ndescription: "root"\n---\n\n# Root\n'],
  ["rules/plain.md", '---\ntargets: ["*"]\ndescription: "plain"\n---\n\n# Plain\n'],
  [
    "rules/dir.md",
    '---\ntargets: ["*"]\ndescription: "dir"\nglobs: ["pkg/api/**"]\n---\n\n# Dir\n',
  ],
  ["rules/ts.md", '---\ntargets: ["*"]\ndescription: "ts"\nglobs: ["**/*.ts"]\n---\n\n# TS\n'],
  [
    "skills/sample-skill/SKILL.md",
    '---\nname: sample-skill\ndescription: "A sample skill"\ntargets: ["*"]\n---\n\n# Skill\n',
  ],
  [
    "subagents/sample-agent.md",
    '---\nname: sample-agent\ndescription: "A sample agent"\ntargets: ["*"]\n---\n\n# Agent\n',
  ],
  [
    "commands/sample-command.md",
    '---\ndescription: "A sample command"\ntargets: ["*"]\n---\n\n# Command\n',
  ],
  [
    "hooks.jsonc",
    '{ "version": 1, "hooks": { "stop": [{ "command": "sh ownctx-sample-hook.sh", "timeout": 600 }] } }\n',
  ],
  [
    "mcp.jsonc",
    '{ "mcpServers": { "sample-server": { "type": "stdio", "command": "sample-server" } } }\n',
  ],
  ["permissions.jsonc", '{ "permission": { "bash": { "sample-command *": "deny" } } }\n'],
  [
    "checks/sample-check.md",
    '---\ndescription: "A sample check"\ntargets: ["*"]\n---\n\n# Check\n',
  ],
  [
    "models.jsonc",
    JSON.stringify({
      providers: {
        sample: {
          name: "Sample",
          npm: "@ai-sdk/openai-compatible",
          api: "http://127.0.0.1:5678/v1",
          env: ["SAMPLE_API_KEY"],
          models: { "sample-model": { id: "sample-model", name: "Sample Model" } },
        },
      },
      default: { provider: "sample", model: "sample-model" },
    }),
  ],
  [
    "workflows/sample-workflow.js",
    'export const meta = { name: "sample-workflow", description: "Sample workflow." };\n',
  ],
];

// Rulesync `generate --json` / `--dry-run --json` plan v4 schema; other plan versions are refused.
const PlanDocument = v.object({
  success: v.literal(true),
  data: v.object({
    plan: v.object({
      version: v.literal(4),
      operations: v.array(
        v.object({
          action: v.picklist(["write", "delete"]),
          feature: v.string(),
          path: v.string(),
        }),
      ),
    }),
  }),
});

export type Feature = (typeof FEATURE_NAMES)[number];
export type FeaturePaths = Readonly<Record<Feature, readonly string[]>>;

export interface PlanWrite {
  readonly feature: string;
  readonly path: string;
}

/**
 * The plan's `write` operations (paths normalized to `/`), from `generate --json` or
 * `generate --dry-run --json` stdout.
 */
export function planWrites(
  stdout: string,
  command = "rulesync generate --dry-run --json",
): readonly PlanWrite[] {
  let json: unknown;
  try {
    json = JSON.parse(stdout);
  } catch {
    throw new RulesyncError("RULESYNC_FAILED", `${command} printed no JSON`);
  }
  if (isJsonRecord(json) && json["success"] === true && isJsonRecord(json["data"])) {
    const plan = json["data"]["plan"];
    if (!isJsonRecord(plan)) {
      throw new RulesyncError(
        "RULESYNC_FAILED",
        `${command} returned no JSON plan v4 (ownctx requires Rulesync JSON plan v4; install a compatible rulesync or upgrade ownctx)`,
      );
    }
    if (plan["version"] !== 4) {
      throw new RulesyncError(
        "RULESYNC_FAILED",
        `${command} returned unsupported plan version ${String(plan["version"])} (ownctx requires Rulesync JSON plan v4; install a compatible rulesync or upgrade ownctx)`,
      );
    }
  }
  const parsed = v.safeParse(PlanDocument, json);
  if (!parsed.success) {
    const issues: string[] = [];
    for (const issue of parsed.issues)
      issues.push(`${v.getDotPath(issue) ?? "(root)"}: ${issue.message}`);
    throw new RulesyncError(
      "RULESYNC_FAILED",
      `${command} printed an unexpected shape (${issues.join("; ")})`,
    );
  }
  return parsed.output.data.plan.operations
    .filter((operation) => operation.action === "write")
    .map(({ feature, path }) => ({ feature, path: forwardSlashes(path) }));
}

function featurePathsOf(writes: readonly PlanWrite[]): FeaturePaths {
  const pathsFor = (feature: Feature): string[] => [
    ...new Set(writes.filter((write) => write.feature === feature).map((write) => write.path)),
  ];
  return {
    rules: pathsFor("rules"),
    skills: pathsFor("skills"),
    subagents: pathsFor("subagents"),
    commands: pathsFor("commands"),
    hooks: pathsFor("hooks"),
  };
}

const writtenFeaturesOf = (writes: readonly PlanWrite[]): string[] => [
  ...new Set(writes.map((write) => write.feature)),
];

/** Each feature's paths, in the plan's order, each once, from `generate --dry-run --json`'s stdout. */
export const featurePathsFromPlan = (stdout: string): FeaturePaths =>
  featurePathsOf(planWrites(stdout));

/**
 * The features a dry run writes something for, in the plan's order, from its stdout: a feature missing
 * here writes nothing for the target in the probed scope.
 */
export const writtenFeaturesFromPlan = (stdout: string): string[] =>
  writtenFeaturesOf(planWrites(stdout));

export interface TargetPaths {
  /** What the target writes for the sample, by feature. */
  readonly features: FeaturePaths;
  /**
   * The target's root files: its rule files that name no sample rule, outside the nested folder, and
   * are no config file.
   */
  readonly roots: readonly string[];
  /** The file names the target nests in a directory-scoped rule's folder (`AGENTS.md`), if any. */
  readonly nested: readonly string[];
  /** The features the target writes some file for, the sample holding one source of each kind. */
  readonly writes: readonly string[];
}

const named = (path: string): boolean =>
  path.split("/").some((segment) => SAMPLE_RULES.has(segment.split(".")[0] ?? ""));
// The rules feature also writes a target's config (`opencode.jsonc`, `kilo.jsonc`,
// `.mimocode/mimocode.jsonc`, `config.yml`), which holds no rule text.
const isConfig = (path: string): boolean => CONFIG_EXT.test(path);
const ruleFile = (path: string): boolean => !named(path) && !isConfig(path);

// Returns null when rulesync writes nothing (e.g. an unknown target name exits 0 with no writes).
function pathsOf(features: FeaturePaths, writes: readonly string[]): TargetPaths | null {
  if (Object.values(features).every((paths) => paths.length === 0)) return null;
  const roots = features.rules.filter(
    (path) => !path.startsWith(SAMPLE_SUBPROJECT_DIR) && ruleFile(path),
  );
  const nested = features.rules
    .filter((path) => path.startsWith(SAMPLE_SUBPROJECT_DIR))
    .map((path) => path.slice(SAMPLE_SUBPROJECT_DIR.length))
    .filter((name) => !name.includes("/") && ruleFile(name));
  return { features, roots, nested, writes };
}

export interface ProbeOptions {
  /** Probe rulesync in user/global scope (`global: true`) instead of project scope. */
  readonly global?: boolean | undefined;
}

const PROBE_CACHE = new Map<string, TargetPaths | null>();
const PROBE_BATCH = 8;

const cacheKey = (rulesync: Rulesync, global: boolean, target: string): string =>
  `${rulesync.file}\0${rulesync.prefix.join("\0")}\0${global ? "1" : "0"}\0${target}`;

/**
 * Derives what the installed `rulesync` writes for each target in `targets` by running live
 * `rulesync generate --dry-run --json` over inline sample sources; results are memoized per binary,
 * scope, and target. Returns null for any target that writes nothing (such as an unknown target).
 */
export async function probeTargetPaths(
  targets: readonly string[],
  rulesync: Rulesync,
  options: ProbeOptions = {},
): Promise<ReadonlyMap<string, TargetPaths | null>> {
  const global = options.global === true;
  const unique = [...new Set(targets)].filter((target) => target.length > 0);
  const missing = unique.filter((target) => !PROBE_CACHE.has(cacheKey(rulesync, global, target)));
  if (missing.length > 0) {
    await withTemp("rulesync-probe", async (folder) => {
      await writeFiles(join(folder, "source"), PROBE_SOURCES);
      const config = {
        targets: [],
        // Wildcard feature selection delegates feature expansion to the installed rulesync binary.
        features: ["*"],
        global,
        ...(global ? {} : { deriveSubprojectPathFromGlobs: true }),
      };
      await writeFile(join(folder, "rulesync.jsonc"), `${JSON.stringify(config)}\n`);
      const probedRulesync = global
        ? { ...rulesync, env: { ...rulesync.env, ...isolatedUserScopeEnv(folder, {}).env } }
        : rulesync;
      const args = [
        "generate",
        "--json",
        "--dry-run",
        "--input-roots",
        "source",
        ...(global ? [] : ["--output-roots", "."]),
      ];
      for (let i = 0; i < missing.length; i += PROBE_BATCH) {
        const batch = missing.slice(i, i + PROBE_BATCH).map(async (target) => {
          const { stdout } = await runRulesync(probedRulesync, [...args, "--targets", target], {
            cwd: folder,
          });
          const writes = planWrites(stdout);
          PROBE_CACHE.set(
            cacheKey(rulesync, global, target),
            pathsOf(featurePathsOf(writes), writtenFeaturesOf(writes)),
          );
        });
        // oxlint-disable-next-line no-await-in-loop -- cap concurrent rulesync child processes per batch.
        await Promise.all(batch);
      }
    });
  }
  return new Map(
    targets.map((target) => [target, PROBE_CACHE.get(cacheKey(rulesync, global, target)) ?? null]),
  );
}
