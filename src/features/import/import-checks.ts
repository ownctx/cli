// Pre-write import checks: round-trip front-matter loss warnings, existing `.rulesync/`
// conflicts, and project files `rulesync generate` would overwrite without a `.rulesync/` copy.
import { join } from "node:path";
import { CliError } from "../../core/output.ts";
import { generateFileMap } from "../../engines/rulesync/rulesync-native.ts";
import { lf } from "../../core/text.ts";
import type { Tree } from "../../core/tree.ts";
import { AGAIN, type CollectedImport, type ImportInput } from "./import-collect.ts";
import { lostKeys } from "./import-plan.ts";
import { isFile } from "./import-run.ts";

/**
 * A rule `rulesync generate` does not write back with every value (a Claude Code rule's
 * `description:`) warns, as mode native's round trip does; `back` is the selected harnesses'
 * generate, and a detected target no harness selects is generated for its own rules.
 */
export async function checkRoundTrip(
  c: CollectedImport,
  input: ImportInput,
  back: ReadonlyMap<string, string>,
): Promise<void> {
  const others = [...new Set([...c.rules.values()].map((rule) => rule.target))].filter(
    (target) => !input.targets.includes(target),
  );
  const own =
    others.length === 0
      ? new Map<string, string>()
      : await generateFileMap(Object.fromEntries(c.files), others, input.rulesync);
  for (const [path, { text }] of c.rules) {
    const after = back.get(path) ?? own.get(path);
    const lost = after === undefined ? [] : lostKeys(text, after);
    if (lost.length > 0)
      input.onWarn?.(
        `Warning: ${path}: rulesync imports and generates it back without its ${lost.join(", ")} value.`,
      );
  }
}

/**
 * A file the project already has under .rulesync/ is kept when it is the same, refused when not
 * unless `--force`; a project file `rulesync generate` would write over (`written`) with no copy in
 * .rulesync/ is refused unless `--force`. Returns, for each of `written`, whether the project has
 * it as a file.
 */
export async function checkWrites(
  tree: Tree,
  c: CollectedImport,
  written: readonly string[],
  input: ImportInput,
): Promise<boolean[]> {
  for (const [path, content] of c.files) {
    if (input.ours?.has(path) === true) {
      c.files.delete(path);
      continue;
    }
    const current = tree.read(path);
    if (current === null) continue;
    if (lf(current) !== content) {
      if (input.force === true) {
        input.onWarn?.(
          `Warning: ${path} already exists with other content than the import of the project's agent files; overwriting it because --force was passed.`,
        );
        continue;
      }
      throw new CliError(
        "IMPORT_EXISTS",
        `${path} already exists with other content than the import of the project's agent files; move it or pass --force, ${AGAIN}`,
      );
    }
    c.files.delete(path);
  }
  const onDisk = await Promise.all(written.map((p) => isFile(join(input.root, p))));
  const clashes = written.filter((p, i) => onDisk[i] === true && !c.imported.has(p));
  if (clashes.length > 0) {
    if (input.force === true) {
      input.onWarn?.(
        `Warning: rulesync generate will write over ${clashes.join(", ")}, the project's own with no copy in .rulesync/; continuing because --force was passed.`,
      );
    } else {
      throw new CliError(
        "IMPORT_CLASH",
        `rulesync generate would write over ${clashes.join(", ")}, the project's own with no copy in .rulesync/, from an imported file of the same name; rename or move one of them, or pass --force, ${AGAIN}`,
      );
    }
  }
  return onDisk;
}
