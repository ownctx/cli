// remove's check of init's plan: tested here once, on the files a module's removal can meet; remove's
// own test shows only that it passes this check.
import { mkdir } from "node:fs/promises";
import { createFixture, type FsFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import type { Answers } from "../../core/schemas/record-schema.ts";
import { openTree } from "../../core/tree.ts";
import type { Plan } from "../reconcile/reconcile-plan.ts";
import type { Renders } from "../reconcile/reconcile-renders.ts";
import { checkRemoved } from "./install-module-remove-check.ts";

const ANSWERS: Answers = {
  mode: "rulesync",
  channel: "repo",
  harnesses: ["claudecode"],
  modules: ["decisions"],
  generated: "ignore",
  variables: { prefix: "ol" },
};
const FOLDER = ".rulesync/skills/ol-decisions";
const SKILL = `${FOLDER}/SKILL.md`;
const README = `${FOLDER}/templates/README.md`;
const WRITTEN = "# Decisions\n";

// The base holds the module's skill, the next render drops it: what remove's plan meets.
const sides = (next: ReadonlyMap<string, string> = new Map()): Renders => ({
  base: new Map([
    [SKILL, WRITTEN],
    [README, WRITTEN],
  ]),
  next,
  versions: { from: "0.1.0", to: "0.1.0" },
  hooks: null,
  answers: ANSWERS,
  templateDir: "/template",
});
const planOf = (kept: readonly string[]): Plan => ({
  merged: [],
  conflicts: [],
  kept: [...kept],
  deleted: [],
  removed: [],
});

// Runs the check of `force` over a plan keeping `kept`; the refusal, or the plan and the deletions it left.
async function check(
  project: FsFixture,
  kept: readonly string[],
  force: boolean,
  next?: ReadonlyMap<string, string>,
) {
  const tree = await openTree(project.path);
  const plan = planOf(kept);
  try {
    await checkRemoved(project.path, "decisions", force)(plan, tree, sides(next));
  } catch (error) {
    return { refusal: error, plan, changes: tree.listChanges() };
  }
  return { refusal: null, plan, changes: tree.listChanges() };
}

const written = { [SKILL]: WRITTEN, [README]: WRITTEN };

describe("remove's check of a module file", () => {
  it("refuses a kept file the project edited, naming it and not the unedited one beside it", async () => {
    await using project = await createFixture({ ...written, [README]: `${WRITTEN}Ours.\n` });
    const { refusal, changes } = await check(project, [SKILL, README], false);
    expect(refusal).toMatchObject({ code: "EDITED_FILES", exitCode: 1 });
    expect(refusal).toHaveProperty(
      "message",
      expect.stringContaining(`decisions's files ${README} were edited since ownctx wrote them`),
    );
    expect(refusal).not.toHaveProperty("message", expect.stringContaining(SKILL));
    expect(changes).toEqual([]);
  });

  it("deletes the edited file under --force, moving it to the removed files", async () => {
    await using project = await createFixture({ ...written, [README]: `${WRITTEN}Ours.\n` });
    const { refusal, plan, changes } = await check(project, [README], true);
    expect(refusal).toBeNull();
    expect(plan).toMatchObject({ kept: [], removed: [README] });
    expect(changes).toEqual([{ kind: "delete", path: README }]);
  });

  it("deletes a kept file the project left as written, without --force", async () => {
    await using project = await createFixture(written);
    const { refusal, plan, changes } = await check(project, [README], false);
    expect(refusal).toBeNull();
    expect(plan).toMatchObject({ kept: [], removed: [README] });
    expect(changes).toEqual([{ kind: "delete", path: README }]);
  });
});

// Each kind of entry a deleted skill folder can hold that ownctx did not write.
const shapes: [string, string, (project: FsFixture) => Promise<void>][] = [
  ["a file", `${FOLDER}/notes.md`, (p) => p.writeFile(`${FOLDER}/notes.md`, "ours\n")],
  [
    "a file in a subfolder",
    `${FOLDER}/scripts/run.mjs`,
    async (p) => {
      await mkdir(p.getPath(`${FOLDER}/scripts`));
      await p.writeFile(`${FOLDER}/scripts/run.mjs`, "ours\n");
    },
  ],
];

describe("remove's check of a skill folder it deletes", () => {
  it.each(shapes)(
    "refuses %s the project added without --force, and deletes it with --force",
    async (_kind, path, add) => {
      await using project = await createFixture(written);
      await add(project);
      const denied = await check(project, [], false);
      expect(denied.refusal).toMatchObject({ code: "EDITED_FILES" });
      expect(denied.refusal).toHaveProperty(
        "message",
        expect.stringContaining(
          `decisions's skill folders hold ${path}, which ownctx did not write`,
        ),
      );
      expect(denied.changes).toEqual([]);

      const warnings: string[] = [];
      const tree = await openTree(project.path);
      const plan = planOf([]);
      await checkRemoved(project.path, "decisions", true, (message) => {
        warnings.push(message);
      })(plan, tree, sides());
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain(path);
      expect(plan.removed).toContain(path);
      expect(tree.listChanges()).toEqual([{ kind: "delete", path }]);
    },
  );

  it("lets a file of the project stay in a skill folder the next render keeps", async () => {
    await using project = await createFixture({ ...written, [`${FOLDER}/notes.md`]: "ours\n" });
    const { refusal, plan } = await check(project, [], false, new Map([[SKILL, WRITTEN]]));
    expect(refusal).toBeNull();
    expect(plan.removed).toEqual([]);
  });
});
