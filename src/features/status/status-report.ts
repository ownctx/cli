// Read-only `ownctx status` capability with integrity checks: inspects committed and gitignored
// records, local harnesses, pending conflicts, managed policy drift, base hashes, Rulesync
// availability, split-mode state, and `$GIT_COMMON_DIR/info/exclude` drift without writing to disk.
import { existsSync } from "node:fs";
import { join } from "node:path";
import pkg from "../../../package.json" with { type: "json" };
import { stagingDir } from "../../core/conflicts.ts";
import { filesUnder } from "../../core/files.ts";
import { isRecordIgnored } from "../../core/ignored.ts";
import type { Output } from "../../core/output.ts";
import { readAllRecords } from "../../core/record.ts";
import { effectiveScope } from "../../core/scope.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type AllRecords,
  RECORD_FILE,
  type TemplatePin,
} from "../../core/schemas/record-schema.ts";
import { DataError } from "../../core/schemas/schema-validate.ts";
import { openTree } from "../../core/tree.ts";
import { readRulesyncConfigs } from "../rulesync/rulesync-install-targets.ts";
import { RULESYNC_LOCAL_CONFIG_FILE } from "../rulesync/rulesync-plan.ts";
import { loadSettings } from "../templates/templates-config.ts";
import { evaluateInstalledPolicyCompliance } from "../templates/templates-policy.ts";
import {
  checkGitExcludeStatus,
  checkRulesyncStatus,
  type StatusIssue,
  type TemplateStatus,
  verifyInstalledTemplates,
} from "./status-checks.ts";

/** Full structured status and integrity report returned by `inspectStatus` / `runStatus`. */
export interface StatusReport {
  readonly ok: boolean;
  readonly installed: boolean;
  readonly scope: TargetScope;
  readonly root: string;
  readonly templates: readonly TemplateStatus[];
  readonly localHarnesses: readonly string[];
  readonly pendingConflicts: readonly string[];
  readonly rulesync: {
    readonly needed: boolean;
    readonly installed: boolean;
    readonly version?: string | undefined;
    readonly origin?: string | undefined;
    readonly recorded?: string | undefined;
  };
  readonly managed: {
    readonly active: boolean;
    readonly file?: string | undefined;
  };
  readonly warnings: readonly string[];
  readonly issues: readonly StatusIssue[];
}

/** Flags accepted by `ownctx status`. */
export interface StatusFlags {
  readonly scope?: TargetScope | undefined;
  readonly user?: boolean | undefined;
  readonly json?: boolean | undefined;
}

const EMPTY_RECORDS: AllRecords = {
  committed: null,
  local: null,
  scope: "project",
  channel: undefined,
  generated: undefined,
  rulesync: undefined,
  templates: [],
};

function pinSummary(pin: TemplatePin): string {
  switch (pin.source) {
    case "npm":
      return `npm:${pin.package}@${pin.version}`;
    case "git":
      return `git:${pin.location}#${pin.ref} (${pin.commit.slice(0, 7)})`;
    case "local":
      return `local:${pin.path}@${pin.version}`;
    default: {
      const exhaustive: never = pin;
      return exhaustive;
    }
  }
}

async function readLocalHarnesses(root: string, issues: StatusIssue[]): Promise<readonly string[]> {
  if (!existsSync(join(root, RULESYNC_LOCAL_CONFIG_FILE))) return [];
  try {
    return readRulesyncConfigs(await openTree(root)).localTargets;
  } catch (error) {
    if (error instanceof DataError) {
      issues.push({
        severity: "warning",
        code: "INVALID_RULESYNC_LOCAL_CONFIG",
        message: error.message,
      });
      return [];
    }
    throw error;
  }
}

function readRecordsSafe(root: string, warnings: string[], issues: StatusIssue[]): AllRecords {
  try {
    return readAllRecords(root, pkg.version, {
      onWarn: (message) => {
        warnings.push(message);
      },
    });
  } catch (error) {
    if (error instanceof DataError) {
      issues.push({ severity: "error", code: "INVALID_RECORD", message: error.message });
      return EMPTY_RECORDS;
    }
    throw error;
  }
}

/**
 * Inspects `root` completely read-only (writing zero bytes to disk) and returns installed template
 * metadata, local harnesses, pending conflicts, active gitignored warnings, and integrity issues.
 */
export async function inspectStatus(
  root: string,
  options: { readonly scope?: TargetScope | undefined; readonly user?: boolean | undefined } = {},
): Promise<StatusReport> {
  const issues: StatusIssue[] = [];
  const settings = loadSettings();
  const warnings: string[] = [...settings.warnings];
  const records = readRecordsSafe(root, warnings, issues);
  const scope = effectiveScope({ scope: options.scope, user: options.user }, records);
  const templates = verifyInstalledTemplates(root, records, issues);
  const localHarnesses = await readLocalHarnesses(root, issues);

  const stage = stagingDir(root);
  const pendingConflicts = filesUnder(stage, "files");
  if (pendingConflicts.length > 0) {
    issues.push({
      severity: "warning",
      code: "PENDING_CONFLICTS",
      message: `unresolved conflicts in ${pendingConflicts.join(", ")} (see ${join(stage, "PROCEDURE.md")})`,
    });
  }

  const rulesync = await checkRulesyncStatus(root, records, issues);

  if (scope !== "user" && records.committed !== null) {
    const ignored = await isRecordIgnored(root);
    if (ignored !== null) {
      issues.push({
        severity: "error",
        code: "SPLIT_MODE",
        message: `${RECORD_FILE} is ignored by Git (${ignored.by}): split mode breaks fresh clones, teammates, worktrees, and CI`,
      });
    }
  }

  await checkGitExcludeStatus({ root, records, scope, warnings, issues });

  issues.push(
    ...evaluateInstalledPolicyCompliance({
      root,
      records,
      localHarnesses,
      scope,
      policy: settings.policy,
    }),
  );

  return {
    ok: !issues.some((issue) => issue.severity === "error"),
    installed: templates.length > 0,
    scope,
    root,
    templates,
    localHarnesses,
    pendingConflicts,
    rulesync,
    managed: {
      active: settings.managedFile !== undefined,
      ...(settings.managedFile === undefined ? {} : { file: settings.managedFile }),
    },
    warnings,
    issues,
  };
}

function formatTemplatesSection(templates: readonly TemplateStatus[]): string[] {
  if (templates.length === 0) return ["Status: no templates installed."];
  const lines = [`Installed templates (${String(templates.length)}):`];
  for (const tpl of templates) {
    const mods = tpl.modules.length === 0 ? "none" : tpl.modules.join(", ");
    const harnesses = tpl.harnesses.length === 0 ? "local" : tpl.harnesses.join(", ");
    lines.push(
      `  - ${tpl.id} [${tpl.persistence}] · ${pinSummary(tpl.template)} · format=${tpl.format} · mode=${tpl.mode} · harnesses=${harnesses} · modules=${mods} · base=${tpl.base.status}`,
    );
  }
  return lines;
}

function formatIssuesSection(issues: readonly StatusIssue[], installed: boolean): string[] {
  if (issues.length === 0) return installed ? ["Integrity: ok"] : [];
  const lines = ["Integrity diagnostics:"];
  for (const issue of issues) {
    const tag = issue.templateId === undefined ? issue.code : `${issue.code} (${issue.templateId})`;
    lines.push(`  - [${issue.severity}] ${tag}: ${issue.message}`);
  }
  return lines;
}

function formatStatusLines(report: StatusReport): string[] {
  const lines: string[] = [`Target: ${report.root} (${report.scope} scope)`];
  if (report.managed.active) {
    lines.push(
      report.managed.file === undefined
        ? "Managed config: active"
        : `Managed config: active (${report.managed.file})`,
    );
  }
  lines.push(...formatTemplatesSection(report.templates));
  if (report.localHarnesses.length > 0) {
    lines.push(
      `Local harnesses (${RULESYNC_LOCAL_CONFIG_FILE}): ${report.localHarnesses.join(", ")}`,
    );
  }
  if (report.rulesync.needed) {
    const detail = report.rulesync.installed
      ? `${report.rulesync.version ?? "unknown"} (${report.rulesync.origin ?? "unknown"})`
      : "missing";
    lines.push(`Rulesync: ${detail}`);
  }
  if (report.pendingConflicts.length > 0) {
    lines.push(`Pending conflicts: ${report.pendingConflicts.join(", ")}`);
  }
  lines.push(...formatIssuesSection(report.issues, report.installed));
  return lines;
}

/**
 * Runs read-only `ownctx status` in `root`, emitting human output on `stdout`, warnings on `stderr`,
 * and one unified JSON document under `--json`. Returns the `StatusReport` (callers exit 1 when
 * `report.ok` is false).
 */
export async function runStatus(
  root: string,
  flags: StatusFlags,
  out: Output,
): Promise<StatusReport> {
  const report = await inspectStatus(root, { scope: flags.scope, user: flags.user });
  if (report.warnings.length > 0) out.warn(report.warnings);
  out.say(formatStatusLines(report).join("\n"));
  const warnings = out.warnings();
  out.print({
    ok: report.ok,
    command: out.command(),
    applied: false,
    changes: [],
    postWriteCommands: [],
    ...(warnings.length === 0 ? {} : { warnings }),
    written: [],
    report,
  });
  return report;
}
