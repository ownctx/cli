import { chmod, mkdir, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";

/**
 * An executable `name` in `dir` running the ES module `script` with this Node, by its absolute path so
 * PATH can hold only the fakes: a shebang file, and a `.cmd` shim beside it for Windows. Returns the
 * shebang file.
 */
export async function fakeBin(dir: string, name: string, script: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${name}.mjs`), script);
  await writeFile(join(dir, name), `#!${process.execPath}\n${script}`);
  await chmod(join(dir, name), 0o755);
  await writeFile(join(dir, `${name}.cmd`), `@"${process.execPath}" "%~dp0${name}.mjs" %*\r\n`);
  return join(dir, name);
}

/** The current PATH of this process in either casing Windows uses. */
export const currentPath = (): string => process.env["PATH"] ?? process.env["Path"] ?? "";

/** Prepends `dir` to `current` PATH using the platform delimiter. */
export const prependPath = (dir: string, current = currentPath()): string =>
  [dir, current].filter((part) => part !== "").join(delimiter);
