# Ceremonies

> Team meetings that happen before or after work. Each squad configures their own.

## Design Review

| Field | Value |
|-------|-------|
| **Trigger** | auto |
| **When** | before |
| **Condition** | multi-agent task involving 2+ agents modifying shared systems |
| **Facilitator** | Jim |
| **Participants** | all-relevant |
| **Time budget** | focused |
| **Enabled** | ✅ yes |

**Agenda:**
1. Review the task and requirements
2. Agree on interfaces and contracts between components
3. Identify risks and edge cases
4. Assign action items

---

## Retrospective

| Field | Value |
|-------|-------|
| **Trigger** | auto |
| **When** | after |
| **Condition** | build failure, test failure, or reviewer rejection |
| **Facilitator** | Jim |
| **Participants** | all-involved |
| **Time budget** | focused |
| **Enabled** | ✅ yes |

**Agenda:**
1. What happened? (facts only)
2. Root cause analysis
3. What should change?
4. Action items for next iteration


---

## Retrospective with Enforcement

| Field | Value |
|-------|-------|
| **Trigger** | auto |
| **When** | weekly |
| **Condition** | No *retrospective* log in .squad/log/ within the last 7 days |
| **Facilitator** | Jim |
| **Participants** | all |
| **Time budget** | focused |
| **Enabled** | yes |
| **Enforcement skill** | retro-enforcement |

**Agenda:**
1. What shipped this week? (closed issues, merged PRs)
2. What did not ship? (open issues, blockers)
3. Root cause on any failures
4. Action items -- each MUST become a GitHub Issue labeled retro-action

**Coordinator integration:**
At round start, call Test-RetroOverdue (see skill retro-enforcement). If overdue, run this ceremony before the work queue.

**Why GitHub Issues, not markdown:**
Production data: 0% completion across 6 retros using markdown checklists, 100% after switching to GitHub Issues.

---

## Team Health Retro

| Field | Value |
|-------|-------|
| **Trigger** | auto |
| **When** | after |
| **Condition** | 2+ members' `wellbeing/mood.md` show 😕 confused, 😤 frustrated, 😫 stuck or 🥵 overloaded, or the user asks for a "team health retro" |
| **Facilitator** | Jim |
| **Participants** | all |
| **Time budget** | focused |
| **Enabled** | ✅ yes |
| **Skill** | agent-wellbeing |

**Agenda:**
1. Mood board: one line per member from `mood.md` (mood, energy, workload, what would help)
2. Trends: recurring friction across journals since the last team health retro
3. Kudos round: read new lines from `.squad/kudos.md`; Jim may hand out kudos for work that stood out
4. Open 1-1 actions (`1on1-action` issues): done, stuck or dropped?
5. Action items: each MUST become a GitHub issue labelled `squad`, `retro-action` and `squad:{owner}`


---

## Feature Wrap-up

| Field | Value |
|-------|-------|
| **Trigger** | auto |
| **When** | after |
| **Condition** | a PRD issue (label `prd`) or feature is closed and all its work-item PRs are merged, or the user asks for a "feature wrap-up" |
| **Facilitator** | Jim |
| **Participants** | specialists: Jim, Pam, Dwight, Oscar |
| **Time budget** | focused |
| **Enabled** | ✅ yes |
| **Skill** | agent-wellbeing |

**Agenda:**
1. Jim lists the feature's PRs and their authors (from the PRD's work items).
2. Kudos: Jim reviews the merged work and gives kudos in `.squad/kudos.md` to the specialists who deserve it. Kudos aren't automatic or for everyone.
3. Peer review and journals: every specialist reads (reviews) each feature PR it didn't author, without posting comments, then writes a wrap-up check-in (mood plus journal) with its review thoughts and the kudos it received. Specialists can run in parallel.
4. Avatars: for each specialist whose `mood.md` `Avatar state` differs from `wellbeing/avatars/state.txt`, the coordinator refreshes the avatar with image generation as described under "Avatars" in the skill (`base.png` as reference). If image generation isn't available, list those members in the wrap-up summary instead.
5. Persist: the coordinator commits the changed `wellbeing/mood.md`, `wellbeing/journal.md`, `wellbeing/avatars/current.png`, `wellbeing/avatars/state.txt` and `.squad/kudos.md` files on branch `squad/{prd}-wrap-up`, opens a PR and enables auto-merge (`gh pr merge {n} --auto --squash --delete-branch`).
