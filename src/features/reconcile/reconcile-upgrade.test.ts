// Feature tests for multi-template `ownctx upgrade [template...]`: preserving local harness state,
// batch atomicity and hoisted `--force` conflict clearing, unified `results[]` JSON, coexistence
// `info/exclude` updates, and exit-2 refusal of single-template flags on 2+ targets.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import * as v from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { stageConflicts, stagingDir } from "../../core/conflicts.ts";
import { EXIT } from "../../core/exit.ts";
import {
  OWNCTX_IGNORE_MARKERS,
  readGitExclude,
  readIgnoreBlockEntries,
} from "../../core/ignore-block.ts";
import { BatchError, CliError } from "../../core/output.ts";
import { run } from "../../core/process.ts";
import { readAllRecords } from "../../core/record.ts";
import { baseFile, RECORD_FILE, RECORD_LOCAL_FILE } from "../../core/schemas/record-schema.ts";
import { CONFIG_FILE, LOCAL_CONFIG_FILE } from "../../engines/rulesync/rulesync-config.ts";
import { installTemplate } from "../install/install-template.ts";
import { runUpgrade } from "./reconcile-upgrade.ts";

const SETTINGS = { template: undefined, catalogs: [] as const, community: "" };
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

async function gitCommitAll(dir: string): Promise<void> {
  await run("git", ["init", "-q"], { cwd: dir });
  await run("git", ["add", "-A"], { cwd: dir });
  await run(
    "git",
    [
      "-c",
      "user.name=ownctx-test",
      "-c",
      "user.email=test@ownctx.invalid",
      "commit",
      "-q",
      "-m",
      "v1",
    ],
    { cwd: dir },
  );
}

const batchSuccessDocSchema = v.object({
  ok: v.literal(true),
  applied: v.boolean(),
  results: v.array(
    v.object({
      id: v.string(),
      persistence: v.picklist(["committed", "gitignored"]),
      ok: v.boolean(),
      applied: v.boolean(),
    }),
  ),
});

function nativeTemplate(
  id: string,
  version: string,
  files: Record<string, string>,
): Record<string, string> {
  return {
    "manifest.json": json({
      id,
      version,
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

function rulesyncTemplate(
  id: string,
  version: string,
  files: Record<string, string>,
): Record<string, string> {
  return {
    "manifest.json": json({
      id,
      version,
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

describe("multi-template runUpgrade", () => {
  it("refuses single-template flags (--to, --var) with exit 2 when targeting 2+ templates", async () => {
    await using tplA = await createFixture(nativeTemplate("alpha", "1.0.0", { "alpha.md": "a\n" }));
    await using tplB = await createFixture(nativeTemplate("beta", "1.0.0", { "beta.md": "b\n" }));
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

    await expect(
      runUpgrade(env.project, { to: "2.0.0", yes: true }, recording()),
    ).rejects.toMatchObject({
      code: "MULTI_TEMPLATE_FLAG",
      exitCode: EXIT.usage,
    });

    await expect(
      runUpgrade(env.project, { var: { prefix: "x" }, yes: true }, recording()),
    ).rejects.toMatchObject({
      code: "MULTI_TEMPLATE_FLAG",
      exitCode: EXIT.usage,
    });
  });

  it("upgrades 2 templates (committed + gitignored) cleanly with one unified results[] JSON document and updates info/exclude", async () => {
    await using tplA = await createFixture(
      nativeTemplate("alpha", "1.0.0", { "docs/alpha.md": "# Alpha v1\n" }),
    );
    await using tplB = await createFixture(
      nativeTemplate("beta", "1.0.0", { "docs/beta.md": "# Beta v1\n" }),
    );
    await gitCommitAll(tplA.path);
    await gitCommitAll(tplB.path);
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

    // Update both templates (beta also adds a new file that must be fenced in info/exclude).
    writeFileSync(
      join(tplA.path, "manifest.json"),
      json({
        id: "alpha",
        version: "1.1.0",
        format: "claudecode",
        scope: "both",
        ownctx: ">=0.0.0",
        variables: {},
        files: [{ source: "" }],
      }),
    );
    writeFileSync(join(tplA.path, "files/docs/alpha.md"), "# Alpha v2\n");

    writeFileSync(
      join(tplB.path, "manifest.json"),
      json({
        id: "beta",
        version: "1.1.0",
        format: "claudecode",
        scope: "both",
        ownctx: ">=0.0.0",
        variables: {},
        files: [{ source: "" }],
      }),
    );
    writeFileSync(join(tplB.path, "files/docs/beta.md"), "# Beta v2\n");
    writeFileSync(join(tplB.path, "files/docs/beta-extra.md"), "# Beta Extra\n");

    const out = recording(true);
    out.setCommand("upgrade");
    await runUpgrade(env.project, { yes: true, trust: true, force: true, json: true }, out);

    expect(readFileSync(join(env.project, "docs/alpha.md"), "utf8")).toBe("# Alpha v2\n");
    expect(readFileSync(join(env.project, "docs/beta.md"), "utf8")).toBe("# Beta v2\n");
    expect(readFileSync(join(env.project, "docs/beta-extra.md"), "utf8")).toBe("# Beta Extra\n");

    const records = readAllRecords(env.project, "0.0.0");
    expect(records.committed?.templates["alpha"]?.template.version).toBe("1.1.0");
    expect(records.local?.templates["beta"]?.template.version).toBe("1.1.0");
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(true);
    expect(existsSync(join(env.project, RECORD_LOCAL_FILE))).toBe(true);

    const exclude = await readGitExclude(env.project);
    const fenced = readIgnoreBlockEntries(exclude?.text ?? "", OWNCTX_IGNORE_MARKERS);
    expect(fenced).toContain("docs/beta-extra.md");

    const doc = v.parse(batchSuccessDocSchema, out.document());
    expect(doc.applied).toBe(true);
    expect(doc.results).toEqual([
      { id: "alpha", persistence: "committed", ok: true, applied: true },
      { id: "beta", persistence: "gitignored", ok: true, applied: true },
    ]);
  });

  it("keeps Template A updated atomically when Template B conflicts, staging one PROCEDURE.md and throwing BatchError (exit 1)", async () => {
    await using tplA = await createFixture(
      nativeTemplate("alpha", "1.0.0", { "docs/alpha.md": "line 1\n" }),
    );
    await using tplB = await createFixture(
      nativeTemplate("beta", "1.0.0", { "docs/beta.md": "line 1\n" }),
    );
    await gitCommitAll(tplA.path);
    await gitCommitAll(tplB.path);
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

    // Local edit to beta's file conflicts with beta's v2; alpha upgrades cleanly.
    writeFileSync(join(env.project, "docs/beta.md"), "local edit\n");
    writeFileSync(
      join(tplA.path, "manifest.json"),
      json({
        id: "alpha",
        version: "1.1.0",
        format: "claudecode",
        scope: "both",
        ownctx: ">=0.0.0",
        variables: {},
        files: [{ source: "" }],
      }),
    );
    writeFileSync(join(tplA.path, "files/docs/alpha.md"), "alpha v2\n");
    writeFileSync(
      join(tplB.path, "manifest.json"),
      json({
        id: "beta",
        version: "1.1.0",
        format: "claudecode",
        scope: "both",
        ownctx: ">=0.0.0",
        variables: {},
        files: [{ source: "" }],
      }),
    );
    writeFileSync(join(tplB.path, "files/docs/beta.md"), "upstream beta v2\n");

    let caught: unknown;
    try {
      await runUpgrade(env.project, { yes: true, trust: true, force: true }, recording());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BatchError);
    if (!(caught instanceof BatchError)) throw new Error("expected BatchError");
    expect(caught.exitCode).toBe(EXIT.failure);
    expect(caught.code).toBe("CONFLICTS");
    expect(caught.results).toHaveLength(2);
    expect(caught.results[0]).toMatchObject({ id: "alpha", ok: true, applied: true });
    expect(caught.results[1]).toMatchObject({
      id: "beta",
      ok: false,
      error: { code: "CONFLICTS" },
    });

    // Template A updated atomically; Template B kept local file and staged conflict.
    expect(readFileSync(join(env.project, "docs/alpha.md"), "utf8")).toBe("alpha v2\n");
    expect(readFileSync(join(env.project, "docs/beta.md"), "utf8")).toBe("local edit\n");
    expect(
      readAllRecords(env.project, "0.0.0").committed?.templates["alpha"]?.template.version,
    ).toBe("1.1.0");
    expect(existsSync(join(stagingDir(env.project), "files/docs/beta.md"))).toBe(true);
    const procedure = readFileSync(join(stagingDir(env.project), "PROCEDURE.md"), "utf8");
    expect(procedure).toContain("docs/beta.md");
  });

  it("hoists --force conflict clearing once before a batch so later templates never wipe earlier templates' newly staged conflicts", async () => {
    await using tplA = await createFixture(
      nativeTemplate("alpha", "1.0.0", { "docs/alpha.md": "alpha v1\n" }),
    );
    await using tplB = await createFixture(
      nativeTemplate("beta", "1.0.0", { "docs/beta.md": "beta v1\n" }),
    );
    await gitCommitAll(tplA.path);
    await gitCommitAll(tplB.path);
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

    // Seed a stale pre-existing conflict before the batch.
    await stageConflicts(env.project, [{ path: "stale.md", content: "stale\n", binary: false }], {
      generate: null,
      command: "upgrade",
    });
    expect(existsSync(join(stagingDir(env.project), "files/stale.md"))).toBe(true);

    // Alpha conflicts; Beta succeeds cleanly.
    writeFileSync(join(env.project, "docs/alpha.md"), "local alpha\n");
    writeFileSync(join(tplA.path, "files/docs/alpha.md"), "upstream alpha v2\n");
    writeFileSync(join(tplB.path, "files/docs/beta.md"), "upstream beta v2\n");

    let caught: unknown;
    try {
      await runUpgrade(env.project, { yes: true, trust: true, force: true }, recording());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BatchError);
    // Stale conflict was cleared once before the batch, while alpha's new conflict survived beta's run!
    expect(existsSync(join(stagingDir(env.project), "files/stale.md"))).toBe(false);
    expect(existsSync(join(stagingDir(env.project), "files/docs/alpha.md"))).toBe(true);
    expect(readFileSync(join(env.project, "docs/beta.md"), "utf8")).toBe("upstream beta v2\n");
  });

  it("keeps Template A updated atomically when Template B fails to fetch its source", async () => {
    await using tplA = await createFixture(
      nativeTemplate("alpha", "1.0.0", { "docs/alpha.md": "v1\n" }),
    );
    await using tplB = await createFixture(
      nativeTemplate("beta", "1.0.0", { "docs/beta.md": "v1\n" }),
    );
    await gitCommitAll(tplA.path);
    await gitCommitAll(tplB.path);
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

    // Update alpha, delete beta's source folder so beta fails lookup.
    writeFileSync(join(tplA.path, "files/docs/alpha.md"), "v2\n");
    rmSync(tplB.path, { recursive: true, force: true });

    let caught: unknown;
    try {
      await runUpgrade(env.project, { yes: true, trust: true, force: true }, recording());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BatchError);
    if (!(caught instanceof BatchError)) throw new Error("expected BatchError");
    expect(caught.code).toBe("UPGRADE_PARTIAL_FAILURE");
    expect(caught.exitCode).toBe(EXIT.failure);
    expect(caught.results[0]).toMatchObject({ id: "alpha", ok: true, applied: true });
    expect(caught.results[1]).toMatchObject({ id: "beta", ok: false, applied: false });
    expect(readFileSync(join(env.project, "docs/alpha.md"), "utf8")).toBe("v2\n");
    expect(readFileSync(join(env.project, "docs/beta.md"), "utf8")).toBe("v1\n");
  });

  it("reconciles deterministically for a contributor on a different local harness while syncing rulesync.local.jsonc and preserving tracked .gitignore", async () => {
    await using tpl = await createFixture(
      rulesyncTemplate("team", "1.0.0", {
        "rules/core.md": '---\nroot: true\ntargets: ["*"]\ndescription: "core"\n---\n# Core v1\n',
      }),
    );
    await gitCommitAll(tpl.path);
    const trackedGitignore = "node_modules/\n# team custom line\n";
    await using env = await sandbox({ files: { ".gitignore": trackedGitignore } });

    await installTemplate(
      env.project,
      {
        template: tpl.path,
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
    expect(existsSync(join(env.project, LOCAL_CONFIG_FILE))).toBe(true);
    expect(readFileSync(join(env.project, ".gitignore"), "utf8")).toBe(trackedGitignore);

    // Template v2 updates core rule AND adds a hooks.jsonc (adding "hooks" feature to rulesync.jsonc).
    writeFileSync(
      join(tpl.path, "manifest.json"),
      json({
        id: "team",
        version: "1.1.0",
        format: "rulesync",
        scope: "both",
        ownctx: ">=0.0.0",
        variables: {},
        files: [{ source: "" }],
      }),
    );
    writeFileSync(
      join(tpl.path, "files/rules/core.md"),
      '---\nroot: true\ntargets: ["*"]\ndescription: "core"\n---\n# Core v2\n',
    );
    writeFileSync(
      join(tpl.path, "files/hooks.jsonc"),
      json({ version: 1, hooks: { sessionStart: [{ command: "echo hi" }] } }),
    );

    const out = recording();
    out.setCommand("upgrade");
    await runUpgrade(env.project, { yes: true, trust: true, force: true }, out);

    // `.rulesync/` and `.ownctx/bases/team.json` updated cleanly, tracked `.gitignore` untouched.
    expect(readFileSync(join(env.project, ".rulesync/rules/core.md"), "utf8")).toContain(
      "# Core v2",
    );
    expect(readFileSync(join(env.project, baseFile("team")), "utf8")).toContain("# Core v2");
    expect(readFileSync(join(env.project, ".gitignore"), "utf8")).toBe(trackedGitignore);
    // `rulesync.jsonc` stays harness-neutral (no targets) with updated features, and `rulesync.local.jsonc` keeps cursor.
    const mainConfig = readFileSync(join(env.project, CONFIG_FILE), "utf8");
    expect(mainConfig).toContain('"hooks"');
    expect(mainConfig).not.toContain('"targets"');
    const localConfig = readFileSync(join(env.project, LOCAL_CONFIG_FILE), "utf8");
    expect(localConfig).toContain('"cursor"');
    expect(localConfig).toContain('"gitignoreDestination": "gitexclude"');
  });

  it("refuses unknown explicit template ID without writing", async () => {
    await using tpl = await createFixture(nativeTemplate("alpha", "1.0.0", { "alpha.md": "a\n" }));
    await using env = await sandbox();
    await installTemplate(
      env.project,
      { template: tpl.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    let caught: unknown;
    try {
      await runUpgrade(env.project, { templates: ["missing"], yes: true }, recording());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CliError);
    if (!(caught instanceof CliError)) throw new Error("expected CliError");
    expect(caught.code).toBe("TEMPLATE_NOT_FOUND");
    expect(caught.message).toContain("alpha");
  });
});
