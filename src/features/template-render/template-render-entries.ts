// Entry-by-entry merging of rulesync root config files (`mcp.jsonc`, `permissions.jsonc`,
// `hooks.jsonc`, `models.jsonc`) using shapes from the rulesync engine and `src/core/entries.ts`.
import { mergeEntries } from "../../core/entries.ts";
import { engineFor } from "../../engines/engines.ts";

// The rulesync engine, read when a root file is asked about, not when this module loads.
const rulesync = () => engineFor("rulesync");
const rootShape = (path: string) => rulesync().shapeOf(path);

/** Whether `path`, relative to the project, is a template's root file whose entries merge. */
export function isRootSource(path: string): boolean {
  const { sources } = rulesync();
  return path.startsWith(sources) && rootShape(path.slice(sources.length)) !== undefined;
}

/**
 * The project's root file `file` (`now`, null when it has none) moved from the template's `base`
 * render of it to its `next` one (null where a render ships none), entry by entry as its shape places
 * them (`mergeEntries`).
 */
export function mergeRootFile(
  file: string,
  now: string | null,
  base: string | null,
  next: string | null,
): string | null {
  if (now === null) return next;
  const { sources } = rulesync();
  const shape = rootShape(file.startsWith(sources) ? file.slice(sources.length) : file);
  if (shape === undefined) throw new Error(`not a root file of a template: ${file}`);
  return mergeEntries({ file, now, base, next, shape });
}
