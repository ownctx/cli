// `ownctx status`: read-only summary of installed committed and gitignored templates, local
// harnesses, pending conflicts, active gitignored risk warnings, and integrity checks.
import { EXIT } from "../core/exit.ts";
import type { Output } from "../core/output.ts";
import { resolveScope } from "../core/scope.ts";
import { runStatus, type StatusFlags } from "../features/status/status.ts";

/** Runs `ownctx status` in `cwd` (or the user-scope directory when `--scope user` / `-u` is passed). */
export async function status(cwd: string, flags: StatusFlags, out: Output): Promise<void> {
  const { root: target, scope } = resolveScope(cwd, { scope: flags.scope, user: flags.user });
  const report = await runStatus(target, { ...flags, scope }, out);
  if (!report.ok) process.exitCode = EXIT.failure;
}
