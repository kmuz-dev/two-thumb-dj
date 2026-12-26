# ADR-001: Build the MVP as a local web app

- Date: 2026-12-25
- Status: accepted by Claude, for kmuz-dev's review

## Context
The goal is an iPhone app, but this Mac has no Xcode, and kmuz-dev wants proof on the computer first.

## Options
1. A web app with the sound engine in an AudioWorklet, the browser's audio thread.
2. A Mac app in Swift with AVAudioEngine.

## Decision
Option 1.
It runs in any browser on the Mac, can later open on the iPhone for a thumb test, and its engine can be tested sample by sample.

## Cost
The native app will need the engine written again in Swift or C++.
The tests, song files, screen design and engine rules carry over.
