// node scripts/docs.ts [--check]: generates `docs/reference.md`, `docs/templates/manifest.md`,
// and `src/core/rulesync-targets.generated.ts` from CLI/schema/rulesync sources.
// With `--check`, validates every generated file without writing and exits 1 on drift.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { program } from "../src/commands/program.ts";
import { PACKAGE_ROOT } from "../src/core/package-root.ts";
import { listed } from "../src/core/text.ts";
import { readOrUndefined } from "./docs-files.ts";
import { type Docs, generate } from "./docs-generate.ts";
import { stale } from "./docs-stale.ts";
import { RULESYNC_TARGETS_FILE, rulesyncTargetsTable } from "./rulesync-tables.ts";

function run(check: boolean): number {
  let docs: Docs;
  try {
    docs = {
      ...generate(program()),
      [RULESYNC_TARGETS_FILE]: rulesyncTargetsTable(),
    };
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  if (!check) {
    for (const [file, text] of Object.entries(docs)) {
      mkdirSync(dirname(join(PACKAGE_ROOT, file)), { recursive: true });
      writeFileSync(join(PACKAGE_ROOT, file), text);
    }
    console.log(`${listed(Object.keys(docs))} written`);
    return 0;
  }
  const entries = stale(docs, readOrUndefined);
  const differs = Object.entries(docs).filter(([file, text]) => readOrUndefined(file) !== text);
  if (differs.length === 0) {
    console.log(`${listed(Object.keys(docs))} are up to date`);
    return 0;
  }
  console.error(
    `${listed(differs.map(([file]) => file))} stale; run npm run docs:write\n${(entries.length === 0 ? ["line order or blank lines"] : entries).map((entry) => `  - ${entry}`).join("\n")}`,
  );
  return 1;
}

if (import.meta.main) process.exitCode = run(process.argv.includes("--check"));
