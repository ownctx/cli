// Turning a thrown error into its exit code and one message (stderr or JSON document).
import { CommanderError } from "@commander-js/extra-typings";
import { EXIT } from "../core/exit.ts";
import { BatchError, CliError, type Output } from "../core/output.ts";
import { styleRole, type StyleStream } from "./terminal-style.ts";

const BUG_MARKER = "; this is a bug in ownctx: ";
const HINT_SPLIT_RE = /: (?:pass|run|resolve|choose|keep|re-run|use) /i;
const FLAG_SPLIT_RE = /(?<![a-z0-9-])(--[a-z0-9-]+)/g;
const FLAG_TOKEN_RE = /^--[a-z0-9-]+$/;

// A DataError with no code of its own is an invalid data file.
const codeOf = (error: Error): string => {
  if ("code" in error && typeof error.code === "string") return error.code;
  return error.name === "DataError" ? "INVALID_DATA" : error.name;
};

function splitHint(message: string): { readonly cause: string; readonly hint?: string } {
  const bugIndex = message.indexOf(BUG_MARKER);
  if (bugIndex !== -1)
    return { cause: message.slice(0, bugIndex), hint: message.slice(bugIndex + 2) };
  const match = HINT_SPLIT_RE.exec(message);
  if (match === null) return { cause: message };
  return { cause: message.slice(0, match.index), hint: message.slice(match.index + 2) };
}

function formatHint(hint: string, stream: StyleStream): string {
  return hint
    .split(FLAG_SPLIT_RE)
    .filter((segment) => segment !== "")
    .map((segment) =>
      FLAG_TOKEN_RE.test(segment)
        ? styleRole("accent", segment, stream, { bold: true })
        : styleRole("hint", segment, stream),
    )
    .join("");
}

function writeHumanError(message: string, written: readonly string[], stream: StyleStream): void {
  if (stream.isTTY !== true) {
    stream.write(`ownctx: ${message}\n`);
    if (written.length > 0) stream.write(`written before the failure: ${written.join(", ")}\n`);
    return;
  }
  const { cause, hint } = splitHint(message);
  stream.write(`${styleRole("danger", "✖ ownctx:", stream, { bold: true })} ${cause}\n`);
  if (hint !== undefined)
    stream.write(`  ${styleRole("hint", "Hint:", stream)} ${formatHint(hint, stream)}\n`);
  if (written.length > 0)
    stream.write(
      `${styleRole("hint", `written before the failure: ${written.join(", ")}`, stream)}\n`,
    );
}

function buildJsonError(
  cause: Error,
  message: string,
  expected: boolean,
  out: Output,
): Record<string, unknown> {
  return {
    ok: false,
    command: out.command(),
    error: { code: expected ? codeOf(cause) : "UNEXPECTED", message },
    ...(expected && "report" in cause ? { report: cause.report } : {}),
    ...(cause instanceof BatchError ? { results: cause.results } : {}),
    ...(cause instanceof BatchError && cause.report.diffs !== undefined
      ? { diffs: cause.report.diffs }
      : {}),
    ...(out.warnings().length === 0 ? {} : { warnings: out.warnings() }),
    written: out.written(),
  };
}

/** The exit code of a failure, after its one message: on stderr, or as the JSON document. */
export function fail(error: unknown, out: Output): number {
  if (error instanceof CommanderError) {
    // Help and version exit 0; any other usage error 2, where commander's own default is 1.
    if (error.exitCode === 0) return EXIT.success;
    out.print({
      ok: false,
      command: out.command(),
      error: { code: error.code, message: error.message },
      written: [],
    });
    return EXIT.usage;
  }
  const expected =
    error instanceof CliError ||
    (error instanceof Error && ["DataError", "RulesyncError"].includes(error.name));
  const cause = error instanceof Error ? error : new Error(String(error));
  const message = expected
    ? cause.message
    : `unexpected error: ${cause.message}; this is a bug in ownctx: report it with the output of OWNCTX_DEBUG=1`;
  if (out.json) out.print(buildJsonError(cause, message, expected, out));
  else writeHumanError(message, out.written(), process.stderr);
  if (!expected && process.env["OWNCTX_DEBUG"] !== undefined)
    process.stderr.write(`${cause.stack ?? ""}\n`);
  return error instanceof CliError ? error.exitCode : EXIT.failure;
}
