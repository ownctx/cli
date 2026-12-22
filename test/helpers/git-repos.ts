// Offline git remotes for tests: a local bare repo (`file://`) and a loopback HTTP remote
// returning 401 Basic challenges. Runs under the test's isolated env (`./sandbox.ts`).
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { createFixture } from "fs-fixture";
import spawn from "nano-spawn";
import type { Files } from "./scratch.ts";

const git = async (cwd: string, ...args: readonly string[]): Promise<string> =>
  (await spawn("git", args, { cwd })).stdout.trim();

export interface BareRepo extends AsyncDisposable {
  /** The repository's `file://` URL. */
  readonly url: string;
  /**
   * Commits `files` and the symbolic links `links` (path to target) over the last commit on `main`,
   * tags it when `tag` is given; returns its hash.
   */
  readonly commit: (files: Files, tag?: string, links?: Files) => Promise<string>;
}

/** An empty bare repository whose default branch is `main`, and a clone that pushes to it. */
export async function bareRepo(): Promise<BareRepo> {
  const root = await mkdtemp(join(tmpdir(), "ownctx-git-"));
  const bare = join(root, "remote.git");
  await git(root, "init", "--quiet", "--bare", "--initial-branch=main", bare);
  const work = await createFixture({});
  await git(work.path, "init", "--quiet", "--initial-branch=main");
  await git(work.path, "remote", "add", "origin", bare);
  return {
    url: pathToFileURL(bare).href,
    commit: async (files, tag, links = {}) => {
      await Promise.all(
        Object.entries(files).map(async ([path, content]) => {
          await mkdir(dirname(join(work.path, path)), { recursive: true });
          await writeFile(join(work.path, path), content);
        }),
      );
      await Promise.all(
        Object.entries(links).map(([path, target]) => symlink(target, join(work.path, path))),
      );
      await git(work.path, "add", "--all");
      await git(work.path, "commit", "--quiet", "--allow-empty", "--message", "template");
      if (tag !== undefined) await git(work.path, "tag", tag);
      await git(work.path, "push", "--quiet", "--tags", "origin", "main");
      return git(work.path, "rev-parse", "HEAD");
    },
    [Symbol.asyncDispose]: async () => {
      await work.rm();
      await rm(root, { recursive: true, force: true });
    },
  };
}

/** An HTTP git remote that answers every request with 401 and a Basic challenge. */
export async function privateRemote(): Promise<{ readonly url: string } & AsyncDisposable> {
  const server = createServer((_req, res) => {
    res.writeHead(401, { "www-authenticate": 'Basic realm="private"' });
    res.end();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${String(port)}/acme/private.git`,
    [Symbol.asyncDispose]: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}
