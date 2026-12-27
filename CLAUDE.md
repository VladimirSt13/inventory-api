# inventory-api

## Ticket workflow

- After implementing a ticket, stop. The ticket waits for my review.
- Mark a ticket done only when I say the review passed. Then, in this order:
  1. Commit all uncommitted changes of the ticket.
  2. In the ticket's Markdown file, set `Status: Done`.
  3. Commit this change.
  4. Push the commits.
- Commit messages: English, Conventional Commits. Include the ticket number and title, for example `feat: add user registration (01 Register)`.

## Agent skills

### Issue tracker

Issues live as local Markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary, recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
