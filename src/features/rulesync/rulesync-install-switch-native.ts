// Plans a switch from mode rulesync to mode native: runs plan refusals, reconciles retired
// `.rulesync/` and `rulesync.jsonc` files, and cleans up ignore lines and stale hooks locks.
import { renderNextFiles } from "../reconcile/reconcile-next.ts";
import type { HarnessInstallInput } from "./rulesync-install-harness-files.ts";
import { planInstall } from "../install/install-reconcile.ts";
import type { InstallRunContext } from "../install/install-types.ts";
import { checkToNative, finishToNative, keepSources } from "./rulesync-install-to-native.ts";
import type { Output } from "../../core/output.ts";

/**
 * Plans a switch from mode rulesync to mode native: runs plan refusals, deletes `.rulesync/` and
 * `rulesync.jsonc` through the reconcile unless kept, then removes rulesync's ignore lines and
 * stale hooks lock (`rulesync-install-to-native.ts`).
 */
export async function switchPlan(
  init: HarnessInstallInput & Pick<InstallRunContext, "switching">,
  out: Output,
) {
  const { root, tree, flags, state, records, templateId } = init;
  const otherRulesyncRemain =
    records?.templates.some(
      (entry) => entry.id !== templateId && entry.record.mode === "rulesync",
    ) ?? false;
  // The template's sources for the recorded answers, in mode rulesync; a harness template's imported.
  const recorded =
    state === null
      ? []
      : (
          await renderNextFiles(state.answers, init.rulesync, {
            templateDir: init.templateDir,
            importTarget: init.importTarget ?? state.importTarget,
          })
        ).doc.files;
  const rendered = new Map(recorded.map((file) => [file.path, file.content]));
  const c = { root, tree, flags, rendered, otherRulesyncRemain };
  const check = checkToNative(c, out);
  const keep = keepSources(flags, otherRulesyncRemain);
  const planned = await planInstall(
    { ...init, keep, checkPlan: (_plan, _tree, sides) => check(sides) },
    out,
  );
  return finishToNative(c, planned, planned.hooks ?? null, out);
}
