// Shared JSON/JSONC config merging for rulesync outputs via `src/core/entries.ts`, inferring
// container shapes without a hardcoded path table.
import { isDeepStrictEqual } from "node:util";
import { isTable, readJsonc, tableOf } from "../../core/jsonc.ts";
import { entriesOf, mergeEntries, type Shape } from "../../core/entries.ts";
import { forwardSlashes } from "../../core/text.ts";

const JSON_FILE = /\.(?:json|jsonc)$/iu;

const SHARED_FEATURES: ReadonlySet<string> = new Set(["hooks", "mcp", "permissions", "models"]);

// Non-config per-entity folders (skills, subagents, commands) and ownctx/rulesync metadata excluded
// when classifying a generated path without feature metadata.
const EXCLUDED_BASENAMES = new Set([
  "rulesync.jsonc",
  "rulesync.local.jsonc",
  ".rulesync-hooks-lock.json",
]);
const NON_SHARED_SEGMENTS = new Set([
  ".rulesync",
  ".ownctx",
  "skills",
  "agents",
  "subagents",
  "commands",
]);

/**
 * Whether the generated file at `path` (optionally tagged with its Rulesync `feature`) is a shared
 * JSON/JSONC config file merged entry by entry rather than replaced whole.
 */
export function isShared(path: string, feature?: string): boolean {
  const normalized = forwardSlashes(path);
  if (!JSON_FILE.test(normalized)) return false;
  const segments = normalized.split("/");
  const base = segments.at(-1) ?? "";
  if (EXCLUDED_BASENAMES.has(base)) return false;
  if (segments.includes(".rulesync") || segments.includes(".ownctx")) return false;
  if (feature !== undefined) return SHARED_FEATURES.has(feature) || feature === "rules";
  return !segments.slice(0, -1).some((segment) => NON_SHARED_SEGMENTS.has(segment));
}

// The template's part of a generated shared file: without rulesync's schema pointer, which the project
// or user file need not take.
function templatePart(text: string, file: string): string {
  const { $schema: _schema, ...value } = tableOf(readJsonc(text, file)) ?? {};
  return `${JSON.stringify(value, null, 2)}\n`;
}

// Infers an entry-merge Shape for top-level keys present in the template's base/next JSON objects,
// covering hooks/permissions item lists, keyed server/env/settings maps, and unknown future harness
// container keys without a hardcoded path table.
function shapeFor(base: string | null, next: string | null, file: string): Shape {
  const shape: Record<string, Shape> = {
    permissions: { "*": "items" },
    hooks: { "*": "items" },
    mcpServers: { "*": "keyed" },
    servers: { "*": "keyed" },
    mcp: { servers: { "*": "keyed" }, "*": "keyed" },
    env: { "*": "keyed" },
    "*": "keyed",
  };
  for (const text of [base, next]) {
    if (text === null) continue;
    const table = tableOf(readJsonc(text, file));
    if (table === null) continue;
    for (const [key, value] of Object.entries(table)) {
      if (key === "$schema") continue;
      if (Array.isArray(value)) {
        shape[key] = "items";
      } else if (isTable(value) && !Object.hasOwn(shape, key)) {
        const values = Object.values(value);
        shape[key] =
          values.length > 0 && values.every((item) => Array.isArray(item))
            ? { "*": "items" }
            : { "*": "keyed" };
      }
    }
  }
  return shape;
}

/** A shared file's move: the current text on disk, the base and next generated ones (null for none). */
export interface SharedMove {
  readonly path: string;
  readonly now: string | null;
  readonly base: string | null;
  readonly next: string | null;
  readonly feature?: string | undefined;
  /** Other installed templates' base texts for `path` whose entries must not be removed. */
  readonly protectedBases?: readonly string[] | undefined;
}

/**
 * The shared file `move.path` with the template's entries moved from the base render to the next: the
 * whole next where no file exists, null where neither has one, else `move.now` with every other
 * entry, key, and comment kept.
 */
export function mergeShared(move: SharedMove): string | null {
  const { path, now, base, next, feature, protectedBases } = move;
  if (now === null || !isShared(path, feature)) return now ?? next;
  const part = (text: string | null) => (text === null ? null : templatePart(text, path));
  const basePart = part(base);
  const nextPart = part(next);
  const protectedParts = protectedBases?.map((text) => templatePart(text, path));
  return mergeEntries({
    file: path,
    now,
    base: basePart,
    next: nextPart,
    shape: shapeFor(basePart, nextPart, path),
    protectedBases: protectedParts,
  });
}

interface ReapplyContext {
  readonly path: string;
  readonly beforePart: string;
  readonly beforeValue: unknown;
}

// Reconstructs a minimal JSON object with only surviving entries so user-deleted native entries stay deleted.
function entriesSubset(entries: ReturnType<typeof entriesOf>): string {
  const subset: Record<string, unknown> = {};
  for (const entry of entries) {
    let node: Record<string, unknown> = subset;
    for (const segment of entry.at.slice(0, -1)) {
      const next = node[segment];
      if (isTable(next)) {
        node = next;
      } else {
        const created: Record<string, unknown> = {};
        node[segment] = created;
        node = created;
      }
    }
    const key = entry.at.at(-1);
    if (key === undefined) continue;
    if (entry.item) {
      const list = Array.isArray(node[key]) ? (node[key] as unknown[]) : [];
      list.push(entry.value);
      node[key] = list;
    } else {
      node[key] = entry.value;
    }
  }
  return `${JSON.stringify(subset, null, 2)}\n`;
}

function reapplyNativeBase(ctx: ReapplyContext, current: string, nativeBase: string): string {
  const nativePart = templatePart(nativeBase, ctx.path);
  const shape = shapeFor(nativePart, ctx.beforePart, ctx.path);
  const beforeEntries = entriesOf(shape, ctx.beforeValue);
  const nativeEntries = entriesOf(shape, readJsonc(nativePart, ctx.path));
  const surviving = nativeEntries.filter((entry) =>
    beforeEntries.some((b) =>
      entry.item
        ? b.item && isDeepStrictEqual(b.at, entry.at) && isDeepStrictEqual(b.value, entry.value)
        : !b.item && isDeepStrictEqual(b.at, entry.at),
    ),
  );
  if (surviving.length === 0) return current;
  const next = surviving.length === nativeEntries.length ? nativePart : entriesSubset(surviving);
  return mergeEntries({ file: ctx.path, now: current, base: null, next, shape }) ?? current;
}

/**
 * Re-applies native templates' tracked shared JSON/JSONC entries (and any unowned user entries
 * present on disk before `rulesync generate` ran) into `afterDisk` so `rulesync generate` never
 * clobbers native template entries or user entries in shared files like `.claude/settings.json` or
 * `.mcp.json`.
 */
export function preserveNativeSharedJson(options: {
  readonly path: string;
  readonly beforeDisk: string | null;
  readonly afterDisk: string | null;
  readonly nativeBases: readonly string[];
  readonly previousRulesync?: string | null | undefined;
}): string | null {
  const { path, beforeDisk, afterDisk, nativeBases, previousRulesync = null } = options;
  if (beforeDisk === null || nativeBases.length === 0) return afterDisk;
  if (afterDisk === beforeDisk) return afterDisk;
  const beforePart = templatePart(beforeDisk, path);
  const prevPart = previousRulesync === null ? null : templatePart(previousRulesync, path);
  // First carry forward unowned user & native entries from beforeDisk that rulesync did not own.
  let current =
    afterDisk === null
      ? beforeDisk
      : (mergeEntries({
          file: path,
          now: afterDisk,
          base: prevPart,
          next: beforePart,
          shape: shapeFor(prevPart, beforePart, path),
        }) ?? afterDisk);
  // Guarantee every native template's tracked entries present before `rulesync generate` stay present.
  const ctx: ReapplyContext = { path, beforePart, beforeValue: readJsonc(beforePart, path) };
  for (const nativeBase of nativeBases) {
    current = reapplyNativeBase(ctx, current, nativeBase);
  }
  return current;
}
