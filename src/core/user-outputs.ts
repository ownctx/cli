// Machine-local tracking of `rulesync --global` generated outputs in `.ownctx/generated.json`
// (keeping post-render `.ownctx/bases/<id>.json` machine-independent for dotfiles repos). Cleanup
// planning and execution live in `user-outputs-clean.ts`.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GENERATED_FILE } from "./schemas/record-schema.ts";
import { parseData, parseJson } from "./schemas/schema-validate.ts";
import { userOutputsSchema } from "./schemas/user-outputs-schema.ts";
import { byCodePoint } from "./text.ts";

/**
 * One tracked user-scope output file: its post-generate SHA-256, Rulesync feature name, and
 * optional owning template ids (normalized to a sorted array on write and always present on read
 * via `StoredUserOutputEntry`).
 */
export interface UserOutputEntry {
  readonly sha256: string;
  readonly feature: string;
  readonly templates?: readonly string[] | undefined;
}

/** A user-scope output entry parsed from `.ownctx/generated.json` with strict `templates` ownership. */
export interface StoredUserOutputEntry extends UserOutputEntry {
  readonly templates: readonly string[];
}

/** Computes the lowercase hexadecimal SHA-256 digest of `content`. */
export const sha256Of = (content: Buffer | string): string =>
  createHash("sha256").update(content).digest("hex");

const normalizeTemplates = (templates: readonly string[] | undefined): string[] =>
  [...new Set(templates ?? [])].toSorted(byCodePoint);

/** Serializes `.ownctx/generated.json` entries sorted by path with normalized template lists. */
export function serializeUserOutputs(entries: ReadonlyMap<string, UserOutputEntry>): string {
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
export function readUserOutputs(root: string): Map<string, StoredUserOutputEntry> {
  const path = join(root, ...GENERATED_FILE.split("/"));
  if (!existsSync(path)) return new Map();
  const parsed = parseData(
    userOutputsSchema,
    parseJson(readFileSync(path, "utf8"), GENERATED_FILE),
    GENERATED_FILE,
  );
  return new Map(Object.entries(parsed.files));
}

/**
 * Writes `.ownctx/generated.json` under `root` sorted by path, only when its content changes.
 * Returns true if the file was written or updated.
 */
export function writeUserOutputs(
  root: string,
  entries: ReadonlyMap<string, UserOutputEntry>,
): boolean {
  const path = join(root, ...GENERATED_FILE.split("/"));
  const text = serializeUserOutputs(entries);
  if (existsSync(path) && readFileSync(path, "utf8") === text) return false;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return true;
}

/** Entries present in `previous` that are no longer present in `current`. */
export function droppedUserOutputs(
  previous: ReadonlyMap<string, UserOutputEntry>,
  current: ReadonlyMap<string, UserOutputEntry>,
): Map<string, UserOutputEntry> {
  const dropped = new Map<string, UserOutputEntry>();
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
export function updateUserOutputsForTemplate(
  previous: ReadonlyMap<string, StoredUserOutputEntry>,
  templateId: string,
  owned: ReadonlyMap<string, { readonly sha256: string; readonly feature: string }>,
): {
  readonly next: Map<string, StoredUserOutputEntry>;
  readonly dropped: Map<string, StoredUserOutputEntry>;
} {
  const next = new Map<string, StoredUserOutputEntry>();
  const dropped = new Map<string, StoredUserOutputEntry>();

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
export const removeUserOutputsForTemplate = (
  previous: ReadonlyMap<string, StoredUserOutputEntry>,
  templateId: string,
): {
  readonly next: Map<string, StoredUserOutputEntry>;
  readonly dropped: Map<string, StoredUserOutputEntry>;
} => updateUserOutputsForTemplate(previous, templateId, new Map());

/** Returns the subset of tracked user-scope entries owned exclusively by `templateId`. */
export function pathsOwnedOnlyBy(
  entries: ReadonlyMap<string, StoredUserOutputEntry>,
  templateId: string,
): Map<string, StoredUserOutputEntry> {
  const exclusive = new Map<string, StoredUserOutputEntry>();
  for (const [path, entry] of entries) {
    if (entry.templates.length === 1 && entry.templates[0] === templateId) {
      exclusive.set(path, entry);
    }
  }
  return exclusive;
}
