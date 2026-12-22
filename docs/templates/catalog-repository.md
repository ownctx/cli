# Host a catalog repository

A catalog is a Git repository that lists templates for `npx ownctx templates` and interactive `ownctx install`. Picking
a catalog entry pins its underlying template source directly in `.ownctx/record.json` (or `.ownctx/record.local.json`),
so later commands never read the catalog. The built-in catalog (`gh:ownctx/catalog`) and organization
catalogs ([Teams and organizations](https://github.com/ownctx/cli/blob/main/docs/teams.md#declare-organization-catalogs)) share this layout.

## Repository layout

```text
catalog.json
templates/
  <namespace>/
    <format>/
      <id>.json
```

`catalog.json` at the repository root defines the catalog `name` (displayed in the `CATALOG` column), `description`, and
closed `categories` list:

```json
{
  "name": "Acme",
  "description": "Templates maintained by Acme teams.",
  "categories": ["backend", "mobile", "data", "testing"]
}
```

Add one JSON file per template at `templates/<namespace>/<format>/<id>.json`:

- `<namespace>` owns the entry (a lowercase GitHub login, organization, or team name using letters, digits, and
  hyphens).
- `<format>` matches `manifest.json` (`rulesync` or any lowercase native agent ID such as `claudecode`,
  `antigravity-cli`, `codexcli`, `windsurf`, or `orca`). Format ports share `<namespace>` and `<id>` across format
  folders.
- `<id>` matches `manifest.json`.

The listing displays the entry as `<namespace>/<id>`:

```json
{
  "source": "@acme/template-api",
  "description": "Rules and checks for Acme HTTP services.",
  "scope": "project",
  "categories": ["backend", "testing"],
  "tags": ["node", "openapi"],
  "license": "MIT"
}
```

Omit any version from `source`: `install` resolves and pins the latest version, and `ownctx upgrade` follows that pin, so
template releases require no catalog pull requests. Set optional `"scope"` to `"project"` (default), `"user"`, or
`"both"` so `npx ownctx templates --scope <project|user>` and interactive `install` filter entries by target scope.
Point `"$schema"` at `schemas/catalog.json` or `schemas/catalog-entry.json` from the `ownctx` package, or inspect either
schema directly from the CLI with `npx ownctx docs schema catalog` and `npx ownctx docs schema catalog-entry`. For
command usage and flags, see
[CLI commands (`templates`)](https://github.com/ownctx/cli/blob/main/docs/commands.md#templates) (or run
`npx ownctx templates --help`) and [CLI reference](https://github.com/ownctx/cli/blob/main/docs/reference.md#the-catalog-files).

Invalid catalog files appear as skipped with their reason while valid entries stay listed.

## How `ownctx` fetches and caches catalogs

`ownctx` shallow-clones each catalog at its configured `#<ref>` (or default branch) and caches one snapshot per catalog:

- **Linux**: `~/.cache/ownctx/catalogs/`
- **macOS**: `~/Library/Caches/ownctx/catalogs/`
- **Windows**: `%LOCALAPPDATA%\ownctx\catalogs\`

Caches refresh after 24 hours or on `npx ownctx templates --refresh`. If a fetch fails, `ownctx` falls back to the last
cached copy with its timestamp (counting the failed attempt toward the 24-hour interval). Because `git` never prompts,
private catalogs require an SSH key or Git credential helper.

## Copyable `README.md`

````markdown
# <Catalog name>

Templates maintained by <team> for [ownctx](https://github.com/ownctx/cli), listed by `ownctx templates` and
`ownctx install`.

## Find and render a template

```sh
npx ownctx templates --category testing
npx ownctx templates --author <namespace> --format claudecode
npx ownctx templates --scope user
```

Each row shows `<namespace>/<id>`, format, scope, catalog, categories, agent fit, and the `install` command to run:

```sh
npx ownctx install <source>
```

Pass the template source, not the catalog name. Non-official templates preview any scripts, hooks, or tool configs
before writing.

## Add a template

See `CONTRIBUTING.md` in this repository.
````

## Copyable `CONTRIBUTING.md`

````markdown
# Add a template to <catalog name>

1. Fork this repository and add `templates/<namespace>/<format>/<id>.json`:
   - `<namespace>` is your lowercase GitHub login or organization name.
   - `<format>` and `<id>` match your template's `manifest.json`.
2. Example (`templates/alice/claudecode/api-rules.json`):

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

   Omit any version from `source`: use `gh:<org>/<repo>[/<path>]` (optional `#<branch>`) or an npm package
   (`@<scope>/<name>` or `npm:<package>`). Pick `categories` from `catalog.json`; `scope` defaults to `"project"`
   (or `"user"` / `"both"`).

3. Commit your entry on a branch, then preview it locally before opening a pull request:

   ```sh
   OWNCTX_CATALOGS="file://$PWD#$(git branch --show-current)" npx ownctx templates --refresh
   ```

   To preview a pushed fork branch instead, use `gh:<you>/catalog#<branch>`.

4. Open a pull request touching one namespace with a Conventional Commits title (for example,
   `feat: add alice/api-rules`). CI validates every file against the schemas and checks the namespace.

To move or remove an entry, open a pull request on the same namespace.
````

## Copyable CI workflow

Save as `.github/workflows/entries.yml` and pin each action to a full commit SHA. The `files` job loads the pull request
commit through `ownctx templates --refresh --json` and fails on any skipped or unreachable entry. The `namespace` job
ensures pull requests touch one namespace matching the author's login; drop `namespace` in an organization catalog where
`CODEOWNERS` enforces team ownership.

```yaml
name: entries
on: pull_request
permissions:
  contents: read
jobs:
  files:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - name: Validate catalog entries with ownctx
        run: |
          mkdir -p "$RUNNER_TEMP/config/ownctx"
          printf '{"catalogs":["file://%s#%s"]}\n' "$PWD" "$GITHUB_SHA" > "$RUNNER_TEMP/config/ownctx/config.json"
          XDG_CONFIG_HOME="$RUNNER_TEMP/config" npx --yes ownctx templates --refresh --json > listing.json
          node -e '
            const { report } = JSON.parse(require("fs").readFileSync("listing.json", "utf8"));
            for (const { id, reason } of report.skipped) console.error(`${id}: ${reason}`);
            for (const { location, reason } of report.unreachable) console.error(`${location}: ${reason}`);
            process.exitCode = report.skipped.length + report.unreachable.length > 0 ? 1 : 0;
          '
  namespace:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0
          persist-credentials: false
      - name: Enforce single author namespace
        env:
          BASE: ${{ github.event.pull_request.base.sha }}
          AUTHOR: ${{ github.event.pull_request.user.login }}
        run: |
          changed=$(git diff --name-only "$BASE"...HEAD)
          entries=$(printf '%s\n' "$changed" | grep '^templates/' || true)
          [ -z "$entries" ] && exit 0
          if printf '%s\n' "$changed" | grep -qv '^templates/'; then
            echo "change entries apart from the rest of the repository"; exit 1
          fi
          namespaces=$(printf '%s\n' "$entries" | cut -d/ -f2 | sort -u)
          if [ "$(printf '%s\n' "$namespaces" | wc -l)" -ne 1 ]; then
            echo "touch one namespace: $namespaces"; exit 1
          fi
          login=$(printf '%s' "$AUTHOR" | tr '[:upper:]' '[:lower:]')
          if [ "$namespaces" != "$login" ]; then
            echo "::warning::namespace $namespaces is not $AUTHOR's login: a maintainer confirms the organization"
          fi
```
