// `ownctx install [templates...]` (alias `init`): installs one or more templates into project or
// user scope, supporting committed `.ownctx/record.json`, personal `--gitignored`
// `.ownctx/record.local.json`, and zero-metadata `--no-metadata` one-shot installs.
import { resolve } from "node:path";
import { interactive, type Output } from "../core/output.ts";
import {
  baseFile,
  ignoresGenerated,
  RECORD_FILE,
  templateSetupFile,
} from "../core/schemas/record-schema.ts";
import { installTemplates } from "../features/install/install-batch.ts";
import { installTemplate } from "../features/install/install-template.ts";
import type { InstallResult } from "../features/install/install-run.ts";
import { checkFlags, type InstallFlags } from "../features/install/install-questions.ts";
import { rulesyncFilesToCommit } from "../features/rulesync/rulesync-plan.ts";
import { loadSettings } from "../features/templates/templates-config.ts";
import { outsideGit } from "../features/templates/templates-local.ts";
import { checkMultiTemplateFlags } from "./program-flags.ts";
import { openWriteCommand, outroFor } from "./scoped-command.ts";

const RELATIVE_FOLDER = /^\.\.?(?:[/\\]|$)/u;

function nextStepLines(
  done: InstallResult,
  options: { readonly userScope: boolean; readonly noMetadata: boolean },
): readonly string[] {
  const rootSetup = templateSetupFile(done.id);
  const hasRootSetup = done.setupFiles.includes(rootSetup);
  const moduleSetups = done.setupFiles.filter((file) => file !== rootSetup);
  const promptLines: string[] = [];
  if (hasRootSetup) {
    promptLines.push(`- Open your agent and run the prompt in ${rootSetup}.`);
    if (moduleSetups.length > 0)
      promptLines.push(
        `- Module setup ${moduleSetups.length === 1 ? "prompt" : "prompts"}: ${moduleSetups.join(", ")}.`,
      );
  } else if (moduleSetups.length === 1) {
    promptLines.push(`- Open your agent and run the prompt in ${String(moduleSetups[0])}.`);
  } else if (moduleSetups.length > 1) {
    promptLines.push(`- Open your agent and run the setup prompts in ${moduleSetups.join(", ")}.`);
  }
  if (options.userScope || options.noMetadata || done.persistence === "gitignored")
    return promptLines;
  const own = `${RECORD_FILE}, ${baseFile(done.id)}`;
  const tracked =
    done.answers.mode === "native"
      ? `${own}, and the harness's files`
      : rulesyncFilesToCommit(own, ignoresGenerated(done.answers));
  return [...promptLines, `- Commit ${tracked}.`];
}

function sayNextSteps(
  done: InstallResult,
  options: { readonly userScope: boolean; readonly noMetadata: boolean },
  out: Pick<Output, "json" | "say" | "noteBox">,
): void {
  const lines = nextStepLines(done, options);
  if (lines.length === 0) return;
  if (interactive() && !out.json) {
    out.noteBox("Next steps", lines.join("\n"));
    return;
  }
  out.say(["", "Next:", ...lines].join("\n"));
}

async function warnOutsideGitIfLocal(
  target: string,
  template: InstallResult["template"],
  out: Output,
): Promise<void> {
  if (template.source === "local" && (await outsideGit(resolve(target, template.path))))
    out.warn([
      `${template.path} is outside a git repository: once its files change, an upgrade has no base to merge from and refuses; keep the folder in a git repository.`,
    ]);
}

/** Runs `ownctx install [templates...]` in `cwd` (or the user-scope directory when `--scope user` / `-u` is passed). */
export async function install(
  cwd: string,
  templates: readonly string[],
  flags: InstallFlags,
  out: Output,
): Promise<void> {
  checkMultiTemplateFlags(templates, {
    var: flags.var,
    modules: flags.modules,
    from: flags.from,
  });
  checkFlags(flags);
  const { root: target, scope } = openWriteCommand(cwd, "ownctx install", flags, out);
  const userScope = scope === "user";
  const resolveRelative = (spec: string): string =>
    userScope && RELATIVE_FOLDER.test(spec) ? resolve(cwd, spec) : spec;
  const resolvedTemplates = templates.map(resolveRelative);
  const noMetadata = flags.noMetadata === true;

  if (resolvedTemplates.length > 1) {
    await installTemplates({
      root: target,
      templates: resolvedTemplates,
      flags,
      out,
      settings: loadSettings(),
    });
    out.outro("Done.");
    return;
  }

  const effectiveFlags =
    resolvedTemplates[0] === undefined ? flags : { ...flags, template: resolvedTemplates[0] };
  const done = await installTemplate(target, effectiveFlags, out, loadSettings());
  if (done === null) {
    out.outro(outroFor(false, flags, { applied: "Done.", noop: "Already up to date." }));
    return;
  }
  await warnOutsideGitIfLocal(target, done.template, out);
  sayNextSteps(done, { userScope, noMetadata }, out);
  out.outro("Done.");
}
