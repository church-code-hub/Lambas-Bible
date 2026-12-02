# Skill Selection and Routing

## Required workflow

1. Understand the request and classify the actual work. Tasks may span multiple categories.
2. Use project context and repository inspection to confirm the affected subsystem; revise the shortlist when evidence changes it.
3. Select one primary skill when sufficient. Add a specialist only for work that needs its distinct expertise.
4. Read the full selected `SKILL.md` and only the supporting resources/scripts it references that are needed. Follow the workflow, restrictions, and verification guidance.
5. Choose an agent separately when bounded specialist execution, file ownership, or independent review adds value. A skill supplies expertise/workflow; an agent performs delegated work.
6. Report selected skills with reasons for non-trivial development tasks. Mention significant exclusions, unavailable/incompatible skills, and whether instructions were actually followed.

Skill directories under `.github/skills/<directory>/SKILL.md` are the source of truth. Frontmatter `name` and `description` support discovery; keep the name aligned with its directory and the description concrete about capabilities, activation cues, and relevant technologies. Do not load all skills to make a selection. Do not make ordinary specialist skills manual-only to improve automatic discovery; manual command visibility is controlled by supported `user-invocable` metadata and client behavior.

## Task routing guide

| Request pattern | Primary skill | Add only when required |
|---|---|---|
| Frontend HTML/CSS/Vanilla JavaScript change | `vanilla-javascript` | `advanced-html-css` for layout/styling; `accessibility-i18n` for keyboard, screen-reader, RTL/LTR, or localization requirements. |
| Dashboard or interface redesign | `uiux-product-design` | `frontend-design` for visual direction; `advanced-html-css` or `vanilla-javascript` for the implementation layer; `accessibility-i18n` for accessibility, RTL/LTR, or localization work. |
| Browser QA of a staging/preview release | `browser-qa` | Requires an available browser automation tool and a safe staging/preview URL. Use read-only journeys by default; never use production credentials or mutating flows. |
| Explicit website or Electron automation | `agent-browser` | Requires the `agent-browser` CLI to be installed; do not install it or interact with external targets unless requested. Prefer `browser-qa` for release verification. |
| Google Apps Script API issue | `api-engineering` | `google-apps-script` for GAS implementation; `reliability-error-recovery` when failure recovery is in scope; `automated-testing` for targeted regression tests. |
| Security review of a WhatsApp/API integration | `cybersecurity` | `api-engineering` for contracts and validation; `google-apps-script` if GAS is involved; `reliability-error-recovery` only for resilience requirements. First verify the integration and its actual communication path exist. |
| Google Sheets schema migration | `database-data-engineering` | `google-apps-script` for migration/server logic; `automated-testing` for migration and integrity checks; `cybersecurity` only if access or sensitive data handling changes. |
| PWA offline synchronization | `pwa-offline` | `reliability-error-recovery` for retry/recovery paths; `automated-testing` for sync behavior; `performance-engineering` only when measured performance is part of the task. |
| QR scanner UX improvement | `qr-camera-integration` | `vanilla-javascript`, `advanced-html-css`, or `accessibility-i18n` as implementation needs dictate. Preserve protected QR generation, encryption, decryption, tokens, and card compatibility. |
| Implement and test a new feature | `feature-workflow` | Select the one skill for the affected subsystem; add `automated-testing` for focused verification. Use `repository-architecture` only when architecture or dependencies are unclear. |
| Investigate a performance problem | `performance-engineering` | Add the skill for the subsystem where measurement locates the bottleneck; use `automated-testing` when behavior/regression tests are needed. |
| Test/debug an existing behavior | `automated-testing` | Select the affected subsystem skill after locating the failure; use `independent-code-review` only when independent review is justified by risk. |
| Review a change or assess security | `independent-code-review` or `cybersecurity`, respectively | Add the other only when the request separately needs that expertise; don't substitute review for test execution. |
| Analytics/reporting, documentation, or Git/release task | `analytics-reporting`, `technical-documentation`, or `git-devops`, respectively | Add UI or testing skills only when the requested work touches those areas; never deploy without explicit approval. |
| AI workflow, skill-routing, or context-efficiency changes | `ai-efficiency` | Add `technical-documentation` when updating repository guidance; do not load application subsystem skills unless the changes affect them. |

## Routing smoke cases

These expected routes test the guide, not every live client's private discovery heuristic:

1. **Redesign a dashboard component:** `uiux-product-design`; add `frontend-design` and focused implementation/accessibility skills if the request includes those changes. Do not load GAS, database, QR, or PWA skills without evidence.
2. **Fix a Google Apps Script API issue:** `api-engineering` + `google-apps-script`; add reliability/testing only for the affected failure or regression path.
3. **Improve WhatsApp integration security:** `cybersecurity` + `api-engineering`; add `google-apps-script` only if verified as the backend. Do not assume the integration exists.
4. **Migrate a Google Sheets schema:** `database-data-engineering`; add `google-apps-script` and focused testing for the migration path.
5. **Improve PWA offline synchronization:** `pwa-offline`; add reliability/testing where retries, recovery, or behavior verification are in scope.
6. **Fix QR scanning UX without changing QR generation:** `qr-camera-integration`; add UI/accessibility/frontend implementation skills as needed. Never route into QR crypto or generation changes.
7. **Implement and test a new feature:** `feature-workflow` + the affected subsystem skill; add `automated-testing` for the new behavior.
8. **Investigate a performance problem:** `performance-engineering` + only the subsystem skill indicated by measurements.

## Invocation and verification limits

Automatic selection is client/runtime behavior: repository checks can validate skill paths, frontmatter, descriptions, and route coverage, but cannot prove that every Copilot client will invoke a skill automatically. Manual slash-command availability is likewise client-dependent; inspect the skill's `user-invocable` metadata when supported and do not claim a command is available unless confirmed in the client. In this repository, `feature-workflow` explicitly sets `user-invocable: true`; `agent-browser` retains `hidden: true` and does not declare `user-invocable`, so its slash visibility is unresolved. Other skills rely on client defaults. A route smoke test should check both relevant skills selected and unrelated skills excluded, not just that one expected skill appears.

For code changes, execute only relevant safe tests and clearly distinguish tests, review, and environment-dependent checks. Documentation-only routing changes require static routing/discovery checks; they do not justify running the application test suite.
