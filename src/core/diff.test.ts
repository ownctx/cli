// Unit tests for unified diff builders (`src/core/diff.ts`) powering `--diff` and `--diff --json`.
import { describe, expect, it } from "vite-plus/test";
import { unitFixture } from "../../test/helpers/unit-fixture.ts";
import {
  buildDiff,
  buildDiffs,
  type DiffEntry,
  type FileDiff,
  formatDiffBlock,
  treeDiffs,
} from "./diff.ts";
import { openTree } from "./tree.ts";

describe("diff builders", () => {
  it("builds structured patches and terminal blocks from explicit before/after entries", () => {
    const entries: readonly DiffEntry[] = [
      { path: "AGENTS.md", before: "old\n", after: "new\n" },
      { path: ".ownctx/record.local.json", before: "", after: '{"version":3}\n' },
    ];

    const diffs: FileDiff[] = buildDiffs(entries);
    expect(diffs).toHaveLength(2);
    expect(diffs[0]).toEqual(buildDiff(entries[0] ?? { path: "", before: "", after: "" }));
    expect(diffs[0]?.path).toBe("AGENTS.md");
    expect(diffs[0]?.patch).toContain("--- a/AGENTS.md");
    expect(diffs[0]?.patch).toContain("+++ b/AGENTS.md");
    expect(diffs[0]?.patch).toContain("-old");
    expect(diffs[0]?.patch).toContain("+new");

    const block = formatDiffBlock(diffs[0] ?? { path: "", patch: "" });
    expect(block.startsWith("=== AGENTS.md\n--- a/AGENTS.md\n+++ b/AGENTS.md\n")).toBe(true);
    expect(block.endsWith("\n")).toBe(false);
  });

  it("produces unified diffs for create, update, and delete changes in a Tree without flushing", async () => {
    await using dir = await unitFixture({
      files: {
        "keep.md": "before\n",
        "remove.md": "gone\n",
      },
    });
    const tree = await openTree(dir.project);
    tree.write("create.md", "fresh\n");
    tree.write("keep.md", "after\n");
    tree.delete("remove.md");

    const diffs = treeDiffs(dir.project, tree);
    expect(diffs.map((entry) => entry.path)).toEqual(
      tree.listChanges().map((change) => change.path),
    );
    const byPath = new Map(diffs.map((entry) => [entry.path, entry.patch]));
    expect(byPath.get("create.md")).toContain("+fresh");
    expect(byPath.get("keep.md")).toContain("-before");
    expect(byPath.get("keep.md")).toContain("+after");
    expect(byPath.get("remove.md")).toContain("-gone");
  });
});
