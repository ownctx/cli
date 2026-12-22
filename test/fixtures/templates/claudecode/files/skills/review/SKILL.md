---
name: review
description: Reviews the diff against the rules.
argument-hint: "[path]"
allowed-tools: Read, Grep
hooks:
  PostToolUse:
    - matcher: Edit
      hooks:
        - type: command
          command: npm run lint
---
# Review

Run `check.sh`, then read the diff.
