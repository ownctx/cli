// rulesync.jsonc management: preserves project keys/comments, enables shipped features, and drops
// retired ones once no `.rulesync/` source remains.
import { isDeepStrictEqual } from "node:util";
import * as v from "valibot";
import { editJsonc, readJsonc, setKeys, strings, tableOf } from "../../core/jsonc.ts";
import { parseData } from "../../core/schemas/validate.ts";
import { byCodePoint } from "../../core/text.ts";
import type { Tree } from "../../core/tree.ts";
import { shippedFeatures } from "./rulesync-kinds.ts";

export const CONFIG_FILE = "rulesync.jsonc";
export const LOCAL_CONFIG = "rulesync.local.jsonc";
const NEUTRAL_TARGET = "agentsmd";
const CONFIG_SCHEMA =
  "https://github.com/dyoshikawa/rulesync/releases/latest/download/config-schema.json";
// User-scope safety: never wipe unowned user rules, hooks, skills, or MCP servers.
const GLOBAL_SAFETY_CONFIG = {
  delete: false,
  preserveUnmanagedRuleContent: true,
  preserveUnownedHooks: true,
  preserveUnownedSkills: true,
  preserveUnownedMcpServers: true,
} as const;
/** Settings keys managed by ownctx in `rulesync.jsonc`; any extra key keeps the file on uninstall. */
export const OWNCTX_CONFIG_KEYS: ReadonlySet<string> = new Set([
  "$schema",
  "targets",
  "features",
  "global",
  "deriveSubprojectPathFromGlobs",
  ...Object.keys(GLOBAL_SAFETY_CONFIG),
]);
/** The rulesync features ownctx generates and imports; `commands` carries a project's own commands. */
export const FEATURES: readonly string[] = ["rules", "skills", "subagents", "commands"];
/**
 * Targets whose ignore entries go to `.git/info/exclude` (`gitignoreDestination: "gitexclude"` in
 * `rulesync.jsonc`), because their files live under shared folders like `.agents/` that should not
 * pollute `.gitignore`.
 */
export const GITEXCLUDE_TARGETS: ReadonlySet<string> = new Set(["antigravity-cli"]);

interface TemplateFeatures {
  readonly shipped: readonly string[];
  readonly dropped: readonly string[];
}

export interface WriteConfigInput {
  readonly existing: Config;
  readonly targets: readonly string[];
  readonly excluded: readonly string[];
  readonly template: TemplateFeatures;
  /** Write user-scope global config (`global: true` + non-destructive preservation flags). */
  readonly global?: boolean | undefined;
  /**
   * Omit `targets` from `rulesync.jsonc` (`rulesync` + `--generated ignore` in project scope), so
   * developer harnesses live strictly in gitignored `rulesync.local.jsonc`.
   */
  readonly omitTargets?: boolean | undefined;
}

export interface WriteLocalConfigOptions {
  /**
   * Set top-level `gitignoreDestination: "gitexclude"` in `rulesync.local.jsonc` (default `true`;
   * set `false` outside a Git repository root where `.git/info/exclude` is unavailable).
   */
  readonly gitexclude?: boolean | undefined;
}

/**
 * The features the sources at `base` ship that those at `next` do not, but those a source left under
 * `.rulesync/` after the write (`left`) still uses, so a feature the project uses stays on.
 */
export function droppedFeatures(
  base: readonly string[],
  next: readonly string[],
  left: readonly string[],
): string[] {
  const kept = new Set([...shippedFeatures(next), ...shippedFeatures(left)]);
  return shippedFeatures(base).filter((feature) => !kept.has(feature));
}

const Table = v.record(v.string(), v.unknown());
export type Config = Readonly<Record<string, unknown>>;

/** The targets a config names, in its order, from either form of `targets`. */
export const targetsOf = (config: Config): string[] => {
  const table = tableOf(config["targets"]);
  return table === null ? strings(config["targets"]) : Object.keys(table);
};

function switchedOn(value: unknown): string[] {
  const table = tableOf(value);
  if (table === null) return strings(value);
  return Object.entries(table)
    .filter(([key, on]) => key !== "gitignoreDestination" && on === true)
    .map(([key]) => key);
}

// The features a config enables beyond ownctx's own, from either form of `targets`.
function ownFeatures(config: Config): string[] {
  const perTarget = Object.values(tableOf(config["targets"]) ?? {}).flatMap((value) =>
    switchedOn(value),
  );
  return [...strings(config["features"]), ...perTarget].filter(
    (feature) => !FEATURES.includes(feature),
  );
}

function templateFeatures(existing: Config, template: TemplateFeatures): string[] {
  const own = ownFeatures(existing);
  const shipped = template.shipped.filter((feature) => !FEATURES.includes(feature));
  const kept = new Set(shipped);
  const dropped = new Set(template.dropped.filter((feature) => !kept.has(feature)));
  return [...shipped, ...own.filter((f) => !dropped.has(f))];
}

/**
 * Builds the canonical user-scope global `rulesync.jsonc` object, keeping `$schema`, any custom
 * user keys, and explicit overrides of the safety flags from `existing`.
 */
export function globalConfig(
  targets: readonly string[],
  features: readonly string[],
  existing: Config = {},
): Config {
  const {
    $schema,
    targets: _targets,
    features: _features,
    global: _global,
    deriveSubprojectPathFromGlobs: _derive,
    ...rest
  } = existing;
  return {
    $schema: $schema ?? CONFIG_SCHEMA,
    targets,
    features,
    global: true,
    ...GLOBAL_SAFETY_CONFIG,
    ...rest,
  };
}

function configFor(input: WriteConfigInput): Config {
  const { existing, targets, excluded, template } = input;
  const features = [...new Set([...FEATURES, ...templateFeatures(existing, template)])];
  if (input.global === true) return globalConfig(targets, features, existing);
  const {
    $schema,
    targets: _targets,
    features: _features,
    global: _global,
    deriveSubprojectPathFromGlobs: _derive,
    ...rest
  } = existing;
  const baseProject = {
    global: false,
    deriveSubprojectPathFromGlobs: true,
    // rulesync otherwise replaces a tool's hook list wholesale, dropping the project's own hooks;
    // a value the project set stays.
    preserveUnownedHooks: true,
    ...rest,
  };
  if (input.omitTargets === true) {
    return {
      $schema: $schema ?? CONFIG_SCHEMA,
      features,
      ...baseProject,
    };
  }
  const switches = {
    ...Object.fromEntries(features.map((f) => [f, true])),
    gitignoreDestination: "gitexclude",
  };
  const perTarget = {
    targets: Object.fromEntries(
      targets.map((t) => [t, excluded.includes(t) ? switches : features]),
    ),
  };
  return {
    $schema: $schema ?? CONFIG_SCHEMA,
    ...(excluded.length > 0 ? perTarget : { targets, features }),
    ...baseProject,
  };
}

// Features are a set in either form; the order of the targets counts.
function sameConfig(a: Config, b: Config): boolean {
  const sorted = (config: Config): Config => {
    const table = tableOf(config["targets"]);
    return {
      ...config,
      ...(config["features"] === undefined
        ? {}
        : { features: strings(config["features"]).toSorted(byCodePoint) }),
      ...(table === null
        ? {}
        : {
            targets: Object.fromEntries(
              Object.entries(table).map(([t, value]) => [
                t,
                tableOf(value) ?? strings(value).toSorted(byCodePoint),
              ]),
            ),
          }),
    };
  };
  return isDeepStrictEqual(sorted(a), sorted(b)) && isDeepStrictEqual(targetsOf(a), targetsOf(b));
}

function readTable(tree: Readonly<Pick<Tree, "read">>, file: string): Config {
  const text = tree.read(file);
  return text === null ? {} : parseData(Table, readJsonc(text, file), file);
}

export const readConfig = (tree: Readonly<Pick<Tree, "read">>): Config =>
  readTable(tree, CONFIG_FILE);

export const readLocalConfig = (tree: Readonly<Pick<Tree, "read">>): Config =>
  readTable(tree, LOCAL_CONFIG);

/**
 * Previously configured local targets in precedence order:
 * `rulesync.local.jsonc` > legacy `state.answers.harnesses` > `targetsOf(existing)`.
 */
export function storedLocalTargets(sources: {
  readonly local: Config;
  readonly recordedHarnesses?: readonly string[] | undefined;
  readonly existing: Config;
}): string[] {
  const fromLocal = targetsOf(sources.local);
  if (fromLocal.length > 0) return fromLocal;
  const fromRecord = sources.recordedHarnesses ?? [];
  if (fromRecord.length > 0) return [...fromRecord];
  return targetsOf(sources.existing);
}

/**
 * Active targets for the current run in precedence order:
 * `flags.harness` > (on first init or switch from native: non-empty `answers.harnesses`) >
 * `storedLocalTargets` > `["agentsmd"]`.
 */
export function activeTargets(sources: {
  readonly flagHarnesses?: readonly string[] | undefined;
  readonly answerHarnesses?: readonly string[] | undefined;
  readonly preferAnswers?: boolean | undefined;
  readonly stored: readonly string[];
}): string[] {
  if (sources.flagHarnesses !== undefined && sources.flagHarnesses.length > 0)
    return [...sources.flagHarnesses];
  if (
    sources.preferAnswers === true &&
    sources.answerHarnesses !== undefined &&
    sources.answerHarnesses.length > 0
  )
    return [...sources.answerHarnesses];
  if (sources.stored.length > 0) return [...sources.stored];
  return [NEUTRAL_TARGET];
}

// Writes `config` into `file` in `tree` when it differs from `existing`, preserving comments on edits.
function writeJsoncConfig(
  tree: Readonly<Pick<Tree, "read" | "write">>,
  file: string,
  existing: Config,
  config: Config,
): void {
  if (sameConfig(existing, config)) return;
  const text = tree.read(file);
  if (text === null) {
    tree.write(file, `${JSON.stringify(config, null, 2)}\n`);
    return;
  }
  const edited = editJsonc(text, file, (root) => {
    setKeys(root, existing, config);
  });
  tree.write(file, edited);
}

/**
 * Writes rulesync.jsonc into `tree` when it does not already say the same: an existing file is edited
 * key by key through its syntax tree, so the team's comments and layout stay.
 */
export function writeConfig(
  tree: Readonly<Pick<Tree, "read" | "write">>,
  input: WriteConfigInput,
): void {
  const config = configFor(input);
  // The object form of `targets` takes no top-level features, which setKeys removes.
  writeJsoncConfig(tree, CONFIG_FILE, input.existing, config);
}

/**
 * Writes gitignored `rulesync.local.jsonc` matching `mainConfig`'s array/object `targets` form
 * (preserving features when object-form so rulesync's shallow merge keeps all enabled features),
 * with top-level `gitignoreDestination: "gitexclude"` inside Git repository roots.
 */
export function writeLocalConfig(
  tree: Readonly<Pick<Tree, "read" | "write">>,
  mainConfig: Config,
  targets: readonly string[],
  options: WriteLocalConfigOptions = {},
): void {
  const existingLocal = readLocalConfig(tree);
  const {
    targets: _targets,
    features: _features,
    gitignoreDestination: _gitignoreDestination,
    ...rest
  } = existingLocal;
  const mainTable = tableOf(mainConfig["targets"]);
  let localTargets: readonly string[] | Record<string, string[]>;
  if (mainTable === null) {
    localTargets = [...targets];
  } else {
    const perTarget = Object.values(mainTable).flatMap((value) => switchedOn(value));
    const features = perTarget.length > 0 ? [...new Set(perTarget)] : [...FEATURES];
    localTargets = Object.fromEntries(targets.map((target) => [target, features]));
  }
  const config: Config = {
    targets: localTargets,
    ...(options.gitexclude === false ? {} : { gitignoreDestination: "gitexclude" }),
    ...rest,
  };
  writeJsoncConfig(tree, LOCAL_CONFIG, existingLocal, config);
}
