// `ownctx module add|remove|list`: turns optional modules on or off on an installed template and
// lists available and active modules per installed template read-only.
import type { Output } from "../core/output.ts";
import { resolveScope } from "../core/scope.ts";
import { changeModule, listModules, type ModuleFlags } from "../features/install/install-module.ts";
import { loadSettings } from "../features/templates/templates-config.ts";
import {
  openWriteCommand,
  outroFor,
  printNoOp,
  printReport,
  type ScopeFlags,
} from "./scoped-command.ts";

/** Runs `ownctx module add <module>` in `cwd` (or user scope when `--scope user` / `-u` is passed). */
export async function moduleAdd(
  cwd: string,
  module: string,
  flags: ModuleFlags,
  out: Output,
): Promise<void> {
  const { root: target } = openWriteCommand(cwd, "ownctx module add", flags, out);
  const changed = await changeModule({
    root: target,
    change: { module, on: true },
    flags,
    out,
    settings: loadSettings(),
  });
  if (changed?.applied === true) {
    out.say(`${module} is on.`);
    for (const file of changed.setupFiles)
      out.say(`Open your agent and run the prompt in ${file}.`);
    out.outro("Done.");
    return;
  }
  out.outro(outroFor(false, flags, { applied: "Done.", noop: "Already up to date." }));
}

/** Runs `ownctx module remove <module>` in `cwd` (or user scope when `--scope user` / `-u` is passed). */
export async function moduleRemove(
  cwd: string,
  module: string,
  flags: ModuleFlags,
  out: Output,
): Promise<void> {
  const { root: target } = openWriteCommand(cwd, "ownctx module remove", flags, out);
  const changed = await changeModule({
    root: target,
    change: { module, on: false },
    flags,
    out,
    settings: loadSettings(),
  });
  if (changed === null) {
    printNoOp(out, `${module} is not on: nothing to remove.`, { diff: flags.diff });
    out.outro("Nothing to remove.");
    return;
  }
  if (changed.applied) {
    out.say(`${module} is off.`);
    out.outro("Done.");
    return;
  }
  out.outro(outroFor(false, flags, { applied: "Done.", noop: "Nothing to change." }));
}

/** Runs `ownctx module list` in `cwd` (or user scope when `--scope user` / `-u` is passed). */
export async function moduleListCommand(
  cwd: string,
  flags: ScopeFlags & { readonly template?: string | undefined },
  out: Output,
): Promise<void> {
  const { root: target } = resolveScope(cwd, { scope: flags.scope, user: flags.user });
  const listed = await listModules(target, { template: flags.template }, out);
  if (out.json) {
    printReport(out, { templates: listed });
    return;
  }
  const lines: string[] = [];
  for (const entry of listed) {
    lines.push(`${entry.id} [${entry.persistence}]:`);
    if (entry.modules.length === 0) {
      lines.push("  (no optional modules)");
      continue;
    }
    for (const mod of entry.modules) {
      const state = mod.active ? "on" : "off";
      const desc = mod.description === "" ? "" : ` — ${mod.description}`;
      lines.push(`  - ${mod.name} [${state}]${desc}`);
    }
  }
  out.say(lines.join("\n"));
}
