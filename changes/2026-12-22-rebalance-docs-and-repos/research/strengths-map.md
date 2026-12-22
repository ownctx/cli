# Strengths & Points of Interest Map — `ownctx` (all 4 repositories)

Grounded in `specs/*/spec.md`, `src/commands/program*.ts`, `../templates/`, `../catalog/`, `../.github/`, and competitor research (`competitors-and-ecosystem.md`, `readme-depth-and-self-discovery.md`).

## 1. `ownctx/cli` — Core strengths (what makes a developer want to try & trust it)

| Pillar | Plain-English benefit | Commands / features backing it | README vs `docs/` placement |
| --- | --- | --- | --- |
| **Own your files, zero lock-in** | Generates plain Git-tracked Markdown/JSON files with zero runtime dependency. Edit anything directly, or drop `.ownctx/` anytime while keeping 100% of your files. | `install`, `detach`, `--no-metadata` | **README front door** + explicit trust section in `docs/` |
| **Edit-safe 3-way upgrades** | Merges upstream template improvements around your local edits using `.ownctx/bases/`. Real line overlaps never corrupt live files — they stage cleanly in `.ownctx/conflicts/` with a resolution guide. | `upgrade`, `--diff`, `.ownctx/conflicts/PROCEDURE.md` | **README front door** (visual diff) + full walkthrough in `docs/upgrade.md` |
| **Solo standalone OR multi-agent team neutrality** | Works standalone with zero Rulesync for single-agent templates (`native`). For multi-agent teams, keeps one neutral `.rulesync/` source in Git while each developer picks their own tool (`Claude Code`, `Cursor`, `Codex`, `Antigravity`, etc.) locally without touching `.gitignore`. | `mode`, `local`, `native` vs `rulesync` | **README front door** (concise comparison) + full guide in `docs/modes.md` |
| **Try safely & keep personal context private** | Preview every file and diff before writing; install personal templates without dirtying `git status`; promote to team-shared later; uninstall cleanly while keeping modified files safe by default. | `--dry-run`, `--diff`, `--gitignored`, `persist`, `uninstall`, `status` | **README front door** (safety callout + commands table) + guides |
| **Composable & cross-project** | Add or remove optional template modules on demand, stack multiple templates in one repo, reconfigure answers anytime, or manage personal cross-project agent config in `--scope user` (dotfiles-friendly). | `module` (`list`/`add`/`remove`), `reconfigure`, `--scope user` | **README** (short highlight + commands table) + `docs/modules.md` / `docs/teams.md` |
| **Zero-dependency & team/enterprise ready** | Zero-dependency bundled ESM CLI; works with private npm registries, private Git repos, and internal catalogs; previews non-official scripts/hooks (`--trust`); optional machine defaults/policies (`config.json`, `managed.json`). | `templates`, `config.json`, `managed.json`, `--trust` | **README** (3 short bullets + link) + full guide in `docs/teams.md` |
| **Simple template authoring & built-in offline docs** | A template is just `manifest.json` + Liquid `files/`. Validate strictly without writing, preview renders offline, and read version-matched guides/schemas right from the CLI. | `validate`, `render`, `docs` (`schema`) | **README** (2 lines + link) + `docs/templates/` |

## 2. `ownctx/templates` — Official templates (human benefits, not internal machinery)

- **`spec-driven`**:
  - *Problem*: AI coding agents often improvise large changes, skip design questions, break existing tests, or leave docs out of sync.
  - *Human value*: Structured `/plan` → `/build` → `/ship` workflow that adapts ceremony to task size (`trivial` / `bug` / `change`), asks open design questions before writing code, wires your repository's own lint/typecheck/test commands (via `.ownctx/setup/spec-driven/setup.md`), runs a fresh diff review before opening a PR, and lets you opt into 5 modules (`specs`, `decisions`, `hooks`, `ci`, `worktree`) anytime.
- **`template-author`** *(currently missing `README.md`)*:
  - *Problem*: Reusing your battle-tested repo rules/skills/hooks across other projects usually means messy copy-paste and accidental leaks of project-specific secrets or paths.
  - *Human value*: Install temporarily (`npx ownctx install template-author --gitignored`), ask your agent to extract, parameterize, and validate (`ownctx validate --strict`) a reusable template under `.ownctx/templates/<id>/`, then `ownctx uninstall template-author` cleanly.

## 3. `ownctx/catalog` — Catalog index

- *Human value*: Single lightweight JSON index behind `ownctx templates` for discovering official and community templates — zero runtime dependency after install (sources pin directly in `.ownctx/record.json`), and the exact same layout works for private company catalogs with `CODEOWNERS`.
- *Trim*: Move maintainer-only `git config insteadOf` pre-launch testing out of user-facing `README.md` (into `CONTRIBUTING.md` or a short maintainer note).

## 4. `ownctx/.github` — Organization hub

- *Human value*: 10-second map of the 3 repositories (`cli`, `templates`, `catalog`) in `profile/README.md`, and single canonical org-wide `SECURITY.md` inherited automatically by GitHub across public org repos.
