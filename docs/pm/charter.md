---
status: draft
updated: 2026-12-25
owner: kmuz-dev
---

# Charter: Two-Thumb DJ

## Problem

kmuz-dev has DJed before and wants to DJ from a phone held sideways, using two thumbs.
Existing phone apps hide controls behind menus, and opening one panel hides the other deck.
kmuz-dev also wants to isolate vocals, loop, queue and be told what fits next, in an app that feels better to use than the ones on sale.

## Outcome and success metric

- Outcome: kmuz-dev opens the app on the Mac, picks demo songs from different genres and performs a clean mix.
- Metric: share of demo genres where a scripted mix passes every sound check (beats aligned, no gaps, no clicks, no clipping).
- Baseline: 0. Nothing existed on 2026-12-25.
- Target: every demo genre passes, and kmuz-dev completes one mix by hand.

## Users and business owner

- Business owner: kmuz-dev
- Users: kmuz-dev only. This is a personal app and will not be sold.
- Builder and first contact for bugs: Claude, with kmuz-dev

## Scope

- In scope for the MVP: two decks, sync, key lock, loops, cues, stems, EQ, filter, echo, song analysis, next-song choices, queue, assisted transitions, recording, demo songs in several genres, running on the Mac.
- Out of scope for the MVP: USB stick and adapters, party speaker tests, Spotify or any streaming service, kmuz-dev's own song library, the native iPhone app, headphones hardware.

## Constraints

- Platform and stack: the Mac has no Xcode, so the MVP is a local web app. See `docs/decisions/ADR-001-local-web-app.md`.
- Data and privacy: no accounts, no tracking, no network calls during play.
- Rights: demo songs must have a licence that allows this use. The source and licence of each song are listed in `library/CREDITS.md`.
- Security: the server listens on this Mac only.
- Monthly cost limit: zero. Ask kmuz-dev before any payment.
- Deadline or time budget: none given.

## Feasibility

The engine benchmark ran four stereo stems at about 24 times real time on this Mac, so two decks fit.
Alternatives: use djay, which already does most of this but has the menu problem; or wait for Xcode and build native first, which delays any proof.

## First risks

1. Two decks with stems may be too heavy for a phone (R-01).
2. Songs that change tempo will not hold a steady beatgrid (R-02).
3. Good measurements do not prove that a mix sounds good (R-03).

## G1 decision

- Decision: go
- Date: 2026-12-25
- Decided by: kmuz-dev
