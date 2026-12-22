import { inject } from "vite-plus/test";
import { run, type Run, type RunOptions } from "../../helpers/run.ts";

export { run };

/** Runs the `ownctx` the tarball installed, through npm's bin shim. */
export function ownctx(args: readonly string[], options: RunOptions): Promise<Run> {
  return run(inject("ownctx").bin, args, options);
}
