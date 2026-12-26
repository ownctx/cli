# Code map — Release Please & release workflow

Mapped on `main` @ `92a8ba6dff4c113c2c6f2c1dec86732497891ca5` (`2026-12-23`).

## Area and incumbent

- `release-please-config.json:1-9` — single root package `"."`, `release-type: "node"`, `include-component-in-tag: false`, `initial-version: "1.0.0"`, all other options default (`changelog-sections` unset, `always-update: false`, `changelog-type: "default"`).
- `.release-please-manifest.json:1-3` — tracks `".": "1.0.0"`.
- `CHANGELOG.md:1-10` — generated for `1.0.0`; contains a trailing duplicate `## Changelog` heading at line 10 left over from the initial release PR (`e4acb06`).
- `.github/workflows/release.yml:1-96` — triggered only on `push` to `main` (no `workflow_dispatch`), `concurrency: release` (`cancel-in-progress: false`).
  - `release-please`: mints a GitHub App token (`actions/create-github-app-token@v3.5.0`, lines 26–33) with `contents: write` and `pull-requests: write`, then runs `googleapis/release-please-action@v5.0.4` (`release-please` `17.13.1`, lines 34–39).
  - `build` (on `release_created == 'true'`): checks out `tag_name`, `npm ci`, `vp run context`, `npm run gate`, `npm pack`, uploads `ownctx-[0-9]*.tgz` (`cache: false`).
  - `publish`: downloads artifact and runs `npm stage publish ./package/*.tgz --access public --provenance` with `id-token: write` under `environment: npm`.
- `.github/workflows/title.yml:1-21` — runs `amannn/action-semantic-pull-request@v6.1.4` with all default inputs on `pull_request` `[opened, edited, synchronize, reopened]` (`concurrency: title-${{ github.ref }}`, `cancel-in-progress: true`).
- `.github/workflows/ci.yml:1-134` — runs `test` (`npm run gate`; Node `26` on PRs, `["24.15.0", "26"]` on `main`/manual), `zizmor` (`gh-actions-lock` verify + `zizmor-action`), `audit` (non-PR), and required rollup job `ci`.
- `.github/dependabot.yml:1-47` — weekly `npm` (`cooldown: 7d / 30d major`, prefix `chore(deps)`, ignores semver-major for `@types/node` and `rulesync`, groups all `development` minor/patch in `dev-dependencies`, `npm-security` excludes those two) and `github-actions` (`cooldown: 7d`, prefix `chore(ci)`).
- `.github/pull_request_template.md:1-25` — sections: Summary, Approach, Review, Verification, Breaking changes, Follow-ups (no mention of Conventional Commit types or `BEGIN_COMMIT_OVERRIDE`).
- `CONTRIBUTING.md:38-72` — documents required checks (`ci`, `title`), `gh actions-lock`, squash-merge PR titles, `## Releases (maintainers)` (`release-please`, `npm stage publish` + 2FA approval, Dependabot `chore(deps):` vs `fix(deps):` retitling).

## Remote GitHub repository settings (verified via `gh api`)

- Merge strategy: `allow_squash_merge: true`, `allow_merge_commit: false`, `allow_rebase_merge: false`, `delete_branch_on_merge: true`.
- Squash commit format: `squash_merge_commit_title: "PR_TITLE"`, `squash_merge_commit_message: "BLANK"`.
- Ruleset `protect-main` (active):
  - `required_linear_history`, `allowed_merge_methods: ["squash"]`, `required_approving_review_count: 1`, `dismiss_stale_reviews_on_push: true`, `required_review_thread_resolution: true`.
  - `required_status_checks`: `ci`, `title` with **`strict_required_status_checks_policy: true`** (PRs in `BEHIND` state cannot merge until updated).
- Ruleset `protect-release-tags` (active): blocks deletion, non-fast-forward, creation, and update (presumably bypassed by the release GitHub App).

## Reusable primitives & linters

- `vite.config.ts:74-90` — `fmt.ignorePatterns` ignores `CHANGELOG.md` (comment lines 77–78: `release-please` writes `CHANGELOG.md`).
- `.markdownlint-cli2.jsonc:1-22` — lints `**/*.md`; does **not** ignore `CHANGELOG.md`; sets `"MD024": { "siblings_only": true }` (line 6) specifically for changelog headings.
- `cspell.json:1-156` — lints `**/*.{ts,mts,md}`; does **not** ignore `CHANGELOG.md` (line 10).
- `knip.json:1-6` — TypeScript only; unaffected by markdown/JSON configs.
- `config/run.ts:47-60,72-108` — `e2eReads` includes `"CHANGELOG.md"` (line 53); gate runs `check`, `knip`, `spellcheck`, `markdownlint`, `docs:check`, `context:budget`, `test:core`, `test:commands`, `test:e2e`.

## Blast radius & 1-hop contracts

- `package.json:44-49` — `"files"` ships `dist`, `schemas`, `docs/templates`, and `"CHANGELOG.md"` (line 48) in the npm tarball.
- `.github/workflows/actions.lock:1-86` — any `uses:` edit in `.github/workflows/*.yml` requires re-running `gh actions-lock` for `zizmor` to pass.
- `vite.config.ts:10-46` — `bundled` allowlist of 36 runtime packages bundled into `dist/` (all live in `package.json` `devDependencies` because `dependencies` is intentionally empty).
- `README.md:47,102` — references Conventional Commits and links to `CHANGELOG.md`.
- `CONTRIBUTING.md:78` — glossary classifies `CHANGELOG.md` under `[package]`.

## Tests & fixtures

- `test/after-edit.test.ts:47-67` — verifies PostToolUse hook (`scripts/after-edit.ts`) leaves `CHANGELOG.md` untouched silently (line 56).
- `test/e2e/package.test.ts:76-96` — verifies `CHANGELOG.md` is tracked and packed into the npm tarball (lines 77, 92).

## Applicable rules

- `.rulesync/rules/project.md:1-70` — `[package]` vs `[repository]` boundary, zero-dep `dist/` bundle, Conventional Commits, gate & required checks (`ci`, `title`), `zizmor` + `actions.lock`.

## History and constraints

- `e4acb06` (`v1.0.0`, PR #1): initial Release Please release left duplicate trailing `## Changelog` in `CHANGELOG.md:10`.
- `cde6108` (`refactor: migrate CLI to dedicated ownctx/templates repository`, PR #10): verified via `changes/archive/2026-12-22-refactor-extract-official-templates/digest.md:19-21` and `git show --stat cde6108` to have **zero CLI runtime changes** (all `src/` edits were `*.test.ts`). Its omission from `v1.1.0` release notes is accurate.
- PR #7 (`chore(main): release 1.1.0`): currently open, `MERGEABLE` + `BEHIND` (by `#13`), lists `#6` and `#11` under `### Features`.

## Surprises & hidden coupling

1. **`squash_merge_commit_message: "BLANK"`**: squashed commits on `main` contain ONLY the PR title — any `BREAKING CHANGE:` or `Release-As:` footers written inside branch commits are discarded on squash merge unless typed in the PR title (`!`) or manually added to the squash commit message (or parsed via GitHub PR body overrides — to confirm in `research/release-please-config.md`).
2. **`strict_required_status_checks_policy: true` + `always-update: false`**: any `chore`/`docs`/`refactor`/`ci` merge to `main` makes the open Release Please PR `BEHIND` and unmergeable until manually updated (or re-triggered). Conversely, `always-update: true` interacts with `dismiss_stale_reviews_on_push: true` and triggers CI on every push to `main`.
3. **`CHANGELOG.md` is linted by `cspell` and `markdownlint`** (unlike `oxfmt` which ignores it): any commit subject copied into `CHANGELOG.md` containing an unknown word (package name, flag, contributor handle if `include-commit-authors: true`, etc.) or markdown lint violation can break CI on the Release Please PR itself.
4. **Bundled runtime deps live in `devDependencies`**: `.github/dependabot.yml` groups all minor/patch `development` deps under `dev-dependencies` (`chore(deps):`), mixing bundled runtime packages from `vite.config.ts:10-46` with dev-only tools.
5. **Duplicate `## Changelog` at `CHANGELOG.md:10`**: left by initial `v1.0.0` release (`e4acb06`).
6. **`zizmor` constraint**: `.github/dependabot.yml` cooldown must remain `>= 7` days; any workflow `uses:` change requires `gh actions-lock`.
7. **`.github/workflows/release.yml` lacks `workflow_dispatch`**: no manual button to re-run Release Please (e.g. after editing a PR body with `BEGIN_COMMIT_OVERRIDE` or to refresh a `BEHIND` release PR) without pushing a commit to `main`.
