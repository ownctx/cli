// Whether a template fits the project's harnesses: a rulesync template renders for every harness as is, a harness's own template as is for that
// harness, and for another by conversion through rulesync.
import { RULESYNC_FORMAT } from "../../core/harnesses.ts";

/** How a template written in `format` fits `harnesses`: as is, by conversion, or unknown with none. */
export function fitOf(format: string, harnesses: readonly string[]): string | undefined {
  if (harnesses.length === 0) return undefined;
  if (format === RULESYNC_FORMAT || harnesses.every((harness) => harness === format))
    return "as is";
  return "by conversion";
}
