// The engine through the render: the check before it, standard Liquid tags, and the partials
// and layouts it composes from the template's in-memory map.
// cspell:ignore endunless -- Liquid's own name: the closing tag of unless.
import { describe, expect, it } from "vite-plus/test";
import { createTempTemplate } from "../../../test/helpers/temp-template.ts";
import type { Answers } from "../../core/schemas/record-schema.ts";
import { render } from "./template-render.ts";

const answers: Answers = {
  mode: "rulesync",
  channel: "repo",
  harnesses: ["claudecode"],
  modules: [],
  generated: "ignore",
  variables: { prefix: "ol" },
};

const renderOf = (templateDir: string) => () => render({ templateDir, answers });

describe("the check before the render", () => {
  it("refuses a variable the manifest does not declare in a branch the answers do not take", async () => {
    await using dir = await createTempTemplate({
      "rules/a.md": "{% if false %}{{ nope }}{% endif %}\n",
    });
    expect(renderOf(dir.path)).toThrow(
      "files/rules/a.md: undefined variable: nope, line:1, col:18",
    );
  });
});

describe("standard Liquid tags and dynamic partials/layouts", () => {
  it("renders include, or, unless, choice comparisons, and dynamic render/layout with declared variables", async () => {
    await using dir = await createTempTemplate(
      {
        "rules/a.md": [
          '{% if ownctx.mode == "other" or ownctx.mode == "rulesync" %}{% unless ownctx.mode == "native" %}ok{% endunless %}{% endif %}',
          '{% include "partials/shared.md" %}',
          "{% assign partial = 'partials/note.md' %}{% render partial, who: prefix %}",
        ].join("\n"),
        "rules/b.md":
          "{% assign lay = 'layouts/page.md' %}{% layout lay %}{% block body %}{{ prefix }}{% endblock %}\n",
      },
      {},
      {
        "partials/shared.md": "Shared {{ prefix }}.",
        "partials/note.md": "Note for {{ who }}.",
        "layouts/page.md": "# Page\n{% block body %}{% endblock %}\n",
      },
    );
    expect(renderOf(dir.path)().map((f) => [f.path, f.content])).toEqual([
      [".rulesync/rules/a.md", "ok\nShared ol.\nNote for ol."],
      [".rulesync/rules/b.md", "# Page\nol\n"],
    ]);
  });

  it("renders YAML front matter directly in pure Liquid including conditional blocks", async () => {
    await using dir = await createTempTemplate({
      "skills/x/SKILL.md": [
        "---",
        'name: "{{ prefix }}-x"',
        '{%- assign ids = ownctx.harnesses | map: "id" -%}',
        '{%- if ids contains "claudecode" %}',
        "claudecode:",
        '  argument-hint: "<arg>"',
        "{%- endif %}",
        "---",
        "{%- if true %}",
        "Body",
        "{%- endif %}",
        "",
      ].join("\n"),
    });
    expect(renderOf(dir.path)()).toEqual([
      {
        id: "skills/x/SKILL.md",
        module: undefined,
        path: ".rulesync/skills/x/SKILL.md",
        content: '---\nname: "ol-x"\nclaudecode:\n  argument-hint: "<arg>"\n---\nBody\n',
      },
    ]);
  });

  it("reports undefined variables at render time in include and render partials", async () => {
    await using inc = await createTempTemplate(
      { "rules/a.md": '{% include "partials/bad.md" %}\n' },
      {},
      { "partials/bad.md": "{{ missing }}" },
    );
    expect(renderOf(inc.path)).toThrow(
      "files/rules/a.md: undefined variable: missing, line:1, col:4",
    );
    await using ren = await createTempTemplate(
      { "rules/a.md": '{% render "partials/note.md" %}\n' },
      {},
      { "partials/note.md": "Note for {{ who }}." },
    );
    expect(renderOf(ren.path)).toThrow("files/rules/a.md: undefined variable: who, line:1, col:13");
  });
});

describe("render refusals of the engine", () => {
  it("reads no file outside the template's partials and layouts", async () => {
    await using dir = await createTempTemplate({ "rules/a.md": '{% render "package.json" %}\n' });
    expect(renderOf(dir.path)).toThrow(
      'files/rules/a.md: ENOENT: Failed to lookup "package.json" in "."',
    );
    await using output = await createTempTemplate({
      "rules/a.md": '{% render "files/rules/b.md" %}\n',
      "rules/b.md": "b\n",
    });
    expect(renderOf(output.path)).toThrow(
      'files/rules/a.md: ENOENT: Failed to lookup "files/rules/b.md" in "."',
    );
    await using climbing = await createTempTemplate(
      { "rules/a.md": '{% render "partials/up.md" %}\n' },
      {},
      { "partials/up.md": '{% render "../manifest.json" %}' },
    );
    expect(renderOf(climbing.path)).toThrow(
      'files/rules/a.md: ENOENT: Failed to lookup "../manifest.json" in "."',
    );
  });
});

const PARTS = {
  "partials/note.md": "Note for {{ who }}.",
  "layouts/page.md": "# Page\n{% block body %}{% endblock %}\nEnd.\n",
};
const withParts = (text: string) => createTempTemplate({ "rules/a.md": text }, {}, PARTS);

describe("partials and layouts", () => {
  it("renders a partial with what the file passes it and a file through a layout, neither as output", async () => {
    await using dir = await createTempTemplate(
      {
        "rules/a.md": '{% render "partials/note.md", who: prefix %}\n',
        "rules/b.md":
          '{% layout "layouts/page.md" %}{% block body %}Body of {{ prefix }}.{% endblock %}\n',
      },
      {},
      PARTS,
    );
    expect(renderOf(dir.path)().map((f) => [f.path, f.content])).toEqual([
      [".rulesync/rules/a.md", "Note for ol.\n"],
      [".rulesync/rules/b.md", "# Page\nBody of ol.\nEnd.\n"],
    ]);
  });

  it("refuses a missing partial and a missing layout, naming the file and the name", async () => {
    await using partial = await withParts('{% render "partials/nope.md" %}\n');
    expect(renderOf(partial.path)).toThrow(
      'files/rules/a.md: ENOENT: Failed to lookup "partials/nope.md" in "."',
    );
    await using layout = await withParts('{% layout "layouts/nope.md" %}\n');
    expect(renderOf(layout.path)).toThrow(
      'files/rules/a.md: ENOENT: Failed to lookup "layouts/nope.md" in "."',
    );
  });

  it("finds no partial or layout in an object's own prototype", async () => {
    await using partial = await withParts('{% render "toString" %}\n');
    expect(renderOf(partial.path)).toThrow(
      'files/rules/a.md: ENOENT: Failed to lookup "toString" in "."',
    );
    await using layout = await withParts('{% layout "__proto__" %}\n');
    expect(renderOf(layout.path)).toThrow(
      'files/rules/a.md: ENOENT: Failed to lookup "__proto__" in "."',
    );
  });
});
