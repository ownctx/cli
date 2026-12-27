// Configuration path resolution (user, system, managed), layered config reading,
// user-scope state root precedence, effective target scope resolution, and manifest scope guards.
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { CliError } from "./output.ts";
import {
  collectUnknownKeys,
  type ManagedConfig,
  managedConfigSchema,
  type SystemConfig,
  systemConfigSchema,
  type UserConfig,
  userConfigSchema,
} from "./schemas/config-schema.ts";
import { matchesScope, type TemplateScope } from "./schemas/manifest-schema.ts";
import { type TargetScope } from "./schemas/record-schema.ts";
import type { DirectoryRecord, TemplateRecordView } from "./schemas/record-schema.ts";
import { parseData, parseJson } from "./schemas/schema-validate.ts";

/** Resolved target directory and scope for a writing command. */
export interface ResolvedScope {
  /** The directory where `.ownctx/` metadata and rendered sources live. */
  readonly root: string;
  /** The active scope requested by CLI flags (`"user"` for `--user`, else `"project"`). */
  readonly scope: TargetScope;
}

/** Optional config file path overrides for test isolation (never exposed as a production env bypass). */
export interface ConfigPathOverrides {
  readonly systemFile?: string | undefined;
  readonly managedFile?: string | undefined;
  readonly userFile?: string | undefined;
}

/** Raw parsed layers and non-blocking unknown-key warnings from system, managed, and user configs. */
export interface LayeredConfig {
  readonly system: SystemConfig;
  readonly managed: ManagedConfig;
  readonly user: UserConfig;
  readonly warnings: readonly string[];
  readonly systemFile: string | undefined;
  readonly managedFile: string | undefined;
  readonly userFile: string;
}

let defaultConfigPaths: ConfigPathOverrides = {};
const configPathsStorage = new AsyncLocalStorage<ConfigPathOverrides>();

/**
 * Sets process-wide fallback config paths for the test harness so host machine `/etc/ownctx/*` or
 * `/Library/Application Support/ownctx/*` files cannot leak into tests. Per-call `withConfigPaths`
 * overrides take precedence over these defaults.
 */
export function setDefaultConfigPaths(paths: ConfigPathOverrides): void {
  defaultConfigPaths = paths;
}

/**
 * Runs `fn` with overridden system, managed, or user config file paths (for tests injecting config
 * fixtures without touching OS paths or adding a production bypass env var for `managed.json`).
 */
export function withConfigPaths<Result>(paths: ConfigPathOverrides, fn: () => Result): Result {
  const parent = configPathsStorage.getStore();
  return configPathsStorage.run({ ...parent, ...paths }, fn);
}

/** The user configuration's path, by the OS's convention for an application's settings. */
export function userConfigFile(platform: NodeJS.Platform = process.platform): string {
  const env = process.env;
  if (platform === "win32") {
    const base = env["APPDATA"] ?? "";
    return join(
      base === "" ? join(homedir(), "AppData", "Roaming") : base,
      "ownctx",
      "config.json",
    );
  }
  if (platform === "darwin")
    return join(homedir(), "Library", "Application Support", "ownctx", "config.json");
  const base = env["XDG_CONFIG_HOME"] ?? "";
  return join(base === "" ? join(homedir(), ".config") : base, "ownctx", "config.json");
}

/** The machine-wide soft configuration's path, by OS convention. */
export function systemConfigFile(platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32") {
    const base = process.env["ProgramData"] ?? process.env["PROGRAMDATA"] ?? "";
    return join(base === "" ? "C:\\ProgramData" : base, "ownctx", "config.json");
  }
  if (platform === "darwin") return "/Library/Application Support/ownctx/config.json";
  return "/etc/ownctx/config.json";
}

/** The admin-enforced managed configuration's path, by OS convention. */
export function managedConfigFile(platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32") {
    const base = process.env["ProgramFiles"] ?? process.env["PROGRAMFILES"] ?? "";
    return join(base === "" ? "C:\\Program Files" : base, "ownctx", "managed.json");
  }
  if (platform === "darwin") return "/Library/Application Support/ownctx/managed.json";
  return "/etc/ownctx/managed.json";
}

function resolvedConfigPaths(platform: NodeJS.Platform): {
  readonly systemFile: string;
  readonly managedFile: string;
  readonly userFile: string;
} {
  const scoped = configPathsStorage.getStore();
  const systemFile =
    scoped !== undefined && Object.hasOwn(scoped, "systemFile")
      ? (scoped.systemFile ?? systemConfigFile(platform))
      : (defaultConfigPaths.systemFile ?? systemConfigFile(platform));
  const managedFile =
    scoped !== undefined && Object.hasOwn(scoped, "managedFile")
      ? (scoped.managedFile ?? managedConfigFile(platform))
      : (defaultConfigPaths.managedFile ?? managedConfigFile(platform));
  const userFile =
    scoped !== undefined && Object.hasOwn(scoped, "userFile")
      ? (scoped.userFile ?? userConfigFile(platform))
      : (defaultConfigPaths.userFile ?? userConfigFile(platform));
  return { systemFile, managedFile, userFile };
}

function readLooseLayer<Schema extends typeof systemConfigSchema | typeof managedConfigSchema>(
  file: string,
  schema: Schema,
  warnings: string[],
): { readonly data: ReturnType<typeof parseData<Schema>> | undefined; readonly loaded: boolean } {
  if (!existsSync(file)) return { data: undefined, loaded: false };
  const raw = parseJson(readFileSync(file, "utf8"), file);
  for (const key of collectUnknownKeys(raw, schema))
    warnings.push(`${file}: ignoring unknown key "${key}"`);
  return { data: parseData(schema, raw, file), loaded: true };
}

/**
 * Reads system `config.json` (skipped when `OWNCTX_NO_SYSTEM_CONFIG=1`), `managed.json` (never
 * bypassed by env), and per-user `config.json` (strict). System and managed files warn and ignore
 * unknown keys for forward-compatible MDM rollouts while still refusing invalid values on known keys.
 */
export function readLayeredConfig(platform: NodeJS.Platform = process.platform): LayeredConfig {
  const { systemFile, managedFile, userFile } = resolvedConfigPaths(platform);
  const warnings: string[] = [];

  const systemResult =
    process.env["OWNCTX_NO_SYSTEM_CONFIG"] === "1"
      ? { data: undefined, loaded: false }
      : readLooseLayer(systemFile, systemConfigSchema, warnings);
  const managedResult = readLooseLayer(managedFile, managedConfigSchema, warnings);

  let user: UserConfig = {};
  if (existsSync(userFile)) {
    const raw = parseJson(readFileSync(userFile, "utf8"), userFile);
    user = parseData(userConfigSchema, raw, userFile);
  }

  return {
    system: systemResult.data ?? {},
    managed: managedResult.data ?? {},
    user,
    warnings,
    systemFile: systemResult.loaded ? systemFile : undefined,
    managedFile: managedResult.loaded ? managedFile : undefined,
    userFile,
  };
}

function expandUserPath(raw: string): string {
  if (raw === "~") return homedir();
  if (raw.startsWith("~/") || raw.startsWith("~\\")) return resolve(homedir(), raw.slice(2));
  return resolve(raw);
}

/**
 * Resolves the user-scope state root (`OWNCTX_USER_DIR` > user `config.json` `userDir` >
 * `managed.json` `defaults.userDir` > system `config.json` `userDir` >
 * `<dirname(userConfigFile())>/user`), expanding a leading `~/` if present.
 */
export function userScopeDir(platform: NodeJS.Platform = process.platform): string {
  const fromEnv = process.env["OWNCTX_USER_DIR"] ?? "";
  if (fromEnv !== "") return expandUserPath(fromEnv);
  const { user, managed, system, userFile } = readLayeredConfig(platform);
  const fromConfig = user.userDir ?? managed.defaults?.userDir ?? system.userDir;
  if (fromConfig !== undefined) return expandUserPath(fromConfig);
  return join(dirname(userFile), "user");
}

interface ScopeOptions {
  readonly scope?: TargetScope | undefined;
  readonly user?: boolean | undefined;
}

const wantsUserScope = (options: ScopeOptions): boolean =>
  options.scope === "user" || options.user === true;

/**
 * Resolves the target directory and CLI scope from `cwd` and `{ scope, user }`: `--scope user` or
 * `-u`/`--user` targets `userScopeDir()` with scope `"user"`, otherwise `cwd` with scope `"project"`.
 */
export function resolveScope(cwd: string, options: ScopeOptions = {}): ResolvedScope {
  if (wantsUserScope(options)) return { root: userScopeDir(), scope: "user" };
  return { root: cwd, scope: "project" };
}

type ScopeFlag = boolean | TargetScope | ScopeOptions | undefined;

/**
 * Effective target scope combining `--scope`/`-u`/`--user` with any persisted `record.scope`:
 * running a command directly inside a user-scope directory without `--scope user` stays in `"user"`
 * scope.
 */
export function effectiveScope(
  flag: ScopeFlag,
  state: Pick<DirectoryRecord, "scope"> | Pick<TemplateRecordView, "scope"> | null | undefined,
): TargetScope {
  const explicitUser =
    flag === true || flag === "user" || (typeof flag === "object" && wantsUserScope(flag));
  return explicitUser || state?.scope === "user" ? "user" : "project";
}

/**
 * Refuses installing a template whose declared `manifestScope` does not match `targetScope`, unless
 * `force` is passed (in which case a warning is emitted via `onWarn`).
 */
export function checkTemplateScope(
  templateId: string,
  manifestScope: TemplateScope,
  targetScope: TargetScope,
  options: {
    readonly force?: boolean | undefined;
    readonly onWarn?: (message: string) => void;
  } = {},
): void {
  if (matchesScope(manifestScope, targetScope)) return;
  if (options.force === true) {
    options.onWarn?.(
      `Warning: template ${templateId} declares scope "${manifestScope}", which does not match target scope "${targetScope}"; continuing because --force was passed.`,
    );
    return;
  }
  const hint =
    manifestScope === "user"
      ? "pass --scope user (or -u) to install it in user scope, or --force to install it here anyway"
      : "omit --scope user / -u to install it in a project, or pass --force to install it in user scope anyway";
  throw new CliError(
    "SCOPE_MISMATCH",
    `template ${templateId} supports ${manifestScope} scope only, not ${targetScope} scope: ${hint}; nothing was written`,
  );
}
