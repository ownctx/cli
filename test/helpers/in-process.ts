// Runs ownctx commands in-process through the CLI parser into a `Recording` (`./recording.ts`),
// with stdio TTY stubs for `canAsk`. Use `./sandbox.ts` when commands spawn child processes.
import { inject, onTestFinished, vi } from "vite-plus/test";
import { main, program } from "../../src/commands/program.ts";
import { EXIT } from "../../src/core/exit.ts";
import { type RulesyncRun, withRulesync } from "../../src/engines/rulesync/rulesync-start.ts";
import { type Recording, recording } from "./recording.ts";

export interface CliOptions {
  /**
   * `true`, the default: the repository's rulesync, which the global setup hands every worker
   * (./rulesync-global-setup.ts), is the copy found when the project holds none; `false`: the command finds
   * a copy as in a host, the project's or one on PATH, for a test of that lookup or of the install offer.
   */
  readonly seam?: boolean;
  /** Sees each of the command's runs of rulesync. */
  readonly onRun?: (run: RulesyncRun) => void;
}

/**
 * Runs `ownctx <args>` in `cwd` through the CLI's parser, in process: the flags commander reads, the
 * action that runs; resolves with what it printed, rejects with what the command threw.
 */
export async function cli(
  cwd: string,
  args: readonly string[],
  out: Recording = recording(args.includes("--json")),
  { seam = true, onRun }: CliOptions = {},
): Promise<Recording> {
  const back = process.cwd();
  const prevExit = process.exitCode;
  process.chdir(cwd);
  process.exitCode = EXIT.success;
  try {
    const parsing = () => program(out).parseAsync(["node", "ownctx", ...args]);
    const copy = inject("rulesync");
    const found = seam && copy !== undefined ? { copy } : {};
    await withRulesync({ ...found, ...(onRun === undefined ? {} : { onRun }) }, parsing);
    out.setExitCode(typeof process.exitCode === "number" ? process.exitCode : EXIT.success);
    return out;
  } finally {
    process.exitCode = prevExit;
    process.chdir(back);
  }
}

/**
 * Makes stdin, stdout, and stderr terminals, or not, until the running test ends: where `canAsk` looks
 * before a question, and where a stubbed prompt stands in for clack.
 */
export function terminal(isTTY: boolean): void {
  for (const stream of [process.stdin, process.stdout, process.stderr]) {
    const before = Object.getOwnPropertyDescriptor(stream, "isTTY");
    Object.defineProperty(stream, "isTTY", { value: isTTY, configurable: true, writable: true });
    onTestFinished(() => {
      if (before === undefined) Reflect.deleteProperty(stream, "isTTY");
      else Object.defineProperty(stream, "isTTY", before);
    });
  }
}

/** `ownctx <args>` through `main`, as the bin runs it, in `cwd`: the JSON document it printed, a failure's included. */
export async function documentOf(cwd: string, args: readonly string[]): Promise<unknown> {
  const printed: string[] = [];
  const stdout = vi.spyOn(process.stdout, "write").mockImplementation((text) => {
    printed.push(String(text));
    return true;
  });
  const back = process.cwd();
  process.chdir(cwd);
  onTestFinished(() => {
    process.exitCode = undefined;
  });
  try {
    const copy = inject("rulesync");
    const running = () => main(["node", "ownctx", ...args]);
    await withRulesync(copy === undefined ? {} : { copy }, running);
  } finally {
    process.chdir(back);
    stdout.mockRestore();
  }
  return JSON.parse(printed.join(""));
}
