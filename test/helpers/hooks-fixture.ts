// The pinned fixture template's hooks.jsonc rendered for a host named `acme` selecting every hooked harness.
import type { Answers } from "../../src/core/schemas/record-schema.ts";
import { renderedFixture } from "./rendered-fixture.ts";

export const HOOKED: Answers = {
  mode: "rulesync",
  channel: "repo",
  harnesses: ["claudecode", "codexcli", "antigravity-cli"],
  modules: ["hooks"],
  generated: "ignore",
  variables: {
    prefix: "acme",
    changesFolder: "docs/changes",
    runFolder: ".acme",
    contextBudget: "150",
  },
};

/** hooks.jsonc as the fixture template renders it for `answers` (HOOKED by default), the script under `.rulesync/skills`. */
export const sourceHooks = (answers: Answers = HOOKED): string =>
  renderedFixture(answers)(".rulesync/hooks.jsonc");
