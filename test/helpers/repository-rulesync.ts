// The repository's own rulesync, a devDependency, for the tests that run a dry-run generate of a render.
import { fileURLToPath } from "node:url";
import { findRulesync, type Rulesync } from "../../src/engines/rulesync/rulesync-run.ts";

const REPOSITORY = fileURLToPath(new URL("../../", import.meta.url));

/** The rulesync of this repository's `node_modules`, found as the project's copy. */
export async function repositoryRulesync(): Promise<Rulesync> {
  const found = await findRulesync(REPOSITORY);
  if (found.origin === null) throw new Error(`no rulesync in ${REPOSITORY}node_modules`);
  return found;
}
