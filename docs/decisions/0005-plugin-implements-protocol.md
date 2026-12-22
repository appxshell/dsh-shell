# 0005 The dsh plugin implements the DSH protocol

2026-12-22. Accepted. Changes the server's role in [0002](0002-app-and-server.md).

## Context

The first design had the server translate dsh's sessions and events into the DSH protocol. Testing the published dsh
0.3.0-rc.4 showed that a third-party plugin's Remote methods can be called from outside with dsh web's own envelope
and authentication.

## Decision

Our dsh plugin implements most of the DSH protocol as its Remote methods: rooms, tasks, decisions, deliverables,
memory, schedules and the roster. The server signs in to dsh, carries calls and the event stream onto link, resumes
devices' streams, sends files in chunks and sends notifications. It still runs no agents and stores no business data.

## Why

The product's logic sits in one place, next to the agents and upstream events it depends on, and the server stays a
thin, generic relay.

## Turned down

- The server translating dsh events: puts product logic in two places and makes the server follow every upstream
  change.
