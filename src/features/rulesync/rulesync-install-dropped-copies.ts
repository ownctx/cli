// The generated copies of the sources (or dropped local targets) init's re-run drops: rulesync
// deletes no file it no longer writes, so unmodified copies generated from them are listed for
// the caller to delete.
import { ignoresGenerated, type TemplateRecordView } from "../../core/schemas/record-schema.ts";
import type { Tree } from "../../core/tree.ts";
import type { Config } from "../../engines/rulesync/rulesync-config.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import type { InstallPlan } from "../install/install-types.ts";
import { copiesOf, droppedTargetCopies } from "./rulesync-reconcile-copies.ts";
import { effectiveTargetsFor } from "./rulesync-reconcile-sources.ts";

/**
 * The generated copies of the sources `planned` removes (and, in `rulesync` + `ignore` mode, any
 * local targets dropped between the previous local config and `activeTargets`), deleted by the
 * caller once the review passed, since git may ignore them.
 */
export async function droppedCopies(
  root: string,
  planned: Pick<InstallPlan, "plan" | "base" | "next">,
  recorded: {
    readonly state: TemplateRecordView;
    readonly existing: Config;
    readonly rulesync: Rulesync;
    /** Where a shared file that differs loses the dropped sources' entries (`copiesOf`). */
    readonly tree: Pick<Tree, "read" | "write">;
    /** Active targets for this run (used to clean dropped local targets in `ignore` mode). */
    readonly activeTargets?: readonly string[] | undefined;
    /** Verified bases of other installed templates protecting shared JSON entries. */
    readonly otherBases?: readonly ReadonlyMap<string, string>[] | undefined;
  },
): Promise<string[]> {
  const isIgnore = ignoresGenerated(recorded.state.answers);
  const previousTargets = effectiveTargetsFor(recorded.tree, recorded.state.answers, {
    existing: recorded.existing,
  });
  const fromRemoved = (
    await copiesOf({
      root,
      removed: planned.plan.removed,
      base: planned.base,
      targets: previousTargets,
      rulesync: recorded.rulesync,
      tree: recorded.tree,
      remaining: new Set(planned.next.keys()),
      otherBases: recorded.otherBases,
    })
  ).deleted;
  if (!isIgnore || recorded.activeTargets === undefined) return fromRemoved;
  const active = recorded.activeTargets;
  const droppedTargets = previousTargets.filter((target) => !active.includes(target));
  if (droppedTargets.length === 0) return fromRemoved;
  const fromTargets = (
    await droppedTargetCopies({
      root,
      droppedTargets,
      nextTargets: active,
      rulesync: recorded.rulesync,
      tree: recorded.tree,
    })
  ).deleted;
  return [...new Set([...fromRemoved, ...fromTargets])];
}
