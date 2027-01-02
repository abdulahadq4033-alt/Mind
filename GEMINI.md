# Antigravity-specific guidance

Shared rules are in [AGENTS.md](AGENTS.md). Follow them; nothing here overrides them.

- Verify this file and AGENTS.md appear in the agent panel under Customizations > Rules. If not, tell the user.
- Do not run parallel agents on the same branch or task.
- Do not keep project decisions only in Antigravity artifacts, memory or chat. Write them into the repository so OpenCode can see them.
- Before stopping or when usage is running low, update [tasks/HANDOFF.md](tasks/HANDOFF.md).

## Mandatory GitHub Workflow

Mind uses a private GitHub repository as its permanent source-control repository.

**Every completed development task MUST be committed and pushed to the configured GitHub remote.**

Required workflow:

1. Inspect `git status` before starting work.
2. Never overwrite or discard unrelated user changes.
3. Complete the assigned task.
4. Run relevant tests, checks, and verification.
5. Inspect the complete Git diff.
6. Check for secrets, credentials, `.env` files, generated files, and unintended changes.
7. Stage only files related to the current task.
8. Create a descriptive Conventional Commit.
9. Push the commit to the configured remote and current working branch.
10. Verify that the push succeeded.
11. Update `tasks/HANDOFF.md` with the task result, commit hash, verification status, and next task.

Rules:

- Never force-push.
- Never rewrite published Git history.
- Never commit secrets or credentials.
- Never silently overwrite remote changes.
- Never stage all files blindly using `git add .`.
- Do not push incomplete or unverified work as a completed task.
- If authentication, merge conflicts, branch protection, or push failures require intervention, stop and report the exact issue.
- Do not claim a push succeeded until Git confirms it.

A task is not considered fully completed until its changes have been committed and successfully pushed, unless an explicit blocker prevents it.