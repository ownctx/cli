// How ownctx starts rulesync within one command: each
// run logged, so the command names rulesync once it ran and the runs per command can be counted; and
// the integration tests' seam, the copy found when the project holds none.
import { AsyncLocalStorage } from "node:async_hooks";
import * as v from "valibot";
import { CliError } from "../../core/output.ts";
import { type Env, failureLine, run, type RunResult, TIMEOUT } from "../../core/process.ts";
import { lf } from "../../core/text.ts";
import { FEATURES } from "./rulesync-config.ts";

/** What starts one copy of rulesync. */
export interface RulesyncStart {
  readonly version: string;
  /** The executable to start, and the arguments that come before rulesync's own. */
  readonly file: string;
  readonly prefix: readonly string[];
  /** The environment the copy runs with. */
  readonly env: Env;
  /** One line saying which rulesync runs. */
  readonly said: string;
}

/** One run of rulesync: the copy's version and line, and rulesync's arguments. */
export interface RulesyncRun {
  readonly version: string;
  readonly said: string;
  readonly args: readonly string[];
}

/**
 * The copy the integration tests hand every command whose project holds none (the repository's own
 * rulesync), found before any on PATH.
 */
export interface RulesyncCopy {
  readonly version: string;
  readonly file: string;
  readonly prefix: readonly string[];
}

// One command: its runs and the seam's copy. The CLI runs one command per process, the integration
// tests one per `withRulesync`.
interface RunContext {
  readonly copy?: RulesyncCopy;
  readonly onRun?: (run: RulesyncRun) => void;
  readonly runs: RulesyncRun[];
  /** The warnings its conversions' imports wrote (rulesync-convert.ts), for the conversion warning. */
  readonly warned: string[];
}
const processContext: RunContext = { runs: [], warned: [] };
const contexts = new AsyncLocalStorage<RunContext>();
const currentContext = (): RunContext => contexts.getStore() ?? processContext;

/**
 * Runs `action` as one command of its own: `onRun` sees each of its runs of rulesync, and `copy`, set
 * by the integration tests only, never by the CLI, is the copy found when the project holds none.
 */
export function withRulesync<Result>(
  options: {
    readonly copy?: RulesyncCopy;
    readonly onRun?: (run: RulesyncRun) => void;
  },
  action: () => Result,
): Result {
  return contexts.run({ ...options, runs: [], warned: [] }, action);
}

/** The running command, a key for what it keeps of rulesync. */
export const commandContext = (): object => currentContext();

/** The integration tests' copy, if this command has one. */
export const seamCopy = (): RulesyncCopy | undefined => currentContext().copy;

/** The runs of rulesync this command made, in order. */
export const rulesyncRuns = (): readonly RulesyncRun[] => currentContext().runs;

/** The warnings this command's conversions' imports wrote, as rulesync wrote them. */
export const conversionWarnings = (): readonly string[] => [...currentContext().warned];

/** Notes the warnings a conversion's import of this command wrote. */
export function noteConversionWarnings(lines: readonly string[]): void {
  currentContext().warned.push(...lines);
}

/** Logs a run of rulesync this command made. */
export function noteRun(entry: RulesyncRun): void {
  const { runs, onRun } = currentContext();
  runs.push(entry);
  onRun?.(entry);
}

/** Runs `rulesync <args>` with `rulesync` in `cwd`, never throwing for rulesync's own failure. */
export function startRulesync(
  rulesync: RulesyncStart,
  args: readonly string[],
  options: { readonly cwd: string; readonly timeout?: number },
): Promise<RunResult> {
  noteRun({ version: rulesync.version, said: rulesync.said, args });
  return run(rulesync.file, [...rulesync.prefix, ...args], {
    cwd: options.cwd,
    env: rulesync.env,
    timeout: options.timeout ?? TIMEOUT,
  });
}

// rulesync's `--json` result document, its documented keys only (`rulesync docs reference/cli-commands`
// § JSON Output): `success`, and `warnings`, omitted when nothing warned.
const ResultDocument = v.object({
  success: v.boolean(),
  warnings: v.optional(v.array(v.string())),
});

/** One run of `rulesync import --json`: its command, exit code, output, and documented result. */
export interface ImportRun {
  readonly command: string;
  readonly exit: number;
  /** rulesync's output as it printed it. */
  readonly out: string;
  /** Its document's `success`; false when it printed no document. */
  readonly success: boolean;
  /** Its document's `warnings`, as rulesync wrote them. */
  readonly warnings: readonly string[];
}

// The result document in `text`, the whole of one stream; undefined when it holds none.
function parseImportResult(text: string): v.InferOutput<typeof ResultDocument> | undefined {
  try {
    const parsed = v.safeParse(ResultDocument, JSON.parse(text));
    return parsed.success ? parsed.output : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `rulesync import --json` for `target` in `dir`, `features` named (ownctx's by default): its
 * command, exit code, output, and its document's `success` and `warnings`; an import that could not run
 * at all refuses.
 */
export async function startImport(
  rulesync: RulesyncStart,
  dir: string,
  target: string,
  features: readonly string[] = FEATURES,
): Promise<ImportRun> {
  // Without --features, rulesync imports rules only.
  const args = ["import", "--targets", target, "--features", features.join(","), "--json"];
  const result = await startRulesync(rulesync, args, { cwd: dir });
  if (!result.ok && result.reason !== "exit")
    throw new CliError("RULESYNC_FAILED", `${failureLine(result)}; nothing was written`);
  const exit = result.ok ? 0 : result.exitCode;
  const out = lf(`${result.stdout}\n${result.stderr}`).trim();
  const document = parseImportResult(result.stdout) ?? parseImportResult(result.stderr);
  const command = `rulesync ${args.join(" ")}`;
  return {
    command,
    exit,
    out,
    success: exit === 0 && document?.success === true,
    warnings: document?.warnings ?? [],
  };
}

/** Refuses an import that did not succeed, with rulesync's output as it printed it. */
export function checkImported(imported: ImportRun): void {
  if (!imported.success)
    throw new CliError(
      "RULESYNC_FAILED",
      `${imported.command} exited with ${String(imported.exit)}:\n${imported.out}\nnothing was written`,
    );
}
