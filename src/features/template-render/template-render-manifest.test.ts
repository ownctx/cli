// A template's manifest as `readManifest` reads it, plus variable scope, defaults, and pattern checks.
import { createFixture } from "fs-fixture";
import { describe, expect, it } from "vite-plus/test";
import pkg from "../../../package.json" with { type: "json" };
import { FIXTURE_TEMPLATE } from "../../../test/helpers/fixture-template.ts";
import { createTempTemplate } from "../../../test/helpers/temp-template.ts";
import { renderLiquid } from "./template-render-liquid.ts";
import { readManifest } from "./template-render-manifest.ts";
import { checkVariables, defaultOf, renderContextOf } from "./template-render-variables.ts";
import { layoutValues, type OwnctxValues, projectName } from "./template-render-provided.ts";

const files = { "rules/a.md": "a\n" };
const ownctx = (
  modules: readonly string[] = [],
  entries: readonly string[] = [".rulesync"],
): OwnctxValues => ({
  format: "rulesync",
  scope: "project",
  mode: "rulesync",
  rulesync: { channel: "repo" },
  generated: "ignore",
  harnesses: [],
  modules,
  layout: layoutValues("ol", {
    root: "AGENTS.md",
    rule: null,
    skills: ".agents/skills",
    hooks: null,
    entries,
  }),
});
const read = (manifest: Readonly<Record<string, unknown>>) => async () => {
  await using dir = await createTempTemplate(files, manifest);
  return readManifest(dir.path);
};

describe("an invalid manifest", () => {
  for (const [key, entry] of [
    ["source", { source: "../rules/" }],
    ["path", { source: "rules/a.md", path: "rules/../../x.md" }],
  ] as const)
    it(`names a ".." in a file entry's ${key}`, async () => {
      await expect(read({ files: [entry] })).rejects.toThrow(
        new RegExp(`^manifest\\.json: files\\.0\\.${key}: expected a (?:file )?path`, "u"),
      );
    });

  it('refuses "01.0.0" as the template\'s version, which matches the pattern but is no semver', async () => {
    await expect(read({ version: "01.0.0" })).rejects.toThrow(
      "manifest.json: version: expected a semver version such as 1.2.3",
    );
  });

  it("refuses an invalid scope value", async () => {
    await expect(read({ scope: "global" })).rejects.toThrow(/^manifest\.json: scope: /u);
  });

  it("accepts path on folder entries while still refusing folder traversal, file trailing slashes, and merge on folders", async () => {
    const manifest = await read({
      scope: "both",
      files: [
        { source: "rules/", path: ".claude/rules" },
        { source: "skills/", path: "skills/" },
        { source: "root/", path: "" },
      ],
    })();
    expect(manifest.scope).toBe("both");
    expect(manifest.files).toEqual([
      { source: "rules/", path: ".claude/rules" },
      { source: "skills/", path: "skills/" },
      { source: "root/", path: "" },
    ]);

    await expect(read({ files: [{ source: "rules/", path: "../escape" }] })).rejects.toThrow(
      /^manifest\.json: files\.0\.path: expected a path/u,
    );
    await expect(read({ files: [{ source: "rules/a.md", path: "rules/" }] })).rejects.toThrow(
      /^manifest\.json: files\.0\.path: expected a file path/u,
    );
    await expect(read({ files: [{ source: "rules/a.md", path: "" }] })).rejects.toThrow(
      /^manifest\.json: files\.0\.path: expected a file path/u,
    );
    await expect(read({ files: [{ source: "rules/", merge: "json" }] })).rejects.toThrow(
      "manifest.json: files.0.merge: expected merge only on a file entry, not on a folder",
    );
  });
});

describe("a variable's default, an invalid file", () => {
  it("refuses a default on a computed variable", async () => {
    const variables = {
      prefix: { type: "string" },
      x: { type: "string", value: "a", default: "b" },
    };
    await expect(read({ variables })).rejects.toThrow(
      "manifest.json: variables.x: expected no default on a variable with a value",
    );
  });

  it("refuses a default its variable's pattern or choices refuse", async () => {
    const pattern = { prefix: { type: "string", pattern: "^a$", default: "b" } };
    await expect(read({ variables: pattern })).rejects.toThrow(
      "manifest.json: variables.prefix: expected a default the variable's pattern and choices accept",
    );
    const choices = { prefix: { type: "string", choices: ["a"], default: "b" } };
    await expect(read({ variables: choices })).rejects.toThrow(
      "manifest.json: variables.prefix: expected a default the variable's pattern and choices accept",
    );
  });
});

const notesFolder = {
  type: "folder",
  question: "Notes folder — where the notes skill writes",
  default: "notes",
  detect: { paths: ["notes", "docs/notes"], names: "^notes?$" },
  module: "notes",
  description: "The folder of the notes.",
};

describe("a template's variables and modules", () => {
  it("reads a variable's question, default, paths to detect, and the module it belongs to", async () => {
    const manifest = await read({
      modules: { notes: { description: "notes kept per change" } },
      variables: { prefix: { type: "string" }, notesFolder },
    })();
    expect(manifest.modules).toEqual({ notes: { description: "notes kept per change" } });
    expect(manifest.variables["notesFolder"]).toEqual(notesFolder);
  });
});

describe("the scope a template renders with, its modules", () => {
  const manifest = read({
    modules: { notes: {} },
    variables: { prefix: { type: "string" }, notesFolder },
  });
  const variables = { prefix: "ol", notesFolder: "notes" };

  it("holds a module's variable only while that module is installed, and the values ownctx provides always", async () => {
    const declared = await manifest();
    expect(renderContextOf(declared, ownctx([]), variables)).toEqual({
      prefix: "ol",
      ownctx: ownctx([]),
    });
    expect(renderContextOf(declared, ownctx(["notes"]), variables)).toEqual({
      ...variables,
      ownctx: ownctx(["notes"]),
    });
  });

  it("refuses a module the manifest does not declare", async () => {
    const declared = await manifest();
    expect(() => renderContextOf(declared, ownctx(["ci"]), variables)).toThrow(
      "manifest.json (the answers): modules.0: expected one of notes",
    );
  });
});

// Template variables asked, universal
// answers stay in the CLI: each value of a template variable, from a flag, a question, the detection, or
// the record, is checked here.
const valuesManifest = read({
  variables: {
    prefix: { type: "string" },
    notesFolder: { type: "folder", default: "notes" },
    title: { type: "string" },
    tags: { type: "list" },
  },
});
const scope = async (variables: Readonly<Record<string, unknown>>) => {
  const declared = await valuesManifest();
  return () => renderContextOf(declared, ownctx(), { prefix: "ol", ...variables });
};
const valid = { notesFolder: "docs/notes", title: "Notes", tags: ["a"] };

describe("the scope a template renders with, its variables' values", () => {
  it("refuses a variable the manifest does not declare, and the object ownctx provides", async () => {
    expect(await scope({ ...valid, noteFolder: "x" })).toThrow(
      "manifest.json (the answers): variables.noteFolder: unknown key",
    );
    expect(await scope({ ...valid, ownctx: "other" })).toThrow(
      "manifest.json (the answers): variables.ownctx: unknown key",
    );
  });

  it("applies VALUE_FLOOR to string and list values and FOLDER to folder values", async () => {
    expect(await scope({ ...valid, title: "a\nb" })).toThrow(
      "manifest.json (the answers): variables.title: expected one line",
    );
    expect(await scope({ ...valid, tags: ["a", "b\nc"] })).toThrow(
      "manifest.json (the answers): variables.tags.1: expected one line",
    );
    expect(await scope({ ...valid, notesFolder: "../x" })).toThrow(
      "manifest.json (the answers): variables.notesFolder: expected a relative folder inside the project",
    );
    expect((await scope({ ...valid, notesFolder: "docs/notes" }))()).toEqual({
      prefix: "ol",
      ...valid,
      ownctx: ownctx(),
    });
  });
});

describe("the scope a template renders with, its computed values", () => {
  const typed = read({
    modules: { ci: {} },
    variables: {
      prefix: { type: "string" },
      hasCi: { type: "boolean", value: 'ownctx.modules contains "ci"' },
      entries: { type: "list", value: "ownctx.layout.contextEntries | concat: ownctx.modules" },
      shown: { type: "string", value: "{% if hasCi %}CI{% else %}none{% endif %}" },
    },
  });
  const scopeWith = async (modules: readonly string[]) =>
    renderContextOf(await typed(), ownctx(modules), { prefix: "ol" });

  it("evaluates a boolean and a list as their type, so a file's if holds only where the expression is true", async () => {
    const off = await scopeWith([]);
    expect(off).toMatchObject({
      hasCi: false,
      entries: [".rulesync"],
      shown: "none",
    });
    expect(renderLiquid("{% if hasCi %}y{% endif %}", off, "a.md")).toBe("");
    const on = await scopeWith(["ci"]);
    expect(on).toMatchObject({ hasCi: true, shown: "CI" });
    expect(renderLiquid("{% if hasCi %}y{% endif %}", on, "a.md")).toBe("y");
  });

  it("refuses a value that does not evaluate to its type, naming the variable", async () => {
    const manifest = await read({
      variables: { prefix: { type: "string" }, flag: { type: "boolean", value: "prefix" } },
    })();
    expect(() => renderContextOf(manifest, ownctx(), { prefix: "ol" })).toThrow(
      "manifest.json (the computed values): flag: expected an expression that evaluates to a boolean",
    );
  });
});

describe("an invalid manifest, the variables and modules", () => {
  it("names a variable whose module the manifest does not declare", async () => {
    const variables = { prefix: { type: "string" }, notesFolder };
    await expect(read({ modules: { ci: {} }, variables })).rejects.toThrow(
      "manifest.json: variables.notesFolder.module: expected a module the manifest declares (ci)",
    );
  });

  it("refuses a variable named ownctx, the object of the values ownctx provides", async () => {
    const variables = { prefix: { type: "string" }, ownctx: { type: "string" } };
    await expect(read({ variables })).rejects.toThrow(
      "manifest.json: variables.ownctx: expected no variable named ownctx: ownctx provides its values under it",
    );
    const own = { prefix: { type: "string" }, modules: { type: "list" }, tools: { type: "list" } };
    await expect(read({ variables: own })()).resolves.toBeDefined();
  });

  it("refuses a newer template on its ownctx range, not on a key this version does not know, guiding upgrade alongside npx", async () => {
    await expect(read({ ownctx: ">=99.0.0", colour: "blue" })()).rejects.toMatchObject({
      code: "CLI_RANGE",
      message: `manifest.json: ownctx: the template fixture renders with ownctx >=99.0.0; this is ownctx ${pkg.version}: upgrade your global or local ownctx install, or run the command with npx ownctx@99.0.0`,
    });
  });

  it("refuses an invalid ownctx range when declared instead of skipping it", async () => {
    await expect(read({ ownctx: "not-a-range" })()).rejects.toThrow(
      "manifest.json: ownctx: expected a semver range",
    );
    await expect(read({ ownctx: "" })()).rejects.toThrow(
      "manifest.json: ownctx: expected a semver range",
    );
  });

  it.each(["rulesync", "orca"])(
    "reads a minimal 3-key manifest in %j format without ownctx, variables, or files",
    async (format) => {
      await using dir = await createFixture({
        "manifest.json": JSON.stringify({ id: "minimal", version: "1.0.0", format }),
        files: { "a.md": "a\n" },
      });
      const manifest = readManifest(dir.path);
      expect(manifest).toEqual({
        id: "minimal",
        version: "1.0.0",
        format,
        scope: "project",
        modules: {},
        variables: {},
        files: [{ source: "" }],
      });
      expect(manifest.ownctx).toBeUndefined();
    },
  );
});

const PREFIX_DEFAULT =
  '{% if ownctx.project.name != "" %}{{ ownctx.project.name }}{% else %}agent{% endif %}';

describe("a variable's default that reads the project folder's name", () => {
  it("renders with the name normalized, and with the template's fallback where nothing of it remains", () => {
    const prefix = { type: "string", default: PREFIX_DEFAULT } as const;
    expect(defaultOf("prefix", prefix, projectName("/work/My Project 2"))).toBe("my-project-2");
    expect(defaultOf("prefix", prefix, projectName("/work/a-very-long-project-folder-name"))).toBe(
      "a-very-long-project",
    );
    expect(defaultOf("prefix", prefix, projectName("/work/2024"))).toBe("agent");
  });

  it("refuses a default that reads another value, naming the variable", () => {
    const prefix = { type: "string", default: "{{ ownctx.mode }}" } as const;
    expect(() => defaultOf("prefix", prefix, "x")).toThrow(
      "manifest.json: variables.prefix.default: undefined variable: ownctx.mode",
    );
  });
});

describe("the fixture template's prefix", () => {
  it("refuses a prefix its pattern refuses with the pattern's message, at 21 characters too", () => {
    const manifest = readManifest(FIXTURE_TEMPLATE);
    const withPrefix = (prefix: string) => () =>
      checkVariables(manifest, [], { prefix, changesFolder: "changes" });
    const message =
      "manifest.json (the answers): variables.prefix: expected lowercase letters, digits, and single hyphens, starting with a letter, at most 20 characters";
    expect(withPrefix("Bad!")).toThrow(message);
    expect(withPrefix("a".repeat(21))).toThrow(message);
    expect(withPrefix("a".repeat(20))).not.toThrow();
  });
});

describe("a template with no declared modules", () => {
  it("prints none in the refusal when an undeclared module is passed to renderContextOf", () => {
    const manifest = readManifest(FIXTURE_TEMPLATE);
    const empty = { ...manifest, modules: {} };
    expect(() =>
      renderContextOf(empty, ownctx(["ci"]), { prefix: "ol", changesFolder: "changes" }),
    ).toThrow("manifest.json (the answers): modules.0: expected one of none");
  });
});
