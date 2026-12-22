// Global setup for the `core` and `commands` projects: hands every worker the repository's own
// rulesync, which `cli()` (./in-process.ts) gives each command as the copy found when the project
// holds none (`withRulesync`), so no test needs a rulesync installed in its project or on the machine.
import { fileURLToPath } from "node:url";
import type { TestProject } from "vite-plus/test/node";
import rulesyncPkg from "../../node_modules/rulesync/package.json" with { type: "json" };
import type { RulesyncCopy } from "../../src/engines/rulesync/rulesync-start.ts";

// `vite-plus/test` re-exports Vitest, so the augmentation targets the module that declares it. Unset
// in projects that do not load this global setup (`e2e`).
declare module "vitest" {
  export interface ProvidedContext {
    rulesync?: RulesyncCopy;
  }
}

// The repository's rulesync, its bin started with this Node.
const ENTRY = fileURLToPath(
  new URL(`../../node_modules/rulesync/${rulesyncPkg.bin.rulesync}`, import.meta.url),
);

export default function setup(project: Readonly<Pick<TestProject, "provide">>): void {
  const copy: RulesyncCopy = {
    version: rulesyncPkg.version,
    file: process.execPath,
    prefix: [ENTRY],
  };
  project.provide("rulesync", copy);
}
