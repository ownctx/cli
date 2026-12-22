// Unit tests for `uninstall-reverse.ts`, `isOwnctxOnlyConfig`, and conflict staging: reverse-merge,
// fenced block stripping, unmodified vs modified handling, user-scope protection, and
// uninstall `PROCEDURE.md` content.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { stageConflicts, stagingDir } from "../../core/conflicts.ts";
import type { Shape } from "../../core/entries.ts";
import { openTree } from "../../core/tree.ts";
import { isOwnctxOnlyConfig } from "../rulesync/rulesync-uninstall.ts";
import { applyReversePlanToTree, planReverse } from "./uninstall-reverse.ts";

describe("planReverse on template-owned files", () => {
  it("marks unmodified files (including CRLF) for deletion and skips already-deleted files", async () => {
    await using dir = await createFixture({
      "docs/guide.md": "# Guide\r\nline 2\r\n",
      "plain.txt": "hello\n",
    });
    const base = new Map([
      ["docs/guide.md", "# Guide\nline 2\n"],
      ["plain.txt", "hello\n"],
      ["already-gone.md", "gone\n"],
    ]);

    const plan = planReverse({ root: dir.path, base, scope: "project" });
    expect(plan.toDelete).toEqual(["docs/guide.md", "plain.txt"]);
    expect(plan.modified).toEqual([]);
    expect(plan.toUpdate).toEqual([]);
  });

  it("detects locally modified text and binary files and switches between delete and --keep-edits staging", async () => {
    const binaryDisk = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]);
    await using dir = await createFixture({
      "clean.md": "template\n",
      "edited.md": "template\nteam addition\n",
      "asset.bin": binaryDisk,
    });
    const base = new Map([
      ["clean.md", "template\n"],
      ["edited.md", "template\n"],
      ["asset.bin", "original\0bytes"],
    ]);

    const plan = planReverse({ root: dir.path, base, scope: "project" });
    expect(plan.toDelete).toEqual(["clean.md"]);
    expect(plan.modified).toEqual([
      { path: "edited.md", binary: false, base: "template\n" },
      { path: "asset.bin", binary: true, base: "original\0bytes" },
    ]);

    const deleteTree = await openTree(dir.path);
    const stagedNone = applyReversePlanToTree(plan, deleteTree, false);
    expect(stagedNone).toEqual([]);
    expect(deleteTree.listChanges()).toEqual([
      { kind: "delete", path: "clean.md" },
      { kind: "delete", path: "edited.md" },
      { kind: "delete", path: "asset.bin" },
    ]);

    const keepTree = await openTree(dir.path);
    const staged = applyReversePlanToTree(plan, keepTree, true);
    expect(keepTree.listChanges()).toEqual([{ kind: "delete", path: "clean.md" }]);
    expect(staged).toHaveLength(2);
    expect(staged[0]).toEqual({ path: "edited.md", content: "template\n", binary: false });
    expect(staged[1]?.path).toBe("asset.bin");
    expect(staged[1]?.binary).toBe(true);
    expect(Buffer.isBuffer(staged[1]?.content)).toBe(true);
    expect(staged[1]?.content).toEqual(Buffer.from("original\0bytes"));
  });
});

describe("planReverse on shared JSON/JSONC files", () => {
  const settingsShape: Shape = {
    hooks: { "*": "items" },
    permissions: { "*": "items" },
    "*": "keyed",
  };

  it("reverse-merges declarative merge files preserving user entries and JSONC comments", async () => {
    const baseSettings = JSON.stringify(
      {
        hooks: { PreToolUse: [{ matcher: "Bash", command: "tpl-check" }] },
        permissions: { allow: ["Bash(git status)"] },
      },
      null,
      2,
    );
    const diskSettings = `{
  // Team settings comment
  "model": "sonnet",
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "command": "tpl-check" },
      { "matcher": "Write", "command": "team-lint" }
    ]
  },
  "permissions": {
    "allow": ["Bash(git status)"]
  }
}
`;
    await using dir = await createFixture({ ".claude/settings.json": diskSettings });

    const plan = planReverse({
      root: dir.path,
      base: new Map([[".claude/settings.json", baseSettings]]),
      scope: "project",
      shapes: new Map([[".claude/settings.json", settingsShape]]),
    });

    expect(plan.toDelete).toEqual([]);
    expect(plan.modified).toEqual([]);
    expect(plan.toUpdate).toHaveLength(1);
    const updated = plan.toUpdate[0]?.content ?? "";
    expect(updated).toContain("// Team settings comment");
    expect(updated).toContain('"model": "sonnet"');
    expect(updated).toContain("team-lint");
    expect(updated).not.toContain("tpl-check");
    expect(updated).not.toContain("Bash(git status)");
  });

  it("deletes empty or schema-only shared JSON in project scope, but never deletes it in user scope", async () => {
    const baseSettings = JSON.stringify({
      hooks: { PreToolUse: [{ matcher: "Bash", command: "tpl-check" }] },
    });
    const diskSettings = JSON.stringify(
      {
        $schema: "https://example.com/settings.schema.json",
        hooks: { PreToolUse: [{ matcher: "Bash", command: "tpl-check" }] },
      },
      null,
      2,
    );
    await using dir = await createFixture({ "settings.json": `${diskSettings}\n` });
    const shapes = new Map<string, Shape>([["settings.json", settingsShape]]);
    const base = new Map([["settings.json", baseSettings]]);

    const projectPlan = planReverse({ root: dir.path, base, scope: "project", shapes });
    expect(projectPlan.toDelete).toEqual(["settings.json"]);
    expect(projectPlan.toUpdate).toEqual([]);

    const userPlan = planReverse({ root: dir.path, base, scope: "user", shapes });
    expect(userPlan.toDelete).toEqual([]);
    expect(userPlan.toUpdate).toHaveLength(1);
    expect(userPlan.toUpdate[0]?.content).toContain("$schema");
    expect(userPlan.toUpdate[0]?.content).not.toContain("tpl-check");
  });

  it("reverse-merges .rulesync root JSONC files and deletes them when empty in both scopes", async () => {
    const baseHooks = JSON.stringify({
      version: 1,
      hooks: { sessionStart: [{ command: "tpl-hook" }] },
    });
    const diskWithUser = `{
  // Keep team hook
  "version": 1,
  "hooks": {
    "sessionStart": [
      { "command": "tpl-hook" },
      { "command": "team-hook" }
    ]
  }
}
`;
    const diskOnlyTemplate = `${JSON.stringify({
      $schema: "https://example.com/hooks.json",
      version: 1,
      hooks: { sessionStart: [{ command: "tpl-hook" }] },
    })}\n`;

    await using dir = await createFixture({
      ".rulesync/hooks.jsonc": diskWithUser,
      ".rulesync/mcp.jsonc": JSON.stringify({ mcpServers: { tpl: { command: "npx" } } }),
    });
    const plan = planReverse({
      root: dir.path,
      base: new Map([
        [".rulesync/hooks.jsonc", baseHooks],
        [".rulesync/mcp.jsonc", JSON.stringify({ mcpServers: { tpl: { command: "npx" } } })],
      ]),
      scope: "user",
    });

    expect(plan.toDelete).toEqual([".rulesync/mcp.jsonc"]);
    expect(plan.toUpdate).toHaveLength(1);
    expect(plan.toUpdate[0]?.content).toContain("// Keep team hook");
    expect(plan.toUpdate[0]?.content).toContain("team-hook");
    expect(plan.toUpdate[0]?.content).not.toContain("tpl-hook");

    await using dirEmpty = await createFixture({ ".rulesync/hooks.jsonc": diskOnlyTemplate });
    const emptyPlan = planReverse({
      root: dirEmpty.path,
      base: new Map([[".rulesync/hooks.jsonc", baseHooks]]),
      scope: "user",
    });
    expect(emptyPlan.toDelete).toEqual([".rulesync/hooks.jsonc"]);
  });

  it("treats malformed JSONC on disk as modified instead of crashing", async () => {
    await using dir = await createFixture({ "settings.json": "{ broken jsonc\n" });
    const plan = planReverse({
      root: dir.path,
      base: new Map([["settings.json", '{"a":1}\n']]),
      scope: "project",
      shapes: new Map<string, Shape>([["settings.json", { "*": "keyed" }]]),
    });
    expect(plan.toDelete).toEqual([]);
    expect(plan.modified).toEqual([{ path: "settings.json", binary: false, base: '{"a":1}\n' }]);
  });
});

describe("planReverse on Rulesync fenced blocks", () => {
  it("strips fenced blocks preserving unmanaged text, and deletes when only whitespace remains", async () => {
    await using dir = await createFixture({
      "CLAUDE.md":
        "# My Project\n\n<!-- Generated by Rulesync -->\n# Template\n<!-- End of Rulesync -->\n",
      "AGENTS.md": "<!-- Generated by Rulesync -->\n# Template\n<!-- End of Rulesync -->\n",
    });
    const base = new Map([
      ["CLAUDE.md", "# Template\n"],
      ["AGENTS.md", "# Template\n"],
    ]);

    const plan = planReverse({ root: dir.path, base, scope: "project" });
    expect(plan.toDelete).toEqual(["AGENTS.md"]);
    expect(plan.toUpdate).toEqual([{ path: "CLAUDE.md", content: "# My Project\n" }]);
    expect(plan.modified).toEqual([]);
  });

  it("keeps shared Rulesync fences intact when keepFences is true (another rulesync template remains)", async () => {
    await using dir = await createFixture({
      "AGENTS.md": "<!-- Generated by Rulesync -->\n# Template A + B\n<!-- End of Rulesync -->\n",
    });
    const plan = planReverse({
      root: dir.path,
      base: new Map([["AGENTS.md", "# Template A\n"]]),
      scope: "project",
      keepFences: true,
    });
    expect(plan.toDelete).toEqual([]);
    expect(plan.toUpdate).toEqual([]);
    expect(plan.kept).toEqual(["AGENTS.md"]);
  });
});

describe("planReverse multi-template otherBases protection", () => {
  it("preserves shared JSON entries and non-shared files still owned by remaining templates", async () => {
    const shape: Shape = { permissions: { "*": "items" }, "*": "keyed" };
    const baseA = JSON.stringify({
      permissions: { allow: ["Bash(shared)", "Bash(only-a)"] },
    });
    const baseB = JSON.stringify({
      permissions: { allow: ["Bash(shared)", "Bash(only-b)"] },
    });
    const disk = `${JSON.stringify(
      {
        permissions: { allow: ["Bash(shared)", "Bash(only-a)", "Bash(only-b)", "Bash(user)"] },
      },
      null,
      2,
    )}\n`;
    await using dir = await createFixture({
      ".claude/settings.json": disk,
      "shared-doc.md": "owned by b too\n",
    });

    const plan = planReverse({
      root: dir.path,
      base: new Map([
        [".claude/settings.json", baseA],
        ["shared-doc.md", "owned by b too\n"],
      ]),
      scope: "project",
      shapes: new Map([[".claude/settings.json", shape]]),
      otherBases: [
        new Map([
          [".claude/settings.json", baseB],
          ["shared-doc.md", "owned by b too\n"],
        ]),
      ],
    });

    expect(plan.toDelete).toEqual([]);
    expect(plan.kept).toEqual(["shared-doc.md"]);
    expect(plan.toUpdate).toHaveLength(1);
    const updated = plan.toUpdate[0]?.content ?? "";
    expect(updated).toContain("Bash(shared)");
    expect(updated).toContain("Bash(only-b)");
    expect(updated).toContain("Bash(user)");
    expect(updated).not.toContain("Bash(only-a)");
  });
});

describe("isOwnctxOnlyConfig and uninstall conflict staging", () => {
  it("recognizes ownctx-only rulesync.jsonc and keeps configs with user-added custom keys", () => {
    expect(
      isOwnctxOnlyConfig(
        JSON.stringify({
          $schema: "https://example.com/schema.json",
          features: ["rules", "skills"],
          global: false,
          deriveSubprojectPathFromGlobs: true,
          preserveUnownedHooks: true,
        }),
      ),
    ).toBe(true);

    expect(
      isOwnctxOnlyConfig(
        JSON.stringify({
          targets: ["claudecode"],
          features: ["rules"],
          global: true,
          delete: false,
          preserveUnmanagedRuleContent: true,
          preserveUnownedHooks: true,
          preserveUnownedSkills: true,
          preserveUnownedMcpServers: true,
        }),
      ),
    ).toBe(true);

    expect(
      isOwnctxOnlyConfig(
        JSON.stringify({
          features: ["rules"],
          global: false,
          baseDirs: ["./packages/api"],
        }),
      ),
    ).toBe(false);

    expect(isOwnctxOnlyConfig("{ invalid")).toBe(false);
  });

  it("stages uninstall base copies and uninstall-specific PROCEDURE.md with binary fidelity", async () => {
    await using dir = await createFixture({});
    const binBase = Buffer.from([0x00, 0x01, 0x02, 0xff]);
    const written = await stageConflicts(
      dir.path,
      [
        { path: ".rulesync/rules/core.md", content: "# Base\n", binary: false },
        { path: "assets/logo.bin", content: binBase, binary: true },
      ],
      { generate: null, command: "uninstall", kind: "uninstall" },
    );

    const procedurePath = join(stagingDir(dir.path), "PROCEDURE.md");
    expect(written.at(-1)).toBe(procedurePath);
    expect(existsSync(join(stagingDir(dir.path), ".gitignore"))).toBe(true);
    expect(readFileSync(join(stagingDir(dir.path), "files/.rulesync/rules/core.md"), "utf8")).toBe(
      "# Base\n",
    );
    expect(readFileSync(join(stagingDir(dir.path), "files/assets/logo.bin"))).toEqual(binBase);

    const procedure = readFileSync(procedurePath, "utf8");
    expect(procedure).toContain("ownctx uninstall");
    expect(procedure).toContain("--discard-edits");
    expect(procedure).toContain(".ownctx/bases/<id>.json");
    expect(procedure).toContain(".rulesync/rules/core.md");
    expect(procedure).toContain("assets/logo.bin");
    expect(procedure).toContain("binary");
    expect(procedure).toContain(".ownctx/");
  });
});
