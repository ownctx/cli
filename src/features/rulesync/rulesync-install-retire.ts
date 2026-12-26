// Computes dropped harnesses and features to retire via `rulesync generate --retire-targets` on
// a rulesync-mode re-run (skipped when no feature exists, since rulesync refuses empty retirement).
import { filesUnder } from "../../core/files.ts";
import { ignoresGenerated } from "../../core/schemas/record-schema.ts";
import { shippedFeatures, SOURCES } from "../../engines/rulesync/rulesync-kinds.ts";
import type { RetiredTargets } from "./rulesync-plan.ts";
import type { InstallPlan, InstallRunContext } from "../install/install-types.ts";

/**
 * What rulesync retires after the write, undefined for nothing (skipped in user scope and in
 * `rulesync` + `ignore` mode, where unmodified-only `copiesOf` cleans dropped local targets).
 */
export function retiredOf(
  init: Pick<InstallRunContext, "root" | "state" | "answers" | "scope">,
  planned: Pick<InstallPlan, "base" | "next">,
): RetiredTargets | undefined {
  if (init.scope === "user") return undefined;
  const { state, answers } = init;
  if (state?.answers.mode !== "rulesync" || answers.mode !== "rulesync") return undefined;
  if (ignoresGenerated(answers)) return undefined;
  const kept = answers.harnesses;
  const targets = state.answers.harnesses.filter((target) => !kept.includes(target));
  if (targets.length === 0) return undefined;
  const based = shippedFeatures([...planned.base.keys()]);
  const own = filesUnder(init.root, SOURCES.slice(0, -1)).map((rel) => `${SOURCES}${rel}`);
  const features = based.length > 0 ? based : shippedFeatures([...planned.next.keys(), ...own]);
  return features.length === 0 ? undefined : { targets, features };
}
