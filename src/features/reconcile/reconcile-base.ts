// Loads a template's verified merge base from `.ownctx/bases/<id>.json`; warns and falls back to
// an empty base when missing, invalid, or hash-mismatched so every difference stages as a conflict
// rather than silently overwriting project edits.
import type { Output } from "../../core/output.ts";
import { readVerifiedBase } from "../../core/record.ts";

/**
 * Reads and SHA-256-verifies `.ownctx/bases/<templateId>.json` against `recorded`, warning on
 * `out.warn` and falling back to an empty base when missing, invalid, or hash-mismatched.
 */
export function readTemplateBase(
  root: string,
  templateId: string,
  recorded: string | undefined,
  out: Pick<Output, "warn">,
): ReadonlyMap<string, string> {
  return readVerifiedBase(root, templateId, recorded, {
    onWarn: (message) => {
      out.warn([message]);
    },
  }).files;
}
