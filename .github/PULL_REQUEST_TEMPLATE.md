## Summary
Describe what changed and why.

## Pre-Merge Verification Checklist
- [ ] Audited any new plan/spec under `docs/specs/` against `PROJECT_AUDIT_RULES.md` (Rule 11)
- [ ] `npm run audit:static` passed (zero OS native controls, zero `title=`, zero duplicate buttons, Rule 9 docs sync)
- [ ] `npm run audit:deep` passed (63+ automated tests, 7 hard-gates, perf audit, 3-round soak, E2E)
- [ ] Updated `docs/` pages and `CHANGELOG.md` if user-facing behavior or limits changed
