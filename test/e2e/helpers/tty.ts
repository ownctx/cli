import { join } from "node:path";
import { spawn as spawnPty } from "@lydell/node-pty";
import { inject, vi } from "vite-plus/test";
import type { Env } from "../../helpers/env.ts";

/**
 * How long the CLI's first question may take, in ms: before it, the CLI resolves rulesync (npx may
 * fetch it), runs it once per short-list target to detect the harnesses, and renders (upgrade renders the
 * previous version too, through npx).
 */
export const FIRST_PROMPT = 150_000;

export interface Tty extends Disposable {
  /** Everything the child wrote to the terminal so far, stdout and stderr together. */
  readonly output: () => string;
  /** Types into the terminal: `"\r"` is Enter, `"\u001B[B"` the down arrow, `"\u0003"` Ctrl+C. */
  readonly write: (keys: string) => void;
  /** Resolves once the output holds `text`, rejects after `timeout` ms with what was seen. */
  readonly waitFor: (text: string, timeout: number) => Promise<void>;
  /** Resolves with the exit code once the child exits. */
  readonly exit: Promise<number>;
}

export interface TtyOptions {
  readonly cwd: string;
  readonly env: Env;
}

// node-pty takes the environment as is, without merging it over `process.env`.
function ptyEnv(set: Env): Record<string, string> {
  const env: Record<string, string> = { TERM: "xterm-256color" };
  for (const [name, value] of Object.entries(set)) {
    if (value !== undefined) env[name] = value;
  }
  return env;
}

/**
 * Runs a command on a pseudo-terminal, so its stdin and stdout are both TTYs as prompts require.
 * Windows starts an executable here, not a `.cmd` shim: pass `process.execPath` and a script.
 */
export function tty(file: string, args: readonly string[], options: TtyOptions): Tty {
  const env = ptyEnv(options.env);
  const child = spawnPty(file, [...args], {
    name: "xterm-256color",
    cols: 100,
    rows: 30,
    cwd: options.cwd,
    env,
  });
  let output = "";
  let exited = false;
  child.onData((data: string) => {
    output += data;
  });
  const exit = new Promise<number>((resolve) => {
    child.onExit((event: Readonly<{ exitCode: number }>) => {
      exited = true;
      resolve(event.exitCode);
    });
  });
  const waitFor = (text: string, timeout: number): Promise<void> =>
    vi.waitFor(
      () => {
        if (!output.includes(text))
          throw new Error(`no "${text}" after ${String(timeout)} ms; output:\n${output}`);
      },
      { timeout, interval: 50 },
    );
  return {
    output: () => output,
    write: (keys) => {
      child.write(keys);
    },
    waitFor,
    exit,
    // `using` kills a child still running, so a failed `waitFor` leaves no process behind.
    [Symbol.dispose]: () => {
      if (!exited) child.kill();
    },
  };
}

/** Runs the installed CLI on a pseudo-terminal, through Node rather than npm's bin shim. */
export function ownctxTty(args: readonly string[], options: TtyOptions): Tty {
  const cli = join(inject("ownctx").packageDir, "dist", "cli.mjs");
  return tty(process.execPath, [cli, ...args], options);
}
