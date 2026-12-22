# 0008 Notifications through our own push relay, from the first release

2026-12-21. Accepted.

## Context

Decisions must reach people when the app is closed. Apple's and Google's push credentials belong to the whole app.
link carries connections, not notifications.

## Decision

DSH runs a small push relay that holds the push credentials. The server sends it only "something needs you" and the
room, with no content; the phone fetches the details over link. The server stores push tokens by link device identity
and deletes them on revocation. It ships before the first release, right after M0. People who run their own Link
Relay still use our push relay.

## Why

The credentials can't go into every user's server without being published, and content-free notifications keep what
people do on their own machine.

## Turned down

- The server pushing directly: would need the app's credentials on every server.
- UnifiedPush only: hard to set up on Android, nothing comparable on iOS.
