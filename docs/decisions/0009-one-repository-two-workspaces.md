# 0009 One repository: a Bun workspace beside a Cargo workspace

2026-12-22. Accepted.

## Context

DSH Shell has an NSH app, a Rust server, a TypeScript dsh plugin, protocol types both sides generate, a Rust push
relay and a website. A protocol change touches the plugin, the server and the app at once. CONTRIBUTING keeps each
product in its own repository and makes several packages in one repository Bun workspaces.

## Decision

Everything DSH Shell owns lives in this repository: `app/`, `server/`, `plugin/`, `protocol/`, `push-relay/`,
`website/` and `tests/`. The TypeScript parts (`app`, `plugin`, `protocol`, `website`) are members of a Bun workspace;
the Rust parts (`server`, `push-relay`, `protocol`) are members of a Cargo workspace. The root's `check`, `fix` and
`test` run both. Only `protocol/` is shared between parts.

## Why

A protocol change is one pull request with one CI run; versions and the dsh pin are checked in one place; the push
relay is DSH's and changes with it.

## Turned down

- A repository per part: a protocol change becomes several coordinated pull requests.
- The push relay beside Link Relay in appxshell/link: Link Relay stays app-agnostic; the push relay holds DSH's
  credentials. They share a machine, not code.
