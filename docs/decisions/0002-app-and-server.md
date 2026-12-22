# 0002 An app on every device and one server beside dsh

2026-12-21. Accepted.

## Context

People use DSH Shell on phones, the web and several computers, while dsh runs on one machine. dsh web is a local
service meant for the official interface and should not face the network.

## Decision

DSH Shell is two programs. The app on each device speaks only the DSH protocol and never knows dsh. The server runs on
the machine with dsh, holds or connects to dsh web, and passes the protocol to the apps over link. dsh and dsh web have
nothing to do with link. On the desktop the server is a separate background process started by the app, which keeps
running when the window closes until it is quit from the menu bar or tray; the same program runs as a systemd service
on headless Linux, and later in Docker.

## Why

One connection path for every device, dsh never exposed, devices never holding dsh credentials, and one program to
build and test for the desktop and servers.

## Turned down

- The app talking to dsh web directly (as the earlier prototype did): exposes dsh and its credentials to devices.
- The server inside the app's process: it would stop when the interface crashes and couldn't be the same program on
  Linux.
