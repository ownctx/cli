import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { applyPlan, applyPlanDetailed, type PostWrite, sayDiffs } from "./plan.ts";
import { createConflictBatch, stageConflicts } from "../../core/conflicts.ts";
import type { ExternalFileEdit } from "../../core/ignore-block.ts";
import { readDirectoryRecord } from "../../core/record.ts";
import { baseHash } from "../../core/schemas/base-schema.ts";
import {
  baseFile,
  type DirectoryRecord,
  RECORD_LOCAL_FILE,
} from "../../core/schemas/record-schema.ts";
import { openTree } from "../../core/tree.ts";

describe("--diff", () => {
  it("shows each change as a unified diff of the file it names, its removed and added lines", async () => {
    await using dir = await createFixture({ "edit.md": "keep\nbefore\n" });
    const tree = await openTree(dir.path);
    tree.write("edit.md", "keep\nafter\n");
    const out = recording();
    sayDiffs(dir.path, tree, out);
    expect(out.stdout()).toBe(
      "=== edit.md\n--- a/edit.md\n+++ b/edit.md\n@@ -1,2 +1,2 @@\n keep\n-before\n+after\n",
    );
  });
});

describe("post-write orchestration", () => {
  it("runs a direct harness-format plan with no postWrite descriptor and preserves the JSON contract", async () => {
    await using project = await createFixture({});
    const tree = await openTree(project.path);
    tree.write("AGENTS.md", "# Direct\n");
    const out = recording(true);

    const applied = await applyPlan(out, {
      root: project.path,
      tree,
      flags: { yes: true, json: true },
    });

    expect(applied).toBe(true);
    expect(await project.readFile("AGENTS.md", "utf8")).toBe("# Direct\n");
    expect(out.document()).toEqual({
      ok: true,
      command: "ownctx",
      applied: true,
      changes: [{ kind: "create", path: "AGENTS.md" }],
      postWriteCommands: [],
      written: ["AGENTS.md"],
    });
  });

  it("previews commands, emits warnings, executes run after flush, and reports ran from postWrite", async () => {
    await using project = await createFixture({});
    const tree = await openTree(project.path);
    tree.write("AGENTS.md", "# With postWrite\n");
    const out = recording(true);
    const events: string[] = [];
    const postWrite: PostWrite = {
      warnings: () => ["Warning: sample conversion"],
      commands: () => {
        events.push("commands");
        return ["tool generate"];
      },
      run: async (runOut) => {
        expect(runOut).toBe(out);
        events.push(`run:${await project.readFile("AGENTS.md", "utf8")}`);
      },
      ran: (noteOut) => {
        noteOut.note("Ran tool 1.0.0");
        return [{ name: "tool", version: "1.0.0" }];
      },
    };

    const applied = await applyPlan(out, {
      root: project.path,
      tree,
      flags: { yes: true, json: true },
      postWrite,
    });

    expect(applied).toBe(true);
    expect(events).toEqual(["commands", "run:# With postWrite\n"]);
    expect(out.document()).toEqual({
      ok: true,
      command: "ownctx",
      applied: true,
      changes: [{ kind: "create", path: "AGENTS.md" }],
      postWriteCommands: ["tool generate"],
      warnings: ["Warning: sample conversion"],
      ran: [{ name: "tool", version: "1.0.0" }],
      written: ["AGENTS.md"],
    });
  });
});

describe("template bases, --diff --json, external edits, and batch mode", () => {
  const v3Record: DirectoryRecord = {
    ownctx: "0.1.0",
    templates: {
      alpha: {
        template: { id: "alpha", version: "1.0.0", source: "npm", package: "@acme/alpha" },
        format: "claudecode",
        mode: "native",
        harnesses: ["claudecode"],
        modules: [],
        variables: {},
      },
    },
  };

  it("writes per-template .ownctx/bases/<id>.json and updates the template's hash in record.json or record.local.json", async () => {
    await using project = await createFixture({
      [RECORD_LOCAL_FILE]: `${JSON.stringify(v3Record, null, 2)}\n`,
    });
    const tree = await openTree(project.path);
    tree.write("CLAUDE.md", "# Alpha\n");
    const alphaNext = new Map([["CLAUDE.md", "# Alpha\n"]]);
    expect(
      await applyPlan(recording(), {
        root: project.path,
        tree,
        flags: { yes: true },
        next: alphaNext,
        templateId: "alpha",
        persistence: "gitignored",
      }),
    ).toBe(true);
    expect(JSON.parse(await project.readFile(baseFile("alpha"), "utf8"))).toEqual({
      files: { "CLAUDE.md": "# Alpha\n" },
    });
    const updated = readDirectoryRecord(project.path, "0.1.0", "gitignored");
    expect(updated?.templates["alpha"]?.base).toBe(
      baseHash({ files: { "CLAUDE.md": "# Alpha\n" } }),
    );
  });

  it("emits structured diffs on --diff --json including external edits without writing to disk, and applies external edits on --yes", async () => {
    await using project = await createFixture({ "AGENTS.md": "old\n" });
    await using externalDir = await createFixture({ exclude: "# existing\n" });
    const excludeFile = `${externalDir.path}/exclude`;
    const externalEdits: ExternalFileEdit[] = [
      {
        displayPath: excludeFile,
        filePath: excludeFile,
        kind: "update",
        before: "# existing\n",
        after: "# existing\n\n# Generated by ownctx\nAGENTS.md\n# End of ownctx\n",
      },
    ];
    const dryTree = await openTree(project.path);
    dryTree.write("AGENTS.md", "new\n");
    const dryOut = recording(true);
    expect(
      await applyPlan(dryOut, {
        root: project.path,
        tree: dryTree,
        flags: { diff: true, json: true },
        externalEdits,
      }),
    ).toBe(false);
    expect(dryOut.document()).toMatchObject({
      applied: false,
      diffs: [
        { path: "AGENTS.md", patch: expect.stringContaining("-old\n+new\n") },
        { path: excludeFile, patch: expect.stringContaining("+# Generated by ownctx") },
      ],
    });
    expect(await externalDir.readFile("exclude", "utf8")).toBe("# existing\n");

    const applyTree = await openTree(project.path);
    applyTree.write("AGENTS.md", "new\n");
    const applyOut = recording(true);
    expect(
      await applyPlan(applyOut, {
        root: project.path,
        tree: applyTree,
        flags: { yes: true, json: true },
        externalEdits,
      }),
    ).toBe(true);
    expect(await externalDir.readFile("exclude", "utf8")).toBe(externalEdits[0]?.after);
  });

  it("defers JSON printing and preserves earlier batch conflicts when skipConflictChecks and deferPrint are set", async () => {
    await using project = await createFixture({});
    const conflictBatch = createConflictBatch();
    await stageConflicts(
      project.path,
      [{ path: "first.md", content: "conflict\n", binary: false, templateId: "first" }],
      { generate: null, command: "install", kind: "reconcile", batch: conflictBatch },
    );
    const tree = await openTree(project.path);
    tree.write("second.md", "# Second\n");
    const out = recording(true);
    let captured: unknown;
    const result = await applyPlanDetailed(out, {
      root: project.path,
      tree,
      flags: { yes: true, force: true, json: true },
      batch: {
        skipConflictChecks: true,
        deferPrint: true,
        conflictBatch,
        onResult: (r) => {
          captured = r;
        },
      },
    });
    expect(result.applied).toBe(true);
    expect(captured).toEqual(result);
    // Deferred print means nothing was written to stdout JSON yet.
    expect(out.stdout()).toBe("");
    // Earlier batch conflict was NOT cleared by --force inside applyPlan.
    expect(await project.exists(".ownctx/conflicts/files/first.md")).toBe(true);
  });

  it("supports extraChanges, lazy extraDiffs, dryRunMessage, skipPreview, pruneOptions, and afterFlush ordering", async () => {
    await using project = await createFixture({ "protected/sub/file.md": "old\n" });
    const dryTree = await openTree(project.path);
    dryTree.delete("protected/sub/file.md");

    let diffComputed = false;
    const dryOut = recording(true);
    await applyPlanDetailed(dryOut, {
      root: project.path,
      tree: dryTree,
      flags: { dryRun: true, json: true },
      extraChanges: [{ kind: "delete", path: "/global/extra.md" }],
      extraDiffs: () => {
        diffComputed = true;
        return [{ path: "/global/extra.md", patch: "-a\n" }];
      },
      dryRunMessage: "Dry run: nothing was deleted.",
    });
    expect(diffComputed).toBe(false);
    expect(dryOut.document()).toMatchObject({
      applied: false,
      changes: [
        { kind: "delete", path: "protected/sub/file.md" },
        { kind: "delete", path: "/global/extra.md" },
      ],
    });

    const diffOut = recording(true);
    await applyPlanDetailed(diffOut, {
      root: project.path,
      tree: dryTree,
      flags: { diff: true, json: true },
      extraChanges: [{ kind: "delete", path: "/global/extra.md" }],
      extraDiffs: () => {
        diffComputed = true;
        return [{ path: "/global/extra.md", patch: "-a\n" }];
      },
      dryRunMessage: "Dry run: nothing was deleted.",
    });
    expect(diffComputed).toBe(true);
    expect(diffOut.document()).toMatchObject({
      applied: false,
      diffs: expect.arrayContaining([{ path: "/global/extra.md", patch: "-a\n" }]),
    });

    const events: string[] = [];
    const applyTree = await openTree(project.path);
    applyTree.delete("protected/sub/file.md");
    const applyOut = recording(true);
    const result = await applyPlanDetailed(applyOut, {
      root: project.path,
      tree: applyTree,
      flags: { yes: true, json: true },
      skipPreview: true,
      pruned: ["protected/sub/file.md"],
      pruneOptions: {
        isProtected: (dir) => dir.endsWith("/protected") || dir.endsWith("\\protected"),
      },
      afterFlush: () => {
        events.push("afterFlush");
        return ["/global/extra.md"];
      },
      postWrite: {
        warnings: () => [],
        commands: () => [],
        run: () => {
          events.push("postWrite");
          return Promise.resolve();
        },
        ran: () => [],
      },
      after: () => {
        events.push("after");
      },
    });
    expect(result.applied).toBe(true);
    expect(events).toEqual(["afterFlush", "postWrite", "after"]);
    expect(result.written).toEqual(["protected/sub/file.md", "/global/extra.md"]);
    expect(await project.exists("protected/sub")).toBe(false);
    expect(await project.exists("protected")).toBe(true);
  });
});
