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

Share, customize, and upgrade AI coding agent context across repositories — plain Git files, zero runtime lock-in, and edit-safe 3-way merges.

[![npm version](https://img.shields.io/npm/v/ownctx)](https://www.npmjs.com/package/ownctx)
[![CI](https://github.com/ownctx/cli/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ownctx/cli/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/npm/l/ownctx)](https://github.com/ownctx/cli/blob/main/LICENSE)
[![Node >=24.15.0](https://img.shields.io/node/v/ownctx)](docs/getting-started.md)

```sh
npx ownctx install
```

Requires Node `24.15.0` or later (`init` works as an alias for `install`). Once `install` writes your files, your repository runs with zero runtime dependency on `ownctx`.

![Interactive ownctx install walkthrough in a terminal](https://raw.githubusercontent.com/ownctx/cli/main/assets/demo-hero.gif)

## Why ownctx?

- **Own your files, zero lock-in**: `install` renders plain Markdown and JSON files straight into your repository or user config. Edit anything directly in Git, render one-shot with `--no-metadata`, or run `ownctx detach` anytime to remove `.ownctx/` tracking while keeping every rendered file intact.
- **Edit-safe 3-way upgrades**: `ownctx upgrade` merges upstream template updates around your local edits using `.ownctx/bases/`. Non-overlapping changes merge in place, while conflicting lines leave your live file untouched and stage safely under `.ownctx/conflicts/` with a resolution guide:

```diff
 # Project rules

 ## Testing
 - Run unit tests before committing.
+- Run `npm run test:e2e` after changing API routes.   # your local edit (kept)

 ## Commits
 - Use Conventional Commits.
+- Reference the issue ID in pull request bodies.      # upstream v1.1.0 update (added)
```

- **Solo standalone or multi-agent teams**: use standalone `native` mode with zero Rulesync when your project targets one AI coding agent, or `rulesync` mode to keep one agent-neutral `.rulesync/` source in Git while each developer picks their own AI coding agent locally via `ownctx local` (stored in gitignored `rulesync.local.jsonc`, without touching `.gitignore`).
- **Safe previews, private trials, and clean removal**: inspect every change before writing with `--dry-run` or `--diff`, try personal templates without dirtying `git status` via `--gitignored`, promote them to team-shared later with `ownctx persist`, and remove templates cleanly with `ownctx uninstall` (preserving locally modified files by default).
- **Composable and cross-project**: add or remove optional template modules on demand with `ownctx module`, stack multiple templates in one repository, update answers anytime with `ownctx reconfigure`, or manage personal cross-project agent config with `--scope user`.
- **Built for teams and private setups**: install internal templates from private npm registries, private Git repositories, or team catalogs, mirror the zero-dependency `ownctx` CLI internally without `npx`, and optionally distribute machine defaults or policies with `config.json` and `managed.json`. See [Teams and organizations](docs/teams.md).
- **Official templates in [`ownctx/templates`](https://github.com/ownctx/templates)**:
  - [`spec-driven`](https://github.com/ownctx/templates/blob/main/rulesync/spec-driven/README.md): structured `/plan` → `/build` → `/ship` workflow that scales ceremony to task size, wires into your repository's own lint and test commands, runs a fresh diff review before shipping, and includes five optional modules.
  - [`template-author`](https://github.com/ownctx/templates/blob/main/rulesync/template-author/README.md): install temporarily with `--gitignored` (or `--scope user`) to extract a template from a repository, author one from scratch, or audit and prepare it for publishing and catalog listing.

## Quick start

1. Preview what `install` writes at your repository root, then render it:

   ```sh
   npx ownctx install --dry-run
   npx ownctx install
   ```

2. If the template generates `.ownctx/setup/<id>/setup.md`, open your AI coding agent, run that setup prompt to wire project-specific commands, and delete it. If you just cloned a team repository that uses `rulesync`, run `npx ownctx local` to enable your AI coding agent locally.

See [Getting started](docs/getting-started.md) for template sources, persistence modes, existing agent files, and non-interactive flags.

## Commands

Run `ownctx <command> --help` for options, or open the [Command guide](docs/commands.md) for examples and disk impact:

| Command                                       | What it does                                                                      |
| --------------------------------------------- | --------------------------------------------------------------------------------- |
| [`install`](docs/commands.md#install)         | Install one or more templates into project or user scope (`init` alias)           |
| [`upgrade`](docs/commands.md#upgrade)         | Merge upstream template updates around your local edits with a 3-way merge        |
| [`uninstall`](docs/commands.md#uninstall)     | Remove installed templates while preserving locally modified files by default     |
| [`detach`](docs/commands.md#detach)           | Drop `.ownctx/` tracking metadata while keeping every rendered file intact        |
| [`status`](docs/commands.md#status)           | Inspect installed templates, local agents, pending conflicts, and baseline hashes |
| [`templates`](docs/commands.md#templates)     | Discover official, catalog, and local templates                                   |
| [`module`](docs/commands.md#module)           | List, add, or remove optional template modules                                    |
| [`mode`](docs/commands.md#mode)               | Switch a template between standalone `native` and multi-agent `rulesync` modes    |
| [`local`](docs/commands.md#local)             | Choose your local AI coding agents in gitignored `rulesync.local.jsonc`           |
| [`persist`](docs/commands.md#persist)         | Move installed templates between committed and `--gitignored` persistence         |
| [`reconfigure`](docs/commands.md#reconfigure) | Re-prompt answers for an installed template and re-render cleanly                 |
| [`render`](docs/commands.md#render)           | Render a template into an empty directory without writing `.ownctx/` metadata     |
| [`validate`](docs/commands.md#validate)       | Validate a template directory (`manifest.json`, Liquid, variables, dry render)    |
| [`docs`](docs/commands.md#docs)               | Read built-in template authoring guides and JSON Schemas from the CLI             |

## Documentation

- **[Documentation index](docs/README.md)** — browse all guides and generated reference
- **[Getting started](docs/getting-started.md)** — first install, persistence options, setup prompts, and existing files
- **[Command guide](docs/commands.md)** — purpose, examples, output, and disk impact for every command
- **[Modes and Rulesync](docs/modes.md)** — `native` vs `rulesync`, format conversion, `mode`, and `local`
- **[Optional modules](docs/modules.md)** and **[Upgrade, uninstall, and detach](docs/upgrade.md)** — modules, 3-way merges, conflicts, `persist`, `uninstall`, and `detach`
- **[Teams and organizations](docs/teams.md)** — private registries, team catalogs, `config.json`, `managed.json`, and `--scope user`
- **[Template authoring](docs/templates/README.md)** — build, `validate`, `render`, and publish templates or catalogs
- **[CLI reference](docs/reference.md)** and **[Changelog](CHANGELOG.md)** — generated flags, schemas, exit codes, and release history

## Acknowledgements

Thanks to [rulesync](https://github.com/dyoshikawa/rulesync) by [dyoshikawa](https://github.com/dyoshikawa) and its contributors for powering optional multi-agent generation and cross-format conversion.

## Community and license

- **Questions and ideas**: [GitHub Discussions](https://github.com/ownctx/cli/discussions)
- **Contributing**: [Contributing guide](https://github.com/ownctx/cli/blob/main/CONTRIBUTING.md)
- **Security**: report vulnerabilities privately via the [security policy](https://github.com/ownctx/.github/blob/main/SECURITY.md)
- **License**: [MIT License](https://github.com/ownctx/cli/blob/main/LICENSE)
