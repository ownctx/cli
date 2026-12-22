---
type: feat
status: approved
summary: Rebalance documentation across ownctx repositories with a dedicated command guide, centralized org security policy, and exposed catalog-entry CLI schema.
paths: [src/features/docs, src/commands, docs, .rulesync/rules/docs.md, specs]
topics: [templates-and-catalogs, user-configuration, docs, catalog, templates, security]
---

# rebalance-docs-and-repos

## Summary

Following the extraction of official templates into `ownctx/templates`, this change rebalances documentation ownership and readability across `ownctx/cli`, `ownctx/.github`, `ownctx/templates`, and `ownctx/catalog`, and exposes the bundled `schemas/catalog-entry.json` via `ownctx docs schema catalog-entry`. `README.md` now leads with plain-English strengths and a scannable 14-command overview backed by a new `docs/commands.md` hub aligned with every `--help` footer, workflow and authoring guides trim duplicated reference dumps in favor of explicit step-by-step explanations, and `SECURITY.md` is centralized in `ownctx/.github`.

## Approach

- Kept `schemas/`, `scripts/docs*.ts`, `brand/`, and `assets/` in `ownctx/cli` rather than relocating them across repositories, preserving published `1.0.0` npmjs asset URLs and avoiding cross-repo build coupling.
- Added a dedicated `docs/commands.md` hub (rather than expanding `README.md` or a separate doc site) and pointed every subcommand `--help` footer to `docs/commands.md#<cmd>` so each command is independently discoverable in GitHub-native Markdown.
- Centralized `SECURITY.md` in `ownctx/.github` and deleted the duplicate `ownctx/cli/SECURITY.md` so GitHub's organization default applies cleanly across all four repositories.
- Updated `.rulesync/rules/docs.md` to codify plain-English terminology (reserving `harness` for CLI flags and record fields), explicit zero-implicit-step workflows, and no duplicated flag/schema walls in guides.

## Review

- Start with `README.md`, `docs/commands.md`, and `.rulesync/rules/docs.md` for editorial tone, progressive disclosure, and alignment with the 7 core value pillars.
- Check `src/features/docs/docs.ts`, `src/commands/program-*.ts`, and `docs/templates/*.md` for `catalog-entry` schema wiring, `--help` anchor accuracy, and full GitHub URLs in npm-bundled topics.
- Check `docs/getting-started.md`, `docs/modes.md`, `docs/modules.md`, `docs/upgrade.md`, and `docs/teams.md` for accurate CLI output snippets and preserved `#configure-and-distribute-settings` / enterprise MDM coverage.
- Coordinated sibling PRs live on branch `docs/rebalance-docs-and-repos` in `ownctx/.github`, `ownctx/templates`, and `ownctx/catalog`.

## Verification

- `npm run gate` (`9 passed, 0 failed, 0 skipped`, including `test:core`, `test:commands`, `test:e2e`, `docs:check`, `markdownlint`, `spellcheck`, and `context:budget`).
- Packed CLI strict validation (`node dist/cli.mjs validate <dir> --strict`) passed on `../templates/rulesync/spec-driven` and `../templates/rulesync/template-author`.
- Packed CLI catalog check (`node dist/cli.mjs templates --refresh --json`) against `../catalog` returned 2 entries with 0 skipped and 0 unreachable.
