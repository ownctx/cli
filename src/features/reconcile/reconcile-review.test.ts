// The review check every merging command reaches (init's re-run, add, remove, mode, upgrade): tested
// here once, on each shape of the paths it is given; warns via out.warn and proceeds rather than
// hard-refusing. Integration: it runs git.
import { symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import type { WriteFlags } from "../../core/output.ts";
import { warnIfUnreviewable } from "./reconcile-review.ts";

const FILES = {
  "AGENTS.md": "# Agents\n",
  ".rulesync/rules/ol-core.md": "# Core\n",
  ".gitignore": "*.local.md\n",
  "docs/.gitignore": "!keep.local.md\n",
};

const YES: WriteFlags = { yes: true };

// What the review check warns under `flags` for `paths` (never throws), and what it printed.
async function review(
  root: string,
  paths: readonly string[],
  flags: WriteFlags = YES,
  unignored: readonly string[] = [],
) {
  const out = recording(flags.json === true);
  out.setCommand("upgrade");
  await warnIfUnreviewable({ root, paths, flags, out, unignored });
  return { warnings: out.warnings(), said: out.stdout() };
}

describe("the review check on a path with uncommitted changes", () => {
  it.each([
    [
      "a modified file",
      "AGENTS.md",
      (root: string) => writeFile(join(root, "AGENTS.md"), "ours\n"),
    ],
    [
      "an untracked file",
      "notes.md",
      (root: string) => writeFile(join(root, "notes.md"), "ours\n"),
    ],
    [
      "an untracked dangling symlink",
      "link.md",
      (root: string) => symlink("missing.md", join(root, "link.md")),
    ],
  ])("warns on %s without throwing, naming it and the command", async (_kind, path, change) => {
    await using project = await sandbox({ files: FILES });
    await change(project.project);
    const { warnings, said } = await review(project.project, [path, ".rulesync/rules/ol-core.md"]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(`upgrade`);
    expect(warnings[0]).toContain(path);
    expect(warnings[0]).toContain("uncommitted changes");
    expect(said).toContain(path);
  });

  it("reports only the destination path on a staged rename", async () => {
    await using project = await sandbox({
      files: { "oldname.md": "# Old\n", ".rulesync/rules/ol-core.md": "# Core\n" },
    });
    await project.git("mv", "oldname.md", "AGENTS.md");
    const { warnings } = await review(project.project, ["AGENTS.md", "oldname.md"]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("AGENTS.md");
    expect(warnings[0]).not.toContain("oldname.md");
  });

  it("keeps --json stdout clean while recording the warning in out.warnings()", async () => {
    await using project = await sandbox({ files: FILES });
    await writeFile(join(project.project, "AGENTS.md"), "ours\n");
    const { warnings, said } = await review(project.project, ["AGENTS.md"], {
      yes: true,
      json: true,
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("AGENTS.md");
    expect(said).toBe("");
  });
});

describe("the review check's silent cases", () => {
  it("stays silent with --force", async () => {
    await using project = await sandbox({ files: FILES });
    await writeFile(join(project.project, "AGENTS.md"), "ours\n");
    expect(await review(project.project, ["AGENTS.md"], { yes: true, force: true })).toEqual({
      warnings: [],
      said: "",
    });
  });

  it("warns in a preview without refusing", async () => {
    await using project = await sandbox({ files: FILES });
    await writeFile(join(project.project, "AGENTS.md"), "ours\n");
    const { warnings, said } = await review(project.project, ["AGENTS.md"], { dryRun: true });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("AGENTS.md");
    expect(said).toContain("AGENTS.md");
  });

  it("stays silent when the uncommitted change is on another path", async () => {
    await using project = await sandbox({ files: FILES });
    await writeFile(join(project.project, "notes.md"), "ours\n");
    expect(await review(project.project, ["AGENTS.md", "new/file.md"])).toEqual({
      warnings: [],
      said: "",
    });
  });
});

describe("the review check on a path git ignores", () => {
  it("warns without throwing, naming the ignore line", async () => {
    await using project = await sandbox({ files: FILES });
    const { warnings } = await review(project.project, ["AGENTS.md", "a.local.md"]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("a.local.md (.gitignore:1: *.local.md)");
    expect(warnings[0]).toContain("git ignores");
  });

  it("stays silent on a path a nested .gitignore re-includes with !", async () => {
    await using project = await sandbox({ files: FILES });
    expect(await review(project.project, ["docs/keep.local.md"])).toEqual({
      warnings: [],
      said: "",
    });
  });

  it("stays silent on a path the same write un-ignores, a switch to native", async () => {
    await using project = await sandbox({ files: FILES });
    expect(await review(project.project, ["a.local.md"], { yes: true }, ["a.local.md"])).toEqual({
      warnings: [],
      said: "",
    });
  });

  it("stays silent with --force", async () => {
    await using project = await sandbox({ files: FILES });
    expect(await review(project.project, ["a.local.md"], { yes: true, force: true })).toEqual({
      warnings: [],
      said: "",
    });
  });
});

describe("the review check outside git", () => {
  it("suppresses git-only warnings outside a git repository", async () => {
    await using project = await sandbox({ files: FILES, git: false });
    expect(await review(project.project, ["AGENTS.md"])).toEqual({
      warnings: [],
      said: "",
    });
  });
});
