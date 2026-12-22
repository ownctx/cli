// Resolves the Rulesync target ID for `rulesync import` when converting a native template.
// Known targets convert directly; unlisted formats use `--from`, recorded `importTarget`, or a prompt.
import { invalidHarness, isRulesyncTarget } from "../../core/harnesses.ts";
import { canAsk, CliError, type WriteFlags } from "../../core/output.ts";
import type { Choice } from "../../core/prompts.ts";
import { LOWER_NAME } from "../../core/schemas/record-schema.ts";
import { conversionOf } from "../../engines/engines.ts";

const OTHER = "__other__";

const COMMON_TARGETS: readonly Choice[] = [
  { value: "claudecode", label: "Claude Code" },
  { value: "codexcli", label: "Codex CLI" },
  { value: "antigravity-cli", label: "Antigravity CLI" },
  { value: "copilot", label: "GitHub Copilot" },
  { value: "cursor", label: "Cursor" },
  { value: "opencode", label: "OpenCode" },
  { value: "cline", label: "Cline" },
  { value: "kilo", label: "Kilo Code" },
  { value: "junie", label: "JetBrains Junie" },
  { value: "agentsmd", label: "AGENTS.md" },
  { value: OTHER, label: "Other (enter a Rulesync target ID)" },
];

export interface ImportTargetOptions {
  /** The template's format declared in `manifest.json`. */
  readonly format: string;
  /** The target answers for this run (mode and harnesses). */
  readonly answers: { readonly mode: string; readonly harnesses: readonly string[] };
  /** Explicit Rulesync import target passed via `--from <target>`. */
  readonly from?: string | undefined;
  /** Previously persisted `importTarget` from `.ownctx/record.json`. */
  readonly recorded?: string | undefined;
  /** Command flags controlling whether interactive prompts may run. */
  readonly flags?: WriteFlags | undefined;
}

/**
 * Resolves the Rulesync import target for converting a native template, or returns `undefined` when
 * no conversion takes place (`conversionOf(format, answers) === null`).
 */
export async function resolveImportTarget(
  options: ImportTargetOptions,
): Promise<string | undefined> {
  const { format, answers, from, recorded, flags } = options;
  if (conversionOf(format, answers) === null) return undefined;
  if (isRulesyncTarget(format)) return format;
  const explicit = from ?? recorded;
  if (explicit !== undefined) {
    if (!LOWER_NAME.test(explicit)) throw invalidHarness([explicit]);
    return explicit;
  }
  if (flags !== undefined && canAsk(flags)) {
    const { select, text } = await import("../../core/prompts.ts");
    const chosen = await select(
      `Template format "${format}" is not a known Rulesync target. Which Rulesync target should rulesync import its files as?`,
      COMMON_TARGETS,
      "claudecode",
    );
    if (chosen !== OTHER) return chosen;
    return text("Rulesync target ID to import from:", "", (value) =>
      LOWER_NAME.test(value)
        ? undefined
        : "Expected lowercase letters, digits, and hyphens (e.g. windsurf or cursor)",
    );
  }
  throw new CliError(
    "UNSUPPORTED_CONVERSION",
    `template format "${format}" is not a known Rulesync target: pass --from <target> to choose which Rulesync target rulesync imports its files as; nothing was written`,
  );
}
