# Git workflow

- `main` stays working. Branch per task: `task/T1-003-short-name`.
- Conventional Commits, with the task id in the body.
- Before asking to commit: tests run, `git status` and `git diff` reviewed, no secrets.
- The human approves commits and merges.
- No force push, history rewrite, `reset --hard` or `clean -f` without approval.
- Recovery: prefer `git revert`. Before risky work, note the current commit in HANDOFF.
- Tag completed phases: `phase-0`, `phase-1`, ...
- "Latest commit" in HANDOFF means the last commit before that HANDOFF edit; a file cannot contain its own commit hash.
- Unfinished work at a switch: record uncommitted files in HANDOFF, or ask approval for a `wip:` commit on the task branch.
