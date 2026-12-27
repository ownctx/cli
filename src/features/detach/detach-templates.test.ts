// Feature tests for multi-template `ownctx detach [template...]`: implicit/partial detach, `--all`
// across persistence scopes, `--dry-run`/`--diff --json`, pending conflict refusal unless `--force`,
// preserving rendered files and `.ownctx/templates/`, and updating `info/exclude`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
import { readAllRecords } from "../../core/record.ts";
import {
  baseFile,
  OWNCTX_DIR,
  RECORD_FILE,
  RECORD_LOCAL_FILE,
  templateSetupFile,
} from "../../core/schemas/record-schema.ts";
import { installTemplate } from "../install/install-template.ts";
import { type DetachFlags, detachTemplates } from "./detach-templates.ts";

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
  withSetup = false,
): Record<string, string> {
  return {
    "manifest.json": json({
      id,
      version: "1.0.0",
      format: "claudecode",
      scope: "both",
      ownctx: ">=0.0.0",
      ...(withSetup ? { setup: "setup.md" } : {}),
      variables: {},
      files: [{ source: "" }],
    }),
    ...(withSetup ? { "setup.md": `# Setup ${id}\n` } : {}),
    ...Object.fromEntries(
      Object.entries(files).map(([path, content]) => [`files/${path}`, content]),
    ),
  };
}

describe("detachTemplates (ownctx detach)", () => {
  it("implicitly detaches the sole installed template, preserving rendered files and .ownctx/templates/", async () => {
    await using tpl = await createFixture(
      nativeTemplate("alpha", { "docs/alpha.md": "# Alpha\n" }, true),
    );
    await using env = await sandbox();
    await installTemplate(
      env.project,
      { template: tpl.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    // Seed a user-authored local template under .ownctx/templates/ that must survive detach.
    const localTplDir = join(env.project, OWNCTX_DIR, "templates", "custom");
    mkdirSync(localTplDir, { recursive: true });
    writeFileSync(join(localTplDir, "manifest.json"), "{}\n");

    expect(existsSync(join(env.project, templateSetupFile("alpha")))).toBe(true);

    const out = recording();
    out.setCommand("detach");
    const flags: DetachFlags = { yes: true };
    const result = await detachTemplates(env.project, flags, out);
    expect(result.applied).toBe(true);
    expect(result.detached).toEqual(["alpha"]);
    expect(result.remaining).toEqual([]);

    expect(existsSync(join(env.project, RECORD_FILE))).toBe(false);
    expect(existsSync(join(env.project, baseFile("alpha")))).toBe(false);
    expect(existsSync(join(env.project, templateSetupFile("alpha")))).toBe(false);
    // Rendered context and .ownctx/templates/ preserved!
    expect(readFileSync(join(env.project, "docs/alpha.md"), "utf8")).toBe("# Alpha\n");
    expect(existsSync(join(localTplDir, "manifest.json"))).toBe(true);
  });

  it("detaches 1 of 2 templates and refuses ambiguous detach off TTY with exit 2", async () => {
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

    await expect(detachTemplates(env.project, { yes: true }, recording())).rejects.toMatchObject({
      code: "AMBIGUOUS_TEMPLATE",
      exitCode: EXIT.usage,
    });

    const result = await detachTemplates(
      env.project,
      { templates: ["beta"], yes: true },
      recording(),
    );
    expect(result.applied).toBe(true);
    expect(result.detached).toEqual(["beta"]);
    expect(result.remaining).toEqual(["alpha"]);

    // Beta's metadata and exclude fence removed; rendered docs/beta.md and alpha's record remain!
    expect(existsSync(join(env.project, RECORD_LOCAL_FILE))).toBe(false);
    expect(existsSync(join(env.project, baseFile("beta")))).toBe(false);
    expect(readFileSync(join(env.project, "docs/beta.md"), "utf8")).toBe("# Beta\n");
    expect(readAllRecords(env.project, "0.0.0").templates.map((t) => t.id)).toEqual(["alpha"]);
    const exclude = await readGitExclude(env.project);
    expect(readIgnoreBlockEntries(exclude?.text ?? "", OWNCTX_IGNORE_MARKERS)).toEqual([]);
  });

  it("detaches all templates with --all and removes empty .ownctx/ while keeping all rendered files", async () => {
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

    const result = await detachTemplates(env.project, { all: true, yes: true }, recording());
    expect(result.applied).toBe(true);
    expect(result.detached).toEqual(["alpha", "beta"]);
    expect(result.remaining).toEqual([]);
    expect(existsSync(join(env.project, OWNCTX_DIR))).toBe(false);
    expect(readFileSync(join(env.project, "docs/alpha.md"), "utf8")).toBe("# Alpha\n");
    expect(readFileSync(join(env.project, "docs/beta.md"), "utf8")).toBe("# Beta\n");
  });

  it("previews --dry-run and --diff --json without deleting metadata on disk", async () => {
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
    out.setCommand("detach");
    const result = await detachTemplates(env.project, { diff: true, json: true }, out);
    expect(result.applied).toBe(false);
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(true);
    expect(existsSync(join(env.project, baseFile("alpha")))).toBe(true);
    const doc = v.parse(diffDocSchema, out.document());
    expect(doc.diffs.some((d) => d.path === RECORD_FILE)).toBe(true);
  });

  it("refuses when pending conflicts exist unless --force is passed", async () => {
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

    await stageConflicts(
      env.project,
      [{ path: "docs/alpha.md", content: "conflict\n", binary: false }],
      { generate: null, command: "upgrade" },
    );

    await expect(detachTemplates(env.project, { yes: true }, recording())).rejects.toMatchObject({
      code: "PENDING_CONFLICTS",
      exitCode: EXIT.failure,
    });
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(true);

    const forced = await detachTemplates(env.project, { yes: true, force: true }, recording());
    expect(forced.applied).toBe(true);
    expect(existsSync(join(env.project, RECORD_FILE))).toBe(false);
    expect(existsSync(stagingDir(env.project))).toBe(false);
  });
});
