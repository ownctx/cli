// The JS package manager and every lockfile, from the project up to the git top level.
import { dirname, join, relative } from "node:path";
import { LOCKS, resolveCommand } from "package-manager-detector";
import { detect as detectPackageManager } from "package-manager-detector/detect";
import { sepToSlash } from "../../core/text.ts";
import { LOCKFILES } from "./detect-lists.ts";
import { kindOf, present } from "./detect-read.ts";

export interface PackageManager {
  readonly name: string;
  /** The specifier its commands resolve with (`yarn@berry` for a yarn 2 or later, `pnpm@6`). */
  readonly agent: string;
  /** `<script>` and `<package>` stand for the argument; null when the manager has no such command. */
  readonly run: string | null;
  readonly install: string | null;
  readonly exec: string | null;
}

function chain(real: string, stop: string): string[] {
  const dirs = [real];
  let dir = real;
  while (dir !== stop && dirname(dir) !== dir) {
    dir = dirname(dir);
    dirs.push(dir);
  }
  return dirs;
}

const LOCK_NAMES = [
  ...new Set([
    // package-manager-detector's table also holds the managers' workspace files
    ...Object.keys(LOCKS).filter((name) => !name.endsWith("-workspace.yaml")),
    ...LOCKFILES,
  ]),
].toSorted();

export async function lockfilesIn(real: string, stop: string): Promise<string[]> {
  return present(
    await Promise.all(
      chain(real, stop).flatMap((dir) =>
        LOCK_NAMES.map(async (name) =>
          (await kindOf(join(dir, name))) === "file"
            ? sepToSlash(relative(real, join(dir, name)))
            : null,
        ),
      ),
    ),
  );
}

export async function packageManager(real: string, stop: string): Promise<PackageManager | null> {
  const found = await detectPackageManager({ cwd: real, stopDir: stop });
  if (found === null) return null;
  const line = (command: "run" | "install" | "execute", arg?: string): string | null => {
    const resolved = resolveCommand(found.agent, command, arg === undefined ? [] : [arg]);
    return resolved === null ? null : [resolved.command, ...resolved.args].join(" ");
  };
  return {
    name: found.name,
    agent: found.agent,
    run: line("run", "<script>"),
    install: line("install"),
    exec: line("execute", "<package>"),
  };
}
