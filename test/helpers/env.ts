import { existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { currentPath } from "./bin.ts";
import { registryBase } from "./fake-registry.ts";

export type Env = Readonly<Record<string, string | undefined>>;

// Kept from the parent: what Windows needs to start a process, and the temporary folders.
const kept = new Set([
  "SystemRoot",
  "SYSTEMROOT",
  "windir",
  "ComSpec",
  "PATHEXT",
  "TMPDIR",
  "TEMP",
  "TMP",
]);

// `npm run` and Vite Task put the repository's devDependencies first on PATH (rulesync among them),
// which a host does not have.
const devBin = /[/\\]node_modules[/\\]\.bin(?:[/\\]|$)/u;

// Holds only a launcher for the repository's rulesync, acting as a host's global copy.
const RULESYNC_BIN = fileURLToPath(new URL("../fixtures/rulesync-bin", import.meta.url));

/**
 * npm's cache of this machine, read before a test moves HOME: npx then downloads a package once per
 * machine, not once per test.
 */
export const NPM_CACHE =
  process.env["npm_config_cache"] ??
  (process.platform === "win32"
    ? join(process.env["LOCALAPPDATA"] ?? homedir(), "npm-cache")
    : join(homedir(), ".npm"));

// Read before tests move TMPDIR so child Node processes keep compile cache outside watched temp dirs.
const COMPILE_CACHE = join(tmpdir(), "node-compile-cache");

// Routes `@ownctx/*` lookups to the fake registry's empty namespace (deterministic E404, offline).
const OWNCTX_REGISTRY = `${await registryBase()}empty/`;

export interface EnvOptions {
  /** The isolated home folder. */
  readonly home: string;
  /** The folder git stops at when it looks for a repository. */
  readonly ceiling: string;
  /** npm's cache, kept so `npx` downloads a package once per machine, not once per test. */
  readonly npmCache: string;
  /** Variables a test sets, `FORCE_COLOR` for one; `undefined` removes one. */
  readonly set?: Env;
}

// Isolates home/cache/git/catalogs offline and strips repo devDependencies from PATH while keeping
// Node's compile cache and disabling npm audit (~140 ms per npx start).
function isolated({ home, ceiling, npmCache }: EnvOptions): Record<string, string> {
  const path = currentPath()
    .split(delimiter)
    .filter((entry) => entry !== "" && !devBin.test(entry));
  return {
    PATH: [dirname(process.execPath), RULESYNC_BIN, ...path].join(delimiter),
    HOME: home,
    USERPROFILE: home,
    APPDATA: join(home, "AppData", "Roaming"),
    LOCALAPPDATA: join(home, "AppData", "Local"),
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_CACHE_HOME: join(home, ".cache"),
    // A tool manager's writes, such as mise's shims after an `npm install -g`, stay under the home.
    XDG_DATA_HOME: join(home, ".local", "share"),
    XDG_STATE_HOME: join(home, ".local", "state"),
    OWNCTX_OFFICIAL_CATALOG: "false",
    OWNCTX_COMMUNITY_CATALOG: pathToFileURL(join(home, "no-community-catalog.git")).href,
    OWNCTX_NO_SYSTEM_CONFIG: "1",
    npm_config_cache: npmCache,
    npm_config_audit: "false",
    "npm_config_@ownctx:registry": OWNCTX_REGISTRY,
    NODE_COMPILE_CACHE: COMPILE_CACHE,
    GIT_CEILING_DIRECTORIES: ceiling,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "ownctx test",
    GIT_AUTHOR_EMAIL: "test@ownctx.invalid",
    GIT_COMMITTER_NAME: "ownctx test",
    GIT_COMMITTER_EMAIL: "test@ownctx.invalid",
  };
}

/**
 * The child's whole environment, which `sandbox` also gives the test's own process, built rather
 * than inherited: nano-spawn merges `env` over
 * `process.env`, so each parent variable not kept is set to `undefined`, which drops it. No
 * `FORCE_COLOR`, `NO_COLOR`, or `CI` reaches the child unless a test sets it.
 */
export function childEnv(options: EnvOptions): Env {
  const env: Record<string, string | undefined> = {};
  for (const name of Object.keys(process.env)) {
    env[name] = kept.has(name) ? process.env[name] : undefined;
  }
  return { ...env, ...isolated(options), ...options.set };
}

/**
 * The entries of `env` to stub in the test's own process, each variable in one spelling: Windows
 * treats `Path` and `PATH` as one, so removing the parent's `Path` there would remove the `PATH` set.
 */
export function toStub(env: Env): [string, string | undefined][] {
  const set = new Set(
    Object.entries(env)
      .filter(([, value]) => value !== undefined)
      .map(([name]) => name.toUpperCase()),
  );
  return Object.entries(env).filter(
    ([name, value]) => value !== undefined || !set.has(name.toUpperCase()),
  );
}

/**
 * The PATH of this process, `first` before it, without a folder holding a `rulesync`: the tests of the
 * install offer find no rulesync of the machine's own,
 * and keep node, npm, git, and the shell tools npm's own launcher may need.
 */
export function pathWithoutRulesync(...first: readonly string[]): string {
  const others = currentPath()
    .split(delimiter)
    .filter(
      (dir) =>
        dir !== "" && ["rulesync", "rulesync.cmd"].every((name) => !existsSync(join(dir, name))),
    );
  return [...first, ...others].join(delimiter);
}
