# Research — Open-source changelog, Dependabot & PR title practices

Verified on `2026-12-23` against Conventional Commits 1.0.0, Keep a Changelog principles, Dependabot v2 docs, `amannn/action-semantic-pull-request@v6.1.4`, `googleapis/release-please` own config, and `ownctx/cli` repo settings.

## Verdicts on Hypotheses

### H1 — Mature npm CLIs/packages keep minimal visible types (`feat`, `fix`, `perf`, `revert`, optionally `deps`) and hide `docs`/`refactor`/`chore`
- **SUPPORTED.**
- Conventional Commits 1.0.0 defines `fix` and `feat` as the SemVer-bearing types; `googleapis/release-please` itself uses default minimal `changelog-sections` in its own `release-please-config.json` (verified directly via `gh api repos/googleapis/release-please/contents/release-please-config.json`).
- Keep a Changelog emphasizes user-facing changes over raw commit history. Exposing `docs`/`refactor`/`chore` in a Release Please npm repo both adds noise for CLI consumers and triggers unintended standalone patch releases on `[repository]` maintenance.

### H2 — Separate Dependabot groups with per-group `commit-message` prefixes (`fix(deps):` for bundled runtime deps vs `chore(deps):` for dev-only tools)
- **REFUTED (for single-block Dependabot `groups:`).**
- Two platform constraints block per-group prefixes in `ownctx/cli`:
  1. Dependabot v2 only supports `commit-message` (`prefix`, `prefix-development`, `include`) at the `package-ecosystem` level, **not** inside `groups:` entries (`https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference`).
  2. All packages in `ownctx/cli` live in `devDependencies` (`package.json:59-88`) because `vp pack` bundles runtime libs from `vite.config.ts:10-46` into `dist/` to keep `dependencies` empty. Dependabot's `prefix-development` only inspects manifest section (`dependencies` vs `devDependencies`), so it cannot distinguish bundled runtime libs from dev-only tooling automatically.
- **Working options**:
  - **Option A (incumbent, lowest friction)**: keep ecosystem-level `chore(deps)` in `.github/dependabot.yml`, optionally split Dependabot `groups:` into `bundled-dependencies` (explicit patterns matching `vite.config.ts` `bundled`) vs `dev-dependencies` so bundled runtime bumps arrive in their own clearly-labeled PR that a maintainer can consciously retitle to `fix(deps):` (or `deps:`) when warranted.
  - **Option B**: leave Dependabot grouping as-is (`dev-dependencies` + `npm-security`) and keep relying on manual retitling per `CONTRIBUTING.md:67-69`.

### H3 — Explicit `amannn/action-semantic-pull-request@v6` configuration prevents silent drops
- **SUPPORTED IN PART (with a key local verification!).**
- Default `types` already come from `commitizen/conventional-commit-types` (`feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`), so typos (`feature`, `bugfix`, `update`) are already rejected.
- **Custom types (`deps`)**: if `deps` is added to `release-please-config.json`, `title.yml` **must** explicitly list `types:` including `deps`, otherwise `title` rejects `deps:` PRs!
- **Single-commit bypass (`validateSingleCommit`)**: **NOT needed in `ownctx/cli`** because GitHub repo settings are verified to enforce `squash_merge_commit_title: "PR_TITLE"` (not `COMMIT_OR_PR_TITLE`) and `allow_squash_merge: true` only — GitHub always uses the PR title as the squash commit subject!
- **`ignoreLabels`**: adding `ignoreLabels: autorelease: pending` is optional defensive hygiene if `pull-request-title-pattern` ever changes (default `chore(main): release x.y.z` already passes default `chore`).
- **`subjectPattern`**: optional enforcement of lowercase subjects (matching `oc-ship § Commit` rule).

### H4 — Short commit-type & `BEGIN_COMMIT_OVERRIDE` reminder in PR template and `CONTRIBUTING.md`
- **SUPPORTED.**
- Currently `.github/pull_request_template.md:1-25` does not mention commit types, `[package]` vs `[repository]` release impact, or `BEGIN_COMMIT_OVERRIDE`.
- `CONTRIBUTING.md:54-71` summarizes Conventional Commits and staged npm publishing, but does not explain `BEGIN_COMMIT_OVERRIDE`, `Release-As`, or the `squash_merge_commit_message: "BLANK"` behavior for breaking changes (`!` in PR title).

## Candidate Changelog Policies for `ownctx/cli`

| Policy | Visible types | Pros | Cons |
| --- | --- | --- | --- |
| **1. Minimal default** *(incumbent, recommended)* | `feat`, `fix`, `perf`, `revert` | Clean user-facing npm changelog; zero spurious patch releases; aligned with `CONTRIBUTING.md` and `googleapis/release-please` itself. | Bundled dep updates & `[package]` doc/schema changes need `feat:`/`fix:` (or `BEGIN_COMMIT_OVERRIDE`) to appear. |
| **2. Minimal + `deps`** | `feat`, `fix`, `perf`, `revert`, `deps` | Dedicated `Dependencies` section when releasing bundled runtime dep updates. | Requires adding `deps` to `title.yml` `types:` and keeping `release-please-config.json` + `title.yml` + `CONTRIBUTING.md` in sync; Dependabot still emits `chore(deps):`. |
| **3. Expanded (`docs`, `refactor`)** | `feat`, `fix`, `perf`, `revert`, `docs`, `refactor` | Broader visibility in `CHANGELOG.md`. | **Every `docs:` or `refactor:` merge opens a standalone patch release PR** (high noise for npm users; mixes `[repository]` maintenance with `[package]` releases unless paired with `exclude-paths`). |
| **4. GitHub-generated (`changelog-type: "github"`)** | PR-label-driven via `.github/release.yml` | Automatic PR categorization + New Contributors list. | Loses Conventional Commit precision and `BEGIN_COMMIT_OVERRIDE`; injects `@username` handles into `CHANGELOG.md` (breaks `cspell` unless ignored); requires maintaining `.github/release.yml` + PR labels. |

## Overlooked requirements & leads (OPTIONAL / NOT a requirement)

1. **Dependabot group split for bundled runtime libs vs dev-only tools**: even though Dependabot cannot assign per-group commit prefixes, splitting `bundled-dependencies` (direct bundled libs from `vite.config.ts`) into a separate Dependabot group from `dev-dependencies` makes bundled updates immediately visible during PR review so maintainers know when to retitle to `fix(deps):`.
2. **`[package]` docs/schemas commit-type guidance**: `docs/templates/` and `schemas/` ship in the npm tarball (`package.json:44-49`). Documenting in `CONTRIBUTING.md` (and a brief comment in `.github/pull_request_template.md`) that user-facing changes to `[package]` files should use `feat:`/`fix:` (while `[repository]` docs use `docs:`) eliminates ambiguity.
3. **`title.yml` alignment**: keep default types (or pin `types:` explicitly if adding `deps`), optionally enforce lowercase subject (`subjectPattern`) or `ignoreLabels: autorelease: pending`.
