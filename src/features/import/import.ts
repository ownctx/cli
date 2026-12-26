// Orchestrates importing a project's existing agent files into `.rulesync/` via a temporary
// copy, validating round-trip fidelity and write conflicts before staging into the Tree.
import { join } from "node:path";
import { generateFileMap } from "../../engines/rulesync/rulesync-native.ts";
import { withTemp } from "../../core/temp.ts";
import type { Tree } from "../../core/tree.ts";
import { checkRoundTrip, checkWrites } from "./import-checks.ts";
import {
  type CollectedImport,
  type ImportInput,
  importOne,
  projectRule,
} from "./import-collect.ts";
import type { ImportPlan } from "./import-plan.ts";
import { trackedOf } from "./import-run.ts";
import { sharedSources, targetSources } from "./import-sources.ts";

async function planOf(
  c: CollectedImport,
  input: ImportInput,
  found: Readonly<Record<"roots" | "written", readonly string[]> & { onDisk: readonly boolean[] }>,
): Promise<ImportPlan> {
  const { roots, written, onDisk } = found;
  const back = new Set(written);
  const imported = [...c.imported].toSorted();
  // One listing of the tracked files serves both lists.
  const tracked = input.ignoreGenerated ? await trackedOf(input.root, imported) : [];
  return {
    files: [...c.files.keys()],
    roots,
    imported,
    // A file one target's import skipped and another's imported counts as imported.
    notImported: [...c.notImported]
      .filter(([path]) => !c.imported.has(path))
      .map(([path, reason]) => ({ path, reason })),
    leftAsIs: [...new Set([...input.report.folderFiles, ...input.report.nested])].filter(
      (p) => !c.copied.has(p),
    ),
    derived: written.filter((p, i) => p.includes("/") && !p.startsWith(".") && onDisk[i] !== true),
    // Untracked only where a selected harness writes the file back, generated files are ignored,
    // and personal `--gitignored` mode is not active (gitignored mode never runs `git rm --cached`).
    untrack: input.gitignored === true ? [] : tracked.filter((p) => back.has(p)),
    keptTracked: input.gitignored === true ? tracked : tracked.filter((p) => !back.has(p)),
    notes: c.notes,
  };
}

/**
 * Imports the project's agent files into `tree` (`.rulesync/` files and the project root rule) from a
 * temporary copy, and returns what the preview shows; null when `.rulesync/rules/` has a root rule
 * already or the project has no file an import reads. Refuses before anything is written: a rule value
 * the round trip loses, a root-file
 * choice naming no differing root file, a `.rulesync/` file
 * with other content, and a project file `rulesync generate` would write over with no copy in
 * `.rulesync/`. The caller untracks the plan's `untrack` after the yes and before the Tree is
 * written (`untrack()` in import-run.ts, through `applyPlan`'s `before`).
 */
export async function planImport(tree: Tree, input: ImportInput): Promise<ImportPlan | null> {
  if (input.report.rootRule) return null;
  const notes: string[] = [];
  const perTarget = await targetSources(input);
  const shared = await sharedSources(input, notes);
  if (perTarget.length === 0 && shared.length === 0) return null;
  const c: CollectedImport = {
    files: new Map(),
    roots: new Map(),
    imported: new Set(),
    copied: new Set(),
    notImported: new Map(),
    rules: new Map(),
    notes,
  };
  const { roots, back } = await withTemp("import", async (temp) => {
    for (const [i, sources] of [...perTarget, ...shared].entries())
      // oxlint-disable-next-line no-await-in-loop -- sequential by design: a later import's collisions are read against the files the earlier ones collected.
      await importOne(c, input, {
        dir: join(temp, String(i)),
        sources,
        shared: i >= perTarget.length,
      });
    const kept = await projectRule(c, input);
    const made =
      c.files.size > 0 && input.targets.length > 0
        ? await generateFileMap(Object.fromEntries(c.files), input.targets, input.rulesync)
        : new Map<string, string>();
    await checkRoundTrip(c, input, made);
    return { roots: kept, back: made };
  });
  const written = [...back.keys()];
  const onDisk = await checkWrites(tree, c, written, input);
  for (const [path, content] of c.files) tree.write(path, content);
  return planOf(c, input, { roots, written, onDisk });
}
