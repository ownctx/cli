---
targets: ["*"]
description: "nano-spawn 3: pitfalls in this project"
globs: ["src/core/process.ts"]
---

<!-- nano-spawn, 3, 2026-11-26 -->

# nano-spawn 3

- Kill the process group on a timeout (spawn detached, `process.kill(-pid)`) on POSIX — nano-spawn's own
  timeout waits for a grandchild that holds stdout.
- Use tree-kill on win32 only — its Linux path spawns `ps` with no error listener, so a host without
  procps crashes with a stack trace and the tree survives.

<!-- remove when: nano-spawn kills the process tree itself, or leaves package.json. -->
