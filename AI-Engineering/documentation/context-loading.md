# Progressive Context Loading

1. Load `AGENTS.md` and `.github/copilot-instructions.md`.
2. Load `AI-Engineering/documentation/project-context.md`.
3. Classify the task and use `skill-routing.md` to shortlist the smallest relevant skill set.
4. Search exact symbols, API names, or test names; confirm the affected subsystem against the repository.
5. Read only relevant line ranges and direct dependencies.
6. Load the complete `SKILL.md` for each selected skill and only the referenced resources needed for the task.
7. Select an agent separately only when bounded specialist execution or independent verification adds value.
8. Expand context only when source evidence requires it.

Avoid automatically loading every skill, agent profile, README section, source module, or test file.
Skill descriptions support automatic discovery; a route table is guidance, not a requirement to load every listed skill. Avoid duplicate skill loads and do not claim automatic or slash-command invocation unless the current client confirms it.
Do not reread unchanged files in the same task context. Use a targeted diff after editing.
Exclude generated files, dependencies, caches, build outputs, and unrelated assets unless they are necessary to correctness or security.
