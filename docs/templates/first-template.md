# Your first template

Build a minimal `claudecode` template with a variable and an optional module, validate it with `npx ownctx validate`,
inspect its rendered output with `npx ownctx render`, and install it into a scratch Git repository with
`npx ownctx install`.

You need Node `24.15.0` or later and Git. Because this quickstart uses `"format": "claudecode"`, it runs standalone
without Rulesync. To target multiple AI coding agents from one `.rulesync/` source instead, use `"format": "rulesync"`
as shown in [Template formats](formats.md). To extract a template from an existing repository automatically with an AI
agent, run `npx ownctx install template-author --gitignored --yes`.

## 1. Create the template and scratch project

Place the template folder and a scratch repository side by side:

```sh
mkdir -p hello-template/files acme
git -C acme init
```

## 2. Write `manifest.json`

Create `hello-template/manifest.json`:

```json
{
  "id": "hello",
  "version": "1.0.0",
  "format": "claudecode",
  "variables": {
    "prefix": {
      "type": "string",
      "default": "{% if ownctx.project.name != \"\" %}{{ ownctx.project.name }}{% else %}acme{% endif %}",
      "description": "The context's prefix."
    }
  }
}
```

`id` names the template, `version` tracks releases in `.ownctx/record.json`, and `format` selects the `claudecode`
native engine. For a minimal static template with no variables, `manifest.json` only needs `id`, `version`, and
`format`—omitting `ownctx`, `variables`, and `files` defaults `variables` to `{}` and renders every file under `files/`
1:1. See [Manifest reference](manifest.md) for all keys.

## 3. Add a root rule

Create `hello-template/files/CLAUDE.md`:

```markdown
# {{prefix}} — working rules

- Run the tests before you say a change is done.
```

Every file under `files/` renders through Liquid at its path relative to the project root (or `.rulesync/` in
`rulesync` format).

## 4. Validate and preview rendered files

Validate the template statically and run an in-memory dry render with `ownctx validate`:

```sh
npx ownctx validate ./hello-template --strict
```

Inspect the rendered text without touching a Git repository using `ownctx render`:

```sh
npx ownctx render ./hello-template --out ./preview --var prefix=acme
cat ./preview/CLAUDE.md
```

Example output:

```text
CLAUDE.md
```

```markdown
# acme — working rules

- Run the tests before you say a change is done.
```

`ownctx render` validates `manifest.json` and Liquid templates, writes the rendered files into an empty directory, runs no
Rulesync, and writes no `.ownctx/` metadata.

## 5. Add a variable and an optional module

Update `hello-template/manifest.json` to add a `testCommand` variable and a `review` module. Place the narrower module
entry before `{ "source": "" }` because each file matches the first entry that covers it; putting `{ "source": "" }`
first would catch every file under `files/` and leave the module entry below it unmatched (which validation refuses):

```json
{
  "id": "hello",
  "version": "1.0.0",
  "format": "claudecode",
  "modules": {
    "review": { "description": "a skill that reviews the diff before a commit" }
  },
  "variables": {
    "prefix": {
      "type": "string",
      "default": "{% if ownctx.project.name != \"\" %}{{ ownctx.project.name }}{% else %}acme{% endif %}",
      "description": "The context's prefix."
    },
    "testCommand": {
      "type": "string",
      "question": "Test command — what runs the project's tests",
      "default": "npm test",
      "description": "The command that runs the tests."
    }
  },
  "files": [{ "source": ".claude/skills/{{prefix}}-review/", "module": "review" }, { "source": "" }]
}
```

Create `hello-template/files/.claude/skills/{{prefix}}-review/SKILL.md` (keeping the braces in the directory name):

```markdown
---
name: "{{prefix}}-review"
description: "Review the diff before a commit."
---

# Review the diff

Read `git diff`, then list each problem with its file and line.
```

Update `hello-template/files/CLAUDE.md` to read `testCommand` and reference the skill only when `review` is active:

```markdown
# {{prefix}} — working rules

- Run `{{testCommand}}` before you say a change is done.
{%- if ownctx.modules contains "review" %}
- Before a commit, run `/{{prefix}}-review` on the diff.
{%- endif %}
```

Before rendering, `ownctx` validates every Liquid expression against `manifest.json`. If a file reads an undeclared
variable, `ownctx validate` or `ownctx render` refuses before writing and prints the location:

```text
ownctx: files/CLAUDE.md: undefined variable: owner, line:4, col:10
```

## 6. Install into the scratch project

Preview what `install` plans to write in `acme`, then apply it with the `review` module enabled:

```sh
cd acme
npx ownctx install ../hello-template --dry-run --yes --modules review --var testCommand="npm run test"
```

Example preview:

```text
Preview (4 create):
  + create .claude/skills/acme-review/SKILL.md
  + create .ownctx/bases/hello.json
  + create .ownctx/record.json
  + create CLAUDE.md

Dry run: nothing was written.
```

Run without `--dry-run` to write the files:

```sh
npx ownctx install ../hello-template --yes --modules review --var testCommand="npm run test"
```

Open `CLAUDE.md`:

```markdown
# acme — working rules

- Run `npm run test` before you say a change is done.
- Before a commit, run `/acme-review` on the diff.
```

`.ownctx/record.json` pins the local template folder and its Git tree hash, along with your chosen modules and
variables. `.ownctx/bases/hello.json` stores the exact rendered baseline; on a later `ownctx upgrade`, `ownctx` compares
that baseline against your current file and the new template render so local edits merge cleanly.

## Next steps

- [Author a template](authoring.md): format-agnostic modules, combined `module` + `when`, computed variables, Liquid
  partials, and designing for `ownctx upgrade`.
- [Template formats](formats.md): native agent formats (any lowercase agent ID) and multi-agent `rulesync` format.
- [Test and publish a template](test-and-publish.md): validate templates, test answer matrices, preview upgrades with
  `--diff`, and ship on npm or Git.
- [CLI commands](https://github.com/ownctx/cli/blob/main/docs/commands.md): per-command examples and disk impact (or run
  `npx ownctx <command> --help`).
