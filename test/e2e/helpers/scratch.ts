import { inject } from "vite-plus/test";
import { type Scratch, scratch as shared, type ScratchOptions } from "../../helpers/scratch.ts";

/** A scratch project whose children share npm's cache with the installed tarball's. */
export function scratch(options: ScratchOptions = {}): Promise<Scratch> {
  return shared({ npmCache: inject("ownctx").npmCache, ...options });
}
