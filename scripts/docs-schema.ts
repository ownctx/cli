// The fields of a data file, for a generated table: each field's path, type, and whether it is required,
// with the description its schema gives, read from the JSON Schema `toJsonSchema` derives from the
// valibot schema the CLI validates the file with.
import type { JsonSchema } from "@valibot/to-json-schema";
import type { DeepReadonly } from "../src/core/schemas/schema-validate.ts";
import { table } from "./docs-markdown.ts";

/** One field of a data file, by its path from the file's root. */
export interface Field {
  readonly path: string;
  readonly type: string;
  readonly required: boolean;
  readonly description: string;
  /** Where the field exists only in some variants: the discriminator and the values that hold it. */
  readonly only: string;
}

type Schema = DeepReadonly<JsonSchema>;
type Definition = Schema | boolean;

const code = (text: string): string => `\`${text}\``;
const literal = (value: unknown): string => code(JSON.stringify(value));
const count = (n: number): string => `${String(n)} character${n === 1 ? "" : "s"}`;
const unique = (texts: readonly string[]): string[] => [...new Set(texts)];
const schemaOf = (definition: Definition | undefined): Schema =>
  typeof definition === "object" ? definition : {};

function itemOf(node: Schema): Schema | undefined {
  const items = node.items;
  if (items === undefined || typeof items === "boolean" || "length" in items) return undefined;
  return items;
}

function variantsOf(node: Schema): Schema[] | undefined {
  const options = (node.oneOf ?? node.anyOf)?.map((option) => schemaOf(option));
  return options?.every((option) => option.properties !== undefined) === true ? options : undefined;
}

function typeOf(node: Schema): string {
  if (node.const !== undefined) return literal(node.const);
  if (node.enum !== undefined) return node.enum.map((value) => literal(value)).join(" or ");
  const options = node.oneOf ?? node.anyOf;
  if (options !== undefined)
    return unique(options.map((option) => typeOf(schemaOf(option)))).join(" or ");
  const base = baseTypeOf(node);
  return node.default === undefined ? base : `${base}; default ${literal(node.default)}`;
}

function arrayTypeOf(node: Schema): string {
  const item = typeOf(itemOf(node) ?? {});
  const list = /^\w+$/u.test(item) ? `list of ${item}s` : `list, each a ${item}`;
  return node.minItems === undefined ? list : `${list}, at least ${String(node.minItems)}`;
}

function objectTypeOf(node: Schema): string {
  const keys = schemaOf(node.propertyNames).pattern;
  const values = node.additionalProperties;
  return [
    "object",
    ...(keys === undefined ? [] : [`each key matching ${code(keys)}`]),
    ...(typeof values !== "object" || containerFields(values, "").length > 0
      ? []
      : [`each value ${typeOf(values)}`]),
  ].join(", ");
}

function baseTypeOf(node: Schema): string {
  if (node.type === "array") return arrayTypeOf(node);
  if (node.type === "object") return objectTypeOf(node);
  const type = typeof node.type === "string" ? node.type : (node.type?.join(" or ") ?? "any");
  const pattern = node.pattern === undefined ? "" : ` matching ${code(node.pattern)}`;
  const bounds = [
    ...(node.minLength === undefined ? [] : [`at least ${count(node.minLength)}`]),
    ...(node.maxLength === undefined ? [] : [`at most ${count(node.maxLength)}`]),
  ];
  const length = bounds.length === 0 ? "" : ` of ${bounds.join(" and ")}`;
  return `${type}${pattern}${length}`;
}

// The fields under a field: an object's properties, a list's objects (`files[].source`), a record's
// values (`variables.<name>.type`), or a union of objects's variants.
function childrenOf(node: Schema, path: string): Field[] {
  if (node.properties !== undefined || variantsOf(node) !== undefined)
    return fieldsOf(node, `${path}.`);
  if (node.type === "array") return containerFields(itemOf(node) ?? {}, `${path}[].`);
  if (typeof node.additionalProperties === "object")
    return containerFields(node.additionalProperties, `${path}.<name>.`);
  return [];
}

const containerFields = (node: Schema, prefix: string): Field[] =>
  node.properties !== undefined || variantsOf(node) !== undefined ? fieldsOf(node, prefix) : [];

// A union of objects gives one row per field across its variants, with the variants that hold it named
// by the discriminator, the field every variant holds as a constant.
function variantFields(variants: readonly Schema[], prefix: string): Field[] {
  const discriminator = Object.keys(variants[0]?.properties ?? {}).find((key) =>
    variants.every((variant) => schemaOf(variant.properties?.[key]).const !== undefined),
  );
  const tag = (variant: Schema): string =>
    literal(schemaOf(variant.properties?.[discriminator ?? ""]).const);
  const byPath = new Map<string, { fields: Field[]; variants: Schema[] }>();
  for (const variant of variants)
    for (const field of fieldsOf(variant, prefix)) {
      const entry = byPath.get(field.path) ?? { fields: [], variants: [] };
      entry.fields.push(field);
      entry.variants.push(variant);
      byPath.set(field.path, entry);
    }
  return [...byPath].map(([path, { fields, variants: holders }]) => {
    const described = unique(fields.map((field) => field.description));
    if (described.length > 1) throw new Error(`${path}: its variants describe it differently`);
    const partial = holders.length < variants.length && discriminator !== undefined;
    return {
      path,
      type: unique(fields.map((field) => field.type)).join(" or "),
      required: fields.every((field) => field.required),
      description: described[0] ?? "",
      only: partial
        ? `${code(discriminator)}: ${holders.map((variant) => tag(variant)).join(", ")}`
        : (fields.find((field) => field.only !== "")?.only ?? ""),
    };
  });
}

function fieldsOf(node: Schema, prefix = ""): Field[] {
  const variants = variantsOf(node);
  if (variants !== undefined) return variantFields(variants, prefix);
  const required = new Set(node.required);
  const fields: Field[] = [];
  for (const [key, definition] of Object.entries(node.properties ?? {})) {
    const child = schemaOf(definition);
    const path = `${prefix}${key}`;
    fields.push(
      {
        path,
        type: typeOf(child),
        required: required.has(key),
        description: child.description ?? "",
        only: "",
      },
      ...childrenOf(child, path),
    );
  }
  return fields;
}

/** The fields of `node`, as `fieldsOf` gives them, refused when one has no description in `file`. */
export function describedFields(node: Schema, file: string): Field[] {
  const fields = fieldsOf(node);
  const bare = fields.filter((field) => field.description === "");
  if (bare.length > 0)
    throw new Error(`${file}: no description for ${bare.map((field) => field.path).join(", ")}`);
  return fields;
}

/** The table of `fields`, with a column for the variants that hold a field when one is partial. */
export function fieldTable(fields: readonly Field[]): string[] {
  const partial = fields.some((field) => field.only !== "");
  const head = ["Field", "Type", "Required", "Only when", "Description"];
  const rows = fields.map((field) => [
    code(field.path),
    field.type,
    field.required ? "yes" : "no",
    field.only === "" ? "—" : field.only,
    field.description,
  ]);
  const shown = (cells: readonly string[]): string[] =>
    cells.filter((_cell, index) => partial || index !== 3);
  return table(
    shown(head),
    rows.map((cells) => shown(cells)),
  );
}
