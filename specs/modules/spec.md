# modules

Add and remove optional template modules declaratively across both `rulesync` and native harness formats.

## Non-goals

- Restricting modules to skill folders only (any template file kind or shared JSON entry may belong to a
  module).
- Scanning non-skill shared folders for unrelated stray files during `ownctx module remove`.

## Requirements

### Requirement: Format-agnostic module files and combined conditions

The system SHALL allow any template `files[]` entry in `manifest.json` to declare `module`, `when`, or both
together, including the entry if and only if the module is active and the `when` expression evaluates to true.

#### Scenario: Manifest entry combines module and when

- WHEN a template manifest declares a `files[]` entry with both `module: "<m>"` and `when: "<expr>"`
- THEN schema validation accepts the entry, static template checking validates `when`, and rendering includes
  the file only when `<m>` is enabled and `<expr>` evaluates to true.

### Requirement: Add an optional module

The system SHALL manage optional modules via `ownctx module add <module>`, `ownctx module remove <module>`,
and `ownctx module list` (supporting `--template <id>` when 2+ templates are installed, auto-resolving when
unique or prompting on a TTY, and supporting `--scope/-u` and unified write flags), writing module setup
prompts to `.ownctx/setup/<id>/<module>.md` outside `.ownctx/bases/<id>.json`.

#### Scenario: Manage modules with `ownctx module add`, `remove`, and `list`

- WHEN a user runs `ownctx module add <module> --yes` (with optional `--template <id>` when multiple
  installed templates declare `<module>`) or `ownctx module list`
- THEN `module list` displays available and active modules per installed template without modifying disk,
  and `module add` writes/merges the module's files, writes `.ownctx/setup/<id>/<module>.md` on off-to-on
  transition only, updates the template's record entry and `.ownctx/bases/<id>.json`, runs Rulesync
  generation when applicable, and exits `0`.

### Requirement: Remove an optional module safely

The system SHALL remove a module's unmodified files, shared JSON entries not owned by another template,
unmodified generated copies, and `.ownctx/setup/<id>/<module>.md` via `ownctx module remove <module>` while
protecting user-edited module files and stray files inside removed skill folders unless `--force` is passed.

#### Scenario: Remove unmodified versus edited module files

- WHEN a user runs `ownctx module remove <module> --yes` (with optional `--template <id>`)
- THEN the system deletes unmodified module files, unmodified dropped generated copies, and
  `.ownctx/setup/<id>/<module>.md` (pruning empty directories safely), preserves entries still owned by other
  installed templates, and refuses without deleting edited module files or stray skill-folder files unless
  `--force` is passed.
