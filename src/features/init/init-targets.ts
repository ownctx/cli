// Install target validation and installed-template resolution shared across `install`, `local`,
// `mode`, `module`, and `reconfigure`.
import pkg from "../../../package.json" with { type: "json" };
import { canAsk, CliError, type Output, type WriteFlags } from "../../core/output.ts";
import { select } from "../../core/prompts.ts";
import { findTemplate, readAllRecords } from "../../core/record.ts";
import type { ManagedPolicy } from "../../core/schemas/config-schema.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type AllRecords,
  type InstalledTemplate,
  RECORD_FILE,
} from "../../core/schemas/record-schema.ts";
import { effectiveScope } from "../../core/scope.ts";
import type { DetectReport } from "../detect/detect.ts";
import { checkPolicyScope } from "../templates/templates-policy.ts";

/**
 * Refuses `--root-rule` in mode native (invalid usage, exit 2) or when it names no root file the
 * project has. When root files do not differ, import keeps both and the flag changes nothing.
 */
export function checkRootRule(
  choice: string | undefined,
  report: DetectReport,
  mode?: string,
): void {
  if (choice !== undefined && mode === "native")
    throw new CliError(
      "ROOT_RULE_IN_NATIVE",
      "--root-rule applies to the import into .rulesync/, which mode native does not make: drop it; nothing was written",
      "usage",
    );
  const roots = report.agentFiles.filter((path) => !path.includes("/"));
  if (choice === undefined || choice === "both" || roots.includes(choice)) return;
  throw new CliError(
    "INVALID_ROOT_RULE",
    `--root-rule ${choice} names no root file the project has; choose among both${roots.map((r) => `, ${r}`).join("")}; nothing was written`,
  );
}

/**
 * Loads installed records for `root`, resolves effective scope, runs optional pre-checks and policy
 * scope enforcement, and refuses when no templates are installed.
 */
export function loadInstalledRecords(options: {
  readonly root: string;
  readonly out: Pick<Output, "warn">;
  readonly scopeFlags?: {
    readonly scope?: TargetScope | undefined;
    readonly user?: boolean | undefined;
  };
  readonly policy?: ManagedPolicy | undefined;
  readonly beforeCheck?: ((scope: TargetScope) => void) | undefined;
  readonly emptyMessage?: string | undefined;
}): { readonly records: AllRecords; readonly scope: TargetScope } {
  const { root, out, scopeFlags, policy, beforeCheck, emptyMessage } = options;
  const records = readAllRecords(root, pkg.version, {
    onWarn: (message) => {
      out.warn([message]);
    },
  });
  const scope = effectiveScope(scopeFlags ?? {}, records);
  beforeCheck?.(scope);
  if (policy !== undefined) checkPolicyScope(scope, policy);
  if (records.templates.length === 0) {
    throw new CliError(
      "NO_RECORD",
      emptyMessage ?? `no ${RECORD_FILE} here: run ownctx install first; nothing was written`,
    );
  }
  return { records, scope };
}

/** Looks up `templateId` in `records`, throwing `TEMPLATE_NOT_FOUND` naming installed IDs when absent. */
export function requireInstalledTemplate(
  records: AllRecords,
  templateId: string,
): InstalledTemplate {
  const found = findTemplate(records, templateId);
  if (found !== null) return found;
  const installed = records.templates.map((entry) => entry.id).join(", ");
  throw new CliError(
    "TEMPLATE_NOT_FOUND",
    `template "${templateId}" is not installed here (installed: ${installed}); nothing was written`,
  );
}

/**
 * Selects one installed template: explicit `templateId` if given, sole candidate if only one
 * matches, interactive `select` on a TTY, or `AMBIGUOUS_TEMPLATE` off a TTY.
 */
export async function pickInstalledTemplate(options: {
  readonly records: AllRecords;
  readonly templateId?: string | undefined;
  readonly candidates?: readonly InstalledTemplate[] | undefined;
  readonly flags: WriteFlags;
  readonly prompt: string;
  readonly ambiguousMessage: string;
}): Promise<InstalledTemplate> {
  const { records, templateId, flags, prompt, ambiguousMessage } = options;
  if (templateId !== undefined) return requireInstalledTemplate(records, templateId);
  const candidates = options.candidates ?? records.templates;
  if (candidates.length === 1 && candidates[0] !== undefined) return candidates[0];
  if (canAsk(flags)) {
    const choices = candidates.map((entry) => ({
      value: entry.id,
      label: entry.id,
      hint: `${entry.record.mode} · ${entry.persistence}`,
    }));
    const pickedId = await select(prompt, choices, choices[0]?.value ?? "");
    return requireInstalledTemplate(records, pickedId);
  }
  throw new CliError("AMBIGUOUS_TEMPLATE", ambiguousMessage, "usage");
}
