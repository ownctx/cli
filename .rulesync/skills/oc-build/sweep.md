# After a removal, a rename, or a move

When a task removes, renames, or moves a name, file, or behavior, grep the repository (code, tests, docs,
config, and CI) and fix or report each remaining hit:

- **Identifiers and imports**: callers, types, files, and tests referencing the old name.
- **Quoted literals and lists**: string values, allowlists/ignore lists, template conditions, and test expectations.
- **Prose and comments**: README, docs, help text, error messages, scripts, and CI workflows describing the
  old behavior.
- **Relative paths, links, and scoped rule `globs:`**: `../` links, section anchors, scoped rule `globs:` for
  moved or renamed paths, and paths built from the moved file's location.

Run the targeted test of any split or moved file right after moving it.
