// The merge base an earlier write stored in a project, for the upgrade tests: `.ownctx/bases/<id>.json`
// holding the template's side of that write, and the SHA-256 of its canonical content (keys sorted,
// no whitespace) in the multi-template record entry. Imports nothing from `src/` so tests verify the on-disk format.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as v from "valibot";

export const BASE = ".ownctx/bases/fixture.json";
const RECORD = ".ownctx/record.json";
const Table = v.record(v.string(), v.unknown());
const TemplatesTable = v.looseObject({
  templates: v.record(v.string(), Table),
});

const byKey = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]): number =>
  a < b ? -1 : 1;

const baseObject = (files: ReadonlyMap<string, string>) => ({
  files: Object.fromEntries([...files].toSorted(byKey)),
});

/** Path to the per-template merge base file in `.ownctx/bases/<id>.json`. */
export const basePathFor = (id: string): string => `.ownctx/bases/${id}.json`;

/** The SHA-256 the record holds of the base holding `files`. */
export const hashOf = (files: ReadonlyMap<string, string>): string =>
  createHash("sha256")
    .update(JSON.stringify(baseObject(files)))
    .digest("hex");

/** Stores `files` as the merge base of template `id` in `root`, updating its hash in `.ownctx/record.json`. */
export async function storeBase(
  root: string,
  files: ReadonlyMap<string, string>,
  id = "fixture",
): Promise<void> {
  await mkdir(join(root, ".ownctx", "bases"), { recursive: true });
  const base = baseObject(files);
  await writeFile(
    join(root, ".ownctx", "bases", `${id}.json`),
    `${JSON.stringify(base, null, 2)}\n`,
  );
  const record = v.parse(TemplatesTable, JSON.parse(await readFile(join(root, RECORD), "utf8")));
  const entry = record.templates[id];
  if (entry === undefined) throw new Error(`storeBase: template "${id}" not found in ${RECORD}`);
  const hashed = {
    ...record,
    templates: {
      ...record.templates,
      [id]: { ...entry, base: hashOf(files) },
    },
  };
  await writeFile(join(root, RECORD), `${JSON.stringify(hashed, null, 2)}\n`);
}
