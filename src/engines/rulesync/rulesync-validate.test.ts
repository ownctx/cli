// rulesync's formats checked: the
// render goes through a dry-run generate of the project's rulesync in a temporary folder, its error
// naming the template file the refused source came from.
import { describe, expect, it } from "vite-plus/test";
import { createFixture } from "fs-fixture";
import { checkGenerate } from "./rulesync-validate.ts";
import { type Rulesync, RulesyncError } from "./rulesync-run.ts";
import { fakeBin } from "../../../test/helpers/bin.ts";
import { repositoryRulesync } from "../../../test/helpers/repository-rulesync.ts";
import { DataError } from "../../core/schemas/schema-validate.ts";
import { TESTED_MAJOR } from "../../../test/helpers/project.ts";

// rulesync's exact version in a message, of the tested major.
const VERSION = String.raw`rulesync ${String(TESTED_MAJOR)}\.\d+\.\d+`;

const TARGETS = ["claudecode", "cursor"];
const FEATURES = ["rules", "commands", "checks", "mcp", "permissions", "hooks"];

const rule = {
  path: ".rulesync/rules/a.md",
  content: '---\ntargets: ["*"]\ndescription: "a"\n---\nA.\n',
  label: "files/rules/a.md",
};
const command = (front: string) => ({
  path: ".rulesync/commands/ol-ship.md",
  content: `---\n${front}\n---\nShip.\n`,
  label: "files/commands/{{prefix}}-ship.md",
});
const permissions = (action: string) => ({
  path: ".rulesync/permissions.jsonc",
  content: JSON.stringify({ permission: { bash: { "git status": action } } }),
  label: "files/permissions.jsonc",
});
const check = {
  path: ".rulesync/checks/review.md",
  content: '---\ntargets: ["*"]\ndescription: "Review"\nseverity: high\n---\nCheck.\n',
  label: "files/checks/review.md",
};

describe("rulesync's own validation of a render", () => {
  it("passes a render in rulesync's formats, checks for a target without them included", async () => {
    const rulesync = await repositoryRulesync();
    const sources = [rule, command("description: ship"), permissions("allow"), check];
    await expect(checkGenerate(sources, TARGETS, FEATURES, rulesync)).resolves.toBeUndefined();
  }, 60_000);

  it("refuses a front matter rulesync refuses, with rulesync's output as it is", async () => {
    const rulesync = await repositoryRulesync();
    const run = checkGenerate([rule, command("description: [1]")], TARGETS, FEATURES, rulesync);
    await expect(run).rejects.toThrow(DataError);
    await expect(run).rejects.toThrow(
      new RegExp(
        String.raw`^the render: ${VERSION} refuses it: .*exited with 1:\n[\s\S]*ol-ship\.md`,
        "u",
      ),
    );
  }, 60_000);

  it("refuses a root file rulesync refuses, with rulesync's output as it is", async () => {
    const rulesync = await repositoryRulesync();
    const run = checkGenerate([rule, permissions("maybe")], TARGETS, FEATURES, rulesync);
    await expect(run).rejects.toThrow(
      new RegExp(
        String.raw`^the render: ${VERSION} refuses it: .*exited with 1:\n[\s\S]*\.rulesync/permissions\.jsonc`,
        "u",
      ),
    );
  }, 60_000);
});

// Only rulesync's exit is its refusal of the render; a copy that did not run, or was stopped, is
// rulesync's failure, as it is.
// A copy that runs `file` with `prefix`: the tests' seam, whose version is the tested major's.
const copy = (file: string, prefix: readonly string[]): Rulesync => ({
  version: `${String(TESTED_MAJOR)}.0.0`,
  file,
  prefix,
  env: {},
  said: "",
  origin: "seam",
});

describe("a rulesync that does not run to its exit", () => {
  it("is rethrown unchanged when the copy is missing", async () => {
    await using bin = await createFixture({});
    const run = checkGenerate([rule], TARGETS, FEATURES, copy(bin.getPath("none"), []));
    await expect(run).rejects.toThrow(RulesyncError);
    await expect(run).rejects.not.toThrow(DataError);
  });

  it("is rethrown unchanged when the copy is killed", async () => {
    await using bin = await createFixture({});
    const fake = await fakeBin(bin.path, "rs", "process.kill(process.pid, 'SIGKILL');\n");
    const run = checkGenerate([rule], TARGETS, FEATURES, copy(process.execPath, [`${fake}.mjs`]));
    await expect(run).rejects.toThrow(RulesyncError);
    await expect(run).rejects.not.toThrow(DataError);
  });
});
