// Semantic error formatting for `fail()` (program-fail.ts): TTY two-line Cause+Hint splitting,
// Windows drive-letter colon preservation, off-TTY single-line fallback, NO_COLOR/FORCE_COLOR
// plain-output guarantees, CommanderError exit codes, and --json invariance.
import { CommanderError } from "@commander-js/extra-typings";
import { stripVTControlCharacters } from "node:util";
import { describe, expect, it, vi } from "vite-plus/test";
import { captureStreams } from "../../test/helpers/streams.ts";
import { EXIT } from "../core/exit.ts";
import { BatchError, CliError } from "../core/output.ts";
import { fail } from "./program-fail.ts";
import { createOutput } from "./terminal-output.ts";

const ESC = "\u001b[";

const captureStderr = (stderr: boolean, colorDepth?: number) =>
  captureStreams({ stderr, colorDepth: colorDepth ?? (stderr ? 4 : 1) });

describe("fail() TTY Cause+Hint splitting", () => {
  it.each([
    [
      "pass",
      "no terminal to ask on: pass --yes to write without a question, or --dry-run to preview; nothing was written",
      "no terminal to ask on",
      "pass --yes to write without a question, or --dry-run to preview; nothing was written",
    ],
    [
      "run",
      "no .ownctx/record.json here: run ownctx init first",
      "no .ownctx/record.json here",
      "run ownctx init first",
    ],
    [
      "resolve",
      "conflict found: resolve .ownctx/conflicts/a.md first",
      "conflict found",
      "resolve .ownctx/conflicts/a.md first",
    ],
    [
      "choose",
      "invalid root: choose among both, AGENTS.md",
      "invalid root",
      "choose among both, AGENTS.md",
    ],
    ["keep", "mode conflict: keep mode rulesync", "mode conflict", "keep mode rulesync"],
    [
      "re-run",
      "stale state: re-run ownctx init --force",
      "stale state",
      "re-run ownctx init --force",
    ],
    [
      "use",
      "unsupported target: use claudecode instead",
      "unsupported target",
      "use claudecode instead",
    ],
  ])(
    "splits anchored ':%s ' recovery clause onto Cause and Hint lines",
    (_verb, message, cause, hint) => {
      vi.stubEnv("NO_COLOR", undefined);
      const io = captureStderr(true, 4);
      const out = createOutput(false);

      const code = fail(new CliError("TEST_ERR", message, "usage"), out);

      expect(code).toBe(EXIT.usage);
      expect(stripVTControlCharacters(io.stderr())).toBe(
        [`✖ ownctx: ${cause}`, `  Hint: ${hint}`, ""].join("\n"),
      );
    },
  );

  it("never splits non-hint colons such as canceled: or Windows drive paths", () => {
    vi.stubEnv("NO_COLOR", undefined);
    const io = captureStderr(true, 4);
    const out = createOutput(false);

    fail(new CliError("CANCELED", "canceled: nothing was written", "canceled"), out);
    fail(new CliError("READ_FAILED", "cannot read C:\\repo\\file: permission denied"), out);

    const plain = stripVTControlCharacters(io.stderr());
    expect(plain).toBe(
      [
        "✖ ownctx: canceled: nothing was written",
        "✖ ownctx: cannot read C:\\repo\\file: permission denied",
        "",
      ].join("\n"),
    );
    expect(plain).not.toContain("Hint:");
  });

  it("splits unexpected errors on '; this is a bug in ownctx: ' onto the Hint line", () => {
    vi.stubEnv("NO_COLOR", undefined);
    const io = captureStderr(true, 4);
    const out = createOutput(false);

    const code = fail(new Error("boom: pass --ignore"), out);

    expect(code).toBe(EXIT.failure);
    expect(stripVTControlCharacters(io.stderr())).toBe(
      [
        "✖ ownctx: unexpected error: boom: pass --ignore",
        "  Hint: this is a bug in ownctx: report it with the output of OWNCTX_DEBUG=1",
        "",
      ].join("\n"),
    );
  });

  it("lists files written before the failure on TTY", () => {
    vi.stubEnv("NO_COLOR", undefined);
    const io = captureStderr(true, 4);
    const out = createOutput(false);
    out.wrote(["AGENTS.md", ".ownctx/record.json"]);

    fail(new CliError("WRITE_FAILED", "disk full"), out);

    expect(stripVTControlCharacters(io.stderr())).toBe(
      [
        "✖ ownctx: disk full",
        "written before the failure: AGENTS.md, .ownctx/record.json",
        "",
      ].join("\n"),
    );
  });

  it("emits zero ANSI on TTY when NO_COLOR=1 (1-bit color depth)", () => {
    vi.stubEnv("NO_COLOR", "1");
    vi.stubEnv("FORCE_COLOR", undefined);
    const io = captureStderr(true, 1);
    const out = createOutput(false);
    out.wrote(["AGENTS.md"]);

    fail(new CliError("NO_TERMINAL", "no terminal: pass --yes"), out);

    expect(io.stderr()).not.toContain(ESC);
    expect(io.stderr()).toBe(
      [
        "✖ ownctx: no terminal",
        "  Hint: pass --yes",
        "written before the failure: AGENTS.md",
        "",
      ].join("\n"),
    );
  });
});

describe("fail() off-TTY, CommanderError, and --json invariance", () => {
  it("prints a single-line ownctx: <message> off-TTY with zero ANSI even under FORCE_COLOR=3", () => {
    vi.stubEnv("FORCE_COLOR", "3");
    vi.stubEnv("NO_COLOR", undefined);
    const io = captureStderr(false, 8);
    const out = createOutput(false);
    out.wrote(["AGENTS.md"]);

    const code = fail(
      new CliError("NO_TERMINAL", "no terminal: pass --yes to continue", "usage"),
      out,
    );

    expect(code).toBe(EXIT.usage);
    expect(io.stderr()).not.toContain(ESC);
    expect(io.stderr()).toBe(
      [
        "ownctx: no terminal: pass --yes to continue",
        "written before the failure: AGENTS.md",
        "",
      ].join("\n"),
    );
  });

  it("preserves CommanderError exit codes and JSON output", () => {
    const io = captureStderr(true, 4);

    const helpOut = createOutput(false);
    expect(fail(new CommanderError(0, "commander.helpDisplayed", "(outputHelp)"), helpOut)).toBe(
      EXIT.success,
    );
    expect(io.stderr()).toBe("");
    expect(io.stdout()).toBe("");

    const usageOut = createOutput(false);
    usageOut.setCommand("init");
    expect(
      fail(new CommanderError(1, "commander.unknownOption", "error: unknown option"), usageOut),
    ).toBe(EXIT.usage);
    expect(io.stderr()).toBe("");

    const jsonOut = createOutput(true);
    jsonOut.setCommand("init");
    expect(
      fail(new CommanderError(1, "commander.unknownOption", "error: unknown option"), jsonOut),
    ).toBe(EXIT.usage);
    expect(JSON.parse(io.stdout())).toEqual({
      ok: false,
      command: "init",
      error: { code: "commander.unknownOption", message: "error: unknown option" },
      written: [],
    });
  });

  it("preserves exact JSON error document under --json even on TTY", () => {
    const io = captureStderr(true, 4);
    const out = createOutput(true);
    out.setCommand("init");
    out.warn(["Warning: local edit"]);
    out.wrote([".ownctx/record.json"]);
    const err = Object.assign(new CliError("NO_TERMINAL", "no terminal: pass --yes", "usage"), {
      report: { skipped: 1 },
    });

    const code = fail(err, out);

    expect(code).toBe(EXIT.usage);
    expect(io.stderr()).toBe("");
    expect(JSON.parse(io.stdout())).toEqual({
      ok: false,
      command: "init",
      error: { code: "NO_TERMINAL", message: "no terminal: pass --yes" },
      report: { skipped: 1 },
      warnings: ["Warning: local edit"],
      written: [".ownctx/record.json"],
    });
  });

  it("emits top-level results alongside report in --json when cause is BatchError", () => {
    const io = captureStderr(false, 1);
    const out = createOutput(true);
    out.setCommand("upgrade");
    const results = [
      { id: "alpha", persistence: "committed" as const, ok: true, applied: true },
      {
        id: "beta",
        persistence: "gitignored" as const,
        ok: false,
        applied: false,
        error: { code: "CONFLICTS", message: "staged conflicts" },
      },
    ];
    const diffs = [{ path: "AGENTS.md", patch: "@@ -1 +1 @@\n-old\n+new\n" }];
    const err = new BatchError("CONFLICTS", "upgrade failed for beta", results, diffs);

    const code = fail(err, out);

    expect(code).toBe(EXIT.failure);
    expect(io.stderr()).toBe("");
    expect(JSON.parse(io.stdout())).toEqual({
      ok: false,
      command: "upgrade",
      error: { code: "CONFLICTS", message: "upgrade failed for beta" },
      report: { results, diffs },
      results,
      diffs,
      written: [],
    });
  });
});
