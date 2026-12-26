// 3-way file reconciliation between a template's stored base, next render, and project disk.
// Only paths in `base`, `next`, or mode-converted `ours` are touched; shared config files merge
// entry by entry (`src/core/entries.ts`) while unresolvable text/binary conflicts stage for review.
import { dirname } from "node:path";
import type { StagedConflict } from "../../core/conflicts.ts";
import { endingsOf, isBinary, mergeFile } from "../../core/merge.ts";
import { filesUnder } from "../../core/files.ts";
import { lf } from "../../core/text.ts";
import { onDisk, type Tree } from "../../core/tree.ts";

export interface Plan {
  /** Merged in place. */
  readonly merged: string[];
  readonly conflicts: StagedConflict[];
  /** Edited by the project and no longer rendered, or kept by the caller: kept. */
  readonly kept: string[];
  /** Deleted by the project: left deleted. */
  readonly deleted: string[];
  /** Dropped by next, unedited: deleted. */
  readonly removed: string[];
}

/**
 * The project's file (`now`, null when it has none) moved from base's text (null where base has none)
 * to next's (null where next drops it), entry by entry; null where neither has one.
 */
export type EntryMerge = (
  now: string | null,
  base: string | null,
  next: string | null,
) => string | null;

export interface Reconcile {
  /** The project, whose disk is ours. */
  readonly root: string;
  /** The template's side of the last write, by path; empty at a first write. */
  readonly base: ReadonlyMap<string, string>;
  /** The template's side of this write, by path, in the order the plan lists its files. */
  readonly next: ReadonlyMap<string, string>;
  /** The ownctx versions that label each side of a merge's conflict. */
  readonly versions: { readonly from: string; readonly to: string };
  /** The merge of the file at `path` entry by entry, null for a merge of its lines. */
  readonly entries: (path: string) => EntryMerge | null;
  /**
   * Whether a file next drops, unedited, stays, reported as kept: the guard on a deletion the developer
   * has not asked for (mode's on rulesync sources, C49).
   */
  readonly keep?: (path: string) => boolean;
  /**
   * The project's files in next's form, read in place of the disk where a path has one (null: the
   * project has none); a path neither side holds is the project's own, written as it is.
   */
  readonly ours?: ReadonlyMap<string, string | null>;
}

function projectFile(path: string, inputs: Reconcile): Buffer | null {
  const ours = inputs.ours?.get(path);
  if (ours === undefined) return onDisk(inputs.root, path);
  return ours === null ? null : Buffer.from(ours);
}

// A file the project keeps as `now`: when `now` is the project's file in next's form (`inputs.ours`), the
// disk may lack it or hold the other mode's, so it is written where the disk differs.
function keepOurs(path: string, now: string, inputs: Reconcile, tree: Tree): void {
  if (typeof inputs.ours?.get(path) !== "string") return;
  const disk = tree.read(path);
  if (disk === null || lf(disk) !== lf(now)) tree.write(path, now);
}

type CarryStep = () => void;

const noop: CarryStep = () => {};

// Mode-converted project-only files (`inputs.ours` outside `base`/`next`): merges run in parallel
// and apply in `inputs.ours` order so `plan.merged` and `plan.conflicts` stay deterministic.
async function planCarryOwn(options: {
  readonly path: string;
  readonly text: string | null;
  readonly inputs: Reconcile;
  readonly tree: Tree;
  readonly plan: Plan;
}): Promise<CarryStep> {
  const { path, text, inputs, tree, plan } = options;
  if (text === null || inputs.base.has(path) || inputs.next.has(path)) return noop;
  const merge = inputs.entries(path);
  const now = tree.read(path);
  if (merge !== null) {
    return () => {
      const written = merge(now, null, text);
      if (written !== null && written !== now) tree.write(path, written);
    };
  }
  if (now === null) return () => tree.write(path, text);
  if (lf(now) === lf(text)) return noop;
  const merged = await mergeFile({
    path,
    current: now,
    base: "",
    next: text,
    versions: inputs.versions,
  });
  return () => {
    if (merged.conflicted) plan.conflicts.push({ path, content: merged.text, binary: false });
    else {
      tree.write(path, merged.text);
      plan.merged.push(path);
    }
  };
}

async function carryOwn(inputs: Reconcile, tree: Tree, plan: Plan): Promise<void> {
  const steps = await Promise.all(
    [...(inputs.ours ?? [])].map(([path, text]) =>
      planCarryOwn({ path, text, inputs, tree, plan }),
    ),
  );
  for (const apply of steps) apply();
}

// A file of entries as the tree holds it, where a step before the plan may have written it.
function carryEntries(options: {
  readonly path: string;
  readonly merge: EntryMerge;
  readonly inputs: Reconcile;
  readonly tree: Tree;
  readonly plan: Plan;
}): void {
  const { path, merge, inputs, tree, plan } = options;
  const disk = tree.read(path);
  const ours = inputs.ours?.get(path);
  // The project's entries in next's form join those the file holds.
  const now = ours === undefined || ours === null ? disk : (merge(disk, null, ours) ?? disk);
  const old = inputs.base.get(path);
  if (now === null && old !== undefined) {
    plan.deleted.push(path);
    return;
  }
  const merged = merge(now, old ?? null, inputs.next.get(path) ?? "");
  if (merged === null || merged === disk) return;
  tree.write(path, merged);
  if (old !== undefined) plan.merged.push(path);
}

async function planCarryText(options: {
  readonly path: string;
  readonly now: string;
  readonly old: string | undefined;
  readonly next: string;
  readonly inputs: Reconcile;
  readonly tree: Tree;
  readonly plan: Plan;
}): Promise<CarryStep> {
  const { path, now, old, next, inputs, tree, plan } = options;
  if (lf(now) === lf(next)) return () => keepOurs(path, now, inputs, tree);
  if (old !== undefined && lf(now) === old) {
    return () => tree.write(path, endingsOf(now, next));
  }
  const merged = await mergeFile({
    path,
    current: now,
    base: old ?? "",
    next,
    versions: inputs.versions,
  });
  return () => {
    if (merged.conflicted) plan.conflicts.push({ path, content: merged.text, binary: false });
    else {
      tree.write(path, merged.text);
      plan.merged.push(path);
    }
  };
}

async function planCarry(
  path: string,
  inputs: Reconcile,
  tree: Tree,
  plan: Plan,
): Promise<CarryStep> {
  const merge = inputs.entries(path);
  if (merge !== null) return () => carryEntries({ path, merge, inputs, tree, plan });
  const next = inputs.next.get(path) ?? "";
  const old = inputs.base.get(path);
  const raw = projectFile(path, inputs);
  if (raw === null) {
    return () => {
      if (old === undefined) tree.write(path, next);
      else plan.deleted.push(path);
    };
  }
  // Unchanged by next: the project's file stays, whatever it holds.
  if (old === next) {
    return () => {
      if (!isBinary(raw)) keepOurs(path, raw.toString("utf8"), inputs, tree);
    };
  }
  if (isBinary(raw)) {
    return () => {
      if (old === undefined || !raw.equals(Buffer.from(old)))
        plan.conflicts.push({ path, content: next, binary: true });
      else tree.write(path, next);
    };
  }
  return planCarryText({ path, now: raw.toString("utf8"), old, next, inputs, tree, plan });
}

function dropped(inputs: Reconcile, tree: Tree, plan: Plan): Set<string> {
  const going = new Set<string>();
  for (const [path, old] of inputs.base) {
    if (inputs.next.has(path)) continue;
    const raw = projectFile(path, inputs);
    if (raw === null) continue;
    const merge = inputs.entries(path);
    const edited = isBinary(raw) || lf(raw.toString("utf8")) !== old;
    if (!edited && inputs.keep?.(path) !== true) going.add(path);
    else if (merge === null || !edited) {
      plan.kept.push(path);
      if (!isBinary(raw)) keepOurs(path, raw.toString("utf8"), inputs, tree);
    } else {
      const now = tree.read(path);
      const merged = merge(now, old, null);
      if (merged !== null && merged !== now) {
        tree.write(path, merged);
        plan.merged.push(path);
      }
    }
  }
  return going;
}

/**
 * Records in `tree` what the move from base to next writes and deletes, and returns the plan: what it
 * merged, the conflicts to stage, and what it kept, left deleted, and removed.
 */
export async function reconcile(inputs: Reconcile, tree: Tree): Promise<Plan> {
  const plan: Plan = { merged: [], conflicts: [], kept: [], deleted: [], removed: [] };
  // Independent 3-way merges run concurrently, then apply in `inputs.next` order for deterministic plans.
  const steps = await Promise.all(
    [...inputs.next.keys()].map((path) => planCarry(path, inputs, tree, plan)),
  );
  for (const apply of steps) apply();
  await carryOwn(inputs, tree, plan);
  const going = dropped(inputs, tree, plan);
  // rulesync refuses a skill folder without its SKILL.md: a dropped one stays while its folder keeps
  // another file.
  for (const path of going) {
    if (!path.endsWith("/SKILL.md")) continue;
    const folder = dirname(path);
    const rest = filesUnder(inputs.root, folder).filter((rel) => !going.has(`${folder}/${rel}`));
    if (rest.length > 0) {
      going.delete(path);
      plan.kept.push(path);
    }
  }
  for (const path of going) {
    tree.delete(path);
    plan.removed.push(path);
  }
  return plan;
}
