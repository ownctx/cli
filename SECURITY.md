# Security policy

## Supported versions

Only the latest 1.x release receives security fixes.

## Report a vulnerability

Report vulnerabilities privately through GitHub's
[private vulnerability reporting](https://github.com/ownctx/cli/security/advisories/new) (open the
**Security** tab, then select **Report a vulnerability**). Do not open a public issue or pull request.

Include your `ownctx` version (`npx ownctx --version`), the command you ran, and a minimal reproduction. Expect an
acknowledgment within 7 days and an initial assessment within 14 days.

## Scope

- Security reports cover the `ownctx` CLI, official templates in `ownctx/templates` (`@ownctx/*` and
  `gh:ownctx/*`), the `ownctx/catalog` index, and the release pipeline (`.github/workflows/` and npm provenance).
- `ownctx` calls `npm`, `git`, and optionally `rulesync`; sends no telemetry; and does not execute template scripts
  or hooks during `install`, `upgrade`, `templates`, `validate`, or `render`.
- Non-official templates show an interactive preview of scripts, hooks, and tool-config artifacts before writing (or
  require `--trust` alongside `--yes`).
- Report vulnerabilities in upstream tools (`rulesync`, Node.js, `git`, `npm`, or AI coding harnesses) to their
  respective maintainers.
