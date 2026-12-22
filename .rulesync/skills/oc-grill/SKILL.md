---
name: "oc-grill"
description: >-
  Establishes the facts of a change, then asks the developer only the decisions: maps the code and checks
  the docs and the web, through the explorer and the researcher when the lookup is large, searches the
  archive, then asks what the facts and the standing rules leave open as closed questions, batched unless
  an answer reshapes another, the recommended option first, and records each answer with its reason in the change's decision log. Use inside /oc-plan for a change, or on its own before a spec: "grill me", "interview me on
  this", "what needs deciding?", "what do you need to know?", "ask me the questions".
targets: ["*"]
---

# oc-grill

Use this skill when a change has open decisions, before its spec is written. The developer's attention
goes to decisions only: every fact is resolved first, by an agent or by reading.

Agents: `oc-explorer` (the code) and `oc-researcher` (the docs and the web).

It works in a change folder `changes/<YYYY-MM-DD>-<slug>/`; without one, open it as
[oc-plan](../oc-plan/SKILL.md#2-open-the-change) says.

## 1. Facts first

- Map the area the change touches: the entry points, the pattern in place, the blast radius with
  `file:line`, the places that must change together. Spawn `oc-explorer` (`faster · medium`) when the
  area spans more files than you can name after one search; otherwise read it yourself, and write
  `research/code-map.md` the same way.
- Check each concept the change depends on that the project does not use yet, or uses at another
  version: a library at its installed version, a protocol, an approach. When checking yourself, start from the
  installed major's official docs and delegate to `oc-researcher` (`faster · medium`) as soon as a
  concept needs more than a docs page or two or cross-version verification; record findings cited in
  `research/<concept>.md` (one file per concept, unverified claims flagged). State a direction you send it,
  or the developer's idea, as a hypothesis for it to support or not.
- Read [archive.md § Search](../oc-ship/archive.md#search) and search earlier changes on the area
  only when prior decisions or attempts would materially inform the design; record any relevant hits in
  `research/code-map.md`.

Read [briefs.md](briefs.md) before spawning any agent, spawn both at once when neither needs the other's
answer, and read [templates.md](../oc-plan/templates.md#models-and-effort) to pass each spawn's
model and effort where the tool supports them:

- Claude Code: pass `model` (an alias) and `effort` in the spawn call; the model passed wins over the agent file's.
- Codex CLI: name the agent, the model `<id>`, and the reasoning effort `<level>` in the instruction; the agent file's `model` and `model_reasoning_effort` win over those named at spawn, so a task's model applies only where the file sets none.
- Antigravity CLI: pass the matching `<Model> (<Effort>)` option from `invoke_subagent`'s `Model` enum resolved from `plan.md`'s `Models:` header (defaulting to `stronger = Gemini Neon` and `faster = Gemini Helium`: `Gemini Neon (High)` for `stronger · high`, `Gemini Neon (Medium)` for `stronger · medium`, `Gemini Helium (High)` for `faster · high`, `Gemini Helium (Medium)` for `faster · medium`). If those enum options are unavailable, fall back to `inherit` (when the lead runs on a stronger model, else `pro`) for `stronger`, `flash` for `faster`, or `flash_lite` for trivial high-volume scans. Message an idle subagent on the same model via `send_message` to keep context and prompt cache warm.

## 2. The question tree

List every decision the spec needs, then order them so that an answer which reshapes others comes
first. Each node is a decision, not a fact: "should a canceled order stay visible to its customer?" is
one; "does the cancel endpoint delete the row?" belongs to the code map. Prune a node whose answer
follows from an earlier one.

Synthesize internal surprises from `research/code-map.md` and external `OPTIONAL / NOT a requirement` `Gap`
leads from `research/*.md`: surface relevant leads as closed decision candidates (with a defer/skip option),
and never convert any `Gap` into a `spec.md` requirement without the developer's explicit `yes`.

Cover each area, or mark it not applicable: scope and non-goals; who acts and who sees; the main flow;
edge cases (empty, partial, concurrent, a dependency down — surfaced edge cases earn tests only when
explicitly accepted into `spec.md` scenarios); data kept or derived; interfaces and error cases; security;
non-functional limits; rollout and compatibility; how each goal is checked. Mark security not applicable
when the project defines no security boundary; do not invent security guarantees, defensive checks, or
blocking refusals no requirement or standing rule asks for.

## 3. Questions in batches

Settle without asking a decision a standing rule answers (the project, scoped, and library rules): apply it, and record it as a row marked `the lead · <that source>`.
Take from research, or from the developer's idea, only the parts the facts support, and never ask to
confirm the idea itself.

Ask the rest as closed questions, through the tool's question tool when it has one, otherwise as a
numbered list in the reply: each with its context inside it, the recommended option first with its
evidence. Ask the independent ones as one batch; a question whose answer can reshape or prune others goes
alone, first, and the rest wait for its answer.

- An answer that contradicts the research reopens that point once, with the evidence.
- A fact gap the answer uncovers pauses the questions for an agent round, not a guess.

## 4. Record

After each answer, write its row in `plan.md` § Decision log (question, answer, reason, evidence), in
English. A changed answer rewrites its row. These rows come before the spec and feed its scenarios, so
none names a scenario yet.

Stop when every area is clear or not applicable and no node is open; [oc-plan](../oc-plan/SKILL.md)
then writes the spec.
