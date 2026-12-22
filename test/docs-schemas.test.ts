// Verifies generated manifest and record/config reference docs stay in sync with Valibot schemas.
import { toJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { generate } from "../scripts/docs-generate.ts";
import { describedFields } from "../scripts/docs-schema.ts";
import { program } from "../src/commands/program.ts";
import { managedConfigSchema, userConfigSchema } from "../src/core/schemas/config-schema.ts";
import { manifestSchema } from "../src/core/schemas/manifest-schema.ts";
import { directoryRecordSchema } from "../src/core/schemas/record-schema.ts";

function descriptions(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap((item) => descriptions(item));
  if (typeof node !== "object" || node === null) return [];
  if ("type" in node && node.type === "description" && "description" in node)
    return [String(node.description)];
  return Object.entries(node).flatMap(([, value]) => descriptions(value));
}

function fields(node: unknown, prefix = ""): string[] {
  if (typeof node !== "object" || node === null) return [];
  if ("wrapped" in node) return fields(node.wrapped, prefix);
  if ("type" in node && node.type === "array" && "item" in node)
    return fields(node.item, prefix.replace(/\.$/u, "[]."));
  if ("type" in node && node.type === "record" && "value" in node)
    return fields(node.value, `${prefix}<name>.`);
  if ("options" in node && Array.isArray(node.options))
    return [...new Set(node.options.flatMap((option) => fields(option, prefix)))];
  if (!("entries" in node) || typeof node.entries !== "object" || node.entries === null) return [];
  const paths: string[] = [];
  for (const [key, entry] of Object.entries(node.entries))
    paths.push(`${prefix}${key}`, ...fields(entry, `${prefix}${key}.`));
  return paths;
}

function sectionOf(text: string, heading: string): string {
  const start = text.indexOf(`\n${heading}\n`);
  return start === -1 ? "" : (text.slice(start + 1).split("\n## ")[0] ?? "");
}

function subsectionOf(text: string, heading: string): string {
  const start = text.indexOf(`\n${heading}\n`);
  if (start === -1) return "";
  return text.slice(start + 1).split(/\n###? /u)[0] ?? "";
}

function requiredOf(text: string, path: string): string | undefined {
  const row = text.split("\n").find((line) => line.startsWith(`| \`${path}\` |`));
  return row?.split(" | ")[2]?.trim();
}

function withoutDescription(text: string, paths: readonly string[]): string[] {
  const lines = text.split("\n");
  return paths.filter((path) => {
    const row = lines.find((line) => line.startsWith(`| \`${path}\` |`));
    return (row?.replace(/ \|$/u, "").split(" | ").at(-1)?.trim() ?? "") === "";
  });
}

describe("the manifest reference", () => {
  const page = String(generate(program())["docs/templates/manifest.md"]);

  it("opens with its title and gives each top-level key of the manifest schema a section", () => {
    expect(page.split("\n")[0]).toBe("# Manifest reference");
    const keys = Object.keys(manifestSchema.entries);
    expect(keys).toContain("variables");
    expect(keys).toContain("rulesync");
    for (const key of keys) expect(page).toContain(`\n## \`${key}\`\n`);
  });

  it("holds every description of the manifest schema", () => {
    const all = new Set(descriptions(manifestSchema));
    expect(all.size).toBeGreaterThan(10);
    const text = page.replaceAll(String.raw`\<`, "<");
    for (const description of all) expect(text).toContain(description);
  });

  it("has a row with a description for every field of the manifest schema, marking optional keys and merge", () => {
    const paths = fields(manifestSchema);
    expect(paths).toContain("variables.<name>.choices");
    expect(paths).toContain("files[].when");
    expect(paths).toContain("files[].merge");
    expect(withoutDescription(page, paths)).toEqual([]);
    for (const required of ["id", "version", "format"])
      expect(requiredOf(page, required)).toBe("yes");
    for (const optional of ["ownctx", "rulesync", "variables", "files", "files[].merge"])
      expect(requiredOf(page, optional)).toBe("no");
  });
});

describe("a generated table of fields", () => {
  it("refuses a schema field without a description, naming the field and the schema's file", () => {
    const schema = toJsonSchema(
      v.object({ named: v.pipe(v.string(), v.description("Described.")), bare: v.string() }),
    );
    expect(() => describedFields(schema, "src/core/schemas/x.ts")).toThrow(
      "src/core/schemas/x.ts: no description for bare",
    );
  });
});

describe("the Type, Required, and Only when columns of a generated table", () => {
  const schema = toJsonSchema(
    v.variant("kind", [
      v.object({
        kind: v.pipe(v.literal("a"), v.description("The kind.")),
        name: v.pipe(v.string(), v.minLength(1), v.maxLength(20), v.description("A bounded name.")),
        tools: v.pipe(v.array(v.string()), v.minLength(1), v.description("At least one tool.")),
        note: v.optional(v.pipe(v.string(), v.description("An optional note."))),
      }),
      v.object({
        kind: v.pipe(v.literal("b"), v.description("The kind.")),
        other: v.pipe(v.number(), v.description("Another.")),
      }),
    ]),
  );
  const rows = Object.fromEntries(
    describedFields(schema, "x.ts").map((field) => [
      field.path,
      [field.type, field.required, field.only],
    ]),
  );

  it("shows maxLength and minItems in the Type column", () => {
    expect(rows["name"]).toEqual([
      "string of at least 1 character and at most 20 characters",
      true,
      '`kind`: `"a"`',
    ]);
    expect(rows["tools"]).toEqual(["list of strings, at least 1", true, '`kind`: `"a"`']);
  });

  it("shows Required and Only when", () => {
    expect(rows["note"]).toEqual(["string", false, '`kind`: `"a"`']);
    expect(rows["other"]).toEqual(["number", true, '`kind`: `"b"`']);
    expect(rows["kind"]).toEqual(['`"a"` or `"b"`', true, ""]);
  });
});

describe("the reference's record section", () => {
  it("has a row with a description for every field of the directory record schema, including importTarget", () => {
    const text = String(generate(program())["docs/reference.md"]);
    const paths = fields(directoryRecordSchema);
    expect(paths).not.toContain("version");
    expect(paths).toContain("ownctx");
    expect(paths).toContain("templates.<name>.template.commit");
    expect(paths).toContain("templates.<name>.importTarget");
    const section = sectionOf(
      text,
      "## The `.ownctx/record.json` and `.ownctx/record.local.json` records",
    );
    expect(withoutDescription(section, paths)).toEqual([]);
    expect(requiredOf(section, "ownctx")).toBe("yes");
    expect(requiredOf(section, "templates.<name>.importTarget")).toBe("no");
  });
});

describe("the reference's configuration section", () => {
  const text = String(generate(program())["docs/reference.md"]);
  const section = sectionOf(text, "## Configuration files");

  it("has a row with a description for every field of userConfigSchema", () => {
    const paths = fields(userConfigSchema);
    expect(paths).toContain("template");
    expect(paths).toContain("catalogs");
    expect(paths).toContain("communityCatalog");
    expect(paths).toContain("userDir");
    const sub = subsectionOf(section, "### `config.json`");
    expect(withoutDescription(sub, paths)).toEqual([]);
    for (const optional of paths) expect(requiredOf(sub, optional)).toBe("no");
  });

  it("has a row with a description for every field of managedConfigSchema", () => {
    const paths = fields(managedConfigSchema);
    expect(paths).toContain("defaults");
    expect(paths).toContain("defaults.persistence");
    expect(paths).toContain("policy");
    expect(paths).toContain("policy.communityCatalog");
    expect(paths).toContain("policy.allowedSources");
    expect(paths).toContain("policy.allowUntrusted");
    const sub = subsectionOf(section, "### `managed.json`");
    expect(withoutDescription(sub, paths)).toEqual([]);
    for (const optional of ["defaults", "policy", "policy.allowedSources"])
      expect(requiredOf(sub, optional)).toBe("no");
  });
});
