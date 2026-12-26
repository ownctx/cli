// Feature tests for `ownctx module add`, `remove`, and `list` across multiple installed templates:
// read-only listing, unique auto-resolution, ambiguous off-TTY refusal naming `--template <id>`,
// `.ownctx/setup/<id>/<module>.md`, edited-file protection, and shared JSON entry protection.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { recording } from "../../../test/helpers/recording.ts";
import { readJsonc } from "../../core/jsonc.ts";
import { templateModuleSetupFile } from "../../core/schemas/record-schema.ts";
import { changeModule, listModules } from "./install-module.ts";
import { installTemplate } from "./install-template.ts";

const SETTINGS = { template: undefined, catalogs: [] as const, community: "" };
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

describe("multi-template module add, remove, and list", () => {
  it("lists modules read-only, auto-resolves unique modules, refuses ambiguous modules off-TTY naming --template, and protects edited & shared JSON entries on remove", async () => {
    await using tplA = await createFixture({
      "manifest.json": json({
        id: "alpha",
        version: "1.0.0",
        format: "claudecode",
        ownctx: ">=0.0.0",
        modules: {
          "only-a": { description: "Alpha-only module", setup: "mod-only-a.md" },
          "shared-mod": { description: "Shared module name in alpha" },
        },
        variables: {},
        files: [
          { source: "core-a.md" },
          { source: "only-a.md", module: "only-a" },
          {
            source: ".claude/settings.json",
            module: "only-a",
            merge: { env: { "*": "keyed" }, "*": "keyed" },
          },
          { source: "shared-a.md", module: "shared-mod" },
        ],
      }),
      "mod-only-a.md": "# Setup only-a\n",
      "files/core-a.md": "# Core A\n",
      "files/only-a.md": "# Only A\n",
      "files/.claude/settings.json": json({ env: { SHARED_KEY: "both", ONLY_A_KEY: "a" } }),
      "files/shared-a.md": "# Shared A\n",
    });
    await using tplB = await createFixture({
      "manifest.json": json({
        id: "beta",
        version: "1.0.0",
        format: "claudecode",
        ownctx: ">=0.0.0",
        modules: {
          "shared-mod": { description: "Shared module name in beta" },
        },
        variables: {},
        files: [
          { source: "core-b.md" },
          {
            source: ".claude/settings.json",
            merge: { env: { "*": "keyed" }, "*": "keyed" },
          },
          { source: "shared-b.md", module: "shared-mod" },
        ],
      }),
      "files/core-b.md": "# Core B\n",
      "files/.claude/settings.json": json({ env: { SHARED_KEY: "both", ONLY_B_KEY: "b" } }),
      "files/shared-b.md": "# Shared B\n",
    });
    await using project = await createFixture({});

    await installTemplate(
      project.path,
      { template: tplA.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );
    await installTemplate(
      project.path,
      { template: tplB.path, yes: true, trust: true },
      recording(),
      SETTINGS,
    );

    // listModules reports all installed templates and their modules without modifying disk.
    const listed = await listModules(project.path, {}, recording());
    expect(listed).toEqual([
      {
        id: "alpha",
        persistence: "committed",
        modules: [
          { name: "only-a", active: false, description: "Alpha-only module" },
          { name: "shared-mod", active: false, description: "Shared module name in alpha" },
        ],
      },
      {
        id: "beta",
        persistence: "committed",
        modules: [{ name: "shared-mod", active: false, description: "Shared module name in beta" }],
      },
    ]);

    // Auto-resolves `only-a` uniquely to `alpha` and writes `.ownctx/setup/alpha/only-a.md`.
    const added = await changeModule({
      root: project.path,
      change: { module: "only-a", on: true },
      flags: { yes: true, trust: true },
      out: recording(),
      settings: SETTINGS,
    });
    expect(added).toEqual({
      applied: true,
      templateId: "alpha",
      setupFiles: [templateModuleSetupFile("alpha", "only-a")],
    });
    expect(existsSync(join(project.path, templateModuleSetupFile("alpha", "only-a")))).toBe(true);
    expect(
      readJsonc(
        readFileSync(join(project.path, ".claude/settings.json"), "utf8"),
        ".claude/settings.json",
      ),
    ).toEqual({
      env: { SHARED_KEY: "both", ONLY_B_KEY: "b", ONLY_A_KEY: "a" },
    });

    // Ambiguous module off-TTY refuses naming `--template <id>`.
    await expect(
      changeModule({
        root: project.path,
        change: { module: "shared-mod", on: true },
        flags: { yes: true, trust: true },
        out: recording(),
        settings: SETTINGS,
      }),
    ).rejects.toMatchObject({
      code: "AMBIGUOUS_TEMPLATE",
      exitCode: 2,
      message: expect.stringMatching(/--template <id>/u),
    });

    // Disambiguating with `--template beta` succeeds.
    const addedBeta = await changeModule({
      root: project.path,
      change: { module: "shared-mod", on: true },
      flags: { template: "beta", yes: true, trust: true },
      out: recording(),
      settings: SETTINGS,
    });
    expect(addedBeta?.applied).toBe(true);
    expect(addedBeta?.templateId).toBe("beta");
    expect(existsSync(join(project.path, "shared-b.md"))).toBe(true);

    // Editing `only-a.md` blocks `module remove only-a` unless `--force` is passed.
    writeFileSync(join(project.path, "only-a.md"), "# Hand-edited\n");
    await expect(
      changeModule({
        root: project.path,
        change: { module: "only-a", on: false },
        flags: { yes: true },
        out: recording(),
        settings: SETTINGS,
      }),
    ).rejects.toMatchObject({ code: "EDITED_FILES" });

    // Restore unmodified file, remove `only-a`: deletes file & setup prompt, preserves SHARED_KEY owned by `beta`!
    writeFileSync(join(project.path, "only-a.md"), "# Only A\n");
    const removed = await changeModule({
      root: project.path,
      change: { module: "only-a", on: false },
      flags: { yes: true },
      out: recording(),
      settings: SETTINGS,
    });
    expect(removed?.applied).toBe(true);
    expect(existsSync(join(project.path, "only-a.md"))).toBe(false);
    expect(existsSync(join(project.path, templateModuleSetupFile("alpha", "only-a")))).toBe(false);
    expect(
      readJsonc(
        readFileSync(join(project.path, ".claude/settings.json"), "utf8"),
        ".claude/settings.json",
      ),
    ).toEqual({
      env: { SHARED_KEY: "both", ONLY_B_KEY: "b" },
    });
  });
});
