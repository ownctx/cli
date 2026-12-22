// Unit tests for shared Git queries (`src/core/git.ts`) across main checkouts, subdirectories,
// non-Git folders, and linked Git worktrees.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { scratch } from "../../test/helpers/scratch.ts";
import { gitPath, gitPrefix, gitTopLevel, gitTrackedFiles, inGit, isGitRepoRoot } from "./git.ts";

describe("git helpers", () => {
  it("resolves repository root, subdirectory prefix, exclude path, and tracked files", async () => {
    await using dir = await scratch({
      files: {
        "README.md": "hello\n",
        "nested/app.ts": "export const x = 1;\n",
      },
    });
    writeFileSync(join(dir.project, "untracked.txt"), "local\n", "utf8");
    const nested = join(dir.project, "nested");

    expect(await inGit(dir.project, dir.env)).toBe(true);
    expect(await gitTopLevel(dir.project, dir.env)).toBe(realpathSync(dir.project));
    expect(await gitTopLevel(nested, dir.env)).toBe(realpathSync(dir.project));
    expect(await gitPrefix(dir.project, dir.env)).toBe("");
    expect(await gitPrefix(nested, dir.env)).toBe("nested/");
    expect(await isGitRepoRoot(dir.project, dir.env)).toBe(true);
    expect(await isGitRepoRoot(nested, dir.env)).toBe(false);
    expect(await gitPath(dir.project, "info/exclude", dir.env)).toBe(
      join(dir.project, ".git", "info", "exclude"),
    );

    const allTracked = await gitTrackedFiles(dir.project, undefined, dir.env);
    expect(allTracked).toEqual(new Set(["README.md", "nested/app.ts"]));

    const filtered = await gitTrackedFiles(dir.project, ["README.md", "untracked.txt"], dir.env);
    expect(filtered).toEqual(new Set(["README.md"]));

    expect(await gitTrackedFiles(dir.project, [], dir.env)).toEqual(new Set());
  });

  it("returns false, null, or empty set outside a Git repository", async () => {
    await using dir = await scratch({ git: false, files: { "README.md": "plain\n" } });

    expect(await inGit(dir.project, dir.env)).toBe(false);
    expect(await gitTopLevel(dir.project, dir.env)).toBeNull();
    expect(await gitPrefix(dir.project, dir.env)).toBeNull();
    expect(await isGitRepoRoot(dir.project, dir.env)).toBe(false);
    expect(await gitPath(dir.project, "info/exclude", dir.env)).toBeNull();
    expect(await gitTrackedFiles(dir.project, undefined, dir.env)).toEqual(new Set());
  });

  it("resolves linked worktree root and shared $GIT_COMMON_DIR/info/exclude outside the worktree", async () => {
    await using dir = await scratch({ files: { "README.md": "main\n" } });
    const worktree = join(dir.fs.path, "linked-worktree");
    mkdirSync(join(dir.project, "sub"), { recursive: true });
    await dir.git("worktree", "add", "-b", "wt-branch", worktree);

    expect(await inGit(worktree, dir.env)).toBe(true);
    expect(await isGitRepoRoot(worktree, dir.env)).toBe(true);
    expect(await gitTopLevel(worktree, dir.env)).toBe(realpathSync(worktree));

    const excludePath = await gitPath(worktree, "info/exclude", dir.env);
    expect(excludePath).not.toBeNull();
    expect(realpathSync(excludePath ?? "")).toBe(
      realpathSync(join(dir.project, ".git", "info", "exclude")),
    );
  });
});
