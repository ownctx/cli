// Shared installed-template selection and offline-safe local template directory lookup used by
// `upgrade`, `uninstall`, `detach`, and `status`.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { canAsk, CliError, type WriteFlags } from "../../core/output.ts";
import { findTemplate } from "../../core/record.ts";
import { MANIFEST } from "../../core/schemas/manifest-schema.ts";
import {
  type AllRecords,
  type InstalledTemplate,
  RECORD_FILE,
  RECORD_LOCAL_FILE,
  type TemplatePin,
} from "../../core/schemas/record-schema.ts";

/** Returns the resolved local template folder when `pin` is `"local"` and its manifest exists on disk. */
export function localTemplateDir(root: string, pin: TemplatePin): string | undefined {
  if (pin.source !== "local") return undefined;
  const dir = resolve(root, pin.path);
  return existsSync(join(dir, MANIFEST)) ? dir : undefined;
}

/** Resolves explicit template IDs against `records`, deduplicating and refusing unknown IDs. */
export function resolveExplicitTemplates(
  records: AllRecords,
  explicit: readonly string[],
): InstalledTemplate[] {
  const seen = new Set<string>();
  const selected: InstalledTemplate[] = [];
  const installedNames = records.templates.map((entry) => entry.id).join(", ");
  for (const id of explicit) {
    if (seen.has(id)) continue;
    seen.add(id);
    const found = findTemplate(records, id);
    if (found === null) {
      throw new CliError(
        "TEMPLATE_NOT_FOUND",
        `template "${id}" is not installed here (installed: ${installedNames}); nothing was written`,
      );
    }
    selected.push(found);
  }
  return selected;
}

/**
 * Resolves installed templates for multi-template commands (`detach`, `uninstall`) from explicit IDs,
 * `--all`, a sole installed template, or an interactive multiselect prompt.
 */
export async function selectInstalledTemplates(options: {
  readonly records: AllRecords;
  readonly templates?: readonly string[] | undefined;
  readonly all?: boolean | undefined;
  readonly flags: Pick<WriteFlags, "yes" | "noInput" | "json">;
  readonly verb: string;
}): Promise<readonly InstalledTemplate[]> {
  const { records, templates, all, flags, verb } = options;
  if (records.templates.length === 0) {
    throw new CliError(
      "NO_RECORD",
      `no ${RECORD_FILE} or ${RECORD_LOCAL_FILE} here: run ownctx install first; nothing was written`,
    );
  }
  const explicit = templates?.filter((id) => id.trim() !== "") ?? [];
  if (all === true && explicit.length > 0) {
    throw new CliError(
      "CONFLICTING_FLAGS",
      "pass either <template...> or --all, not both; nothing was written",
      "usage",
    );
  }
  if (all === true) return records.templates;
  if (explicit.length > 0) return resolveExplicitTemplates(records, explicit);
  if (records.templates.length === 1) return records.templates;
  if (canAsk(flags)) {
    const { multiselect } = await import("../../core/prompts.ts");
    const picked = await multiselect(
      `Templates — which installed templates to ${verb}`,
      records.templates.map((entry) => ({
        value: entry.id,
        label: entry.id,
        hint: `${entry.record.mode} · ${entry.persistence}`,
      })),
      [],
      true,
    );
    const pickedSet = new Set(picked);
    return records.templates.filter((entry) => pickedSet.has(entry.id));
  }
  const names = records.templates.map((entry) => entry.id).join(", ");
  throw new CliError(
    "AMBIGUOUS_TEMPLATE",
    `multiple templates are installed (${names}): pass <template...> or --all; nothing was written`,
    "usage",
  );
}
