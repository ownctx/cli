// A scratch Vite Task project for gate.test.ts, whose steps `scripts/gate.ts` drives.
import { readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { run } from "./run.ts";
import { scratch } from "./scratch.ts";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const GATE = join(repo, "scripts", "gate.ts");
const bin = join(repo, "node_modules", ".bin");

// Three steps: `ok` and `last` pass, `broken` exits 3 in between. Each prints the Node version
// embedded in the task command prefix, so a log shows what the step ran with.
export const task = (name: string, code: number): string =>
  `console.log("${name}", "node=" + process.env.OWNCTX_NODE);\n` +
  `process.exitCode = ${String(code)};\n`;
/**
 * A vite.config.ts whose steps run `node <step>.mjs`, each prefixed with the running Node version
 * and leaving TMPDIR untracked, matching `config/run.ts`.
 */
export const viteConfig = (steps: readonly string[]): string => {
  const nodeEnv = `OWNCTX_NODE=${process.version}`;
  const tasks = steps.map((name) => {
    const file = `${name.replaceAll(":", "-")}.mjs`;
    return `      ${JSON.stringify(name)}: { command: "${nodeEnv} node ${file}", cache: { untrackedEnv: ["TMPDIR"] } },\n`;
  });
  return `export default {\n  run: {\n    tasks: {\n${tasks.join("")}    },\n  },\n};\n`;
};
/** The repository's self-ignoring run folder (`scripts/gate.ts` `LOG_ROOT`). */
export const RUN_FOLDER = ".tmp";
const FILES = {
  "package.json": `${JSON.stringify({ name: "gate-probe", private: true, type: "module" })}\n`,
  ".gitignore": "node_modules/\n",
  "vite.config.ts": viteConfig(["ok", "broken", "last"]),
  "ok.mjs": task("ok", 0),
  "broken.mjs": task("broken", 3),
  "last.mjs": task("last", 0),
};

// Sanitized log filename matching `scripts/gate.ts` (safe for Windows and CI artifact uploads).
const logFileName = (step: string): string => `${step.replaceAll(/[<>:"/\\|?*]/gu, "-")}.log`;

/** The line scripts/gate.ts prints for a failing step. */
export const failLine = (logs: string, step: string, code: number): string =>
  `${step} FAIL (exit ${String(code)}) → ${join(logs, logFileName(step))}`;
/** The summary line scripts/gate.ts prints last. */
export const summary = (
  logs: string,
  { passed = 0, replayed = 0, failed = 0, skipped = 0 } = {},
): string =>
  `gate: ${String(passed)} passed (${String(replayed)} replayed), ${String(failed)} failed, ${String(skipped)} skipped → ${logs}`;

/** A step's log as text, with Vite Task's colors stripped. */
export const logOf = (logs: string, step: string): string =>
  stripVTControlCharacters(readFileSync(join(logs, logFileName(step)), "utf8"));
/** Whether Vite Task replayed the step, by its summary in the step's log. */
export const replayedIn = (logs: string, step: string): boolean =>
  /^vp run: cache hit,/mu.test(logOf(logs, step));

export async function project() {
  const s = await scratch({ files: FILES });
  // The children find `vp` as the repository's package scripts do.
  const env = { ...s.env, PATH: `${bin}${delimiter}${s.env["PATH"] ?? ""}` };
  // The logs in the project's self-ignoring `.tmp/gate/` folder.
  const logs = join(s.project, RUN_FOLDER, "gate");
  const gate = async (
    args: readonly string[] = [],
    extra: Readonly<Record<string, string>> = {},
  ) => {
    const result = await run(process.execPath, [GATE, ...args], {
      cwd: s.project,
      env: { ...env, ...extra },
    });
    const lines = result.stdout.split(/\r?\n/u).filter((line) => line !== "");
    return { ...result, lines };
  };
  // Runs one task straight through Vite Task with the caller's plain environment.
  const runTask = (name: string) =>
    run(join(bin, process.platform === "win32" ? "vp.cmd" : "vp"), ["run", name], {
      cwd: s.project,
      env,
    });
  return { s, logs, gate, runTask };
}

export const versionsIn = (log: string) => {
  const [, node = ""] = /node=(\S+)/u.exec(readFileSync(log, "utf8")) ?? [];
  return { node };
};
