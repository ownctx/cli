// The task runners: package.json's scripts, the runner files, and the tasks a mise file or a Taskfile
// declares.
import { join } from "node:path";
import { isJsonRecord } from "../../core/jsonc.ts";
import { RUNNERS } from "./detect-lists.ts";
import { have, json, readTable } from "./detect-read.ts";

/** A task file's name and the tasks its parsed contents declare (none for a file that does not parse). */
export interface TaskFile {
  readonly file: string;
  readonly tasks: readonly string[];
}

/** The first of `names` present, with the tasks its parsed contents declare. */
export async function taskFile(
  root: string,
  names: readonly string[],
  read: (text: string) => unknown,
): Promise<TaskFile | null> {
  const [file] = await have(root, names);
  if (file === undefined) return null;
  const tasks = (await readTable(join(root, file), read))?.["tasks"];
  return { file, tasks: isJsonRecord(tasks) ? Object.keys(tasks) : [] };
}

export async function runnersOf(root: string): Promise<string[]> {
  const found = await have(root, RUNNERS);
  const scripts = (await readTable(join(root, "package.json"), json))?.["scripts"];
  const names = isJsonRecord(scripts) ? Object.keys(scripts) : [];
  return names.length === 0 ? found : [`package.json scripts (${names.join(", ")})`, ...found];
}
