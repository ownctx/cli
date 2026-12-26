// Converts stored base and project files between mode rulesync and mode native via runtime
// generate/import so 3-way reconciliation pairs files and stages collisions under `.ownctx/conflicts/`.
import { filesUnder, textOf } from "../../core/files.ts";
import { lf } from "../../core/text.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";
import { CONFIG_FILE, generationFeatures } from "../../engines/rulesync/rulesync-config.ts";
import { runNativeGenerate } from "../../engines/rulesync/rulesync-native.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import { isRootRule } from "../../engines/rulesync/rulesync-rules.ts";
import { isShared } from "../../engines/rulesync/rulesync-shared.ts";
import { harnessHooks, harnessTarget } from "./rulesync-install-native.ts";
import { importedSources } from "./rulesync-reconcile-imported.ts";

export interface ConvertedSides {
  /** The stored base in next's form. */
  readonly base: ReadonlyMap<string, string>;
  /**
   * The project's files in next's form: each path of base and next, null where the project has none,
   * and the project's own files, which no side holds.
   */
  readonly ours: ReadonlyMap<string, string | null>;
}

/** What a conversion reads: the stored base, next's render, its answers, and the rulesync that runs. */
export interface ModeConversion {
  readonly root: string;
  readonly stored: ReadonlyMap<string, string>;
  readonly next: ReadonlyMap<string, string>;
  readonly answers: Answers;
  readonly rulesync: Rulesync;
}

// The target's files rulesync generates from `sources` for every feature those sources ship.
async function generateTargetFiles(
  sources: Readonly<Record<string, string>>,
  target: string,
  rulesync: Rulesync,
): Promise<ReadonlyMap<string, string>> {
  const paths = Object.keys(sources);
  if (paths.length === 0) return new Map();
  return (await runNativeGenerate({ ...sources }, [target], rulesync, generationFeatures(paths)))
    .files;
}

// `files` with its root rule at `path`, next's: the import names the rule it makes from the harness's
// root file after the project rule.
function withRoot(files: Map<string, string>, path: string | undefined): Map<string, string> {
  const found = [...files].find(([, content]) => isRootRule(content));
  if (path === undefined || found === undefined || found[0] === path || files.has(path))
    return files;
  return new Map([...files].map(([p, content]) => [p === found[0] ? path : p, content]));
}

// The project's side: each path of base and next, null where the project has none, then its own.
function oursOf(
  ours: ReadonlyMap<string, string>,
  base: ReadonlyMap<string, string>,
  next: ReadonlyMap<string, string>,
): Map<string, string | null> {
  const paired = [...new Set([...base.keys(), ...next.keys()])];
  return new Map<string, string | null>([
    ...paired.map((path) => [path, ours.get(path) ?? null] as const),
    ...[...ours].filter(([path]) => !base.has(path) && !next.has(path)),
  ]);
}

async function toNativeSides(
  c: Pick<ModeConversion, "root" | "stored" | "next" | "rulesync">,
  target: string,
): Promise<ConvertedSides> {
  const { root, stored, next, rulesync } = c;
  const own = filesUnder(root, ".rulesync").map((rel) => `.rulesync/${rel}`);
  const sources = [...own, CONFIG_FILE].flatMap((path) => {
    const text = textOf(root, path);
    return text === null ? [] : [[path, lf(text)] as const];
  });
  const project = Object.fromEntries(sources.filter(([path]) => path !== CONFIG_FILE));
  const [baseGenerated, oursGenerated] = await Promise.all([
    generateTargetFiles(Object.fromEntries(stored), target, rulesync),
    generateTargetFiles(project, target, rulesync),
  ]);
  // The project's sources and config, carried into the harness's files: base holds them as the
  // project does, so they go as unedited files next drops, unless the caller keeps them.
  const base = new Map([...baseGenerated, ...sources]);
  const ours = oursOf(oursGenerated, baseGenerated, next);
  // If a non-shared harness file on disk holds content matching neither base nor `.rulesync/`'s
  // generated output, let reconcile read disk against an empty base so 3-way merge stages the
  // collision under `.ownctx/conflicts/` with `PROCEDURE.md` instead of overwriting it.
  for (const path of new Set([...baseGenerated.keys(), ...next.keys()])) {
    if (isShared(path)) continue;
    const disk = textOf(root, path);
    if (disk === null) continue;
    const baseText = baseGenerated.get(path);
    const oursText = oursGenerated.get(path);
    if (
      (baseText === undefined || lf(disk) !== lf(baseText)) &&
      (oursText === undefined || lf(disk) !== lf(oursText))
    ) {
      base.delete(path);
      ours.delete(path);
    }
  }
  return { base, ours };
}

/** Converts the stored base and the project's files into next's form (`c.answers.mode`). */
export async function convertModeSides(c: ModeConversion): Promise<ConvertedSides> {
  const { root, stored, next, answers, rulesync } = c;
  const target = harnessTarget(answers);
  if (answers.mode === "native") return toNativeSides(c, target);
  const hooks = await harnessHooks(answers, rulesync);
  const [base, ours] = await Promise.all([
    importedSources(rulesync, target, { files: stored }, hooks),
    importedSources(rulesync, target, { root }, hooks),
  ]);
  const rule = [...next].find(
    ([path, content]) => path.startsWith(".rulesync/rules/") && isRootRule(content),
  )?.[0];
  const converted = withRoot(base, rule);
  return { base: converted, ours: oursOf(withRoot(ours, rule), converted, next) };
}
