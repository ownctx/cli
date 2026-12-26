// Dry-run validation of rendered `.rulesync/` sources through the project's rulesync binary.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { writeFiles } from "../../core/files.ts";
import { checkSourcePaths } from "./rulesync-native.ts";
import { type Rulesync, RulesyncError, runRulesync } from "./rulesync-run.ts";
import { DataError } from "../../core/schemas/schema-validate.ts";
import { withTemp } from "../../core/temp.ts";

interface RenderedSource {
  readonly path: string;
  readonly content: string;
}

/**
 * Refuses `sources` (paths under `.rulesync/`) where rulesync's own validation does: a dry-run
 * generate for `targets` with `features` in a temporary folder, with rulesync's output as it is; its
 * warnings are not read, since they are prose. Nothing is written outside that folder.
 */
export async function checkGenerate(
  sources: readonly RenderedSource[],
  targets: readonly string[],
  features: readonly string[],
  rulesync: Rulesync,
): Promise<void> {
  checkSourcePaths(sources.map((source) => source.path));
  await withTemp("check", async (folder) => {
    await writeFiles(
      folder,
      sources.map((source) => [source.path, source.content] as const),
    );
    const config = { targets, features };
    await writeFile(join(folder, "rulesync.jsonc"), `${JSON.stringify(config)}\n`);
    try {
      await runRulesync(rulesync, ["generate", "--dry-run", "--json"], {
        cwd: folder,
      });
    } catch (error) {
      // rulesync's output as it is: its message is not parsed to name a source.
      // Only an exit is rulesync's refusal; a timeout or a copy that did not start stays as it is.
      if (!(error instanceof RulesyncError) || error.reason !== "exit") throw error;
      throw new DataError(`the render: rulesync ${rulesync.version} refuses it: ${error.message}`, {
        cause: error,
      });
    }
  });
}
