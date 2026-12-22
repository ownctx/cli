// One path, unchanged content, entry merges, and 3-way line merges through `git merge-file`.
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { type EntryMerge, type Reconcile, reconcile } from "./reconcile-plan.ts";
import { mergeEntries, type Shape } from "../../core/entries.ts";
import { readJsonc } from "../../core/jsonc.ts";
import { openTree, type Tree } from "../../core/tree.ts";

const VERSIONS = { from: "0.1.0", to: "0.2.0" };
const crlf = (text: string): string => text.replaceAll("\n", "\r\n");
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const inputs = (
  root: string,
  base: Readonly<Record<string, string>>,
  next: Readonly<Record<string, string>>,
  more: Readonly<Partial<Reconcile>> = {},
): Reconcile => ({
  root,
  base: new Map(Object.entries(base)),
  next: new Map(Object.entries(next)),
  versions: VERSIONS,
  entries: () => null,
  ...more,
});

describe("the reconcile's plan of each file", () => {
  it("adds a file next brings, replaces one the project left as base, and rewrites no unchanged one", async () => {
    await using project = await createFixture({
      "same.md": "same\n",
      "old.md": "old\n",
      "kept.md": "the project's\n",
    });
    const tree = await openTree(project.path);
    const plan = await reconcile(
      inputs(
        project.path,
        { "same.md": "base\n", "old.md": "old\n", "kept.md": "base\n" },
        { "new.md": "new\n", "same.md": "same\n", "old.md": "next\n", "kept.md": "base\n" },
      ),
      tree,
    );
    expect(tree.listChanges()).toEqual([
      { kind: "create", path: "new.md" },
      { kind: "update", path: "old.md" },
    ]);
    expect(tree.read("old.md")).toBe("next\n");
    expect(plan).toEqual({ merged: [], conflicts: [], kept: [], deleted: [], removed: [] });
  });

  it("leaves deleted a file the project deleted", async () => {
    await using project = await createFixture({ "other.md": "x\n" });
    const tree = await openTree(project.path);
    const plan = await reconcile(
      inputs(project.path, { "gone.md": "base\n" }, { "gone.md": "next\n" }),
      tree,
    );
    expect(plan.deleted).toEqual(["gone.md"]);
    expect(tree.listChanges()).toEqual([]);
  });
});

// The caller's guard: a rulesync source stays.
const keep = (path: string): boolean => path.startsWith(".rulesync/");

describe("the reconcile's plan of a file next drops", () => {
  it("removes a file the project left as base, and keeps one it edited", async () => {
    await using project = await createFixture({ "plain.md": "base\n", "edited.md": "edited\n" });
    const tree = await openTree(project.path);
    const plan = await reconcile(
      inputs(project.path, { "plain.md": "base\n", "edited.md": "base\n" }, {}),
      tree,
    );
    expect(plan.removed).toEqual(["plain.md"]);
    expect(plan.kept).toEqual(["edited.md"]);
    expect(tree.listChanges()).toEqual([{ kind: "delete", path: "plain.md" }]);
  });

  it("keeps an unedited file the caller keeps, reported as kept", async () => {
    await using project = await createFixture({ ".rulesync/rules/a.md": "base\n" });
    const tree = await openTree(project.path);
    const plan = await reconcile(
      inputs(project.path, { ".rulesync/rules/a.md": "base\n" }, {}, { keep }),
      tree,
    );
    expect(plan.kept).toEqual([".rulesync/rules/a.md"]);
    expect(plan.removed).toEqual([]);
    expect(tree.listChanges()).toEqual([]);
  });
});

const SHAPE: Shape = { servers: { "*": "keyed" } };
const mergeOf =
  (path: string): EntryMerge =>
  (now, base, next) =>
    mergeEntries({ file: path, now, base, next, shape: SHAPE });
const valueIn = (tree: Readonly<Tree>, path: string): unknown =>
  readJsonc(String(tree.read(path)), path);

describe("the reconcile's plan of a file of entries", () => {
  it("moves the template's entries, the project's kept, and retracts those of a dropped file", async () => {
    const project = { own: { c: "own" } };
    await using dir = await createFixture({
      "mcp.json": json({ servers: { old: { c: "old" }, ...project } }),
      "dropped.json": json({ servers: { old: { c: "old" }, ...project } }),
    });
    const tree = await openTree(dir.path);
    const oldFile = json({ servers: { old: { c: "old" } } });
    const plan = await reconcile(
      inputs(
        dir.path,
        { "mcp.json": oldFile, "dropped.json": oldFile },
        { "mcp.json": json({ servers: { fresh: { c: "fresh" } } }) },
        { entries: mergeOf },
      ),
      tree,
    );
    expect(valueIn(tree, "mcp.json")).toEqual({ servers: { ...project, fresh: { c: "fresh" } } });
    expect(valueIn(tree, "dropped.json")).toEqual({ servers: project });
    expect(plan.merged).toEqual(["mcp.json", "dropped.json"]);
  });
});

describe("the reconcile's merge of an edited file", () => {
  it("merges the project's edit with next's change, and stages one that cannot resolve", async () => {
    const base = "# Title\n\nbody\n\nend\n";
    await using project = await createFixture({
      "merged.md": "# Title\n\nbody\n\nend\nTeam note.\n",
      "conflicted.md": "# Team title\n\nbody\n\nend\n",
    });
    const tree = await openTree(project.path);
    const plan = await reconcile(
      inputs(
        project.path,
        { "merged.md": base, "conflicted.md": base },
        {
          "merged.md": "# New title\n\nbody\n\nend\n",
          "conflicted.md": "# New title\n\nbody\n\nend\n",
        },
      ),
      tree,
    );
    expect(plan.merged).toEqual(["merged.md"]);
    expect(tree.read("merged.md")).toBe("# New title\n\nbody\n\nend\nTeam note.\n");
    expect(plan.conflicts).toEqual([
      {
        path: "conflicted.md",
        binary: false,
        content: [
          "<<<<<<< conflicted.md (project)",
          "# Team title",
          "=======",
          "# New title",
          ">>>>>>> conflicted.md (ownctx 0.2.0)",
          "",
          "body",
          "",
          "end",
          "",
        ].join("\n"),
      },
    ]);
    expect(tree.listChanges()).toEqual([{ kind: "update", path: "merged.md" }]);
  });
});

describe("the reconcile's merge in the project's line endings", () => {
  it("merges a file in the project's line endings, and touches no file of the project's own", async () => {
    await using project = await createFixture({
      "edited.md": crlf("# Title\n\nbody\n\nend\nTeam note.\n"),
      "own.md": "the project's own\n",
    });
    const tree = await openTree(project.path);
    const plan = await reconcile(
      inputs(
        project.path,
        { "edited.md": "# Title\n\nbody\n\nend\n" },
        { "edited.md": "# New title\n\nbody\n\nend\n" },
      ),
      tree,
    );
    expect(plan.merged).toEqual(["edited.md"]);
    expect(tree.read("edited.md")).toBe(crlf("# New title\n\nbody\n\nend\nTeam note.\n"));
    expect(tree.listChanges()).toEqual([{ kind: "update", path: "edited.md" }]);
  });
});
