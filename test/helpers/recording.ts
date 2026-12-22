// An Output that records what a command prints, by stream, with no CLI: a unit test of a module that
// prints takes it alone; ./in-process.ts passes one to the CLI's parser.
import {
  formatDiff,
  formatPreview,
  formatReconcileLine,
  formatWarning,
} from "../../src/commands/terminal-style.ts";
import type { Output } from "../../src/core/output.ts";

/** An Output that keeps what a command printed, by stream, as `createOutput` would print it. */
export interface Recording extends Output {
  /** The human report, the lines `say` printed to stdout; empty under `--json`. */
  readonly stdout: () => string;
  /** The side notes `note` printed to stderr; empty under `--json`. */
  readonly stderr: () => string;
  /** The JSON document `print` printed under `--json`, else undefined. */
  readonly document: () => unknown;
  /** The process exit code recorded by `cli()` (`0` by default, `1` when a command sets `process.exitCode`). */
  readonly exitCode: () => number;
  readonly setExitCode: (code: number) => void;
}

export function recording(json = false): Recording {
  let command = "ownctx";
  let exitCode = 0;
  const written: string[] = [];
  const warnings: string[] = [];
  const said: string[] = [];
  const noted: string[] = [];
  let printed: unknown;
  return {
    json,
    command: () => command,
    setCommand: (name) => {
      command = name;
    },
    written: () => [...written],
    wrote: (paths) => {
      written.push(...paths);
    },
    warnings: () => [...warnings],
    warn: (lines) => {
      for (const line of lines) if (!json) said.push(`${formatWarning(line)}\n`);
      warnings.push(...lines);
    },
    say: (text) => {
      if (!json) said.push(`${text}\n`);
    },
    note: (text) => {
      if (!json) noted.push(`${text}\n`);
    },
    print: (document) => {
      if (json) printed = document;
    },
    intro: () => {},
    outro: () => {},
    noteBox: () => {},
    preview: (changes, commands = []) => {
      if (!json) said.push(`${formatPreview(changes, commands)}\n`);
    },
    diff: (text) => {
      if (!json) said.push(`${formatDiff(text)}\n`);
    },
    reconcile: (entry) => {
      if (!json) said.push(`${formatReconcileLine(entry)}\n`);
    },
    spin: async (_message, work) => work(),
    stdout: () => said.join(""),
    stderr: () => noted.join(""),
    document: () => printed,
    exitCode: () => exitCode,
    setExitCode: (code) => {
      exitCode = code;
    },
  };
}
