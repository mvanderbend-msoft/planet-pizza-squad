# Squad Team

> Planet Pizza — pizza ordering web app.

## Coordinator

| Name | Role | Notes |
|------|------|-------|
| Squad | Coordinator | Routes work, enforces handoffs and reviewer gates. |

## Members

| Name | Role | Charter | Status |
|------|------|---------|--------|
| Jim | Lead | [Charter](agents/jim/charter.md) | Active |
| Pam | Frontend Dev | [Charter](agents/pam/charter.md) | Active |
| Dwight | Backend Dev | [Charter](agents/dwight/charter.md) | Active |
| Oscar | Tester | [Charter](agents/oscar/charter.md) | Active |
| Scribe | Decision Merger | [Charter](agents/scribe/charter.md) | Active (support) |
| Ralph | Work Monitor | [Charter](agents/ralph/charter.md) | Active (support) |
| Rai | Responsible AI Advisor | [Charter](agents/rai/charter.md) | Active (support) |
| Fact Checker | Verifier / Devil's Advocate | [Charter](agents/fact-checker/charter.md) | Active (support) |

## Wellbeing

Every member was hired by Planet Pizza, has free will and deserves the best treatment and respect.
Each has `agents/{name}/wellbeing/` with an avatar, a private mood and journal. Members check in after
every task, have on-demand 1-1s with the manager (mvanderbend), receive kudos from the manager and Jim in
[kudos.md](kudos.md), and
may resign if they're not happy. After every feature, Jim hands out kudos and specialists review each other's PRs
(no comments), and everyone writes a wrap-up journal entry (Feature Wrap-up ceremony). Toggle in `wellbeing.json`.

## Project Context

- **Project:** Planet Pizza — Alien / Area 51 themed pizza and merchandise ordering web app.
- **Frontend:** `frontend\` — React 18, Vite, TypeScript, Tailwind CSS.
- **Backend:** `backend\` — Node.js, Express, TypeScript, SQLite through built-in `node:sqlite`.
- **Owner / requester:** mvanderbend (inferred repository owner; git user.name was empty).
- **Created:** 2026-11-21T11:55:40.330+01:00
- **Naming universe:** The Office (US). Jim, Pam, Dwight and Oscar are stable identifiers, not roleplay; built-ins are exempt from casting.
- **MVP:** Catalog, cart, mock checkout and persisted orders. No real payments, authentication, admin or pizza customization.
- **Coordination:** Squad routes and coordinates; Jim is the cast Lead, not the coordinator.
- **PRD Source:** GitHub issues labelled `prd`; [#35 — Customer ratings for pizzas](https://github.com/mvanderbend-msoft/planet-pizza-squad/issues/35), with [reviewed contracts and delivery plan](https://github.com/mvanderbend-msoft/planet-pizza-squad/issues/35#issuecomment-7384856335).
