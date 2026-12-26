// Shared output path collision and JSON merge-compatibility detection for static template checks
// (`render-check.ts`) and in-memory dry-render validation (`validate-dry-render.ts`).
import { mergeShape } from "../../core/schemas/file-entry-schema.ts";
import { type FileEntry, MANIFEST } from "../../core/schemas/manifest-schema.ts";
import { byCodePoint } from "../../core/text.ts";
import { areConditionsMutuallyExclusive } from "./template-render-check-when.ts";
import { fileLabel, type TemplateFile } from "./template-render-files.ts";

/** Structured path collision issue matching `TemplateDiagnostic` and `TemplateDiagnostic`. */
export interface PathCollisionIssue {
  readonly severity: "error";
  readonly code: "PATH_COLLISION";
  readonly file: string;
  readonly message: string;
  readonly remediation: string;
}

/** Input for grouping items by output path and reporting incompatible collisions. */
export interface GroupCollisionsInput<T extends { readonly id: string; readonly path: string }> {
  readonly items: readonly T[];
  readonly keyOf?: ((item: T) => string) | undefined;
  readonly isCompatible: (a: T, b: T) => boolean;
  readonly seen?: Set<string> | undefined;
}

const COLLISION_REMEDIATION =
  'Give each file a distinct "path", guard them with mutually exclusive "when" expressions, or declare compatible "merge" strategies.';

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .toSorted(([a], [b]) => byCodePoint(a, b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Whether two file entries declare identical normalized entry-level JSON merge shapes. */
export function hasCompatibleMerge(a: FileEntry, b: FileEntry): boolean {
  if (a.merge === undefined || b.merge === undefined) return false;
  return canonicalJson(mergeShape(a.merge)) === canonicalJson(mergeShape(b.merge));
}

// Normalizes whitespace inside `{{ ... }}` so `{{prefix}}` and `{{ prefix }}` compare identically.
const normalizeTemplatePath = (path: string): string =>
  path.replaceAll(/\{\{\s*([^}]+?)\s*\}\}/gu, "{{ $1 }}");

function pairCollisions<T extends { readonly id: string; readonly path: string }>(
  key: string,
  group: readonly T[],
  isCompatible: (a: T, b: T) => boolean,
  seen: Set<string>,
): PathCollisionIssue[] {
  const issues: PathCollisionIssue[] = [];
  for (let i = 0; i < group.length; i += 1) {
    const a = group[i];
    if (a === undefined) continue;
    for (const b of group.slice(i + 1)) {
      if (a.id === b.id || isCompatible(a, b)) continue;
      const pairKey = `${key}\0${[a.id, b.id].toSorted().join("\0")}`;
      if (seen.has(pairKey)) continue;
      seen.add(pairKey);
      issues.push({
        severity: "error",
        code: "PATH_COLLISION",
        file: MANIFEST,
        message: `${MANIFEST}: output path collision on "${a.path}" between ${fileLabel(a.id)} and ${fileLabel(b.id)}`,
        remediation: COLLISION_REMEDIATION,
      });
    }
  }
  return issues;
}

/** Groups `items` by `keyOf` (default `item.path`) and reports incompatible pair collisions. */
export function groupCollisions<T extends { readonly id: string; readonly path: string }>(
  input: GroupCollisionsInput<T>,
): PathCollisionIssue[] {
  const { items, isCompatible } = input;
  const keyOf = input.keyOf ?? ((item: T) => item.path);
  const seen = input.seen ?? new Set<string>();
  const byPath = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = byPath.get(key) ?? [];
    list.push(item);
    byPath.set(key, list);
  }
  const issues: PathCollisionIssue[] = [];
  for (const [key, group] of byPath) {
    if (group.length < 2) continue;
    issues.push(...pairCollisions(key, group, isCompatible, seen));
  }
  return issues;
}

/** Detects static output path collisions across `files` before rendering. */
export function detectPathCollisions(files: readonly TemplateFile[]): PathCollisionIssue[] {
  return groupCollisions({
    items: files,
    keyOf: (file) => normalizeTemplatePath(file.path),
    isCompatible: (a, b) =>
      hasCompatibleMerge(a.entry, b.entry) ||
      areConditionsMutuallyExclusive(a.entry.when, b.entry.when),
  });
}
