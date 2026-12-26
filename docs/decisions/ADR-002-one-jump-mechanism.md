# ADR-002: One jump mechanism for loops, cues, jumps and sync

- Date: 2026-12-25
- Status: accepted by Claude, for kmuz-dev's review

## Context
A time-stretcher looks ahead, so it cannot simply start reading from a new place without a smear.

## Options
1. Splice the input of one stretcher. Simple, but every action waits for the stretcher's delay, which is about a tenth of a second.
2. Keep two stretchers per deck and crossfade between them.

## Decision
Option 2.
Actions land in about 20 ms, or exactly on the beat, and all jump types share one tested path.

## Cost
Four stretchers exist in memory, and a jump briefly runs three.
