# Research — Modern human-first CLI docs & GitHub `.github` org conventions

Sources inspected via `oc-researcher` (2026-12-22): GitHub Docs (default community health files, security policy, org profile), Diátaxis (`diataxis.fr`), Command Line Interface Guidelines (`clig.dev`), Google Developer Documentation Style Guide, Evil Martians README guidance, npm Docs, and 2025–2026 anti-AI-slop writing standards.

## Verdicts on hypotheses

- **H1 (`<org>/.github` inheritance removes need to duplicate `SECURITY.md` in `ownctx/cli`)** — **Supported in part**:
  - GitHub automatically inherits `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, and `.github/ISSUE_TEMPLATE/` from a public `<org>/.github` repo whenever a repo lacks its own copy.
  - Deleting `ownctx/cli/SECURITY.md` does **not** break npm (`package.json` `files` does not ship `SECURITY.md`), **but** 8 local references (`README.md:197`, `docs/README.md:59`, `docs/teams.md:8`, `docs/templates/test-and-publish.md:185`, `.github/ISSUE_TEMPLATE/bug.yml:9`, `CONTRIBUTING.md:63`, `.rulesync/rules/docs.md:4,21`, `cspell.json:18`) must be repointed to `https://github.com/ownctx/.github/blob/main/SECURITY.md` (and `ownctx/.github/SECURITY.md` should clarify reporting via the affected repo's Security tab or keep a single canonical advisory endpoint).
- **H2 (AI-doc anti-patterns are fixed by progressive disclosure, explicit transitions, concrete examples, and guide-vs-reference split)** — **Supported**:
  - Evil Martians' *progressive JPEG* README: plain-language "bar test" opener → immediate command + proof → scannable workflows/commands → links out to details.
  - Google Style Guide & CLIG: second person ("you"), active voice, conditions before instructions, ban subjective/filler words (`simply`, `easily`, `seamlessly`), keep `-h` / README concise and push exhaustive option tables to reference.
  - Anti-AI-slop checklist: cut walls of parenthetical flag dumps, forced rule-of-three triads, throat-clearing intros, and jargon-heavy internal machinery descriptions; explain *why*, *when*, and *what happens next*.
- **H3 (For a ~10–15 command small OSS CLI, a small scannable set of GitHub Markdown pages + command map beats monoliths or 15 tiny boilerplate files)** — **Supported**:
  - Current guides (`teams.md` 363L, `getting-started.md` 265L, `upgrade.md` 238L, `modes.md` 191L) are bloated by spec-level edge cases. Keeping a lean GitHub Markdown set (~5–7 focused pages + generated `docs/reference.md`) keeps maintenance lightweight for a small open-source project.

## Key GitHub & npm caveats

- `ownctx/.github` must stay **public** for org-wide community health file inheritance (`profile/README.md` must stay in `profile/`; `SECURITY.md` at root or `.github/`).
- `npmjs.com` rewrites relative links in `README.md` against `package.json`'s `repository` default branch (`main`). Use absolute GitHub URLs for cross-repo links (`ownctx/.github`, `ownctx/templates`, `ownctx/catalog`) and keep `README.md` links stable; `<details>` rendering on `npmjs.com` is unverified so avoid depending on it in `README.md`.
- Keep repo-specific `CONTRIBUTING.md` in `ownctx/cli` (since it documents `npm run gate`, `vp`, and release-please internals specific to the CLI).

## Unverified
- External standards came from `search_web` summaries rather than raw page fetches.
- Exact `npmjs.com` rendering of HTML `<details>`/`<summary>` blocks.
