import { fileURLToPath } from "node:url";
import { createFixture } from "fs-fixture";
import * as v from "valibot";
import { describe, expect, it } from "vite-plus/test";
import pkg from "../../../package.json" with { type: "json" };
import { FIXTURE_TEMPLATE } from "../../../test/helpers/fixture-template.ts";
import { createTempTemplate } from "../../../test/helpers/temp-template.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";
import { DataError } from "../../core/schemas/schema-validate.ts";
import type { Layout } from "../../engines/engine.ts";
import { mergeShapes, render, renderModuleSetups, renderSetup } from "./template-render.ts";

const CLAUDE_FIXTURE = fileURLToPath(
  new URL("../../../test/fixtures/templates/claudecode", import.meta.url),
);

const answers: Answers = {
  mode: "rulesync",
  channel: "repo",
  harnesses: ["claudecode", "codexcli"],
  modules: [],
  generated: "ignore",
  variables: {
    prefix: "ol",
    changesFolder: "changes",
    decisionsFolder: "docs/decisions",
    specsFolder: "specs",
  },
};

describe("render of the template", () => {
  const files = render({
    templateDir: FIXTURE_TEMPLATE,
    answers: { ...answers, modules: ["decisions"] },
  });

  it("names each file's module and renders its path under .rulesync/", () => {
    expect(files.find((f) => f.id === "rules/{{prefix}}-core.md")).toMatchObject({
      module: undefined,
      path: ".rulesync/rules/ol-core.md",
    });
    expect(new Set(files.map((f) => f.module))).toEqual(new Set([undefined, "decisions"]));
    expect(files.filter((f) => !f.path.startsWith(".rulesync/"))).toEqual([]);
  });

  it("renders pure-Liquid hooks.jsonc and subagent target blocks for canonical harness ids", () => {
    const rendered = render({
      templateDir: FIXTURE_TEMPLATE,
      answers: {
        ...answers,
        harnesses: ["claudecode", "codexcli", "antigravity-cli"],
        modules: ["hooks", "ci"],
      },
    });
    const hooksText = rendered.find((f) => f.path === ".rulesync/hooks.jsonc")?.content;
    expect(hooksText).toBeDefined();
    const hooksSchema = v.strictObject({
      version: v.literal(1),
      hooks: v.unknown(),
      claudecode: v.object({
        hooks: v.object({ stop: v.tuple([v.object({ args: v.tuple([v.string(), v.string()]) })]) }),
      }),
      codexcli: v.object({
        hooks: v.object({ stop: v.tuple([v.object({ command: v.string() })]) }),
      }),
      "antigravity-cli": v.object({
        hooks: v.object({ stop: v.tuple([v.object({ command: v.string() })]) }),
      }),
    });
    const hooks = v.parse(hooksSchema, JSON.parse(String(hooksText)));
    // Verify Stop hook base64url payloads decode directly to compact JSON (no double JSON encoding).
    const [, token] = hooks.claudecode.hooks.stop[0].args;
    expect(JSON.parse(Buffer.from(token, "base64url").toString("utf8"))).toEqual({
      decision: "block",
    });
    const explorer = rendered.find((f) => f.path === ".rulesync/subagents/ol-explorer.md")?.content;
    expect(explorer).toContain("claudecode:\n  model: haiku");
    expect(explorer).toContain("codexcli:\n  model_reasoning_effort: medium");
    expect(explorer).toContain("antigravity-cli:\n  model: flash");
  });
});

describe("render of each channel of mode rulesync", () => {
  const OVERLAY = ".rulesync/skills/ol-setup/rulesync.md";
  const channels = ["repo", "global"] as const;
  const [repo, global] = channels.map((channel) =>
    Object.fromEntries(
      render({ templateDir: FIXTURE_TEMPLATE, answers: { ...answers, channel } }).map(
        (f) => [f.path, f.content] as const,
      ),
    ),
  );
  const core = (files: Readonly<Record<string, string>> = {}) =>
    Object.fromEntries(Object.entries(files).filter(([path]) => path !== OVERLAY));

  it("renders each mode's overlay beside the same core, linked from source.md", () => {
    for (const files of [repo, global]) {
      expect(files?.[OVERLAY]).toBeDefined();
      expect(files?.[".rulesync/skills/ol-setup/source.md"]).toContain(
        "[rulesync.md](rulesync.md)",
      );
    }
    expect(repo?.[OVERLAY]).toContain("pinned in the repository");
    expect(new Set([repo?.[OVERLAY], global?.[OVERLAY]]).size).toBe(2);
    expect(Object.keys(core(global)).length).toBeGreaterThan(10);
    expect(core(repo)).toEqual(core(global));
  });
});

const renderOf = (templateDir: string) => () =>
  render({
    templateDir,
    answers: { ...answers, variables: { prefix: "ol" } },
  });

describe("render errors", () => {
  it("names the template file and the line of an unknown variable, in a body below front matter too", async () => {
    await using plain = await createTempTemplate({ "rules/a.md": "a\n{{ nope }}\n" });
    expect(renderOf(plain.path)).toThrow(
      "files/rules/a.md: undefined variable: nope, line:2, col:4",
    );
    await using skill = await createTempTemplate({
      "skills/x/SKILL.md":
        '---\nname: "x"\ndescription: d\ntargets: ["*"]\n---\nBody\n{{ nope }}\n',
    });
    expect(renderOf(skill.path)).toThrow(
      "files/skills/x/SKILL.md: undefined variable: nope, line:7, col:4",
    );
  });

  it("checks the answers against the manifest's variables", async () => {
    const variables = { prefix: { type: "string", pattern: "^x$" } };
    await using dir = await createTempTemplate({ "rules/a.md": "a\n" }, { variables });
    expect(renderOf(dir.path)).toThrow(
      "manifest.json (the answers): variables.prefix: expected a value matching ^x$",
    );
  });
});

describe("a module's variable in the render", () => {
  it("reaches the files only while its module is installed, even when the answers hold it", async () => {
    const manifest = {
      modules: { notes: {} },
      variables: {
        prefix: { type: "string" },
        notesFolder: { type: "string", default: "notes", module: "notes" },
      },
    };
    // A file whose entry renders only with the module reads its variable freely.
    const files = [{ source: "", module: "notes" }];
    await using dir = await createTempTemplate(
      { "rules/a.md": "{{ notesFolder }}\n" },
      { ...manifest, files },
    );
    const variables = { prefix: "ol", notesFolder: "docs/notes" };
    const renderWith = (modules: readonly string[]) => () =>
      render({
        templateDir: dir.path,
        answers: { ...answers, modules: [...modules], variables },
      });
    expect(renderWith(["notes"])().map((f) => f.content)).toEqual(["docs/notes\n"]);
    expect(renderWith([])()).toEqual([]);
  });
});

describe("the values ownctx provides", () => {
  it("gives the files the format, the mode, the channel, and each harness id under ownctx", async () => {
    await using dir = await createTempTemplate({
      "rules/a.md":
        "{{ ownctx.format }} {{ ownctx.mode }} {{ ownctx.rulesync.channel }}\n{% for h in ownctx.harnesses %}{{ h.id }}\n{% endfor %}",
    });
    const renderWith = (harnesses: readonly string[]) =>
      render({
        templateDir: dir.path,
        answers: { ...answers, harnesses: [...harnesses], variables: { prefix: "ol" } },
      }).map((f) => f.content);
    expect(renderWith(["claudecode", "codexcli"])).toEqual([
      "rulesync rulesync repo\nclaudecode\ncodexcli\n",
    ]);
    expect(renderWith(["claudecode"])).toEqual(["rulesync rulesync repo\nclaudecode\n"]);
  });
});

describe("pure-Liquid native rendering with arbitrary harness paths and formats", () => {
  it("renders arbitrary paths for an unlisted lowercase harness without layout or path allowlists", async () => {
    await using dir = await createTempTemplate(
      {
        ".codex/config.toml": 'model = "{{ prefix }}"\n',
        ".agents/workflows/run.md": "# Run {{ prefix }}\n",
        "SOUL.md": "Format: {{ ownctx.format }}\n",
        "config.yaml": "harness: {{ ownctx.harnesses[0].id }}\n",
        "openclaw.json": '{"name":"{{ prefix }}"}\n',
      },
      { format: "orca" },
    );
    const nativeAnswers: Answers = {
      mode: "native",
      harnesses: ["orca"],
      modules: [],
      variables: { prefix: "demo" },
    };
    expect(render({ templateDir: dir.path, answers: nativeAnswers })).toEqual([
      {
        id: ".agents/workflows/run.md",
        module: undefined,
        path: ".agents/workflows/run.md",
        content: "# Run demo\n",
      },
      {
        id: ".codex/config.toml",
        module: undefined,
        path: ".codex/config.toml",
        content: 'model = "demo"\n',
      },
      { id: "SOUL.md", module: undefined, path: "SOUL.md", content: "Format: orca\n" },
      {
        id: "config.yaml",
        module: undefined,
        path: "config.yaml",
        content: "harness: orca\n",
      },
      {
        id: "openclaw.json",
        module: undefined,
        path: "openclaw.json",
        content: '{"name":"demo"}\n',
      },
    ]);
  });

  it("refuses ownctx.layout.* in a native-format template before rendering", async () => {
    await using dir = await createTempTemplate(
      { "SOUL.md": "{{ ownctx.layout.rootFile }}\n" },
      { format: "orca" },
    );
    expect(() =>
      render({
        templateDir: dir.path,
        answers: { mode: "native", harnesses: ["orca"], modules: [], variables: { prefix: "ol" } },
      }),
    ).toThrow("files/SOUL.md: undefined variable: ownctx.layout, line:1, col:4");
  });
});

describe("mergeShapes", () => {
  it("computes declarative merge shapes across active and inactive module entries and skips dropped module-var paths", async () => {
    await using dir = await createTempTemplate(
      {
        "settings.json": "{}\n",
        "team.json": "{}\n",
        "dynamic.json": "{}\n",
        "notes.md": "hi\n",
      },
      {
        format: "orca",
        modules: { hooks: {} },
        variables: {
          prefix: { type: "string" },
          hooksDir: { type: "folder", default: ".orca", module: "hooks" },
        },
        files: [
          {
            source: "settings.json",
            path: ".orca/settings.json",
            module: "hooks",
            merge: { hooks: { "*": "items" }, "*": "keyed" },
          },
          {
            source: "team.json",
            path: ".orca/{{ prefix }}.json",
            module: "hooks",
            merge: "json",
          },
          {
            source: "dynamic.json",
            path: "{{ hooksDir }}/hooks.json",
            module: "hooks",
            merge: "json",
          },
          { source: "notes.md" },
        ],
      },
    );

    const withHooks = mergeShapes({
      templateDir: dir.path,
      answers: {
        mode: "native",
        harnesses: ["orca"],
        modules: ["hooks"],
        variables: { prefix: "core", hooksDir: ".custom" },
      },
    });
    expect([...withHooks.entries()]).toEqual([
      [".orca/settings.json", { hooks: { "*": "items" }, "*": "keyed" }],
      [".orca/core.json", { "*": "keyed" }],
      [".custom/hooks.json", { "*": "keyed" }],
    ]);

    // When `hooks` is removed: static and non-module-var paths stay for entry-level cleanup,
    // while `{{ hooksDir }}/hooks.json` is skipped cleanly instead of throwing.
    const withoutHooks = mergeShapes({
      templateDir: dir.path,
      answers: {
        mode: "native",
        harnesses: ["orca"],
        modules: [],
        variables: { prefix: "core" },
      },
    });
    expect([...withoutHooks.entries()]).toEqual([
      [".orca/settings.json", { hooks: { "*": "items" }, "*": "keyed" }],
      [".orca/core.json", { "*": "keyed" }],
    ]);
  });

  it("reads declarative merge shapes from the claudecode native fixture", () => {
    const shapes = mergeShapes({
      templateDir: CLAUDE_FIXTURE,
      answers: {
        mode: "native",
        harnesses: ["claudecode"],
        modules: [],
        variables: { team: "core" },
      },
    });
    expect(shapes.get(".claude/settings.json")).toEqual({
      permissions: { "*": "items" },
      hooks: { "*": "items" },
      env: { "*": "keyed" },
      "*": "keyed",
    });
    expect(shapes.get(".mcp.json")).toEqual({
      mcpServers: { "*": "keyed" },
      "*": "keyed",
    });
  });
});

describe("render refusals of the manifest", () => {
  it("refuses a manifest entry that holds no file", async () => {
    const files = [{ source: "skills/typo/", module: "hooks" }, { source: "" }];
    await using dir = await createTempTemplate(
      { "rules/a.md": "a\n" },
      { modules: { hooks: {} }, files },
    );
    expect(renderOf(dir.path)).toThrow("manifest.json: files.0: holds no file under files/");
  });

  it("refuses a template whose ownctx range excludes this version, naming the range", async () => {
    await using dir = await createTempTemplate({ "rules/a.md": "a\n" }, { ownctx: "<0.0.1" });
    expect(renderOf(dir.path)).toThrow(DataError);
    expect(renderOf(dir.path)).toThrow(
      `manifest.json: ownctx: the template fixture renders with ownctx <0.0.1; this is ownctx ${pkg.version}`,
    );
  });

  it("refuses an empty files/ folder when manifest omits files", async () => {
    await using dir = await createFixture({
      "manifest.json": JSON.stringify({ id: "minimal", version: "1.0.0", format: "orca" }),
      files: {},
    });
    expect(() =>
      render({
        templateDir: dir.path,
        answers: { mode: "native", harnesses: ["orca"], modules: [], variables: {} },
      }),
    ).toThrow("manifest.json: files.0: holds no file under files/");
  });

  it("continues enforcing exhaustive coverage when files is explicitly declared", async () => {
    await using uncovered = await createFixture({
      "manifest.json": JSON.stringify({
        id: "explicit",
        version: "1.0.0",
        format: "orca",
        files: [{ source: "a.md" }],
      }),
      files: { "a.md": "a\n", "b.md": "b\n" },
    });
    expect(() =>
      render({
        templateDir: uncovered.path,
        answers: { mode: "native", harnesses: ["orca"], modules: [], variables: {} },
      }),
    ).toThrow("manifest.json: files: no entry holds files/b.md");

    await using emptyExplicit = await createFixture({
      "manifest.json": JSON.stringify({
        id: "explicit-empty",
        version: "1.0.0",
        format: "orca",
        files: [],
      }),
      files: { "a.md": "a\n" },
    });
    expect(() =>
      render({
        templateDir: emptyExplicit.path,
        answers: { mode: "native", harnesses: ["orca"], modules: [], variables: {} },
      }),
    ).toThrow("manifest.json: files: no entry holds files/a.md");
  });
});

describe("minimal 3-key manifest rendering", () => {
  it("renders all files under files/ 1:1 for both rulesync and native formats without ownctx, variables, or files", async () => {
    await using rulesyncDir = await createFixture({
      "manifest.json": JSON.stringify({ id: "minimal-rs", version: "1.0.0", format: "rulesync" }),
      files: { "rules/core.md": "# Core\n", "skills/run/SKILL.md": "# Run\n" },
    });
    expect(
      render({
        templateDir: rulesyncDir.path,
        answers: { ...answers, variables: {} },
      }),
    ).toEqual([
      {
        id: "rules/core.md",
        module: undefined,
        path: ".rulesync/rules/core.md",
        content: "# Core\n",
      },
      {
        id: "skills/run/SKILL.md",
        module: undefined,
        path: ".rulesync/skills/run/SKILL.md",
        content: "# Run\n",
      },
    ]);

    await using nativeDir = await createFixture({
      "manifest.json": JSON.stringify({ id: "minimal-native", version: "1.0.0", format: "orca" }),
      files: { ".orca/config.toml": "ok = true\n", "SOUL.md": "# Soul\n" },
    });
    expect(
      render({
        templateDir: nativeDir.path,
        answers: { mode: "native", harnesses: ["orca"], modules: [], variables: {} },
      }),
    ).toEqual([
      {
        id: ".orca/config.toml",
        module: undefined,
        path: ".orca/config.toml",
        content: "ok = true\n",
      },
      { id: "SOUL.md", module: undefined, path: "SOUL.md", content: "# Soul\n" },
    ]);
  });
});

describe("renderSetup", () => {
  const setupPrompt =
    'Prefix {{ prefix }}; project={{ ownctx.layout.projectFile }}; skills={{ ownctx.layout.skillsFolder }}; modules={{ ownctx.modules | join: "," }}.\n';

  it("renders manifest.setup for both rulesync and native layouts with variables and ownctx.layout.*", async () => {
    await using dir = await createTempTemplate(
      { "rules/a.md": "a\n" },
      { setup: "setup.md", modules: { notes: {} } },
      { "setup.md": setupPrompt },
    );
    const rulesyncText = renderSetup({
      templateDir: dir.path,
      answers: { ...answers, modules: ["notes"], variables: { prefix: "ol" } },
    });
    expect(rulesyncText).toBe(
      "Prefix ol; project=.rulesync/rules/project.md; skills=.rulesync/skills; modules=notes.\n",
    );

    const nativeAnswers: Answers = {
      mode: "native",
      harnesses: ["claudecode"],
      modules: ["notes"],
      variables: { prefix: "ol" },
    };
    const claudeLayout: Layout = {
      root: "CLAUDE.md",
      rule: ".claude/rules/<name>.md",
      skills: ".claude/skills",
      hooks: ".claude/settings.json",
      entries: [".claude", "CLAUDE.md"],
    };
    const nativeText = renderSetup({
      templateDir: dir.path,
      answers: nativeAnswers,
      layout: claudeLayout,
    });
    expect(nativeText).toBe(
      "Prefix ol; project=CLAUDE.md; skills=.claude/skills; modules=notes.\n",
    );
  });

  it("returns null when manifest omits setup, and throws DataError when the declared setup file is missing", async () => {
    await using without = await createTempTemplate({ "rules/a.md": "a\n" });
    expect(
      renderSetup({
        templateDir: without.path,
        answers: { ...answers, variables: { prefix: "ol" } },
      }),
    ).toBeNull();

    await using missing = await createTempTemplate({ "rules/a.md": "a\n" }, { setup: "setup.md" });
    expect(() =>
      renderSetup({
        templateDir: missing.path,
        answers: { ...answers, variables: { prefix: "ol" } },
      }),
    ).toThrow(DataError);
    expect(() =>
      renderSetup({
        templateDir: missing.path,
        answers: { ...answers, variables: { prefix: "ol" } },
      }),
    ).toThrow("manifest.json: setup: file not found: setup.md");
  });
});

describe("renderModuleSetups", () => {
  it("renders declared modules.<name>.setup with partials, module variables, and layouts, excluding them from render()", async () => {
    await using dir = await createTempTemplate(
      { "rules/a.md": "a\n" },
      {
        modules: {
          hooks: { description: "Hooks", setup: "setup/hooks.md" },
          plain: { description: "No setup" },
        },
        variables: {
          prefix: { type: "string" },
          hooksCmd: { type: "string", default: "fmt", module: "hooks" },
        },
      },
      {
        "partials/note.liquid": "part={{ prefix }}",
        "setup/hooks.md":
          '{% render "partials/note.liquid", prefix: prefix %}; cmd={{ hooksCmd }}; project={{ ownctx.layout.projectFile }}.\n',
      },
    );

    const rulesyncAnswers: Answers = {
      ...answers,
      modules: ["hooks", "plain"],
      variables: { prefix: "ol", hooksCmd: "oxfmt" },
    };
    const renderedFiles = render({ templateDir: dir.path, answers: rulesyncAnswers });
    expect(renderedFiles.map((file) => file.path)).toEqual([".rulesync/rules/a.md"]);

    const prompts = renderModuleSetups({ templateDir: dir.path, answers: rulesyncAnswers }, [
      "hooks",
      "plain",
    ]);
    expect([...prompts.entries()]).toEqual([
      ["hooks", "part=ol; cmd=oxfmt; project=.rulesync/rules/project.md.\n"],
    ]);

    const nativePrompts = renderModuleSetups(
      {
        templateDir: dir.path,
        answers: {
          mode: "native",
          harnesses: ["claudecode"],
          modules: ["hooks"],
          variables: { prefix: "ol", hooksCmd: "gofmt" },
        },
        layout: {
          root: "CLAUDE.md",
          rule: ".claude/rules/<name>.md",
          skills: ".claude/skills",
          hooks: ".claude/settings.json",
          entries: [".claude", "CLAUDE.md"],
        },
      },
      ["hooks"],
    );
    expect([...nativePrompts.entries()]).toEqual([
      ["hooks", "part=ol; cmd=gofmt; project=CLAUDE.md.\n"],
    ]);
  });

  it("refuses a missing or invalid modules.<name>.setup file in both render() and renderModuleSetups()", async () => {
    await using missing = await createTempTemplate(
      { "rules/a.md": "a\n" },
      { modules: { hooks: { setup: "setup/hooks.md" } } },
    );
    const baseOpts = {
      templateDir: missing.path,
      answers: { ...answers, modules: [], variables: { prefix: "ol" } },
    };
    expect(() => render(baseOpts)).toThrow(
      "manifest.json: modules.hooks.setup: file not found: setup/hooks.md",
    );
    expect(() =>
      renderModuleSetups({ ...baseOpts, answers: { ...baseOpts.answers, modules: ["hooks"] } }, [
        "hooks",
      ]),
    ).toThrow("manifest.json: modules.hooks.setup: file not found: setup/hooks.md");
  });
});

describe("file entries combining module and when", () => {
  it("renders a module + when entry only when both hold, matching when: ownctx.modules contains", async () => {
    const files = [
      { source: "rules/combined.md", module: "ci", when: 'ownctx.rulesync.channel == "repo"' },
      {
        source: "rules/when-only.md",
        when: 'ownctx.modules contains "ci" and ownctx.rulesync.channel == "repo"',
      },
      { source: "" },
    ];
    await using dir = await createTempTemplate(
      {
        "rules/core.md": "core\n",
        "rules/combined.md": "combined\n",
        "rules/when-only.md": "when-only\n",
      },
      { modules: { ci: {} }, files },
    );
    const renderCase = (modules: readonly string[], channel: "repo" | "global") =>
      render({
        templateDir: dir.path,
        answers: { ...answers, channel, modules: [...modules], variables: { prefix: "ol" } },
      }).map(({ path, module }) => ({ path, module }));

    expect(renderCase(["ci"], "repo")).toEqual([
      { path: ".rulesync/rules/combined.md", module: "ci" },
      { path: ".rulesync/rules/core.md", module: undefined },
      { path: ".rulesync/rules/when-only.md", module: undefined },
    ]);
    expect(renderCase(["ci"], "global")).toEqual([
      { path: ".rulesync/rules/core.md", module: undefined },
    ]);
    expect(renderCase([], "repo")).toEqual([
      { path: ".rulesync/rules/core.md", module: undefined },
    ]);
  });

  it("checks when statically even when combined with an inactive module", async () => {
    const files = [{ source: "rules/a.md", module: "ci", when: "nope == true" }];
    await using dir = await createTempTemplate(
      { "rules/a.md": "a\n" },
      { modules: { ci: {} }, files },
    );
    expect(renderOf(dir.path)).toThrow(DataError);
    expect(renderOf(dir.path)).toThrow(
      "manifest.json: files.0.when: undefined variable: nope, line:1, col:1",
    );
  });
});

describe("dual-scope template with ownctx.scope and folder path relocation", () => {
  it("relocates folder entries per scope via files[].when, exposes ownctx.scope across renders and setups, and defaults scope to project", async () => {
    await using dir = await createTempTemplate(
      {
        "claude-skills/review/SKILL.md": "# Review ({{ ownctx.scope }})\n",
        "claude-skills/ship/SKILL.md": "# Ship ({{ ownctx.scope }})\n",
        "settings.json": '{"scope":"{{ ownctx.scope }}"}\n',
        "user-root/CLAUDE.md": "# User Root ({{ ownctx.scope }})\n",
        "project-only.md": "# Project Only\n",
      },
      {
        format: "claudecode",
        scope: "both",
        setup: "setup.md",
        modules: { hooks: { setup: "setup/hooks.md" } },
        files: [
          {
            source: "claude-skills/",
            path: ".claude/skills",
            when: 'ownctx.scope == "project"',
          },
          {
            source: "claude-skills/",
            path: "skills/",
            when: 'ownctx.scope == "user"',
          },
          {
            source: "settings.json",
            path: ".claude/settings.json",
            when: 'ownctx.scope == "project"',
            merge: "json",
          },
          {
            source: "settings.json",
            path: "settings.json",
            when: 'ownctx.scope == "user"',
            merge: "json",
          },
          {
            source: "user-root/",
            path: "",
            when: 'ownctx.scope == "user"',
          },
          {
            source: "project-only.md",
            when: 'ownctx.scope == "project"',
          },
        ],
      },
      {
        "setup.md": "Setup for {{ ownctx.scope }}\n",
        "setup/hooks.md": "Hooks for {{ ownctx.scope }}\n",
      },
    );
    const nativeAnswers: Answers = {
      mode: "native",
      harnesses: ["claudecode"],
      modules: ["hooks"],
      variables: { prefix: "ol" },
    };

    // Omitting `scope` defaults to `"project"`.
    const projectFiles = render({ templateDir: dir.path, answers: nativeAnswers });
    expect(projectFiles).toEqual([
      {
        id: "settings.json",
        module: undefined,
        path: ".claude/settings.json",
        content: '{"scope":"project"}\n',
      },
      {
        id: "claude-skills/review/SKILL.md",
        module: undefined,
        path: ".claude/skills/review/SKILL.md",
        content: "# Review (project)\n",
      },
      {
        id: "claude-skills/ship/SKILL.md",
        module: undefined,
        path: ".claude/skills/ship/SKILL.md",
        content: "# Ship (project)\n",
      },
      {
        id: "project-only.md",
        module: undefined,
        path: "project-only.md",
        content: "# Project Only\n",
      },
    ]);

    const userFiles = render({ templateDir: dir.path, answers: nativeAnswers, scope: "user" });
    expect(userFiles).toEqual([
      {
        id: "user-root/CLAUDE.md",
        module: undefined,
        path: "CLAUDE.md",
        content: "# User Root (user)\n",
      },
      {
        id: "settings.json",
        module: undefined,
        path: "settings.json",
        content: '{"scope":"user"}\n',
      },
      {
        id: "claude-skills/review/SKILL.md",
        module: undefined,
        path: "skills/review/SKILL.md",
        content: "# Review (user)\n",
      },
      {
        id: "claude-skills/ship/SKILL.md",
        module: undefined,
        path: "skills/ship/SKILL.md",
        content: "# Ship (user)\n",
      },
    ]);

    expect(renderSetup({ templateDir: dir.path, answers: nativeAnswers, scope: "user" })).toBe(
      "Setup for user\n",
    );
    expect([
      ...renderModuleSetups({ templateDir: dir.path, answers: nativeAnswers, scope: "user" }, [
        "hooks",
      ]).entries(),
    ]).toEqual([["hooks", "Hooks for user\n"]]);
    expect(
      mergeShapes({ templateDir: dir.path, answers: nativeAnswers, scope: "user" }).get(
        "settings.json",
      ),
    ).toEqual({ "*": "keyed" });
  });

  it("refuses a relocated folder path whose rendered Liquid escapes the output root", async () => {
    await using dir = await createTempTemplate(
      { "claude-skills/review/SKILL.md": "# Review\n" },
      {
        format: "claudecode",
        variables: { prefix: { type: "string" } },
        files: [{ source: "claude-skills/", path: "{{ prefix }}" }],
      },
    );
    expect(() =>
      render({
        templateDir: dir.path,
        answers: {
          mode: "native",
          harnesses: ["claudecode"],
          modules: [],
          variables: { prefix: ".." },
        },
      }),
    ).toThrow(
      "manifest.json: files.0: files/claude-skills/review/SKILL.md renders ../review/SKILL.md, which leaves the folder it renders into",
    );
  });
});
