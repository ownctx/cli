# Version-decoupled CLI wrappers & template orchestrators — research

Researched 2026-12-22 across software architecture standards, RFCs, and real-world CLI orchestrators.

## 1. Core Verdicts
- **Thin orchestrator + template-owned tool compatibility (`manifest.rulesync`)**: **supported** — aligns with Copier (`_min_copier_version`), Helm (`kubeVersion`), `pre-commit` (`minimum_pre_commit_version`), npm `peerDependencies`/`engines`, Terraform Plugin Protocol, and Git porcelain v2.
- **Claiming literally "works with ANY version of tool X"**: **not supported** — every orchestrator that invokes subcommands, flags, config keys, or JSON output has a real **minimal wire-contract floor** (Hyrum's Law; RFC 9413).
- **Tolerant Reader for additive metadata + explicit failure on contract violation**: **supported** — ignore unknown additive fields (Martin Fowler; Git porcelain v2), never use local snapshot tables as runtime allowlists, and fail visibly with actionable stderr remediation when the minimal contract or underlying tool fails (`clig.dev`).

## 2. Key Principles & Standards
- **Tolerant Reader (Martin Fowler, `martinfowler.com`)**: ignore unknown fields, extract only what you need, use defaults for optional fields; avoid strict schema-driven binding that breaks on upstream additions.
- **Postel's Law Critique (RFC 9413, *Maintaining Robust Protocols*, June 2023, `rfc-editor.org`)**: unbounded tolerance hides silent breakage and causes protocol decay; keep error boundaries explicit and bounded ("virtuous intolerance").
- **Hyrum's Law (`hyrumslaw.com`)**: every subcommand, flag, exit code, stdout shape, or config key the wrapper touches becomes an implicit contract — keep that surface as small as possible.
- **Wire-Contract Versioning vs Implementation Version Coupling**:
  - *Terraform Plugin Protocol v5/v6* (`developer.hashicorp.com`): decouples CLI version from provider versions via a tiny stable protocol version, not implementation semver.
  - *Git Porcelain v2* (`git-scm.com`): machine-readable stability contract separate from human output, with extensible `#` headers governed by Tolerant Reader.
  - *LSP* (`microsoft.github.io`): initialize-time capability negotiation (useful only when an orchestrator genuinely must adapt optional protocol features; overkill for a thin CLI wrapper).
- **Thin Orchestrator vs Thick Adapter**: avoid "leaky shadow schemas" where the wrapper mirrors the underlying tool's feature matrix, target list, or validation rules.

## 3. Precedents Matrix
- **Copier** (`_min_copier_version`), **Helm** (`kubeVersion`), **`pre-commit`** (`minimum_pre_commit_version`): template/repo owns minimum version; orchestrator stays decoupled from template features.
- **npm `engines` / `peerDependencies`**: distinguishes advisory warnings (default) from hard refusal (`--engine-strict`), and leaves the host binary authoritative without bundling duplicates.
- **Corepack** (`packageManager` exact pin + hash): maximizes CI reproducibility, opposite of range-tolerant decoupling.

## 4. Two-Contract Model for `ownctx` ↔ `rulesync`
1. **Minimal Wire-Contract Floor (owned by `ownctx`)**: the tiny set of CLI subcommands, flags, JSON schemas (`plan.version: 4`, `import --json`), safety config keys, and fenced markers `ownctx` itself invokes. Documented explicitly as a protocol contract, never a Rulesync version pin.
2. **Domain & Template Compatibility (owned by templates)**: `manifest.rulesync`, features, targets, frontmatter, and optional Rulesync config keys belong strictly to the template and to Rulesync itself. `RULESYNC_TARGETS` / `schemas/manifest.json` remain non-blocking autocomplete metadata only.

## 5. Anti-Patterns to Avoid
1. Leaky shadow schemas (hard-validating Rulesync targets/features/config in `ownctx`).
2. `if (rulesyncVersion >= X)` feature matrices for template-domain capabilities.
3. Unbounded silent tolerance (swallowing Rulesync errors or hiding wire-protocol mismatches).
4. Promising "any version" without naming the minimal wire contract `ownctx` actually depends on.
5. Pre-release semver traps in `manifest.rulesync` range matching (Helm `kubeVersion` gotcha).
