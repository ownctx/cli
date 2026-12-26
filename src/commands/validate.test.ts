// `ownctx validate [path]` in process through the CLI's parser: valid templates exiting 0 with zero
// disk writes, invalid templates exiting 1 with structured diagnostics, `--strict` promoting
// warnings to exit 1, and missing/file paths exiting 2.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { cli } from "../../test/helpers/in-process.ts";
import { contents } from "../../test/helpers/project.ts";

const VALID_TEMPLATE = {
  "manifest.json": JSON.stringify({
    id: "clean",
    version: "1.0.0",
    format: "claudecode",
    scope: "both",
    variables: { team: { type: "string", default: "acme" } },
    files: [{ source: "CLAUDE.md" }],
  }),
  "files/CLAUDE.md": "# {{ team }} rules ({{ ownctx.scope }})\n",
};

const WARNING_TEMPLATE = {
  "manifest.json": JSON.stringify({
    id: "warn-pack",
    version: "1.0.0",
    format: "claudecode",
    variables: { unusedVar: { type: "string", default: "x" } },
    files: [{ source: "CLAUDE.md" }],
  }),
  "files/CLAUDE.md": "# Static rules\n",
};

const BROKEN_TEMPLATE = {
  "manifest.json": JSON.stringify({
    id: "broken",
    version: "1.0.0",
    format: "claudecode",
    files: [{ source: "CLAUDE.md" }],
  }),
  "files/CLAUDE.md": "# Hello {{ missingVar }}\n",
};

describe("ownctx validate", () => {
  it("validates a clean template directory with zero side effects and exits 0", async () => {
    await using dir = await createFixture(VALID_TEMPLATE);
    const before = contents(dir.path);

    const human = await cli(dir.path, ["validate"]);
    expect(human.exitCode()).toBe(0);
    expect(human.stdout()).toContain("Valid template:");

    const json = await cli(dir.path, ["validate", ".", "--json"]);
    expect(json.exitCode()).toBe(0);
    expect(json.document()).toEqual({
      ok: true,
      command: "validate",
      applied: false,
      changes: [],
      postWriteCommands: [],
      written: [],
      report: {
        valid: true,
        path: dir.path,
        strict: false,
        diagnostics: [],
      },
    });
    expect(contents(dir.path)).toEqual(before);
  });

  it("exits 0 on warnings by default and exits 1 under --strict", async () => {
    await using dir = await createFixture(WARNING_TEMPLATE);

    const relaxed = await cli(dir.path, ["validate", "--json"]);
    expect(relaxed.exitCode()).toBe(0);
    expect(relaxed.document()).toMatchObject({
      ok: true,
      command: "validate",
      report: {
        valid: true,
        strict: false,
        diagnostics: [expect.objectContaining({ severity: "warning", code: "UNUSED_VARIABLE" })],
      },
    });

    const strict = await cli(dir.path, ["validate", "--strict", "--json"]);
    expect(strict.exitCode()).toBe(1);
    expect(strict.document()).toMatchObject({
      ok: false,
      command: "validate",
      report: { valid: false, strict: true },
    });
  });

  it("exits 1 with structured diagnostics on validation errors", async () => {
    await using dir = await createFixture(BROKEN_TEMPLATE);

    const out = await cli(dir.path, ["validate", "--json"]);
    expect(out.exitCode()).toBe(1);
    expect(out.document()).toMatchObject({
      ok: false,
      command: "validate",
      report: {
        valid: false,
        diagnostics: [
          expect.objectContaining({
            severity: "error",
            code: "UNDECLARED_VARIABLE",
            file: "files/CLAUDE.md",
          }),
        ],
      },
    });
  });

  it("exits 2 on a missing path or a file instead of a directory", async () => {
    await using dir = await createFixture({});
    await writeFile(join(dir.path, "not-a-dir.txt"), "hi");

    await expect(cli(dir.path, ["validate", "./does-not-exist"])).rejects.toMatchObject({
      code: "INVALID_PATH",
      exitCode: 2,
    });
    await expect(cli(dir.path, ["validate", "./not-a-dir.txt"])).rejects.toMatchObject({
      code: "INVALID_PATH",
      exitCode: 2,
    });
  });
});
