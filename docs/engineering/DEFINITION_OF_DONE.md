# Definition of done

A task is done only when:
- [ ] Every acceptance criterion has evidence.
- [ ] New and existing tests pass; Ruff and Mypy pass (once set up). Documentation-only tasks check links and consistency instead.
- [ ] Migrations apply to an empty database and the previous one.
- [ ] Only allowed files changed.
- [ ] No unapproved dependency, contract or architecture change.
- [ ] Docs and HANDOFF updated.
- [ ] Diff reviewed by the human, who sets the status to `done`.

A phase is done when its exit gate passes, its tasks are done and the commit is tagged.
