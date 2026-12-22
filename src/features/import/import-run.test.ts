import { readFileSync } from "node:fs";
import { mkdir, symlink } from "node:fs/promises";
import { createFixture } from "fs-fixture";
import { describe, expect, it, vi } from "vite-plus/test";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { isFile, trackedOf, untrack } from "./import-run.ts";

// Windows starts a process with a command line of at most 32,767 characters.
const WINDOWS_LIMIT = 32_767;
const GIT_RUN = /trace: built-in: git (?:ls-files|rm) /u;

const longPath = (i: number): string => `long/${String(i).padStart(3, "0")}-${"x".repeat(90)}.md`;

describe("isFile", () => {
  it("returns true for a regular file and a symlink to a file, and false for a dangling or directory symlink", async () => {
    await using dir = await createFixture({ "real.md": "# Real\n" });
    await mkdir(dir.getPath("sub"));
    await symlink(dir.getPath("real.md"), dir.getPath("file-link.md"));
    await symlink(dir.getPath("missing.md"), dir.getPath("dangling.md"));
    await symlink(dir.getPath("sub"), dir.getPath("dir-link"), "dir");

    expect(await isFile(dir.getPath("real.md"))).toBe(true);
    expect(await isFile(dir.getPath("file-link.md"))).toBe(true);
    expect(await isFile(dir.getPath("dangling.md"))).toBe(false);
    expect(await isFile(dir.getPath("dir-link"))).toBe(false);
    expect(await isFile(dir.getPath("sub"))).toBe(false);
    expect(await isFile(dir.getPath("absent.md"))).toBe(false);
  });
});

describe("trackedOf and untrack", () => {
  it("never put a path list longer than Windows' command line on git's", async () => {
    const paths = Array.from({ length: 330 }, (_, i) => longPath(i));
    expect(paths.join(" ").length).toBeGreaterThan(WINDOWS_LIMIT);
    await using project = await sandbox({
      files: Object.fromEntries(paths.map((path) => [path, "tracked\n"])),
    });
    // git writes each command it runs to the trace, its arguments included.
    const trace = project.fs.getPath("git.trace");
    vi.stubEnv("GIT_TRACE", trace);

    expect(await trackedOf(project.project, paths)).toEqual(paths);
    await untrack(project.project, paths);
    expect((await project.git("ls-files")).stdout).toBe("");

    const lines = readFileSync(trace, "utf8").split("\n");
    expect(lines.filter((line) => GIT_RUN.test(line))).toHaveLength(2);
    const long = lines.filter((line) => line.length > WINDOWS_LIMIT);
    expect(long.map((line) => `${line.slice(0, 100)}… (${String(line.length)})`)).toEqual([]);
  });

  it("skips git rm --cached completely when options.gitignored is true", async () => {
    await using project = await sandbox({
      files: { "AGENTS.md": "# Tracked\n" },
    });
    const trace = project.fs.getPath("git-ignored.trace");
    vi.stubEnv("GIT_TRACE", trace);

    await untrack(project.project, ["AGENTS.md"], { gitignored: true });
    expect((await project.git("ls-files")).stdout.trim()).toBe("AGENTS.md");
    const lines = readFileSync(trace, "utf8").split("\n");
    expect(lines.filter((line) => /trace: built-in: git rm /u.test(line))).toEqual([]);
  });
});
