// Stream, JSON, note, plain-output, and spin pass-through contracts for `createOutput` (terminal-output.ts).
import { stripVTControlCharacters } from "node:util";
import { describe, expect, it, vi } from "vite-plus/test";
import { buildDiffs } from "../core/diff.ts";
import { EXIT } from "../core/exit.ts";
import {
  canAsk,
  checkCanConfirm,
  CliError,
  isCi,
  okDocument,
  type OkDocumentOptions,
} from "../core/output.ts";
import { captureStreams } from "../../test/helpers/streams.ts";
import { createOutput } from "./terminal-output.ts";

const ESC = "\u001b[";

describe("createOutput interactive framing", () => {
  it("renders intro, noteBox, and outro on stderr when interactive", () => {
    vi.stubEnv("NO_COLOR", undefined);
    vi.stubEnv("FORCE_COLOR", undefined);
    const io = captureStreams({ stdin: true, stdout: true, stderr: true, colorDepth: 4 });
    const out = createOutput(false);

    out.intro("ownctx init");
    out.noteBox("Next steps", "- Commit .ownctx/record.json.");
    out.outro("Done.");

    expect(io.stdout()).toBe("");
    const err = stripVTControlCharacters(io.stderr());
    expect(err).toContain("▾ ownctx init");
    expect(err).toContain("Next steps");
    expect(err).toContain("- Commit .ownctx/record.json.");
    expect(err).toContain("Done.");
  });

  it("emits zero ANSI in intro, noteBox, and outro on interactive TTY under NO_COLOR=1", () => {
    vi.stubEnv("NO_COLOR", "1");
    vi.stubEnv("FORCE_COLOR", undefined);
    const io = captureStreams({ stdin: true, stdout: true, stderr: true, colorDepth: 1 });
    const out = createOutput(false);

    out.intro("ownctx init");
    out.noteBox("Next steps", "- Commit .ownctx/record.json.");
    out.outro("Done.");

    expect(io.stdout()).toBe("");
    expect(io.stderr()).toContain("▾ ownctx init");
    expect(io.stderr()).not.toContain(ESC);
  });

  it.each([
    { label: "non-TTY stdin", config: { stdin: false, stdout: true, stderr: true }, json: false },
    { label: "piped stdout", config: { stdin: true, stdout: false, stderr: true }, json: false },
    { label: "piped stderr", config: { stdin: true, stdout: true, stderr: false }, json: false },
    { label: "--json on TTY", config: { stdin: true, stdout: true, stderr: true }, json: true },
  ])("suppresses intro, noteBox, and outro when $label", ({ config, json }) => {
    const io = captureStreams(config);
    const out = createOutput(json);

    out.intro("ownctx init");
    out.noteBox("Next steps", "- Commit .ownctx/record.json.");
    out.outro("Done.");

    expect(io.stdout()).toBe("");
    expect(io.stderr()).toBe("");
  });
});

describe("createOutput stream gating, warnings, and presentation", () => {
  it("keeps piped stdout plain under FORCE_COLOR=3 while writing notes to stderr", () => {
    vi.stubEnv("FORCE_COLOR", "3");
    vi.stubEnv("NO_COLOR", undefined);
    const io = captureStreams({ stdin: false, stdout: false, stderr: true, colorDepth: 8 });
    const out = createOutput(false);

    out.preview([{ kind: "create", path: "AGENTS.md" }], ["npx rulesync@48 generate"]);
    out.note("Ran rulesync@48 generate.");

    expect(io.stdout()).not.toContain(ESC);
    expect(io.stdout()).toContain("Preview (1 create):");
    expect(stripVTControlCharacters(io.stderr())).toBe("Ran rulesync@48 generate.\n");
  });

  it("routes human warnings to stderr while keeping stdout clean and preserving raw out.warnings()", () => {
    const io = captureStreams({ stdin: true, stdout: true, stderr: true, colorDepth: 4 });
    const out = createOutput(false);

    out.say("Applied cleanly.");
    out.warn(["Warning: first line\nsecond line", "unprefixed warning"]);

    expect(out.warnings()).toEqual(["Warning: first line\nsecond line", "unprefixed warning"]);
    expect(io.stdout()).toBe("Applied cleanly.\n");
    expect(stripVTControlCharacters(io.stderr())).toBe(
      "! Warning: first line\n  second line\n! Warning: unprefixed warning\n",
    );
  });

  it("emits plain human warnings on piped stderr without polluting stdout", () => {
    const io = captureStreams({ stdin: false, stdout: false, stderr: false, colorDepth: 1 });
    const out = createOutput(false);

    out.warn(["Warning: tracked file collision"]);

    expect(io.stdout()).toBe("");
    expect(io.stderr()).toBe("Warning: tracked file collision\n");
  });

  it("emits uniform JSON document with structured diffs on stdout under --diff --json", () => {
    const io = captureStreams({ stdin: false, stdout: false, stderr: false, colorDepth: 1 });
    const out = createOutput(true);
    out.setCommand("install");
    out.warn(["Warning: personal gitignored mode"]);

    const diffs = buildDiffs([{ path: "AGENTS.md", before: "old\n", after: "new\n" }]);
    const options: OkDocumentOptions = {
      applied: false,
      changes: [{ kind: "update", path: "AGENTS.md" }],
      diffs,
    };
    out.print(okDocument(out, options));

    expect(io.stderr()).toBe("");
    expect(JSON.parse(io.stdout())).toEqual({
      ok: true,
      command: "install",
      applied: false,
      changes: [{ kind: "update", path: "AGENTS.md" }],
      postWriteCommands: [],
      diffs,
      warnings: ["Warning: personal gitignored mode"],
      written: [],
    });
  });

  it("suppresses all human presentation methods under --json while keeping raw warnings", () => {
    const io = captureStreams({ stdin: true, stdout: true, stderr: true, colorDepth: 4 });
    const out = createOutput(true);

    out.warn(["Warning: raw"]);
    out.preview([{ kind: "create", path: "a.md" }]);
    out.diff("=== a.md\n+hello");
    out.reconcile({ kind: "merge", path: "a.md" });

    expect(io.stdout()).toBe("");
    expect(io.stderr()).toBe("");
    expect(out.warnings()).toEqual(["Warning: raw"]);
  });
});

describe("createOutput spin", () => {
  it("returns the work result and rethrows failures without duplicating error text on stderr", async () => {
    vi.stubEnv("CI", undefined);
    vi.stubEnv("NO_COLOR", undefined);
    const io = captureStreams({ stdin: true, stdout: true, stderr: true, colorDepth: 4 });
    const out = createOutput(false);
    const boom = new Error("network timeout");

    await expect(out.spin("Running rulesync", async () => "ok")).resolves.toBe("ok");
    await expect(
      out.spin("Fetching template", async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);

    expect(io.stdout()).toBe("");
    expect(stripVTControlCharacters(io.stderr())).not.toContain("network timeout");
  });

  it.each([
    {
      label: "non-TTY stdin",
      config: { stdin: false, stdout: true, stderr: true, colorDepth: 4 },
      json: false,
    },
    {
      label: "NO_COLOR=1 (1-bit stderr)",
      config: { stdin: true, stdout: true, stderr: true, colorDepth: 1 },
      json: false,
    },
    {
      label: "--json",
      config: { stdin: true, stdout: true, stderr: true, colorDepth: 4 },
      json: true,
    },
  ])("suppresses spinner and emits zero output when $label", async ({ config, json }) => {
    const io = captureStreams(config);
    const out = createOutput(json);

    const value = await out.spin("Waiting", async () => "direct");

    expect(value).toBe("direct");
    expect(io.stdout()).toBe("");
    expect(io.stderr()).toBe("");
  });
});

describe("non-interactive confirmation guards (--no-input and CI=true)", () => {
  it("disables prompts and refuses writes without --yes, --dry-run, or --diff under --no-input or CI=true", () => {
    vi.stubEnv("CI", undefined);
    captureStreams({ stdin: true, stdout: true, stderr: true, colorDepth: 4 });

    expect(isCi({ CI: "true" })).toBe(true);
    expect(isCi({ CI: "1" })).toBe(true);
    expect(isCi({ CI: "false" })).toBe(false);
    expect(canAsk({})).toBe(true);
    expect(canAsk({ noInput: true })).toBe(false);

    let noInputError: unknown;
    try {
      checkCanConfirm({ noInput: true });
    } catch (error) {
      noInputError = error;
    }
    expect(noInputError).toBeInstanceOf(CliError);
    expect(noInputError).toMatchObject({
      code: "NO_TERMINAL",
      exitCode: EXIT.usage,
      message: expect.stringMatching(/--no-input.*--yes.*--dry-run/u),
    });

    // --yes, --dry-run, and --diff remain allowed under --no-input.
    expect(() => checkCanConfirm({ noInput: true, yes: true })).not.toThrow();
    expect(() => checkCanConfirm({ noInput: true, dryRun: true })).not.toThrow();
    expect(() => checkCanConfirm({ noInput: true, diff: true })).not.toThrow();

    vi.stubEnv("CI", "true");
    expect(canAsk({})).toBe(false);
    let ciError: unknown;
    try {
      checkCanConfirm({});
    } catch (error) {
      ciError = error;
    }
    expect(ciError).toBeInstanceOf(CliError);
    expect(ciError).toMatchObject({
      code: "NO_TERMINAL",
      exitCode: EXIT.usage,
      message: expect.stringContaining("CI"),
    });
    expect(() => checkCanConfirm({ yes: true })).not.toThrow();
    expect(() => checkCanConfirm({ diff: true })).not.toThrow();
  });
});
