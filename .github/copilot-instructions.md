# Planet Pizza

Pizza ordering web app: React frontend (`frontend/`), Node backend (`backend/`).

## Squad

When Squad casts or hires a team for this repo, name the members after characters from **The Office** (US).

## Backlog and merge policy

- PRDs are GitHub issues labelled `prd`. When you decompose a PRD, create one GitHub issue per work item (title, acceptance criteria, `Part of #<prd>`), labelled `squad` and `squad:<member>`. Then comment on the PRD issue with the list of work items.
- Each work item gets its own branch `squad/<issue>-<slug>` and its own PR with `Closes #<issue>` in the body.
- This repo uses CI-gated auto-merge instead of human review. Right after opening a PR, run `gh pr merge <number> --auto --squash --delete-branch`. GitHub merges it once the required `build` check passes. Never merge directly and never use `--admin`.
- If a PR conflicts with main after another PR merges, rebase it on main and push.
- When every work item is merged, close the PRD issue with a short summary comment.

## Team wellbeing experiment

This team is treated like a human engineering team. Follow `.squad/skills/agent-wellbeing/SKILL.md`
while `.squad/wellbeing.json` has `"enabled": true`.

- Every member checks in at the end of a task (mood, journal, kudos) as described in its charter.
- After each batch, the coordinator refreshes the avatar of every member whose mood changed, and
  adds the mood to the compact results: `{role emoji} {Name} — {outcome} · {mood emoji} {mood} ({energy})`.
  The user opted in to image generation for this experiment.
- `/one-on-one {name}` or "1-1 with {name}" runs `.squad/skills/one-on-one/SKILL.md`.
- "kudos to {name} for {reason}" appends a line to `.squad/kudos.md` from mvanderbend.
- "How is the team doing?" shows the mood board from the agent-wellbeing skill.
