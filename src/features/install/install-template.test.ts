// Feature tests for multi-template install, mixed rulesync/native shared JSON preservation,
// strict non-merged file ownership collision detection, bare-install / duplicate refusals, variadic
// batch install, and user-scope multi-template `.ownctx/generated.json` ownership.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { sandbox } from "../../../test/helpers/sandbox.ts";
import { readUserOutputs } from "../../core/user-outputs.ts";
import { readJsonc } from "../../core/jsonc.ts";
import { readAllRecords } from "../../core/record.ts";
import { baseFile, RECORD_FILE, templateSetupFile } from "../../core/schemas/record-schema.ts";
import { installTemplates } from "./install-batch.ts";
import { installTemplate } from "./install-template.ts";

const SETTINGS = { template: undefined, catalogs: [] as const, community: "" };
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

function nativeTemplate(
  id: string,
  files: Record<string, string>,
  extra: Record<string, unknown> = {},
): Record<string, string> {
  const fileEntries = extra["files"] ?? [{ source: "" }];
  return {
    "manifest.json": json({
      id,
      version: "1.0.0",
      format: "claudecode",
      scope: "both",
      ownctx: ">=0.0.0",
      variables: {},
      ...extra,
      files: fileEntries,
    }),
    ...Object.fromEntries(
      Object.entries(files).map(([path, content]) => [`files/${path}`, content]),
    ),
  };
}

function rulesyncTemplate(
  id: string,
  files: Record<string, string>,
  extra: Record<string, unknown> = {},
): Record<string, string> {
  return {
    "manifest.json": json({
      id,
      version: "1.0.0",
      format: "rulesync",
      scope: "both",
      ownctx: ">=0.0.0",
      variables: {},
      files: [{ source: "" }],
      ...extra,
    }),
    ...Object.fromEntries(
      Object.entries(files).map(([path, content]) => [`files/${path}`, content]),
    ),
  };
}

describe("multi-template install and clean-slate metadata", () => {
  it("installs two native templates into multi-template record.json, per-template bases and setup prompts, and refuses bare/duplicate installs", async () => {
    await using tplA = await createFixture({
      ...nativeTemplate("alpha", { "docs/alpha.md": "# Alpha\n" }, { setup: "setup.md" }),
      "setup.md": "# Setup Alpha\n",
    });
    await using tplB = await createFixture({
      ...nativeTemplate("beta", { "docs/beta.md": "# Beta\n" }, { setup: "setup.md" }),
      "setup.md": "# Setup Beta\n",
    });
    await using project = await createFixture({});

    const first = await installTemplate(
      project.path,
      { template: tplA.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    expect(first?.id).toBe("alpha");
    expect(first?.setupFiles).toEqual([templateSetupFile("alpha")]);

    const second = await installTemplate(
      project.path,
      { template: tplB.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    expect(second?.id).toBe("beta");
    expect(second?.setupFiles).toEqual([templateSetupFile("beta")]);

    const records = readAllRecords(project.path, "0.1.0");
    expect(records.templates.map((t) => t.id)).toEqual(["alpha", "beta"]);
    expect(records.committed?.rulesync).toBeUndefined();
    expect(records.committed?.templates["alpha"]?.mode).toBe("native");
    expect(records.committed?.templates["alpha"]?.harnesses).toEqual(["claudecode"]);
    expect(existsSync(join(project.path, baseFile("alpha")))).toBe(true);
    expect(existsSync(join(project.path, baseFile("beta")))).toBe(true);
    expect(existsSync(join(project.path, templateSetupFile("alpha")))).toBe(true);
    expect(existsSync(join(project.path, templateSetupFile("beta")))).toBe(true);

    // Bare install on an already-initialized directory refuses naming local, install <template>, reconfigure.
    await expect(
      installTemplate(project.path, { yes: true }, recording(), SETTINGS),
    ).rejects.toMatchObject({
      code: "TEMPLATES_ALREADY_INSTALLED",
      message: expect.stringMatching(
        /ownctx local.*ownctx install <template>.*ownctx reconfigure/u,
      ),
    });

    // Duplicate template ID refuses unless --force.
    await expect(
      installTemplate(
        project.path,
        { template: tplA.path, yes: true, trust: true },
        recording(),
        SETTINGS,
      ),
    ).rejects.toMatchObject({ code: "DUPLICATE_TEMPLATE" });

    // Re-installing with --force does not recreate already-enabled template setup prompt even if user removed it.
    writeFileSync(join(tplA.path, "files/docs/alpha.md"), "# Alpha v2\n");
    const forced = await installTemplate(
      project.path,
      { template: tplA.path, yes: true, trust: true, force: true },
      recording(),
      SETTINGS,
    );
    expect(forced?.id).toBe("alpha");
    expect(forced?.setupFiles).toEqual([]);
    expect(readFileSync(join(project.path, "docs/alpha.md"), "utf8")).toBe("# Alpha v2\n");
  });

  it("emits one unified results[] JSON document for variadic multi-template installTemplates", async () => {
    await using tplA = await createFixture(nativeTemplate("alpha", { "alpha.md": "# A\n" }));
    await using tplB = await createFixture(nativeTemplate("beta", { "beta.md": "# B\n" }));
    await using project = await createFixture({});
    const out = recording(true);
    out.setCommand("install");

    const batch = await installTemplates({
      root: project.path,
      templates: [tplA.path, tplB.path],
      flags: { yes: true, trust: true, json: true },
      out,
      settings: SETTINGS,
    });

    expect(batch.ok).toBe(true);
    expect(out.document()).toMatchObject({
      ok: true,
      applied: true,
      results: [
        expect.objectContaining({ id: "alpha", ok: true }),
        expect.objectContaining({ id: "beta", ok: true }),
      ],
    });
    expect(readAllRecords(project.path, "0.1.0").templates.map((t) => t.id)).toEqual([
      "alpha",
      "beta",
    ]);
  });
});

describe("non-merged file ownership collision detection", () => {
  it("refuses direct non-merged collision naming owning template and path, and allows --force transfer", async () => {
    await using tplA = await createFixture(nativeTemplate("alpha", { "shared.md": "# From A\n" }));
    await using tplB = await createFixture(nativeTemplate("beta", { "shared.md": "# From B\n" }));
    await using project = await createFixture({});

    await installTemplate(
      project.path,
      { template: tplA.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    await expect(
      installTemplate(
        project.path,
        { template: tplB.path, yes: true, trust: true },
        recording(),
        SETTINGS,
      ),
    ).rejects.toMatchObject({
      code: "FILE_OWNERSHIP_COLLISION",
      exitCode: 1,
      message: expect.stringMatching(/shared\.md \(owned by alpha\)/u),
    });

    const forceOut = recording();
    const forced = await installTemplate(
      project.path,
      { template: tplB.path, yes: true, trust: true, force: true },
      forceOut,
      SETTINGS,
    );
    expect(forced?.id).toBe("beta");
    expect(forceOut.warnings().some((w) => w.includes("shared.md (owned by alpha)"))).toBe(true);
  });

  it("refuses cross-mode runtime collision when a native template targets a path generated by an installed rulesync template", async () => {
    await using rsTpl = await createFixture(
      rulesyncTemplate("rs-pack", {
        "rules/overview.md":
          '---\nroot: true\ntargets: ["*"]\ndescription: "overview"\n---\n# Root\n',
      }),
    );
    await using natTpl = await createFixture(
      nativeTemplate("nat-pack", { "CLAUDE.md": "# Native CLAUDE\n" }),
    );
    await using env = await sandbox({});

    await installTemplate(
      env.project,
      {
        template: rsTpl.path,
        mode: "rulesync",
        rulesyncInstall: "global",
        generated: "commit",
        harness: ["claudecode"],
        yes: true,
        trust: true,
      },
      recording(),
      SETTINGS,
    );

    await expect(
      installTemplate(
        env.project,
        { template: natTpl.path, yes: true, trust: true },
        recording(),
        SETTINGS,
      ),
    ).rejects.toMatchObject({
      code: "FILE_OWNERSHIP_COLLISION",
      exitCode: 1,
      message: expect.stringMatching(/CLAUDE\.md \(owned by rs-pack\)/u),
    });
  }, 60_000);
});

describe("mixed rulesync and native composition with shared JSON preservation", () => {
  it("preserves native template shared JSON entries and user entries when rulesync generate runs", async () => {
    await using natTpl = await createFixture(
      nativeTemplate(
        "nat-hooks",
        {
          ".claude/settings.json": json({
            env: { NATIVE_FLAG: "on" },
            hooks: {
              PreToolUse: [{ hooks: [{ type: "command", command: "echo native-pre" }] }],
            },
          }),
        },
        {
          files: [
            {
              source: ".claude/settings.json",
              merge: { env: { "*": "keyed" }, hooks: { "*": "items" }, "*": "keyed" },
            },
          ],
        },
      ),
    );
    await using rsTpl = await createFixture(
      rulesyncTemplate("rs-hooks", {
        "rules/core.md": '---\nroot: true\ntargets: ["*"]\ndescription: "core"\n---\n# Core\n',
        "hooks.jsonc": json({
          version: 1,
          hooks: { stop: [{ command: "echo rulesync-stop" }] },
        }),
      }),
    );
    await using env = await sandbox({
      files: {
        ".claude/settings.json": json({
          env: { USER_FLAG: "keep" },
        }),
      },
    });

    await installTemplate(
      env.project,
      { template: natTpl.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    await installTemplate(
      env.project,
      {
        template: rsTpl.path,
        mode: "rulesync",
        rulesyncInstall: "global",
        generated: "commit",
        harness: ["claudecode"],
        yes: true,
        trust: true,
      },
      recording(),
      SETTINGS,
    );

    const settings = readJsonc(
      readFileSync(join(env.project, ".claude/settings.json"), "utf8"),
      ".claude/settings.json",
    );
    expect(settings).toMatchObject({
      env: { USER_FLAG: "keep", NATIVE_FLAG: "on" },
      hooks: {
        PreToolUse: expect.any(Array),
        Stop: expect.any(Array),
      },
    });
    expect(readAllRecords(env.project, "0.1.0").templates.map((t) => t.id)).toEqual([
      "nat-hooks",
      "rs-hooks",
    ]);
  }, 60_000);

  it("supports mixed rulesync and native templates in user scope with per-template generated.json ownership", async () => {
    await using rsTpl = await createFixture(
      rulesyncTemplate("rs-user", {
        "rules/u.md": '---\nroot: true\ntargets: ["*"]\ndescription: "user"\n---\n# User\n',
      }),
    );
    await using natTpl = await createFixture(
      nativeTemplate("nat-user", { "personal-note.md": "# Personal\n" }),
    );
    await using env = await sandbox({});
    const userDir = join(env.project, "user-root");

    await installTemplate(
      userDir,
      {
        template: rsTpl.path,
        scope: "user",
        mode: "rulesync",
        rulesyncInstall: "global",
        harness: ["claudecode"],
        yes: true,
        trust: true,
      },
      recording(),
      SETTINGS,
    );
    await installTemplate(
      userDir,
      {
        template: natTpl.path,
        scope: "user",
        yes: true,
        trust: true,
      },
      recording(),
      SETTINGS,
    );

    const records = readAllRecords(userDir, "0.1.0");
    expect(records.scope).toBe("user");
    expect(records.templates.map((t) => t.id)).toEqual(["nat-user", "rs-user"]);
    expect(existsSync(join(userDir, RECORD_FILE))).toBe(true);
    const generated = readUserOutputs(userDir);
    expect(generated.size).toBeGreaterThan(0);
    for (const entry of generated.values()) {
      expect(entry.templates).toEqual(["rs-user"]);
    }
    // Verify we can overwrite a file without crashing and userDir has both bases.
    writeFileSync(join(userDir, "personal-note.md"), "# Personal\n");
    expect(existsSync(join(userDir, baseFile("nat-user")))).toBe(true);
    expect(existsSync(join(userDir, baseFile("rs-user")))).toBe(true);
  }, 60_000);
});
