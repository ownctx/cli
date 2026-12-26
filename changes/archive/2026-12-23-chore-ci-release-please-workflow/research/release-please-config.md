# Research — Release Please v17 config, overrides & edge cases

Target versions: `googleapis/release-please-action@v5.0.4` (`release-please@17.13.1`), `amannn/action-semantic-pull-request@v6.1.4`. Verified against `googleapis/release-please` source (`main` / v17.x) and local repository config on `2026-12-23`.

## Verdicts on Hypotheses

### H1 — Built-in option to include `docs`/`refactor` in `CHANGELOG.md` only when a `feat`/`fix` triggers a release (without opening a standalone patch PR)?
- **REFUTED.**
- In `src/strategies/base.ts` (`buildReleasePullRequest`), Release Please builds `releaseNotesBody` using `changelogSections` and skips creating a PR only when `this.changelogEmpty(releaseNotesBody)` is true. Any type with `"hidden": false` renders a non-empty changelog, and `DefaultVersioningStrategy` (`src/versioning-strategies/default.ts`) returns `PatchVersionUpdate` whenever no breaking change or `feat` is present.
- Consequence: setting `"hidden": false` on `docs`, `refactor`, or `chore` will open a standalone patch release PR whenever a commit of that type lands on `main`.
- Source: `googleapis/release-please` `src/strategies/base.ts`, `src/versioning-strategies/default.ts`, `src/changelog-notes/default.ts`.

### H2 — Editing a merged PR's GitHub body to add `BEGIN_COMMIT_OVERRIDE` retroactively updates the open Release Please PR?
- **SUPPORTED (with caveats).**
- Syntax (plain text or inside an HTML comment):
  ```markdown
  BEGIN_COMMIT_OVERRIDE
  feat(scope): override subject for changelog
  END_COMMIT_OVERRIDE
  ```
- Works cleanly with `ownctx/cli`'s **squash-merge-only** setup (`allow_squash_merge: true`, `squash_merge_commit_title: "PR_TITLE"`, `squash_merge_commit_message: "BLANK"`), because Release Please reads the PR body via GitHub API unless `"ignore-pull-request-overrides": true` is set.
- **Crucial caveat #1**: Editing a PR body does **not** automatically trigger `.github/workflows/release.yml` (which triggers on `push` to `main`). Two ways to force a re-run without a dummy commit:
  1. **Native GitHub Actions re-run (zero config, zero new attack surface)**: click **Re-run all jobs** (or `gh run rerun <id>`) on the latest `release` workflow run on `main` (valid within 30 days). It runs the reviewed `main` workflow YAML, mints a fresh App token, and fetches live PR bodies from GitHub API. Matches `googleapis/release-please-action` official README (`on: push: branches: [main]` only).
  2. **`workflow_dispatch:` trigger**: adds a dedicated **Run workflow** button (works even >30 days after the last push), **but** in GitHub Actions `workflow_dispatch` runs the YAML from whichever branch is selected in the UI. With repo-level `secrets.RELEASE_APP_PRIVATE_KEY`, any write collaborator could edit `release.yml` on an unreviewed branch to bypass `if: github.ref == 'refs/heads/main'` unless the secret is isolated in a `main`-only GitHub Environment (same pattern as `environment: npm` on `jobs.publish`).
- **Crucial caveat #2 (discovered via `gh api`)**: Because the repository uses `squash_merge_commit_message: "BLANK"`, any `BREAKING CHANGE:` or `Release-As:` footers placed in branch commit messages are **stripped on squash merge**! Breaking changes must either use `!` in the PR title (e.g., `feat!: ...`), be typed into the squash commit body at merge time, or use `BEGIN_COMMIT_OVERRIDE` in the PR body.
- `BEGIN_NESTED_COMMIT` / `END_NESTED_COMMIT` allows embedding multiple distinct conventional commits in one PR; `Release-As: x.y.z` forces a specific version bump.
- Source: `googleapis/release-please` docs & `src/manifest.ts` (`ignorePullRequestOverrides`).

### H3 — Built-in `sentence-case` plugin behavior & caveats
- **SUPPORTED (with caveats).**
- Declared at root level `"plugins": ["sentence-case"]` in `release-please-config.json`. Capitalizes the first word of conventional commit subjects while preserving known proper nouns (`gRPC`, `OpenSSL`, etc.).
- Caveats: leaves `BREAKING CHANGE:` notes lowercase; can awkwardly capitalize technical identifiers/CLI subcommands at the start of subjects (e.g., `ownctx` → `Ownctx` unless in its allowlist).

### H4 — `changelog-type: "github"` vs `"default"`
- **VERIFIED AT SOURCE (`src/changelog-notes/github.ts`).**
- `GitHubChangelogNotes.buildNotes` completely ignores `_commits` and calls GitHub's `generateReleaseNotes` API (driven by `.github/release.yml` / PR labels), wrapping the output in `## ${version} (${date})\n\n${body}` and writing it into `CHANGELOG.md`.
- SemVer calculation still runs via `DefaultVersioningStrategy` on Conventional Commits.
- Trade-off: loses deterministic Conventional Commit grouping (`changelog-sections`, `BEGIN_COMMIT_OVERRIDE` formatting, `sentence-case`) and requires maintaining `.github/release.yml` + PR labels; also injects `@username` handles into `CHANGELOG.md` (which conflicts with `cspell` unless `CHANGELOG.md` is ignored).

### H5 — `always-update: true` vs `BEHIND` state on protected `main`
- **PARTIAL (solves `BEHIND`, real trade-offs verified against `protect-main` ruleset).**
- Verified in `ownctx/cli` ruleset `protect-main` (`30236004`): `strict_required_status_checks_policy: true`, `required_approving_review_count: 1`, `dismiss_stale_reviews_on_push: true`.
- With `always-update: false` (default): any `chore`/`docs`/`refactor`/`ci` merge leaves the open release PR `BEHIND` and blocked until updated manually ("Update branch") — zero wasted CI runs on non-release commits.
- With `always-update: true`: Release Please pushes a fresh commit to the release PR on every push to `main` — keeps the PR up-to-date automatically, **at the cost of** running full PR CI (`test (node 26)`, `zizmor`, `title`) on every merge to `main`, dismissing any prior approval on the release PR, and overwriting any manual edits to the release PR.

### H6 — Manual edits to the Release Please PR before merging
- **PARTIAL (fragile).**
- When the release PR (`autorelease: pending`) is merged, Release Please creates the GitHub Release from the merged PR's body.
- However, any run of Release Please before merge overwrites manual edits to the PR body and `CHANGELOG.md`. Durable corrections belong in `BEGIN_COMMIT_OVERRIDE` on the source PR(s).

### Additional source-verified capabilities discovered

- **`exclude-paths` (`src/util/commit-exclude.ts`)**: skips any commit whose touched files ALL fall inside listed **directories** (`file.indexOf(path + "/") === 0`; directories only, no globs or root files). For `ownctx/cli`, could guard `[repository]`-only directories (`.github`, `.rulesync`, `.ownctx`, `changes`, `specs`, `scripts`, `config`, `test`, `brand`, `assets`) so an accidental `feat:`/`fix:` touching only workshop files never triggers an npm release. Note: `docs/` mixes `[package]` (`docs/templates/`) and `[repository]` (`docs/*.md`), so `docs/` cannot be excluded wholesale.
- **Duplicate `## Changelog` in `CHANGELOG.md:10` (`src/updaters/changelog.ts`)**: caused on initial `v1.0.0` release because `CHANGELOG.md` originally contained `# Changelog` without a version header (`DEFAULT_VERSION_HEADER_REGEX` didn't match, so `adjustHeaders` converted it to `## Changelog` and appended it). Removing line 10 once fixes it permanently.
- **`CHANGELOG.md` vs linters**: `vite.config.ts:81` ignores `CHANGELOG.md` in `oxfmt`, but `.markdownlint-cli2.jsonc` and `cspell.json` still lint it. `cspell` in particular can break CI on a Release Please PR if any commit subject contains an unindexed package/tool name or `@username` (if `include-commit-authors: true`).

## Overlooked requirements & leads (OPTIONAL / NOT a requirement)

1. **`workflow_dispatch:` in `.github/workflows/release.yml`**: enables one-click re-runs after editing a merged PR's `BEGIN_COMMIT_OVERRIDE` without dummy commits to `main`.
2. **Duplicate `## Changelog` cleanup (`CHANGELOG.md:10`)**: one-line artifact left by `v1.0.0` initial release.
3. **`cspell.json` / `.markdownlint-cli2.jsonc` handling of `CHANGELOG.md`**: prevents generated release notes from tripping `spellcheck` or `markdownlint` during a release PR.
4. **`exclude-paths` for `[repository]`-only directories**: prevents commits touching only workshop directories (`.github`, `.rulesync`, `changes`, `specs`, `test`, `scripts`, `config`, `brand`, `assets`) from accidentally triggering a `[package]` npm release.
5. **Documenting `squash_merge_commit_message: "BLANK"` impact on `BREAKING CHANGE:` / `Release-As:`**: footers in branch commits are stripped on squash merge; maintainers must use `!` in PR titles or `BEGIN_COMMIT_OVERRIDE` in the PR body.
