# extract-official-templates — plan

Status: in progress · Lane: change
Base: `main` @ bbce691 · Branch: `refactor/extract-official-templates`
Models: stronger = Gemini Neon; faster = Gemini Helium · Approvals: commit, push, PR
Language: French

## Resume

- Read first: `spec.md`, then this file's tasks and decision log.
- Done: Task #1 (`ownctx/templates` bootstrapped and pushed to `main` @ `e0f60be`, CI green; GitHub ruleset `30264065` checks + `require_code_owner_review` noted for UI due to `GH_TOKEN` 403), Task #4 (`ownctx/cli` record/rules/docs migrated, `gate-changed` green), Task #5 (`ownctx/cli` tests migrated to separate `catalog` + `templates` repos, `gate-changed` green), Task #7 (`ownctx/.github` pushed @ `d72a55d` + `ownctx.code-workspace` updated).
- In progress: Task #2 (`ownctx/catalog#1` open with CI green, waiting on GitHub UI ruleset `30236237` `"tittle"` → `"title"` fix and merge), Task #8 (`ownctx/cli` `MAINTAINERS.md` removed and committed with `gate-changed` green; `ownctx/templates#1` open, waiting on merge and switching `../templates` back to `main`).
- Next: finish Task #2 & Task #8 after merges, Task #3 (`ownctx/catalog` PR 2 removing `official/` and `MAINTAINERS.md`), Task #6 (VHS demos), final whole-change review (§ 3), and `/oc-ship`.
- Step: paused on GitHub UI actions (ruleset fixes + PR merges for `ownctx/catalog#1` and `ownctx/templates#1`).

## Tasks

| # | Task | Status | Owned files | Depends on | Check | Implementer |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Create and bootstrap `ownctx/templates` repository, verify CI, then enable `protect-main` | done | `../templates/**` (new repo + GitHub repo & `protect-main` ruleset) | — | `ownctx validate --strict`, `gh actions-lock --verify`, `gh run list -R ownctx/templates --branch main` | stronger · medium |
| 2 | Patch `ownctx/catalog` ruleset (`tittle` → `title`) and update `templates/ownctx/` via PR 1 | in progress | `../catalog/templates/ownctx/rulesync/{spec-driven,template-author}.json`, `ownctx/catalog` ruleset `30236237` | `#1` | `vp run pack &&` offline `ownctx templates --refresh --json` + `gh api` ruleset check | faster · high |
| 3 | Remove `official/` and `MAINTAINERS.md` and clean `ownctx/catalog` `.github/` and docs via PR 2 | pending | `../catalog/official/**` (delete), `../catalog/MAINTAINERS.md` (delete), `../catalog/.github/{CODEOWNERS,workflows/ci.yml}`, `../catalog/{README,CONTRIBUTING}.md` | `#2` | `npx vp run pack && test ! -e ../catalog/official && test ! -e ../catalog/MAINTAINERS.md &&` offline `ownctx templates --refresh --json` + `gh actions-lock --verify` | faster · high |
| 4 | Update `ownctx/cli` `.ownctx/record.json`, rules, and hosting docs | done | `.ownctx/record.json`, `.rulesync/rules/{project,template-practices}.md`, `AGENTS.md`, `.agents/**`, `README.md`, `CONTRIBUTING.md`, `ARCHITECTURE.md`, `SECURITY.md`, `docs/{README,getting-started,modules}.md`, `docs/templates/{README,formats}.md` | `#1` | `vp run pack && npm run context && npm run gate:changed -- markdownlint spellcheck docs:check context:budget && node dist/cli.mjs status` + `git grep` | faster · medium |
| 5 | Migrate `ownctx/cli` tests to separate `catalog` + `templates` repos | done | `src/commands/templates.test.ts`, `src/core/schemas/record-schema.test.ts`, `src/features/catalogs/catalogs.test.ts`, `src/features/preview/preview.test.ts`, `src/features/templates/templates-{choice,list,pin,policy,resolve,source,trust}.test.ts`, `test/e2e/preview.test.ts` | — | targeted `vp test run` (`core`, `commands`, `e2e`) + `git grep` zero `catalog/official` | faster · high |
| 6 | Make VHS demo tapes multi-repo, hermetic, and regenerate demos | pending | `assets/tapes/{setup.mjs,hero.tape,upgrade.tape}`, `assets/{demo-hero.gif,demo-upgrade.webp}` | `#1`, `#3`, `#8` | `vp run pack && VHS_NO_SANDBOX=1 mise x vhs@2.0.1 -- vhs` (both tapes) + size & env-leak audit | faster · high |
| 7 | Update `ownctx/.github` org docs and `ownctx.code-workspace` | done | `../.github/profile/README.md`, `../.github/SECURITY.md`, `../ownctx.code-workspace` | `#1` | read of all three files | faster · medium |
| 8 | Remove redundant `MAINTAINERS.md` and references in `ownctx/cli` and `ownctx/templates` | in progress | `MAINTAINERS.md` (delete), `README.md`, `../templates/MAINTAINERS.md` (delete), `../templates/{README.md,.github/CODEOWNERS}` | `#1`, `#4` | `test ! -e MAINTAINERS.md && test ! -e ../templates/MAINTAINERS.md && npm run gate:changed -- markdownlint spellcheck docs:check` + `git grep -ni "maintainers\.md"` | faster · medium |

### #1 Create and bootstrap `ownctx/templates` repository, verify CI, then enable `protect-main`

- **Scenarios**: Official templates live in `ownctx/templates` under `<format>/<id>/` and pass strict validation.
- **Anchors**:
  - Source templates to copy: `../catalog/official/rulesync/spec-driven/` (update `README.md:3-4,202` links to `ownctx/templates`), `../catalog/official/rulesync/template-author/`.
  - Canonical CI & repo exemplars (adapt, excluding catalog-only jobs/prose): `../catalog/.github/workflows/{ci.yml,title.yml}`, `../catalog/.github/dependabot.yml`, `../catalog/LICENSE`, `../catalog/MAINTAINERS.md:1-8`, `../catalog/.gitignore`.
  - GitHub settings & ruleset exemplar: `ownctx/catalog` (`allow_squash_merge: true`, `allow_merge_commit: false`, `allow_rebase_merge: false`, `delete_branch_on_merge: true`, `has_wiki: false`, `has_projects: false`, `protect-main` requiring `ci` and `title` + `require_code_owner_review: true`).
  - Applicable rules: user global rules (`trash`, `gh run list`/`gh run view`).
- **Deliverables**:
  - Create `/home/ahs/workspace/ownctx/templates` with a clean initial commit containing `rulesync/spec-driven/`, `rulesync/template-author/`, `README.md`, `MAINTAINERS.md` (adapted from catalog prose to official templates), `LICENSE`, `.gitignore`, `.github/CODEOWNERS` (`* @ownctx/maintainers`), `.github/dependabot.yml`, `.github/workflows/title.yml`, `.github/workflows/ci.yml`, and `.github/workflows/actions.lock` generated via `gh actions-lock`.
  - Write `ownctx/templates/.github/workflows/ci.yml` with **only** three jobs: `validate` (loops over `*/*/manifest.json`, explicitly fails if zero manifests match, and runs `npx --yes ownctx validate "$dir" --strict` on each; zero `Validate catalog entries` step), `zizmor` (`gh-actions-lock@verify` + `zizmor-action`), and `ci` rollup (`needs: [validate, zizmor]`, zero `namespace` job).
  - Sequence GitHub bootstrap cleanly: (1) create public GitHub repo `ownctx/templates` and configure merge/feature settings, (2) push the initial `main` commit and wait until `gh run list -R ownctx/templates --branch main` is green, (3) **only after** `main` is pushed and CI is green, create the `protect-main` ruleset (exact required checks `ci` and `title`, `require_code_owner_review: true`, squash-only, linear history).

### #2 Patch `ownctx/catalog` ruleset (`tittle` → `title`) and update `templates/ownctx/` via PR 1

- **Scenarios**: `ownctx/catalog` indexes `ownctx/templates` via `templates/ownctx/` and removes `official/` in two CI-compliant PRs.
- **Anchors**:
  - GitHub ruleset: `repos/ownctx/catalog/rulesets/30236237` (fix `"context": "tittle"` → `"title"` before opening/merging PRs).
  - Owned files (PR 1 touches **only** `templates/ownctx/` so `../catalog/.github/workflows/ci.yml:68-73` `namespace` job passes): `../catalog/templates/ownctx/rulesync/spec-driven.json:3`, `../catalog/templates/ownctx/rulesync/template-author.json:3`.
  - Applicable rules: user global rules (`gh run list`/`gh run view`).
- **Deliverables**:
  - Developer fixes `"tittle"` → `"title"` on `repos/ownctx/catalog/rulesets/30236237` via GitHub UI (`GH_TOKEN` lacks `Administration: write`, HTTP 403), verified read-only via `gh api repos/ownctx/catalog/rulesets/30236237`.
  - On a branch in `../catalog`, update **only** `templates/ownctx/rulesync/spec-driven.json` and `templates/ownctx/rulesync/template-author.json` so `"source"` points to `gh:ownctx/templates/rulesync/spec-driven` and `gh:ownctx/templates/rulesync/template-author`.
  - Verify offline with `vp run pack && OWNCTX_NO_SYSTEM_CONFIG=1 OWNCTX_OFFICIAL_CATALOG="file://$PWD/../catalog#HEAD" OWNCTX_COMMUNITY_CATALOG="file://$PWD/../catalog#HEAD" node dist/cli.mjs templates --refresh --json` (zero `skipped`/`unreachable`, both entries `official: true` pointing to `gh:ownctx/templates/rulesync/<id>`).
  - Ship PR 1 (`feat(ownctx): point official entries to ownctx/templates`) and merge it into `ownctx/catalog` `main` (per the chosen shipping preset; if `commit`-only, keep locally staged/committed cleanly).

### #3 Remove `official/` and `MAINTAINERS.md` and clean `ownctx/catalog` `.github/` and docs via PR 2

- **Scenarios**: `ownctx/catalog` indexes `ownctx/templates` via `templates/ownctx/` and removes `official/` in two CI-compliant PRs; Redundant `MAINTAINERS.md` files and references are removed across `ownctx` repositories.
- **Anchors**:
  - Owned files (PR 2 touches **zero** `templates/` files so `../catalog/.github/workflows/ci.yml:68-73` `namespace` job exits `0`): `../catalog/official/` (delete via `trash` + `git add -A`), `../catalog/MAINTAINERS.md` (delete via `trash` + `git add -A`), `../catalog/.github/CODEOWNERS:1-6` (remove `/official/` and `MAINTAINERS.md` comment), `../catalog/.github/workflows/ci.yml:1,29-36`, `../catalog/README.md:6-20,45-90` (including `:83,89` `MAINTAINERS.md` references), `../catalog/CONTRIBUTING.md:3-5,51-56`.
  - Applicable rules: user global rules (`trash`, `gh run list`/`gh run view`).
- **Deliverables**:
  - Starting from updated `ownctx/catalog` `main` (after `#2`), delete `official/` and `MAINTAINERS.md` completely with `trash` and stage with `git add -A -- official MAINTAINERS.md`.
  - Remove `/official/ @ownctx/maintainers` and the `# Active maintainers are listed in MAINTAINERS.md.` comment from `.github/CODEOWNERS`, and remove the `Validate official templates with ownctx` step from `.github/workflows/ci.yml` (update line 1 header comment).
  - Update `README.md` (`:6-20,45-90`, removing `MAINTAINERS.md` layout line `:83` and mention `:89`) and `CONTRIBUTING.md` (`:3-5,51-56`) so `ownctx/catalog` is documented strictly as a pure JSON index pointing official entries to `ownctx/templates` (and local `insteadOf` testing notes both `ownctx/catalog` and `ownctx/templates` when needed).
  - Verify `test ! -e ../catalog/official && test ! -e ../catalog/MAINTAINERS.md`, `gh actions-lock --verify`, `git grep -ni "maintainers\.md"` (zero hits), and offline `ownctx templates --refresh --json` (zero `skipped`/`unreachable`), then ship PR 2 (`refactor: remove official templates and MAINTAINERS.md from catalog`) per the chosen shipping preset.

### #4 Update `ownctx/cli` `.ownctx/record.json`, rules, and hosting docs

- **Scenarios**: Self-hosted `.ownctx/record.json`, repository rules, and public docs reference `ownctx/templates`.
- **Anchors**:
  - `.ownctx/record.json:12-14` (`location` → `gh:ownctx/templates/rulesync/spec-driven`, `commit` → `ownctx/templates` `main` HEAD SHA).
  - `.rulesync/rules/project.md:11,58-59`, `.rulesync/rules/template-practices.md:10,23-25` (re-render `AGENTS.md` and `.agents/` with `npm run context`).
  - Public & repo docs with official-template hosting links/claims (do **not** change legitimate `gh:ownctx/catalog` index references in `docs/teams.md`, `docs/templates/catalog-repository.md`, `docs/templates/test-and-publish.md`, or `docs/getting-started.md:103,128,137`): `README.md:164-165`, `CONTRIBUTING.md:7,72`, `ARCHITECTURE.md:8,81`, `SECURITY.md:18`, `docs/README.md:46-48`, `docs/getting-started.md:130`, `docs/modules.md:111`, `docs/templates/README.md:12,41,44`, `docs/templates/formats.md:124`.
  - Applicable rules: `.rulesync/rules/project.md`, `.rulesync/rules/template-practices.md`.
- **Deliverables**:
  - Migrate `.ownctx/record.json` to `gh:ownctx/templates/rulesync/spec-driven` + its `main` HEAD SHA, run `vp run pack`, and verify `node dist/cli.mjs status` succeeds with zero integrity or drift errors.
  - Update `.rulesync/rules/{project,template-practices}.md` and run `npm run context`.
  - Update official-template hosting wording and GitHub links in the listed root and `docs/` markdown files from `ownctx/catalog/blob/main/official/rulesync/...` to `ownctx/templates/blob/main/rulesync/...` (clarifying `docs/getting-started.md:130` to `resolved from ownctx/catalog`), and verify via extended `git grep` that no doc still claims `ownctx/catalog` hosts official templates.

### #5 Migrate `ownctx/cli` tests to separate `catalog` + `templates` repos

- **Scenarios**: CLI unit, feature, command, and E2E tests exercise separate `catalog` and `templates` repositories; Official catalog discovery, `[official]` UI, and `--scope` filtering; Dynamic official route (`<id>` and `ownctx/<id>`) and non-interactive bare `install --yes`; Interactive picker deduplication and unlisted default template in `ownctx templates`.
- **Anchors**:
  - Split-repo fixture tests (`bareRepo()` from `test/helpers/git-repos.ts`, `GIT_CONFIG_COUNT=2` rewriting both `https://github.com/ownctx/catalog.git` and `https://github.com/ownctx/templates.git`):
    - `src/features/preview/preview.test.ts:11-50`
    - `src/features/templates/templates-choice.test.ts:269-318`
    - `src/features/templates/templates-resolve.test.ts:25-185`
    - `test/e2e/preview.test.ts:45-125`
  - Unit/command fixture URLs (`gh:ownctx/catalog/official/...` → `gh:ownctx/templates/...`):
    - `src/commands/templates.test.ts:265`
    - `src/core/schemas/record-schema.test.ts:32`
    - `src/features/catalogs/catalogs.test.ts:165,167,190,242`
    - `src/features/templates/templates-list.test.ts:37,41,153,172,348`
    - `src/features/templates/templates-pin.test.ts:23,27`
    - `src/features/templates/templates-policy.test.ts:35,39,46,137,141,166`
    - `src/features/templates/templates-source.test.ts:155`
    - `src/features/templates/templates-trust.test.ts:188,197,224`
  - Applicable rules: `.rulesync/rules/tests.md`.
- **Deliverables**:
  - Update all 12 existing test files (no new test files needed) so every official template fixture uses `gh:ownctx/templates/<format>/<id>` and every integration/E2E test fetching an official template clones from a separate `templates` bare repo indexed by `catalog`.

### #6 Make VHS demo tapes multi-repo, hermetic, and regenerate demos

- **Scenarios**: Hermetic multi-repo VHS demo tapes regenerate demos with zero personal environment or path leaks.
- **Anchors**:
  - `assets/tapes/setup.mjs:21-170` (default `../catalog` + `../templates` instead of legacy `../ownctx-catalog`; create separate bare `catalog.git` + `templates.git` and empty `$DEMO_DIR/home`; fix `{{prefix}}-check` → `{{prefix}}-gate` at `:69`; apply `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`, `HOME: resolve(demo, "home")`, `OWNCTX_NO_SYSTEM_CONFIG=1`, and strip inherited `OWNCTX_*` keys inside `git()` and `seedUpgrade()`; configure `GIT_CONFIG_COUNT=2` for both `catalog.git` and `templates.git`; invoke `process.execPath` directly in `$DEMO_DIR/bin/npx` so overriding `HOME` in the tape shell never breaks `mise` shims).
  - `assets/tapes/hero.tape:3,9`, `assets/tapes/upgrade.tape:3,9` (in `Hide`, run `node "$PWD/assets/tapes/setup.mjs"` **before** setting `HOME="$DEMO_DIR/home"`, then export `HOME="$DEMO_DIR/home"`, `XDG_CONFIG_HOME="$DEMO_DIR/config"`, `XDG_CACHE_HOME="$DEMO_DIR/cache"`, `OWNCTX_NO_SYSTEM_CONFIG=1`, `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_COUNT=2` for both `catalog.git` and `templates.git`, and unset any inherited `OWNCTX_*` overrides).
  - `assets/tapes/common.tape` (read-only verification of font/theme).
  - Regenerated assets: `assets/demo-hero.gif` (`<= 500 KB`), `assets/demo-upgrade.webp` (`<= 400 KB`).
- **Deliverables**:
  - Update `assets/tapes/setup.mjs`, `assets/tapes/hero.tape`, and `assets/tapes/upgrade.tape` for the two-repo architecture and strict host-environment isolation (zero host `/etc/ownctx/*`, `HOME`, `~/.gitconfig`, `OWNCTX_*`, or personal machine paths exposed).
  - Run `vp run pack` and re-record `assets/demo-hero.gif` and `assets/demo-upgrade.webp` via `VHS_NO_SANDBOX=1 mise x vhs@2.0.1 -- vhs assets/tapes/hero.tape` and `VHS_NO_SANDBOX=1 mise x vhs@2.0.1 -- vhs assets/tapes/upgrade.tape`, verify file sizes (`<= 500 KB` / `<= 400 KB`), inspect rendered output for zero personal paths or `catalog/official` strings, and remove any scratch dirs with `trash`.

### #7 Update `ownctx/.github` org docs and `ownctx.code-workspace`

- **Scenarios**: Organization profile, security policy, and local workspace reflect the three-repo layout.
- **Anchors**:
  - `../.github/profile/README.md:23-29`
  - `../.github/SECURITY.md:18`
  - `../ownctx.code-workspace:1-14`
  - GitHub protection: `ownctx/.github` has zero active rulesets (`gh api repos/ownctx/.github/rulesets` → `[]`), so it can ship via branch + PR or direct push to `main` per the chosen shipping preset.
- **Deliverables**:
  - Add `ownctx/templates` to `../.github/profile/README.md` and update `ownctx/catalog`'s description to a pure JSON index.
  - Update `../.github/SECURITY.md` scope to include `ownctx/templates` alongside `ownctx/catalog` and `ownctx/cli`.
  - Add `{ "path": "templates" }` to `../ownctx.code-workspace`.

### #8 Remove redundant `MAINTAINERS.md` and references in `ownctx/cli` and `ownctx/templates`

- **Scenarios**: Redundant `MAINTAINERS.md` files and references are removed across `ownctx` repositories.
- **Anchors**:
  - `ownctx/cli`: `MAINTAINERS.md` (delete via `trash` + `git add -A -- MAINTAINERS.md`), `README.md:197` (remove `- **Maintainers**: [MAINTAINERS.md](...)`).
  - `ownctx/templates`: `../templates/MAINTAINERS.md` (delete via `trash` + `git add -A -- MAINTAINERS.md`), `../templates/README.md:46,49-51` (remove layout line and `## Maintainers` section), `../templates/.github/CODEOWNERS:1` (drop `(see MAINTAINERS.md)`, keep `* @ownctx/maintainers`).
  - Applicable rules: user global rules (`trash`), `.rulesync/rules/project.md`.
- **Deliverables**:
  - Delete `MAINTAINERS.md` and remove its `README.md:197` link in `ownctx/cli`; verify `npm run gate:changed -- markdownlint spellcheck docs:check` and zero `MAINTAINERS.md` hits outside `changes/`.
  - On a branch in `../templates`, delete `MAINTAINERS.md` and clean `README.md` and `.github/CODEOWNERS`; ship via PR (`chore: remove redundant MAINTAINERS.md`) since `protect-main` is active on `ownctx/templates`, then switch `../templates` back to clean `main` once merged so Task `#6` clones `main` (leave `.ownctx/record.json` pinned at `e0f60be`, which remains a valid ancestor commit with unchanged `rulesync/spec-driven/`).

## Decision log

| Question | Answer | Reason | Evidence |
| --- | --- | --- | --- |
| Official templates repository name & split | `ownctx/templates` (monorepo) | Matches single-word lowercase org convention (`cli`, `catalog`, `templates`), avoids redundant `official-` prefix, aligns with docs (`gh:acme/templates/...`) | the developer, 2026-12-22; `research/code-map.md` |
| Directory layout inside `ownctx/templates` | `<format>/<id>/` (e.g. `rulesync/spec-driven/`) | Drops redundant `official/` prefix while keeping format parity with `catalog`'s `templates/ownctx/<format>/<id>.json` for future native ports | the developer, 2026-12-22; `catalog/templates/ownctx/` |
| Git history migration for `ownctx/templates` | Clean initial commit | `ownctx/catalog` has only 6 commits (all 2026-12-22) and the new repo introduces its own root docs and CI | the developer, 2026-12-22; `research/code-map.md` |
| Runtime code changes in `ownctx/cli/src/` | None needed | `src/core/official.ts` (`isOfficialSource`) already trusts any `gh:ownctx/<repo>[/...]` and `src/features/catalogs/catalogs.ts` marks built-in `ownctx/` entries `official: true` automatically | the lead · `src/core/official.ts:44`, `src/features/catalogs/catalogs.ts:81-118` |
| Legacy cleanup scope, GitHub ruleset, and VHS isolation | Full cleanup + GitHub repo/ruleset setup + fix `catalog` `"tittle"` typo + audit/harden VHS tapes against personal paths/env leaks | Eliminates all `catalog/official/` legacy across all repos, exercises two-repo flow in E2E/integration tests, and ensures reproducible leak-free demo recordings | the developer, 2026-12-22; `assets/tapes/setup.mjs:21,69` |
| `ownctx/catalog` PR sequencing (Pass-1 review) | Patch ruleset `30236237` first, then PR 1 (`templates/ownctx/` only) followed by PR 2 (`official/` deletion + `.github/` + docs) | `catalog/.github/workflows/ci.yml:68-73` fails any PR mixing `templates/` with non-`templates/` files, and `"tittle"` blocks merges until fixed | the lead · `../catalog/.github/workflows/ci.yml:68-73` |
| `ownctx/templates` ruleset & CI hardening (Pass-1 review) | Push initial `main` and confirm green CI before creating `protect-main`; omit `namespace`/catalog jobs and fail `validate` on zero matched manifests | Creating `protect-main` before initial push blocks bootstrap; empty-glob `continue` would make CI vacuous | the lead · `../catalog/.github/workflows/ci.yml:29-116` |
| VHS hermeticity with `mise` shims & system config (Pass-1 review) | Add `OWNCTX_NO_SYSTEM_CONFIG=1` and scrub `OWNCTX_*`/git env in `setup.mjs` + tapes; set `HOME` after `setup.mjs` and pin `process.execPath` in `$DEMO_DIR/bin/npx`; run via `mise x vhs@2.0.1 -- vhs` | Prevents `/etc/ownctx/*` and `~/.gitconfig` leaks without breaking `mise` shims (`vhs` shim requires `mise x vhs@2.0.1`) | the lead · `specs/user-configuration/spec.md:30-32`, `assets/tapes/hero.tape:3` |
| `ownctx/templates` pre-existing repo & GitHub ruleset/description writes | Push initial `main` (`e0f60be`) to developer-created `git@github.com:ownctx/templates.git` (CI green); delegate GitHub UI ruleset/description updates to developer | Developer pre-created `ownctx/templates` + `protect-main` (`30264065`) and `GH_TOKEN` lacks `Administration: write` (HTTP 403 on `PATCH repos/*` and `PUT repos/*/rulesets/*`) | the developer + `gh api` HTTP 403, 2026-12-22 |
| `MAINTAINERS.md` cleanup across `ownctx` repos | Remove `MAINTAINERS.md` and all links/comments across `cli`, `catalog` (folded into Task #3 PR 2), and `templates` (new Task #8 PR) | Single-row file duplicated across 3 repos with zero tool dependency; `@ownctx/maintainers` team, GitHub org/contributors, and `SECURITY.md` Private Vulnerability Reporting already cover ownership and contact | the developer, 2026-12-22; cross-repo `git grep` |
