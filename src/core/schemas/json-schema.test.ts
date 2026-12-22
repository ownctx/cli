import { describe, expect, it } from "vite-plus/test";
import { jsonSchemas } from "./json-schema.ts";

describe("JSON Schemas for editor completion", () => {
  const schemas = jsonSchemas();

  it("emits manifest, catalog, catalog-entry, config, and managed schemas without adapter", () => {
    expect(Object.keys(schemas)).toEqual([
      "manifest",
      "catalog",
      "catalog-entry",
      "config",
      "managed",
    ]);
  });

  for (const [name, schema] of Object.entries(schemas))
    it(`schemas/${name}.json is generated from the schema the CLI validates with`, async () => {
      await expect(`${JSON.stringify(schema, null, 2)}\n`).toMatchFileSnapshot(
        `../../../schemas/${name}.json`,
      );
    });

  it("generates manifest schema with required id/version/format and defaults for optional variables/files", () => {
    expect(schemas["manifest"]).toMatchObject({
      required: ["id", "version", "format"],
      properties: {
        ownctx: {
          type: "string",
          description: expect.stringContaining("Optional"),
        },
        variables: {
          default: {},
          description: expect.any(String),
        },
        files: {
          default: [{ source: "" }],
          description: expect.any(String),
        },
      },
    });
  });

  it("generates manifest schema with KNOWN_FORMATS + lowercase pattern and 2-level merge", () => {
    expect(schemas["manifest"]).toMatchObject({
      properties: {
        format: {
          anyOf: [
            {
              type: "string",
              enum: expect.arrayContaining([
                "rulesync",
                "claudecode",
                "codexcli",
                "antigravity-cli",
                "cursor",
              ]),
            },
            { type: "string", pattern: "^[a-z][a-z0-9-]*$" },
          ],
        },
        rulesync: { type: "string" },
        files: {
          items: {
            properties: {
              merge: {
                anyOf: [
                  { const: "json" },
                  {
                    type: "object",
                    additionalProperties: {
                      anyOf: [
                        { type: "string", enum: ["keyed", "items"] },
                        {
                          type: "object",
                          additionalProperties: { type: "string", enum: ["keyed", "items"] },
                        },
                      ],
                    },
                  },
                ],
              },
            },
          },
        },
      },
    });
  });

  it("generates strict config schema and managed schema with defaults and policy.{official,community}Catalog: false", () => {
    expect(schemas["config"]).toMatchObject({
      type: "object",
      additionalProperties: false,
      properties: {
        template: { type: "string", description: expect.any(String) },
        catalogs: { type: "array", description: expect.any(String) },
        officialCatalog: { type: "boolean", description: expect.any(String) },
        communityCatalog: { type: "boolean", description: expect.any(String) },
        userDir: { type: "string", description: expect.any(String) },
      },
    });
    expect(schemas["managed"]).toMatchObject({
      type: "object",
      properties: {
        defaults: {
          type: "object",
          description: expect.any(String),
          properties: {
            template: { type: "string", description: expect.any(String) },
            officialCatalog: { type: "boolean", description: expect.any(String) },
            persistence: { type: "string", enum: ["committed", "gitignored"] },
          },
        },
        policy: {
          type: "object",
          description: expect.any(String),
          properties: {
            officialCatalog: { const: false, description: expect.any(String) },
            communityCatalog: { const: false, description: expect.any(String) },
            allowedScopes: { type: "array", description: expect.any(String) },
          },
        },
      },
    });
  });
});
