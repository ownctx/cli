<!-- markdownlint-disable MD033 MD041 -->
<picture>
  <source
    media="(prefers-color-scheme: dark)"
    srcset="https://raw.githubusercontent.com/ownctx/cli/main/assets/wordmark-dark.svg"
  />
  <source
    media="(prefers-color-scheme: light)"
    srcset="https://raw.githubusercontent.com/ownctx/cli/main/assets/wordmark-light.svg"
  />
  <img
    alt="ownctx"
    src="https://raw.githubusercontent.com/ownctx/cli/main/assets/wordmark-light.svg"
    height="48"
  />
</picture>
<!-- markdownlint-enable MD033 MD041 -->

Reusable AI coding agent context templates — installed in one command, owned by your repository or user configuration, and upgraded by a 3-way merge.

[![npm version](https://img.shields.io/npm/v/ownctx)](https://www.npmjs.com/package/ownctx)
[![CI](https://github.com/ownctx/cli/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ownctx/cli/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/npm/l/ownctx)](https://github.com/ownctx/cli/blob/main/LICENSE)
[![Node >=24.15.0](https://img.shields.io/node/v/ownctx)](docs/getting-started.md)

```sh
npx ownctx install
```

Node `24.15.0` or later runs the CLI (`init` works as an alias for `install`). Once `install` renders the context files, your repository or user configuration runs with zero runtime dependency on `ownctx`.

![Interactive ownctx install walkthrough in a terminal](https://raw.githubusercontent.com/ownctx/cli/main/assets/demo-hero.gif)

## Quick start

Preview what `install` writes at your repository root, then render it:

```sh
npx ownctx install --dry-run
npx ownctx install
```

Install one or more templates from official IDs, npm, GitHub, a local folder, or a catalog (or pass `--scope user` / `-u` for user-level agent configuration, `--gitignored` for personal in-repo context, or `--no-metadata` for a one-shot render):

```sh
npx ownctx install spec-driven
npx ownctx install template-author --gitignored --yes
npx ownctx install @acme/template-kit @acme/security-pack --yes
npx ownctx install gh:acme/templates/kit#main
npx ownctx install ./path/to/template --no-metadata --yes
npx ownctx install @acme/user-kit --scope user
```

1. `install` detects existing agent files, your package manager, task runner, CI, and workspaces, asks the template's questions, previews every file change, and writes on your confirmation. When no harness is detected, multi-agent `install` defaults to neutral `agentsmd` rather than forcing a vendor harness.
2. When cloning an already-initialized `rulesync` repository, run `npx ownctx local` to choose only your local harness in gitignored `rulesync.local.jsonc` without altering committed team files.
3. To preview without writing, pass `--dry-run` (or `--diff` for unified diffs). To write without prompting, pass `--yes` (or `--no-input` / `CI=true` to disable prompts).
4. If you install a non-official template containing hooks, scripts, or tool configs under `--yes`, pass `--trust` after reviewing its files.
5. If the template generates `.ownctx/setup/<id>/setup.md`, open your AI coding agent, run that setup prompt to finish project-specific wiring, and delete it.

For a pinned version across a team, install `ownctx` as a dev dependency (`npm i -D ownctx`) or globally (`npm i -g ownctx`). Every command accepts `--json` for scripts and agents. See [Getting started](docs/getting-started.md) for a full walkthrough.

## Built for teams and organizations

Roll out `ownctx` across managed workstations, private networks, and multi-agent repositories:

- **Repository ownership without lock-in**: rendered files live in your repository as plain Git-tracked artifacts with zero runtime dependency on `ownctx`.
- **3-way upgrades across fleets**: `.ownctx/bases/<id>.json` merges upstream template updates around each repository's local edits instead of overwriting them.
- **Private registries, Git, and catalogs**: install internal templates from npm mirrors or private Git repos, and organize team catalogs under `.github/CODEOWNERS`.
- **Zero-dependency private mirroring**: mirror the bundled `ownctx` package onto your internal registry, install globally or with `npm i -D ownctx`, and run `ownctx` directly without `npx` (global installs defer automatically to repo-local pins).
- **MDM `config.json` and `managed.json`**: push machine-wide defaults, disable the built-in official or community catalogs for air-gapped workstations, narrow choices or enforce canonical source allowlists/blocklists, and inspect retroactive drift non-destructively via `ownctx status`.
- **Explicit `--trust` review**: non-official templates carrying scripts, hooks, or tool configs show their items before writing and require `--trust` under `--yes`.

See [Teams and organizations](docs/teams.md) for OS configuration paths, JSON snippets, and MDM examples.

## Persistence, multi-template, and layouts

`ownctx` supports multiple templates per directory (including mixed `rulesync` and `native` formats), three persistence modes, and two repository layouts ([Modes and Rulesync](docs/modes.md)):

- **Committed (default)**: stores shared state in `.ownctx/record.json` and per-template baselines in `.ownctx/bases/<id>.json`.
- **Personal gitignored (`--gitignored`)**: stores personal templates in `.ownctx/record.local.json` and fences them (plus bases, setup prompts, and rendered files) in `$GIT_COMMON_DIR/info/exclude`, keeping `git status` and `.gitignore` untouched and coexisting alongside committed templates. Move templates between modes with `npx ownctx persist <committed|gitignored>`.
- **One-shot (`--no-metadata`)**: renders template files directly with zero `.ownctx/` metadata.

### Native layout (standalone, no Rulesync)

Mode `native` works standalone without Rulesync. Any lowercase native harness template renders directly into project-root files, merges shared JSON configs entry by entry when declared via `merge` in `manifest.json`, and never installs, runs, or records Rulesync.

```text
your-repo/
├── CLAUDE.md
├── .mcp.json
├── .claude/
│   ├── rules/
│   ├── skills/
│   ├── agents/
│   └── settings.json
└── .ownctx/
    ├── record.json
    └── bases/
        └── <id>.json
```

### Multi-agent layout (optional `rulesync`)

When your team targets multiple AI coding agents from one source, `ownctx` pairs with optional [rulesync](https://github.com/dyoshikawa/rulesync). All installed `rulesync` templates share one `.rulesync/` source tree and `rulesync.jsonc`. Under default `--generated ignore`, committed `rulesync.jsonc` stays harness-neutral while each developer keeps their active harness(es) in gitignored `rulesync.local.jsonc`.

```text
your-repo/
├── rulesync.jsonc           # shared features (omits targets)
├── rulesync.local.jsonc     # gitignored per-developer harness(es)
├── .rulesync/
│   ├── rules/
│   ├── skills/
│   └── subagents/
├── .ownctx/
│   ├── record.json
│   └── bases/
│       └── <id>.json
└── (generated locally by rulesync)
    ├── CLAUDE.md, .claude/
    ├── AGENTS.md, .agents/
    └── .codex/, .cursor/, .github/copilot-instructions.md, ...
```

If `rulesync` is not installed when a template requires it, interactive `install` offers to install it (`npm i -D rulesync@<spec>` or `npm i -g rulesync@<spec>`, defaulting to `manifest.rulesync` or `latest` unless `--rulesync-version` is passed).

## Upgrades, modules, and removal

Edit every rendered file directly in Git. When a template publishes a new version, preview and apply a 3-way merge against `.ownctx/bases/<id>.json`:

```sh
npx ownctx upgrade --diff
npx ownctx upgrade
```

Non-overlapping edits merge in place:

```diff
 # Project rules

 ## Testing
 - Run unit tests before committing.
+- Run `npm run test:e2e` after changing API routes.   # your local edit (kept)

 ## Commits
 - Use Conventional Commits.
+- Reference the issue ID in pull request bodies.      # upstream v1.1.0 update (added)
```

If your local edit overlaps an upstream change on the same lines, `upgrade` leaves your live file untouched, stages the conflicted merge under `.ownctx/conflicts/files/<path>` beside `.ownctx/conflicts/PROCEDURE.md`, and exits `1` so you or your agent resolve only the overlap.

- **Inspect state and integrity**: run `npx ownctx status` to inspect installed committed and gitignored templates, local harnesses, pending conflicts, and `.ownctx/bases/<id>.json` hashes.
- **Optional modules**: manage template modules with `npx ownctx module list`, `npx ownctx module add <module>`, and `npx ownctx module remove <module>` ([Optional modules](docs/modules.md)).
- **Configure locally or reconfigure**: switch local harnesses in `rulesync.local.jsonc` with `npx ownctx local`, change modes or channels with `npx ownctx mode`, move persistence with `npx ownctx persist`, or re-prompt answers interactively with `npx ownctx reconfigure`.
- **Detach cleanly**: drop `.ownctx/` tracking metadata while keeping every rendered file intact with `npx ownctx detach` ([Upgrade, uninstall, and detach](docs/upgrade.md#detach-templates)).
- **Uninstall safely**: remove template-owned files, unmodified generated copies, and `.ownctx/` metadata while reverse-merging shared JSON/JSONC and preserving fenced user content with `npx ownctx uninstall` (local edits are preserved and staged under `--yes` by default unless you pass `--discard-edits`; [Upgrade, uninstall, and detach](docs/upgrade.md#uninstall-templates)).

## CLI and official templates

`ownctx` separates the template-agnostic CLI from any specific workflow:

- **Lifecycle commands**: `install` (`init`), `upgrade`, `uninstall`, `detach`, `status`, `templates`.
- **Configuration & modules**: `module` (`add`, `remove`, `list`), `mode`, `local`, `persist`, `reconfigure`.
- **Authoring & diagnostics**: `render`, `validate`, `docs` (`schema`).
- **`spec-driven` (official template in [`ownctx/templates`](https://github.com/ownctx/templates))**: install with `npx ownctx install spec-driven` or pick it from interactive `npx ownctx install`. Uses `rulesync` format to target `rulesync` agents, with a lean rule hierarchy, five subagents (including dedicated `<p>-plan-reviewer` and `<p>-reviewer` with a double-locked adaptive review loop and `stronger · medium` audit routing), a check gate contract, three delivery lanes (`trivial`, `bug`, and `change`), and five optional modules (`decisions`, `specs`, `hooks`, `ci`, and `worktree`). See the [`spec-driven` guide](https://github.com/ownctx/templates/blob/main/rulesync/spec-driven/README.md).
- **`template-author` (official authoring template in [`ownctx/templates`](https://github.com/ownctx/templates))**: guides an AI coding agent to extract an existing repository's agent context into a parameterized, validated `ownctx` template under `.ownctx/templates/<id>/` using `ownctx docs` and `ownctx validate`. Install temporarily with `npx ownctx install template-author --gitignored --yes` and remove cleanly with `npx ownctx uninstall template-author --yes`.

## Supported AI coding agents

`ownctx` renders any lowercase native harness format directly without per-harness adapters, and passes canonical target IDs straight through to `rulesync` for multi-agent generation:

| AI coding agent                                                        | CLI ID                                     | Support                                                  | Example native files                                                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Claude Code                                                            | `claudecode`                               | Native format and `rulesync`                             | `CLAUDE.md`, `.claude/rules/`, `.claude/skills/`, `.claude/agents/`, `.claude/settings.json`, `.mcp.json` |
| Codex CLI                                                              | `codexcli`                                 | Native format and `rulesync`                             | `AGENTS.md`, `.agents/skills/`, `.codex/agents/`, `.codex/hooks.json`, `.codex/config.toml`               |
| Antigravity CLI                                                        | `antigravity-cli`                          | Native format and `rulesync`                             | `AGENTS.md`, `.agents/rules/`, `.agents/skills/`, `.agents/agents/`, `.agents/hooks.json`                 |
| Copilot, Cursor, OpenCode, Cline, Windsurf, Orca, and any custom agent | `<id>` (e.g. `cursor`, `windsurf`, `orca`) | Any lowercase native format, plus all `rulesync` targets | Any project-root paths declared by the template                                                           |

## Documentation

- **[Documentation index](docs/README.md)** — Start, task guides, and generated reference
- **[Getting started](docs/getting-started.md)** — install, choose templates, use `--gitignored` or `--no-metadata`, and import existing agent files
- **[Modes and Rulesync](docs/modes.md)** — `native` vs `rulesync`, `--rulesync-install`, conversion, `ownctx mode`, and `ownctx local`
- **[Optional modules](docs/modules.md)** and **[Upgrade, uninstall, and detach](docs/upgrade.md)** — toggle modules, merge updates, resolve conflicts, inspect status, uninstall safely, and detach cleanly
- **[Teams and organizations](docs/teams.md)** — harness-neutral multi-developer repositories, `--scope user` dotfiles portability, private registries, team catalogs, and default configuration
- **[CLI reference](docs/reference.md)** and **[Manifest reference](docs/templates/manifest.md)** — commands, flags, exit codes, `--json`, records, and manifest schema
- **[Template authoring](docs/templates/README.md)** — build, `validate`, `render`, and publish templates or catalogs
- **[Changelog](CHANGELOG.md)** — release history

## Acknowledgements

Thanks to [rulesync](https://github.com/dyoshikawa/rulesync) by [dyoshikawa](https://github.com/dyoshikawa) and its contributors for powering optional multi-agent generation and cross-format conversion.

## Community and license

- **Questions and ideas**: [GitHub Discussions](https://github.com/ownctx/cli/discussions)
- **Contributing**: [Contributing guide](https://github.com/ownctx/cli/blob/main/CONTRIBUTING.md)
- **Maintainers**: [MAINTAINERS.md](https://github.com/ownctx/cli/blob/main/MAINTAINERS.md)
- **Security**: report vulnerabilities privately via the [security policy](https://github.com/ownctx/cli/blob/main/SECURITY.md)
- **License**: [MIT License](https://github.com/ownctx/cli/blob/main/LICENSE)
