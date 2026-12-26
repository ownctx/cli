// Every JSONC the CLI reads or edits goes through jsonc-morph's CST, which keeps the bytes an edit does
// not touch, the comments, and the file's trailing-comma style.
import { isDeepStrictEqual } from "node:util";
import { type JsonObject, type JsonValue, parse, type RootNode } from "jsonc-morph";
import * as v from "valibot";
import { DataError } from "./schemas/schema-validate.ts";

/** A JSON object. */
export type JsonRecord = Readonly<Record<string, unknown>>;

const List = v.array(v.unknown());
/** Whether `value` is a JSON object: an array is not a record. */
export const isJsonRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);
/** `value` as a JSON object, or null. */
export const asJsonRecord = (value: unknown): JsonRecord | null =>
  isJsonRecord(value) ? value : null;
const listOf = (value: unknown): readonly unknown[] => (v.is(List, value) ? value : []);
/** The strings of `value` when it is a list, else none. */
export const strings = (value: unknown): string[] =>
  listOf(value).filter((item): item is string => typeof item === "string");

/** A value as jsonc-morph takes it; every value read from a JSON or JSONC file is one. */
export const Json: v.GenericSchema<JsonValue> = v.lazy(() =>
  v.union([
    v.string(),
    v.number(),
    v.boolean(),
    v.null(),
    v.array(Json),
    v.record(v.string(), Json),
  ]),
);

const BOM = "﻿";

// jsonc-morph throws on a byte order mark, so it is taken off before parsing and put back after.
function splitBom(text: string): [bom: string, rest: string] {
  return text.startsWith(BOM) ? [BOM, text.slice(BOM.length)] : ["", text];
}

/** The value of a JSONC text; `file` names it in the error when the text is not JSONC. */
export function readJsonc(text: string, file: string): unknown {
  const [, rest] = splitBom(text);
  try {
    return parse(rest).valueOrThrow().toValue();
  } catch (error) {
    throw new DataError(`${file}: not valid JSONC (${String(error)})`, { cause: error });
  }
}

/**
 * The text after `edit` ran on its root object, every untouched byte kept; inserted lines take the
 * file's line ending. `file` names it in the error when the text is not JSONC or its root not an
 * object.
 */
export function editJsonc(text: string, file: string, edit: (root: JsonObject) => void): string {
  const [bom, rest] = splitBom(text);
  let root: RootNode;
  let object: JsonObject;
  try {
    root = parse(rest);
    object = root.asObjectOrThrow();
  } catch (error) {
    throw new DataError(`${file}: not a JSONC object (${String(error)})`, { cause: error });
  }
  edit(object);
  return bom + root.toString();
}

/**
 * Edits `root` from `before` to `after`, key by key: each top-level key whose value differs is set or
 * appended, each key `after` lacks is removed, and every other key keeps its bytes and comments.
 */
export function setKeys(
  root: JsonObject,
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): void {
  for (const key of Object.keys(before)) if (!(key in after)) root.get(key)?.remove();
  for (const [key, value] of Object.entries(after)) {
    if (isDeepStrictEqual(before[key], value)) continue;
    const json = v.parse(Json, value);
    const prop = root.get(key);
    if (prop === undefined) root.append(key, json);
    else prop.setValue(json);
  }
}
