import spawn, { SubprocessError } from "nano-spawn";
import type { Env } from "./env.ts";

export interface Run {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface RunOptions {
  readonly cwd: string;
  readonly env: Env;
  /** Written to stdin; without it stdin is empty, never a terminal. */
  readonly input?: string;
}

/** Runs a command to its end and returns its exit code and output, whatever the code. */
export async function run(
  file: string,
  args: readonly string[],
  options: RunOptions,
): Promise<Run> {
  const { cwd, env, input } = options;
  try {
    const { stdout, stderr } = await spawn(file, args, {
      cwd,
      env,
      ...(input === undefined ? { stdin: "ignore" } : { input }),
    });
    return { exitCode: 0, stdout, stderr };
  } catch (error) {
    if (error instanceof SubprocessError && error.exitCode !== undefined) {
      return { exitCode: error.exitCode, stdout: error.stdout, stderr: error.stderr };
    }
    throw error;
  }
}
