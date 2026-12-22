# Living specs

What the system does now, one folder per capability: `<capability>/spec.md`, its requirements in
SHALL form, each with WHEN/THEN scenarios.

- A change does not edit these files directly during planning. Its `spec.md` holds a delta (ADDED, MODIFIED,
  and REMOVED requirements), synced here before final review (and bug fixes that change documented behavior
  update the touched spec directly).
- The format, sync, and audit steps are in the `oc-specs` skill.

List the capabilities and their requirements:

```sh
ls specs/
grep -rn "^### Requirement:" specs/
```
