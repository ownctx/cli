// CLI output contract: human text on a terminal, one JSON document on stdout under `--json`,
// plain text off a terminal, and typed `CliError` exit codes (terminal writer in
// `src/commands/terminal-output.ts`).
import type { FileDiff } from "./diff.ts";
import { EXIT } from "./exit.ts";
import type { Change } from "./tree.ts";

type Failure = Exclude<keyof typeof EXIT, "success">;

/** An expected failure: a refusal, a conflict, or a cancel; one line, no stack. */
export class CliError extends Error {
  override readonly name = "CliError";
  /** A stable name agents can branch on, printed in the `--json` error. */
  readonly code: string;
  /** A refusal or a conflict, an invalid combination of flags, or a cancel. */
  readonly exitCode: (typeof EXIT)[Failure];

  constructor(code: string, message: string, exit: Failure = "failure") {
    super(message);
    this.code = code;
    this.exitCode = EXIT[exit];
  }
}

/** Multi-template batch failure carrying per-template `results[]` (and optional `diffs`) for `--json`. */
export class BatchError<Item = unknown> extends CliError {
  readonly results: readonly Item[];
  readonly report: {
    readonly results: readonly Item[];
    readonly diffs?: readonly FileDiff[] | undefined;
  };

  constructor(
    code: string,
    message: string,
    results: readonly Item[],
    diffs?: readonly FileDiff[],
  ) {
    super(code, message);
    this.results = results;
    this.report = { results, ...(diffs === undefined ? {} : { diffs }) };
  }
}

/** The developer said no, or canceled a question: nothing was written. */
export const canceled = (): CliError =>
  new CliError("CANCELED", "canceled: nothing was written", "canceled");

/** One reconcile outcome line shown before writing (`sayPlan`). */
export type ReconcileEntry =
  | { readonly kind: "merge" | "leave" | "keep"; readonly path: string }
  | { readonly kind: "stage"; readonly path: string; readonly stagedIn: string };

/** Where a command writes, set up once per run from `--json`. */
export interface Output {
  readonly json: boolean;
  /** The running command, named in the JSON document. */
  readonly command: () => string;
  readonly setCommand: (name: string) => void;
  /** What this run wrote, deleted included: the `written` field of an exit 1. */
  readonly written: () => readonly string[];
  readonly wrote: (paths: readonly string[]) => void;
  /** The warnings this run said: the `warnings` field of an exit 1 too. */
  readonly warnings: () => readonly string[];
  /** Says each warning on stderr, nothing under `--json`, and keeps it for the JSON document. */
  readonly warn: (lines: readonly string[]) => void;
  /** A line of the human report, on stdout; nothing under `--json`. */
  readonly say: (text: string) => void;
  /** A side note (which rulesync runs), on stderr; nothing under `--json`. */
  readonly note: (text: string) => void;
  /** The JSON document, on stdout; under `--json` only. */
  readonly print: (document: Readonly<Record<string, unknown>>) => void;
  /** Opens interactive Clack framing on stderr when `interactive() && !json`. */
  readonly intro: (title: string) => void;
  /** Closes interactive Clack framing on stderr when `interactive() && !json`. */
  readonly outro: (message: string) => void;
  /** Renders a titled Clack note card on stderr when `interactive() && !json`. */
  readonly noteBox: (title: string, body: string) => void;
  /** Prints a file change preview (and optional post-write commands) on stdout. */
  readonly preview: (changes: readonly Change[], commands?: readonly string[]) => void;
  /** Prints a unified diff block on stdout, colorized on TTY. */
  readonly diff: (text: string) => void;
  /** Prints one reconcile outcome line (`Merges`, `Leaves`, `Kept`, `Stages`) on stdout. */
  readonly reconcile: (entry: ReconcileEntry) => void;
  /** Runs `work`, showing a Diamond Pulse spinner on TTY stderr when color is enabled. */
  readonly spin: <Value>(message: string, work: () => Promise<Value>) => Promise<Value>;
}

/**
 * Whether stdin, stdout, and stderr are all terminals: safe for interactive prompts, framing, and
 * spinners (questions go to stderr and clack sizes and colors them from stdout).
 */
export function interactive(): boolean {
  return process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY;
}

/** Whether `env` indicates a non-interactive CI environment (`CI=true` or `CI=1`). */
export function isCi(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  const value = env["CI"]?.trim().toLowerCase();
  return value === "true" || value === "1";
}

/** Whether this run asks: on terminals, without `--yes`, `--no-input`, `--json`, or `CI=true`. */
export function canAsk(flags: {
  readonly yes?: boolean;
  readonly noInput?: boolean;
  readonly json?: boolean;
}): boolean {
  return (
    flags.yes !== true && flags.noInput !== true && flags.json !== true && !isCi() && interactive()
  );
}

/**
 * The flags every writing command takes, with one meaning each.
 */
export interface WriteFlags {
  /** Writes without asking. */
  readonly yes?: boolean;
  /** Disables interactive prompts even on a TTY (same non-interactive contract as `CI=true`). */
  readonly noInput?: boolean;
  /** Previews, writing nothing. */
  readonly dryRun?: boolean;
  /** Adds unified diffs to the preview, and previews. */
  readonly diff?: boolean;
  /** Prints the JSON document, and asks nothing. */
  readonly json?: boolean;
  /** Writes a non-official template's code under `--yes`. */
  readonly trust?: boolean;
  /** Writes over uncommitted or gitignored files, or outside git. */
  readonly force?: boolean;
}

/** Whether this run only previews: `--dry-run`, or `--diff`, which implies it. */
export const previewOnly = (flags: WriteFlags): boolean =>
  flags.dryRun === true || flags.diff === true;

function noTerminalReason(flags: WriteFlags): string {
  if (flags.json === true) return "--json asks nothing";
  if (flags.noInput === true) return "--no-input disables prompts";
  if (isCi()) return "CI environment disables prompts";
  return "no terminal to ask on";
}

/**
 * Refuses, as invalid usage, a write nothing can confirm: without `--yes` where no question can
 * be asked (no terminal, `--no-input`, `CI=true`, or `--json`), unless it only previews. Each
 * writing command calls it before any work.
 */
export function checkCanConfirm(flags: WriteFlags): void {
  if (flags.yes === true || previewOnly(flags) || canAsk(flags)) return;
  throw new CliError(
    "NO_TERMINAL",
    `${noTerminalReason(flags)}: pass --yes to write without a question, or --dry-run / --diff to preview; nothing was written`,
    "usage",
  );
}

/** Fields merged into the uniform `--json` success envelope built by `okDocument`. */
export interface OkDocumentOptions {
  readonly applied?: boolean;
  readonly changes?: readonly Change[];
  readonly postWriteCommands?: readonly string[];
  /** Included whenever `--diff` is active (even if empty). */
  readonly diffs?: readonly FileDiff[];
  readonly ran?: readonly unknown[];
  readonly report?: unknown;
  readonly results?: readonly unknown[];
  readonly written?: readonly string[];
  readonly warnings?: readonly string[];
}

/** Builds the uniform `--json` success envelope emitted on `stdout` across all commands. */
export function okDocument(
  out: Pick<Output, "command" | "warnings" | "written">,
  options: OkDocumentOptions = {},
): Record<string, unknown> {
  const {
    applied = false,
    changes = [],
    postWriteCommands = [],
    diffs,
    ran,
    report,
    results,
    written = out.written(),
    warnings = out.warnings(),
  } = options;
  return {
    ok: true,
    command: out.command(),
    applied,
    changes,
    postWriteCommands,
    ...(diffs === undefined ? {} : { diffs }),
    ...(warnings.length === 0 ? {} : { warnings }),
    ...(ran === undefined || ran.length === 0 ? {} : { ran }),
    written,
    ...(report === undefined ? {} : { report }),
    ...(results === undefined ? {} : { results }),
  };
}
