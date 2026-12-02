# Project Instructions

## Stack
- HTML5, CSS3, Vanilla JavaScript frontend.
- Google Apps Script backend.
- Progressive Web App.
- Do not introduce a framework or dependency unless explicitly requested.

## Repository-first
Inspect the actual project before changing it. Do not assume sample folders, APIs, GAS functions, endpoints, or schemas exist. Preserve existing structure, naming, data models, and communication contracts. If these instructions conflict with verified project behavior, explain the discrepancy and follow the actual implementation.

## General
- Make the smallest safe change.
- Avoid unrelated refactoring and duplicated logic.
- Use semantic HTML, accessible controls, responsive CSS, and modular JavaScript.
- Handle loading, empty, success, and error states.
- Treat user-controlled content as untrusted; avoid unsafe DOM injection.
- Preserve existing behavior unless explicitly asked to change it.

## Google Apps Script
- Validate incoming data and authorize sensitive operations server-side.
- Never expose secrets or credentials in browser-delivered code.
- Preserve existing function signatures and request/response contracts unless a change is planned.
- Handle exceptions consistently.
- Consider quotas, execution limits, concurrency, and data integrity.
- Never use production data for destructive tests.

## Frontend/GAS integration
Identify the actual communication method before changing it, such as `google.script.run` or `fetch`. Handle malformed responses, authorization failures, network errors, and duplicate submissions. Do not report success before a successful response is received.

## PWA
Inspect the existing manifest and service worker before modifying them. Preserve installability and offline behavior. Consider cache versioning, stale assets, update activation, and sensitive-response caching.

## Verification
Use existing test commands first. Separate executed tests from static inspection and unexecuted recommendations. Use a separate GAS test deployment and test data where possible. Never claim unexecuted tests passed.

## Git and deployment
Do not discard unrelated changes. Do not commit, push, publish, deploy, or modify production data without explicit user approval.

## Final response
Report changes, files modified, tests actually executed and results, review findings, and remaining risks.

## Engineering workflow
- Inspect existing implementation before proposing or making changes.
- Define acceptance criteria, affected files, contracts, risks, and tests before implementation.
- Keep production and Test Mode isolated; never use production data or resources for tests.
- Never modify QR generation, encryption, decryption, token formats, or card compatibility unless separately authorized.
- Never commit, push, publish, or deploy without explicit approval.
- Have implementation independently reviewed and tested where available.
- Report implemented, tested, reviewed, and deployed work separately.

## Efficiency routing
- Load only the project context and relevant modules required by the task.
- Use exact-symbol search and targeted line ranges. Avoid full-file dumps, broad scans, and re-reading unchanged context.
- Small tasks: one focused implementation and one relevant verification.
- Medium tasks: concise plan, implementation, relevant tests, and diff review.
- Large/high-risk tasks: bounded investigation, staged implementation, targeted tests, and independent review.
- Delegate only when specialist expertise or independent review adds value. One implementation agent owns each file set.
- Choose the cheapest reliable model tier: automatic routing when available, or low-cost, economical, capable, and strong-reasoning tiers as complexity requires.
- Preserve task handoffs as concise facts, not full conversation history.

## Mandatory skill selection
- For each non-trivial task, classify the actual work and use `AI-Engineering/documentation/skill-routing.md` to choose the smallest relevant skill set from `.github/skills/`.
- Skill descriptions are discovery metadata, not a reason to load every skill. After selection, follow the complete `SKILL.md` instructions and only the resources they reference that are needed for the task; avoid duplicate loads.
- Refine the selection after repository inspection confirms the affected subsystem. Skills provide expertise/workflows; agents provide bounded execution or independent review and are not automatic skill substitutes.
- Keep ordinary specialist skills eligible for automatic discovery and manual invocation; use manual-only metadata only for an intentional restriction. Report slash-command availability only when confirmed from skill metadata and client behavior.
- For non-trivial development reports, briefly list selected skills and reasons, significant omissions, unavailable/incompatible skills, and whether selected instructions were followed.
