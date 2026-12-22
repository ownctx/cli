// Lightweight temporary fixture and environment isolation: uses only `fs-fixture` and `vi.stubEnv`,
// without starting child processes or the fake npm registry.
import { join } from "node:path";
import { createFixture, type FsFixture } from "fs-fixture";
import { vi } from "vite-plus/test";

/** Files by their `/`-separated path relative to the project folder. */
export type UnitFiles = Readonly<Record<string, string>>;

export interface UnitFixture extends AsyncDisposable {
  readonly fs: FsFixture;
  /** The project folder inside the fixture. */
  readonly project: string;
  /** The isolated home folder inside the fixture. */
  readonly home: string;
}

export interface UnitFixtureOptions {
  /** Files to create under `project/`. */
  readonly files?: UnitFiles;
  /**
   * Stub user-config home and `OWNCTX_*` env vars to this fixture until disposed.
   * Pass `{}` to isolate with clean defaults, or overrides on top of them.
   */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/** A temporary project and home folder outside the repository, removed by `await using`. */
export async function unitFixture(options: UnitFixtureOptions = {}): Promise<UnitFixture> {
  const { files = {}, env } = options;
  const fs = await createFixture({ home: {}, project: { ...files } });
  const project = fs.getPath("project");
  const home = fs.getPath("home");
  const stubbed: [string, string | undefined][] = [];
  const before = new Map<string, string | undefined>();
  if (env !== undefined) {
    const vars: Record<string, string | undefined> = {
      HOME: home,
      USERPROFILE: home,
      APPDATA: join(home, "AppData", "Roaming"),
      XDG_CONFIG_HOME: join(home, ".config"),
      OWNCTX_TEMPLATE: undefined,
      OWNCTX_CATALOGS: undefined,
      OWNCTX_OFFICIAL_CATALOG: undefined,
      OWNCTX_COMMUNITY_CATALOG: undefined,
      OWNCTX_USER_DIR: undefined,
      OWNCTX_NO_SYSTEM_CONFIG: "1",
      OWNCTX_REGISTRIES: undefined,
      ...env,
    };
    for (const [name, value] of Object.entries(vars)) {
      before.set(name, process.env[name]);
      stubbed.push([name, value]);
      vi.stubEnv(name, value);
    }
  }
  return {
    fs,
    project,
    home,
    [Symbol.asyncDispose]: async () => {
      for (const [name, value] of stubbed)
        if (process.env[name] === value) vi.stubEnv(name, before.get(name));
      await fs.rm();
    },
  };
}
