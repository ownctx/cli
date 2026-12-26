// `.ownctx/record.json` (committed) and `.ownctx/record.local.json` (personal gitignored):
// multi-template store, per-template `.ownctx/bases/<id>.json` base read/write and hash
// verification, and centralized `.ownctx/` metadata cleanup helpers.
import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gt, valid } from "semver";
import { stagingDir } from "./conflicts.ts";
import { filesUnder } from "./files.ts";
import type { Channel, Generated } from "./modes.ts";
import { baseHash, baseOf, baseSchema } from "./schemas/base-schema.ts";
import type { TargetScope } from "./schemas/record-schema.ts";
import {
  type AllRecords,
  type Answers,
  baseFile,
  BASES_DIR,
  type DirectoryRecord,
  directoryRecordSchema,
  type InstalledTemplate,
  type InstalledTemplateRecord,
  OWNCTX_DIR,
  type Persistence,
  RECORD_FILE,
  RECORD_LOCAL_FILE,
  recordFileFor,
  SETUP_DIR,
  templateSetupDir,
} from "./schemas/record-schema.ts";
import { DataError, parseData, parseJson } from "./schemas/schema-validate.ts";
import { byCodePoint } from "./text.ts";
import type { Tree } from "./tree.ts";

class NewerRecordError extends DataError {
  readonly code = "NEWER_RECORD";
}

export interface ReadRecordOptions {
  /** Receives a warning when a newer ownctx wrote a record that still parses against this schema. */
  readonly onWarn?: (message: string) => void;
}

const isNewerVersion = (value: unknown, running: string): string | null => {
  const recorded =
    typeof value === "object" && value !== null && "ownctx" in value ? value.ownctx : undefined;
  return typeof recorded === "string" && valid(recorded) !== null && gt(recorded, running)
    ? recorded
    : null;
};

/**
 * Reads one directory record (`.ownctx/record.json` or `.ownctx/record.local.json`), or
 * returns null when absent.
 */
export function readDirectoryRecord(
  root: string,
  running: string,
  persistence: Persistence = "committed",
  options?: ReadRecordOptions,
): DirectoryRecord | null {
  const file = recordFileFor(persistence);
  const path = join(root, file);
  if (!existsSync(path)) return null;
  const value = parseJson(readFileSync(path, "utf8"), file);
  const recorded = isNewerVersion(value, running);
  try {
    const record = parseData(directoryRecordSchema, value, file);
    if (recorded !== null)
      options?.onWarn?.(
        `this context was rendered by ownctx ${recorded}, newer than this ownctx ${running}`,
      );
    return record;
  } catch (error) {
    if (recorded !== null && error instanceof DataError)
      throw new NewerRecordError(
        `this context was rendered by ownctx ${recorded}, newer than this ownctx ${running}: update ownctx, then run upgrade; nothing was written`,
      );
    throw error;
  }
}

function collectTemplates(
  committed: DirectoryRecord | null,
  local: DirectoryRecord | null,
): InstalledTemplate[] {
  const seen = new Set<string>();
  const templates: InstalledTemplate[] = [];
  for (const [id, record] of Object.entries(committed?.templates ?? {})) {
    seen.add(id);
    templates.push({ id, persistence: "committed", record });
  }
  for (const [id, record] of Object.entries(local?.templates ?? {})) {
    if (seen.has(id))
      throw new DataError(
        `duplicate template "${id}" found in both ${RECORD_FILE} and ${RECORD_LOCAL_FILE}`,
      );
    templates.push({ id, persistence: "gitignored", record });
  }
  templates.sort((a, b) => byCodePoint(a.id, b.id));
  return templates;
}

/**
 * Reads both committed `.ownctx/record.json` and personal gitignored `.ownctx/record.local.json`,
 * merging installed templates (sorted by id) with committed `record.json` governing shared
 * directory-level `channel`, `generated`, and `rulesync` settings when both files exist.
 */
export function readAllRecords(
  root: string,
  running: string,
  options?: ReadRecordOptions,
): AllRecords {
  const committed = readDirectoryRecord(root, running, "committed", options);
  const local = readDirectoryRecord(root, running, "gitignored", options);
  return {
    committed,
    local,
    scope: committed?.scope === "user" || local?.scope === "user" ? "user" : "project",
    channel: committed?.channel ?? local?.channel,
    generated: committed?.generated ?? local?.generated,
    rulesync: committed?.rulesync ?? local?.rulesync,
    templates: collectTemplates(committed, local),
  };
}

/** Finds an installed template by `id` across both committed and gitignored records, else null. */
export const findTemplate = (records: AllRecords, id: string): InstalledTemplate | null =>
  records.templates.find((entry) => entry.id === id) ?? null;

/** Lists installed templates across both records, optionally filtered by `persistence`. */
export const listInstalled = (
  records: AllRecords,
  persistence?: Persistence,
): readonly InstalledTemplate[] =>
  persistence === undefined
    ? records.templates
    : records.templates.filter((entry) => entry.persistence === persistence);

/** Converts an installed template entry + directory-level settings into render `Answers`. */
export function installedToAnswers(
  entry: InstalledTemplateRecord,
  directory: Pick<AllRecords, "channel" | "generated">,
): Answers {
  if (entry.mode === "native") {
    return {
      mode: "native",
      harnesses: entry.harnesses ?? [],
      modules: entry.modules,
      variables: entry.variables,
    };
  }
  if (directory.channel === undefined || directory.generated === undefined)
    throw new Error(
      `template "${entry.template.id}" uses mode rulesync without directory channel/generated settings`,
    );
  return {
    mode: "rulesync",
    channel: directory.channel,
    generated: directory.generated,
    harnesses: entry.harnesses ?? [],
    modules: entry.modules,
    variables: entry.variables,
  };
}

function serializeDirectoryRecord(record: DirectoryRecord): Record<string, unknown> {
  const omitProjectIgnoreHarnesses = record.scope !== "user" && record.generated === "ignore";
  const templates = Object.fromEntries(
    Object.entries(record.templates)
      .toSorted(([a], [b]) => byCodePoint(a, b))
      .map(([id, entry]) => {
        if (omitProjectIgnoreHarnesses && entry.mode === "rulesync") {
          const { harnesses: _harnesses, ...rest } = entry;
          return [id, rest];
        }
        return [id, entry];
      }),
  );
  return {
    ownctx: record.ownctx,
    ...(record.scope === undefined ? {} : { scope: record.scope }),
    ...(record.rulesync === undefined ? {} : { rulesync: record.rulesync }),
    ...(record.channel === undefined ? {} : { channel: record.channel }),
    ...(record.generated === undefined ? {} : { generated: record.generated }),
    templates,
  };
}

// Whether the JSON `text` parses to `value`; text that is no JSON does not.
function holds(text: string, value: unknown): boolean {
  try {
    return isDeepStrictEqual(JSON.parse(text), value);
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}

/**
 * Writes a directory record to `recordFileFor(persistence)` in `tree` unless unchanged;
 * deletes the record file when `record.templates` is empty.
 */
export function writeDirectoryRecord(
  tree: Readonly<Pick<Tree, "read" | "write" | "delete">>,
  record: DirectoryRecord,
  persistence: Persistence = "committed",
): void {
  const file = recordFileFor(persistence);
  if (Object.keys(record.templates).length === 0) {
    tree.delete(file);
    return;
  }
  const out = serializeDirectoryRecord(record);
  const text = tree.read(file);
  if (text !== null && holds(text, out)) return;
  tree.write(file, `${JSON.stringify(out, null, 2)}\n`);
}

/**
 * Writes `next` to `.ownctx/bases/<templateId>.json` in `tree` and updates that template's `base`
 * SHA-256 hash inside `recordFileFor(persistence)`, skipping writes when content is unchanged.
 */
export function writeTemplateBase(
  tree: Readonly<Pick<Tree, "read" | "write" | "delete">>,
  templateId: string,
  next: ReadonlyMap<string, string>,
  persistence: Persistence = "committed",
): void {
  const file = baseFile(templateId);
  const base = baseOf(next);
  const stored = tree.read(file);
  if (stored === null || !holds(stored, base))
    tree.write(file, `${JSON.stringify(base, null, 2)}\n`);
  const recFile = recordFileFor(persistence);
  const text = tree.read(recFile);
  if (text === null)
    throw new Error(`no ${recFile} to hold ${templateId}'s base hash: write the record first`);
  const record = parseData(directoryRecordSchema, parseJson(text, recFile), recFile);
  const existing = record.templates[templateId];
  if (existing === undefined)
    throw new Error(`template "${templateId}" is not in ${recFile}: write the record first`);
  writeDirectoryRecord(
    tree,
    {
      ...record,
      templates: {
        ...record.templates,
        [templateId]: { ...existing, base: baseHash(base) },
      },
    },
    persistence,
  );
}

type BaseStatus = "ok" | "missing" | "invalid" | "mismatch";

/** Result of reading and SHA-256-verifying `.ownctx/bases/<id>.json`. */
export interface VerifiedBase {
  readonly status: BaseStatus;
  /** Base file contents when `status === "ok"`, else an empty map. */
  readonly files: ReadonlyMap<string, string>;
  /** Reason when `status !== "ok"`, else undefined. */
  readonly reason?: string;
}

const EMPTY_BASE: ReadonlyMap<string, string> = new Map();

/**
 * Reads and verifies `.ownctx/bases/<templateId>.json` against `expectedHash`. When missing,
 * invalid, or hash-mismatched, notifies `options.onWarn` (if provided) and returns an empty base so
 * callers reconcile safely without silently overwriting local edits.
 */
export function readVerifiedBase(
  root: string,
  templateId: string,
  expectedHash: string | undefined,
  options?: { readonly onWarn?: (message: string) => void },
): VerifiedBase {
  const file = baseFile(templateId);
  const fail = (status: Exclude<BaseStatus, "ok">, reason: string): VerifiedBase => {
    options?.onWarn?.(
      `${reason}; ownctx merges from an empty base: every difference from the template is staged as a conflict`,
    );
    return { status, files: EMPTY_BASE, reason };
  };
  const abs = join(root, file);
  if (!existsSync(abs)) return fail("missing", `${file} is missing`);
  let parsed;
  try {
    parsed = parseData(baseSchema, parseJson(readFileSync(abs, "utf8"), file), file);
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return fail("invalid", error.message);
  }
  if (expectedHash === undefined || baseHash(parsed) !== expectedHash)
    return fail(
      "mismatch",
      `${file} is not the base ownctx last wrote (its SHA-256 does not match the recorded hash)`,
    );
  return { status: "ok", files: new Map(Object.entries(parsed.files)) };
}

/** Options for constructing a normalized `DirectoryRecord`. */
export interface BuildDirectoryRecordOptions {
  readonly ownctx: string;
  readonly templates: Readonly<Record<string, InstalledTemplateRecord>>;
  readonly scope?: TargetScope | undefined;
  readonly rulesync?: string | undefined;
  readonly channel?: Channel | undefined;
  readonly generated?: Generated | undefined;
}

/**
 * Constructs a normalized `DirectoryRecord`, omitting directory-level `channel` and `generated`
 * whenever no template in `templates` uses `mode: "rulesync"`, and omitting `"project"` scope.
 */
export function buildDirectoryRecord(options: BuildDirectoryRecordOptions): DirectoryRecord {
  const { ownctx, templates, scope, rulesync, channel, generated } = options;
  const hasRulesync = Object.values(templates).some((entry) => entry.mode === "rulesync");
  return {
    ownctx,
    ...(scope === "user" ? { scope: "user" as const } : {}),
    ...(rulesync === undefined ? {} : { rulesync }),
    ...(hasRulesync && channel !== undefined ? { channel } : {}),
    ...(hasRulesync && generated !== undefined ? { generated } : {}),
    templates: { ...templates },
  };
}

/** Reads verified non-empty bases for installed templates other than `exclude`. */
export function otherTemplateBases(
  root: string,
  records: Pick<AllRecords, "templates"> | undefined,
  exclude?: string | ReadonlySet<string>,
): readonly ReadonlyMap<string, string>[] {
  if (records === undefined) return [];
  const bases: ReadonlyMap<string, string>[] = [];
  for (const entry of records.templates) {
    const skipped =
      typeof exclude === "string" ? entry.id === exclude : exclude?.has(entry.id) === true;
    if (skipped) continue;
    const verified = readVerifiedBase(root, entry.id, entry.record.base);
    if (verified.files.size > 0) bases.push(verified.files);
  }
  return bases;
}

/**
 * Removes `templateId`'s metadata from `tree`: deletes its entry from `recordFileFor(persistence)`
 * (removing the file if no templates remain, or stripping directory-level `channel`/`generated` if
 * no `rulesync` template remains in that record), deletes `.ownctx/bases/<templateId>.json`, and
 * deletes all files under `.ownctx/setup/<templateId>/`. Returns the deleted `.ownctx/` paths.
 */
export function removeTemplateMetadata(
  tree: Readonly<Pick<Tree, "read" | "write" | "delete">>,
  root: string,
  templateId: string,
  persistence: Persistence,
): string[] {
  const deleted: string[] = [];
  const recFile = recordFileFor(persistence);
  const text = tree.read(recFile);
  if (text !== null) {
    const record = parseData(directoryRecordSchema, parseJson(text, recFile), recFile);
    if (Object.hasOwn(record.templates, templateId)) {
      const remaining = Object.fromEntries(
        Object.entries(record.templates).filter(([id]) => id !== templateId),
      );
      if (Object.keys(remaining).length === 0) {
        tree.delete(recFile);
        deleted.push(recFile);
      } else {
        writeDirectoryRecord(
          tree,
          buildDirectoryRecord({ ...record, templates: remaining }),
          persistence,
        );
      }
    }
  }
  const base = baseFile(templateId);
  if (tree.read(base) !== null) {
    tree.delete(base);
    deleted.push(base);
  }
  const setupFolder = templateSetupDir(templateId);
  for (const rel of filesUnder(root, setupFolder)) {
    const file = `${setupFolder}/${rel}`;
    tree.delete(file);
    deleted.push(file);
  }
  return deleted;
}

function removeEmptySubdir(dir: string): void {
  if (existsSync(dir) && readdirSync(dir).length === 0) rmdirSync(dir);
}

/**
 * Removes empty `.ownctx/setup/<id>/`, `.ownctx/setup/`, `.ownctx/bases/`, optional conflicts
 * staging directory when `removeConflicts` is true, and `.ownctx/` itself once empty.
 */
export function cleanupEmptyOwnctx(
  root: string,
  removedIds: readonly string[],
  options: { readonly removeConflicts?: boolean | undefined } = {},
): void {
  for (const id of removedIds) removeEmptySubdir(join(root, ...templateSetupDir(id).split("/")));
  removeEmptySubdir(join(root, ...SETUP_DIR.split("/")));
  removeEmptySubdir(join(root, ...BASES_DIR.split("/")));
  if (options.removeConflicts === true && existsSync(stagingDir(root))) {
    rmSync(stagingDir(root), { recursive: true, force: true });
  }
  removeEmptySubdir(join(root, OWNCTX_DIR));
}
