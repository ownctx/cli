// Mode native generation: runs `rulesync generate --json` in a temp folder and reads the plan's
// written files back.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { writeFiles } from "../../core/files.ts";
import { withTemp } from "../../core/temp.ts";
import { generationFeatures } from "./rulesync-config.ts";
import { SOURCES } from "./rulesync-kinds.ts";
import { planWrites } from "./rulesync-paths.ts";
import { type Rulesync, runRulesync } from "./rulesync-run.ts";

/** Refuses a path that is no `.rulesync/` source, or climbs out of the folder. */
export const checkSourcePaths = (paths: readonly string[]): void => {
  for (const path of paths)
    if (!path.startsWith(SOURCES) || path.split("/").includes(".."))
      throw new Error(`not a rulesync source path: ${path}`);
};

/** What a generate wrote, by path, and the paths each feature wrote. */
export interface Generation {
  readonly files: ReadonlyMap<string, string>;
  readonly written: ReadonlyMap<string, readonly string[]>;
}

function writtenByFeature(stdout: string): Omit<Generation, "files"> {
  const written = new Map<string, string[]>();
  for (const { feature, path } of planWrites(stdout, "rulesync generate --json")) {
    const paths = written.get(feature) ?? [];
    if (!paths.includes(path)) paths.push(path);
    written.set(feature, paths);
  }
  return { written };
}

const INPUT = "input";
const OUTPUT = "output";

/**
 * The files `rulesync generate` writes for `targets` from `sources` alone (paths under `.rulesync/`,
 * relative to the project), by path, with their contents, and the paths of each feature:
 * generated into an empty output root of a temporary folder, for `features` (rules, skills, subagents,
 * commands, and hooks by default).
 */
export function runNativeGenerate(
  sources: Readonly<Record<string, string>>,
  targets: readonly string[],
  rulesync: Rulesync,
  features: readonly string[] = generationFeatures([]),
): Promise<Generation> {
  const entries = Object.entries(sources);
  checkSourcePaths(entries.map(([path]) => path));
  return withTemp("generated", async (folder) => {
    const input = join(folder, INPUT);
    await writeFiles(
      input,
      entries.map(([path, text]) => [path.slice(SOURCES.length), text] as const),
    );
    // deriveSubprojectPathFromGlobs: a rule scoped to a folder lands there, as in the project.
    const config = { targets, features, global: false, deriveSubprojectPathFromGlobs: true };
    await writeFile(join(folder, "rulesync.jsonc"), `${JSON.stringify(config)}\n`);
    const args = ["generate", "-c", "rulesync.jsonc", "--input-roots", INPUT];
    const stdout = await runRulesync(rulesync, [...args, "--output-roots", OUTPUT, "--json"], {
      cwd: folder,
    }).then((run) => run.stdout);
    const plan = writtenByFeature(stdout);
    const paths = [...new Set([...plan.written.values()].flat())];
    const contents = await Promise.all(
      paths.map(
        async (path) => [path, await readFile(join(folder, OUTPUT, path), "utf8")] as const,
      ),
    );
    return { ...plan, files: new Map(contents) };
  });
}

/** The files of `runNativeGenerate` for `sources`, without the paths by feature. */
export async function generateFileMap(
  sources: Readonly<Record<string, string>>,
  targets: readonly string[],
  rulesync: Rulesync,
  features?: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  return (await runNativeGenerate(sources, targets, rulesync, features)).files;
}
