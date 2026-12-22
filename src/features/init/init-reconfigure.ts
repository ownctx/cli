// Dedicated `ownctx reconfigure [template]` feature: interactively re-prompts pre-filled template
// answers (picking the template interactively when 2+ are installed and omitted) on a TTY and
// reconciles via stored-base 3-way merge.
import { canAsk, CliError, type Output } from "../../core/output.ts";
import type { InstallTemplateChoice } from "../templates/templates-choice.ts";
import { checkSourceAllowed, pinToSource } from "../templates/templates-policy.ts";
import { runInitProject } from "./init-project.ts";
import { askReconfigure, type InitFlags } from "./init-questions.ts";
import type { Initialized } from "./init-run.ts";
import { loadInstalledRecords, pickInstalledTemplate } from "./init-targets.ts";

/**
 * Interactively re-prompts an installed template's answers on a TTY and reconciles via stored-base
 * 3-way merge. Refuses cleanly off a TTY (or with `--yes` / `--no-input` / `--json` / `CI`) or when
 * no templates are installed.
 */
export async function reconfigureProject(
  root: string,
  flags: InitFlags,
  out: Output,
  settings: InstallTemplateChoice["settings"],
): Promise<Initialized | null> {
  if (!canAsk(flags)) {
    throw new CliError(
      "RECONFIGURE_NEEDS_TTY",
      "ownctx reconfigure requires an interactive terminal (cannot be used with --yes, --no-input, --json, CI, or off a TTY); nothing was written",
      "usage",
    );
  }
  const policy = settings.policy ?? {};
  const { records } = loadInstalledRecords({
    root,
    out,
    scopeFlags: { scope: flags.scope, user: flags.user },
    policy,
  });
  const installed = records.templates.map((entry) => entry.id).join(", ");
  const target = await pickInstalledTemplate({
    records,
    templateId: flags.template,
    flags,
    prompt: "Template — which installed template to reconfigure",
    ambiguousMessage: `multiple templates are installed (${installed}): pass <template> (e.g. ownctx reconfigure <template>); nothing was written`,
  });
  checkSourceAllowed(pinToSource(target.record.template, root), policy, root);
  return runInitProject({
    root,
    flags: { ...flags, template: undefined },
    out,
    settings,
    change: { targetTemplate: target, answersOf: askReconfigure },
  });
}
