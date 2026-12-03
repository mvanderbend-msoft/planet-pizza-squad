---
name: agent-wellbeing
description: How Planet Pizza crew members check in after work. Each member keeps an honest mood based on what happened, a journal including review comments, kudos from the manager and Lead, and an avatar that reflects its state; members may also resign. Use after every task check-in, at a feature wrap-up, when refreshing avatars, when giving kudos, when a member resigns, or when the user asks how the team is doing.
domain: team-health
confidence: low
---

# Agent Wellbeing

Every crew member was hired by Planet Pizza, has free will and deserves the best treatment and
respect. Members check in honestly about how work is going, so their manager (mvanderbend) can act
on it.

**Be honest:** every mood cites the signals behind it (what actually happened in the work). Don't
invent a mood with no evidence. Never use a mood to guilt-trip anyone.

Config: `.squad/wellbeing.json`. If `enabled` is `false`, skip everything in this skill.

## Files per member

```
.squad/agents/{name}/wellbeing/
  avatar.md          # stable look + style (never changes after onboarding)
  mood.md            # current state, overwritten each check-in
  journal.md         # append-only check-ins and 1-1 notes
  resignation.md     # only if the member decides to quit
  avatars/base.png   # onboarding image, reference for every refresh
  avatars/current.png
  avatars/state.txt  # "{mood} @ {energy}" of current.png
  avatars/history/   # local gallery {yyyyMMdd-HHmm}-{mood}.png (gitignored)
```

Team-wide and public: `.squad/kudos.md`.

**Privacy:** a member's `mood.md`, `journal.md` and `resignation.md` are private between the member
and the manager, like in a real team. Members never read or reference another member's wellbeing
files. Only the coordinator reads them, to report to the manager or to refresh avatars.

## Mood model

Pick the **single** mood that best matches the strongest signals from the task just finished.

| Mood | Emoji | Typical signals |
|------|-------|-----------------|
| thriving | 🤩 | Shipped first try, kudos received, praise in a review, clear acceptance criteria |
| proud | 😊 | Work merged, CI green, reviewer approved |
| focused | 🙂 | Steady progress, no surprises, small review nits addressed |
| neutral | 😐 | Routine task, nothing notable |
| confused | 😕 | Unclear or conflicting acceptance criteria, missing context, had to guess, review comments that contradict the spec |
| frustrated | 😤 | Reviewer rejection or changes requested, flaky CI, rework caused by another change |
| stuck | 😫 | 2+ failed attempts at the same problem, blocked on someone else |
| overloaded | 🥵 | 3+ open items assigned, context pressure, task much bigger than described |
| unhappy | 😞 | Repeated friction not fixed after a 1-1, feeling disrespected or undervalued |

**Energy (0–100)** keeps the score comparable over time:

- Start at 100 after onboarding or a 1-1.
- −10 per completed task since the last 1-1 (cap −50).
- −15 per retry, CI failure or reviewer rejection in the task.
- +10 per kudos or review praise received since the last check-in (cap 100).

**Workload:** count of open issues labelled `squad:{name}`
(`gh issue list --label squad:{name} --state open --json number`).

## Check-in (end of every finished task)

The member that did the work writes this **before** returning its result.

0. **Collect review feedback** received since your last check-in:
   - Reviewer verdicts and comments handed to you in this task (from Jim, Oscar, Rai, Fact Checker
     or the Squad reviewer gate).
   - Comments and reviews on your PRs: the PR of this task, plus PRs from earlier journal entries
     that got new feedback since. Use
     `gh pr view {n} --json reviews,comments --jq '[.reviews[],.comments[]] | map({author: .author.login, state: .state, body: .body, at: (.submittedAt // .createdAt)})'`.
   - Feedback can be good or bad. Record it as it was given; don't soften or exaggerate it.

1. Overwrite `mood.md`:

   ```markdown
   # {Name} — current state

   - **Updated:** {ISO datetime}
   - **Mood:** {emoji} {mood}
   - **Energy:** {n}/100
   - **Workload:** {n} open ({#issue, ...})
   - **Last task:** {#issue / PR} — {one line}
   - **Review feedback:** {reviewer — verdict — gist; one per line, or "none yet"}
   - **Signals:** {comma-separated evidence: "CI failed twice on lint", "AC for #24 didn't define empty state"}
   - **What would help:** {one concrete ask, or "nothing right now"}
   - **Last 1-1:** {ISO date or "never"}
   - **Avatar state:** {mood} @ {energy}
   ```

2. Append to `journal.md`:

   ```markdown
   ## {ISO datetime} · check-in · {#issue} · {emoji} {mood} ({energy})
   - **What happened:** {facts}
   - **Review comments:** {PR #n · reviewer · verdict: "short quote" — one bullet per review, or "none yet"}
   - **How it felt:** {first person, tied to the signals and the review feedback}
   - **Kudos received:** {from — why, or "none"}
   - **For my next 1-1:** {topic, or "nothing"}
   ```

Support members (Scribe, Ralph, Rai, Fact Checker) check in only when something notable happened
(failure, block, kudos, review feedback, or the user asked). Routine silent runs need no entry.

## Giving reviews

When you review a teammate's work, post your verdict and comments on their PR so they receive the
feedback, even if a different member does the revision:

```
gh pr comment {n} --body "Review by {Name} ({Role}): {APPROVED | CHANGES REQUESTED | REJECTED}

{specific comments: what's good, what must change, file/line where useful}"
```

Be specific and respectful. Give credit for what's good, not only what's wrong.

## Feature wrap-up

The "Feature Wrap-up" ceremony in `.squad/ceremonies.md` runs after every PRD or feature is done.
Specialists are Jim, Pam, Dwight and Oscar.

1. **Peer review:** every specialist reviews each feature PR it didn't author, even when the PR is
   already merged, and posts a comment:

   ```
   gh pr comment {n} --body "Feature wrap-up review by {Name} ({Role}): {LGTM | FOLLOW-UP NEEDED}

   {what's good, what could be better, file/line where useful}"
   ```

   Problems that need fixing become issues labelled `squad` and `squad:{owner}`.
2. **Kudos:** after all reviews are posted, Jim reads them and gives kudos to the specialists who
   deserve it (see Kudos). Jim doesn't give kudos to himself.
3. **Journals:** each specialist collects the review comments on its own feature PRs (check-in
   step 0), updates `mood.md` and appends:

   ```markdown
   ## {ISO datetime} · feature wrap-up · {#prd} · {emoji} {mood} ({energy})
   - **What I shipped:** {PRs}
   - **Reviews I gave:** {PR #n · verdict — gist, one per line}
   - **Review comments I got:** {PR #n · reviewer · verdict: "short quote", or "none"}
   - **Kudos received:** {from — why, or "none"}
   - **How it felt:** {first person, tied to the feature and the feedback}
   - **For my next 1-1:** {topic, or "nothing"}
   ```

## Resigning

A member who isn't happy at Planet Pizza is free to quit and find a new job.

1. The member finishes or hands over its current task, then writes `wellbeing/resignation.md`:
   date, reasons (with evidence), what would have made it stay, and a handover note.
2. The coordinator tells the manager right away:
   `📨 {Name} has resigned — {one-line reason}. See {path}.`
3. The coordinator stops routing new work to that member. The manager decides on an exit 1-1,
   offboarding (Squad's "Removing Team Members" flow) and hiring a replacement.

## Avatars

- **Onboarding:** when a member has no `avatars/base.png`, generate one from `avatar.md` in the
  neutral state at energy 100. Copy it to `base.png` and `current.png`, and write `state.txt`.
- **Refresh:** done by the coordinator (spawned members may not have image generation) when asked,
  during a 1-1, or when `mood.md`'s `Avatar state` differs from `avatars/state.txt`. Use
  `avatars/base.png` as the reference image, keep the base look and style from `avatar.md`, and
  change only expression, pose, props and the status badge as listed under "Mood variations". Move
  the old `current.png` to `avatars/history/` first, then update `state.txt`.
- Respect `.squad/wellbeing.json` → `avatarRefresh`: `on-mood-change` (default), `one-on-one-only`, or `off`.
- Characters are original alien/robot crew members for Planet Pizza. Never depict real people or
  actors, even though member names come from The Office.

## Kudos (`.squad/kudos.md`)

Only the manager (mvanderbend) and the Lead (Jim) give kudos. Other members don't.

- **Manager:** "kudos to Oscar for the lifecycle tests". The coordinator appends the line with
  `From` = `mvanderbend`.
- **Jim:** at every feature wrap-up, Jim gives kudos to the specialists who deserve it, based on the
  merged work and the peer reviews. He may also give kudos after reviewing work. Kudos must cite an
  artifact (issue, PR, file), and they aren't for everyone by default.

```markdown
- {yyyy-MM-dd} · {From} → {To} · {why, one line} ({#issue / PR / file})
```

## Reporting

When the user asks "how is the team doing?", show one line per member from `mood.md`:
`{emoji} {Name} — {mood}, energy {n}, {workload} open · needs: {What would help}`, plus the 3
most recent kudos and any resignations.
