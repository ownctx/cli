// The workspaces a project declares: pnpm, npm, Cargo, and uv by their manifests' members, go, nx, and
// turbo by their file's presence.
import { join } from "node:path";
import { isJsonRecord, strings } from "../../core/jsonc.ts";
import { have, json, kindOf, readTable, toml, yaml } from "./detect-read.ts";

type WorkspaceKind = "pnpm" | "npm" | "cargo" | "uv" | "go" | "nx" | "turbo";

export interface Workspace {
  readonly kind: WorkspaceKind;
  readonly file: string;
  /** The member patterns as the manifest writes them; empty for a kind whose file lists none. */
  readonly members: readonly string[];
}

async function manifestWorkspaces(root: string): Promise<Workspace[]> {
  const [pnpm, pkg, cargo, pyproject, pnpmFile] = await Promise.all([
    readTable(join(root, "pnpm-workspace.yaml"), yaml),
    readTable(join(root, "package.json"), json),
    readTable(join(root, "Cargo.toml"), toml),
    readTable(join(root, "pyproject.toml"), toml),
    kindOf(join(root, "pnpm-workspace.yaml")),
  ]);
  const found: Workspace[] = [];
  if (pnpmFile === "file") {
    found.push({ kind: "pnpm", file: "pnpm-workspace.yaml", members: strings(pnpm?.["packages"]) });
  }
  const npm = pkg?.["workspaces"];
  if (Array.isArray(npm) || isJsonRecord(npm)) {
    found.push({
      kind: "npm",
      file: "package.json",
      members: strings(Array.isArray(npm) ? npm : npm["packages"]),
    });
  }
  const crates = cargo?.["workspace"];
  if (isJsonRecord(crates)) {
    found.push({ kind: "cargo", file: "Cargo.toml", members: strings(crates["members"]) });
  }
  const tool = pyproject?.["tool"];
  const uv = isJsonRecord(tool) && isJsonRecord(tool["uv"]) ? tool["uv"]["workspace"] : undefined;
  if (isJsonRecord(uv)) {
    found.push({ kind: "uv", file: "pyproject.toml", members: strings(uv["members"]) });
  }
  return found;
}

const FILE_WORKSPACES = [
  { kind: "go", file: "go.work" },
  { kind: "nx", file: "nx.json" },
  { kind: "turbo", file: "turbo.json" },
] as const;

/** The workspaces the manifests declare, then those a file's presence shows. */
export async function workspacesOf(root: string): Promise<Workspace[]> {
  const files = await have(
    root,
    FILE_WORKSPACES.map(({ file }) => file),
  );
  return [
    ...(await manifestWorkspaces(root)),
    ...FILE_WORKSPACES.filter(({ file }) => files.includes(file)).map(({ kind, file }) => ({
      kind,
      file,
      members: [],
    })),
  ];
}
