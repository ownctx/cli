// Re-fetches a recorded `TemplatePin` (`npm` at exact version, `git` at recorded commit, or `local`
// folder via `git archive` of its recorded tree hash or direct read when unchanged).
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { gitTopLevel } from "../../core/git.ts";
import type { Output } from "../../core/output.ts";
import { run } from "../../core/process.ts";
import type { TemplatePin } from "../../core/schemas/record-schema.ts";
import { readManifest } from "../template-render/template-render-manifest.ts";
import { type FetchedTemplate, fetchExplicit, reasonOf } from "./templates-fetch.ts";
import { gitTreeHash } from "./templates-local.ts";
import { unpackTar } from "./templates-npm.ts";
import { unusable } from "./templates-source.ts";

type Pin = TemplatePin;
type LocalPin = Extract<Pin, { readonly source: "local" }>;

/** How a refusal names the pin's content: its source with its exact version, commit, or tree. */
export function pinName(pin: Pin): string {
  if (pin.source === "local") return `${pin.path} (tree ${pin.tree})`;
  return exactSource(pin);
}

/** The source specifier of the folder a local pin records, as install's template argument reads it. */
export const folderSource = (path: string): string =>
  isAbsolute(path) || /^\.\.?(?:\/|$)/u.test(path) ? path : `./${path}`;

function exactSource(pin: Exclude<Pin, LocalPin>): string {
  if (pin.source === "npm") return `npm:${pin.package}@${pin.version}`;
  return `${pin.location}#${pin.commit}`;
}

async function asRecorded(given: string, pin: LocalPin, folder: string, why: string) {
  if (!existsSync(folder)) throw unusable(given, `names no folder any more, and ${why}`);
  if ((await gitTreeHash(given, folder)) !== pin.tree)
    throw unusable(given, `has changed since its render, and ${why}`);
  return folder;
}

async function archived(root: string, pin: LocalPin, into: string): Promise<string> {
  const given = pinName(pin);
  const folder = resolve(root, pin.path);
  const top = await gitTopLevel(existsSync(folder) ? folder : root);
  const tar = join(into, "tree.tar");
  const args = [
    "archive",
    "--format=tar",
    "--prefix=tree/",
    `--output=${tar}`,
    "--end-of-options",
    pin.tree,
  ];
  const result =
    top !== null
      ? await run("git", args, { cwd: top })
      : { ok: false as const, stderr: "not a git repository" };
  if (!result.ok)
    return asRecorded(
      given,
      pin,
      folder,
      `git has not its recorded tree (${result.stderr.trim()})`,
    );
  const dir = join(into, "tree");
  try {
    unpackTar(readFileSync(tar), dir);
  } catch (error) {
    throw unusable(given, `could not be read: ${reasonOf(error)}`);
  }
  return dir;
}

/** Fetches the recorded `pin` again for `root` under `temp`, preserving that exact pin. */
export async function fetchPinned(
  root: string,
  pin: Pin,
  temp: () => Promise<string>,
  out?: Pick<Output, "spin">,
): Promise<FetchedTemplate> {
  if (pin.source !== "local")
    return { ...(await fetchExplicit(root, exactSource(pin), await temp(), out)), pin };
  const dir = await archived(root, pin, await temp());
  try {
    return { dir, manifest: readManifest(dir), pin };
  } catch (error) {
    throw unusable(pinName(pin), `holds no valid template: ${reasonOf(error)}`);
  }
}
