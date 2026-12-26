// Zero-side-effect `validateTemplate`: manifest/ownctx range, files/modules/setup consistency,
// Liquid syntax & variables, path collisions, dry render across scopes/modules, `--strict`, and
// exit-2 usage errors on missing or non-directory paths.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { EXIT } from "../../core/exit.ts";
import { CliError } from "../../core/output.ts";
import { FIXTURE_TEMPLATE } from "../../../test/helpers/fixture-template.ts";
import { unitFixture } from "../../../test/helpers/unit-fixture.ts";
import type { TemplateDiagnostic } from "../template-render/template-render-check.ts";
import {
  type ValidateOptions,
  type ValidateResult,
  validateTemplate,
} from "./validate-template.ts";

const snapshotEntries = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" }).toSorted();

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

function baseManifest(over: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id: "sample",
    version: "1.0.0",
    format: "claudecode",
    ownctx: ">=0.1.0",
    variables: {
      prefix: { type: "string", default: "app" },
    },
    files: [{ source: "" }],
    ...over,
  };
}

describe("validateTemplate", () => {
  it("passes on a valid fixture template and writes zero files to disk", () => {
    const before = snapshotEntries(FIXTURE_TEMPLATE);
    const result: ValidateResult = validateTemplate(FIXTURE_TEMPLATE);
    const after = snapshotEntries(FIXTURE_TEMPLATE);

    expect(result.valid).toBe(true);
    expect(result.strict).toBe(false);
    expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(after).toEqual(before);
  });

  it("validates dual-scope native templates with modules and setup prompts across both scopes", async () => {
    await using fx = await unitFixture({
      files: {
        "manifest.json": json(
          baseManifest({
            scope: "both",
            setup: "setup.md",
            modules: {
              extras: { description: "Extra rule", setup: "setup/extras.md" },
            },
            variables: {
              prefix: { type: "string", default: "app" },
              extrasDir: { type: "folder", default: "extras", module: "extras" },
            },
            files: [
              { source: "CLAUDE.project.md", path: "CLAUDE.md", when: 'ownctx.scope == "project"' },
              { source: "CLAUDE.user.md", path: "CLAUDE.md", when: 'ownctx.scope == "user"' },
              { source: "extras.md", module: "extras" },
            ],
          }),
        ),
        "setup.md": "Setup {{ prefix }} ({{ ownctx.scope }})\n",
        "setup/extras.md": "Configure {{ extrasDir }} for {{ prefix }}\n",
        "files/CLAUDE.project.md": "Project {{ prefix }}\n",
        "files/CLAUDE.user.md": "User {{ prefix }}\n",
        "files/extras.md": "Extras in {{ extrasDir }}\n",
      },
    });
    const before = snapshotEntries(fx.project);
    const options: ValidateOptions = { strict: true };
    const result = validateTemplate(fx.project, options);

    expect(result.valid).toBe(true);
    expect(result.strict).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(snapshotEntries(fx.project)).toEqual(before);
  });

  it("throws a usage CliError (exit 2) when the path does not exist or is a file", async () => {
    await using fx = await unitFixture({ files: { "not-a-dir.txt": "hello\n" } });
    const missing = join(fx.project, "does-not-exist");
    const file = join(fx.project, "not-a-dir.txt");

    for (const bad of [missing, file]) {
      let caught: unknown;
      try {
        validateTemplate(bad);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(CliError);
      if (!(caught instanceof CliError)) throw new Error("expected CliError");
      expect(caught.exitCode).toBe(EXIT.usage);
      expect(caught.code).toBe("INVALID_PATH");
    }
  });

  it("reports structured error diagnostics for missing, invalid-JSON, invalid-schema, and out-of-range manifests", async () => {
    await using missingFx = await unitFixture({ files: {} });
    const missingRes = validateTemplate(missingFx.project);
    expect(missingRes.valid).toBe(false);
    expect(missingRes.diagnostics[0]).toMatchObject({
      severity: "error",
      code: "MISSING_MANIFEST",
      file: "manifest.json",
    });
    expect(missingRes.diagnostics[0]?.remediation).toBeTruthy();

    await using badJsonFx = await unitFixture({ files: { "manifest.json": "{ broken" } });
    const badJsonRes = validateTemplate(badJsonFx.project);
    expect(badJsonRes.valid).toBe(false);
    expect(badJsonRes.diagnostics[0]).toMatchObject({
      severity: "error",
      code: "INVALID_MANIFEST_JSON",
      file: "manifest.json",
    });

    await using badSchemaFx = await unitFixture({
      files: {
        "manifest.json": json(
          baseManifest({
            files: [{ source: "a.md", module: "ghost" }],
          }),
        ),
        "files/a.md": "ok\n",
      },
    });
    const badSchemaRes = validateTemplate(badSchemaFx.project);
    expect(badSchemaRes.valid).toBe(false);
    expect(badSchemaRes.diagnostics[0]).toMatchObject({
      severity: "error",
      code: "INVALID_MANIFEST",
      file: "manifest.json",
    });
    expect(badSchemaRes.diagnostics[0]?.message).toContain("module");

    await using badRangeFx = await unitFixture({
      files: {
        "manifest.json": json(baseManifest({ ownctx: ">=99.0.0" })),
        "files/CLAUDE.md": "{{ prefix }}\n",
      },
    });
    const badRangeRes = validateTemplate(badRangeFx.project);
    expect(badRangeRes.valid).toBe(false);
    expect(badRangeRes.diagnostics[0]).toMatchObject({
      severity: "error",
      code: "CLI_RANGE",
      file: "manifest.json",
    });
    expect(badRangeRes.diagnostics[0]?.message).toContain(">=99.0.0");
  });

  it("reports Liquid syntax errors, undeclared variables, and internal path collisions with file and remediation", async () => {
    await using fx = await unitFixture({
      files: {
        "manifest.json": json(
          baseManifest({
            files: [
              { source: "a.md", path: "shared.md" },
              { source: "b.md", path: "shared.md" },
              { source: "syntax.md" },
            ],
          }),
        ),
        "files/a.md": "Hello {{ prefix }} and {{ ghost }}\n",
        "files/b.md": "Also {{ prefix }}\n",
        "files/syntax.md": "{% if prefix %}unclosed\n",
      },
    });

    const result = validateTemplate(fx.project);
    const diagnostics: readonly TemplateDiagnostic[] = result.diagnostics;
    expect(result.valid).toBe(false);

    const syntax = diagnostics.find((d) => d.code === "LIQUID_SYNTAX");
    expect(syntax).toMatchObject({ severity: "error", file: "files/syntax.md" });
    expect(syntax?.remediation).toBeTruthy();

    const undeclared = diagnostics.find((d) => d.code === "UNDECLARED_VARIABLE");
    expect(undeclared).toMatchObject({ severity: "error", file: "files/a.md" });
    expect(undeclared?.message).toContain("ghost");
    expect(undeclared?.remediation).toContain("ghost");

    const collision = diagnostics.find((d) => d.code === "PATH_COLLISION");
    expect(collision).toMatchObject({ severity: "error", file: "manifest.json" });
    expect(collision?.message).toContain("shared.md");
    expect(collision?.remediation).toBeTruthy();
  });

  it("catches broken in-memory dry renders (missing partial or invalid filter) without writing files", async () => {
    await using fx = await unitFixture({
      files: {
        "manifest.json": json(baseManifest()),
        "files/CLAUDE.md": 'Intro {{ prefix }}\n{% render "partials/missing.md" %}\n',
      },
    });
    const before = snapshotEntries(fx.project);
    const result = validateTemplate(fx.project);

    expect(result.valid).toBe(false);
    const dryError = result.diagnostics.find((d) => d.code === "DRY_RENDER_ERROR");
    expect(dryError).toMatchObject({ severity: "error", file: "files/CLAUDE.md" });
    expect(dryError?.message).toContain("partials/missing.md");
    expect(dryError?.remediation).toBeTruthy();
    expect(snapshotEntries(fx.project)).toEqual(before);
  });

  it("emits warnings for unused variables and empty modules that pass normally and fail with strict: true", async () => {
    await using fx = await unitFixture({
      files: {
        "manifest.json": json(
          baseManifest({
            modules: {
              orphan: { description: "No files or setup attached" },
            },
            variables: {
              prefix: { type: "string", default: "app" },
              unusedVar: { type: "string", default: "idle" },
            },
            files: [{ source: "CLAUDE.md" }],
          }),
        ),
        "files/CLAUDE.md": "Hello {{ prefix }}\n",
      },
    });

    const normal = validateTemplate(fx.project);
    expect(normal.valid).toBe(true);
    expect(normal.strict).toBe(false);
    expect(normal.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: "warning",
          code: "UNUSED_VARIABLE",
          file: "manifest.json",
        }),
        expect.objectContaining({
          severity: "warning",
          code: "EMPTY_MODULE",
          file: "manifest.json",
        }),
      ]),
    );

    const strict = validateTemplate(fx.project, { strict: true });
    expect(strict.valid).toBe(false);
    expect(strict.strict).toBe(true);
    expect(strict.diagnostics).toEqual(normal.diagnostics);
  });
});
