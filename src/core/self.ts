// A global ownctx runs the project's own copy: the
// version the project's lockfile pins, not whichever one is installed on the machine. It runs before the
// commands load, so before any parsing.
import { existsSync, realpathSync } from "node:fs";
import { EXIT } from "./exit.ts";
import { type CopyBin, declares, type PackageCopy, projectCopy, readCopy } from "./package-copy.ts";
import { PACKAGE_ROOT } from "./package-root.ts";
import { runAttached } from "./process.ts";

// Set in the copy deferred to so it executes the command itself instead of recursing.
const DEFERRED = "OWNCTX_DEFERRED";

// npm unpacks `npx ownctx@1` under `<cache>/_npx/<hash>/node_modules/`, a copy that runs the version
// the developer typed, whatever the project declares.
const NPX_CACHE = /[/\\]_npx[/\\][^/\\]+[/\\]node_modules[/\\]/u;

// A copy whose package.json is unreadable or has no bin is none: the running copy runs the command.
function binOf(copy: PackageCopy): CopyBin | null {
  try {
    return readCopy("ownctx", copy);
  } catch {
    return null;
  }
}

/**
 * Runs the project's own ownctx with `args` when the project at `root` declares one that is not the
 * running copy, and returns its exit code; null when the running copy runs the command.
 */
export async function deferToProject(
  root: string,
  args: readonly string[],
): Promise<number | null> {
  if (process.env[DEFERRED] !== undefined) return null;
  const running = realpathSync(PACKAGE_ROOT);
  if (NPX_CACHE.test(running) || !declares("ownctx", root)) return null;
  const copy = projectCopy("ownctx", root);
  if (copy === null || copy.folder === running) return null;
  const bin = binOf(copy);
  if (bin?.file === undefined || !existsSync(bin.file)) return null;
  const { version, file } = bin;
  process.stderr.write(`ownctx ${version}: the project's copy, ${copy.where}\n`);
  const { exitCode } = await runAttached(process.execPath, [file, ...args], {
    env: { [DEFERRED]: "1" },
  });
  return exitCode ?? EXIT.failure;
}
