// Rulesync layout resolution for template trust checks (`templates-trust-render.ts`).
import type { Answers } from "../../core/schemas/record-schema.ts";
import type { Layout } from "../../engines/engine.ts";
import { layoutFrom, nativeLayout } from "../../engines/rulesync/rulesync-layout.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";

/**
 * Mode native's layout of its one harness, derived at runtime from `rulesync` (falling back to the
 * generic layout when `rulesync` is unavailable); null in mode rulesync.
 */
export async function rulesyncTrustLayout(
  answers: Answers,
  rulesync: Rulesync | null,
): Promise<Layout | null> {
  if (answers.mode !== "native") return null;
  if (rulesync === null) return layoutFrom(null);
  return nativeLayout(answers.harnesses[0] ?? "", rulesync);
}
