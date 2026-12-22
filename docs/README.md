# ownctx documentation

Browse documentation by tier: get started, follow a goal-oriented guide, or look up generated reference.

## Start

- [Getting started](getting-started.md): install `ownctx`, preview and render templates, choose committed,
  `--gitignored`, or `--no-metadata` persistence, bring existing agent files, and reconfigure answers.
- [Your first template](templates/first-template.md): build a minimal template, validate it with
  `ownctx validate`, and render it into a scratch project.

## Guides

### CLI workflows

- [Modes and Rulesync](modes.md): choose between standalone `native` mode and multi-agent `rulesync` mode,
  configure `--rulesync-install`, convert formats with `--from`, switch modes with `ownctx mode`, and select local
  harnesses with `ownctx local`.
- [Optional modules](modules.md): list, add, and remove format-agnostic template modules with `ownctx module list`,
  `ownctx module add`, and `ownctx module remove`.
- [Upgrade, uninstall, and detach](upgrade.md): understand `.ownctx/` metadata, inspect state with
  `ownctx status`, merge upstream updates with `ownctx upgrade`, resolve staged conflicts, uninstall safely with
  `ownctx uninstall`, and detach cleanly with `ownctx detach`.
- [Teams and organizations](teams.md): configure harness-neutral multi-developer repositories, `--scope user`
  dotfiles portability, private registries and zero-dependency mirroring, private templates, layered `config.json` and
  `managed.json` settings, organization catalogs, and air-gapped defaults.

### Template authoring

- [Templates and authoring](templates/README.md): author `rulesync` and native harness templates, test with
  `ownctx validate` and `ownctx render`, read bundled docs with `ownctx docs`, use `template-author`, publish
  packages, and host team catalogs.

## Reference

Generated from the CLI and schemas by `npm run docs:write`:

- [CLI reference](reference.md): commands (`install`/`init`, `upgrade`, `uninstall`, `detach`, `status`,
  `templates`, `module`, `mode`, `local`, `persist`, `reconfigure`, `render`, `validate`, `docs`), flags, exit
  codes, `--json` contract, `.ownctx/record.json` / `.ownctx/record.local.json`, `.ownctx/bases/<id>.json`,
  `.ownctx/generated.json`, catalog files, and configuration files (`config.json`, `managed.json`).
- [Manifest reference](templates/manifest.md): every `manifest.json` key generated from the validation schema.

## Official templates

Hosted in [`ownctx/templates`](https://github.com/ownctx/templates), indexed by
[`ownctx/catalog`](https://github.com/ownctx/catalog), and installed via `ownctx install <id>`:

- [`spec-driven`](https://github.com/ownctx/templates/blob/main/rulesync/spec-driven/README.md): official
  multi-agent template with rule layers, workflow lanes, subagents, a check gate contract, and five optional modules.
- `template-author`: official authoring template with a skill that extracts an existing repository's agent context into
  a validated reusable template under `.ownctx/templates/<id>/`.

## Repository and security

Only `docs/templates/` and `schemas/` ship in the npm package (for `ownctx docs`). Top-level `docs/*.md` guides and
these root files live in the repository only:

- [Security policy](https://github.com/ownctx/cli/blob/main/SECURITY.md): supported versions, scope, and
  private vulnerability reporting.
- [Contributing guide](https://github.com/ownctx/cli/blob/main/CONTRIBUTING.md): repository quickstart,
  gate commands, releases, and glossary.
- [Architecture overview](https://github.com/ownctx/cli/blob/main/ARCHITECTURE.md): `src/` module map and
  invariants.
