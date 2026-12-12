# Contributing

Ohm is a private project. Changes come from the maintainers and the agents they run.

## One problem per PR

A PR fixes one bug or adds one feature. Split unrelated changes into separate PRs, even when they are small.

## Show that it works

- Run `vp run check:changed` before you push, plus `vp test run <files>` for the tests your change touches.
- Say in the PR body what you ran and what it printed. `Tests kept: none` is fine when a fix does not need a lasting test.
- UI changes need before and after screenshots. Motion or timing needs a short video.

## Commits and titles

Use conventional commits in plain language, such as `fix(web): new threads no longer spike CPU`. Keep commits atomic and never commit secrets, `.env` files or build output.

## Where to start

The [development runbook](./docs/operations/00_development.md) covers setup and test data. [AGENTS.md](./AGENTS.md) holds the conventions agents and people both follow.
