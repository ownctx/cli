// Machine-local tracking of `rulesync --global` generated outputs in `.ownctx/generated.json`
// (keeping post-render `.ownctx/base.json` machine-independent for dotfiles repos). Cleanup
// planning and execution live in `generated-clean.ts`.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import * as v from "valibot";
import { GENERATED_FILE, lowerName } from "./schemas/record-schema.ts";
import { parseData, parseJson } from "./schemas/validate.ts";
import { byCodePoint, forwardSlashes } from "./text.ts";

/** Rulesync's documented tool-home environment variables in global scope. */
export const TOOL_HOME_ENV_VARS = [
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

const entrySchema = v.strictObject({
  sha256: v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/u, "expected a SHA-256 in hexadecimal")),
  feature: v.pipe(v.string(), v.minLength(1)),
  templates: v.array(lowerName),
});

const generatedSchema = v.strictObject({
  files: v.record(v.string(), entrySchema),
});

/**
 * One tracked global output file: its post-generate SHA-256, Rulesync feature name, and optional
 * owning template ids (normalized to a sorted array on write and always present on read via
 * `StoredGeneratedEntry`).
 */
export interface GeneratedEntry {
  readonly sha256: string;
  readonly feature: string;
  readonly templates?: readonly string[] | undefined;
}

/** A global output entry parsed from `.ownctx/generated.json` with strict `templates` ownership. */
export interface StoredGeneratedEntry extends GeneratedEntry {
  readonly templates: readonly string[];
}

/** Computes the lowercase hexadecimal SHA-256 digest of `content`. */
export const sha256Of = (content: Buffer | string): string =>
  createHash("sha256").update(content).digest("hex");

/** Resolves the effective user home directory from `env` (falling back to `os.homedir()`). */
export function homeOf(env: NodeJS.ProcessEnv): string {
  if (env === process.env) return resolve(homedir());
  const explicit = env["HOME"] ?? env["USERPROFILE"];
  return explicit !== undefined && explicit !== "" ? resolve(explicit) : resolve(homedir());
}

/**
 * Returns active Rulesync tool-home environment variable entries and their resolved paths. Blank
 * values and `KIMCHI_CODING_AGENT_DIR` matching `KIMCHI_CODING_AGENT_DIR_DERIVED` are skipped
 * because Rulesync treats a derived value as unset rather than a user override.
 */
export function configuredToolHomeEntries(
  env: NodeJS.ProcessEnv,
): readonly (readonly [name: (typeof TOOL_HOME_ENV_VARS)[number], dir: string])[] {
  const entries: (readonly [name: (typeof TOOL_HOME_ENV_VARS)[number], dir: string])[] = [];
  for (const name of TOOL_HOME_ENV_VARS) {
    const raw = env[name];
    const value = raw?.trim();
    if (value === undefined || value === "") continue;
    // Compare raw values to match Rulesync's `getKimchiAgentDir()` guard verbatim.
    if (name === "KIMCHI_CODING_AGENT_DIR" && raw === env["KIMCHI_CODING_AGENT_DIR_DERIVED"]) {
      continue;
    }
    entries.push([name, resolve(value)]);
  }
  return entries;
}

/** Returns deduplicated resolved paths for any configured Rulesync tool-home environment variables. */
export function configuredToolHomes(env: NodeJS.ProcessEnv): string[] {
  return [...new Set(configuredToolHomeEntries(env).map(([, dir]) => dir))];
}

/**
 * Resolves a path emitted by `rulesync generate --json` (in global scope) to its absolute path(s)
 * on disk, honoring Rulesync's documented tool-home environment variables before `homedir()`.
 */
export function resolveGlobalOutputPaths(
  planPath: string,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  if (isAbsolute(planPath)) return [resolve(planPath)];
  const home = homeOf(env);
  const toolHomes = configuredToolHomes(env);
  const normalized = forwardSlashes(planPath);
  const matchedToolHomes = toolHomes
    .map((dir) => resolve(dir, planPath))
    .filter((candidate) => existsSync(candidate));
  const homeCandidate = resolve(home, planPath);
  const isHomeDotDir = normalized.startsWith(".") && normalized.includes("/");
  if (matchedToolHomes.length > 0) {
    if (isHomeDotDir && existsSync(homeCandidate) && !matchedToolHomes.includes(homeCandidate))
      return [...matchedToolHomes, homeCandidate];
    return matchedToolHomes;
  }
  return [homeCandidate];
}

const normalizeTemplates = (templates: readonly string[] | undefined): string[] =>
  [...new Set(templates ?? [])].toSorted(byCodePoint);

/** Serializes `.ownctx/generated.json` entries sorted by path with normalized template lists. */
export function serializeGenerated(entries: ReadonlyMap<string, GeneratedEntry>): string {
  const sorted = Object.fromEntries(
    [...entries.entries()]
      .toSorted(([a], [b]) => byCodePoint(a, b))
      .map(([file, entry]) => [
        file,
        {
          sha256: entry.sha256,
          feature: entry.feature,
          templates: normalizeTemplates(entry.templates),
        },
      ]),
  );
  return `${JSON.stringify({ files: sorted }, null, 2)}\n`;
}

/** Reads `.ownctx/generated.json` under `root`, returning an empty map when absent. */
export function readGenerated(root: string): Map<string, StoredGeneratedEntry> {
  const path = join(root, ...GENERATED_FILE.split("/"));
  if (!existsSync(path)) return new Map();
  const parsed = parseData(
    generatedSchema,
    parseJson(readFileSync(path, "utf8"), GENERATED_FILE),
    GENERATED_FILE,
  );
  return new Map(Object.entries(parsed.files));
}

/**
 * Writes `.ownctx/generated.json` under `root` sorted by path, only when its content changes.
 * Returns true if the file was written or updated.
 */
export function writeGenerated(
  root: string,
  entries: ReadonlyMap<string, GeneratedEntry>,
): boolean {
  const path = join(root, ...GENERATED_FILE.split("/"));
  const text = serializeGenerated(entries);
  if (existsSync(path) && readFileSync(path, "utf8") === text) return false;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return true;
}

/** Entries present in `previous` that are no longer present in `current`. */
export function droppedGenerated(
  previous: ReadonlyMap<string, GeneratedEntry>,
  current: ReadonlyMap<string, GeneratedEntry>,
): Map<string, GeneratedEntry> {
  const dropped = new Map<string, GeneratedEntry>();
  for (const [path, entry] of previous) {
    if (!current.has(path)) dropped.set(path, entry);
  }
  return dropped;
}

/**
 * Updates per-template ownership in `previous` for `templateId` given its newly observed outputs
 * `owned`. Paths dropped by `templateId` remain in `next` if another template still owns them and
 * move to `dropped` only once no template owns them.
 */
export function updateGeneratedForTemplate(
  previous: ReadonlyMap<string, StoredGeneratedEntry>,
  templateId: string,
  owned: ReadonlyMap<string, { readonly sha256: string; readonly feature: string }>,
): {
  readonly next: Map<string, StoredGeneratedEntry>;
  readonly dropped: Map<string, StoredGeneratedEntry>;
} {
  const next = new Map<string, StoredGeneratedEntry>();
  const dropped = new Map<string, StoredGeneratedEntry>();

  for (const [path, entry] of previous) {
    const updated = owned.get(path);
    if (updated !== undefined) {
      next.set(path, {
        sha256: updated.sha256,
        feature: updated.feature,
        templates: normalizeTemplates([...entry.templates, templateId]),
      });
      continue;
    }
    if (!entry.templates.includes(templateId)) {
      next.set(path, entry);
      continue;
    }
    const remaining = entry.templates.filter((id) => id !== templateId);
    if (remaining.length > 0) {
      next.set(path, { sha256: entry.sha256, feature: entry.feature, templates: remaining });
    } else {
      dropped.set(path, entry);
    }
  }

  for (const [path, added] of owned) {
    if (next.has(path)) continue;
    next.set(path, {
      sha256: added.sha256,
      feature: added.feature,
      templates: [templateId],
    });
  }

  return { next, dropped };
}

/**
 * Removes `templateId` from every entry in `previous`, returning the surviving `next` map and the
 * `dropped` entries no remaining template owns.
 */
export const removeGeneratedForTemplate = (
  previous: ReadonlyMap<string, StoredGeneratedEntry>,
  templateId: string,
): {
  readonly next: Map<string, StoredGeneratedEntry>;
  readonly dropped: Map<string, StoredGeneratedEntry>;
} => updateGeneratedForTemplate(previous, templateId, new Map());

/** Returns the subset of tracked global entries owned exclusively by `templateId`. */
export function pathsOwnedOnlyBy(
  entries: ReadonlyMap<string, StoredGeneratedEntry>,
  templateId: string,
): Map<string, StoredGeneratedEntry> {
  const exclusive = new Map<string, StoredGeneratedEntry>();
  for (const [path, entry] of entries) {
    if (entry.templates.length === 1 && entry.templates[0] === templateId) {
      exclusive.set(path, entry);
    }
  }
  return exclusive;
}
