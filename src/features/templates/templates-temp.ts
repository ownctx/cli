// A template fetched into a temporary folder of its own, made only when something is fetched, and
// removed once the template is disposed of.
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FetchedTemplate } from "./templates-fetch.ts";

/** A resolved template: its folder, its manifest, and its pin; disposing of it removes what it fetched. */
export interface ResolvedTemplate extends FetchedTemplate, AsyncDisposable {}

/**
 * Runs `fetch`, which makes a temporary folder of its own through `temp` only when it fetches, then
 * returns what it found, which removes the folder once disposed of; removes it at once when `fetch`
 * throws. A local folder makes none: remove leaves the OS temporary folder untouched.
 */
export async function withFetched(
  fetch: (temp: () => Promise<string>) => Promise<FetchedTemplate>,
): Promise<ResolvedTemplate> {
  let made: string | undefined;
  const temp = async (): Promise<string> => {
    made ??= await realpath(await mkdtemp(join(tmpdir(), "ownctx-template-")));
    return made;
  };
  const dispose = async (): Promise<void> => {
    if (made !== undefined)
      await rm(made, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    return { ...(await fetch(temp)), [Symbol.asyncDispose]: dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}
