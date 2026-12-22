# 0004 The server drives dsh through dsh web's API

2026-12-21. Accepted.

## Context

dsh starts in several profiles (web, sdk, acp, headless) on one core with shared model connections, tools, session
history, permissions and credentials. dsh web's API, the one its own interface uses, covers sessions, settings,
plugins, accounts, approvals and questions; the SDK is steadier but narrower (no settings, plugins, sign-in or cancel);
ACP can't carry approvals and questions.

## Decision

The server uses dsh web's API, holding it (`dsh --profile web --no-open`, loopback only) or connecting to a running
one, such as the official desktop app's. The SDK is the fallback for whatever the web API can't do. The server signs
in with the token in dsh's data folder, so a person signed in to dsh is signed in to DSH.

## Why

One API covers everything the product needs, and people see the same sessions in the official interface. The cost is
an internal API that changes between versions, met by pinning dsh and contract tests.

## Turned down

- The SDK as the main path: no settings, plugins, sign-in or cancel.
- ACP: no approvals or questions.
