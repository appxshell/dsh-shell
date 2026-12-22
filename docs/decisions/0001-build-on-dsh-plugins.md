# 0001 Build on dsh through its own extension points

2026-12-18. Accepted.

## Context

DSH Shell needs an agent runtime: sessions, models, tools, permissions, subagents, teams. DeepSeek Harness (dsh)
provides all of them and is pluggable, but is in developer preview and changes quickly. An earlier prototype
(aningdev/dsh-bot) built its own storage and Remote methods beside dsh and fell behind upstream.

## Decision

dsh is the only agent runtime. Users install it themselves, and DSH Shell follows the latest upstream release. We
never fork or patch it: product concepts (SuperAgent, Bot roster, spaces, tasks, decisions, deliverables, memory) are
added only through a dsh plugin of ours and upstream's existing plugins. Upstream concepts keep their meaning; a Bot is
an upstream agent preset underneath.

## Why

Upgrading stays a version bump. Capabilities upstream already has (subagent, team, goal, skill, schedule, `present`)
are used rather than rebuilt, and whatever we add lives in one place, next to the agents it drives.

## Turned down

- Forking dsh or copying its official interface: every upstream release becomes a merge.
- Our own agent runtime: rebuilds what dsh already provides.
