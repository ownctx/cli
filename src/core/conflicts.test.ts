// The refusal every writing command reaches while a conflict an earlier run staged remains: tested here
// once; each command's own test shows only that it calls it.
import { existsSync, readFileSync } from "node:fs";
import { symlink } from "node:fs/promises";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import {
  checkNoConflicts,
  clearConflicts,
  type ConflictBatch,
  createConflictBatch,
  stageConflicts,
  stagingDir,
} from "./conflicts.ts";

const FILES = ".ownctx/conflicts/files";

const refusalOf = (root: string): unknown => {
  try {
    checkNoConflicts(root);
  } catch (error) {
    return error;
  }
  return null;
};

describe("a writing command while conflicts are staged", () => {
  it.each([
    ["a staged copy", { [`${FILES}/AGENTS.md`]: "<<<<<<<\n" }, "AGENTS.md"],
    ["a nested staged copy", { [`${FILES}/.rulesync/rules/a.md`]: "x\n" }, ".rulesync/rules/a.md"],
  ])("refuses on %s, naming it and the procedure", async (_kind, files, named) => {
    await using project = await createFixture(files);
    const refusal = refusalOf(project.path);
    expect(refusal).toMatchObject({ code: "PENDING_CONFLICTS" });
    expect(refusal).toHaveProperty("message", expect.stringContaining(named));
    expect(refusal).toHaveProperty(
      "message",
      expect.stringContaining(join(stagingDir(project.path), "PROCEDURE.md")),
    );
  });

  it("warns and proceeds when force is true", async () => {
    await using project = await createFixture({ [`${FILES}/AGENTS.md`]: "<<<<<<<\n" });
    const warnings: string[] = [];
    checkNoConflicts(project.path, {
      force: true,
      onWarn: (message) => {
        warnings.push(message);
      },
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("AGENTS.md");
  });

  it("clearConflicts removes files/ and PROCEDURE.md and removes the empty staging dir", async () => {
    await using project = await createFixture({
      [`${FILES}/AGENTS.md`]: "<<<<<<<\n",
      ".ownctx/conflicts/PROCEDURE.md": "# Procedure\n",
    });
    await clearConflicts(project.path);
    expect(existsSync(join(stagingDir(project.path), "files"))).toBe(false);
    expect(existsSync(join(stagingDir(project.path), "PROCEDURE.md"))).toBe(false);
    expect(existsSync(stagingDir(project.path))).toBe(false);
  });

  it("ignores a dangling symlink left among the staged copies", async () => {
    await using project = await createFixture({ [FILES]: {} });
    await symlink("missing.md", project.getPath(`${FILES}/AGENTS.md`));
    expect(refusalOf(project.path)).toBeNull();
  });

  it.each([
    ["no staging folder", {}],
    [
      "only the procedure, the .gitignore, and empty folders, every copy resolved",
      {
        ".ownctx/conflicts/PROCEDURE.md": "# Conflicts\n",
        ".ownctx/conflicts/.gitignore": "*\n",
        [`${FILES}/.rulesync/rules`]: {},
      },
    ],
  ])("lets it write with %s", async (_kind, files) => {
    await using project = await createFixture(files);
    expect(refusalOf(project.path)).toBeNull();
  });
});

describe("batch conflict staging", () => {
  it("accumulates conflicts from multiple templates into one PROCEDURE.md with template ids and regenerate command", async () => {
    await using project = await createFixture();
    const batch: ConflictBatch = createConflictBatch();

    await stageConflicts(
      project.path,
      [
        {
          path: ".rulesync/rules/a.md",
          content: "<<<<<<< a\n",
          binary: false,
          templateId: "alpha",
        },
      ],
      { generate: "rulesync generate", command: "upgrade", kind: "reconcile", batch },
    );
    await stageConflicts(
      project.path,
      [{ path: "CLAUDE.md", content: "<<<<<<< b\n", binary: false, templateId: "beta" }],
      { generate: null, command: "upgrade", kind: "reconcile", batch },
    );

    const procedure = readFileSync(join(stagingDir(project.path), "PROCEDURE.md"), "utf8");
    expect(procedure).toContain("`.rulesync/rules/a.md` (alpha)");
    expect(procedure).toContain("`CLAUDE.md` (beta)");
    expect(procedure).toContain(".ownctx/bases/<id>.json");
    expect(procedure).toContain("`rulesync generate`");
    expect(readFileSync(join(stagingDir(project.path), "files/.rulesync/rules/a.md"), "utf8")).toBe(
      "<<<<<<< a\n",
    );
    expect(readFileSync(join(stagingDir(project.path), "files/CLAUDE.md"), "utf8")).toBe(
      "<<<<<<< b\n",
    );
  });

  it("accumulates uninstall conflicts into one PROCEDURE.md referencing .ownctx/bases/<id>.json and --discard-edits", async () => {
    await using project = await createFixture();
    const batch = createConflictBatch();

    await stageConflicts(
      project.path,
      [{ path: "a.md", content: "base a\n", binary: false, templateId: "alpha" }],
      { generate: null, command: "uninstall", kind: "uninstall", batch },
    );
    await stageConflicts(
      project.path,
      [{ path: "b.md", content: "base b\n", binary: false, templateId: "beta" }],
      { generate: null, command: "uninstall", kind: "uninstall", batch },
    );

    const procedure = readFileSync(join(stagingDir(project.path), "PROCEDURE.md"), "utf8");
    expect(procedure).toContain("--discard-edits");
    expect(procedure).toContain(".ownctx/bases/<id>.json");
    expect(procedure).toContain("`a.md` (alpha)");
    expect(procedure).toContain("`b.md` (beta)");
  });
});
