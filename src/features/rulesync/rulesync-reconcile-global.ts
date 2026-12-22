// Global user-scope Rulesync output tracking and cleanup: isolates `$HOME` and tool-home env vars
// to dry-run or regenerate previous bases, updates `.ownctx/generated.json` per-template ownership,
// and cleans dropped outputs via fenced strip, shared JSONC reverse-merge, or SHA-256 match.
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { writeFiles } from "../../core/files.ts";
import { cleanDroppedGlobal, isSharedConfig } from "../../core/generated-clean.ts";
import {
  droppedGenerated,
  type GeneratedEntry,
  readGenerated,
  resolveGlobalOutputPaths,
  sha256Of,
  type StoredGeneratedEntry,
  updateGeneratedForTemplate,
  writeGenerated,
} from "../../core/generated.ts";
import { withTemp } from "../../core/temp.ts";
import { FEATURES } from "../../engines/rulesync/rulesync-config.ts";
import { shippedFeatures } from "../../engines/rulesync/rulesync-kinds.ts";
import { planWrites, type PlanWrite } from "../../engines/rulesync/rulesync-paths.ts";
import { type Rulesync, runRulesync } from "../../engines/rulesync/rulesync-run.ts";
import { mergeShared } from "../../engines/rulesync/rulesync-shared.ts";
import { dryRunGeneratedPaths, isolatedGlobalEnv } from "./rulesync-reconcile-copies.ts";

const JSON_EXT = /\.(?:json|jsonc)$/iu;

type ObservedEntry = { readonly sha256: string; readonly feature: string };

// Maps a generated file inside the isolated temp home or tool dir back to its real host path.
function mapFakeToRealPath(
  fakeAbs: string,
  fakeHome: string,
  realHome: string,
  toolDirMap: ReadonlyMap<string, string>,
): string | null {
  for (const [fakeTool, realTool] of toolDirMap) {
    const rel = relative(fakeTool, fakeAbs);
    if (rel !== "" && !rel.startsWith("..")) return resolve(realTool, rel);
  }
  const rel = relative(fakeHome, fakeAbs);
  return rel !== "" && !rel.startsWith("..") ? resolve(realHome, rel) : null;
}

// Lists the complete set of global outputs for the current `.rulesync/` + `rulesync.jsonc` at `root`
// by dry-running against an empty isolated `$HOME` and tool-home dirs, because `rulesync generate`
// omits unchanged files from its diff plan.
async function listGlobalWrites(
  root: string,
  rulesync: Rulesync,
  sourceEnv: NodeJS.ProcessEnv,
): Promise<readonly PlanWrite[]> {
  return withTemp("rulesync-global-plan", async (tmp) => {
    const { env } = isolatedGlobalEnv(tmp, sourceEnv);
    const { stdout } = await runRulesync(
      { ...rulesync, env: { ...rulesync.env, ...env } },
      ["generate", "--dry-run", "--json"],
      { cwd: root },
    );
    return planWrites(stdout, "rulesync generate --dry-run --json");
  });
}

/**
 * Generates the previous base's `.rulesync/` sources in global mode into an isolated temp home so
 * dropped shared JSON/JSONC user configs can be reverse-merged entry by entry.
 */
export async function generateGlobalBase(
  previousBase: ReadonlyMap<string, string>,
  previousTargets: readonly string[],
  rulesync: Rulesync,
  sourceEnv: NodeJS.ProcessEnv,
): Promise<ReadonlyMap<string, string>> {
  const entries = [...previousBase.entries()].filter(([path]) => path.startsWith(".rulesync/"));
  if (entries.length === 0 || previousTargets.length === 0) return new Map();
  return withTemp("rulesync-global-base", async (tmp) => {
    const srcDir = join(tmp, "src");
    const { fakeHome, realHome, env, toolDirMap } = isolatedGlobalEnv(tmp, sourceEnv);
    const features = [...new Set([...FEATURES, ...shippedFeatures(entries.map(([path]) => path))])];
    await writeFiles(srcDir, [
      ...entries,
      [
        "rulesync.jsonc",
        `${JSON.stringify({
          targets: [...new Set(previousTargets)],
          features,
          global: true,
          delete: false,
          preserveUnmanagedRuleContent: true,
          preserveUnownedHooks: true,
          preserveUnownedSkills: true,
          preserveUnownedMcpServers: true,
        })}\n`,
      ],
    ]);
    const { stdout } = await runRulesync(
      { ...rulesync, env: { ...rulesync.env, ...env } },
      ["generate", "--json"],
      { cwd: srcDir },
    );
    const byRealPath = new Map<string, string>();
    for (const { path } of planWrites(stdout, "rulesync generate --json")) {
      for (const fakeAbs of resolveGlobalOutputPaths(path, env)) {
        if (!existsSync(fakeAbs)) continue;
        const realAbs = mapFakeToRealPath(fakeAbs, fakeHome, realHome, toolDirMap);
        if (realAbs !== null && !byRealPath.has(realAbs))
          byRealPath.set(realAbs, readFileSync(fakeAbs, "utf8"));
      }
    }
    return byRealPath;
  });
}

function collectCurrentGlobal(
  combined: readonly PlanWrite[],
  sourceEnv: NodeJS.ProcessEnv,
): Map<string, ObservedEntry> {
  const current = new Map<string, ObservedEntry>();
  for (const { feature, path } of combined) {
    for (const absPath of resolveGlobalOutputPaths(path, sourceEnv)) {
      if (current.has(absPath) || !existsSync(absPath)) continue;
      current.set(absPath, { sha256: sha256Of(readFileSync(absPath)), feature });
    }
  }
  return current;
}

function collectIsolatedWrites(
  templateWrites: readonly PlanWrite[],
  current: ReadonlyMap<string, ObservedEntry>,
  sourceEnv: NodeJS.ProcessEnv,
): Map<string, ObservedEntry> {
  const isolated = new Map<string, ObservedEntry>();
  for (const { feature, path } of templateWrites) {
    for (const absPath of resolveGlobalOutputPaths(path, sourceEnv)) {
      const observed = current.get(absPath);
      if (observed !== undefined) isolated.set(absPath, observed);
      else if (existsSync(absPath))
        isolated.set(absPath, { sha256: sha256Of(readFileSync(absPath)), feature });
    }
  }
  return isolated;
}

async function isolateTemplateOwned(options: {
  readonly previous: ReadonlyMap<string, StoredGeneratedEntry>;
  readonly current: ReadonlyMap<string, ObservedEntry>;
  readonly templateId: string;
  readonly templateBase: ReadonlyMap<string, string> | undefined;
  readonly targets: readonly string[] | undefined;
  readonly rulesync: Rulesync;
  readonly sourceEnv: NodeJS.ProcessEnv;
}): Promise<{
  readonly nextEntries: Map<string, GeneratedEntry>;
  readonly dropped: Map<string, GeneratedEntry>;
}> {
  const { previous, current, templateId, templateBase, targets, rulesync, sourceEnv } = options;
  const hasOtherOwners = [...previous.values()].some((entry) =>
    entry.templates.some((id) => id !== templateId),
  );
  let ownedByTemplate = current;
  if (hasOtherOwners && templateBase !== undefined && targets !== undefined && targets.length > 0) {
    const templateWrites = await dryRunGeneratedPaths(templateBase, targets, rulesync, {
      global: true,
    });
    ownedByTemplate = collectIsolatedWrites(templateWrites, current, sourceEnv);
  }
  const updated = updateGeneratedForTemplate(previous, templateId, ownedByTemplate);
  // Refresh sha256 on surviving entries owned by other templates whose shared file changed on disk.
  const refreshed = new Map<string, StoredGeneratedEntry>();
  for (const [absPath, entry] of updated.next) {
    const observed = current.get(absPath);
    refreshed.set(
      absPath,
      observed === undefined
        ? entry
        : { sha256: observed.sha256, feature: observed.feature, templates: entry.templates },
    );
  }
  return { nextEntries: refreshed, dropped: updated.dropped };
}

async function cleanDroppedGlobalEntries(options: {
  readonly dropped: ReadonlyMap<string, GeneratedEntry>;
  readonly previousBase: ReadonlyMap<string, string> | undefined;
  readonly previousTargets: readonly string[] | undefined;
  readonly rulesync: Rulesync;
  readonly sourceEnv: NodeJS.ProcessEnv;
  readonly onWarn?: ((message: string) => void) | undefined;
}): Promise<void> {
  const { dropped, previousBase, previousTargets, rulesync, sourceEnv, onWarn } = options;
  if (dropped.size === 0) return;
  const needsBase = [...dropped.entries()].some(
    ([absPath, entry]) => isSharedConfig(absPath, entry.feature) && JSON_EXT.test(absPath),
  );
  const baseContents =
    needsBase && previousBase !== undefined && previousTargets !== undefined
      ? await generateGlobalBase(previousBase, previousTargets, rulesync, sourceEnv)
      : new Map<string, string>();
  const result = await cleanDroppedGlobal(dropped, {
    env: sourceEnv,
    reverseMerge: (absPath, now, feature) => {
      const base = baseContents.get(absPath);
      if (base === undefined) return null;
      return mergeShared({ path: absPath, now, base, next: null, feature });
    },
  });
  for (const warning of result.warnings) onWarn?.(warning);
}

interface GlobalSyncOptions {
  readonly root: string;
  readonly rulesync: Rulesync;
  readonly generateStdout: string;
  /** Owning template ID for per-template `templates: string[]` tracking in `.ownctx/generated.json`. */
  readonly templateId?: string | undefined;
  /** Post-render `.rulesync/` base of `templateId` to isolate its outputs when 2+ `rulesync` templates coexist. */
  readonly templateBase?: ReadonlyMap<string, string> | undefined;
  /** Active targets for this generate run (used with `templateBase` when 2+ templates coexist). */
  readonly targets?: readonly string[] | undefined;
  readonly previousBase?: ReadonlyMap<string, string> | undefined;
  readonly previousTargets?: readonly string[] | undefined;
  readonly onWarn?: (message: string) => void;
}

/**
 * Updates `.ownctx/generated.json` after a global `rulesync generate --json` run (storing per-template
 * `templates: string[]` ownership when `templateId` is provided) and diff-cleans any previously
 * tracked outputs no longer owned by any remaining template using strict category precedence
 * (fenced strip -> shared JSON/JSONC reverse-merge -> SHA-256 hash-matched deletion). Returns
 * whether `.ownctx/generated.json` was written.
 */
export async function syncGlobalGenerated(options: GlobalSyncOptions): Promise<boolean> {
  const {
    root,
    rulesync,
    generateStdout,
    templateId,
    templateBase,
    targets,
    previousBase,
    previousTargets,
    onWarn,
  } = options;
  const sourceEnv: NodeJS.ProcessEnv = { ...process.env, ...rulesync.env };
  const previous = readGenerated(root);
  const directWrites = planWrites(generateStdout, "rulesync generate --json");
  const allWrites = await listGlobalWrites(root, rulesync, sourceEnv);
  const current = collectCurrentGlobal([...allWrites, ...directWrites], sourceEnv);

  const { nextEntries, dropped } =
    templateId !== undefined
      ? await isolateTemplateOwned({
          previous,
          current,
          templateId,
          templateBase,
          targets,
          rulesync,
          sourceEnv,
        })
      : { nextEntries: current, dropped: droppedGenerated(previous, current) };

  await cleanDroppedGlobalEntries({
    dropped,
    previousBase,
    previousTargets,
    rulesync,
    sourceEnv,
    onWarn,
  });
  return writeGenerated(root, nextEntries);
}
