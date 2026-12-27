// Lists what a project already holds (harnesses/agent files and stack) without inferring a stack.
// Detection is read-only and creates no temporary folder.
import { realpath } from "node:fs/promises";
import { relative } from "node:path";
import { gitTopLevel } from "../../core/git.ts";
import type { Env } from "../../core/process.ts";
import { type AgentsReport, agentsReport } from "./detect-agents.ts";
import type { FactsList } from "./detect-markers.ts";
import { type StackReport, stackReport } from "./detect-stack.ts";

export interface DetectOptions {
  /** Target marker facts to look for (`factsFromTargets`); without it no harness is detected. */
  readonly facts?: FactsList;
  /** Variables for the one `git` child, over this process's environment. */
  readonly env?: Env;
  /** Internal boundary overriding `git rev-parse --show-toplevel` for lockfile walk-up. */
  readonly stop?: string;
}

export type DetectReport = AgentsReport & StackReport;

/**
 * What the project at `root` holds. Reads only: git is asked once for the top level, which bounds the
 * package manager and lockfile lookup (a project outside git looks no higher than itself).
 */
export async function detect(root: string, options: DetectOptions = {}): Promise<DetectReport> {
  const { facts = [], env = {} } = options;
  const real = await realpath(root);
  const top =
    options.stop !== undefined ? await realpath(options.stop) : await gitTopLevel(real, env);
  const stop = top !== null && !relative(top, real).startsWith("..") ? top : real;
  const [agents, stack] = await Promise.all([agentsReport(real, facts), stackReport(real, stop)]);
  return { ...agents, ...stack };
}
