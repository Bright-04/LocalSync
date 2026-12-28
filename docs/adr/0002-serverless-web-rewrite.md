# 0002 — Serverless web rewrite

- **Status:** Accepted
- **Date:** 2026-09-13
- **Supersedes:** the product scope in 0001

## Context

LocalSync was a .NET daemon installed on every device. The goal is a web page
that shares files on a local network with nothing to install or maintain.

A web page cannot search the network or accept connections, so something must
introduce the devices to each other.

## Decision

Browsers transfer files directly over WebRTC. A Cloudflare Worker serves the
page, and one Durable Object per room passes connection messages.

Alternatives considered:

- **A hub on one PC.** Works offline and handles very large files better, but
  someone must install and run it.
- **A TURN relay from the start.** Works on more networks, but costs money and
  sends files through the internet. Revisit if real failures show the need.
- **QR codes instead of a signaling server.** Needs no server, but both devices
  must scan each other for every connection.

## Consequences

- Connecting needs internet. File data still stays between the devices.
- TLS, installers, multicast discovery and a native mobile app are no longer
  our work.
- Users trust the signaling server until devices can compare a matching code.
- The daemon remains at the tag `daemon-v0`.
