// Feature tests for safe-by-default multi-template `ownctx uninstall`: staging modified files,
// `--discard-edits`, invalid base + `--force`, partial vs last `rulesync` removal and teardown,
// `info/exclude` cleanup, user-scope protection, and `--diff --json` preview.
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import * as v from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { stagingDir } from "../../core/conflicts.ts";
import { EXIT } from "../../core/exit.ts";
import {
  OWNCTX_IGNORE_MARKERS,
  readGitExclude,
  readIgnoreBlockEntries,
} from "../../core/ignore-block.ts";
import { CliError } from "../../core/output.ts";
import { readAllRecords } from "../../core/record.ts";
import { baseFile, RECORD_FILE, RECORD_LOCAL_FILE } from "../../core/schemas/record-schema.ts";
import { CONFIG_FILE, LOCAL_CONFIG_FILE } from "../../engines/rulesync/rulesync-config.ts";
import { installTemplate } from "../install/install-template.ts";
import { uninstallTemplates } from "./uninstall-templates.ts";

const SETTINGS = { template: undefined, catalogs: [] as const, community: "" };
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const diffDocSchema = v.object({
  ok: v.literal(true),
  applied: v.literal(false),
  diffs: v.array(v.object({ path: v.string(), patch: v.string() })),
});

function nativeTemplate(
  id: string,
  files: Record<string, string>,
  extraFilesEntries: readonly Record<string, unknown>[] = [],
): Record<string, string> {
  return {
    "manifest.json": json({
      id,
      version: "1.0.0",
      format: "claudecode",
      scope: "both",
      ownctx: ">=0.0.0",
      variables: {},
      files: extraFilesEntries.length > 0 ? extraFilesEntries : [{ source: "" }],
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

describe("uninstallTemplates (safe default, --discard-edits, base verification)", () => {
  it("preserves locally modified template files by default on --yes, stages them in .ownctx/conflicts/, and exits 1", async () => {
    await using tpl = await createFixture(
      nativeTemplate("alpha", {
        "docs/clean.md": "# Clean\n",
        "docs/edited.md": "# Original\n",
      }),
    );
    await using env = await sandbox();
    await installTemplate(
      env.project,
      { template: tpl.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    writeFileSync(join(env.project, "docs/edited.md"), "# Original\nlocal team addition\n");

    let caught: unknown;
    try {
      await uninstallTemplates(env.project, { yes: true }, recording());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CliError);
    if (!(caught instanceof CliError)) throw new Error("expected CliError");
    expect(caught.code).toBe("CONFLICTS");
    expect(caught.exitCode).toBe(EXIT.failure);

    // Clean file and metadata removed; edited file intact on disk and staged with PROCEDURE.md.
    expect(existsSync(join(env.project, "docs/clean.md"))).toBe(false);
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(false);
    expect(existsSync(join(env.project, baseFile("alpha")))).toBe(false);
    expect(readFileSync(join(env.project, "docs/edited.md"), "utf8")).toBe(
      "# Original\nlocal team addition\n",
    );
    expect(readFileSync(join(stagingDir(env.project), "files/docs/edited.md"), "utf8")).toBe(
      "# Original\n",
    );
    expect(readFileSync(join(stagingDir(env.project), "PROCEDURE.md"), "utf8")).toContain(
      "--discard-edits",
    );
  });

  it("deletes exclusively owned modified files with a stderr warning on --discard-edits while preserving remaining template files and shared JSON entries", async () => {
    const mergeManifest = [
      { source: "docs/" },
      {
        source: ".claude/settings.json",
        merge: { permissions: { "*": "items" }, "*": "keyed" },
      },
    ];
    await using tplA = await createFixture(
      nativeTemplate(
        "alpha",
        {
          "docs/alpha.md": "# Alpha\n",
          ".claude/settings.json": json({
            permissions: { allow: ["Bash(shared)", "Bash(only-alpha)"] },
          }),
        },
        mergeManifest,
      ),
    );
    await using tplB = await createFixture(
      nativeTemplate(
        "beta",
        {
          "docs/beta.md": "# Beta\n",
          ".claude/settings.json": json({
            permissions: { allow: ["Bash(shared)", "Bash(only-beta)"] },
          }),
        },
        mergeManifest,
      ),
    );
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

    // Locally modify alpha's file and add a user entry to shared settings.json.
    writeFileSync(join(env.project, "docs/alpha.md"), "# Alpha edited\n");
    const settingsPath = join(env.project, ".claude/settings.json");
    writeFileSync(
      settingsPath,
      json({
        model: "user-model",
        permissions: { allow: ["Bash(shared)", "Bash(only-alpha)", "Bash(only-beta)"] },
      }),
    );

    // Off-TTY without template or --all refuses with AMBIGUOUS_TEMPLATE (exit 2).
    await expect(uninstallTemplates(env.project, { yes: true }, recording())).rejects.toMatchObject(
      {
        code: "AMBIGUOUS_TEMPLATE",
        exitCode: EXIT.usage,
      },
    );

    const out = recording();
    out.setCommand("uninstall");
    const applied = await uninstallTemplates(
      env.project,
      { templates: ["alpha"], yes: true, discardEdits: true },
      out,
    );
    expect(applied).toBe(true);
    expect(out.warnings().some((line) => line.includes("docs/alpha.md"))).toBe(true);

    // Alpha's edited file and base removed; Beta's files, base, shared entry, and user entry preserved.
    expect(existsSync(join(env.project, "docs/alpha.md"))).toBe(false);
    expect(existsSync(join(env.project, baseFile("alpha")))).toBe(false);
    expect(readFileSync(join(env.project, "docs/beta.md"), "utf8")).toBe("# Beta\n");
    expect(existsSync(join(env.project, baseFile("beta")))).toBe(true);
    const remainingSettings = readFileSync(settingsPath, "utf8");
    expect(remainingSettings).toContain("user-model");
    expect(remainingSettings).toContain("Bash(shared)");
    expect(remainingSettings).toContain("Bash(only-beta)");
    expect(remainingSettings).not.toContain("Bash(only-alpha)");
    expect(readAllRecords(env.project, "0.0.0").templates.map((t) => t.id)).toEqual(["beta"]);
  });

  it("refuses uninstall when base is missing or hash-mismatched, and removes only .ownctx/ metadata under --force", async () => {
    await using tpl = await createFixture(
      nativeTemplate("alpha", { "docs/alpha.md": "# Alpha\n" }),
    );
    await using env = await sandbox();
    await installTemplate(
      env.project,
      { template: tpl.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    unlinkSync(join(env.project, baseFile("alpha")));

    await expect(uninstallTemplates(env.project, { yes: true }, recording())).rejects.toMatchObject(
      {
        code: "INVALID_BASE",
        exitCode: EXIT.failure,
      },
    );
    expect(existsSync(join(env.project, "docs/alpha.md"))).toBe(true);
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(true);

    const out = recording();
    const applied = await uninstallTemplates(env.project, { yes: true, force: true }, out);
    expect(applied).toBe(true);
    expect(out.warnings().some((line) => line.includes("--force"))).toBe(true);
    expect(existsSync(join(env.project, "docs/alpha.md"))).toBe(true);
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(false);
  });

  it("previews structured diffs on --diff --json without deleting any files", async () => {
    await using tpl = await createFixture(
      nativeTemplate("alpha", { "docs/alpha.md": "# Alpha\n" }),
    );
    await using env = await sandbox();
    await installTemplate(
      env.project,
      { template: tpl.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    const out = recording(true);
    out.setCommand("uninstall");
    const applied = await uninstallTemplates(env.project, { diff: true, json: true }, out);
    expect(applied).toBe(false);
    expect(existsSync(join(env.project, "docs/alpha.md"))).toBe(true);
    const doc = v.parse(diffDocSchema, out.document());
    expect(doc.diffs.some((d) => d.path === "docs/alpha.md")).toBe(true);
  });
});

describe("uninstallTemplates (partial vs last rulesync removal, gitignored exclude, user scope)", () => {
  it("keeps remaining rulesync template's fences/config and recomputes features on partial removal, then tears down on last removal", async () => {
    await using tplA = await createFixture(
      rulesyncTemplate("pack-a", {
        "rules/a.md": '---\nroot: true\ntargets: ["*"]\ndescription: "a"\n---\n# Pack A\n',
      }),
    );
    await using tplB = await createFixture(
      rulesyncTemplate("pack-b", {
        "rules/b.md": '---\ntargets: ["*"]\ndescription: "b"\n---\n# Pack B\n',
        "hooks.jsonc": json({ version: 1, hooks: { sessionStart: [{ command: "echo b" }] } }),
      }),
    );
    await using env = await sandbox();
    await installTemplate(
      env.project,
      {
        template: tplA.path,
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
    await installTemplate(
      env.project,
      {
        template: tplB.path,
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

    expect(readFileSync(join(env.project, CONFIG_FILE), "utf8")).toContain('"hooks"');
    expect(existsSync(join(env.project, "AGENTS.md"))).toBe(true);

    // 1. Uninstall pack-b while pack-a remains: rulesync.jsonc stays with "hooks" dropped, AGENTS.md regenerated for pack-a!
    const appliedB = await uninstallTemplates(
      env.project,
      { templates: ["pack-b"], yes: true },
      recording(),
    );
    expect(appliedB).toBe(true);
    expect(existsSync(join(env.project, ".rulesync/rules/b.md"))).toBe(false);
    expect(existsSync(join(env.project, ".rulesync/hooks.jsonc"))).toBe(false);
    expect(existsSync(join(env.project, ".rulesync/rules/a.md"))).toBe(true);
    expect(existsSync(join(env.project, CONFIG_FILE))).toBe(true);
    expect(existsSync(join(env.project, LOCAL_CONFIG_FILE))).toBe(true);
    expect(readFileSync(join(env.project, CONFIG_FILE), "utf8")).not.toContain('"hooks"');
    expect(readFileSync(join(env.project, "AGENTS.md"), "utf8")).toContain("# Pack A");

    // 2. Uninstall the LAST rulesync template (pack-a): rulesync.jsonc, rulesync.local.jsonc, and generated copies tear down cleanly!
    const appliedA = await uninstallTemplates(
      env.project,
      { templates: ["pack-a"], yes: true },
      recording(),
    );
    expect(appliedA).toBe(true);
    expect(existsSync(join(env.project, CONFIG_FILE))).toBe(false);
    expect(existsSync(join(env.project, LOCAL_CONFIG_FILE))).toBe(false);
    expect(existsSync(join(env.project, ".rulesync/rules/a.md"))).toBe(false);
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(false);
  });

  it("strips only the uninstalled gitignored template's info/exclude entries while keeping another gitignored template fenced", async () => {
    await using tplA = await createFixture(
      nativeTemplate("personal-a", { "docs/personal-a.md": "# A\n" }),
    );
    await using tplB = await createFixture(
      nativeTemplate("personal-b", { "docs/personal-b.md": "# B\n" }),
    );
    await using env = await sandbox({ files: { "README.md": "# Repo\n" } });

    await installTemplate(
      env.project,
      { template: tplA.path, gitignored: true, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    await installTemplate(
      env.project,
      { template: tplB.path, gitignored: true, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    await uninstallTemplates(env.project, { templates: ["personal-a"], yes: true }, recording());

    expect(existsSync(join(env.project, "docs/personal-a.md"))).toBe(false);
    expect(existsSync(join(env.project, "docs/personal-b.md"))).toBe(true);
    expect(existsSync(join(env.project, RECORD_LOCAL_FILE))).toBe(true);

    const exclude = await readGitExclude(env.project);
    const fenced = readIgnoreBlockEntries(exclude?.text ?? "", OWNCTX_IGNORE_MARKERS);
    expect(fenced).not.toContain("docs/personal-a.md");
    expect(fenced).not.toContain(baseFile("personal-a"));
    expect(fenced).toContain("docs/personal-b.md");
    expect(fenced).toContain(RECORD_LOCAL_FILE);
  });

  it("preserves shared user-scope config files and never prunes protected user harness roots", async () => {
    await using tpl = await createFixture(
      nativeTemplate(
        "user-pack",
        {
          ".claude/settings.json": json({
            permissions: { allow: ["Bash(user-tpl)"] },
          }),
          ".claude/sub/note.md": "# Note\n",
        },
        [
          { source: ".claude/sub/" },
          {
            source: ".claude/settings.json",
            merge: { permissions: { "*": "items" }, "*": "keyed" },
          },
        ],
      ),
    );
    await using env = await sandbox();
    // Use sandbox's fake HOME directly so ~/.claude is a protected user root.
    const userRoot = env.home;
    mkdirSync(join(userRoot, ".claude"), { recursive: true });
    await installTemplate(
      userRoot,
      { template: tpl.path, user: true, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    const applied = await uninstallTemplates(userRoot, { user: true, yes: true }, recording());
    expect(applied).toBe(true);
    // Non-shared nested file removed and its empty subdir pruned, while shared user config and ~/.claude root survive!
    expect(existsSync(join(userRoot, ".claude/sub/note.md"))).toBe(false);
    expect(existsSync(join(userRoot, ".claude/sub"))).toBe(false);
    expect(existsSync(join(userRoot, ".claude"))).toBe(true);
    expect(existsSync(join(userRoot, ".claude/settings.json"))).toBe(true);
    expect(readFileSync(join(userRoot, ".claude/settings.json"), "utf8")).not.toContain(
      "Bash(user-tpl)",
    );
  });

  it("preserves arbitrary direct child harness roots in user scope while pruning empty ~/.rulesync", async () => {
    await using tpl = await createFixture(
      nativeTemplate(
        "user-generic-roots",
        {
          ".freehand/sub/note.md": "# Note\n",
          ".rulesync/rules/rule.md": "# Rule\n",
        },
        [{ source: ".freehand/sub/" }, { source: ".rulesync/rules/" }],
      ),
    );
    await using env = await sandbox();
    const userRoot = env.home;
    await installTemplate(
      userRoot,
      { template: tpl.path, user: true, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    const applied = await uninstallTemplates(userRoot, { user: true, yes: true }, recording());
    expect(applied).toBe(true);
    expect(existsSync(join(userRoot, ".freehand/sub/note.md"))).toBe(false);
    expect(existsSync(join(userRoot, ".freehand/sub"))).toBe(false);
    expect(existsSync(join(userRoot, ".freehand"))).toBe(true);
    expect(existsSync(join(userRoot, ".rulesync/rules/rule.md"))).toBe(false);
    expect(existsSync(join(userRoot, ".rulesync/rules"))).toBe(false);
    expect(existsSync(join(userRoot, ".rulesync"))).toBe(false);
  });

  it("does not apply user-scope root protection during project-scope uninstall", async () => {
    await using tpl = await createFixture(
      nativeTemplate(
        "project-no-user-protection",
        {
          ".freehand/sub/note.md": "# Note\n",
        },
        [{ source: ".freehand/sub/" }],
      ),
    );
    await using env = await sandbox();
    await installTemplate(
      env.home,
      { template: tpl.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    const applied = await uninstallTemplates(
      env.home,
      { scope: "project", yes: true },
      recording(),
    );
    expect(applied).toBe(true);
    expect(existsSync(join(env.home, ".freehand/sub/note.md"))).toBe(false);
    expect(existsSync(join(env.home, ".freehand/sub"))).toBe(false);
    expect(existsSync(join(env.home, ".freehand"))).toBe(false);
  });
});
