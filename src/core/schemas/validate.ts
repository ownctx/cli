import { readFileSync } from "node:fs";
import * as v from "valibot";

/** Data read from a file, never mutated once validated. */
export type DeepReadonly<T> = T extends readonly (infer Item)[]
  ? readonly DeepReadonly<Item>[]
  : T extends object
    ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
    : T;

/** A data file the CLI read holds a value it cannot use; an expected failure (exit 1). */
export class DataError extends Error {
  override name = "DataError";
}

function describe(issue: v.BaseIssue<unknown>): string {
  const path = v.getDotPath(issue) ?? "(root)";
  if (issue.type === "strict_object" && issue.expected === "never") return `${path}: unknown key`;
  if (issue.type === "strict_object" && issue.received === "undefined")
    return `${path}: missing key`;
  return `${path}: ${issue.message}`;
}

/** `text` parsed as JSON; a DataError naming `file` and the parser's message otherwise. */
export function parseJson(text: string, file: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new DataError(`${file}: not valid JSON (${String(error)})`, { cause: error });
  }
}

/**
 * `value` checked against `schema`; a DataError naming `file`, each key path, and the expected value
 * otherwise.
 */
export function parseData<const Schema extends v.GenericSchema>(
  schema: Schema,
  value: unknown,
  file: string,
): DeepReadonly<v.InferOutput<Schema>> {
  const result = v.safeParse(schema, value);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same object typed readonly, which TypeScript cannot prove for a generic Schema: it defers the conditional DeepReadonly.
  if (result.success) return result.output as DeepReadonly<v.InferOutput<Schema>>;
  throw new DataError(`${file}: ${result.issues.map(describe).join("; ")}`);
}

/**
 * Reads UTF-8 JSON from `file`, parses it, and validates it against `schema`, naming `label`
 * (defaulting to `file`) in any `DataError`.
 */
export function readJsonData<const Schema extends v.GenericSchema>(
  file: string,
  schema: Schema,
  label = file,
): DeepReadonly<v.InferOutput<Schema>> {
  return parseData(schema, parseJson(readFileSync(file, "utf8"), label), label);
}
