// `ownctx local [harnesses...]` in process through the CLI's parser: configuring and switching
// per-developer harnesses in `rulesync.local.jsonc` without touching committed files or `.gitignore`,
// cleaning unmodified switched-away copies, and refusing unsupported modes or user scope.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { FIXTURE_TEMPLATE } from "../../test/helpers/fixture-template.ts";
import { cli } from "../../test/helpers/in-process.ts";
import { filesOf, has, PROJECT, read } from "../../test/helpers/project.ts";
import { RECORD } from "../../test/helpers/record.ts";
import { sandbox } from "../../test/helpers/sandbox.ts";
import { withConfigPaths } from "../core/scope.ts";

describe("ownctx local", () => {
  it("writes rulesync.local.jsonc and cleans switched-away copies without modifying committed files or .gitignore", async () => {
    await using project = await sandbox({ files: { ...PROJECT, ".gitignore": "dist/\n" } });
    await cli(project.project, [
      "install",
      FIXTURE_TEMPLATE,
      "--trust",
      "--yes",
      "--mode",
      "rulesync",
      "--generated",
      "ignore",
      "--harness",
      "claudecode",
    ]);
    await project.commit("install rulesync ignore");

    const recordBefore = read(project.project, RECORD);
    const baseBefore = read(project.project, ".ownctx/bases/fixture.json");
    const configBefore = read(project.project, "rulesync.jsonc");
    const gitignoreBefore = read(project.project, ".gitignore");
    expect(has(project.project, "CLAUDE.md")).toBe(true);

    const switched = await cli(project.project, ["local", "cursor", "--yes", "--json"]);
    expect(switched.exitCode()).toBe(0);
    expect(switched.document()).toMatchObject({
      ok: true,
      command: "local",
      applied: true,
      report: { local: true, targets: ["cursor"] },
    });

    // Committed files remain byte-for-byte untouched.
    expect(read(project.project, RECORD)).toBe(recordBefore);
    expect(read(project.project, ".ownctx/bases/fixture.json")).toBe(baseBefore);
    expect(read(project.project, "rulesync.jsonc")).toBe(configBefore);
    expect(read(project.project, ".gitignore")).toBe(gitignoreBefore);

    expect(JSON.parse(read(project.project, "rulesync.local.jsonc"))).toMatchObject({
      targets: ["cursor"],
      gitignoreDestination: "gitexclude",
    });
    expect(has(project.project, "CLAUDE.md")).toBe(false);
    expect(
      filesOf(project.project).some(
        (path) => path.startsWith(".cursor/rules/") && path.endsWith(".mdc"),
      ),
    ).toBe(true);
    const exclude = await readFile(join(project.project, ".git/info/exclude"), "utf8");
    expect(exclude).toContain("rulesync.local.jsonc");
  });

  it("refuses in user scope (exit 2) and when no rulesync --generated ignore template is installed (exit 1)", async () => {
    await using project = await sandbox({
      files: {
        "pack/manifest.json": JSON.stringify({
          id: "pack",
          version: "1.0.0",
          format: "claudecode",
          files: [{ source: "CLAUDE.md" }],
        }),
        "pack/files/CLAUDE.md": "# Native\n",
      },
    });

    await expect(
      cli(project.project, ["local", "cursor", "--scope", "user", "--yes"]),
    ).rejects.toMatchObject({
      code: "LOCAL_IN_USER_SCOPE",
      exitCode: 2,
    });

    await cli(project.project, ["install", "./pack", "--yes"]);
    await expect(cli(project.project, ["local", "cursor", "--yes"])).rejects.toMatchObject({
      code: "LOCAL_NEEDS_IGNORE",
      exitCode: 1,
    });
  });

  it("enforces managed policy.allowedHarnesses and policy.allowedScopes", async () => {
    await using project = await sandbox({ files: PROJECT });
    await cli(project.project, [
      "install",
      FIXTURE_TEMPLATE,
      "--trust",
      "--yes",
      "--mode",
      "rulesync",
      "--generated",
      "ignore",
      "--harness",
      "claudecode",
    ]);

    const managedFile = join(project.project, ".managed-policy.json");
    await writeFile(
      managedFile,
      JSON.stringify({ policy: { allowedHarnesses: ["cursor"] } }),
      "utf8",
    );

    await expect(
      withConfigPaths({ managedFile }, () =>
        cli(project.project, ["local", "claudecode", "--yes"]),
      ),
    ).rejects.toMatchObject({
      code: "POLICY_VIOLATION",
      exitCode: 1,
      message: expect.stringContaining("policy.allowedHarnesses"),
    });
    expect(JSON.parse(read(project.project, "rulesync.local.jsonc"))).toMatchObject({
      targets: ["claudecode"],
    });

    const allowed = await withConfigPaths({ managedFile }, () =>
      cli(project.project, ["local", "cursor", "--yes", "--json"]),
    );
    expect(allowed.exitCode()).toBe(0);
    expect(JSON.parse(read(project.project, "rulesync.local.jsonc"))).toMatchObject({
      targets: ["cursor"],
    });

    await writeFile(managedFile, JSON.stringify({ policy: { allowedScopes: ["user"] } }), "utf8");
    await expect(
      withConfigPaths({ managedFile }, () => cli(project.project, ["local", "cursor", "--yes"])),
    ).rejects.toMatchObject({
      code: "POLICY_VIOLATION",
      exitCode: 1,
      message: expect.stringContaining("policy.allowedScopes"),
    });
  });
});
