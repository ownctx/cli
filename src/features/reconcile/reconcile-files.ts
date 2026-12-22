// Plans per-file reconciliation (`reconcile-plan.ts`) with entry-level shared config mergers
// (`reconcile-entries.ts`) and Rulesync source/config hooks (`rulesync-reconcile-sources.ts`),
// shared by install, upgrade, and module add/remove.
import type { Tree } from "../../core/tree.ts";
import { entryMergeOf } from "./reconcile-entries.ts";
import { type Plan, reconcile } from "./reconcile-plan.ts";
import type { Renders } from "./reconcile-renders.ts";
import type { Rulesync } from "../rulesync/rulesync-install.ts";
import { carryConfig, carrySources, droppedIn } from "../rulesync/rulesync-reconcile-sources.ts";

/**
 * Records in `tree` what the move from the base render to the next writes and deletes, each file as
 * the reconcile carries it, and returns the plan; add and remove call it for the core files whose render
 * the module changes.
 */
export function planFiles(root: string, renders: Renders, tree: Tree): Promise<Plan> {
  const { base, next, versions, ours, keep } = renders;
  const sides = {
    ...(ours === undefined ? {} : { ours }),
    ...(keep === undefined ? {} : { keep }),
  };
  const entries = entryMergeOf(
    renders.answers,
    renders.templateDir,
    renders.shapes,
    renders.otherBases,
  );
  return reconcile({ root, base, next, versions, entries, ...sides }, tree);
}

/**
 * Records in `tree` what upgrade writes and deletes, and returns what it merged, staged, kept, and
 * left deleted, and the `.rulesync/` sources it removes (their copies are the caller's); in mode rulesync,
 * once `rulesync` accepts the next render's sources, rulesync.jsonc with the features of the sources left
 * (rulesync-reconcile-sources.ts).
 */
export async function planUpgrade(options: {
  readonly root: string;
  readonly renders: Renders;
  readonly tree: Tree;
  readonly rulesync: Rulesync | null;
  readonly targetsOverride?: readonly string[] | undefined;
}): Promise<Plan> {
  const { root, renders, tree, rulesync, targetsOverride } = options;
  if (renders.answers.mode === "native" || rulesync === null) return planFiles(root, renders, tree);
  const render = await carrySources({
    tree,
    answers: renders.answers,
    rulesync,
    templateDir: renders.templateDir,
    importTarget: renders.importTarget,
    scope: renders.scope,
    targetsOverride,
  });
  const plan = await planFiles(root, renders, tree);
  carryConfig({
    tree,
    answers: renders.answers,
    render,
    dropped: droppedIn(root, tree, renders),
    global: renders.scope === "user",
  });
  return plan;
}
