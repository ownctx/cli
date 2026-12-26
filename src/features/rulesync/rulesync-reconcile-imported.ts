// rulesync's import of a target's files into `.rulesync/` sources for a switch to mode rulesync
// (rulesync-reconcile-convert.ts).
import { join } from "node:path";
import { writeFiles } from "../../core/files.ts";
import { withTemp } from "../../core/temp.ts";
import type { Rulesync } from "../../engines/rulesync/rulesync-run.ts";
import { importIn } from "../import/import-run.ts";
import { detectedSources } from "../import/import-sources.ts";

/**
 * The sources rulesync imports from the target's files of the project at `from.root`, or of
 * `from.files` written into a temporary root (`hooks`, the harness's hooks file, left out: ownctx
 * merges it).
 */
export function importedSources(
  rulesync: Rulesync,
  target: string,
  from: { readonly root?: string; readonly files?: ReadonlyMap<string, string> },
  hooks: string | null,
): Promise<Map<string, string>> {
  return withTemp("convert", async (dir) => {
    const root = from.root ?? join(dir, "root");
    if (from.files !== undefined) await writeFiles(root, from.files);
    const sources = await detectedSources(root, target, rulesync);
    const paths = sources.paths.filter((path) => path !== hooks);
    if (paths.length === 0) return new Map();
    const copy = { paths, roots: sources.roots.filter((path) => paths.includes(path)) };
    const imported = await importIn(rulesync, { root, dir: join(dir, "import") }, copy, target);
    return new Map(imported.files);
  });
}
