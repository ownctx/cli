// Scratch project that stubs `process.env` with `childEnv` (`./env.ts`) for in-process CLI runs
// (`./in-process.ts`) so they match spawned CLI isolation. Spawns git, so avoid in pure unit tests.
import { vi } from "vite-plus/test";
import { toStub } from "./env.ts";
import { type Scratch, scratch, type ScratchOptions } from "./scratch.ts";

/**
 * A scratch project (see `scratch`) whose environment this process takes until `await using` disposes
 * of it: commands run in process read `process.env`, and their children inherit it.
 */
export async function sandbox(options: ScratchOptions = {}): Promise<Scratch> {
  const created = await scratch(options);
  const taken = toStub(created.env);
  const before = new Map(taken.map(([name]) => [name, process.env[name]]));
  for (const [name, value] of taken) vi.stubEnv(name, value);
  return {
    ...created,
    [Symbol.asyncDispose]: async () => {
      // A variable the test stubbed since keeps the test's value, until Vitest restores every stub
      // before the next test (`unstubEnvs`).
      for (const [name, value] of taken)
        if (process.env[name] === value) vi.stubEnv(name, before.get(name));
      await created[Symbol.asyncDispose]();
    },
  };
}
