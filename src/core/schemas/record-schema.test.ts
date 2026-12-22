import { toJsonSchema } from "@valibot/to-json-schema";
import { describe, expect, it } from "vite-plus/test";
import { describedFields } from "../../../scripts/docs-schema.ts";
import {
  baseFile,
  BASES_DIR,
  directoryRecordSchema,
  installedTemplateRecordSchema,
  PERSISTENCE_MODES,
  RECORD_FILE,
  RECORD_LOCAL_FILE,
  recordFileFor,
  templateModuleSetupFile,
  templateSetupDir,
  templateSetupFile,
} from "./record-schema.ts";
import { parseData } from "./validate.ts";

const parseV3 =
  (value: unknown, file = RECORD_FILE) =>
  () =>
    parseData(directoryRecordSchema, value, file);

describe("directoryRecordSchema", () => {
  const HASH = "a".repeat(64);
  const COMMIT = "b".repeat(40);
  const rulesyncEntry = {
    template: {
      id: "spec-driven",
      version: "0.1.0",
      source: "git",
      location: "gh:ownctx/catalog/official/rulesync/spec-driven",
      ref: "main",
      commit: COMMIT,
    },
    format: "rulesync",
    mode: "rulesync",
    harnesses: ["claudecode"],
    modules: ["specs"],
    variables: { prefix: "oc" },
    base: HASH,
  };
  const nativeEntry = {
    template: { id: "my-pack", version: "1.0.0", source: "npm", package: "@acme/my-pack" },
    format: "cursor",
    mode: "native",
    harnesses: ["cursor"],
    modules: [],
    variables: {},
    base: HASH,
  };
  const committed = {
    ownctx: "0.2.0",
    rulesync: "50.0.0",
    channel: "repo",
    generated: "ignore",
    templates: {
      "spec-driven": rulesyncEntry,
      "my-pack": nativeEntry,
    },
  };

  it("exposes record paths and persistence helpers", () => {
    expect(PERSISTENCE_MODES).toEqual(["committed", "gitignored"]);
    expect(recordFileFor("committed")).toBe(RECORD_FILE);
    expect(recordFileFor("gitignored")).toBe(RECORD_LOCAL_FILE);
    expect(BASES_DIR).toBe(".ownctx/bases");
    expect(baseFile("spec-driven")).toBe(".ownctx/bases/spec-driven.json");
    expect(templateSetupDir("spec-driven")).toBe(".ownctx/setup/spec-driven");
    expect(templateSetupFile("spec-driven")).toBe(".ownctx/setup/spec-driven/setup.md");
    expect(templateModuleSetupFile("spec-driven", "specs")).toBe(
      ".ownctx/setup/spec-driven/specs.md",
    );
  });

  it("parses mixed rulesync and native templates and allows omitting harnesses in project rulesync+ignore", () => {
    const { harnesses: _h, ...withoutHarnesses } = rulesyncEntry;
    const parsed = parseV3({
      ...committed,
      templates: { "spec-driven": withoutHarnesses, "my-pack": nativeEntry },
    })();
    expect(parsed.ownctx).toBe("0.2.0");
    expect(Object.keys(parsed.templates)).toEqual(["spec-driven", "my-pack"]);
    expect(parsed.templates["spec-driven"]?.harnesses).toBeUndefined();
  });

  it("rejects removed bundled pin source kind and accepts only npm, git, and local", () => {
    expect(
      parseV3({
        ...committed,
        templates: {
          "spec-driven": {
            ...rulesyncEntry,
            template: { id: "spec-driven", version: "0.1.0", source: "bundled" },
          },
        },
      }),
    ).toThrow(/template\.source/u);
    expect(
      parseV3({
        ownctx: "0.2.0",
        templates: {
          "local-kit": {
            ...nativeEntry,
            template: {
              id: "local-kit",
              version: "1.0.0",
              source: "local",
              path: "templates/local-kit",
              tree: COMMIT,
            },
          },
        },
      })().templates["local-kit"]?.template.source,
    ).toBe("local");
  });

  it("refuses legacy records with an unexpected version field or missing templates map", () => {
    expect(
      parseV3({
        ownctx: "0.1.0",
        template: { id: "spec-driven", version: "0.1.0", source: "npm", package: "@acme/x" },
        format: "rulesync",
        answers: { mode: "native", harnesses: ["claudecode"], modules: [], variables: {} },
      }),
    ).toThrow(/templates: missing key/u);
    expect(parseV3({ ...committed, version: 3 })).toThrow(/version/u);
  });

  it("refuses mismatched template map key vs template.id", () => {
    expect(
      parseV3({
        ...committed,
        templates: { "wrong-key": rulesyncEntry },
      }),
    ).toThrow(/expected key "wrong-key" to match template\.id "spec-driven"/u);
  });

  it("enforces channel and generated presence iff any template uses mode rulesync", () => {
    const { channel: _c, ...noChannel } = committed;
    expect(parseV3(noChannel)).toThrow(/expected channel when a template uses mode rulesync/u);

    const { generated: _g, ...noGenerated } = committed;
    expect(parseV3(noGenerated)).toThrow(/expected generated when a template uses mode rulesync/u);

    expect(
      parseV3({
        ownctx: "0.2.0",
        channel: "repo",
        templates: { "my-pack": nativeEntry },
      }),
    ).toThrow(/channel is only valid when a template uses mode rulesync/u);

    expect(
      parseV3({
        ownctx: "0.2.0",
        generated: "commit",
        templates: { "my-pack": nativeEntry },
      }),
    ).toThrow(/generated is only valid when a template uses mode rulesync/u);

    expect(
      parseV3({
        ownctx: "0.2.0",
        templates: { "my-pack": nativeEntry },
      })(),
    ).toMatchObject({ ownctx: "0.2.0", templates: { "my-pack": { mode: "native" } } });
  });

  it("enforces harness counts for native mode, generated: commit, and user scope", () => {
    expect(
      parseV3({
        ownctx: "0.2.0",
        templates: {
          "my-pack": { ...nativeEntry, harnesses: ["cursor", "claudecode"] },
        },
      }),
    ).toThrow(/mode native takes one harness/u);

    const { harnesses: _h, ...noHarnesses } = rulesyncEntry;
    expect(
      parseV3({
        ...committed,
        generated: "commit",
        templates: { "spec-driven": noHarnesses },
      }),
    ).toThrow(/expected at least one harness/u);

    expect(
      parseV3({
        ...committed,
        scope: "user",
        templates: { "spec-driven": noHarnesses },
      }),
    ).toThrow(/expected at least one harness/u);
  });

  it("validates installedTemplateRecordSchema standalone and enforces single harness in native mode", () => {
    expect(parseData(installedTemplateRecordSchema, nativeEntry, RECORD_FILE).mode).toBe("native");
    expect(() =>
      parseData(
        installedTemplateRecordSchema,
        { ...nativeEntry, harnesses: ["cursor", "claudecode"] },
        RECORD_FILE,
      ),
    ).toThrow(/mode native takes one harness/u);
  });

  it("attaches a description to every field for docs generation", () => {
    const fields = describedFields(
      toJsonSchema(directoryRecordSchema, { errorMode: "ignore" }),
      "src/core/schemas/record-schema.ts",
    );
    expect(fields.map((field) => field.path)).toEqual(
      expect.arrayContaining([
        "ownctx",
        "scope",
        "rulesync",
        "channel",
        "generated",
        "templates",
        "templates.<name>.template",
        "templates.<name>.format",
        "templates.<name>.mode",
        "templates.<name>.harnesses",
        "templates.<name>.importTarget",
        "templates.<name>.modules",
        "templates.<name>.variables",
        "templates.<name>.base",
      ]),
    );
  });
});
