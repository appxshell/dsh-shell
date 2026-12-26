# 0012 Everything is a space

2026-12-26. Accepted. Changes the rooms and the conversation in [0005](0005-plugin-implements-protocol.md),
[0006](0006-protocol-follows-a2a.md), [0007](0007-bots-and-spaces-on-upstream.md) and [0008](0008-push-relay.md) into
spaces.

## Context

The model had two kinds of place: the conversation, where you talk with the SuperAgent, and spaces, each run by a lead
Bot. Both hold messages, tasks, deliverables and schedules, so a third word, room, stood for either in the design, the
protocol and the code. People had to be told why tasks are in a room when all they see are spaces.

## Decision

A space is the only kind of place. The private chat with the SuperAgent is the person's default Space: there from the
start, led by the SuperAgent, and not to be deleted. Rooms and the conversation are gone from the glossary, the protocol
and the code. A2A's `context_id` is the space's id, `default` for the default Space. Every space has a lead, which alone
raises decisions and hands over deliverables: the SuperAgent in the default Space, a lead Bot in every other.

What the default Space does stays what the conversation did: no members, no task board, no folders or report level, and
the SuperAgent's Agent Card for its own. The phone's Chat tab opens it.

## Why

One word for one idea, in the app and underneath. Rules that named both cases become one rule about a space's lead, and
one protocol message and one screen serve every space.

## Turned down

- Room only in the protocol and the code: the app and what is underneath would name the same thing differently.
- The default Space as a full space with members, folders and a task board: work that needs those is a matter, and gets
  a space of its own.
