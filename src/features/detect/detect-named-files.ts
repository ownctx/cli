// The files a name shows: the manifests, the CI files, and the git hooks.
import {
  CI_FILES,
  CI_FOLDERS,
  DOTNET,
  GIT_HOOK_FILES,
  GIT_HOOK_FOLDERS,
  MANIFESTS,
} from "./detect-lists.ts";
import { have, list } from "./detect-read.ts";

async function filesNamed(
  root: string,
  folder: string,
  pattern: Readonly<RegExp>,
): Promise<string[]> {
  return (await list(root, folder))
    .filter((entry) => entry.file && pattern.test(entry.name))
    .map((entry) => entry.path)
    .toSorted();
}

export async function manifestsOf(root: string): Promise<string[]> {
  const dotnet = (await list(root, ""))
    .filter((entry) => entry.file && DOTNET.test(entry.name))
    .map((entry) => entry.name)
    .toSorted();
  return [...(await have(root, MANIFESTS)), ...dotnet];
}

export async function ciFiles(root: string): Promise<string[]> {
  const workflows = await Promise.all(
    CI_FOLDERS.map((folder) => filesNamed(root, folder, /\.ya?ml$/u)),
  );
  return [...workflows.flat(), ...(await have(root, CI_FILES))];
}

export async function gitHooks(root: string): Promise<string[]> {
  const scripts = await Promise.all(
    GIT_HOOK_FOLDERS.map((folder) => filesNamed(root, folder, /^[^_]/u)),
  );
  return [...scripts.flat(), ...(await have(root, GIT_HOOK_FILES))];
}
