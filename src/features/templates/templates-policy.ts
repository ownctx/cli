// Managed enterprise policy guards (`POLICY_VIOLATION`), choice filters, `TemplatePin` -> source
// conversion, and retroactive compliance diagnostics (`POLICY_DRIFT` for `ownctx status`). Source
// pattern matching lives in `./templates-policy-source.ts`.
import { isAbsolute, resolve } from "node:path";
import type { Channel, Generated, Mode } from "../../core/modes.ts";
import { CliError } from "../../core/output.ts";
import type { ManagedPolicy } from "../../core/schemas/config-schema.ts";
import type { TargetScope } from "../../core/schemas/record-schema.ts";
import type {
  AllRecords,
  DirectoryRecord,
  InstalledTemplateRecord,
  Persistence,
  TemplatePin,
} from "../../core/schemas/record-schema.ts";
import { isSourceAllowed, matchSourcePattern } from "./templates-policy-source.ts";

/** Non-destructive compliance drift finding emitted by `ownctx status`. */
export interface PolicyDriftIssue {
  readonly severity: "warning";
  readonly code: "POLICY_DRIFT";
  readonly message: string;
  readonly templateId?: string | undefined;
}

/** Input to `evaluateInstalledPolicyCompliance`. */
export interface PolicyComplianceInput {
  readonly root: string;
  readonly records: AllRecords;
  readonly localHarnesses: readonly string[];
  readonly scope: TargetScope;
  readonly policy: ManagedPolicy;
}

const LOCAL_LIKE = /^\.\.?(?:[/\\]|$)/u;

/** Converts a persisted `TemplatePin` into a concrete source string understood by policy matching. */
export function pinToSource(pin: TemplatePin, root?: string): string {
  if (pin.source === "npm") return pin.package;
  if (pin.source === "git") return pin.location;
  if (isAbsolute(pin.path)) return pin.path;
  if (root !== undefined) return resolve(root, pin.path);
  return LOCAL_LIKE.test(pin.path) ? pin.path : `./${pin.path}`;
}

const violation = (message: string): CliError =>
  new CliError("POLICY_VIOLATION", `${message}; nothing was written`);

const drift = (message: string, templateId?: string): PolicyDriftIssue => ({
  severity: "warning",
  code: "POLICY_DRIFT",
  message,
  ...(templateId === undefined ? {} : { templateId }),
});

function checkAllowedValue<T extends string>(
  value: T,
  allowed: readonly T[] | undefined,
  label: string,
  field: string,
): void {
  if (allowed !== undefined && !allowed.includes(value))
    throw violation(
      `managed policy does not allow ${label} "${value}" (policy.${field}: ${allowed.join(", ")})`,
    );
}

const filterAllowed = <T extends string>(
  items: readonly T[],
  allowed: readonly T[] | undefined,
): readonly T[] => (allowed === undefined ? items : items.filter((item) => allowed.includes(item)));

/** Refuses a disallowed template source with `POLICY_VIOLATION` (exit 1). */
export function checkSourceAllowed(
  source: string,
  policy: ManagedPolicy,
  root: string = process.cwd(),
): void {
  if (policy.blockedSources?.some((pattern) => matchSourcePattern(source, pattern, root)))
    throw violation(`managed policy blocks template source "${source}" (policy.blockedSources)`);
  if (
    policy.allowedSources !== undefined &&
    !policy.allowedSources.some((pattern) => matchSourcePattern(source, pattern, root))
  )
    throw violation(
      `managed policy does not allow template source "${source}" (policy.allowedSources: ${policy.allowedSources.join(", ")})`,
    );
}

/** Refuses a disallowed target scope on write commands with `POLICY_VIOLATION` (exit 1). */
export const checkPolicyScope = (scope: TargetScope, policy: ManagedPolicy): void => {
  checkAllowedValue(scope, policy.allowedScopes, "scope", "allowedScopes");
};

/** Refuses any harness outside `policy.allowedHarnesses` with `POLICY_VIOLATION` (exit 1). */
export function checkPolicyHarnesses(harnesses: readonly string[], policy: ManagedPolicy): void {
  const allowed = policy.allowedHarnesses;
  if (allowed === undefined) return;
  const disallowed = harnesses.filter((harness) => !allowed.includes(harness));
  if (disallowed.length > 0)
    throw violation(
      `managed policy does not allow harness(es) ${disallowed.join(", ")} (policy.allowedHarnesses: ${allowed.join(", ")})`,
    );
}

/** Refuses a mode outside `policy.allowedModes` with `POLICY_VIOLATION` (exit 1). */
export const checkPolicyMode = (mode: Mode, policy: ManagedPolicy): void => {
  checkAllowedValue(mode, policy.allowedModes, "mode", "allowedModes");
};

/** Refuses a generated setting outside `policy.allowedGenerated` with `POLICY_VIOLATION` (exit 1). */
export const checkPolicyGenerated = (generated: Generated, policy: ManagedPolicy): void => {
  checkAllowedValue(generated, policy.allowedGenerated, "generated", "allowedGenerated");
};

/** Refuses a rulesync install channel outside `policy.allowedRulesyncInstall` with `POLICY_VIOLATION` (exit 1). */
export const checkPolicyRulesyncInstall = (channel: Channel, policy: ManagedPolicy): void => {
  checkAllowedValue(
    channel,
    policy.allowedRulesyncInstall,
    "rulesync install channel",
    "allowedRulesyncInstall",
  );
};

/** Refuses a persistence value outside `policy.allowedPersistence` with `POLICY_VIOLATION` (exit 1). */
export const checkPolicyPersistence = (persistence: Persistence, policy: ManagedPolicy): void => {
  checkAllowedValue(persistence, policy.allowedPersistence, "persistence", "allowedPersistence");
};

/** Refuses `--no-metadata` when `policy.allowNoMetadata` is `false`. */
export function checkPolicyNoMetadata(noMetadata: boolean, policy: ManagedPolicy): void {
  if (noMetadata && policy.allowNoMetadata === false)
    throw violation("managed policy forbids --no-metadata (policy.allowNoMetadata: false)");
}

/** Refuses writing an untrusted non-official template when `policy.allowUntrusted` is `false`. */
export function checkPolicyUntrusted(
  hasTrustItems: boolean,
  policy: ManagedPolicy,
  source?: string,
): void {
  if (!hasTrustItems || policy.allowUntrusted !== false) return;
  const label = source === undefined ? "non-official template" : `template "${source}"`;
  throw violation(
    `managed policy forbids writing untrusted ${label} with sensitive artifacts (policy.allowUntrusted: false)`,
  );
}

/** Narrows candidate harnesses to those permitted by `policy.allowedHarnesses`. */
export const filterAllowedHarnesses = (
  harnesses: readonly string[],
  policy: ManagedPolicy,
): readonly string[] => filterAllowed(harnesses, policy.allowedHarnesses);

/** Narrows candidate modes to those permitted by `policy.allowedModes`. */
export const filterAllowedModes = (
  modes: readonly Mode[],
  policy: ManagedPolicy,
): readonly Mode[] => filterAllowed(modes, policy.allowedModes);

/** Narrows candidate generated settings to those permitted by `policy.allowedGenerated`. */
export const filterAllowedGenerated = (
  generated: readonly Generated[],
  policy: ManagedPolicy,
): readonly Generated[] => filterAllowed(generated, policy.allowedGenerated);

/** Narrows candidate rulesync install channels to those permitted by `policy.allowedRulesyncInstall`. */
export const filterAllowedRulesyncInstall = (
  channels: readonly Channel[],
  policy: ManagedPolicy,
): readonly Channel[] => filterAllowed(channels, policy.allowedRulesyncInstall);

function checkTemplateCompliance(input: {
  readonly id: string;
  readonly entry: InstalledTemplateRecord;
  readonly persistence: Persistence;
  readonly root: string;
  readonly policy: ManagedPolicy;
}): PolicyDriftIssue[] {
  const { id, entry, persistence, root, policy } = input;
  const issues: PolicyDriftIssue[] = [];
  if (policy.allowedPersistence !== undefined && !policy.allowedPersistence.includes(persistence))
    issues.push(
      drift(
        `template "${id}" persistence "${persistence}" violates policy.allowedPersistence (${policy.allowedPersistence.join(", ")})`,
        id,
      ),
    );
  const source = pinToSource(entry.template, root);
  if (!isSourceAllowed(source, policy, root))
    issues.push(drift(`template "${id}" source "${source}" violates managed source policy`, id));
  if (policy.allowedModes !== undefined && !policy.allowedModes.includes(entry.mode))
    issues.push(
      drift(
        `template "${id}" mode "${entry.mode}" violates policy.allowedModes (${policy.allowedModes.join(", ")})`,
        id,
      ),
    );
  const allowedHarnesses = policy.allowedHarnesses;
  if (allowedHarnesses !== undefined && entry.harnesses !== undefined) {
    const disallowed = entry.harnesses.filter((harness) => !allowedHarnesses.includes(harness));
    if (disallowed.length > 0)
      issues.push(
        drift(
          `template "${id}" harness(es) ${disallowed.join(", ")} violate policy.allowedHarnesses (${allowedHarnesses.join(", ")})`,
          id,
        ),
      );
  }
  return issues;
}

function checkRecordCompliance(
  persistence: Persistence,
  record: DirectoryRecord,
  root: string,
  policy: ManagedPolicy,
): PolicyDriftIssue[] {
  const issues: PolicyDriftIssue[] = [];
  if (
    record.channel !== undefined &&
    policy.allowedRulesyncInstall !== undefined &&
    !policy.allowedRulesyncInstall.includes(record.channel)
  )
    issues.push(
      drift(
        `${persistence} record rulesync install channel "${record.channel}" violates policy.allowedRulesyncInstall (${policy.allowedRulesyncInstall.join(", ")})`,
      ),
    );
  if (
    record.generated !== undefined &&
    policy.allowedGenerated !== undefined &&
    !policy.allowedGenerated.includes(record.generated)
  )
    issues.push(
      drift(
        `${persistence} record generated setting "${record.generated}" violates policy.allowedGenerated (${policy.allowedGenerated.join(", ")})`,
      ),
    );
  for (const [id, entry] of Object.entries(record.templates))
    issues.push(...checkTemplateCompliance({ id, entry, persistence, root, policy }));
  return issues;
}

/**
 * Evaluates already-installed templates, local harnesses, and directory settings against live
 * `managed.json` `policy`, returning non-destructive `POLICY_DRIFT` warnings for `ownctx status`.
 */
export function evaluateInstalledPolicyCompliance(
  input: PolicyComplianceInput,
): readonly PolicyDriftIssue[] {
  const { root, records, localHarnesses, scope, policy } = input;
  const issues: PolicyDriftIssue[] = [];
  const entries = [
    ...(records.committed === null
      ? []
      : [{ persistence: "committed" as const, record: records.committed }]),
    ...(records.local === null
      ? []
      : [{ persistence: "gitignored" as const, record: records.local }]),
  ];

  const hasAnyTemplate = entries.some(({ record }) => Object.keys(record.templates).length > 0);
  if (hasAnyTemplate && policy.allowedScopes !== undefined && !policy.allowedScopes.includes(scope))
    issues.push(
      drift(
        `installed scope "${scope}" violates policy.allowedScopes (${policy.allowedScopes.join(", ")})`,
      ),
    );

  for (const { persistence, record } of entries)
    issues.push(...checkRecordCompliance(persistence, record, root, policy));

  const allowedHarnesses = policy.allowedHarnesses;
  if (allowedHarnesses !== undefined && localHarnesses.length > 0) {
    const disallowed = localHarnesses.filter((harness) => !allowedHarnesses.includes(harness));
    if (disallowed.length > 0)
      issues.push(
        drift(
          `local harness(es) ${disallowed.join(", ")} violate policy.allowedHarnesses (${allowedHarnesses.join(", ")})`,
        ),
      );
  }
  return issues;
}
