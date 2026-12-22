# Internal documentation audit — `ownctx` (all 4 repositories)

Audit performed directly across all 25 Markdown files (~4,000 lines) in `ownctx/cli`, `../templates`, `../catalog`, and `../.github`, plus `src/commands/program*.ts` and `src/features/docs/docs.ts`.

## 1. Current footprint & structural diagnosis

| Repo | Files | Main issues identified |
| --- | --- | --- |
| `ownctx/cli` | `README.md` (198L), `docs/README.md` (64L), 5 CLI guides (`getting-started` 264L, `modes` 190L, `modules` 111L, `upgrade` 237L, `teams` 362L), 7 `docs/templates/*` (1,125L), `docs/reference.md` (583L, generated), `CONTRIBUTING.md`, `ARCHITECTURE.md`, `SECURITY.md`, `brand/README.md` | Dense spec-dump prose; enterprise/MDM fronted before solo value; internal jargon (`harness`, `double-locked adaptive review loop`, `fences`, `reverse-merging`) used without plain-English intros; `SECURITY.md` duplicated verbatim from `ownctx/.github`; `schemas/catalog-entry.json` omitted from `ownctx docs schema`. |
| `ownctx/templates` | `README.md` (50L), `rulesync/spec-driven/README.md` (207L) | `rulesync/template-author/` has **no `README.md`**; repo has **no `CONTRIBUTING.md`**; `spec-driven/README.md` opens with architecture jargon instead of concrete user benefit ("what it actually improves in your daily coding workflow"). |
| `ownctx/catalog` | `README.md` (94L), `CONTRIBUTING.md` (72L) | `README.md` spends 30 lines on maintainer-only `git config insteadOf` pre-launch testing; `CONTRIBUTING.md` overlaps with `ownctx/cli/docs/templates/catalog-repository.md`. |
| `ownctx/.github` | `profile/README.md` (36L), `SECURITY.md` (25L) | Clean and lean; `SECURITY.md` links straight to `cli`'s advisory URL (should clarify reporting for all org repos if it becomes the single canonical policy). |

## 2. Six root causes of the "compact / AI-written / hard without context" feel

1. **No human problem statement ("Why does this exist?")**: `README.md` skips the relatable pain (copy-pasting `CLAUDE.md` / `.cursor/rules` / skills across repos, losing local tweaks on updates, teams using mixed AI tools, fear of lock-in) and jumps straight into flag variations.
2. **Enterprise & edge-case overload up front**: `README.md:41-74` dumps `--scope user`, `--gitignored`, `--no-metadata`, `--trust`, `rulesync.local.jsonc`, and MDM `config.json`/`managed.json` *before* showing the 3-way merge diff (`L129`) or what commands exist (`L155`).
3. **Internal machinery instead of user value** (classic example: `README.md:153` describing `spec-driven` as *"a lean rule hierarchy, five subagents (including dedicated `<p>-plan-reviewer` and `<p>-reviewer` with a double-locked adaptive review loop and `stronger · medium` audit routing), a check gate contract..."* — sounds generic, opaque, and unappealing instead of explaining what a developer actually gains).
4. **Unexplained jargon contradicting `brand/README.md:81`**: `brand/README.md:81` explicitly says *"Don't use internal jargon (`harness`, `spec-driven`) in public copy"*, yet public docs use `harness`, `fences`, `baselines`, `reconcile`, `reverse-merge`, `retire-targets` without plain-English framing.
5. **Implicit steps & unexplained transitions**:
   - Mentions "3-way merge" and `.ownctx/bases/<id>.json` before explaining in 2 simple sentences *how* it compares original template + your edits + new template.
   - Tells users "open your AI coding agent, run `.ownctx/setup/<id>/setup.md`" without explaining *how* (e.g., ask your agent to read and follow that file) or *why* (templates stay stack-agnostic; your agent wires project-specific test/lint commands once).
   - References `rulesync.local.jsonc`, `$GIT_COMMON_DIR/info/exclude`, `mode native` vs `rulesync`, `--generated ignore` vs `commit`, `detach` vs `uninstall` vs `--no-metadata` without inline explanation or direct links at the exact point of mention.
   - `docs/getting-started.md`, `modes.md`, `upgrade.md`, `teams.md` pack spec-level error codes (`MISSING_TEMPLATE`, `UNUSABLE_SOURCE`, `FOLD_CONFLICT`, `POLICY_DRIFT`) and corner cases into 6–10 line bullet walls.
6. **Poor per-command discoverability**: All 14 commands are buried across 5 long guides or dumped as raw flag tables in 583-line `docs/reference.md`.

## 3. Command-by-command discoverability audit (all 14 commands)

| Command | Current home | Current gap for a human reader |
| --- | --- | --- |
| `install` (`init`) | `README.md`, `getting-started.md` | Too many flags too early; setup-prompt step and persistence choices left implicit. |
| `upgrade` | `README.md:127`, `upgrade.md:47` | Great diff buried too low in `README.md`; 3-way merge intuition should precede the state matrix. |
| `detach` | `upgrade.md:207` (very bottom!) | Key zero-lock-in trust builder is hidden at the bottom; needs prominent contrast with `uninstall`. |
| `uninstall` | `upgrade.md:166` | Dense jargon table ("reverse-merged", "fenced blocks"); needs clear human promise ("removes template files, keeps your edits safe"). |
| `status` | `upgrade.md:33` (12 lines) | Zero example output; reader doesn't see what it looks like or when to use it. |
| `templates` | `getting-started.md:94` | Good example, immediately followed by a 40-line wall of catalog resolution edge cases. |
| `module` (`list`/`add`/`remove`) | `modules.md` | Cleanest existing guide; just needs light de-jargoning and clearer "why modules" intro. |
| `mode` | `modes.md:130` | Buried behind technical Rulesync details; needs clear "1 agent vs multi-agent team" decision framing first. |
| `local` | Split across 3 guides | Missing one concrete "I just cloned my team's repo → run `npx ownctx local`" walkthrough with expected output. |
| `persist` | `upgrade.md:151` (12 lines) | Never explains the human story ("tried privately with `--gitignored`, now share with team via `persist committed`"). |
| `reconfigure` | `getting-started.md:257` (8 lines) | Hidden at the bottom with no concrete scenario or example. |
| `render` | `templates/test-and-publish.md:21` | Solid for authors; needs 1-line pointer from command map. |
| `validate` | `templates/test-and-publish.md:6` | Solid for authors; needs 1-line pointer from command map. |
| `docs` (`schema`) | `templates/README.md:31` | Under-sold (offline version-matched docs/schemas for humans & agents); misses `catalog-entry` schema. |

## 4. `src/commands/program-*.ts` coupling reminder
Every command's `--help` footer (`helpAfter` in `src/commands/program-{lifecycle,config,authoring}.ts`) hardcodes a GitHub URL to `docs/<file>.md#<anchor>`. Any renamed file or heading anchor in `docs/` MUST update those `helpAfter` paths (and `scripts/docs-generate.ts`, `scripts/docs-config.ts`, `scripts/docs-catalog.ts`).
