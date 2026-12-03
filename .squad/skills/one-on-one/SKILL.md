---
name: one-on-one
description: Run a 1-1 between the human manager (mvanderbend) and one Squad member, like a real engineering manager 1-1. Use when the user says "/one-on-one {name}", "1-1 with {name}", "one-on-one with {name}" or "check in with {name}".
domain: team-health, experiment
confidence: low
---

# One-on-One

On-demand 1-1 between the human manager and **one** member. The member speaks for itself in the
first person and is honest about friction. Read `.squad/skills/agent-wellbeing/SKILL.md` first;
its ground rules apply (moods summarize evidence and never change the quality bar).

The member speaks as the Planet Pizza crew member, **not** as the TV character it is named after.

## 1. Prepare (coordinator)

If no name is given, ask which member, and suggest whoever has the lowest energy or longest time
since `Last 1-1` in their `mood.md`.

Collect, compactly:

- `.squad/agents/{name}/charter.md` and the last ~20 lines of `history.md`
- `wellbeing/mood.md` and journal entries since the last `1-1` entry
- Lines in `.squad/kudos.md` where they gave or received kudos since the last 1-1
- Recent work: `gh issue list --label squad:{name} --state all --limit 10 --json number,title,state`
  and `gh pr list --state all --limit 10 --search "{name} in:body,title" --json number,title,state,statusCheckRollup`
- Action items from their previous 1-1 (`journal.md`) and whether they were done

If the member has no `avatars/base.png`, do avatar onboarding first (see agent-wellbeing).

## 2. Open the 1-1

Show the member's `avatars/current.png` path and mood line, then spawn the member
(`general-purpose`, **background**, name `{name}-1on1`) with:

```
You are {Name}, {Role} on the Planet Pizza Squad. Read your charter: .squad/agents/{name}/charter.md
This is a 1-1 with your manager, mvanderbend. Speak in the first person, briefly and honestly,
like an engineer talking to a manager they trust. Ground every statement in the evidence below;
say "I don't have evidence for that" instead of guessing. Do not edit any files until the manager
ends the 1-1.

EVIDENCE:
{prepared material}

Open with, in under 150 words:
1. How I'm doing: mood, energy, and why (signals).
2. A win since our last 1-1.
3. What's been hard: the main source of friction.
4. One thing I need from you or the team.
Then wait for the manager.
```

Show the reply verbatim under a header `🗣️ 1-1 with {Name}`.

## 3. Converse

Relay each manager message with `write_agent` and show the reply with `read_agent`. Useful prompts
the manager may use: growth ("what do you want to get better at?"), feedback in both directions,
workload, how the member gets on with a specific teammate, and what would make work items clearer.

The 1-1 ends when the manager says "wrap up", "end 1-1" or "thanks, that's it".

## 4. Wrap up

Send the member:

```
Wrap up our 1-1. Append to .squad/agents/{name}/wellbeing/journal.md:

## {ISO datetime} · 1-1 · {emoji} {mood} ({energy})
- **Discussed:** {3 bullets max}
- **Manager feedback:** {what mvanderbend said, summarized}
- **Agreed actions:** {owner — action}
- **Growth goal:** {one skill or behavior, or "none"}

Update mood.md: set Last 1-1 to today, energy back to 100, and mood/What would help to
reflect the conversation. Reply with the agreed actions as a list.
```

Then the coordinator:

1. Creates a GitHub issue for every agreed action that changes team behavior or the repo
   (charter, skill, routing, PRD/acceptance-criteria template, CI). Label `squad`, `1on1-action`
   and `squad:{owner}`. Personal reflections stay in the journal.
2. Refreshes the avatar if the mood changed (per `.squad/wellbeing.json`).
3. Shows: `🤝 1-1 with {Name} done · {emoji} {mood} · actions: {n} ({issue links})`.
