// `ownctx docs [topic]` and `ownctx docs schema [manifest|catalog]` in process through the CLI's
// parser: topic index, raw Markdown output, raw JSON Schema output, unified `--json` envelopes,
// and exit 2 on unknown topics or schemas.
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { cli } from "../../test/helpers/in-process.ts";

describe("ownctx docs", () => {
  it("lists all bundled authoring topics and schemas in human and --json formats", async () => {
    await using dir = await createFixture({});

    const human = await cli(dir.path, ["docs"]);
    expect(human.exitCode()).toBe(0);
    expect(human.stdout()).toContain("authoring");
    expect(human.stdout()).toContain("manifest");
    expect(human.stdout()).toContain("catalog-entry");
    expect(human.stdout()).toContain("schema [manifest|catalog|catalog-entry|config|managed]");

    const json = await cli(dir.path, ["docs", "--json"]);
    expect(json.exitCode()).toBe(0);
    expect(json.document()).toMatchObject({
      ok: true,
      command: "docs",
      applied: false,
      changes: [],
      postWriteCommands: [],
      written: [],
      report: {
        topics: expect.arrayContaining([
          expect.objectContaining({ id: "authoring" }),
          expect.objectContaining({ id: "manifest" }),
          expect.objectContaining({ id: "formats" }),
          expect.objectContaining({ id: "catalog" }),
          expect.objectContaining({ id: "first-template" }),
        ]),
        schemas: [
          expect.objectContaining({ id: "manifest" }),
          expect.objectContaining({ id: "catalog" }),
          expect.objectContaining({ id: "catalog-entry" }),
          expect.objectContaining({ id: "config" }),
          expect.objectContaining({ id: "managed" }),
        ],
      },
    });
  });

  it("prints raw Markdown for a topic directly to stdout and wraps it under --json", async () => {
    await using dir = await createFixture({});

    const raw = await cli(dir.path, ["docs", "authoring"]);
    expect(raw.exitCode()).toBe(0);
    expect(raw.stdout()).toMatch(/^# /u);

    const json = await cli(dir.path, ["docs", "authoring", "--json"]);
    expect(json.exitCode()).toBe(0);
    expect(json.document()).toMatchObject({
      ok: true,
      command: "docs",
      report: {
        id: "authoring",
        file: "docs/templates/authoring.md",
        content: expect.stringMatching(/^# /u),
      },
    });
  });

  it("prints raw JSON Schema via `docs schema` (default manifest and catalog) and wraps under --json", async () => {
    await using dir = await createFixture({});

    const manifestRaw = await cli(dir.path, ["docs", "schema"]);
    expect(manifestRaw.exitCode()).toBe(0);
    expect(JSON.parse(manifestRaw.stdout())).toMatchObject({
      $schema: expect.stringContaining("json-schema.org"),
    });

    const catalogJson = await cli(dir.path, ["docs", "schema", "catalog", "--json"]);
    expect(catalogJson.exitCode()).toBe(0);
    expect(catalogJson.document()).toMatchObject({
      ok: true,
      command: "docs schema",
      report: {
        id: "catalog",
        file: "schemas/catalog.json",
        content: expect.stringContaining("$schema"),
      },
    });

    const catalogEntryRaw = await cli(dir.path, ["docs", "schema", "catalog-entry"]);
    expect(catalogEntryRaw.exitCode()).toBe(0);
    expect(JSON.parse(catalogEntryRaw.stdout())).toMatchObject({
      $schema: expect.stringContaining("json-schema.org"),
      additionalProperties: false,
      required: ["source", "description", "categories"],
      properties: expect.objectContaining({
        source: expect.any(Object),
        description: expect.any(Object),
        categories: expect.any(Object),
      }),
    });

    const catalogEntryJson = await cli(dir.path, ["docs", "schema", "catalog-entry", "--json"]);
    expect(catalogEntryJson.exitCode()).toBe(0);
    expect(catalogEntryJson.document()).toMatchObject({
      ok: true,
      command: "docs schema",
      report: {
        id: "catalog-entry",
        file: "schemas/catalog-entry.json",
        content: expect.stringContaining("$schema"),
      },
    });

    const configRaw = await cli(dir.path, ["docs", "schema", "config"]);
    expect(configRaw.exitCode()).toBe(0);
    expect(JSON.parse(configRaw.stdout())).toMatchObject({
      additionalProperties: false,
      properties: expect.objectContaining({
        template: expect.any(Object),
        catalogs: expect.any(Object),
        communityCatalog: expect.any(Object),
        userDir: expect.any(Object),
      }),
    });

    const managedJson = await cli(dir.path, ["docs", "schema", "managed", "--json"]);
    expect(managedJson.exitCode()).toBe(0);
    expect(managedJson.document()).toMatchObject({
      ok: true,
      command: "docs schema",
      report: {
        id: "managed",
        file: "schemas/managed.json",
        content: expect.stringContaining('"policy"'),
      },
    });
  });

  it("exits 2 on unknown topics or schemas", async () => {
    await using dir = await createFixture({});

    await expect(cli(dir.path, ["docs", "nonexistent"])).rejects.toMatchObject({
      code: "UNKNOWN_DOC_TOPIC",
      exitCode: 2,
    });
    await expect(cli(dir.path, ["docs", "schema", "nonexistent"])).rejects.toMatchObject({
      code: "UNKNOWN_SCHEMA",
      exitCode: 2,
    });
  });
});
