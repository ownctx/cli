// Static name lists for detection where no maintained package covers them; JS lockfiles come from
// package-manager-detector and runtime harness layouts come from `rulesync generate --dry-run --json`.
// Detection infers no stack from these: setup's agent reads the report and verifies by running commands.
import type { Facts } from "./detect-markers.ts";

/** Project manifests, in the order the report lists them. A .NET project (`*.csproj`) is matched by DOTNET. */
export const MANIFESTS = [
  "package.json",
  "pyproject.toml",
  "setup.py",
  "requirements.txt",
  "go.mod",
  "Cargo.toml",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "settings.gradle",
  "settings.gradle.kts",
  "Gemfile",
  "composer.json",
  "mix.exs",
  "pubspec.yaml",
  "Package.swift",
  "deno.json",
  "deno.jsonc",
  "CMakeLists.txt",
] as const;

export const DOTNET = /\.(?:csproj|fsproj|sln)$/u;

/** The lockfiles of the other stacks; package-manager-detector's own list covers the JS ones. */
export const LOCKFILES = [
  "poetry.lock",
  "uv.lock",
  "Pipfile.lock",
  "go.sum",
  "Cargo.lock",
  "Gemfile.lock",
  "composer.lock",
  "mix.lock",
  "pubspec.lock",
  "gradle.lockfile",
] as const;

/** A Taskfile and a mise file, first present wins; their tasks are read. */
export const TASKFILES = ["Taskfile.yml", "Taskfile.yaml"] as const;
export const MISE_FILES = ["mise.toml", ".mise.toml", ".config/mise.toml"] as const;

/** Task runners and build files, in the order the report lists them. */
export const RUNNERS = [
  "Makefile",
  "justfile",
  ...TASKFILES,
  ...MISE_FILES,
  "gradlew",
  "mvnw",
  "noxfile.py",
  "tox.ini",
  "Rakefile",
  "turbo.json",
  "nx.json",
] as const;

/** CI files and folders; a folder listed in CI_FOLDERS is expanded to the YAML files it holds. */
export const CI_FILES = [
  ".gitlab-ci.yml",
  "azure-pipelines.yml",
  "Jenkinsfile",
  ".circleci/config.yml",
  "bitbucket-pipelines.yml",
  ".buildkite",
  ".woodpecker.yml",
  ".drone.yml",
] as const;
export const CI_FOLDERS = [".github/workflows"] as const;

/** Git hook configurations, and folders of hook scripts (listed by file, a `_` support folder left out). */
export const GIT_HOOK_FILES = [
  ".pre-commit-config.yaml",
  "lefthook.yml",
  "lefthook.yaml",
  ".lefthook.yml",
  ".lefthook.yaml",
  "lefthook.json",
  ".simple-git-hooks.json",
  "simple-git-hooks.json",
] as const;
export const GIT_HOOK_FOLDERS = [".husky", ".githooks"] as const;

/** The parents a loosely named folder is looked for in. */
export const PARENTS = ["docs", "doc", ""] as const;

/** Folders no nested agent file is looked for in: dot-folders and vendored or built trees. */
export const SKIPPED_FOLDERS = [
  "node_modules",
  "vendor",
  "third_party",
  "bower_components",
  "dist",
  "build",
  "out",
  "target",
  "coverage",
  "venv",
  "__pycache__",
  "Pods",
] as const;

const dir = (path: string, ...features: string[]) => ({ path, dir: true, features }) as const;
const file = (path: string, ...features: string[]) => ({ path, dir: false, features }) as const;

/**
 * Minimal pre-install detection markers for the 10 short-list harnesses so `ownctx install` can detect
 * existing tools before Rulesync is installed or resolved; post-resolve layouts and paths come from
 * live `rulesync generate --dry-run --json`.
 */
export const SHORT_TARGET_FACTS: Readonly<Record<string, Facts>> = {
  claudecode: {
    target: "claudecode",
    markers: [
      dir(".claude/rules/", "rules"),
      file("CLAUDE.md", "root"),
      dir(".claude/skills/", "skills"),
      dir(".claude/agents/", "subagents"),
      dir(".claude/commands/", "commands"),
      file(".claude/settings.json", "hooks"),
    ],
    roots: ["CLAUDE.md"],
    nested: [],
  },
  codexcli: {
    target: "codexcli",
    markers: [
      file("AGENTS.md", "root"),
      dir(".agents/skills/", "skills"),
      dir(".codex/agents/", "subagents"),
      file(".codex/hooks.json", "hooks"),
    ],
    roots: ["AGENTS.md"],
    nested: ["AGENTS.md"],
  },
  "antigravity-cli": {
    target: "antigravity-cli",
    markers: [
      dir(".agents/rules/", "rules"),
      file("AGENTS.md", "root"),
      dir(".agents/skills/", "skills", "commands"),
      dir(".agents/agents/", "subagents"),
      file(".agents/hooks.json", "hooks"),
    ],
    roots: ["AGENTS.md"],
    nested: [],
  },
  copilot: {
    target: "copilot",
    markers: [
      file(".github/copilot-instructions.md", "root"),
      dir(".github/instructions/", "rules"),
      dir(".github/skills/", "skills", "commands"),
      dir(".github/agents/", "subagents"),
      dir(".github/hooks/", "hooks"),
    ],
    roots: [".github/copilot-instructions.md"],
    nested: [],
  },
  cursor: {
    target: "cursor",
    markers: [
      dir(".cursor/rules/", "rules"),
      dir(".cursor/skills/", "skills"),
      dir(".cursor/agents/", "subagents"),
      dir(".cursor/commands/", "commands"),
      file(".cursor/hooks.json", "hooks"),
    ],
    roots: [],
    nested: [],
  },
  opencode: {
    target: "opencode",
    markers: [
      dir(".opencode/memories/", "rules"),
      file("AGENTS.md", "root"),
      file("opencode.jsonc", "rules"),
      dir(".opencode/skills/", "skills"),
      dir(".opencode/agents/", "subagents"),
      dir(".opencode/commands/", "commands"),
      dir(".opencode/plugins/", "hooks"),
    ],
    roots: ["AGENTS.md"],
    nested: ["AGENTS.md"],
  },
  cline: {
    target: "cline",
    markers: [
      dir(".clinerules/", "rules"),
      file("AGENTS.md", "root"),
      dir(".cline/skills/", "skills"),
      dir(".cline/agents/", "subagents"),
      dir(".clinerules/workflows/", "commands"),
      dir(".clinerules/hooks/", "hooks"),
    ],
    roots: ["AGENTS.md"],
    nested: [],
  },
  kilo: {
    target: "kilo",
    markers: [
      dir(".kilo/rules/", "rules"),
      file("AGENTS.md", "root"),
      file("kilo.jsonc", "rules"),
      dir(".kilo/skills/", "skills"),
      dir(".kilo/agents/", "subagents"),
      dir(".kilo/commands/", "commands"),
      dir(".kilo/plugins/", "hooks"),
    ],
    roots: ["AGENTS.md"],
    nested: ["AGENTS.md"],
  },
  junie: {
    target: "junie",
    markers: [
      file(".junie/AGENTS.md", "root"),
      dir(".junie/skills/", "skills"),
      dir(".junie/agents/", "subagents"),
      dir(".junie/commands/", "commands"),
    ],
    roots: [".junie/AGENTS.md"],
    nested: [],
  },
  agentsmd: {
    target: "agentsmd",
    markers: [dir(".agents/memories/", "rules"), file("AGENTS.md", "root")],
    roots: ["AGENTS.md"],
    nested: ["AGENTS.md"],
  },
};
