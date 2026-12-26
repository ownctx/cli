// Plans deletion of unmodified generated copies when `.rulesync/` sources or local targets drop,
// reverse-merging shared JSON/JSONC files so project and remaining templates' entries stay intact.
import { mkdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { filesUnder, writeFiles } from "../../core/files.ts";
import { configuredToolHomeEntries } from "../../core/generated.ts";
import { withTemp } from "../../core/temp.ts";
import { lf } from "../../core/text.ts";
import { onDisk, type Tree } from "../../core/tree.ts";
import { FEATURES } from "../../engines/rulesync/rulesync-config.ts";
import { shippedFeatures, SOURCES } from "../../engines/rulesync/rulesync-kinds.ts";
import { checkSourcePaths, generation } from "../../engines/rulesync/rulesync-native.ts";
import {
  planWrites,
  type PlanWrite,
  probeTargetPaths,
  type TargetPaths,
} from "../../engines/rulesync/rulesync-paths.ts";
import { type Rulesync, runRulesync } from "../../engines/rulesync/rulesync-run.ts";
import { isShared, mergeShared } from "../../engines/rulesync/rulesync-shared.ts";
import type { EntryMerge } from "../reconcile/reconcile-plan.ts";

/** Entry-level merger for a shared JSON/JSONC file rulesync generates; null for line-merged files. */
export function rulesyncSharedMerge(
  path: string,
  protectedBases?: readonly string[],
): EntryMerge | null {
  if (!isShared(path)) return null;
  return (now, base, next) => mergeShared({ path, now, base, next, protectedBases });
}

/** Builds an isolated fake home and tool-home env mapping under `tmp` for global Rulesync dry-runs. */
export function isolatedGlobalEnv(
  tmp: string,
  sourceEnv: NodeJS.ProcessEnv,
): {
  readonly fakeHome: string;
  readonly realHome: string;
  readonly env: Record<string, string>;
  readonly toolDirMap: ReadonlyMap<string, string>;
} {
  const fakeHome = join(tmp, "home");
  mkdirSync(fakeHome, { recursive: true });
  const realHome =
    sourceEnv === process.env
      ? homedir()
      : resolve(sourceEnv["HOME"] ?? sourceEnv["USERPROFILE"] ?? homedir());
  const env: Record<string, string> = {
    HOME: fakeHome,
    USERPROFILE: fakeHome,
    XDG_CONFIG_HOME: join(fakeHome, ".config"),
    APPDATA: join(fakeHome, "AppData", "Roaming"),
    // Clear both Kimchi vars by default so unset/derived host values never leak into the child
    // and an active override below cannot be neutralized by a colliding derived marker.
    KIMCHI_CODING_AGENT_DIR: "",
    KIMCHI_CODING_AGENT_DIR_DERIVED: "",
  };
  const toolDirMap = new Map<string, string>();
  for (const [name, realDir] of configuredToolHomeEntries(sourceEnv)) {
    const fakeDir = join(tmp, name);
    mkdirSync(fakeDir, { recursive: true });
    env[name] = fakeDir;
    toolDirMap.set(resolve(fakeDir), realDir);
  }
  return { fakeHome: resolve(fakeHome), realHome, env, toolDirMap };
}

/**
 * Derives runtime output paths (and their Rulesync feature) that `sources` (`.rulesync/...`) would
 * generate for `targets` via `rulesync generate --dry-run --json` in a scratch folder.
 */
export async function dryRunGeneratedPaths(
  sources: ReadonlyMap<string, string>,
  targets: readonly string[],
  rulesync: Rulesync,
  options: { readonly global?: boolean | undefined } = {},
): Promise<readonly PlanWrite[]> {
  const entries = [...sources.entries()].filter(([path]) => path.startsWith(SOURCES));
  const uniqueTargets = [...new Set(targets)].filter((t) => t.length > 0);
  if (entries.length === 0 || uniqueTargets.length === 0) return [];
  checkSourcePaths(entries.map(([path]) => path));
  const global = options.global === true;
  const features = [
    ...new Set([...FEATURES, "hooks", ...shippedFeatures(entries.map(([path]) => path))]),
  ];
  return withTemp("rulesync-dry-paths", async (folder) => {
    await writeFiles(
      join(folder, "input"),
      entries.map(([path, text]) => [path.slice(SOURCES.length), text] as const),
    );
    const config = {
      targets: uniqueTargets,
      features,
      global,
      ...(global ? {} : { deriveSubprojectPathFromGlobs: true }),
    };
    await writeFile(join(folder, "rulesync.jsonc"), `${JSON.stringify(config)}\n`);
    const env = global ? isolatedGlobalEnv(folder, { ...process.env, ...rulesync.env }).env : {};
    const args = [
      "generate",
      "--dry-run",
      "--json",
      "-c",
      "rulesync.jsonc",
      "--input-roots",
      "input",
      ...(global ? [] : ["--output-roots", "output"]),
    ];
    const { stdout } = await runRulesync(
      global ? { ...rulesync, env: { ...rulesync.env, ...env } } : rulesync,
      args,
      { cwd: folder },
    );
    return planWrites(stdout, "rulesync generate --dry-run --json");
  });
}

interface DroppedCopies {
  readonly deleted: string[];
  readonly kept: string[];
}

/** Maps each generated path back to the first Rulesync feature that wrote it. */
export function featureByPath(
  written: ReadonlyMap<string, readonly string[]>,
): ReadonlyMap<string, string> {
  const byPath = new Map<string, string>();
  for (const [feature, paths] of written) {
    for (const path of paths) if (!byPath.has(path)) byPath.set(path, feature);
  }
  return byPath;
}

// Whether `path` is a multi-source file (root rule file, root checks file, or nested root file)
// that remaining `.rulesync/` sources will regenerate on the next `rulesync generate`.
function stillGenerated(
  path: string,
  feature: string | undefined,
  known: ReadonlyMap<string, TargetPaths | null>,
  remaining: ReadonlySet<string>,
): boolean {
  const hasRules = [...remaining].some((p) => p.startsWith(".rulesync/rules/"));
  const hasChecks = [...remaining].some((p) => p.startsWith(".rulesync/checks/"));
  if (hasChecks && feature === "checks" && !path.includes("/")) return true;
  if (!hasRules && !hasChecks) return false;
  const baseName = path.split("/").at(-1) ?? "";
  for (const info of known.values()) {
    if (info === null) continue;
    if (hasRules && (info.roots.includes(path) || info.nested.includes(baseName))) return true;
    if (hasChecks && info.roots.includes(path)) return true;
  }
  return false;
}

function collectRemovedSources(
  root: string,
  removed: readonly string[],
  base: ReadonlyMap<string, string>,
): { readonly sources: Record<string, string>; readonly context: ReadonlySet<string> } {
  const sources: Record<string, string> = {};
  const context = new Set<string>();
  const textOf = (path: string): string =>
    onDisk(root, path)?.toString("utf8") ?? base.get(path) ?? "";
  const gone = removed.filter((p) => p.startsWith(".rulesync/"));
  for (const path of gone) sources[path] = textOf(path);
  // A removed skill file's SKILL.md that stays is generated beside it, as context only, whatever
  // the order of `removed`.
  for (const path of gone) {
    const skill = /^\.rulesync\/skills\/([^/]+)\//u.exec(path);
    const main = skill === null ? undefined : `${skill[0]}SKILL.md`;
    if (main !== undefined && sources[main] === undefined && base.has(main)) {
      sources[main] = textOf(main);
      context.add(`/${skill?.[1] ?? ""}/SKILL.md`);
    }
  }
  return { sources, context };
}

function handleGeneratedCopy(options: {
  readonly root: string;
  readonly path: string;
  readonly content: string;
  readonly feature: string | undefined;
  readonly tree: Pick<Tree, "write">;
  readonly otherBases: readonly ReadonlyMap<string, string>[];
  readonly deleted: string[];
  readonly edited: string[];
}): void {
  const { root, path, content, feature, tree, otherBases, deleted, edited } = options;
  const raw = onDisk(root, path);
  if (raw === null) return;
  const now = lf(raw.toString("utf8"));
  if (now === lf(content)) {
    deleted.push(path);
    return;
  }
  if (!isShared(path, feature)) {
    edited.push(path);
    return;
  }
  const protectedBases = otherBases
    .map((other) => other.get(path))
    .filter((text): text is string => text !== undefined);
  const left = mergeShared({
    path,
    now,
    base: content,
    next: null,
    feature,
    ...(protectedBases.length === 0 ? {} : { protectedBases }),
  });
  if (left !== null && left !== now) tree.write(path, left);
}

interface CopiesOfOptions {
  readonly root: string;
  readonly removed: readonly string[];
  readonly base: ReadonlyMap<string, string>;
  readonly targets: readonly string[];
  readonly rulesync: Rulesync;
  readonly tree: Pick<Tree, "write">;
  readonly remaining?: ReadonlySet<string> | undefined;
  readonly keepTargets?: readonly string[] | undefined;
  readonly otherBases?: readonly ReadonlyMap<string, string>[] | undefined;
}

/**
 * The generated copies, for rulesync's `targets`, of the removed `.rulesync/` sources: those that still
 * equal what those sources, as the project holds them, generate (`deleted`), and non-shared ones the
 * project edited (`kept`) that `remaining` sources will not regenerate;
 * a removed skill file is generated beside its folder's base SKILL.md, whose copy stays. A shared file
 * that differs loses the generated entries in `tree` instead.
 */
export async function copiesOf(options: CopiesOfOptions): Promise<DroppedCopies> {
  const {
    root,
    removed,
    base,
    targets,
    rulesync,
    tree,
    remaining = new Set<string>(),
    keepTargets,
    otherBases = [],
  } = options;
  const { sources, context } = collectRemovedSources(root, removed, base);
  const uniqueTargets = [...new Set(targets)];
  if (Object.keys(sources).length === 0 || uniqueTargets.length === 0)
    return { deleted: [], kept: [] };
  const generated = await generation(sources, uniqueTargets, rulesync);
  const keptTargets = keepTargets === undefined ? [] : [...new Set(keepTargets)];
  const stillOwned =
    keptTargets.length > 0
      ? new Set((await generation(sources, keptTargets, rulesync)).files.keys())
      : null;
  const features = featureByPath(generated.written);
  const deleted: string[] = [];
  const edited: string[] = [];
  for (const [path, content] of generated.files) {
    if (stillOwned?.has(path) === true) continue;
    if ([...context].some((end) => path.endsWith(end))) continue;
    handleGeneratedCopy({
      root,
      path,
      content,
      feature: features.get(path),
      tree,
      otherBases,
      deleted,
      edited,
    });
  }
  if (edited.length === 0) return { deleted, kept: [] };
  const probeTargets = keptTargets.length > 0 ? keptTargets : uniqueTargets;
  const known = await probeTargetPaths(probeTargets, rulesync);
  const kept = edited.filter((path) => !stillGenerated(path, features.get(path), known, remaining));
  return { deleted, kept };
}

interface DroppedTargetCopiesOptions {
  readonly root: string;
  readonly droppedTargets: readonly string[];
  readonly nextTargets: readonly string[];
  readonly rulesync: Rulesync;
  readonly tree: Pick<Tree, "write">;
}

/**
 * Unmodified generated copies of `droppedTargets` (from all current `.rulesync/` sources) that
 * `nextTargets` will no longer generate: safe replacement for `--retire-targets` in `rulesync` +
 * `ignore` mode so shared roots (like `AGENTS.md`) and hand-edited files are never destroyed.
 */
export async function droppedTargetCopies(
  options: DroppedTargetCopiesOptions,
): Promise<DroppedCopies> {
  const { root, droppedTargets, nextTargets, rulesync, tree } = options;
  if (droppedTargets.length === 0) return { deleted: [], kept: [] };
  const allSources = filesUnder(root, ".rulesync").map((rel) => `.rulesync/${rel}`);
  if (allSources.length === 0) return { deleted: [], kept: [] };
  return copiesOf({
    root,
    removed: allSources,
    base: new Map(),
    targets: droppedTargets,
    rulesync,
    tree,
    remaining: new Set(allSources),
    keepTargets: nextTargets,
  });
}
