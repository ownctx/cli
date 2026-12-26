import { existsSync } from "node:fs";
import { join } from "node:path";
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import { RECORD, RECORD_LOCAL, v3RecordedIn } from "../../test/helpers/record.ts";
import { baseHash, baseOf } from "./schemas/base-schema.ts";
import {
  baseFile,
  type DirectoryRecord,
  RECORD_FILE,
  RECORD_LOCAL_FILE,
  templateModuleSetupFile,
  templateSetupFile,
} from "./schemas/record-schema.ts";
import {
  buildDirectoryRecord,
  findTemplate,
  installedToAnswers,
  listInstalled,
  otherTemplateBases,
  readAllRecords,
  readDirectoryRecord,
  readVerifiedBase,
  removeTemplateMetadata,
  type VerifiedBase,
  writeDirectoryRecord,
  writeTemplateBase,
} from "./record.ts";
import { openTree } from "./tree.ts";

describe("multi-template store (record.json + record.local.json)", () => {
  const committedRecord: DirectoryRecord = {
    ownctx: "0.2.0",
    rulesync: "50.0.0",
    channel: "repo",
    generated: "ignore",
    templates: {
      alpha: {
        template: { id: "alpha", version: "1.0.0", source: "npm", package: "@acme/alpha" },
        format: "rulesync",
        mode: "rulesync",
        harnesses: ["claudecode"],
        modules: ["specs"],
        variables: { prefix: "oc" },
      },
    },
  };
  const localRecord: DirectoryRecord = {
    ownctx: "0.2.0",
    rulesync: "49.0.0",
    channel: "global",
    generated: "ignore",
    templates: {
      beta: {
        template: { id: "beta", version: "0.1.0", source: "npm", package: "@acme/beta" },
        format: "cursor",
        mode: "native",
        harnesses: ["cursor"],
        modules: [],
        variables: {},
      },
      gamma: {
        template: { id: "gamma", version: "0.2.0", source: "npm", package: "@acme/gamma" },
        format: "rulesync",
        mode: "rulesync",
        modules: [],
        variables: {},
      },
    },
  };

  it("writes committed and gitignored records, omits project rulesync+ignore harnesses, and stays idempotent", async () => {
    await using project = await createFixture();
    const tree = await openTree(project.path);
    writeDirectoryRecord(tree, committedRecord, "committed");
    writeDirectoryRecord(tree, localRecord, "gitignored");
    await tree.flush();

    expect(v3RecordedIn(project.path, RECORD).templates["alpha"]?.harnesses).toBeUndefined();
    expect(v3RecordedIn(project.path, RECORD_LOCAL).templates["beta"]?.harnesses).toEqual([
      "cursor",
    ]);

    const reread = await openTree(project.path);
    writeDirectoryRecord(reread, committedRecord, "committed");
    writeDirectoryRecord(reread, localRecord, "gitignored");
    expect(reread.listChanges()).toEqual([]);
  });

  it("readAllRecords merges committed and gitignored records with committed precedence for shared settings", async () => {
    await using project = await createFixture({
      [RECORD_FILE]: JSON.stringify(committedRecord),
      [RECORD_LOCAL_FILE]: JSON.stringify(localRecord),
    });
    const all = readAllRecords(project.path, "0.2.0");
    expect(all.channel).toBe("repo");
    expect(all.generated).toBe("ignore");
    expect(all.rulesync).toBe("50.0.0");
    expect(all.scope).toBe("project");
    expect(all.templates.map((entry) => [entry.id, entry.persistence])).toEqual([
      ["alpha", "committed"],
      ["beta", "gitignored"],
      ["gamma", "gitignored"],
    ]);
    expect(findTemplate(all, "beta")).toMatchObject({ id: "beta", persistence: "gitignored" });
    expect(findTemplate(all, "missing")).toBeNull();
    expect(listInstalled(all, "committed").map((entry) => entry.id)).toEqual(["alpha"]);
    expect(listInstalled(all, "gitignored").map((entry) => entry.id)).toEqual(["beta", "gamma"]);
    expect(listInstalled(all).map((entry) => entry.id)).toEqual(["alpha", "beta", "gamma"]);

    const alphaAnswers = installedToAnswers(all.templates[0]!.record, all);
    expect(alphaAnswers).toEqual({
      mode: "rulesync",
      channel: "repo",
      generated: "ignore",
      harnesses: ["claudecode"],
      modules: ["specs"],
      variables: { prefix: "oc" },
    });
    const betaAnswers = installedToAnswers(all.templates[1]!.record, all);
    expect(betaAnswers).toEqual({
      mode: "native",
      harnesses: ["cursor"],
      modules: [],
      variables: {},
    });
  });

  it("refuses legacy records without templates map and refuses duplicate template ids across record.json and record.local.json", async () => {
    await using legacy = await createFixture({
      [RECORD_FILE]: JSON.stringify({
        ownctx: "0.1.0",
        format: "rulesync",
        template: { id: "spec-driven", version: "0.1.0", source: "npm", package: "@acme/x" },
        answers: { mode: "native", harnesses: ["claudecode"], modules: [], variables: {} },
      }),
    });
    expect(() => readDirectoryRecord(legacy.path, "0.2.0")).toThrow(/templates: missing key/u);

    await using dup = await createFixture({
      [RECORD_FILE]: JSON.stringify(committedRecord),
      [RECORD_LOCAL_FILE]: JSON.stringify({
        ...committedRecord,
        channel: "global",
      }),
    });
    expect(() => readAllRecords(dup.path, "0.2.0")).toThrow(
      /duplicate template "alpha" found in both/u,
    );
  });

  it("warns on newer valid multi-template record and throws NEWER_RECORD on newer invalid record", async () => {
    await using validNewer = await createFixture({
      [RECORD_FILE]: JSON.stringify({ ...committedRecord, ownctx: "0.9.0" }),
    });
    const warnings: string[] = [];
    expect(
      readDirectoryRecord(validNewer.path, "0.2.0", "committed", {
        onWarn: (message) => warnings.push(message),
      })?.ownctx,
    ).toBe("0.9.0");
    expect(warnings[0]).toContain("0.9.0");

    await using invalidNewer = await createFixture({
      [RECORD_FILE]: JSON.stringify({ version: 4, ownctx: "0.9.0" }),
    });
    expect(() => readDirectoryRecord(invalidNewer.path, "0.2.0")).toThrow(
      expect.objectContaining({ code: "NEWER_RECORD" }),
    );
  });
});

describe("writeTemplateBase and readVerifiedBase", () => {
  const baseRecord: DirectoryRecord = {
    ownctx: "0.2.0",
    templates: {
      kit: {
        template: { id: "kit", version: "1.0.0", source: "npm", package: "@acme/kit" },
        format: "cursor",
        mode: "native",
        harnesses: ["cursor"],
        modules: [],
        variables: {},
      },
    },
  };

  it("writes .ownctx/bases/<id>.json, hashes it in the record, and verifies cleanly", async () => {
    await using project = await createFixture();
    const tree = await openTree(project.path);
    writeDirectoryRecord(tree, baseRecord, "committed");
    const files = new Map([
      ["AGENTS.md", "# Agents\n"],
      [".cursor/rules/a.mdc", "rule\n"],
    ]);
    writeTemplateBase(tree, "kit", files, "committed");
    await tree.flush();

    const stored = readDirectoryRecord(project.path, "0.2.0");
    const expectedHash = baseHash(baseOf(files));
    expect(stored?.templates["kit"]?.base).toBe(expectedHash);

    const warnings: string[] = [];
    const verified: VerifiedBase = readVerifiedBase(project.path, "kit", expectedHash, {
      onWarn: (message) => warnings.push(message),
    });
    expect(verified.status).toBe("ok");
    expect(verified.files).toEqual(files);
    expect(warnings).toEqual([]);
  });

  it("warns and falls back to an empty base when .ownctx/bases/<id>.json is missing, invalid, or hash-mismatched", async () => {
    await using missing = await createFixture();
    const missingWarnings: string[] = [];
    const resMissing = readVerifiedBase(missing.path, "kit", "a".repeat(64), {
      onWarn: (message) => missingWarnings.push(message),
    });
    expect(resMissing.status).toBe("missing");
    expect(resMissing.files.size).toBe(0);
    expect(missingWarnings[0]).toContain(".ownctx/bases/kit.json is missing");

    await using invalid = await createFixture({ [baseFile("kit")]: "{ not json" });
    const invalidWarnings: string[] = [];
    const resInvalid = readVerifiedBase(invalid.path, "kit", "a".repeat(64), {
      onWarn: (message) => invalidWarnings.push(message),
    });
    expect(resInvalid.status).toBe("invalid");
    expect(resInvalid.files.size).toBe(0);
    expect(invalidWarnings[0]).toContain(".ownctx/bases/kit.json");

    const original = new Map([["AGENTS.md", "# Original\n"]]);
    await using tampered = await createFixture({
      [baseFile("kit")]: JSON.stringify(baseOf(new Map([["AGENTS.md", "# Tampered\n"]]))),
    });
    const mismatchWarnings: string[] = [];
    const resMismatch = readVerifiedBase(tampered.path, "kit", baseHash(baseOf(original)), {
      onWarn: (message) => mismatchWarnings.push(message),
    });
    expect(resMismatch.status).toBe("mismatch");
    expect(resMismatch.files.size).toBe(0);
    expect(mismatchWarnings[0]).toContain("SHA-256 does not match");
  });
});

describe("buildDirectoryRecord, otherTemplateBases, and removeTemplateMetadata", () => {
  it("buildDirectoryRecord keeps channel/generated only when a rulesync template is present and omits project scope", () => {
    const nativeOnly = buildDirectoryRecord({
      ownctx: "0.2.0",
      scope: "project",
      rulesync: "50.0.0",
      channel: "repo",
      generated: "ignore",
      templates: {
        beta: {
          template: { id: "beta", version: "1.0.0", source: "npm", package: "@acme/beta" },
          format: "cursor",
          mode: "native",
          harnesses: ["cursor"],
          modules: [],
          variables: {},
        },
      },
    });
    expect(nativeOnly.scope).toBeUndefined();
    expect(nativeOnly.channel).toBeUndefined();
    expect(nativeOnly.generated).toBeUndefined();
    expect(nativeOnly.rulesync).toBe("50.0.0");

    const withRulesync = buildDirectoryRecord({
      ownctx: "0.2.0",
      scope: "user",
      channel: "global",
      generated: "ignore",
      templates: {
        alpha: {
          template: { id: "alpha", version: "1.0.0", source: "npm", package: "@acme/alpha" },
          format: "rulesync",
          mode: "rulesync",
          modules: [],
          variables: {},
        },
      },
    });
    expect(withRulesync.scope).toBe("user");
    expect(withRulesync.channel).toBe("global");
    expect(withRulesync.generated).toBe("ignore");
  });

  it("otherTemplateBases returns verified non-empty bases for sibling templates excluding the given id", async () => {
    const alphaBase = baseOf(new Map([["a.md", "# A\n"]]));
    const betaBase = baseOf(new Map([["b.md", "# B\n"]]));
    await using project = await createFixture({
      [RECORD_FILE]: JSON.stringify({
        ownctx: "0.2.0",
        templates: {
          alpha: {
            template: { id: "alpha", version: "1.0.0", source: "npm", package: "@acme/alpha" },
            format: "cursor",
            mode: "native",
            harnesses: ["cursor"],
            modules: [],
            variables: {},
            base: baseHash(alphaBase),
          },
          beta: {
            template: { id: "beta", version: "1.0.0", source: "npm", package: "@acme/beta" },
            format: "cursor",
            mode: "native",
            harnesses: ["cursor"],
            modules: [],
            variables: {},
            base: baseHash(betaBase),
          },
        },
      }),
      [baseFile("alpha")]: JSON.stringify(alphaBase),
      [baseFile("beta")]: JSON.stringify(betaBase),
    });

    const records = readAllRecords(project.path, "0.2.0");
    expect(otherTemplateBases(project.path, records, "alpha")).toEqual([
      new Map([["b.md", "# B\n"]]),
    ]);
    expect(otherTemplateBases(project.path, records, new Set(["alpha", "beta"]))).toEqual([]);
  });

  it("removes one template's entry, base, and setup files while preserving other templates and stripping unused rulesync fields", async () => {
    const both: DirectoryRecord = {
      ownctx: "0.2.0",
      rulesync: "50.0.0",
      channel: "repo",
      generated: "ignore",
      templates: {
        alpha: {
          template: { id: "alpha", version: "1.0.0", source: "npm", package: "@acme/alpha" },
          format: "rulesync",
          mode: "rulesync",
          modules: ["specs"],
          variables: {},
        },
        beta: {
          template: { id: "beta", version: "1.0.0", source: "npm", package: "@acme/beta" },
          format: "cursor",
          mode: "native",
          harnesses: ["cursor"],
          modules: [],
          variables: {},
        },
      },
    };
    await using project = await createFixture({
      [RECORD_FILE]: JSON.stringify(both),
      [baseFile("alpha")]: JSON.stringify(baseOf(new Map([["a.md", "a"]]))),
      [baseFile("beta")]: JSON.stringify(baseOf(new Map([["b.md", "b"]]))),
      [templateSetupFile("alpha")]: "# Setup alpha\n",
      [templateModuleSetupFile("alpha", "specs")]: "# Specs\n",
      [templateSetupFile("beta")]: "# Setup beta\n",
    });

    const tree = await openTree(project.path);
    const removed = removeTemplateMetadata(tree, project.path, "alpha", "committed");
    await tree.flush();

    expect(removed).toEqual([
      baseFile("alpha"),
      templateSetupFile("alpha"),
      templateModuleSetupFile("alpha", "specs"),
    ]);
    const remaining = readDirectoryRecord(project.path, "0.2.0");
    expect(Object.keys(remaining?.templates ?? {})).toEqual(["beta"]);
    expect(remaining?.channel).toBeUndefined();
    expect(remaining?.generated).toBeUndefined();
    expect(existsSync(join(project.path, baseFile("beta")))).toBe(true);
    expect(existsSync(join(project.path, templateSetupFile("beta")))).toBe(true);

    const tree2 = await openTree(project.path);
    const removed2 = removeTemplateMetadata(tree2, project.path, "beta", "committed");
    await tree2.flush();
    expect(removed2).toContain(RECORD_FILE);
    expect(existsSync(join(project.path, RECORD_FILE))).toBe(false);
  });
});
