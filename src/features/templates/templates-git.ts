// Fetches a git template into a temporary folder at its ref (or remote default branch) using the
// user's own git credentials/config; git never prompts and fails cleanly if credentials are missing.
import { join } from "node:path";
import { CliError } from "../../core/output.ts";
import { failureLine, lastLine, run } from "../../core/process.ts";
import { unusable } from "./templates-source.ts";

// No terminal prompt, nor Git Credential Manager's window, nor ssh's askpass: a run fails instead of
// waiting for a person. ssh itself keeps the user's command: started detached (core/process.ts), it has
// no terminal to prompt on.
const NO_PROMPT = {
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "never",
  SSH_ASKPASS_REQUIRE: "never",
};

// git's messages when the remote wants credentials it was not given.
const AUTH =
  /terminal prompts disabled|could not read (?:Username|Password)|Authentication failed|Permission denied \(publickey|HTTP Basic: Access denied|returned error: 40[13]/iu;

/** A git source at a ref: what the resolver needs to fetch it. */
export interface GitSource {
  readonly location: string;
  readonly url: string;
  readonly path: string;
  readonly ref?: string;
}

// The options of each git run: no prompt, and the caller's timeout when it sets one, else process.ts's.
const optionsOf = (cwd: string, timeout: number | undefined) => ({
  cwd,
  env: NO_PROMPT,
  ...(timeout === undefined ? {} : { timeout }),
});

async function git(
  source: string,
  args: readonly string[],
  cwd: string,
  timeout?: number,
): Promise<string> {
  const result = await run("git", args, optionsOf(cwd, timeout));
  if (result.ok) return result.stdout;
  if (AUTH.test(result.stderr))
    throw new CliError(
      "CREDENTIALS_NEEDED",
      `the template source ${source} needs git credentials your git configuration does not supply: set up a credential helper or an SSH key for it, then run again; nothing was written`,
    );
  // A command stopped by its timeout prints nothing: the failure line says what stopped it.
  const last = result.reason === "timeout" ? failureLine(result) : lastLine(result.stderr);
  throw unusable(source, `could not be fetched: ${last === "" ? "git failed" : last}`);
}

// The branch the remote's HEAD names.
async function defaultBranch(
  source: string,
  url: string,
  cwd: string,
  timeout?: number,
): Promise<string> {
  const ls = ["ls-remote", "--symref", "--end-of-options", url, "HEAD"];
  const listed = await git(source, ls, cwd, timeout);
  const branch = /^ref: refs\/heads\/(?<branch>\S+)\s+HEAD$/mu.exec(listed)?.groups?.["branch"];
  if (branch === undefined) throw unusable(source, "has no default branch to follow");
  return branch;
}

// A full commit hash, which a pin names.
const COMMIT = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;

interface FetchCommitInput {
  readonly given: string;
  readonly url: string;
  readonly ref: string;
  readonly into: string;
  readonly timeout?: number | undefined;
}

// A commit hash is fetched directly when the server supports reachable-commit fetches;
// otherwise every branch and tag is fetched in full so the commit can be verified locally.
async function fetched(input: FetchCommitInput): Promise<string> {
  const { given, url, ref, into, timeout } = input;
  const fetch = ["fetch", "--quiet", "--depth", "1", "--end-of-options", url, ref];
  if (!COMMIT.test(ref)) {
    await git(given, fetch, into, timeout);
    return (await git(given, ["rev-parse", "FETCH_HEAD^{commit}"], into, timeout)).trim();
  }
  const direct = await run("git", fetch, optionsOf(into, timeout));
  if (!direct.ok) {
    const refs = ["+refs/heads/*:refs/remotes/origin/*", "+refs/tags/*:refs/tags/*"];
    await git(given, ["fetch", "--quiet", "--end-of-options", url, ...refs], into, timeout);
    const found = await run("git", ["cat-file", "-e", "--end-of-options", `${ref}^{commit}`], {
      cwd: into,
    });
    if (!found.ok) throw unusable(given, `has no commit ${ref} on any branch or tag`);
  }
  return ref;
}

/**
 * The template of `source` checked out under `into`: its folder, the ref followed, and the commit it
 * names; refuses a source git cannot fetch, or one that needs credentials. `timeout`, in milliseconds,
 * bounds each git command, process.ts's default otherwise: a catalog's listing waits on it.
 */
export async function fetchGit(
  given: string,
  source: GitSource,
  into: string,
  timeout?: number,
): Promise<{ readonly dir: string; readonly ref: string; readonly commit: string }> {
  const ref = source.ref ?? (await defaultBranch(given, source.url, into, timeout));
  await git(given, ["init", "--quiet", into], into, timeout);
  const commit = await fetched({ given, url: source.url, ref, into, timeout });
  await git(given, ["checkout", "--quiet", "--detach", commit], into, timeout);
  return { dir: join(into, ...source.path.split("/").filter((part) => part !== "")), ref, commit };
}
