// User-scope home and Rulesync harness-home environment variable resolution, plus isolated
// user-scope environment construction for scratch dry-runs and target probes.
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, parse, relative, resolve } from "node:path";
import { forwardSlashes } from "./text.ts";

/** Rulesync's documented harness-home environment variables in user scope. */
export const HARNESS_HOME_ENV_VARS = [
  "CLAUDE_CONFIG_DIR",
  "KIRO_HOME",
  "HERMES_HOME",
  "KIMI_CODE_HOME",
  "DEEPAGENTS_HOME",
  "PI_CODING_AGENT_DIR",
  "FREEHAND_HOME",
  "DSH_HOME",
  "KIMCHI_CODING_AGENT_DIR",
] as const;

export type HarnessHomeEnvVar = (typeof HARNESS_HOME_ENV_VARS)[number];

const COMPANION_HARNESS_HOME_ENV_VARS = [
  "KIMCHI_CODING_AGENT_DIR_DERIVED",
  "OMP_PROFILE",
  "PI_PROFILE",
  "PI_CONFIG_DIR",
] as const;

const OMP_PROFILE_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/u;
const WINDOWS_RESERVED_BASENAME_RE = /^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\..*)?$/iu;

/**
 * Resolves the effective user home directory from `env`, honoring non-empty `HOME_DIR` before
 * `HOME` / `USERPROFILE` / `os.homedir()` to match Rulesync's `getHomeDirectory()`.
 */
export function homeOf(env: NodeJS.ProcessEnv): string {
  const homeDir = env["HOME_DIR"];
  if (homeDir !== undefined && homeDir !== "") return resolve(homeDir);
  if (env === process.env) return resolve(homedir());
  const home = env["HOME"];
  if (home !== undefined && home !== "") return resolve(home);
  const userProfile = env["USERPROFILE"];
  if (userProfile !== undefined && userProfile !== "") return resolve(userProfile);
  return resolve(homedir());
}

function expandTilde(value: string, home: string): string {
  if (value === "~") return home;
  if (value.startsWith("~/") || (process.platform === "win32" && value.startsWith("~\\"))) {
    return resolve(home, value.slice(2).replace(/^[/\\]+/u, ""));
  }
  return resolve(value);
}

function isSameOrAncestor(ancestor: string, descendant: string): boolean {
  const a = process.platform === "darwin" ? ancestor.toLowerCase() : ancestor;
  const d = process.platform === "darwin" ? descendant.toLowerCase() : descendant;
  if (a === d) return true;
  const rel = relative(a, d);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

// Mirrors Rulesync's `resolveKiroHome()`: raw untrimmed absolute path, non-root, and neither the
// user home directory nor one of its ancestors.
function resolveKiroHome(raw: string, home: string): string | undefined {
  if (raw === "" || !isAbsolute(raw)) return undefined;
  if (process.platform === "win32" && /^[\\/]{2}[?.][\\/]/u.test(raw)) return undefined;
  const candidate = resolve(raw);
  if (parse(candidate).root === candidate) return undefined;
  if (isSameOrAncestor(candidate, home)) return undefined;
  return candidate;
}

interface HarnessHomeDescriptor {
  readonly name: Exclude<HarnessHomeEnvVar, "PI_CODING_AGENT_DIR">;
  readonly expandTilde?: boolean;
  readonly derivedEnvVar?: string;
  readonly resolve?: (raw: string, home: string) => string | undefined;
}

const SINGLE_VAR_HARNESS_HOMES: readonly HarnessHomeDescriptor[] = [
  { name: "CLAUDE_CONFIG_DIR" },
  { name: "KIRO_HOME", resolve: resolveKiroHome },
  { name: "HERMES_HOME" },
  { name: "KIMI_CODE_HOME" },
  { name: "DEEPAGENTS_HOME", expandTilde: true },
  { name: "FREEHAND_HOME" },
  { name: "DSH_HOME", expandTilde: true },
  {
    name: "KIMCHI_CODING_AGENT_DIR",
    expandTilde: true,
    derivedEnvVar: "KIMCHI_CODING_AGENT_DIR_DERIVED",
  },
];

type OmpProfileResult =
  | { readonly kind: "none" }
  | { readonly kind: "invalid" }
  | { readonly kind: "valid"; readonly name: string };

function parseOmpProfile(profile: string | undefined): OmpProfileResult {
  const normalized = profile?.trim();
  if (normalized === undefined || normalized === "" || normalized === "default") {
    return { kind: "none" };
  }
  if (
    normalized === "." ||
    normalized === ".." ||
    normalized.endsWith(".") ||
    !OMP_PROFILE_NAME_RE.test(normalized) ||
    WINDOWS_RESERVED_BASENAME_RE.test(normalized)
  ) {
    return { kind: "invalid" };
  }
  return { kind: "valid", name: normalized };
}

const hasNonBlank = (value: string | undefined): value is string =>
  value !== undefined && value.trim() !== "";

function fallbackOmpAgentDir(
  configRoot: string,
  agentDirEnv: string | undefined,
  piProfileEnv: string | undefined,
): string {
  if (!hasNonBlank(agentDirEnv)) return join(configRoot, "agent");
  const piProfile = parseOmpProfile(piProfileEnv);
  const isProfileDerived =
    piProfile.kind === "valid" &&
    agentDirEnv === join(configRoot, "profiles", piProfile.name, "agent");
  return isProfileDerived ? join(configRoot, "agent") : agentDirEnv;
}

// Sole resolver for oh-my-pi (`OMP_PROFILE` > `PI_PROFILE` > `PI_CODING_AGENT_DIR` unless
// `PI_PROFILE`-derived, with `PI_CONFIG_DIR` renaming `.omp` under `home`), returning `undefined`
// when matching the default `<home>/.omp/agent`, home itself, or an invalid profile name.
function resolveOmpAgentDir(env: NodeJS.ProcessEnv, home: string): string | undefined {
  const ompProfileEnv = env["OMP_PROFILE"];
  const piProfileEnv = env["PI_PROFILE"];
  const agentDirEnv = env["PI_CODING_AGENT_DIR"];
  const configDirEnv = env["PI_CONFIG_DIR"];
  if (![ompProfileEnv, piProfileEnv, agentDirEnv, configDirEnv].some(hasNonBlank)) {
    return undefined;
  }

  const configRoot = join(home, hasNonBlank(configDirEnv) ? configDirEnv : ".omp");
  const selected = parseOmpProfile(ompProfileEnv ?? piProfileEnv);
  if (selected.kind === "invalid") return undefined;

  const agentDir =
    selected.kind === "valid"
      ? join(configRoot, "profiles", selected.name, "agent")
      : fallbackOmpAgentDir(configRoot, agentDirEnv, piProfileEnv);
  const resolved = resolve(agentDir);
  return resolved === home || resolved === resolve(home, ".omp", "agent") ? undefined : resolved;
}

/**
 * Returns active Rulesync harness-home environment variable entries and their resolved paths,
 * honoring per-variable tilde expansion, `KIRO_HOME` validation, `KIMCHI_CODING_AGENT_DIR_DERIVED`,
 * and `omp` profile/config precedence (emitting `PI_CODING_AGENT_DIR` at most once).
 */
export function configuredHarnessHomeEntries(
  env: NodeJS.ProcessEnv,
): readonly (readonly [name: HarnessHomeEnvVar, dir: string])[] {
  const home = homeOf(env);
  const entries: (readonly [name: HarnessHomeEnvVar, dir: string])[] = [];
  for (const descriptor of SINGLE_VAR_HARNESS_HOMES) {
    const raw = env[descriptor.name];
    if (raw === undefined) continue;
    if (descriptor.resolve !== undefined) {
      const resolved = descriptor.resolve(raw, home);
      if (resolved !== undefined) entries.push([descriptor.name, resolved]);
      continue;
    }
    const trimmed = raw.trim();
    if (trimmed === "") continue;
    if (descriptor.derivedEnvVar !== undefined && raw === env[descriptor.derivedEnvVar]) continue;
    const dir = descriptor.expandTilde === true ? expandTilde(trimmed, home) : resolve(trimmed);
    entries.push([descriptor.name, dir]);
  }
  const ompDir = resolveOmpAgentDir(env, home);
  if (ompDir !== undefined) entries.push(["PI_CODING_AGENT_DIR", ompDir]);
  return entries;
}

/** Returns deduplicated resolved paths for any configured Rulesync harness-home environment variables. */
export function configuredHarnessHomes(env: NodeJS.ProcessEnv): string[] {
  return [...new Set(configuredHarnessHomeEntries(env).map(([, dir]) => dir))];
}

/**
 * Resolves a path emitted by `rulesync generate --json` (in user scope) to its absolute path(s)
 * on disk, honoring Rulesync's documented harness-home environment variables before `homeOf(env)`.
 */
export function resolveUserOutputPaths(
  planPath: string,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  if (isAbsolute(planPath)) return [resolve(planPath)];
  const home = homeOf(env);
  const harnessHomes = configuredHarnessHomes(env);
  const normalized = forwardSlashes(planPath);
  const matchedHarnessHomes = harnessHomes
    .map((dir) => resolve(dir, planPath))
    .filter((candidate) => existsSync(candidate));
  const homeCandidate = resolve(home, planPath);
  const isHomeDotDir = normalized.startsWith(".") && normalized.includes("/");
  if (matchedHarnessHomes.length > 0) {
    if (isHomeDotDir && existsSync(homeCandidate) && !matchedHarnessHomes.includes(homeCandidate))
      return [...matchedHarnessHomes, homeCandidate];
    return matchedHarnessHomes;
  }
  return [homeCandidate];
}

/**
 * Builds an isolated fake home and harness-home env mapping under `tmp` for user-scope Rulesync
 * dry-runs and probes, clearing `HOME_DIR`, every harness-home variable, and companion
 * profile/derived vars so ambient host state never leaks into child processes.
 */
export function isolatedUserScopeEnv(
  tmp: string,
  sourceEnv: NodeJS.ProcessEnv,
): {
  readonly fakeHome: string;
  readonly realHome: string;
  readonly env: Record<string, string>;
  readonly harnessDirMap: ReadonlyMap<string, string>;
} {
  const fakeHome = resolve(join(tmp, "home"));
  mkdirSync(fakeHome, { recursive: true });
  const realHome = homeOf(sourceEnv);
  const env: Record<string, string> = {
    HOME: fakeHome,
    USERPROFILE: fakeHome,
    HOME_DIR: fakeHome,
    XDG_CONFIG_HOME: join(fakeHome, ".config"),
    APPDATA: join(fakeHome, "AppData", "Roaming"),
  };
  for (const name of HARNESS_HOME_ENV_VARS) env[name] = "";
  for (const name of COMPANION_HARNESS_HOME_ENV_VARS) env[name] = "";
  const harnessDirMap = new Map<string, string>();
  for (const [name, realDir] of configuredHarnessHomeEntries(sourceEnv)) {
    const fakeDir = resolve(join(tmp, name));
    mkdirSync(fakeDir, { recursive: true });
    env[name] = fakeDir;
    harnessDirMap.set(fakeDir, realDir);
  }
  return { fakeHome, realHome, env, harnessDirMap };
}
