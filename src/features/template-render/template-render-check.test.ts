// Pre-render Liquid check: syntax and undefined globals across files, paths, conditions,
// computed values, defaults, and partials/layouts.
// cspell:ignore forloop endunless -- Liquid's own names: a loop variable and the closing tag of unless.
import { describe, expect, it } from "vite-plus/test";
import { manifestSchema } from "../../core/schemas/manifest-schema.ts";
import { parseData } from "../../core/schemas/schema-validate.ts";
import { checkTemplateFixture } from "../../../test/helpers/template-check.ts";
import { hasCompatibleMerge } from "./template-render-check-collisions.ts";
import {
  type CheckSeverity,
  collectTemplateIssues,
  type TemplateDiagnostic,
} from "./template-render-check.ts";

describe("an undeclared variable", () => {
  it("is refused in a branch no answer takes, naming the file, the line, and the name", () => {
    expect(
      checkTemplateFixture({ "rules/a.md": "a\n{% if false %}\n{{ nope }}{% endif %}\n" }),
    ).toThrow("files/rules/a.md: undefined variable: nope, line:3, col:4");
  });

  it("is refused in a file's path, a manifest condition, and a computed value", () => {
    expect(checkTemplateFixture({ "rules/{{ slug }}.md": "a\n" })).toThrow(
      "files/rules/{{ slug }}.md (path): undefined variable: slug, line:1, col:10",
    );
    const files = [{ source: "", when: 'ownctx.mode == "native" and nope' }];
    expect(checkTemplateFixture({ "rules/a.md": "a\n" }, { over: { files } })).toThrow(
      "manifest.json: files.0.when: undefined variable: nope, line:1, col:29",
    );
    const variables = {
      prefix: { type: "string" },
      title: { type: "string", value: "{{ prefix }}-{{ nope }}" },
      shown: { type: "boolean", value: "nope != blank" },
    };
    const computed = checkTemplateFixture({ "rules/a.md": "a\n" }, { over: { variables } });
    expect(computed).toThrow(
      "manifest.json: variables.title.value: undefined variable: nope, line:1, col:17",
    );
    expect(computed).toThrow(
      "manifest.json: variables.shown.value: undefined variable: nope, line:1, col:1",
    );
  });

  it("passes the declared variables, the values ownctx provides, and a loop's own names", () => {
    expect(
      checkTemplateFixture({
        "rules/a.md":
          "{{ prefix }}{% for m in ownctx.modules %}{{ m }}{{ forloop.index }}{% endfor %}{% for h in ownctx.harnesses %}{{ h.id }}{% endfor %}{{ ownctx.layout.rootFile }}{{ ownctx.rulesync.channel }}\n",
      }),
    ).not.toThrow();
  });

  // ownctx is the one name a template reads undeclared
  it("is refused under ownctx where ownctx provides no such value, including dropped ownctx.rulesync.major", () => {
    expect(
      checkTemplateFixture({
        "rules/a.md": "{{ ownctx.layout.nope }}\n{{ ownctx.tools }}\n{{ ownctx.rulesync.major }}\n",
      }),
    ).toThrow(
      "files/rules/a.md: undefined variable: ownctx.layout.nope, line:1, col:4\nfiles/rules/a.md: undefined variable: ownctx.tools, line:2, col:4\nfiles/rules/a.md: undefined variable: ownctx.rulesync.major, line:3, col:4",
    );
  });
});

describe("native-format ownctx.layout refusal", () => {
  it("refuses ownctx.layout.* in native-format templates across files, when, computed values, and setup", () => {
    expect(
      checkTemplateFixture(
        { "SOUL.md": "Root: {{ ownctx.layout.rootFile }}\n" },
        { over: { format: "orca" } },
      ),
    ).toThrow("files/SOUL.md: undefined variable: ownctx.layout, line:1, col:10");

    expect(
      checkTemplateFixture(
        { "CLAUDE.md": "ok\n" },
        {
          over: {
            format: "claudecode",
            files: [{ source: "", when: 'ownctx.layout.hooksPath != ""' }],
          },
        },
      ),
    ).toThrow("manifest.json: files.0.when: undefined variable: ownctx.layout, line:1, col:1");

    expect(
      checkTemplateFixture(
        { "CLAUDE.md": "ok\n" },
        {
          over: {
            format: "claudecode",
            variables: {
              prefix: { type: "string" },
              root: { type: "string", value: "{{ ownctx.layout.rootFile }}" },
            },
          },
        },
      ),
    ).toThrow(
      "manifest.json: variables.root.value: undefined variable: ownctx.layout, line:1, col:4",
    );

    expect(
      checkTemplateFixture(
        { "SOUL.md": "ok\n" },
        {
          over: { format: "orca", setup: "setup.md" },
          setup: "Skills: {{ ownctx.layout.skillsFolder }}\n",
        },
      ),
    ).toThrow("setup.md: undefined variable: ownctx.layout, line:1, col:12");
  });

  it("passes non-layout ownctx values including ownctx.scope in native-format templates", () => {
    expect(
      checkTemplateFixture(
        {
          "openclaw.json":
            '{"format":"{{ ownctx.format }}","scope":"{{ ownctx.scope }}","mode":"{{ ownctx.mode }}","prefix":"{{ prefix }}"}\n',
        },
        {
          over: {
            format: "openclaw",
            scope: "both",
            setup: "setup.md",
            modules: { hooks: { setup: "setup/hooks.md" } },
            variables: {
              prefix: { type: "string" },
              isUser: { type: "boolean", value: 'ownctx.scope == "user"' },
            },
            files: [{ source: "", when: 'ownctx.scope == "project" or ownctx.scope == "user"' }],
          },
          setup: "RenderContext: {{ ownctx.scope }}\n",
          moduleSetups: { hooks: "Module scope: {{ ownctx.scope }}\n" },
        },
      ),
    ).not.toThrow();
  });

  it("refuses ownctx.scope in a variable's default where only ownctx.project.name is available", () => {
    const variables = {
      prefix: { type: "string", default: "{{ ownctx.scope }}" },
    };
    expect(checkTemplateFixture({ "rules/a.md": "a\n" }, { over: { variables } })).toThrow(
      "manifest.json: variables.prefix.default: undefined variable: ownctx.scope, line:1, col:4",
    );
  });
});

// A default renders before the answers,
// with ownctx.project.name its one value.
describe("a variable's Liquid default", () => {
  it("is refused in a default beyond ownctx.project.name, naming the default", () => {
    const variables = {
      title: { type: "string" },
      prefix: { type: "string", default: "{{ ownctx.mode }}-{{ title }}-{{ nope }}" },
      folder: { type: "folder", default: "{{ ownctx.project.nam }}" },
    };
    const defaults = checkTemplateFixture({ "rules/a.md": "a\n" }, { over: { variables } });
    const reads = ["ownctx.mode, line:1, col:4", "title, line:1, col:22", "nope, line:1, col:34"];
    for (const read of reads)
      expect(defaults).toThrow(
        `manifest.json: variables.prefix.default: undefined variable: ${read}`,
      );
    expect(defaults).toThrow(
      "manifest.json: variables.folder.default: undefined variable: ownctx.project.nam, line:1, col:4",
    );
    const named = { prefix: { type: "string", default: "{{ ownctx.project.name }}" } };
    expect(
      checkTemplateFixture({ "rules/a.md": "a\n" }, { over: { variables: named } }),
    ).not.toThrow();
  });
});

describe("standard Liquid without over-engineered static restrictions", () => {
  const manifest = {
    modules: { notes: {} },
    variables: {
      prefix: { type: "string" },
      size: { type: "string", choices: ["small", "large"] },
      notesFolder: { type: "string", default: "notes", module: "notes" },
      partName: { type: "string" },
    },
    files: [{ source: "", when: 'ownctx.mode == "native" or ownctx.modules contains "notes"' }],
  };

  it("accepts or, unless, include, dynamic render/layout, choice comparisons, and module variables", () => {
    const body = [
      '{% if ownctx.modules contains "notes" or ownctx.mode == "other" %}{{ notesFolder }}{% endif %}',
      '{% unless size == "huge" %}{{ prefix }}{% endunless %}',
      '{% include "partials/note.md" %}',
      "{% render partName %}",
      "{% layout partName %}{% block body %}hi{% endblock %}",
    ].join("\n");
    expect(
      checkTemplateFixture(
        { "rules/a.md": `${body}\n` },
        { over: manifest, parts: { "partials/note.md": "{{ who }}" } },
      ),
    ).not.toThrow();
  });

  it("still refuses invalid Liquid syntax in files and parts, naming the source", () => {
    expect(checkTemplateFixture({ "rules/a.md": "{% if prefix %}unclosed\n" })).toThrow(
      /^files\/rules\/a\.md: /u,
    );
    expect(
      checkTemplateFixture(
        { "rules/a.md": "ok\n" },
        { parts: { "partials/bad.md": "{% if x %}unclosed\n" } },
      ),
    ).toThrow(/^partials\/bad\.md: /u);
  });
});

describe("pure-Liquid front matter", () => {
  it("checks Liquid directly across front matter and body with exact file line numbers", () => {
    const valid =
      '---\ndescription: "{% if ownctx.mode == "native" %}{{ prefix }}{% endif %}"\n---\nbody\n';
    expect(checkTemplateFixture({ "rules/a.md": valid })).not.toThrow();

    const badFront = '---\ndescription: "{{ nope }}"\n---\nbody\n';
    expect(checkTemplateFixture({ "rules/a.md": badFront })).toThrow(
      "files/rules/a.md: undefined variable: nope, line:2, col:18",
    );

    const badBody = '---\ndescription: "a"\n---\nok\n{{ nope }}\n';
    expect(checkTemplateFixture({ "rules/a.md": badBody })).toThrow(
      "files/rules/a.md: undefined variable: nope, line:5, col:4",
    );
  });
});

describe("a manifest's setup prompt", () => {
  it("refuses a declared setup file that does not exist", () => {
    expect(checkTemplateFixture({ "rules/a.md": "ok\n" }, { over: { setup: "setup.md" } })).toThrow(
      "manifest.json: setup: file not found: setup.md",
    );
  });

  it("refuses an undeclared variable and invalid syntax in the setup prompt", () => {
    expect(
      checkTemplateFixture(
        { "rules/a.md": "ok\n" },
        { over: { setup: "setup.md" }, setup: "Use {{ prefix }}\n{{ nope }}\n" },
      ),
    ).toThrow("setup.md: undefined variable: nope, line:2, col:4");
    expect(
      checkTemplateFixture(
        { "rules/a.md": "ok\n" },
        { over: { setup: "setup.md" }, setup: "{% if prefix %}unclosed\n" },
      ),
    ).toThrow(/^setup\.md: /u);
  });

  it("passes declared variables and ownctx values in the setup prompt", () => {
    expect(
      checkTemplateFixture(
        { "rules/a.md": "ok\n" },
        { over: { setup: "setup.md" }, setup: "Run {{ prefix }} in {{ ownctx.mode }}\n" },
      ),
    ).not.toThrow();
  });

  it("refuses a missing, syntactically invalid, undeclared-variable, or native ownctx.layout module setup prompt", () => {
    const withModuleSetup = { modules: { hooks: { setup: "setup/hooks.md" } } };
    expect(checkTemplateFixture({ "rules/a.md": "ok\n" }, { over: withModuleSetup })).toThrow(
      "manifest.json: modules.hooks.setup: file not found: setup/hooks.md",
    );
    expect(
      checkTemplateFixture(
        { "rules/a.md": "ok\n" },
        { over: withModuleSetup, moduleSetups: { hooks: "Use {{ prefix }}\n{{ nope }}\n" } },
      ),
    ).toThrow("setup/hooks.md: undefined variable: nope, line:2, col:4");
    expect(
      checkTemplateFixture(
        { "rules/a.md": "ok\n" },
        { over: withModuleSetup, moduleSetups: { hooks: "{% if prefix %}unclosed\n" } },
      ),
    ).toThrow(/^setup\/hooks\.md: /u);
    expect(
      checkTemplateFixture(
        { "SOUL.md": "ok\n" },
        {
          over: { format: "orca", ...withModuleSetup },
          moduleSetups: { hooks: "Root: {{ ownctx.layout.rootFile }}\n" },
        },
      ),
    ).toThrow("setup/hooks.md: undefined variable: ownctx.layout, line:1, col:10");
  });

  it("passes declared and module-scoped variables in modules.<name>.setup", () => {
    expect(
      checkTemplateFixture(
        { "rules/a.md": "ok\n" },
        {
          over: {
            modules: { hooks: { setup: "setup/hooks.md" } },
            variables: {
              prefix: { type: "string" },
              hooksDir: { type: "string", default: "hooks", module: "hooks" },
            },
          },
          moduleSetups: {
            hooks: "Configure {{ prefix }} in {{ hooksDir }} ({{ ownctx.mode }})\n",
          },
        },
      ),
    ).not.toThrow();
  });
});

const buildManifest = (over: Readonly<Record<string, unknown>> = {}) =>
  parseData(
    manifestSchema,
    {
      id: "fixture",
      version: "1.0.0",
      format: "rulesync",
      ownctx: ">=0.0.0",
      variables: { prefix: { type: "string" } },
      files: [{ source: "" }],
      ...over,
    },
    "manifest.json",
  );

describe("structured template issue collection", () => {
  it("collects syntax errors, undeclared variables, and unused variable warnings in one pass", () => {
    const manifest = buildManifest({
      variables: {
        prefix: { type: "string" },
        unusedFlag: { type: "boolean" },
      },
    });
    const entry = manifest.files[0];
    if (entry === undefined) throw new Error("expected default file entry");
    const issues: readonly TemplateDiagnostic[] = collectTemplateIssues({
      manifest,
      files: [
        { id: "rules/a.md", path: "rules/a.md", entry, text: "{{ prefix }} {{ ghost }}\n" },
        { id: "rules/bad.md", path: "rules/bad.md", entry, text: "{% if prefix %}unclosed\n" },
      ],
      parts: { "partials/broken.md": "{% if x %}unclosed\n" },
    });

    const severities: readonly CheckSeverity[] = issues.map((issue) => issue.severity);
    expect(severities).toContain("error");
    expect(severities).toContain("warning");
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: "error",
          code: "LIQUID_SYNTAX",
          file: "partials/broken.md",
        }),
        expect.objectContaining({
          severity: "error",
          code: "LIQUID_SYNTAX",
          file: "files/rules/bad.md",
        }),
        expect.objectContaining({
          severity: "error",
          code: "UNDECLARED_VARIABLE",
          file: "files/rules/a.md",
        }),
        expect.objectContaining({
          severity: "warning",
          code: "UNUSED_VARIABLE",
          file: "manifest.json",
        }),
      ]),
    );
  });

  it("flags internal path collisions unless guarded by mutually exclusive when or compatible merge", () => {
    const manifest = buildManifest({
      files: [
        { source: "a.md", path: "shared.md" },
        { source: "b.md", path: "shared.md" },
        { source: "mode-r.md", path: "mode.md", when: 'ownctx.mode == "rulesync"' },
        { source: "mode-n.md", path: "mode.md", when: 'ownctx.mode == "native"' },
        { source: "m1.json", path: "settings.json", merge: "json" },
        { source: "m2.json", path: "settings.json", merge: { "*": "keyed" } },
      ],
    });
    const [eA, eB, eModeR, eModeN, eM1, eM2] = manifest.files;
    if (!eA || !eB || !eModeR || !eModeN || !eM1 || !eM2)
      throw new Error("expected all 6 file entries");

    expect(hasCompatibleMerge(eM1, eM2)).toBe(true);
    expect(hasCompatibleMerge(eA, eB)).toBe(false);

    const issues = collectTemplateIssues({
      manifest,
      files: [
        { id: "a.md", path: "shared.md", entry: eA, text: "{{ prefix }}\n" },
        { id: "b.md", path: "shared.md", entry: eB, text: "{{ prefix }}\n" },
        { id: "mode-r.md", path: "mode.md", entry: eModeR, text: "{{ prefix }}\n" },
        { id: "mode-n.md", path: "mode.md", entry: eModeN, text: "{{ prefix }}\n" },
        { id: "m1.json", path: "settings.json", entry: eM1, text: "{}\n" },
        { id: "m2.json", path: "settings.json", entry: eM2, text: "{}\n" },
      ],
      parts: {},
    });

    const collisions = issues.filter((issue) => issue.code === "PATH_COLLISION");
    expect(collisions).toHaveLength(1);
    expect(collisions[0]?.message).toContain("shared.md");
  });
});
