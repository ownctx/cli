// What a test's code creates in a folder, seen as it happens: an entry removed since still counts.
import { watch } from "node:fs";
import { basename } from "node:path";
import { setTimeout } from "node:timers/promises";

/**
 * Each name `fs.watch` reports in `folder` while `during` runs, then 200 ms more. macOS (FSEvents)
 * also reports the watched folder by its own name, just after it was created: that one name is left
 * out, so an entry named like the folder itself goes unseen.
 */
export async function namesIn(folder: string, during: () => Promise<unknown>): Promise<string[]> {
  const own = basename(folder);
  const names: string[] = [];
  const watcher = watch(folder, (_event, name) => {
    if (name !== own) names.push(String(name));
  });
  try {
    await during();
  } finally {
    await setTimeout(200);
    watcher.close();
  }
  return names;
}
