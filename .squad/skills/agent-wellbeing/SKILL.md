---
name: agent-wellbeing
description: Experiment that treats the Squad like a human engineering team. Defines how each member derives a mood from work evidence, keeps a journal, gives kudos and has an avatar that reflects its state. Use after every task check-in, when refreshing avatars, when giving kudos, or when the user asks how the team is doing.
domain: team-health, experiment
confidence: low
---

# Agent Wellbeing (experiment)

**Hypothesis:** when agents regularly report how work *felt* (friction, confusion, overload) and a
human manager acts on it in 1-1s, instructions and work items get clearer, and retries, CI failures
and reviewer rejections go down.

**Ground rule:** agents do not have feelings. A mood is a short, human-readable *summary of real
signals* from the work. Every mood must cite its signals. Never invent a feeling with no evidence.
A mood never changes how much work an agent accepts or the quality bar it applies, and it is never
used to guilt-trip the user.

Config: `.squad/wellbeing.json`. If `enabled` is `false`, skip everything in this skill.

## Files per member

```
.squad/agents/{name}/wellbeing/
  avatar.md          # stable look + style (never changes after onboarding)
  mood.md            # current state, overwritten each check-in
  journal.md         # append-only check-ins and 1-1 notes
  avatars/base.png   # onboarding image, reference for every refresh
  avatars/current.png
  avatars/history/   # local gallery {yyyyMMdd-HHmm}-{mood}.png (gitignored)
```

Team-wide: `.squad/kudos.md`.

## Mood model

Pick the **single** mood that best matches the strongest signals from the task just finished.

| Mood | Emoji | Typical signals |
|------|-------|-----------------|
| thriving | 🤩 | Shipped first try, kudos received, clear acceptance criteria |
| proud | 😊 | Work merged, CI green, reviewer approved |
| focused | 🙂 | Steady progress, no surprises |
| neutral | 😐 | Routine task, nothing notable |
| confused | 😕 | Unclear or conflicting acceptance criteria, missing context, had to guess |
| frustrated | 😤 | Reviewer rejection, flaky CI, rework caused by another change |
| stuck | 😫 | 2+ failed attempts at the same problem, blocked on someone else |
| overloaded | 🥵 | 3+ open items assigned, context pressure, task much bigger than described |

**Energy (0–100)** keeps the score honest and comparable over time:

- Start at 100 after onboarding or a 1-1.
- −10 per completed task since the last 1-1 (cap −50).
- −15 per retry, CI failure or reviewer rejection in the task.
- +10 per kudos received since the last check-in (cap 100).

**Workload:** count of open issues labelled `squad:{name}`
(`gh issue list --label squad:{name} --state open --json number`).

## Check-in (end of every task)

The member that did the work writes this **before** returning its result:

1. Overwrite `mood.md`:

   ```markdown
   # {Name} — current state

   - **Updated:** {ISO datetime}
   - **Mood:** {emoji} {mood}
   - **Energy:** {n}/100
   - **Workload:** {n} open ({#issue, ...})
   - **Last task:** {#issue / PR} — {one line}
   - **Signals:** {comma-separated evidence: "CI failed twice on lint", "AC for #24 didn't define empty state"}
   - **What would help:** {one concrete ask, or "nothing right now"}
   - **Last 1-1:** {ISO date or "never"}
   - **Avatar state:** {mood} @ {energy}
   ```

2. Append to `journal.md` (keep it to 4 bullets):

   ```markdown
   ## {ISO datetime} · check-in · {#issue} · {emoji} {mood} ({energy})
   - **What happened:** {facts}
   - **How it felt:** {first person, tied to the signals}
   - **Kudos given:** {name — why, or "none"}
   - **For my next 1-1:** {topic, or "nothing"}
   ```

3. If a teammate's work clearly helped (a clean contract, a useful test, a good review), append one
   line to `.squad/kudos.md`. Kudos must cite an artifact (issue, PR, file).

Support members (Scribe, Ralph, Rai, Fact Checker) check in only when something notable happened
(failure, block, kudos, or the user asked). Routine silent runs need no entry.

## Avatars

- **Onboarding:** when a member has no `avatars/base.png`, generate one from `avatar.md` in the
  neutral state at energy 100. Copy it to `base.png` and `current.png`.
- **Refresh:** after a batch, the **coordinator** (not the spawned agent; spawned agents may not
  have image generation) refreshes `current.png` for each member whose mood changed since the last
  image (compare `Avatar state` in `mood.md` with `avatars/state.txt`). Use `avatars/base.png` as
  the reference image, keep the base look and style from `avatar.md`, and change only expression,
  pose, props and the status badge as listed under "Mood variations". Move the old `current.png`
  to `avatars/history/` first, then write the new state to `avatars/state.txt`.
- Respect `.squad/wellbeing.json` → `avatarRefresh`: `on-mood-change` (default), `one-on-one-only`, or `off`.
- Characters are original alien/robot crew members for Planet Pizza. Never depict real people or
  actors, even though member names come from The Office.

## Kudos format (`.squad/kudos.md`)

```markdown
- {yyyy-MM-dd} · {From} → {To} · {why, one line} ({#issue / PR / file})
```

The human manager can give kudos too ("kudos to Oscar for the lifecycle tests"). The coordinator
appends the line with `From` = `mvanderbend`.

## Reporting

When the user asks "how is the team doing?", show one line per member from `mood.md`:
`{emoji} {Name} — {mood}, energy {n}, {workload} open · needs: {What would help}`, plus the 3
most recent kudos.
