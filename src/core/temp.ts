import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Runs `work` in a new temporary folder `ownctx-<name>-*`, removed after. The real path: rulesync
 * prints resolved paths, which must map back to the copy's (macOS's TMPDIR is a symbolic link).
 */
export async function withTemp<Result>(
  name: string,
  work: (dir: string) => Promise<Result>,
): Promise<Result> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), `ownctx-${name}-`)));
  try {
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
