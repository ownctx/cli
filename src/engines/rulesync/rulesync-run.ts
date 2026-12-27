// Rulesync binary resolution (project node_modules first, then global PATH) and execution,
// memoized once per command scope.
import { dirname } from "node:path";
import { valid } from "semver";
import { declares, projectCopy, readCopy } from "../../core/package-copy.ts";
import { type Env, failureLine, lastLine, onPath, run } from "../../core/process.ts";
import {
  commandContext,
  noteRun,
  type RulesyncStart,
  seamCopy,
  startRulesync,
} from "./rulesync-start.ts";

/** A failure to resolve or run rulesync: one line for the developer, exit 1. */
export class RulesyncError extends Error {
  override readonly name = "RulesyncError";
  readonly code: "RULESYNC_UNAVAILABLE" | "RULESYNC_FAILED";
  /** Why a run failed: rulesync's exit, or a copy that did not run to it; absent off a run. */
  readonly reason: string | undefined;

  constructor(code: RulesyncError["code"], message: string, reason?: string) {
    super(message);
    this.code = code;
    this.reason = reason;
  }
}

export interface Rulesync extends RulesyncStart {
  /** Where the copy comes from: the project's (`repo`), PATH's (`global`), or the tests' seam. */
  readonly origin: "repo" | "global" | "seam";
  /** True when package.json declares rulesync without node_modules and ownctx fell back to this copy. */
  readonly declaredFallback?: boolean;
}

/** No usable installed copy of rulesync. */
export interface NoRulesync {
  readonly origin: null;
  /** The project's package.json declares rulesync: its install (`npm ci`) was not run. */
  readonly declared: boolean;
  /** Why each copy on PATH was passed over. */
  readonly rejected: readonly string[];
}

export interface FindOptions {
  /** Variables over this process's environment, PATH included. */
  readonly env?: Env;
  /** Look again, after an install. */
  readonly fresh?: boolean;
}

const PROBE_TIMEOUT = 30_000;

function projectRulesyncCopy(root: string, env: Env): Rulesync | null {
  const copy = projectCopy("rulesync", root);
  if (copy === null) return null;
  const { where } = copy;
  const { version, file } = readCopy("rulesync", copy);
  if (valid(version) === null)
    throw new RulesyncError(
      "RULESYNC_UNAVAILABLE",
      `${where} has an invalid rulesync version (${version}): reinstall rulesync in the project, then run the command again; nothing was written`,
    );
  const said = `rulesync ${version}: ${where}`;
  const prefix = [file ?? dirname(copy.manifest)];
  return { origin: "repo", version, file: process.execPath, prefix, env, said };
}

// A copy on PATH is used on exit 0 and any valid semver version: being on PATH proves nothing (a
// mise shim with no version set exits 1).
async function probe(path: string, env: Env): Promise<string | { readonly why: string }> {
  const result = await run(path, ["--version"], { env, timeout: PROBE_TIMEOUT });
  noteRun({ version: lastLine(result.stdout), said: path, args: ["--version"] });
  if (!result.ok) return { why: failureLine(result) };
  const version = valid(lastLine(result.stdout));
  if (version === null) return { why: `${path} printed no version` };
  return version;
}

async function globalRulesyncCopy(env: Env): Promise<Rulesync | readonly string[]> {
  // A project's node_modules/.bin on PATH (under `npm run`) is no global install.
  const all = (await onPath("rulesync", { ...process.env, ...env })).filter(
    (path) => !/node_modules[/\\]\.bin[/\\][^/\\]+$/u.test(path),
  );
  const rejected: string[] = [];
  for (const path of all) {
    // oxlint-disable-next-line no-await-in-loop -- sequential by design: the first copy accepted in PATH order wins, and the copies after it are never probed.
    const found = await probe(path, env);
    if (typeof found !== "string") {
      rejected.push(found.why);
      continue;
    }
    return {
      origin: "global",
      version: found,
      file: path,
      prefix: [],
      env,
      said: `rulesync ${found}: ${path}`,
    };
  }
  return rejected;
}

async function findFresh(root: string, env: Env): Promise<Rulesync | NoRulesync> {
  const own = projectRulesyncCopy(root, env);
  if (own !== null) return own;
  const declared = declares("rulesync", root);
  const copy = seamCopy();
  if (copy !== undefined) {
    const said = `rulesync ${copy.version}: ${[copy.file, ...copy.prefix].join(" ")}`;
    return {
      origin: "seam",
      ...copy,
      env,
      said,
      ...(declared ? { declaredFallback: true } : {}),
    };
  }
  const global = await globalRulesyncCopy(env);
  if ("origin" in global) return declared ? { ...global, declaredFallback: true } : global;
  return { origin: null, declared, rejected: global };
}

const memos = new WeakMap<object, Map<string, Promise<Rulesync | NoRulesync>>>();

/**
 * The installed rulesync ownctx runs in the project at `root`, looked up once per command unless
 * `fresh`; accepts any valid semver version and throws a `RulesyncError` if a project copy has an
 * invalid version.
 */
export function findRulesync(
  root: string,
  options: FindOptions = {},
): Promise<Rulesync | NoRulesync> {
  const { env = {}, fresh = false } = options;
  const key = commandContext();
  const memo = memos.get(key) ?? new Map<string, Promise<Rulesync | NoRulesync>>();
  memos.set(key, memo);
  const known = memo.get(root);
  if (known !== undefined && !fresh) return known;
  const finding = findFresh(root, env);
  memo.set(root, finding);
  finding.catch(() => memo.delete(root));
  return finding;
}

export interface RunRulesyncOptions {
  readonly cwd: string;
}

/** Runs `rulesync <args>` with the resolved copy; throws a `RulesyncError` naming the failure. */
export async function runRulesync(
  rulesync: Rulesync,
  args: readonly string[],
  options: RunRulesyncOptions,
): Promise<{ readonly stdout: string; readonly stderr: string }> {
  const result = await startRulesync(rulesync, args, options);
  if (result.ok) return { stdout: result.stdout, stderr: result.stderr };
  // rulesync's own output as it printed it, never parsed: only its `--json` document's `success`,
  // `warnings`, and `data` are documented (`rulesync docs reference/cli-commands` § JSON Output).
  const printed = (result.stderr.trim() === "" ? result.stdout : result.stderr).trim();
  if (result.reason !== "exit" || printed === "")
    throw new RulesyncError("RULESYNC_FAILED", failureLine(result), result.reason);
  throw new RulesyncError(
    "RULESYNC_FAILED",
    `${result.command} exited with ${String(result.exitCode)}:\n${printed}`,
    result.reason,
  );
}
