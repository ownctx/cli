// Bundled authoring docs and JSON Schemas (`docs.ts`): topic listing matching `docs/templates/*.md`,
// reading real Markdown and JSON Schema files from `PACKAGE_ROOT`, and exit-2 usage errors naming
// available choices for unknown topics or schema names.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { EXIT } from "../../core/exit.ts";
import { CliError } from "../../core/output.ts";
import { PACKAGE_ROOT } from "../../core/package-root.ts";
import {
  type DocContent,
  type DocEntry,
  listDocTopics,
  listSchemaTopics,
  readDocTopic,
  readSchemaTopic,
} from "./docs.ts";

describe("bundled authoring docs", () => {
  it("lists all bundled authoring topics backed by real files under PACKAGE_ROOT", () => {
    const topics: readonly DocEntry[] = listDocTopics();
    expect(topics.map((topic) => topic.id)).toEqual([
      "first-template",
      "authoring",
      "manifest",
      "formats",
      "catalog",
      "test-and-publish",
    ]);
    for (const topic of topics) {
      expect(topic.file.startsWith("docs/templates/")).toBe(true);
      expect(topic.file.endsWith(".md")).toBe(true);
      expect(existsSync(join(PACKAGE_ROOT, ...topic.file.split("/")))).toBe(true);
    }
  });

  it("reads each bundled authoring topic returning real Markdown content", () => {
    for (const { id } of listDocTopics()) {
      const doc: DocContent = readDocTopic(id);
      expect(doc.id).toBe(id);
      expect(doc.content.startsWith("# ")).toBe(true);
      expect(doc.content.length).toBeGreaterThan(200);
    }
  });

  it("refuses an unknown docs topic with exit 2 and lists available topics", () => {
    let caught: unknown;
    try {
      readDocTopic("nonexistent-topic");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CliError);
    if (!(caught instanceof CliError)) throw new Error("expected CliError");
    expect(caught.exitCode).toBe(EXIT.usage);
    expect(caught.code).toBe("UNKNOWN_DOC_TOPIC");
    for (const { id } of listDocTopics()) expect(caught.message).toContain(id);
  });
});

describe("bundled JSON Schemas", () => {
  it("lists and reads manifest, catalog, catalog-entry, config, and managed JSON Schemas as valid JSON from PACKAGE_ROOT", () => {
    const schemas: readonly DocEntry[] = listSchemaTopics();
    expect(schemas.map((schema) => schema.id)).toEqual([
      "manifest",
      "catalog",
      "catalog-entry",
      "config",
      "managed",
    ]);

    const defaultSchema = readSchemaTopic();
    expect(defaultSchema.id).toBe("manifest");

    for (const { id, file } of schemas) {
      expect(existsSync(join(PACKAGE_ROOT, ...file.split("/")))).toBe(true);
      const doc = readSchemaTopic(id);
      expect(doc.id).toBe(id);
      const parsed: unknown = JSON.parse(doc.content);
      expect(typeof parsed).toBe("object");
      expect(parsed).not.toBeNull();
      expect(
        typeof parsed === "object" &&
          parsed !== null &&
          "$schema" in parsed &&
          parsed.$schema === "http://json-schema.org/draft-07/schema#",
      ).toBe(true);
    }
  });

  it("refuses an unknown schema name with exit 2 and lists available schemas", () => {
    let caught: unknown;
    try {
      readSchemaTopic("bogus");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CliError);
    if (!(caught instanceof CliError)) throw new Error("expected CliError");
    expect(caught.exitCode).toBe(EXIT.usage);
    expect(caught.code).toBe("UNKNOWN_SCHEMA");
    expect(caught.message).toContain("manifest");
    expect(caught.message).toContain("catalog");
    expect(caught.message).toContain("catalog-entry");
    expect(caught.message).toContain("config");
    expect(caught.message).toContain("managed");
  });
});
