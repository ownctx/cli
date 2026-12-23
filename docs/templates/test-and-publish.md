# Test and publish a template

Validate your template deterministically, test its answer combinations and upgrade behavior locally, and ship it as a
folder, an npm package, a Git repository, or a catalog entry. For full per-command examples and disk impact, see
[CLI commands](https://github.com/ownctx/cli/blob/main/docs/commands.md) (or run `npx ownctx <command> --help`).

## Validate a template with `ownctx validate`

Run `ownctx validate` (default `.`) to check `manifest.json` schema and `ownctx` range, Liquid syntax, undeclared or
unused variables, module consistency, internal path collisions, and an in-memory dry render across declared scopes,
default target agents, and modules without writing files or invoking Rulesync:

```sh
npx ownctx validate ./my-template
npx ownctx validate . --strict --json
```

`validate` exits `0` when valid (`1` on errors, or on warnings with `--strict`; `2` on invalid usage or missing path).
With `--json`, `report.diagnostics[]` reports each finding's `severity`, `code`, `file`, `message`, and `remediation`.

## Preview rendered output with `ownctx render`

Write rendered files into an empty directory without initializing a Git repository or invoking Rulesync:

```sh
npx ownctx render ./my-template --out ./preview --harness claudecode --modules review --var prefix=acme
```

Example output:

```text
.claude/skills/acme-review/SKILL.md
CLAUDE.md
```

Pass `--var prefix=...` for stable output when a variable's `default` reads `ownctx.project.name` (which otherwise takes
the current folder's name). `ownctx render` runs full manifest validation, Liquid syntax checks, and strict partial
variable checks in the template's own format, and supports `--json`.

## Test answer combinations in a scratch project

Run `install --dry-run` inside a scratch Git repository beside your template folder (`../my-template`) to test modes,
modules, variables, and `rulesync` validation without writing files:

```sh
# Native-format template (standalone, zero Rulesync):
npx ownctx install ../my-template --dry-run --yes --modules none
npx ownctx install ../my-template --dry-run --yes --modules review --var testCommand="make test"

# rulesync template or cross-format conversion (requires rulesync):
npx ownctx install ../my-template --dry-run --yes --harness claudecode,codexcli --rulesync-install repo
npx ownctx install ../my-template --dry-run --yes --harness antigravity-cli --mode native
```

Add `--json` to inspect the machine-readable plan on stdout. To test real writes, shared JSON merging, and module
toggling, apply once in the scratch repo and run `module remove` and `module add`:

```sh
npx ownctx install ../my-template --yes --trust --modules review
npx ownctx module remove review --yes
npx ownctx module add review --yes --trust
```

`--trust` is required with `--yes` when a non-official template writes scripts, hooks, permissions, MCP servers,
commands, checks, workflows, or model entries.

### Common refusals

`ownctx` writes nothing and reports the file and reason when:

- `manifest.json` fails schema validation, `ownctx` excludes the running CLI, or `format` is missing or invalid;
- `files/` is empty, a file under `files/` matches no explicit `files[]` entry, or an entry matches no file;
- a rendered path escapes the project root (such as a variable containing `..`);
- static Liquid validation finds a syntax error, undeclared variable, `ownctx.layout.*` in a native template, or unknown
  `ownctx.*` key:

  ```text
  ownctx: files/CLAUDE.md: undefined variable: owner, line:9, col:35
  ```

- a `--var` value fails type, `pattern`, `choices`, or `folder` rules (exit `2`);
- `rulesync` refuses a file during its pre-write dry run.

## Test 3-way upgrades with `upgrade --diff`

Because `ownctx` pins local folder templates by their Git tree hash in `.ownctx/record.json` and stores the rendered
baseline in `.ownctx/bases/<id>.json` for 3-way merges, keep your template in a Git repository when testing upgrades:

1. Commit version `1.0.0` of your template in its Git repository.
2. Render it into a scratch repository (`npx ownctx install ../my-template --yes --trust`) and commit the scratch files.
3. Edit a rendered file in the scratch repository, then update the template, bump `version` in `manifest.json`, and
   commit the template change.
4. Preview the 3-way merge from the scratch repository:

   ```sh
   npx ownctx upgrade --diff
   ```

Example diff output:

```diff
--- CLAUDE.md
+++ CLAUDE.md
@@ -1,3 +1,4 @@
 # acme — working rules

 - Run `npm test` before you say a change is done.
+- Keep pull requests focused on one change.
```

If a local template sits outside Git and changes after `install`, `upgrade` refuses because it cannot reconstruct the
recorded tree.

## Offer a template inside a repository

Copy or author your template under `.ownctx/templates/<id>/` inside a repository and run `npx ownctx templates`. Valid
local templates appear after the official templates; invalid manifests appear under skipped entries with their reason.

## Version and compatibility policy

`version` in `manifest.json` follows semantic versioning (`MAJOR.MINOR.PATCH`):

- **Patch**: bug fixes or wording updates.
- **Minor**: additive files, modules, or variables with defaults.
- **Major**: breaking changes requiring user attention (such as renamed skills or removed variables).

How `npx ownctx upgrade` advances depends on the source recorded in `.ownctx/record.json` or
`.ownctx/record.local.json`:

- **npm**: moves to the latest version in the recorded major; users cross majors with `npx ownctx upgrade --to <version>`
  or `--to latest`.
- **Git**: moves to the head commit of the tracked ref (branch or tag).
- **Local folder**: moves to the folder's current files.

`ownctx` maintains major-line template compatibility across `1.x`:

- Set `"ownctx": ">=1.0.0 <2.0.0"` for templates targeting `ownctx` `1.0`.
- Set `"ownctx": ">=1.1.0 <2.0.0"` if your template uses a manifest key or engine capability added in `1.1`.

If a user's CLI version falls outside `manifest.ownctx`, `ownctx` refuses before rendering and prints the upgrade and
`npx ownctx@<version>` commands needed to render your template.

## Ship your template

### Local folder

```sh
npx ownctx install ./my-template
```

Keep the folder in Git and commit each release so `.ownctx/record*.json`'s recorded Git tree hash remains reproducible
on later `module`, `mode`, `reconfigure`, and `upgrade` runs.

### npm package

```sh
npx ownctx install @acme/template-kit
```

- Place `manifest.json` and `files/` at the package root.
- Keep `version` in `package.json` equal to `version` in `manifest.json`.
- Users reference `@<scope>/<name>`, `<package>`, or `npm:<package>` (with optional `@<range>`). Use `npm:<package>` if
  an unscoped name collides with an official template ID or when the official catalog is unreachable.
- `ownctx` runs `npm pack --ignore-scripts` from the user's project root, so `.npmrc` registries and auth apply (including
  private packages) and no package script executes.
- The `@ownctx` npm scope and `gh:ownctx/*` GitHub organization are reserved for official templates.

### Git repository

```sh
npx ownctx install gh:acme/templates/kit#main
```

Any Git URL with an optional `#<ref>` (branch or tag) works; `<path>` selects a subfolder. Omitting `#<ref>` follows the
default branch. Point users at a branch for rolling updates or at a tag to pin a release. Because `git` never prompts,
private repositories require an SSH key or Git credential helper.

## Non-official template trust preview

Before `install`, `upgrade`, `module add`, or `reconfigure` writes files from any template outside official `ownctx`
origins (`@ownctx/*` and `gh:ownctx/*`), `ownctx`
lists every added or changed non-Markdown file (as `file` in native templates and unknown `.rulesync/` paths) plus
Rulesync scripts, hooks, permissions, MCP servers, commands, checks, workflows, and model entries so users review what
runs before confirming (or passing `--yes --trust`). Keep those entries minimal and clear. For threat scope and
vulnerability reporting, see the
[Security policy](https://github.com/ownctx/.github/blob/main/SECURITY.md).

## List in a catalog

A catalog lists templates for `npx ownctx templates` and interactive `install`; selecting an entry records its underlying
source directly in `.ownctx/record*.json` so later commands never read the catalog.

To submit your template to the community catalog
([`ownctx/catalog`](https://github.com/ownctx/catalog)), open a pull request adding
`templates/<namespace>/<format>/<id>.json` (touching one namespace) with a Conventional Commits title such as
`feat: add alice/api-rules`:

```json
{
  "$schema": "https://raw.githubusercontent.com/ownctx/cli/main/schemas/catalog-entry.json",
  "source": "gh:alice/api-rules",
  "description": "API design rules and review checklist.",
  "scope": "project",
  "categories": ["backend", "rules"],
  "tags": ["api", "rest"],
  "license": "MIT"
}
```

- `<namespace>` is your lowercase GitHub login or organization name; `<format>` and `<id>` match `manifest.json` (a
  format port adds a second file under the other format folder).
- Omit any version from `source` (`gh:<org>/<repo>[/<path>]`, `@<scope>/<name>`, or `npm:<package>`), pick `categories`
  from `catalog.json`, and set optional `scope`, `tags`, and SPDX `license`.
- Commit your new entry on the branch first, then preview it locally:

  ```sh
  OWNCTX_CATALOGS="file://$PWD#$(git branch --show-current)" npx ownctx templates --refresh
  ```

  Or preview a pushed fork branch with `gh:<you>/catalog#<branch>`.

See [Host a catalog repository](catalog-repository.md) for the full schema layout, caching rules, and copyable CI
workflows for organization catalogs.
