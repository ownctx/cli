// node scripts/gate.ts [--full] [--fresh] [<step> …]
// Runs `vite.config.ts` `run.tasks` through `vp run <step>` (skipping `standaloneTasks` unless named,
// and `deferredFromChanged` unless `--full` or named), writing logs to `.tmp/gate/<step>.log` and failing
// fast unless `--full`.
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs, stripVTControlCharacters } from "node:util";
import spawn, { SubprocessError } from "nano-spawn";
import { resolveConfigFromFile } from "vite-plus";
import { deferredFromChanged, standaloneTasks } from "../config/run.ts";

const LOG_ROOT = ".tmp";
const FALLBACK_DIR = "oc-gate";

const { values, positionals } = parseArgs({
  options: {
    full: { type: "boolean", default: false },
    fresh: { type: "boolean", default: false },
  },
  allowPositionals: true,
});

function refuse(message: string): never {
  console.error(`gate: ${message}`);
  process.exit(2);
}

// `.tmp/gate/` at the top of the working tree, the folder ignoring itself through the `.gitignore`
// whoever creates it writes; the OS temp folder's `oc-gate/` when no file can be written there
// (a sandbox may keep it read-only) or outside git.
async function logFolder(root: string): Promise<string> {
  try {
    const { stdout } = await spawn("git", ["rev-parse", "--show-toplevel"], { cwd: root });
    const top = join(stdout.trim(), LOG_ROOT);
    const dir = join(top, "gate");
    mkdirSync(dir, { recursive: true });
    const ignore = join(top, ".gitignore");
    if (!existsSync(ignore)) writeFileSync(ignore, "*\n");
    const probe = join(dir, `.probe-${String(process.pid)}`);
    writeFileSync(probe, "");
    rmSync(probe);
    return dir;
  } catch {
    const dir = join(tmpdir(), FALLBACK_DIR);
    mkdirSync(dir, { recursive: true });
    return dir;
  }
}

const root = process.cwd();
// Vite's config loading sets NODE_ENV to "development" when the caller left it unset, and the `vp` tools
// report NODE_ENV to Vite Task, which fingerprints it: the steps get the caller's, as `vp run <step>`
// run by hand does, so a pass from either replays in the other.
const callerNodeEnv = process.env["NODE_ENV"];
const config = await resolveConfigFromFile(resolve(root, "vite.config.ts"));
if (callerNodeEnv === undefined) delete process.env["NODE_ENV"];
const deferred = new Set<string>(deferredFromChanged);
const standalone = new Set<string>(standaloneTasks);
const defined = Object.keys(config.run?.tasks ?? {});
if (defined.length === 0) refuse("vite.config.ts defines no run.tasks");
if (values.full && positionals.length > 0) {
  refuse("gate takes no steps; use gate:changed -- <step>");
}
// `vp cache clean` empties every step's entry: a fresh run of one step would throw the others' passes away.
if (values.fresh && positionals.length > 0) {
  refuse("--fresh takes no steps; run gate -- --fresh or gate:changed -- --fresh");
}
// Steps skipped by gate:changed or standalone tasks are not selected, so the summary counts them
// nowhere. The lists are the repository's, whatever project the run is in: the scratch projects of
// the tests stand for it.
const steps =
  positionals.length > 0
    ? positionals
    : defined.filter((step) => !standalone.has(step) && (values.full || !deferred.has(step)));

const logs = await logFolder(root);

if (values.fresh) {
  try {
    await spawn("vp", ["cache", "clean"], { cwd: root, preferLocal: true, stdin: "ignore" });
  } catch (error) {
    const why = error instanceof SubprocessError ? error.stderr.split("\n")[0] : String(error);
    refuse(`vp cache clean failed (${why ?? ""}); no step ran`);
  }
}

const logFileName = (step: string): string => `${step.replaceAll(/[<>:"/\\|?*]/gu, "-")}.log`;

async function runStep(
  step: string,
): Promise<{ code: number; replayed: boolean; log: string; output: string }> {
  let code = 0;
  let output: string;
  try {
    ({ output } = await spawn("vp", ["run", step], {
      cwd: root,
      preferLocal: true,
      stdin: "ignore",
    }));
  } catch (error) {
    // No exit code and no signal: `vp` itself could not start, so the gate cannot either.
    if (!(error instanceof SubprocessError)) throw error;
    if (error.exitCode === undefined && error.signalName === undefined) throw error;
    ({ output } = error);
    code = error.exitCode ?? 1;
  }
  const log = join(logs, logFileName(step));
  writeFileSync(log, `${output}\n`);
  const replayed = code === 0 && /^vp run: cache hit,/mu.test(stripVTControlCharacters(output));
  return { code, replayed, log, output };
}

let failed: string | undefined;
const count = { passed: 0, replayed: 0, failed: 0, skipped: 0 };
for (const step of steps) {
  if (failed !== undefined && !values.full) {
    count.skipped += 1;
    continue;
  }
  // oxlint-disable-next-line no-await-in-loop -- one step at a time, each failure printed as it ends.
  const result = await runStep(step);
  if (result.code === 0) {
    count.passed += 1;
    if (result.replayed) count.replayed += 1;
    continue;
  }
  failed ??= step;
  count.failed += 1;
  console.log(`${step} FAIL (exit ${String(result.code)}) → ${result.log}`);
  // In a GitHub Actions run the log file is out of reach: its content, Vitest's `::error` annotations
  // included, reaches the run's output folded under the FAIL line.
  if (process.env["GITHUB_ACTIONS"] === "true") {
    console.log(`::group::${step} log\n${result.output}\n::endgroup::`);
  }
}
const { passed, replayed, failed: failures, skipped } = count;
console.log(
  `gate: ${String(passed)} passed (${String(replayed)} replayed), ${String(failures)} failed, ${String(skipped)} skipped → ${logs}`,
);
const githubOutput = process.env["GITHUB_OUTPUT"];
if (process.env["GITHUB_ACTIONS"] === "true" && githubOutput) {
  // GitHub Actions reads step outputs from this file so CI can gate cache saves on new passes.
  appendFileSync(
    githubOutput,
    `passed=${String(passed)}\nreplayed=${String(replayed)}\nfailed=${String(failures)}\nskipped=${String(skipped)}\n`,
  );
}
process.exitCode = failed === undefined ? 0 : 1;
