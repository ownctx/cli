// Resolves the installed Rulesync binary (warning if outside `manifest.rulesync`), or offers an
// interactive install via the project's package manager (or `npm install -g` for global channel).
// A declared Rulesync missing from `node_modules` points to a frozen install rather than adding.
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { AGENTS, resolveCommand } from "package-manager-detector";
import { satisfies } from "semver";
import type { Channel } from "../../core/modes.ts";
import { canAsk, previewOnly, type WriteFlags } from "../../core/output.ts";
import { workspaceOf, workspaceRoot } from "../../core/package-copy.ts";
import { type Env, runAttached } from "../../core/process.ts";
import {
  findRulesync,
  type NoRulesync,
  type Rulesync,
  RulesyncError,
} from "../../engines/rulesync/rulesync-run.ts";
import { packageManager } from "../detect/detect-package-manager.ts";
import { isValidRulesyncVersion } from "./rulesync-flags.ts";

export type { Rulesync };

/** What a command knows when it first needs rulesync. */
export interface RulesyncResolveOptions {
  /** The command's flags: a terminal's yes installs, never `--yes`, `--json`, or `--dry-run`. */
  readonly flags?: WriteFlags;
  /** The channel the answers name, when known: `global` installs on the machine. */
  readonly channel?: Channel | undefined;
  /** Optional Rulesync semver range declared by the template (`manifest.rulesync`). */
  readonly range?: string | undefined;
  /** Explicit Rulesync install spec passed via `--rulesync-version <spec>`. */
  readonly version?: string | undefined;
  /** Receives warnings (declared fallback or installed version outside `range`). */
  readonly onWarn?: (message: string) => void;
}

const PLAIN_ARG = /^[A-Za-z0-9_@./:+-]+$/u;

// Quotes arguments with shell metacharacters (such as `^`, `>=`, `~`, or spaces in semver ranges)
// when displaying an install command for copy-paste, leaving plain specs unquoted.
const quoteArg = (arg: string): string =>
  PLAIN_ARG.test(arg) ? arg : `"${arg.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

const formatLine = (line: readonly string[]): string => line.map(quoteArg).join(" ");

// The detected package manager's line for `command`, npm's when none is detected. A workspace member's
// lockfile sits at its workspace root, where the lookup stops.
async function managerLine(
  root: string,
  command: "add" | "frozen",
  args: readonly string[],
  npm: readonly string[],
): Promise<readonly string[]> {
  const real = realpathSync(root);
  const manager = await packageManager(real, workspaceOf(real));
  const agent = AGENTS.find((name) => name === manager?.agent);
  if (agent === undefined || manager?.name === "npm") return [...npm, ...args];
  // Yarn classic refuses to add to a workspace root without -W (`yarn add` at a root declaring
  // workspaces: "run this command again with the -W flag"); pnpm and yarn berry need no flag.
  const rootFlag = agent === "yarn" && command === "add" && workspaceRoot(real) ? ["-W"] : [];
  const resolved = resolveCommand(agent, command, [...args, ...rootFlag]);
  return resolved === null ? [...npm, ...args] : [resolved.command, ...resolved.args];
}

// The install the offer runs: a devDependency where the project has a package.json and does not
// choose the channel global, so its lockfile pins one version for the team.
function installLine(
  root: string,
  version: string,
  channel: Channel | undefined,
): Promise<readonly string[]> {
  const spec = `rulesync@${version}`;
  if (channel === "global" || !existsSync(join(root, "package.json")))
    return Promise.resolve(["npm", "install", "-g", spec]);
  return managerLine(root, "add", ["-D", spec], ["npm", "install"]);
}

// The calling npm's configuration (`npx ownctx` sets its own `npm_config_*`, the package among them)
// stays out of the install, which reads the project's and the user's: npm reads these variables in
// any case.
function installEnv(): Env {
  const env: Record<string, undefined> = {};
  for (const name of Object.keys(process.env))
    if (name.toLowerCase().startsWith("npm_config_")) env[name] = undefined;
  return env;
}

const unavailable = (why: string, line: readonly string[]): RulesyncError =>
  new RulesyncError(
    "RULESYNC_UNAVAILABLE",
    `${why}: run ${formatLine(line)}, then run the command again; nothing was written`,
  );

function warnIfOutOfRange(found: Rulesync, options: RulesyncResolveOptions): void {
  if (options.range !== undefined && !satisfies(found.version, options.range))
    options.onWarn?.(
      `Warning: installed rulesync ${found.version} does not satisfy the template's expected range ${options.range}; continuing with ${found.version}.`,
    );
}

// 2-step install spec rule: `--rulesync-version` or `manifest.rulesync`, else prompt interactively
// pre-filled with `"latest"` (defaulting to `"latest"` off-TTY).
async function installSpec(options: RulesyncResolveOptions, interactive: boolean): Promise<string> {
  const explicit = options.version ?? options.range;
  if (explicit !== undefined) return explicit;
  if (!interactive) return "latest";
  const { text } = await import("../../core/prompts.ts");
  return text("No rulesync is installed for this project. Version to install:", "latest", (value) =>
    isValidRulesyncVersion(value)
      ? undefined
      : 'Expected "latest" or a valid semver version or range with no whitespace',
  );
}

async function offer(
  root: string,
  options: RulesyncResolveOptions,
  none: NoRulesync,
): Promise<Rulesync> {
  if (none.declared) {
    const line = await managerLine(root, "frozen", [], ["npm", "ci"]);
    throw unavailable(
      "package.json declares rulesync, but no copy is installed under node_modules",
      line,
    );
  }
  const { flags } = options;
  const interactive = flags !== undefined && !previewOnly(flags) && canAsk(flags);
  const spec = await installSpec(options, interactive);
  const line = await installLine(root, spec, options.channel);
  const passed = none.rejected.length === 0 ? "" : ` (${none.rejected.join("; ")})`;
  const why = `no rulesync is installed for this project${passed}`;
  if (!interactive) throw unavailable(why, line);
  const { confirm } = await import("../../core/prompts.ts");
  const asked = `No rulesync is installed for this project. Run ${formatLine(line)} now?`;
  if (!(await confirm(asked, false))) throw unavailable(why, line);
  const [file = "npm", ...args] = line;
  const installCwd = existsSync(root) ? root : process.cwd();
  const installed = await runAttached(file, args, { cwd: installCwd, env: installEnv() });
  if (installed.exitCode !== 0)
    throw new RulesyncError(
      "RULESYNC_UNAVAILABLE",
      `${installed.command} exited with ${String(installed.exitCode)}; nothing was written`,
    );
  const found = await findRulesync(root, { fresh: true });
  if (found.origin !== null) return found;
  throw new RulesyncError(
    "RULESYNC_UNAVAILABLE",
    `${installed.command} succeeded, but no rulesync resolves from the project or PATH yet (open a new shell after a global install); nothing was written`,
  );
}

/**
 * The rulesync the command at `root` runs, found once per command; with none installed, the install
 * offer, else a refusal naming the install line. Warns without blocking when package.json declares
 * rulesync without node_modules (falling back to PATH) or when the resolved copy falls outside an
 * optional `need.range`.
 */
export async function ensureRulesync(
  root: string,
  options: RulesyncResolveOptions = {},
): Promise<Rulesync> {
  const initial = await findRulesync(root);
  const found = initial.origin === null ? await offer(root, options, initial) : initial;
  if (found.declaredFallback === true) {
    const line = await managerLine(root, "frozen", [], ["npm", "ci"]);
    options.onWarn?.(
      `package.json declares rulesync, but no copy is installed under node_modules; falling back to ${found.said} (run ${formatLine(line)} to use the project's version)`,
    );
  }
  warnIfOutOfRange(found, options);
  return found;
}
