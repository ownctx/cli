---
targets: ["*"]
description: "vite-plus 1: its version-matched guidance, and Vite Task pitfalls in this repository"
globs: ["vite.config.ts", "config/**", "scripts/**"]
---

<!-- vite-plus, 1.11, 2026-12-22 -->

# vite-plus 1

- Read `node_modules/vite-plus/AGENTS.template.md`, `node_modules/vite-plus/docs/`, and
  `node_modules/vite-plus/rules/` before using an API of vite-plus: they match the installed version
  (`vite-plus@1.11.1` does not ship `AGENTS.md`).
- Keep a Vite Task task and a package script on different names — they share one namespace, and a `docs`
  script beside the `docs` task stopped the whole task graph from loading.
- Use `vp check` (Oxfmt + Oxlint + type-check) as the standalone static task, `vp pack` for the CLI
  bundle (auto-tracked so `vp run pack` restores `dist/` on cache hit), and prefix every atomic `run.tasks`
  command with `OWNCTX_NODE=${process.version}` so bare `vp run <task>` and `scripts/gate.ts` share cache
  keys without external env vars while still invalidating on Node version changes.
- List `cache.input` and set `output: []` on a step that spawns many processes, runs a cached `vp run`
  itself, or runs TypeScript 7's native `tsc` — automatic file tracking wrote a 4.3 GB `.shm` file into
  `/tmp`, broke the nested `vp run`, and could not record `tsc`, so the step never replayed.
- Check explicit `cache.input` lists against what the step's tests read (e.g. `package.json` `files` for
  the packed tarball) — a missing glob replays a stale pass.
- List `TMPDIR` in each atomic task's `cache.untrackedEnv` — Vite Task passes `TMP` and `TEMP` but not
  `TMPDIR`, so git, Rust, and shell tools in a step wrote to the system `/tmp` whatever the caller set.

<!-- remove when: vite-plus leaves package.json. -->
