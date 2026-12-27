// Feature tests for read-only `ownctx status`: uninitialized dirs (zero writes), coexistence and
// `GITIGNORED_WARNINGS`, missing/mismatched bases, pending conflicts, split mode, `info/exclude`
// drift, missing Rulesync detection, and unified `--json` envelope.
import { existsSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import * as v from "valibot";
import { describe, expect, it, vi } from "vite-plus/test";
import { pathWithoutRulesync } from "../../../test/helpers/env.ts";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { stageConflicts } from "../../core/conflicts.ts";
import { readGitExclude } from "../../core/ignore-block.ts";
import { withConfigPaths } from "../../core/scope.ts";
import { baseFile, OWNCTX_DIR, RECORD_FILE } from "../../core/schemas/record-schema.ts";
import { GITIGNORED_WARNINGS } from "../install/install-gitignored.ts";
import { installTemplate } from "../install/install-template.ts";
import { inspectStatus, runStatus, type StatusFlags, type StatusReport } from "./status-report.ts";

const SETTINGS = { template: undefined, catalogs: [] as const, community: "" };
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const statusDocSchema = v.object({
  ok: v.boolean(),
  command: v.string(),
  applied: v.literal(false),
  changes: v.array(v.unknown()),
  postWriteCommands: v.array(v.unknown()),
  written: v.array(v.string()),
  warnings: v.optional(v.array(v.string())),
  report: v.object({
    ok: v.boolean(),
    installed: v.boolean(),
    scope: v.picklist(["project", "user"]),
    templates: v.array(
      v.object({
        id: v.string(),
        persistence: v.picklist(["committed", "gitignored"]),
        format: v.string(),
        mode: v.picklist(["rulesync", "native"]),
        base: v.object({
          path: v.string(),
          status: v.picklist(["ok", "missing", "invalid", "mismatch"]),
        }),
      }),
    ),
    localHarnesses: v.array(v.string()),
    pendingConflicts: v.array(v.string()),
    managed: v.object({
      active: v.boolean(),
      file: v.optional(v.string()),
    }),
    issues: v.array(
      v.object({
        severity: v.picklist(["error", "warning"]),
        code: v.string(),
        message: v.string(),
      }),
    ),
  }),
});

function nativeTemplate(id: string, files: Record<string, string>): Record<string, string> {
  return {
    "manifest.json": json({
      id,
      version: "1.0.0",
      format: "claudecode",
      scope: "both",
      ownctx: ">=0.0.0",
      variables: {},
      files: [{ source: "" }],
    }),
    ...Object.fromEntries(
      Object.entries(files).map(([path, content]) => [`files/${path}`, content]),
    ),
  };
}

function rulesyncTemplate(id: string, files: Record<string, string>): Record<string, string> {
  return {
    "manifest.json": json({
      id,
      version: "1.0.0",
      format: "rulesync",
      scope: "both",
      ownctx: ">=0.0.0",
      variables: {},
      files: [{ source: "" }],
    }),
    ...Object.fromEntries(
      Object.entries(files).map(([path, content]) => [`files/${path}`, content]),
    ),
  };
}

describe("runStatus / inspectStatus", () => {
  it("runs read-only on an uninitialized directory with zero disk writes and ok: true", async () => {
    await using dir = await createFixture({ "README.md": "# Empty\n" });
    const before = readdirSync(dir.path);

    const out = recording(true);
    out.setCommand("status");
    const flags: StatusFlags = { json: true };
    const report: StatusReport = await runStatus(dir.path, flags, out);

    expect(report.ok).toBe(true);
    expect(report.installed).toBe(false);
    expect(report.templates).toEqual([]);
    expect(report.managed).toEqual({ active: false });
    expect(existsSync(join(dir.path, OWNCTX_DIR))).toBe(false);
    expect(readdirSync(dir.path)).toEqual(before);

    const doc = v.parse(statusDocSchema, out.document());
    expect(doc.ok).toBe(true);
    expect(doc.report.installed).toBe(false);
    expect(doc.report.managed).toEqual({ active: false });
  });

  it("reports committed + gitignored templates, local harnesses, and GITIGNORED_WARNINGS in human and JSON output", async () => {
    await using tplTeam = await createFixture(
      rulesyncTemplate("team", {
        "rules/core.md": '---\nroot: true\ntargets: ["*"]\ndescription: "core"\n---\n# Team\n',
      }),
    );
    await using tplPersonal = await createFixture(
      nativeTemplate("personal", { "docs/personal.md": "# Personal\n" }),
    );
    await using env = await sandbox({ files: { "README.md": "# Repo\n" } });

    await installTemplate(
      env.project,
      {
        template: tplTeam.path,
        mode: "rulesync",
        rulesyncInstall: "global",
        generated: "ignore",
        harness: ["cursor"],
        yes: true,
        trust: true,
      },
      recording(),
      SETTINGS,
    );
    await installTemplate(
      env.project,
      { template: tplPersonal.path, gitignored: true, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    const jsonOut = recording(true);
    jsonOut.setCommand("status");
    const report = await runStatus(env.project, { json: true }, jsonOut);

    expect(report.ok).toBe(true);
    expect(report.installed).toBe(true);
    expect(report.localHarnesses).toEqual(["cursor"]);
    expect(report.rulesync.needed).toBe(true);
    expect(report.rulesync.installed).toBe(true);
    expect(report.warnings).toEqual([...GITIGNORED_WARNINGS]);
    expect(report.issues).toEqual([]);

    const doc = v.parse(statusDocSchema, jsonOut.document());
    expect(doc.ok).toBe(true);
    expect(doc.warnings).toEqual([...GITIGNORED_WARNINGS]);
    expect(doc.report.templates).toEqual([
      expect.objectContaining({
        id: "personal",
        persistence: "gitignored",
        mode: "native",
        base: { path: baseFile("personal"), status: "ok" },
      }),
      expect.objectContaining({
        id: "team",
        persistence: "committed",
        mode: "rulesync",
        base: { path: baseFile("team"), status: "ok" },
      }),
    ]);

    const humanOut = recording(false);
    await runStatus(env.project, {}, humanOut);
    expect(humanOut.stdout()).toContain("team [committed]");
    expect(humanOut.stdout()).toContain("personal [gitignored]");
    expect(humanOut.stdout()).toContain("cursor");
    expect(humanOut.stdout()).toContain("Integrity: ok");
  });

  it("detects missing and hash-mismatched bases as integrity errors (ok: false)", async () => {
    await using tplA = await createFixture(
      nativeTemplate("alpha", { "docs/alpha.md": "# Alpha\n" }),
    );
    await using tplB = await createFixture(nativeTemplate("beta", { "docs/beta.md": "# Beta\n" }));
    await using env = await sandbox();

    await installTemplate(
      env.project,
      { template: tplA.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    await installTemplate(
      env.project,
      { template: tplB.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    unlinkSync(join(env.project, baseFile("alpha")));
    writeFileSync(join(env.project, baseFile("beta")), json({ files: {} }));

    const out = recording(true);
    out.setCommand("status");
    const report = await runStatus(env.project, { json: true }, out);

    expect(report.ok).toBe(false);
    expect(report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ severity: "error", code: "MISSING_BASE", templateId: "alpha" }),
        expect.objectContaining({ severity: "error", code: "BASE_MISMATCH", templateId: "beta" }),
      ]),
    );
    const doc = v.parse(statusDocSchema, out.document());
    expect(doc.ok).toBe(false);
  });

  it("reports pending conflicts, split mode, and gitignored exclude drift", async () => {
    await using tplA = await createFixture(
      nativeTemplate("alpha", { "docs/alpha.md": "# Alpha\n" }),
    );
    await using tplB = await createFixture(nativeTemplate("beta", { "docs/beta.md": "# Beta\n" }));
    await using env = await sandbox({ files: { "README.md": "# Repo\n" } });

    await installTemplate(
      env.project,
      { template: tplA.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    await installTemplate(
      env.project,
      { template: tplB.path, gitignored: true, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    // Trigger pending conflicts, split mode, and exclude drift.
    await stageConflicts(
      env.project,
      [{ path: "docs/alpha.md", content: "conflict\n", binary: false }],
      { generate: null, command: "upgrade" },
    );
    writeFileSync(join(env.project, ".gitignore"), `${RECORD_FILE}\n`);
    const exclude = await readGitExclude(env.project);
    if (exclude !== null) writeFileSync(exclude.filePath, "");

    const report = await inspectStatus(env.project);
    expect(report.ok).toBe(false);
    expect(report.pendingConflicts).toEqual(["docs/alpha.md"]);
    expect(report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ severity: "warning", code: "PENDING_CONFLICTS" }),
        expect.objectContaining({ severity: "error", code: "SPLIT_MODE" }),
        expect.objectContaining({ severity: "error", code: "EXCLUDE_DRIFT" }),
      ]),
    );
  });

  it("reports MISSING_RULESYNC error when a rulesync template is installed without rulesync on PATH", async () => {
    await using tpl = await createFixture(
      rulesyncTemplate("team", {
        "rules/core.md": '---\nroot: true\ntargets: ["*"]\ndescription: "core"\n---\n# Team\n',
      }),
    );
    await using env = await sandbox();
    await installTemplate(
      env.project,
      {
        template: tpl.path,
        mode: "rulesync",
        rulesyncInstall: "global",
        generated: "ignore",
        harness: ["agentsmd"],
        yes: true,
        trust: true,
      },
      recording(),
      SETTINGS,
    );

    vi.stubEnv("PATH", pathWithoutRulesync());
    try {
      const report = await inspectStatus(env.project);
      expect(report.ok).toBe(false);
      expect(report.rulesync.needed).toBe(true);
      expect(report.rulesync.installed).toBe(false);
      expect(report.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ severity: "error", code: "MISSING_RULESYNC" }),
        ]),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("reports active managed config, unknown-key warnings, and non-destructive POLICY_DRIFT diagnostics", async () => {
    await using tpl = await createFixture(nativeTemplate("team", { "docs/team.md": "# Team\n" }));
    await using env = await sandbox();
    await installTemplate(
      env.project,
      { template: tpl.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    await using managed = await createFixture({
      "managed.json": json({
        futureTopLevel: true,
        policy: {
          allowedModes: ["rulesync"],
          blockedSources: ["local"],
          futurePolicyRule: "keep",
        },
      }),
    });
    const managedFile = join(managed.path, "managed.json");
    const before = readdirSync(join(env.project, OWNCTX_DIR));

    await withConfigPaths({ managedFile }, async () => {
      const jsonOut = recording(true);
      jsonOut.setCommand("status");
      const report = await runStatus(env.project, { json: true }, jsonOut);

      expect(report.ok).toBe(true);
      expect(report.managed).toEqual({ active: true, file: managedFile });
      expect(report.warnings).toEqual(
        expect.arrayContaining([
          expect.stringContaining("futureTopLevel"),
          expect.stringContaining("futurePolicyRule"),
        ]),
      );
      expect(report.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            severity: "warning",
            code: "POLICY_DRIFT",
            templateId: "team",
            message: expect.stringContaining("allowedModes"),
          }),
          expect.objectContaining({
            severity: "warning",
            code: "POLICY_DRIFT",
            templateId: "team",
            message: expect.stringContaining("source"),
          }),
        ]),
      );

      const doc = v.parse(statusDocSchema, jsonOut.document());
      expect(doc.ok).toBe(true);
      expect(doc.report.managed).toEqual({ active: true, file: managedFile });
      expect(doc.warnings).toEqual(
        expect.arrayContaining([expect.stringContaining("futureTopLevel")]),
      );

      const humanOut = recording(false);
      await runStatus(env.project, {}, humanOut);
      expect(humanOut.stdout()).toContain(`Managed config: active (${managedFile})`);
      expect(humanOut.stdout()).toContain("[warning] POLICY_DRIFT (team):");
      expect(humanOut.warnings()).toEqual(
        expect.arrayContaining([expect.stringContaining("futureTopLevel")]),
      );
    });

    expect(readdirSync(join(env.project, OWNCTX_DIR))).toEqual(before);
  });

  it("reports INVALID_RULESYNC_LOCAL_CONFIG warning when rulesync.local.jsonc is malformed", async () => {
    await using dir = await createFixture({ "rulesync.local.jsonc": "{ broken jsonc" });
    const report = await inspectStatus(dir.path);
    expect(report.installed).toBe(false);
    expect(report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ severity: "warning", code: "INVALID_RULESYNC_LOCAL_CONFIG" }),
      ]),
    );
  });
});
