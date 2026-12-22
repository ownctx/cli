// `ownctx status` in process through the CLI's parser: read-only reporting across committed and
// gitignored templates, user scope (`--scope user` / `-u`), integrity diagnostics exiting 1 on
// missing/mismatched bases, and unified `--json` output.
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";
import { cli } from "../../test/helpers/in-process.ts";
import { contents } from "../../test/helpers/project.ts";
import { sandbox } from "../../test/helpers/sandbox.ts";
import { withConfigPaths } from "../core/scope.ts";

const PACKS = {
  "team/manifest.json": JSON.stringify({
    id: "team",
    version: "1.0.0",
    format: "claudecode",
    scope: "both",
    files: [{ source: "CLAUDE.md" }],
  }),
  "team/files/CLAUDE.md": "# Team rule\n",
  "personal/manifest.json": JSON.stringify({
    id: "personal",
    version: "1.0.0",
    format: "cursor",
    scope: "both",
    files: [{ source: ".cursor/rules/personal.mdc" }],
  }),
  "personal/files/.cursor/rules/personal.mdc": "# Personal rule\n",
};

describe("ownctx status", () => {
  it("reports an uninitialized directory read-only and exits 0", async () => {
    await using project = await sandbox({ files: {} });
    const before = contents(project.project);

    const out = await cli(project.project, ["status", "--json"]);
    expect(out.exitCode()).toBe(0);
    expect(out.document()).toMatchObject({
      ok: true,
      command: "status",
      applied: false,
      written: [],
      report: {
        ok: true,
        initialized: false,
        scope: "project",
        templates: [],
      },
    });
    expect(contents(project.project)).toEqual(before);
  });

  it("reports committed and gitignored templates read-only and exits 1 on base corruption", async () => {
    await using project = await sandbox({ files: PACKS });
    await cli(project.project, ["install", "./team", "--yes"]);
    await project.commit("install team");
    await cli(project.project, ["install", "./personal", "--gitignored", "--yes", "--trust"]);
    const before = contents(project.project);

    const okRun = await cli(project.project, ["status", "--json"]);
    expect(okRun.exitCode()).toBe(0);
    expect(okRun.document()).toMatchObject({
      ok: true,
      command: "status",
      applied: false,
      written: [],
      report: {
        ok: true,
        initialized: true,
        templates: [
          expect.objectContaining({ id: "personal", persistence: "gitignored", mode: "native" }),
          expect.objectContaining({ id: "team", persistence: "committed", mode: "native" }),
        ],
      },
    });
    expect(contents(project.project)).toEqual(before);

    // Corrupt team's base hash and delete personal's base to verify integrity error detection.
    await writeFile(
      join(project.project, ".ownctx/bases/team.json"),
      JSON.stringify({ files: { "CLAUDE.md": "# Tampered\n" } }),
    );
    await rm(join(project.project, ".ownctx/bases/personal.json"));

    const broken = await cli(project.project, ["status", "--json"]);
    expect(broken.exitCode()).toBe(1);
    expect(broken.document()).toMatchObject({
      ok: false,
      report: {
        ok: false,
        issues: expect.arrayContaining([
          expect.objectContaining({ code: "BASE_MISMATCH", templateId: "team" }),
          expect.objectContaining({ code: "MISSING_BASE", templateId: "personal" }),
        ]),
      },
    });
  });

  it("targets user scope with --scope user and -u", async () => {
    await using project = await sandbox({ files: PACKS });
    const userDir = project.fs.getPath("user-home");
    vi.stubEnv("OWNCTX_USER_DIR", userDir);

    await cli(project.project, ["install", "./team", "-u", "--yes"]);
    const statusUser = await cli(project.project, ["status", "--scope", "user", "--json"]);
    expect(statusUser.exitCode()).toBe(0);
    expect(statusUser.document()).toMatchObject({
      ok: true,
      command: "status",
      report: {
        scope: "user",
        root: userDir,
        templates: [expect.objectContaining({ id: "team" })],
      },
    });
  });

  it("stays allowed and exits 0 with POLICY_DRIFT warnings under retroactive managed policy", async () => {
    await using project = await sandbox({ files: PACKS });
    await cli(project.project, ["install", "./team", "--yes"]);
    const managedFile = project.fs.getPath("managed.json");
    await writeFile(
      managedFile,
      JSON.stringify({
        unknownManagedKey: 1,
        policy: {
          allowedScopes: ["user"],
          blockedSources: ["local"],
        },
      }),
    );
    const before = contents(project.project);

    await withConfigPaths({ managedFile }, async () => {
      const out = await cli(project.project, ["status", "--json"]);
      expect(out.exitCode()).toBe(0);
      expect(out.document()).toMatchObject({
        ok: true,
        command: "status",
        applied: false,
        written: [],
        warnings: expect.arrayContaining([expect.stringContaining("unknownManagedKey")]),
        report: {
          ok: true,
          scope: "project",
          managed: { active: true, file: managedFile },
          issues: expect.arrayContaining([
            expect.objectContaining({
              severity: "warning",
              code: "POLICY_DRIFT",
              message: expect.stringContaining("allowedScopes"),
            }),
            expect.objectContaining({
              severity: "warning",
              code: "POLICY_DRIFT",
              templateId: "team",
              message: expect.stringContaining("source"),
            }),
          ]),
        },
      });
    });

    expect(contents(project.project)).toEqual(before);
  });
});
