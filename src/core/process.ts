// Child-process runner via `nano-spawn` (never a shell) with hard process-tree timeouts:
// POSIX children lead their own process group (killed without `ps`, which `node:*-slim` lacks);
// Windows uses `tree-kill` (`taskkill /T`).
import { win32 } from "node:path";
import spawn, { SubprocessError } from "nano-spawn";
import treeKill from "tree-kill";
import which from "which";

/** Variables for a child: each one set over this process's environment, `undefined` removing one. */
export type Env = Readonly<Record<string, string | undefined>>;

export interface RunOptions {
  readonly cwd?: string;
  readonly env?: Env;
  /** Written to the child's stdin. */
  readonly input?: string;
  /** Milliseconds before the child's process tree is killed. */
  readonly timeout?: number;
}

interface ProcessOutput {
  /** The file and arguments, for a message only. */
  readonly command: string;
  /** Without its trailing newline. */
  readonly stdout: string;
  readonly stderr: string;
}

export type RunFailure = ProcessOutput & { readonly ok: false } & (
    | { readonly reason: "exit"; readonly exitCode: number }
    | { readonly reason: "signal"; readonly signal: string }
    | { readonly reason: "timeout"; readonly timeout: number }
    | { readonly reason: "missing" }
    | { readonly reason: "start"; readonly code: string }
  );

/** The outcome of a child: a non-zero exit is data here (`git merge-file` reports conflicts that way). */
export type RunResult = (ProcessOutput & { readonly ok: true }) | RunFailure;

/** How long a child may run before its tree is killed, unless the caller sets another limit. */
export const TIMEOUT = 120_000;
// How long a killed tree gets to close its streams, so the result keeps what it printed.
const GRACE = 1000;

// On Windows a variable's name is case-insensitive and the child gets the first spelling in sorted
// order, so an override applies to every spelling this process has (`Path` for `PATH`).
function spelled(env: Env): Env {
  if (process.platform !== "win32") return env;
  const all: Record<string, string | undefined> = { ...env };
  for (const [key, value] of Object.entries(env)) {
    for (const name of Object.keys(process.env)) {
      if (name.toUpperCase() === key.toUpperCase()) all[name] = value;
    }
  }
  return all;
}

const windows = process.platform === "win32";

function killGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    // The group is already gone.
    if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
  }
}

function killTree(pid: number): Promise<void> {
  if (!windows) {
    killGroup(pid, "SIGKILL");
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    treeKill(pid, "SIGKILL", () => {
      resolve();
    });
  });
}

// The live groups: a detached child no longer gets the terminal's Ctrl-C, nor its SIGHUP when it
// closes, so the CLI forwards them.
const groups = new Set<number>();
const FORWARDED = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

function forward(signal: NodeJS.Signals): void {
  for (const pid of groups) killGroup(pid, signal);
  for (const name of FORWARDED) process.off(name, forward);
  // With no other listener, the signal ends the CLI as it would have without this one.
  if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
}

function track(pid: number): void {
  if (groups.size === 0) for (const name of FORWARDED) process.on(name, forward);
  groups.add(pid);
}

function untrack(pid: number): void {
  groups.delete(pid);
  if (groups.size === 0) for (const name of FORWARDED) process.off(name, forward);
}

// null after `ms`; the timer does not keep the CLI alive once the child has settled.
function after(ms: number): Promise<null> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(null);
    }, ms).unref();
  });
}

function failed(error: unknown, command: string): RunFailure {
  if (!(error instanceof SubprocessError)) throw error;
  const output = { ok: false, command, stdout: error.stdout, stderr: error.stderr } as const;
  // On Windows nano-spawn starts a file that is no .exe through cmd, which reports a missing one so.
  if (
    windows &&
    error.exitCode === 1 &&
    /is not recognized as an internal or external command/u.test(error.stderr)
  ) {
    return { ...output, reason: "missing" };
  }
  if (error.exitCode !== undefined) return { ...output, reason: "exit", exitCode: error.exitCode };
  if (error.signalName !== undefined)
    return { ...output, reason: "signal", signal: error.signalName };
  const code =
    error.cause instanceof Error && "code" in error.cause ? String(error.cause.code) : "UNKNOWN";
  return code === "ENOENT"
    ? { ...output, reason: "missing" }
    : { ...output, reason: "start", code };
}

async function awaitWithTimeout(
  settled: Promise<RunResult>,
  pid: number | undefined,
  timeout: number,
  command: string,
): Promise<RunResult> {
  if (pid !== undefined && !windows) track(pid);
  try {
    const outcome = await Promise.race([settled, after(timeout)]);
    if (outcome !== null) return outcome;
    if (pid !== undefined) await killTree(pid);
  } finally {
    if (pid !== undefined && !windows) untrack(pid);
  }
  const late = await Promise.race([settled, after(GRACE)]);
  return {
    ok: false,
    command,
    stdout: late?.stdout ?? "",
    stderr: late?.stderr ?? "",
    reason: "timeout",
    timeout,
  };
}

/** Runs `file` with `args`; never throws for the child's own failure. */
export async function run(
  file: string,
  args: readonly string[],
  options: RunOptions = {},
): Promise<RunResult> {
  const { cwd, env = {}, input, timeout = TIMEOUT } = options;
  const command = [file, ...args].join(" ");
  const subprocess = spawn(file, args, {
    env: spelled(env),
    detached: !windows,
    ...(cwd === undefined ? {} : { cwd }),
    ...(input === undefined ? {} : { input }),
  });
  const settled = (async (): Promise<RunResult> => {
    try {
      const { stdout, stderr } = await subprocess;
      return { ok: true, command, stdout, stderr };
    } catch (error) {
      return failed(error, command);
    }
  })();
  // A child that could not start has no pid; `settled` holds its failure.
  const child = await subprocess.nodeChildProcess.catch(() => null);
  return awaitWithTimeout(settled, child?.pid, timeout, command);
}

/**
 * Runs `file` on the CLI's own terminal: stdio inherited and the child left in the CLI's process
 * group, so it can ask a question and gets Ctrl-C itself (`npm install -g`, which may prompt). No
 * timeout: the developer watches it. `exitCode` is null when the child could not start or was killed.
 */
export async function runAttached(
  file: string,
  args: readonly string[],
  options: Pick<RunOptions, "cwd" | "env"> = {},
): Promise<{ readonly command: string; readonly exitCode: number | null }> {
  const { cwd, env = {} } = options;
  const command = [file, ...args].join(" ");
  try {
    await spawn(file, args, {
      env: spelled(env),
      stdio: "inherit",
      ...(cwd === undefined ? {} : { cwd }),
    });
    return { command, exitCode: 0 };
  } catch (error) {
    if (!(error instanceof SubprocessError)) throw error;
    return { command, exitCode: error.exitCode ?? null };
  }
}

/** The last non-empty line of `text`, trimmed. */
export function lastLine(text: string): string {
  return (
    text
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .findLast((line) => line !== "") ?? ""
  );
}

/** One line naming how a child failed, with the last line it printed; no stack trace. */
export function failureLine(failure: RunFailure): string {
  const said = lastLine(failure.stderr) || lastLine(failure.stdout);
  const tail = said === "" ? "" : `: ${said}`;
  const { command } = failure;
  if (failure.reason === "exit") return `${command} exited with ${failure.exitCode}${tail}`;
  if (failure.reason === "signal") return `${command} was killed by ${failure.signal}${tail}`;
  if (failure.reason === "timeout") {
    return `${command} timed out after ${failure.timeout / 1000} s and was stopped${tail}`;
  }
  if (failure.reason === "missing") return `${command}: command not found`;
  return `${command} could not start (${failure.code})`;
}

/**
 * The last case-insensitive entry for `key` in `env`, so `{ ...process.env, ...env }` overrides
 * earlier Windows spellings such as `Path` or differently cased `PATHEXT`.
 */
export function envVar(env: Env, key: string): string | undefined {
  const upper = key.toUpperCase();
  const match = Object.keys(env).findLast((name) => name.toUpperCase() === upper);
  return match === undefined ? undefined : env[match];
}

/** What makes two paths one file on `platform`: Windows ignores case and reads `/` as `\`. */
export const pathKey = (path: string, platform: NodeJS.Platform = process.platform): string =>
  platform === "win32" ? win32.normalize(path).toLowerCase() : path;

/**
 * Every `name` on the PATH of `env`, in PATH order (each PATHEXT extension on Windows), each file
 * once in its first spelling.
 */
export async function onPath(name: string, env: Env = process.env): Promise<readonly string[]> {
  const path = envVar(env, "PATH");
  const pathExt = envVar(env, "PATHEXT");
  const found = await which(name, {
    all: true,
    nothrow: true,
    ...(path === undefined ? {} : { path }),
    ...(pathExt === undefined ? {} : { pathExt }),
  });
  // which 7 tries each PATHEXT entry and its lower-case form, so Windows lists `rulesync.CMD` then
  // `rulesync.cmd`, one file; a PATH naming a folder twice repeats each hit on any OS.
  const seen = new Set<string>();
  return (found ?? []).filter((file) => {
    const key = pathKey(file);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
