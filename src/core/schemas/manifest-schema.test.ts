// A template's manifest against its schema: format, rulesync range, declarative merge, variables, and setup.
import * as v from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { EXIT } from "../exit.ts";
import { invalidHarness, isRulesyncTarget } from "../harnesses.ts";
import { mergeShape } from "./file-entry-schema.ts";
import { formatSchema } from "./format-schema.ts";
import { manifestSchema } from "./manifest-schema.ts";
import { parseData } from "./schema-validate.ts";
import { FOLDER, VALUE_FLOOR } from "./variable-schema.ts";

const manifest = {
  id: "fixture",
  version: "1.0.0",
  ownctx: ">=0.0.0",
  format: "rulesync",
  variables: {},
  files: [{ source: "" }],
};
const parse = (value: unknown) => () => parseData(manifestSchema, value, "manifest.json");
const withVariable = (variable: Readonly<Record<string, unknown>>) => ({
  ...manifest,
  variables: { notes: variable },
});
const head = (value: unknown) => () => parseData(formatSchema, value, "manifest.json");
const floored = (value: string) => () =>
  parseData(v.object({ title: VALUE_FLOOR }), { title: value }, "manifest.json").title;
const parseFolder = (value: string) => () =>
  parseData(v.object({ dir: v.pipe(v.string(), FOLDER) }), { dir: value }, "manifest.json").dir;
const parseSetup = (setup: unknown) => parse({ ...manifest, setup });

describe("the format a manifest declares", () => {
  it.each(["rulesync", "claudecode", "codexcli", "antigravity-cli", "cursor", "orca", "windsurf"])(
    "accepts canonical and unlisted lowercase format %j",
    (format) => {
      expect(head({ ...manifest, format })()).toMatchObject({ format });
      expect(parse({ ...manifest, format })()).toMatchObject({ format });
    },
  );

  it.each([
    ["no format", Object.fromEntries(Object.entries(manifest).filter(([key]) => key !== "format"))],
    ["a rulesync-prefixed format", { ...manifest, format: "rulesync:cursor" }],
    ["an uppercase format", { ...manifest, format: "ClaudeCode" }],
    ["a non-string format", { ...manifest, format: 42 }],
  ])("refuses %s in formatSchema", (_, value) => {
    expect(head(value)).toThrow(
      "manifest.json: format: expected a template format: rulesync, or a lowercase harness id",
    );
  });

  it.each(["rulesync:cursor", "ClaudeCode", ""])(
    "refuses invalid format %j in manifestSchema",
    (format) => {
      expect(parse({ ...manifest, format })).toThrow(
        "manifest.json: format: expected a template format: rulesync, or a lowercase harness id",
      );
    },
  );

  it("refuses a missing format in manifestSchema", () => {
    const withoutFormat = Object.fromEntries(
      Object.entries(manifest).filter(([key]) => key !== "format"),
    );
    expect(parse(withoutFormat)).toThrow("manifest.json: format: missing key");
  });
});

describe("a minimal manifest omitting optional keys", () => {
  it.each(["rulesync", "orca"])(
    "accepts only id, version, and format for %j, defaulting scope, variables, and files",
    (format) => {
      const parsed = parse({ id: "minimal", version: "1.0.0", format })();
      expect(parsed).toEqual({
        id: "minimal",
        version: "1.0.0",
        format,
        scope: "project",
        modules: {},
        variables: {},
        files: [{ source: "" }],
      });
      expect(parsed.ownctx).toBeUndefined();
    },
  );

  it.each(["id", "version", "format"] as const)("still requires %s", (missing) => {
    const minimal = { id: "minimal", version: "1.0.0", format: "orca" };
    const without = Object.fromEntries(Object.entries(minimal).filter(([key]) => key !== missing));
    expect(parse(without)).toThrow(`manifest.json: ${missing}: missing key`);
  });

  it.each(["not-a-range", "", "   "])("refuses invalid ownctx range %j when present", (ownctx) => {
    expect(parse({ id: "minimal", version: "1.0.0", format: "orca", ownctx })).toThrow(
      "manifest.json: ownctx: expected a semver range",
    );
  });
});

describe("canonical harness helpers", () => {
  it("distinguishes canonical Rulesync targets from rulesync format, legacy IDs, and unlisted harnesses", () => {
    expect(isRulesyncTarget("claudecode")).toBe(true);
    expect(isRulesyncTarget("codexcli")).toBe(true);
    expect(isRulesyncTarget("antigravity-cli")).toBe(true);
    expect(isRulesyncTarget("cursor")).toBe(true);
    expect(isRulesyncTarget("rulesync")).toBe(false);
    expect(isRulesyncTarget("claude-code")).toBe(false);
    expect(isRulesyncTarget("rulesync:cursor")).toBe(false);
    expect(isRulesyncTarget("orca")).toBe(false);
  });

  it("builds INVALID_HARNESS errors with usage or failure exit codes", () => {
    const usage = invalidHarness(["rulesync:cursor", "Bad"], "usage");
    expect(usage).toMatchObject({ code: "INVALID_HARNESS", exitCode: EXIT.usage });
    expect(usage.message).toContain("rulesync:cursor, Bad");

    const failure = invalidHarness(["Bad"]);
    expect(failure).toMatchObject({ code: "INVALID_HARNESS", exitCode: EXIT.failure });
  });
});

describe("a manifest's optional rulesync range", () => {
  it.each([">=45.0.0", "^48.0.0", ">=45.0.0 <51.0.0"])("accepts semver range %j", (rulesync) => {
    expect(parse({ ...manifest, rulesync })()).toMatchObject({ rulesync });
  });

  it.each(["not-a-range", "", "   "])("refuses invalid range %j", (rulesync) => {
    expect(parse({ ...manifest, rulesync })).toThrow(
      "manifest.json: rulesync: expected a semver range",
    );
  });
});

describe("a variable of type folder", () => {
  it("accepts a folder inside the project as its default", () => {
    expect(parse(withVariable({ type: "folder", default: "docs/adr" }))()).toMatchObject({
      variables: { notes: { type: "folder", default: "docs/adr" } },
    });
  });

  it("refuses a default outside the project", () => {
    expect(parse(withVariable({ type: "folder", default: "../x" }))).toThrow(
      "manifest.json: variables.notes: expected a default the variable's type accepts",
    );
  });

  // A folder ownctx keeps for itself
  it.each([".ownctx", ".OwnCtx/runs", ".git", ".rulesync/x"])("refuses %s as a default", (path) => {
    expect(parse(withVariable({ type: "folder", default: path }))).toThrow(
      "manifest.json: variables.notes: expected a default the variable's type accepts",
    );
  });

  it("refuses the old key format: folder", () => {
    expect(parse(withVariable({ type: "string", format: "folder" }))).toThrow(
      "manifest.json: variables.notes.format: unknown key",
    );
  });
});

describe("a file entry", () => {
  it("accepts an entry combining a declared module and a when expression", () => {
    const files = [{ source: "", module: "ci", when: "ownctx.mode == 'native'" }];
    expect(parse({ ...manifest, modules: { ci: {} }, files })()).toMatchObject({ files });
  });

  it("accepts declarative merge: 'json' and normalizes it to a top-level keyed shape", () => {
    const files = [{ source: ".mcp.json", merge: "json" as const }];
    const parsed = parse({ ...manifest, format: "claudecode", files })();
    expect(parsed.files[0]?.merge).toBe("json");
    expect(mergeShape("json")).toEqual({ "*": "keyed" });
  });

  it("accepts a 2-level Shape object in merge and preserves it in mergeShape", () => {
    const shape = {
      hooks: { "*": "items" as const },
      permissions: { "*": "items" as const },
      "*": "keyed" as const,
    };
    const files = [{ source: ".claude/settings.json", merge: shape }];
    const parsed = parse({ ...manifest, format: "claudecode", files })();
    expect(parsed.files[0]?.merge).toEqual(shape);
    expect(mergeShape(shape)).toEqual(shape);
  });

  it.each(["", "rules/"])("refuses merge on folder entry %j", (source) => {
    expect(parse({ ...manifest, files: [{ source, merge: "json" }] })).toThrow(
      "manifest.json: files.0.merge: expected merge only on a file entry, not on a folder",
    );
  });

  it.each([
    ["an unsupported merge string", "toml"],
    ["a 3-level nested shape", { hooks: { Stop: { nested: "items" } } }],
    ["an invalid JSON key", { "hooks.Stop": "items" }],
  ])("refuses invalid merge value (%s)", (_, merge) => {
    expect(parse({ ...manifest, files: [{ source: "settings.json", merge }] })).toThrow(
      /^manifest\.json: files\.0\.merge/u,
    );
  });
});

describe("a variable's pattern and computed question", () => {
  it("refuses question on a computed variable", () => {
    const variables = { prefix: { type: "string", value: "a", question: "Prefix?" } };
    expect(parse({ ...manifest, variables })).toThrow(
      "manifest.json: variables.prefix: expected no question on a variable with a value",
    );
  });

  it("refuses an invalid regular expression in pattern, with or without a default", () => {
    expect(parse(withVariable({ type: "string", pattern: "[unclosed" }))).toThrow(
      "manifest.json: variables.notes.pattern: expected a valid regular expression",
    );
    expect(parse(withVariable({ type: "string", pattern: "[unclosed", default: "a" }))).toThrow(
      "manifest.json: variables.notes.pattern: expected a valid regular expression",
    );
  });
});

describe("VALUE_FLOOR and FOLDER checks", () => {
  it("refuses line breaks and values over 200 characters in VALUE_FLOOR", () => {
    expect(floored("a\nb")).toThrow("manifest.json: title: expected one line");
    expect(floored("a\rb")).toThrow("manifest.json: title: expected one line");
    expect(floored("x".repeat(201))).toThrow(
      "manifest.json: title: expected at most 200 characters",
    );
  });

  it.each(["docs/notes", "my notes/sub", "@org/notes", "café/日本語", "-drafts", "docs/-old"])(
    "accepts relative folder %j",
    (value) => {
      expect(parseFolder(value)()).toBe(value);
    },
  );

  it.each(["../x", "a/../b", ".", ".git", ".git/x", ".GIT/x", ".rulesync", ".ownctx/x", "a/"])(
    "refuses traversal or protected folder %j",
    (value) => {
      expect(parseFolder(value)).toThrow(
        "manifest.json: dir: expected a relative folder inside the project",
      );
    },
  );
});

describe("a manifest's optional setup field", () => {
  it.each(["setup.md", "prompts/setup.md"])("accepts relative path %j", (setup) => {
    expect(parseSetup(setup)()).toMatchObject({ setup });
  });

  it.each(["", "../setup.md", "a/../setup.md", "./setup.md", "/setup.md", "setup.md/", "a\\b.md"])(
    "refuses invalid path %j",
    (setup) => {
      expect(parseSetup(setup)).toThrow("manifest.json: setup: expected a relative file path");
    },
  );

  it.each(["setup/hooks.md", "hooks.md"])(
    "accepts relative path %j on modules.<name>.setup",
    (setup) => {
      expect(
        parse({ ...manifest, modules: { hooks: { description: "Hooks", setup } } })(),
      ).toMatchObject({ modules: { hooks: { description: "Hooks", setup } } });
    },
  );

  it.each(["", "../setup.md", "a/../setup.md", "./setup.md", "/setup.md", "setup/", "a\\b.md"])(
    "refuses invalid path %j on modules.<name>.setup",
    (setup) => {
      expect(parse({ ...manifest, modules: { hooks: { setup } } })).toThrow(
        "manifest.json: modules.hooks.setup: expected a relative file path",
      );
    },
  );
});
