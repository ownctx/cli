# Templates and authoring

An `ownctx` template is a folder containing `manifest.json` and a `files/` directory of Liquid templates. `ownctx`
renders those files either directly at project-root paths for any lowercase native agent format (`claudecode`,
`antigravity-cli`, `codexcli`, `windsurf`, `orca`, etc.) with zero Rulesync dependency, or into `.rulesync/` sources
for multi-agent generation with `rulesync`.

## Quickstart

- [Your first template](first-template.md): build a minimal standalone template with a variable and optional module,
  validate it with `npx ownctx validate`, preview it with `npx ownctx render`, and install it with `npx ownctx install`.
- **Extract from an existing repository**: install the official `template-author` template from `ownctx/templates`
  (`npx ownctx install template-author --gitignored --yes`) to let your AI coding agent turn existing repository rules,
  skills, hooks, and MCP configs into a validated template under `.ownctx/templates/<id>/`.

## Authoring guides

- [Author a template](authoring.md): folder layout, manifest `files[]` entries, format-agnostic `modules` (including
  combined `module` + `when`), variables, built-in `ownctx.*` values, Liquid checks, partials, and designing for
  `ownctx upgrade`.
- [Template formats](formats.md): choose between standalone native agent formats (any lowercase agent ID) and
  multi-agent `rulesync` format, declarative JSON `merge`, hooks configuration, and cross-format conversion with
  `--from`.
- [Test and publish a template](test-and-publish.md): check templates with `npx ownctx validate`, inspect renders with
  `npx ownctx render`, test answer combinations and `ownctx upgrade --diff`, version under `1.x`, ship via folder, npm,
  or Git, and list in a catalog.
- [Host a catalog repository](catalog-repository.md): catalog layout, caching behavior, and copyable README,
  contributing guide, and CI workflow.

## Reference

Read any authoring guide or JSON Schema directly from the installed CLI with `ownctx docs [topic]` or
`ownctx docs schema [manifest|catalog|catalog-entry|config|managed]`:

- [Manifest reference](manifest.md): every `manifest.json` key, generated from the validation schema.
- [CLI commands](../commands.md): purpose, examples, and disk impact for every command, including `install`, `render`,
  `validate`, `docs`, and `templates`.
- [CLI reference](../reference.md#commands): generated flag tables, schemas, and exit codes.

## Real-world examples

- [`spec-driven`](https://github.com/ownctx/templates/blob/main/rulesync/spec-driven/README.md): official
  multi-agent `rulesync`-format template demonstrating optional modules, folder detection, computed variables, and
  Liquid partials.
- [`template-author`](https://github.com/ownctx/templates/blob/main/rulesync/template-author/README.md): official skill
  template guiding agents through `ownctx docs` and `ownctx validate`.
