# 0006 The DSH protocol follows A2A v1.0

2026-12-21. Accepted.

## Context

A Bot is an agent with a clear outer boundary, which is what A2A (Agent2Agent, v1.0 frozen in March 2026) describes:
Agent Cards, tasks with states, messages and artifacts in parts, contexts, streaming updates and push.

## Decision

Each Bot, each space (fronted by its lead Bot) and the SuperAgent has an Agent Card. Work between cards uses A2A's
tasks, messages, artifacts and task states; inside a card, members keep using upstream Team. The DSH protocol uses
A2A v1.0's types and state names (`lf.a2a.v1`) and adds DSH extensions for rooms, participants, deliverables,
decisions, memory, schedules and the roster. M0 adopts the data model only; a real A2A interface, and outside A2A
agents as Bots, come later. Deliverables are the artifacts handed to the person; a card's skills appear as specialties.

## Why

A published, governed model for tasks and their states instead of one of our own, and a direct path to outside agents
later.

## Turned down

- A protocol of our own names: more to design, and a translation layer when A2A arrives.
- A2A inside a space: one dsh already coordinates its members through Team.
