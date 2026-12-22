// Fetches a catalog via shallow git clone into a temporary folder with a short timeout; no clone
// is kept so concurrent listings never race on locks and upstream force-pushes never break reads.
import { CliError } from "../../core/output.ts";
import { withTemp } from "../../core/temp.ts";
import { fetchGit, type GitSource } from "../templates/templates-git.ts";
import { type CatalogRead, readCatalogFolder } from "./catalogs-read.ts";

// Short timeout because interactive listings wait on each git fetch.
const TIMEOUT = 10_000;

/** A catalog git could not fetch: why, as git or the refusal said it. */
export class CatalogFetchError extends Error {
  override readonly name = "CatalogFetchError";
}

// What fetchGit's refusal of `given` says after the source it names, without its closing words.
const reasonOf = (message: string, given: string): string =>
  message
    .replace(`the template source ${given} `, "")
    .replace(/^could not be fetched: /u, "")
    .replace(/; nothing was written$/u, "");

/** The catalog at `source`, declared as `given`, its commit, and what its checkout holds. */
export function fetchCatalog(
  given: string,
  source: GitSource,
): Promise<CatalogRead & { readonly commit: string }> {
  return withTemp("catalog", async (dir) => {
    try {
      const { dir: root, commit } = await fetchGit(given, source, dir, TIMEOUT);
      return { ...readCatalogFolder(root), commit };
    } catch (error) {
      if (error instanceof CliError) throw new CatalogFetchError(reasonOf(error.message, given));
      throw error;
    }
  });
}
