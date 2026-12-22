import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { openTree } from "./tree.ts";

const project = () =>
  createFixture({ "same.md": "same\n", "edit.md": "before\n", "gone.md": "gone\n" });

describe("the Tree", () => {
  it("lists the changes, an identical rewrite dropped, and writes nothing before flush", async () => {
    await using dir = await project();
    const tree = await openTree(dir.path);
    tree.write("same.md", "same\n");
    tree.write("edit.md", "after\n");
    tree.write("new/deep/file.md", "new\n");
    tree.delete("gone.md");
    tree.delete("never.md");
    expect(tree.read("edit.md")).toBe("after\n");
    expect(tree.read("gone.md")).toBeNull();
    expect(tree.listChanges().toSorted((a, b) => a.path.localeCompare(b.path))).toEqual([
      { kind: "update", path: "edit.md" },
      { kind: "delete", path: "gone.md" },
      { kind: "create", path: "new/deep/file.md" },
    ]);
    expect(await dir.readFile("edit.md", "utf8")).toBe("before\n");
    expect(await dir.exists("gone.md")).toBe(true);
    expect(await dir.exists("new")).toBe(false);
  });

  it("drops a change written back to the disk's content", async () => {
    await using dir = await project();
    const tree = await openTree(dir.path);
    tree.write("edit.md", "after\n");
    tree.write("edit.md", "before\n");
    expect(tree.listChanges()).toEqual([]);
  });
});
