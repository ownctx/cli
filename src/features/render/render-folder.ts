// The folder `render --out` writes into: it must be missing or an empty folder, and no file leaves it.
import { stat } from "node:fs/promises";
import { checkPathInside, filesUnder, writeFiles } from "../../core/files.ts";
import { CliError } from "../../core/output.ts";

/** Refuses `dir` unless it is missing or an empty folder; a missing one is made by the write. */
export async function checkEmpty(dir: string): Promise<void> {
  const found = await stat(dir).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  });
  if (found !== null && !found.isDirectory())
    throw new CliError(
      "OUT_NOT_FOLDER",
      `${dir} is not a folder: render writes only into an empty folder; nothing was written`,
      "usage",
    );
  if (filesUnder(dir, "").length > 0)
    throw new CliError(
      "OUT_NOT_EMPTY",
      `${dir} already holds a file: render writes only into an empty folder; nothing was written`,
      "usage",
    );
}

/**
 * Writes `files` into `dir`, none when one leaves it: a path leaves the folder only through a template's
 * own mistake (a filter can render `..`).
 */
export async function writeInside(
  dir: string,
  files: readonly { readonly path: string; readonly content: string }[],
): Promise<void> {
  for (const file of files) checkPathInside(file.path, `${file.path} leaves ${dir}`);
  await writeFiles(
    dir,
    files.map((file) => [file.path, file.content]),
  );
}
