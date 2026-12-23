---
type: chore
status: approved
summary: Clean duplicate changelog heading, ignore CHANGELOG.md in cspell, and document Release Please squash-merge, override, and re-run rules.
paths: [CHANGELOG.md, cspell.json, CONTRIBUTING.md, .github/pull_request_template.md]
topics: [ci, docs, release-please, changelog, cspell]
---

# ci-release-please-workflow

## Summary

`CHANGELOG.md` contained a stray trailing `## Changelog` heading from `v1.0.0` while still being spellchecked by `cspell`, and contributor docs did not cover how GitHub's blank squash-merge bodies affect Release Please. This change removes the duplicate heading, adds `CHANGELOG.md` to `cspell.json` `ignorePaths`, and documents Release Please commit visibility, `BEGIN_COMMIT_OVERRIDE` / `Release-As`, native workflow re-runs, and `BEHIND` release PR updates in `CONTRIBUTING.md` and `.github/pull_request_template.md`.

## Approach

- Keep Release Please on minimal defaults (`feat`, `fix`, `perf`, `revert` visible; plain headings) and leave `release-please-config.json` unchanged — keeps the npm changelog user-focused without opening patch releases for `[repository]` maintenance; expanded `changelog-sections` and extra formatting flags were set aside.
- Keep `.github/workflows/release.yml` triggered only on `push` to `main` and document GitHub's **Re-run all jobs** / `gh run rerun <run-id>` — avoids adding a `workflow_dispatch` attack surface or a separate GitHub Environment for manual re-runs.
- Ignore `CHANGELOG.md` in `cspell.json` while keeping `markdownlint` active — prevents Release Please commit subjects from failing spellcheck on release PRs without weakening Markdown validation (`MD024` already uses `siblings_only: true`).

## Review

- `CONTRIBUTING.md` (`PR titles` and `## Releases (maintainers)`) — verify accuracy of `[package]` vs `[repository]` commit types, `squash_merge_commit_message: "BLANK"`, `BEGIN_COMMIT_OVERRIDE` / `Release-As`, native re-runs, and `protect-main` `BEHIND` guidance.
- `.github/pull_request_template.md` — verify the top HTML comment stays concise and defers full policy details to `CONTRIBUTING.md`.
- `CHANGELOG.md` and `cspell.json` — verify the `1.0.0` entry stays intact and `CHANGELOG.md` is ignored by `cspell`.
