# Research — Competitors, adjacent CLIs, and modern open-source README/docs patterns

Sources inspected via `oc-researcher` (2026-12-22): `dyoshikawa/rulesync`, `intellectronica/ruler`, `Fission-AI/OpenSpec`, `github/spec-kit`, `vercel-labs/skills`, `copier-org/copier`, `shadcn-ui/ui`, `evilmartians/lefthook`, `jdx/mise`, `Rich-Harris/degit`, and Diátaxis (`diataxis.fr`).

## Verdicts on hypotheses

- **H1 (Pain point + short value prop + visual before advanced flags/architecture)** — **Supported in part**:
  - Top peers front-load a 1-sentence pitch, an immediate command, and a concrete visual/contrast ("instead of manually duplicating configs" in `ruler`; "`git clone` leaves behind `.git`" in `degit`; "traditional component libraries live in `node_modules`" in `shadcn/ui`) before flags or enterprise details.
  - **Gap in `ownctx/cli/README.md`**: Hero (`L19-30`) is strong, but `L41-74` immediately dumps 6 install variations, `--scope user`, `--gitignored`, `--no-metadata`, `--trust`, `rulesync.local.jsonc`, and enterprise MDM `config.json`/`managed.json` *before* showing the 3-way merge diff or a scannable command overview.
- **H2 (Small open-source CLIs stay lean on GitHub Markdown while keeping commands easy to investigate)** — **Supported**:
  - Small/focused CLIs (`rulesync`, `ruler`, `vercel-labs/skills`, `degit`) stay on **pure GitHub Markdown** (no VitePress/Docusaurus site). Only large multi-language tools (`mise`, `OpenSpec`, `spec-kit`, `lefthook`) maintain standalone doc sites.
  - Winning pattern for command discoverability without doc bloat: a **compact scannable command table in `README.md`** (1-line human purpose per command) linking directly to deeper workflow docs / `docs/reference.md`.
  - **Gap in `ownctx/cli`**: `README.md:155-159` lists command names as plain inline prose without descriptions or links, while `docs/reference.md` is a 583-line raw flag dump.
- **H3 ("No lock-in / own your files / detach" + "safe upgrades" are top trust builders)** — **Supported**:
  - `shadcn/ui` ("You own the code" / "Open Code") and `copier` (plain files + `.copier-answers.yml` you can delete anytime) build instant adoption trust. `ruler` pairs `apply` with `revert`.
  - `ownctx` already has a great 3-way merge diff (`README.md:129-143`) and `detach`/`uninstall`, but buries them below 100 lines of enterprise MDM, persistence modes, and dual directory trees.

## Patterns from peers

| Project | Docs footprint | Key strength | Takeaway for `ownctx` |
| --- | --- | --- | --- |
| `dyoshikawa/rulesync` | GitHub Markdown + bundled `docs` | Compact command table + 3-step workflow | Put a scannable command table directly in `README.md` |
| `intellectronica/ruler` | GitHub Markdown | "Why" contrast + `revert` safety promise | Show safety (`--dry-run`, `detach`, `uninstall`) right next to Quick start |
| `Fission-AI/OpenSpec` | README + site | Visual tree + 3-step core loop | Keep 1 clean visual diagram/tree, not 2 complex trees in README |
| `vercel-labs/skills` | GitHub Markdown | Flat 1-line command overview + anatomy snippet | Let newcomers understand every command on one screen |
| `shadcn-ui/ui` | Docs site | "You Own the Code" / zero runtime lock-in framing | Lead with "You own the files — detach anytime" |
| `copier-org/copier` | ReadTheDocs | Plain files + delete answers file to walk away | Explain `.ownctx/bases/<id>.json` in 2 human sentences |
| `evilmartians/lefthook` | README + modular `docs/` | Pitch → TL;DR 3-step Quick start → links | Keep README as a launchpad, not a manual |
| `jdx/mise` | VitePress + auto-gen CLI | Narrative onboarding separate from generated CLI ref | Keep `docs/reference.md` auto-generated; keep guides narrative and light |
| `Rich-Harris/degit` | Minimal README + `docs/USAGE.md` | Gold standard small OSS CLI: zero bloat, "Why?" first | Respect small-project scale — resist over-documenting |

## Optional leads (for `/oc-grill`)
1. Add a short **"Why `ownctx`?"** contrast block (own your files, safe 3-way upgrades, optional multi-agent, zero lock-in via `detach`) right under the hero GIF.
2. Move **"Built for teams and organizations"** below the solo workflow (Quick start → 3-way merge → Commands table), keeping a 1-line pointer near the top for platform teams.
3. Replace inline command name bullets in `README.md` with a **scannable grouped Commands table** linking to each command's guide section and `docs/reference.md`.
4. Pair a 1-line **"Try it safely"** callout (`--dry-run`, `--diff`, `detach`, `uninstall`) right beside Quick start.

## Unverified
- External README details came from `search_web` summaries (no direct HTTP fetch available in subagent harness).
