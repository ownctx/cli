# ci-release-please-workflow — spec

## Problem

`CHANGELOG.md` contains a duplicate trailing `## Changelog` heading from `v1.0.0` while still being spellchecked by `cspell` (risking release PR gate failures on commit subjects), and contributor docs do not explain how GitHub's blank squash-merge commit body interacts with `BREAKING CHANGE:`, `Release-As:`, `BEGIN_COMMIT_OVERRIDE`, native workflow re-runs (`Re-run all jobs` / `gh run rerun`), `BEHIND` release PRs under `protect-main`, and `[package]` vs `[repository]` commit types.

## Requirements

### Clean generated changelog and spellcheck isolation
- Scenario: Duplicate trailing changelog heading removed
  - WHEN `CHANGELOG.md` is read
  - THEN the stray trailing `## Changelog` heading at the end of `CHANGELOG.md` is removed while preserving the `# Changelog` header and `1.0.0` entry intact.
- Scenario: Changelog ignored by spellcheck
  - WHEN `cspell` runs (`npm run gate:changed -- spellcheck`)
  - THEN `CHANGELOG.md` is listed in `cspell.json` `ignorePaths` so Release Please generated commit titles cannot fail `spellcheck` on release PRs.

### Contributor and maintainer release guidance
- Scenario: Maintainer release docs cover squash-merge, override, and re-run mechanics
  - WHEN a contributor or maintainer reads `CONTRIBUTING.md` (`## Gate and pull requests` and `## Releases (maintainers)`)
  - THEN it documents:
    - minimal default Release Please visibility (`feat`, `fix`, `perf`, `revert` visible; `docs`, `chore`, `refactor`, `ci`, `test`, `build`, `style` hidden),
    - `[package]` user-facing changes (including `docs/templates/` and `schemas/`) use `feat:`/`fix:` while `[repository]` changes use hidden types (`docs:`/`chore:`/`refactor:`/`ci:`/`test:`),
    - GitHub squash merges discard branch commit bodies (`squash_merge_commit_message: "BLANK"`), so breaking changes use `!` in the PR title (or `BEGIN_COMMIT_OVERRIDE` in the PR body),
    - retroactive changelog fixes and version overrides place `Release-As: x.y.z` or rewritten conventional commits **inside** a `BEGIN_COMMIT_OVERRIDE` / `END_COMMIT_OVERRIDE` block in the merged PR body (or enter `Release-As: x.y.z` in the squash commit body at merge time; bare `Release-As:` lines in a PR body are ignored), followed by re-running the latest `release` workflow run on `main` via GitHub's **Re-run all jobs** button or `gh run rerun <run-id>`,
    - updating a `BEHIND` release PR manually via GitHub's **Update branch** button before merging under `protect-main`.
- Scenario: PR template reminds authors about changelog-facing titles and overrides
  - WHEN a contributor opens a pull request using `.github/pull_request_template.md`
  - THEN a brief HTML comment reminds them that the PR title becomes the squash commit read by Release Please (`feat`/`fix`/`perf`/`revert` appear in `CHANGELOG.md`, `!` marks breaking changes) and points to `BEGIN_COMMIT_OVERRIDE` for release-note adjustments.

## Non-goals

- Modifying `.github/workflows/release.yml` (keep `on: push: branches: [main]` only — avoids introducing `workflow_dispatch:` attack surface or a separate GitHub Environment when native **Re-run all jobs** / `gh run rerun` already covers manual re-runs).
- Changing `release-please-config.json` defaults (`changelog-sections`, `always-update`, `exclude-paths`, `sentence-case`, `include-commit-authors`, or `changelog-type`) — developer chose minimal defaults.
- Ignoring `CHANGELOG.md` in `.markdownlint-cli2.jsonc` — keep existing `markdownlint` coverage (`MD024: { "siblings_only": true }`).
- Modifying `.github/dependabot.yml` groups or `.github/workflows/title.yml` — deferred by developer.
- Modifying any `[package]` runtime code (`src/`) or living capability specs (`specs/`).

## Checks

| Scenario | Test, command, or read |
| --- | --- |
| Duplicate trailing changelog heading removed | read of `CHANGELOG.md` + `npm run gate:changed -- markdownlint` |
| Changelog ignored by spellcheck | read of `cspell.json` + `npm run gate:changed -- spellcheck` |
| Maintainer release docs cover squash-merge, override, and re-run mechanics | read of `CONTRIBUTING.md` + `npm run gate:changed -- spellcheck markdownlint` |
| PR template reminds authors about changelog-facing titles and overrides | read of `.github/pull_request_template.md` + `npm run gate:changed -- spellcheck markdownlint` |
