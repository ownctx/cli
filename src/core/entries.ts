// Entry-by-entry JSON/JSONC merging via `jsonc-morph`, preserving project keys, comments, and
// entries owned by other templates; callers describe container structure via `Shape` so this module
// stays format-agnostic.
import { isDeepStrictEqual } from "node:util";
import type { JsonObject, ObjectProp } from "jsonc-morph";
import * as v from "valibot";
import { editJsonc, isJsonRecord, Json, readJsonc } from "./jsonc.ts";
import { DataError } from "./schemas/schema-validate.ts";

/**
 * Where a file's entries sit: a key's shape, `*` for any other key; `keyed`, the value at that key is
 * one entry (a permission rule, an MCP server by its name); `items`, each element of the list there is
 * one (a hook entry). A value that is no object where a shape expects one is one keyed entry.
 */
export type Shape = "keyed" | "items" | { readonly [key: string]: Shape };

/** An entry of a file, as `entriesOf` finds it. */
export interface Entry {
  /** The keys from the root to the entry, or to the list holding it. */
  readonly at: readonly string[];
  readonly value: unknown;
  /** Whether the entry is an element of the list at `at`. */
  readonly item: boolean;
}

/** Each entry of the parsed file `value` whose entries sit as `shape` says. */
export function entriesOf(shape: Shape, value: unknown, at: readonly string[] = []): Entry[] {
  if (shape === "items" && Array.isArray(value))
    return value.map((item: unknown) => ({ at, value: item, item: true }));
  if (typeof shape === "string" || !isJsonRecord(value)) return [{ at, value, item: false }];
  return Object.entries(value).flatMap(([key, item]) =>
    entriesOf(shape[key] ?? shape["*"] ?? "keyed", item, [...at, key]),
  );
}

const sameKey = (a: Entry, b: Entry): boolean =>
  !a.item && !b.item && isDeepStrictEqual(a.at, b.at);
const sameItem = (a: Entry, b: Entry): boolean =>
  a.item && b.item && isDeepStrictEqual(a.at, b.at) && isDeepStrictEqual(a.value, b.value);
const valueAt = (value: unknown, at: readonly string[]): unknown =>
  at.reduce<unknown>((node, key) => (isJsonRecord(node) ? node[key] : undefined), value);

const notMergeable = (file: string, at: readonly string[]): DataError =>
  new DataError(
    `${file}: ${at.join(".")} is not what this file holds there, so ownctx cannot merge the template's entries into it; fix it or move it aside, then run the command again; nothing was written`,
  );

// The properties from the root down to `at`, or null where one is missing.
function chainOf(root: JsonObject, at: readonly string[]): ObjectProp[] | null {
  const chain: ObjectProp[] = [];
  let object: JsonObject | undefined = root;
  for (const key of at) {
    const prop: ObjectProp | undefined = object?.get(key);
    if (prop === undefined) return null;
    chain.push(prop);
    object = prop.valueIfObject();
  }
  return chain;
}

// Removes the last property of `chain`, then each container that removal leaves empty.
function removeChain(chain: readonly ObjectProp[]): void {
  chain.at(-1)?.remove();
  for (const prop of chain.toReversed().slice(1)) {
    const left =
      prop.valueIfObject()?.properties().length ?? prop.valueIfArray()?.elements().length;
    if (left !== 0) return;
    prop.remove();
  }
}

// The object at `at` under `root`, each missing one appended; another kind of value is refused.
function objectAt(root: JsonObject, at: readonly string[], file: string): JsonObject {
  let object = root;
  for (const [i, key] of at.entries()) {
    const next = object.getIfObjectOrCreate(key);
    if (next === undefined) throw notMergeable(file, at.slice(0, i + 1));
    object = next;
  }
  return object;
}

function remove(root: JsonObject, entry: Entry, current: unknown): void {
  const chain = chainOf(root, entry.at);
  if (chain === null) return;
  if (!entry.item) {
    // An entry edited on disk stays intact.
    if (isDeepStrictEqual(valueAt(current, entry.at), entry.value)) removeChain(chain);
    return;
  }
  const list = chain.at(-1)?.valueIfArray();
  const node = list
    ?.elements()
    .find((element) => isDeepStrictEqual(element.toValue(), entry.value));
  if (list === undefined || node === undefined) return;
  node.remove();
  if (list.elements().length === 0) removeChain(chain);
}

function add(root: JsonObject, entry: Entry, file: string): void {
  const json = v.parse(Json, entry.value);
  const parent = objectAt(root, entry.at.slice(0, -1), file);
  const key = entry.at.at(-1) ?? "";
  if (!entry.item) {
    parent.append(key, json);
    return;
  }
  const list = parent.getIfArrayOrCreate(key);
  if (list === undefined) throw notMergeable(file, entry.at);
  if (!list.elements().some((element) => isDeepStrictEqual(element.toValue(), entry.value)))
    list.append(json);
}

function update(root: JsonObject, entry: Entry): void {
  chainOf(root, entry.at)?.at(-1)?.setValue(v.parse(Json, entry.value));
}

/** Inputs for `mergeEntries`. */
export interface MergeEntriesInput {
  readonly file: string;
  readonly now: string | null;
  readonly base: string | null;
  readonly next: string | null;
  readonly shape: Shape;
  /**
   * Other installed templates' base texts for `file`. Entries still owned by another template are
   * preserved when this template drops them.
   */
  readonly protectedBases?: readonly string[] | undefined;
}

/**
 * The project's file `file` (`now`, null when it has none) moved from the template's `base` render of
 * it to its `next` one (null where a render ships none), its entries placed as `shape` says: the whole
 * `next` where the project has no file, null where neither has one, else `now` with ownctx's entries
 * moved and every other byte kept, `now` itself when nothing moves. An entry is ownctx's when `base`
 * holds it: the project's own entries stay, whatever they name, and entries present in
 * `protectedBases` (owned by other installed templates) are never removed.
 */
export function mergeEntries(input: MergeEntriesInput): string | null {
  const { file, now, base, next, shape, protectedBases } = input;
  if (now === null) return next;
  const olds = base === null ? [] : entriesOf(shape, readJsonc(base, file));
  const news = next === null ? [] : entriesOf(shape, readJsonc(next, file));
  const protectedEntries = (protectedBases ?? []).flatMap((text) =>
    entriesOf(shape, readJsonc(text, file)),
  );
  const current = readJsonc(now, file);
  const currentEntries = entriesOf(shape, current);
  const merged = editJsonc(now, file, (root) => {
    for (const old of olds) {
      const kept = news.find((entry) => sameKey(entry, old) || sameItem(entry, old));
      if (kept === undefined) {
        const ownedByOther = protectedEntries.some(
          (entry) => sameKey(entry, old) || sameItem(entry, old),
        );
        if (!ownedByOther) remove(root, old, current);
      } else if (
        !old.item &&
        !isDeepStrictEqual(kept.value, old.value) &&
        isDeepStrictEqual(valueAt(current, old.at), old.value)
      )
        update(root, kept);
    }
    for (const entry of news) {
      const known = olds.some((old) => sameKey(old, entry) || sameItem(old, entry));
      // A key already present on disk stays intact; a list entry it holds, add finds and skips.
      const held = currentEntries.some((own) => sameKey(own, entry));
      if (!known && !held) add(root, entry, file);
    }
  });
  return isDeepStrictEqual(readJsonc(merged, file), current) ? now : merged;
}
