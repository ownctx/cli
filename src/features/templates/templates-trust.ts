// Classifies executable/privileged items a non-official template brings beyond prose (skill files,
// hooks, non-deny permissions, MCP servers, commands, workflows, models) via `Engine.trustOf`;
// official provenance delegates to `src/core/official.ts`.
import { isDeepStrictEqual } from "node:util";
import { type Entry, entriesOf, type Shape } from "../../core/entries.ts";
import { isJsonRecord, readJsonc, strings, type JsonRecord } from "../../core/jsonc.ts";
import { isOfficialPin } from "../../core/official.ts";
import type { TemplatePin } from "../../core/schemas/record-schema.ts";
import { TRUST_KINDS as KINDS, type TrustKind as Kind } from "../../core/trust-kinds.ts";
import type { Engine } from "../../engines/engine.ts";

/** One line of the trust step: what it is, and on an upgrade, how it changes. */
export interface TrustItem {
  readonly kind: Kind;
  readonly item: string;
  readonly change?: "added" | "changed" | "removed";
}

/** The trust step's list, the `trust` of the JSON report: the source, then each item. */
export interface Trust {
  readonly source: string;
  readonly items: readonly TrustItem[];
}

interface FoundTrustItem extends TrustItem {
  readonly key: string;
  readonly value: unknown;
}

/** Whether `pin` originates from an official `@ownctx/*` npm or `gh:ownctx/*` Git source. */
export const isOfficial = (pin: TemplatePin): boolean => isOfficialPin(pin);

const isDeny = ({ at, value }: Entry): boolean => at.at(-3) === "permission" && value === "deny";

function commandLines(entry: JsonRecord): { readonly line: string; readonly windows: boolean }[] {
  const { command, commandWindows } = entry;
  const main =
    typeof command === "string"
      ? [{ line: [command, ...strings(entry["args"])].join(" "), windows: false }]
      : [];
  return typeof commandWindows === "string"
    ? [...main, { line: commandWindows, windows: true }]
    : main;
}

const hookLines = (at: string, entry: unknown): FoundTrustItem[] => {
  const lines = isJsonRecord(entry) ? commandLines(entry) : [];
  const shown = lines.length === 0 ? [{ line: JSON.stringify(entry), windows: false }] : lines;
  return shown.map(({ line, windows }) => {
    const key = `${at}${windows ? " (on Windows)" : ""}: ${line}`;
    return { kind: "hook", item: key, key, value: entry };
  });
};

function entryItems(kind: Kind, entry: Entry): FoundTrustItem[] {
  if (kind === "hook") return entry.item ? hookLines(entry.at.join("."), entry.value) : [];
  if (isDeny(entry)) return [];
  const key = entry.at.join(".");
  return [{ kind, item: `${key}: ${JSON.stringify(entry.value)}`, key, value: entry.value }];
}

function rootItems(engine: Engine, name: string, shape: Shape, text: string): FoundTrustItem[] {
  const entries = entriesOf(shape, readJsonc(text, `${engine.sources}${name}`));
  return entries.flatMap((entry) => {
    const kind = engine.trustOf(name, entry.at);
    return kind === undefined ? [] : entryItems(kind, entry);
  });
}

function fileItems(
  engine: Engine,
  { path, content }: { readonly path: string; readonly content: string },
): FoundTrustItem[] {
  const { sources } = engine;
  const name = path.startsWith(sources) ? path.slice(sources.length) : path;
  const shape = engine.shapeOf(name);
  if (shape !== undefined) return rootItems(engine, name, shape, content);
  const kind = engine.trustOf(name, []);
  return kind === undefined ? [] : [{ kind, item: path, key: path, value: content }];
}

const byKind = (items: readonly FoundTrustItem[]): FoundTrustItem[] =>
  KINDS.flatMap((kind) => items.filter((item) => item.kind === kind));

/** What the trust step lists of the render `files`, of `engine`'s format, by kind. */
export const trustItems = (
  files: readonly { readonly path: string; readonly content: string }[],
  engine: Engine,
): FoundTrustItem[] => byKind(files.flatMap((file) => fileItems(engine, file)));

const plain = (
  { kind, item }: FoundTrustItem,
  change: NonNullable<TrustItem["change"]>,
): TrustItem => ({
  kind,
  item,
  change,
});

/** The items an upgrade from `base` to `next` adds, changes, or removes, by kind. */
export function changedItems(
  base: readonly FoundTrustItem[],
  next: readonly FoundTrustItem[],
): TrustItem[] {
  const same = (a: FoundTrustItem) => (b: FoundTrustItem) => a.kind === b.kind && a.key === b.key;
  const moved = next.flatMap((item): TrustItem[] => {
    const before = base.find(same(item));
    if (before === undefined) return [plain(item, "added")];
    return isDeepStrictEqual(before.value, item.value) ? [] : [plain(item, "changed")];
  });
  const removed = base
    .filter((item) => !next.some(same(item)))
    .map((item) => plain(item, "removed"));
  return KINDS.flatMap((kind) => moved.concat(removed).filter((item) => item.kind === kind));
}

/** The items as the trust step lists them, without what an upgrade compares. */
export const shownItems = (items: readonly FoundTrustItem[]): TrustItem[] =>
  items.map(({ kind, item }) => ({ kind, item }));

const KIND_WIDTH = Math.max(...KINDS.map((kind) => kind.length));

/** The trust step's part of the preview: the source, then each item, its change in parentheses. */
export const trustText = ({ source, items }: Trust): string =>
  [
    "",
    `  ${source} is not an official template: review the code it brings before you write it.`,
    ...items.map(
      ({ kind, item, change }) =>
        `    ${kind.padEnd(KIND_WIDTH)} ${item}${change === undefined ? "" : ` (${change})`}`,
    ),
  ].join("\n");
