import { createFixture, type FsFixture } from "fs-fixture";
import { childEnv, type Env, NPM_CACHE } from "./env.ts";
import { run, type Run } from "./run.ts";

/** Files by their `/`-separated path relative to the project. */
export type Files = Readonly<Record<string, string>>;

export interface Scratch extends AsyncDisposable {
  readonly fs: FsFixture;
  /** The project folder, a git repository unless `git: false`. */
  readonly project: string;
  /** The isolated home folder. */
  readonly home: string;
  /** The environment the children run with. */
  readonly env: Env;
  /** Runs git in the project; throws when git fails. */
  readonly git: (...args: readonly string[]) => Promise<Run>;
  /** Commits every change of the project, or an empty commit. */
  readonly commit: (message: string) => Promise<void>;
}

export interface ScratchOptions {
  /** The project's files, committed when it is a git repository. */
  readonly files?: Files;
  /** `git init` the project; true by default. */
  readonly git?: boolean;
  /** Variables set for the children, see `childEnv`. */
  readonly set?: Env;
  /** npm's cache for the children; this machine's by default. */
  readonly npmCache?: string;
}

/** A temporary project and home outside the repository, removed by `await using`. */
export async function scratch(options: ScratchOptions = {}): Promise<Scratch> {
  const { files = {}, git = true, set = {}, npmCache = NPM_CACHE } = options;
  const created = await createFixture({ home: {}, project: { ...files } });
  const project = created.getPath("project");
  const home = created.getPath("home");
  const env = childEnv({ home, ceiling: created.path, npmCache, set });
  const gitIn = async (...args: readonly string[]): Promise<Run> => {
    const result = await run("git", args, { cwd: project, env });
    if (result.exitCode !== 0) {
      throw new Error(`git ${args.join(" ")} exited ${String(result.exitCode)}: ${result.stderr}`);
    }
    return result;
  };
  if (git) {
    await gitIn("init", "--quiet", "--initial-branch=main");
    if (Object.keys(files).length > 0) {
      await gitIn("add", "--all");
      await gitIn("commit", "--quiet", "--message", "fixture");
    }
  }
  return {
    fs: created,
    project,
    home,
    env,
    git: gitIn,
    commit: async (message) => {
      await gitIn("add", "--all");
      await gitIn("commit", "--quiet", "--allow-empty", "--message", message);
    },
    [Symbol.asyncDispose]: () => created.rm(),
  };
}
