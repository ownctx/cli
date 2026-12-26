// Where mode native's files live: derived at runtime from Rulesync's `generate --dry-run --json`
// plan (rulesync-paths.ts) with generic defaults where missing; for the merge and the hooks lock,
// the hooks file rulesync's plan wrote, else the probed hooks path.
import { byCodePoint } from "../../core/text.ts";
import type { Layout } from "../engine.ts";
import type { Generation } from "./rulesync-native.ts";
import {
  type ProbeOptions,
  probeTargetPaths,
  SAMPLE_SUBPROJECT_DIR,
  type TargetPaths,
} from "./rulesync-paths.ts";
import type { Rulesync } from "./rulesync-run.ts";

const GENERIC_LAYOUT: Layout = {
  root: "AGENTS.md",
  rule: null,
  skills: ".agents/skills",
  hooks: null,
  entries: [".agents", "AGENTS.md"],
};

const ROOT_RULE = /(?:^|\/)root\.[^/]+$/u;
const PLAIN_RULE = /(^|\/)plain(\.[^/]+)$/u;
const SAMPLE_SKILL = /\/sample-skill\/.+$/u;

/** The layout derived from a target's probed paths, falling back to `GENERIC_LAYOUT` where missing. */
export function layoutFrom(paths: TargetPaths | null): Layout {
  if (paths === null) return GENERIC_LAYOUT;
  const root =
    paths.roots.find((r) => !r.includes("/")) ??
    paths.roots[0] ??
    paths.features.rules.find((p) => ROOT_RULE.test(p)) ??
    GENERIC_LAYOUT.root;
  const plain = paths.features.rules.find((p) => PLAIN_RULE.test(p));
  const rule = plain === undefined ? null : plain.replace(PLAIN_RULE, "$1<name>$2");
  const skill = paths.features.skills[0];
  const skills =
    skill !== undefined && SAMPLE_SKILL.test(skill)
      ? skill.replace(SAMPLE_SKILL, "")
      : GENERIC_LAYOUT.skills;
  const hooks = paths.features.hooks[0] ?? null;
  const top = [
    ...paths.roots,
    ...Object.values(paths.features)
      .flat()
      .filter((p) => !p.startsWith(SAMPLE_SUBPROJECT_DIR)),
  ]
    .map((p) => p.split("/")[0] ?? "")
    .filter((segment) => segment !== "");
  const entries = top.length > 0 ? [...new Set(top)].toSorted(byCodePoint) : GENERIC_LAYOUT.entries;
  return { root, rule, skills, hooks, entries };
}

/** Where `target` keeps what the skills tell the agent to edit, derived at runtime from `rulesync`. */
export async function nativeLayout(
  target: string,
  rulesync: Rulesync,
  options?: ProbeOptions,
): Promise<Layout> {
  if (target.length === 0) return GENERIC_LAYOUT;
  const probed = await probeTargetPaths([target], rulesync, options);
  return layoutFrom(probed.get(target) ?? null);
}

/**
 * The file rulesync writes `target`'s hooks into, derived at runtime from `rulesync`, null where none
 * is written.
 */
export async function hooksFile(
  target: string,
  rulesync: Rulesync,
  options?: ProbeOptions,
): Promise<string | null> {
  if (target.length === 0) return null;
  const probed = await probeTargetPaths([target], rulesync, options);
  return probed.get(target)?.features.hooks[0] ?? null;
}

/** The harness's hooks file: the one rulesync's plan wrote for the hooks feature, else `hooksFile`'s. */
export async function resolveHooksFile(
  generated: Pick<Generation, "written">,
  target: string,
  rulesync: Rulesync,
  options?: ProbeOptions,
): Promise<string | null> {
  return generated.written.get("hooks")?.[0] ?? (await hooksFile(target, rulesync, options));
}
