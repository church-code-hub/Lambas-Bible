# AI Engineering Inventory

## Skills

The following 23 skills are installed under `.github/skills/`. Directory names are the routing identifiers; the corresponding `SKILL.md` is the authoritative workflow and capability description.

| Skill | Capability |
|---|---|
| `accessibility-i18n` | Accessibility, keyboard and screen-reader behavior, Arabic RTL, English LTR, and localization. |
| `advanced-html-css` | Responsive, accessible HTML/CSS structure and styling. |
| `agent-browser` | Website/Electron automation through its external CLI; requires that CLI to be installed. |
| `ai-efficiency` | AI task routing, context loading, delegation, and efficient handoffs. |
| `analytics-reporting` | Attendance analytics, charts, exports, and reporting workflows. |
| `api-engineering` | API contracts, validation, authorization, error handling, and compatibility. |
| `automated-testing` | Focused unit, integration, browser, API, PWA, and GAS testing. |
| `browser-qa` | Post-deploy browser QA, responsive/a11y checks, screenshots, and ship verdicts. |
| `cybersecurity` | OAuth, sessions, authorization, XSS, injection, storage, secrets, and Test Mode isolation. |
| `database-data-engineering` | Google Sheets schemas, migrations, validation, integrity, backup, and lifecycle. |
| `feature-workflow` | Repository-native implementation workflow and engineering handoffs. |
| `frontend-design` | Visual direction and distinctive UI design for new or reshaped interfaces. |
| `git-devops` | Branches, CI, releases, rollback, and deployment verification. |
| `google-apps-script` | Apps Script APIs, authorization, locks, properties, quotas, and errors. |
| `independent-code-review` | Independent, evidence-based review of changes and regressions. |
| `performance-engineering` | Frontend, PWA, network, rendering, memory, and GAS performance. |
| `pwa-offline` | Service workers, IndexedDB, offline-first sync, cache, and install behavior. |
| `qr-camera-integration` | Scanner camera UX while preserving QR generation and decoding compatibility. |
| `reliability-error-recovery` | Failure detection, retries, recovery, diagnostics, and data integrity. |
| `repository-architecture` | Project architecture, dependencies, contracts, and safe change boundaries. |
| `technical-documentation` | Accurate architecture, API, testing, development, and release documentation. |
| `uiux-product-design` | Product interaction, interface consistency, mobile UX, and accessibility. |
| `vanilla-javascript` | HTML/DOM state, events, classic scripts, and GAS frontend integration. |

Use the routing guide for combinations and exclusions: `skill-routing.md`. Similar scopes are intentional where workflows differ: `agent-browser` is explicit CLI-based website/Electron automation, while `browser-qa` is a defined staging/preview release QA procedure; `uiux-product-design` handles product journeys while `frontend-design` sets visual direction and `advanced-html-css`/`vanilla-javascript` implement it. `automated-testing` executes tests, whereas `independent-code-review` is read-only review.

`agent-browser` and `browser-qa` depend on browser tooling outside this repository; the `agent-browser` CLI is not installed in the current environment. Keep these skills available, but don't claim they were executable or invoke/install their external tools without a task need. The feature workflow is now eligible for automatic selection and explicit slash invocation, rather than manual-only.

## Discovery audit

- All 23 skill directories contain `SKILL.md`; each now has a non-empty description and a `name` matching its directory. The `frontend-design`, `browser-qa`, and `feature-workflow` skills were missing `name` fields and now have matching names.
- `feature-workflow` previously disabled model invocation. It is now eligible for automatic selection and explicitly user-invocable; its manual input placeholder was replaced with task-based instructions.
- Descriptions were reviewed for task triggers, capability, and stack fit. The browser skills now state their external-tool and staging/preview boundaries. No skill was deleted.
- The frontend design skill's referenced `LICENSE.txt` exists. Repository paths referenced by the skill instructions were checked; the agent-browser CLI instructions point to resources served by that external CLI, not bundled local scripts.
- `agent-browser` retains ecosystem-specific `hidden` and Bash `allowed-tools` metadata. Copilot's interpretation and slash visibility are client-dependent, and the Bash restriction does not match this Windows PowerShell environment; the skill remains retained but is not currently executable here.
- Distinct overlaps are intentional: API contracts vs. GAS runtime (`api-engineering` / `google-apps-script`), schema lifecycle (`database-data-engineering`), PWA behavior vs. recovery/performance (`pwa-offline` / `reliability-error-recovery` / `performance-engineering`), and test execution vs. read-only review (`automated-testing` / `independent-code-review`).

## Agents
- Orchestrator
- Builder
- Frontend Engineer
- UI/UX Designer
- Backend Engineer
- Database Engineer
- Security Engineer
- PWA Specialist
- Tester
- Reviewer
- Performance Engineer

## Workflows
- Repository Investigation
- Feature Planning
- Safe Implementation
- Independent Review
- Testing
- UI/UX Improvement
- Security Assessment
- Release Preparation

## Reusable templates
- Task report template
- Task handoff template
- Lightweight efficiency report template
