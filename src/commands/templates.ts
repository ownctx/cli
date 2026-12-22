// `ownctx templates [word]`: lists available official, catalog, and `.ownctx/templates/` templates
// filtered by scope, format, category, author, or search word, with fit and `ownctx install` hints.
import pkg from "../../package.json" with { type: "json" };
import type { Output } from "../core/output.ts";
import { resolveScope } from "../core/scope.ts";
import { userSettings } from "../features/templates/templates-config.ts";
import {
  catalogSkippedLines,
  installCommand,
  installedHarnesses,
  type ListFilters,
  listTemplates,
  skippedLines,
} from "../features/templates/templates-list.ts";
import { printReport, type ScopeFlags, scopeFlagOf } from "./scoped-command.ts";
import { formatTemplateRow } from "./terminal-style.ts";

/** What `ownctx templates` takes beside its search word. */
export interface TemplatesFlags extends Omit<ListFilters, "word">, ScopeFlags {
  readonly refresh?: boolean | undefined;
}

/** Runs `ownctx templates [word]` in `cwd` (or user scope when `--scope user` / `-u` is passed). */
export async function templates(
  cwd: string,
  word: string | undefined,
  flags: TemplatesFlags,
  out: Output,
): Promise<void> {
  const scopeFilter = scopeFlagOf(flags);
  const { root: target } = resolveScope(cwd, { scope: scopeFilter, user: flags.user });
  const harnesses = installedHarnesses(target, pkg.version, (message) => {
    out.warn([message]);
  });
  const settings = userSettings();
  if (settings.warnings.length > 0) out.warn(settings.warnings);
  const { refresh = false, user: _user, ...filters } = flags;
  const listed = await out.spin("Fetching templates", () =>
    listTemplates(
      target,
      { ...filters, scope: scopeFilter, word },
      { settings, harnesses, refresh },
    ),
  );
  if (out.json) {
    const { templates: found, catalogUnreachable: unreachable } = listed;
    const skipped = [
      ...listed.skipped,
      ...listed.catalogSkipped.flatMap(({ location, skipped: files }) =>
        files.map(({ file, reason }) => ({ id: `${location} ${file}`, reason })),
      ),
    ];
    printReport(out, { templates: found, skipped, unreachable });
    return;
  }
  const skipped = [
    ...skippedLines(listed.skipped),
    ...listed.catalogSkipped.flatMap(({ location, skipped: files }) =>
      catalogSkippedLines(location, files),
    ),
  ];
  if (skipped.length > 0) out.note(skipped.join("\n"));
  for (const { location, reason } of listed.catalogUnreachable)
    out.note(`the catalog ${location} ${reason}`);
  for (const row of listed.templates) {
    const command = installCommand(row.official ? row.name : row.source, scopeFilter);
    out.say(formatTemplateRow(row, process.stdout, command));
  }
}
