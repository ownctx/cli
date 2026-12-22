// Read-only Rulesync availability inspection for `ownctx status`, kept separate from uninstall
// helpers so status never depends on teardown logic.
import { findRulesync } from "../../engines/rulesync/rulesync-run.ts";

interface RulesyncInspection {
  readonly installed: boolean;
  readonly version?: string | undefined;
  readonly origin?: string | undefined;
  readonly said?: string | undefined;
  readonly declared: boolean;
  readonly declaredFallback?: boolean | undefined;
}

/** Probes Rulesync availability at `root` without prompting or installing anything. */
export async function inspectRulesync(root: string): Promise<RulesyncInspection> {
  const found = await findRulesync(root, { fresh: true });
  if (found.origin === null) {
    return { installed: false, declared: found.declared };
  }
  return {
    installed: true,
    version: found.version,
    origin: found.origin,
    said: found.said,
    declared: found.declaredFallback === true || found.origin === "repo",
    ...(found.declaredFallback === true ? { declaredFallback: true } : {}),
  };
}
