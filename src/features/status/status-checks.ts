// Read-only integrity checks for `ownctx status`: base verification, Rulesync availability and
// version-range matching, and `$GIT_COMMON_DIR/info/exclude` drift inspection.
import { satisfies } from "semver";
import {
  normalizeExcludePattern,
  OWNCTX_IGNORE_MARKERS,
  readGitExclude,
  readIgnoreBlockEntries,
} from "../../core/ignore-block.ts";
import type { Mode } from "../../core/modes.ts";
import { readVerifiedBase } from "../../core/record.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import {
  type AllRecords,
  baseFile,
  type InstalledTemplate,
  type Persistence,
  RECORD_LOCAL_FILE,
  type TemplatePin,
} from "../../core/schemas/record-schema.ts";
import { GITIGNORED_WARNINGS } from "../install/install-gitignored.ts";
import { localTemplateDir } from "../reconcile/reconcile-select.ts";
import { templateManifest } from "../template-render/template-render.ts";
import { inspectRulesync } from "../rulesync/rulesync-inspect.ts";

type IntegritySeverity = "error" | "warning";

/** One structured integrity finding emitted by `ownctx status`. */
export interface StatusIssue {
  readonly severity: IntegritySeverity;
  readonly code: string;
  readonly message: string;
  readonly templateId?: string | undefined;
}

/** Status summary for one installed template. */
export interface TemplateStatus {
  readonly id: string;
  readonly persistence: Persistence;
  readonly template: TemplatePin;
  readonly format: string;
  readonly mode: Mode;
  readonly harnesses: readonly string[];
  readonly modules: readonly string[];
  readonly base: {
    readonly path: string;
    readonly status: "ok" | "missing" | "invalid" | "mismatch";
    readonly reason?: string | undefined;
  };
}

const BASE_ISSUE_CODES: Record<"missing" | "invalid" | "mismatch", string> = {
  missing: "MISSING_BASE",
  mismatch: "BASE_MISMATCH",
  invalid: "INVALID_BASE",
};

/** Verifies each installed template's `.ownctx/bases/<id>.json` and appends any base issues. */
export function verifyInstalledTemplates(
  root: string,
  records: AllRecords,
  issues: StatusIssue[],
): TemplateStatus[] {
  const templates: TemplateStatus[] = [];
  for (const entry of records.templates) {
    const path = baseFile(entry.id);
    const verified = readVerifiedBase(root, entry.id, entry.record.base);
    if (verified.status !== "ok") {
      issues.push({
        severity: "error",
        code: BASE_ISSUE_CODES[verified.status],
        templateId: entry.id,
        message: verified.reason ?? `${path} is invalid`,
      });
    }
    templates.push({
      id: entry.id,
      persistence: entry.persistence,
      template: entry.record.template,
      format: entry.record.format,
      mode: entry.record.mode,
      harnesses: entry.record.harnesses ?? [],
      modules: entry.record.modules,
      base: {
        path,
        status: verified.status,
        ...(verified.reason === undefined ? {} : { reason: verified.reason }),
      },
    });
  }
  return templates;
}

function manifestRangeFor(root: string, entry: InstalledTemplate): string | undefined {
  const localDir = localTemplateDir(root, entry.record.template);
  if (localDir === undefined) return undefined;
  try {
    return templateManifest(localDir).rulesync;
  } catch {
    return undefined;
  }
}

/** Inspects Rulesync availability and checks installed versions against local template ranges. */
export async function checkRulesyncStatus(
  root: string,
  records: AllRecords,
  issues: StatusIssue[],
): Promise<{
  readonly needed: boolean;
  readonly installed: boolean;
  readonly version?: string | undefined;
  readonly origin?: string | undefined;
  readonly recorded?: string | undefined;
}> {
  const needed = records.templates.some((entry) => entry.record.mode === "rulesync");
  const recorded = records.rulesync === undefined ? {} : { recorded: records.rulesync };
  if (!needed) return { needed: false, installed: false, ...recorded };

  const probed = await inspectRulesync(root);
  if (!probed.installed) {
    issues.push({
      severity: "error",
      code: "MISSING_RULESYNC",
      message: probed.declared
        ? "package.json declares rulesync, but no copy is installed under node_modules"
        : "rulesync is not installed, but installed templates require mode rulesync",
    });
  } else if (probed.version !== undefined) {
    for (const entry of records.templates) {
      if (entry.record.mode !== "rulesync") continue;
      const range = manifestRangeFor(root, entry);
      if (range !== undefined && !satisfies(probed.version, range)) {
        issues.push({
          severity: "warning",
          code: "RULESYNC_VERSION_MISMATCH",
          templateId: entry.id,
          message: `installed rulesync ${probed.version} does not satisfy ${entry.id}'s expected range ${range}`,
        });
      }
    }
  }

  return {
    needed: true,
    installed: probed.installed,
    ...(probed.version === undefined ? {} : { version: probed.version }),
    ...(probed.origin === undefined ? {} : { origin: probed.origin }),
    ...recorded,
  };
}

/** Verifies `$GIT_COMMON_DIR/info/exclude` fencing for installed personal `--gitignored` templates. */
export async function checkGitExcludeStatus(options: {
  readonly root: string;
  readonly records: AllRecords;
  readonly scope: TargetScope;
  readonly warnings: string[];
  readonly issues: StatusIssue[];
}): Promise<void> {
  const { root, records, scope, warnings, issues } = options;
  const gitignoredTemplates = records.templates.filter(
    (entry) => entry.persistence === "gitignored",
  );
  if (gitignoredTemplates.length === 0) return;

  warnings.push(...GITIGNORED_WARNINGS);
  if (scope === "user") return;

  const exclude = await readGitExclude(root);
  if (exclude === null) {
    issues.push({
      severity: "error",
      code: "EXCLUDE_UNAVAILABLE",
      message: `${RECORD_LOCAL_FILE} exists outside a Git repository; $GIT_COMMON_DIR/info/exclude cannot fence personal files`,
    });
    return;
  }

  const entries =
    exclude.text === null ? [] : readIgnoreBlockEntries(exclude.text, OWNCTX_IGNORE_MARKERS);
  const normalized = new Set(entries.map((pattern) => normalizeExcludePattern(pattern)));
  if (entries.length === 0 || !normalized.has(RECORD_LOCAL_FILE)) {
    issues.push({
      severity: "error",
      code: "EXCLUDE_DRIFT",
      message: `${exclude.displayPath} is missing the # Generated by ownctx fence for ${RECORD_LOCAL_FILE}`,
    });
    return;
  }

  for (const entry of gitignoredTemplates) {
    const expectedBase = baseFile(entry.id);
    if (!normalized.has(expectedBase)) {
      issues.push({
        severity: "warning",
        code: "EXCLUDE_DRIFT",
        templateId: entry.id,
        message: `${exclude.displayPath} is missing an ownctx exclude entry for ${expectedBase}`,
      });
    }
  }
}
