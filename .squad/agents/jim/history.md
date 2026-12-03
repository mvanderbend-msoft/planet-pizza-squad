# Project Context

- **Owner / requester:** mvanderbend (inferred repository owner; git user.name was empty).
- **Project:** Planet Pizza — Alien / Area 51 themed pizza and merchandise ordering web app.
- **Stack:** `frontend\`: React 18, Vite, TypeScript, Tailwind CSS. `backend\`: Node.js, Express, TypeScript, SQLite via `node:sqlite`.
- **Created:** 2026-11-21T11:55:40.330+01:00
- **Role:** Jim — Lead; scope, architecture, API/frontend contracts, technical review and unmatched-work triage.
- **Team:** Pam — Frontend Dev; Dwight — Backend Dev; Oscar — Tester. Squad is the separate coordinator.
- **Naming universe:** The Office (US); identifiers only, not roleplay.

## Learnings

- README documents catalog, cart, mock checkout and persisted orders; no real payments, auth/admin or pizza customization.
- README documents `/api` on port 3001 and the Vite frontend on port 5173; order prices are recomputed server-side.
- Bootstrap establishes team configuration only; it does not implement app features or start backlog work.
- 2026-12-03: Decomposed #27 after direct code/design review into #28 Dwight (persistent tags, legacy backfill, API), #29 Pam (badges and URL-synced AND filters), #30 Oscar (mounted behavioral contracts). Handoff contract: https://github.com/mvanderbend-msoft/planet-pizza-squad/issues/27#issuecomment-7383503723. Serial/shared-checkout only; dependency-ready is not concurrent scheduling. Current catalog supports vegetarian for Roswell/Little Green Veggie/Nebula, with no verified vegan/spicy recipes; do not infer missing ingredients or heat. Backfill must bypass seedIfEmpty's populated-database early return. Invalid dietary URLs show recovery rather than silently broaden results. #24 still needs the eventual actual-execution summary.
- 2026-12-03: Completed #24's planned half and verified it remains open: https://github.com/mvanderbend-msoft/planet-pizza-squad/issues/24#issuecomment-7383520073. Coordinator must add #27's actual serial/concurrent execution mode and deviations after delivery, then close #24 with planned + actual comment URLs. No code PR or actual-delivery claim for planning.
