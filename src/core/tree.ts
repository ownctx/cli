// Every writing command records its writes and deletions in a virtual Tree, lists them for the dry run,
// the preview and `--json`, and applies them at once on flush. The Tree is @angular-devkit/schematics'
// HostTree, imported only when a tree opens, so a read-only command never loads it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Action } from "@angular-devkit/schematics";

/** One entry of the plan a command shows before it writes; `path` is relative to the project root. */
export interface Change {
  readonly kind: "create" | "update" | "delete";
  readonly path: string;
}

export interface Tree {
  /** The file as the tree holds it, or null when it does not exist there. */
  read(path: string): string | null;
  /** Creates or overwrites the file; a content equal to the disk's leaves no change. */
  write(path: string, content: string): void;
  /** Deletes the file when the tree holds it. */
  delete(path: string): void;
  /** The changes the flush would apply, in the order they were first made. */
  listChanges(): Change[];
  /** Applies the changes to the disk; a Tree flushes once, and a later change needs a new Tree. */
  flush(): Promise<void>;
}

const KINDS = { c: "create", o: "update", d: "delete" } as const;

/** The file's bytes on disk, outside any Tree, or null when it does not exist. */
export function onDisk(root: string, path: string): Buffer | null {
  const file = join(root, path);
  return existsSync(file) ? readFileSync(file) : null;
}

/** A Tree over the project at `root`. */
export async function openTree(root: string): Promise<Tree> {
  const [{ HostSink, HostTree }, { normalize, virtualFs }, { NodeJsSyncHost }] = await Promise.all([
    import("@angular-devkit/schematics"),
    import("@angular-devkit/core"),
    import("@angular-devkit/core/node"),
  ]);
  const host = new virtualFs.ScopedHost(new NodeJsSyncHost(), normalize(root));
  const tree = new HostTree(host);

  // HostTree lists an overwrite with the disk's own content as a change: it is dropped here.
  const changed = (): Action[] =>
    tree.actions.filter(
      (action) =>
        action.kind !== "o" || onDisk(root, action.path.slice(1))?.equals(action.content) !== true,
    );

  return {
    read: (path) => tree.read(path)?.toString("utf8") ?? null,
    write(path, content) {
      if (tree.exists(path)) tree.overwrite(path, content);
      else tree.create(path, content);
    },
    delete(path) {
      if (tree.exists(path)) tree.delete(path);
    },
    listChanges: () =>
      changed().flatMap((action) =>
        action.kind === "r" ? [] : [{ kind: KINDS[action.kind], path: action.path.slice(1) }],
      ),
    async flush() {
      // HostTree has no `apply`: the kept actions are replayed on a fresh tree over the same disk.
      const out = new HostTree(host);
      for (const action of changed())
        if (action.kind === "c") out.create(action.path, action.content);
        else if (action.kind === "o") out.overwrite(action.path, action.content);
        else if (action.kind === "d") out.delete(action.path);
      await new Promise<void>((resolve, reject) => {
        new HostSink(host).commit(out).subscribe({ error: reject, complete: resolve });
      });
    },
  };
}
