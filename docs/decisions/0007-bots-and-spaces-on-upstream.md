# 0007 Bots are presets, spaces are Team-mode root sessions

2026-12-21. Accepted; space capabilities changed 2026-12-22.

## Context

The product needs roles people recognise (Bots) and group rooms for ongoing matters (spaces, first called channels).
Upstream has agent presets, subagents, Team mode with a shared task board, and root-only questions and approvals.

## Decision

A Bot is an upstream agent preset plus our roster entry and its memory; preset in code, Bot in the app. A space is a
Team-mode root session: its lead Bot is the root session's preset, members are subagents started from their presets
(the plugin dispatches the ones you add), and it has one main folder and any number of extra folders. Only the lead
Bot raises decisions and hands over deliverables in a space. A preset brings its own capabilities; a space can add MCP
servers and skills for its members and can only narrow their reach. Spaces talk only by messages the plugin carries.

## Why

Every part of a space maps to something upstream already runs, and upstream's own rule that only root sessions ask the
person is the rule we want.

## Turned down

- Our own rooms and workers beside upstream (as the earlier prototype built): duplicates Team and subagents.
- Presets as a ceiling that spaces only narrow: a space needs its own MCP servers and skills for its matter.
