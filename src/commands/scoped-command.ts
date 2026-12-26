// Shared command bootstrap for scope-aware commands: resolves `--scope`/`-u`/`--user`, runs
// non-interactive confirmation checks (`NO_TERMINAL` with missing-flag guidance), opens interactive
// framing, prints `Target:` in user scope, and emits uniform no-op JSON envelopes.
import {
  checkCanConfirm,
  okDocument,
  type Output,
  previewOnly,
  type WriteFlags,
} from "../core/output.ts";
import { readLayeredConfig, type ResolvedScope, resolveScope } from "../core/scope.ts";
import type { TargetScope } from "../core/schemas/record-schema.ts";

/** Returns the closing outro message for a write command based on `applied` and dry-run flags. */
export function outroFor(
  applied: boolean,
  flags: WriteFlags,
  messages: { readonly applied: string; readonly dryRun?: string; readonly noop: string },
): string {
  if (applied) return messages.applied;
  if (previewOnly(flags)) return messages.dryRun ?? "Dry run — nothing was written.";
  return messages.noop;
}

/** Emits a read-only `--json` envelope carrying `report`. */
export function printReport(out: Output, report: unknown, ok = true): void {
  out.print({
    ...okDocument(out, {
      applied: false,
      changes: [],
      postWriteCommands: [],
      written: [],
      report,
    }),
    ok,
  });
}

/** CLI scope targeting flags accepted by every scope-aware command. */
export interface ScopeFlags {
  readonly scope?: TargetScope | undefined;
  readonly user?: boolean | undefined;
}

/** Resolves the effective CLI scope filter (`"user"` when `-u`/`--user` is passed, else `flags.scope`). */
export const scopeFlagOf = (flags: ScopeFlags): TargetScope | undefined =>
  flags.user === true ? "user" : flags.scope;

/**
 * Opens a scope-aware command: prints Clack `intro`, resolves the target directory via
 * `resolveScope`, emits any non-blocking system/managed config warnings, and prints `Target: <dir>`
 * when targeting user scope.
 */
export function openScopedCommand(
  cwd: string,
  title: string,
  flags: ScopeFlags,
  out: Output,
): ResolvedScope {
  out.intro(title);
  const resolved = resolveScope(cwd, { scope: flags.scope, user: flags.user });
  const { warnings } = readLayeredConfig();
  if (warnings.length > 0) out.warn(warnings);
  if (resolved.scope === "user") out.say(`Target: ${resolved.root}`);
  return resolved;
}

/**
 * Opens a scope-aware writing command: refuses unconfirmed non-interactive writes with exit 2
 * (`NO_TERMINAL` naming `--yes`, `--dry-run`, `--diff`), opens framing, and resolves the target.
 */
export function openWriteCommand(
  cwd: string,
  title: string,
  flags: WriteFlags & ScopeFlags,
  out: Output,
): ResolvedScope {
  checkCanConfirm(flags);
  return openScopedCommand(cwd, title, flags, out);
}

/** Prints a human no-op line and a uniform `--json` envelope (`applied: false`). */
export function printNoOp(
  out: Output,
  message: string,
  options?: { readonly diff?: boolean | undefined; readonly report?: unknown },
): void {
  out.say(message);
  out.print(
    okDocument(out, {
      applied: false,
      changes: [],
      postWriteCommands: [],
      ...(options?.diff === true ? { diffs: [] } : {}),
      ...(options?.report === undefined ? {} : { report: options.report }),
    }),
  );
}
