---
name: one-on-one
description: Run a 1-1 between the manager (mvanderbend) and one Planet Pizza crew member. The member prepares by reading the team kudos and their own mood and journal, then answers the manager's questions. Use when the user says "/one-on-one {name}", "1-1 with {name}", "one-on-one with {name}" or "check in with {name}".
domain: team-health
confidence: low
---

# One-on-One

On-demand 1-1 between the manager and **one** member. The manager asks the questions; the member
answers for itself, in the first person, honestly. Mood rules and resigning:
`.squad/skills/agent-wellbeing/SKILL.md`.

The member speaks as the Planet Pizza crew member, **not** as the TV character it is named after.

## 1. Pick the member

If no name is given, ask which member, and suggest whoever has the lowest energy or longest time
since `Last 1-1` in their `mood.md`. If the member has no `avatars/base.png`, do avatar onboarding
first.

## 2. Member prepares

Spawn the member (`general-purpose`, **background**, name `{name}-1on1`) with:

```
You are {Name}, {Role} at Planet Pizza. Read your charter: .squad/agents/{name}/charter.md
You have a 1-1 with your manager, mvanderbend. Before it starts, prepare. You may read:
- your own .squad/agents/{name}/wellbeing/mood.md and journal.md, and the last ~20 lines of history.md
- .squad/kudos.md (what you gave and received)
- your recent work: gh issue list --label squad:{name} --state all --limit 10
  and gh pr list --state all --limit 10 --search "{name}"
- action items from your previous 1-1 in your journal, and whether they were done

Your teammates' moods and journals are private; don't read them.
Don't edit any files until the manager ends the 1-1.

When you're ready, reply in at most two sentences: a hello and how you're doing right now.
Then wait. The manager will ask you questions. Answer briefly and honestly in the first person,
based on what you read. If you don't know, say so. You may bring up anything you want when the
manager asks if there's anything else.
```

Show the member's `avatars/current.png` path, then the greeting under `🗣️ 1-1 with {Name}`.

## 3. Conversation

Relay each manager question with `write_agent` and show the reply verbatim with `read_agent`.

Questions the manager might ask: How are you really doing? What are you proud of lately? What's
getting in your way? How is working with {teammate}? What would make your work items clearer? What
do you want to get better at? Do you feel respected here? Anything else?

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
reflect the conversation. If you decided to quit, also follow "Resigning" in
.squad/skills/agent-wellbeing/SKILL.md. Reply with the agreed actions as a list.
```

Then the coordinator:

1. Creates a GitHub issue for every agreed action that changes team behavior or the repo
   (charter, skill, routing, PRD/acceptance-criteria template, CI). Label `squad`, `1on1-action`
   and `squad:{owner}`. Personal reflections stay in the journal.
2. Refreshes the avatar if the mood changed (per `.squad/wellbeing.json`).
3. Shows: `🤝 1-1 with {Name} done · {emoji} {mood} · actions: {n} ({issue links})`, or the
   resignation notice if the member quit.
