---
status: draft
updated: 2026-12-25
owner: Claude
---

# Work breakdown structure: Two-Thumb DJ

## 1 Song library

### WP-1.1 Song analysis pipeline
- Requirements: REQ-010, REQ-015
- Depends on: none
- Status: done
- Size: M
- Proof: `tools/prepare.py`, `test/test_grid.py`; the "grids" columns of `test/check_mixes.py` measure each grid against the drum hits

### WP-1.2 Demo songs across genres
- Requirements: REQ-014
- Depends on: WP-1.1
- Status: done
- Size: M
- Proof: `library/CREDITS.md`: 24 songs, 18 genres, 69 to 170 BPM, a licence on each

## 2 Audio engine

### WP-2.1 Deck playback with key lock and clean jumps
- Requirements: REQ-001, REQ-003, REQ-004, REQ-005
- Depends on: none
- Status: done
- Size: M
- Proof: `test/engine.test.js`

### WP-2.2 Sync, loops, slip and rolls
- Requirements: REQ-002, REQ-004, REQ-008
- Depends on: WP-2.1
- Status: done
- Size: M
- Proof: `test/engine.test.js`, `test/sync.test.js`

### WP-2.3 Mixer: EQ, filter, echo, crossfader, limiter
- Requirements: REQ-001, REQ-006
- Depends on: WP-2.1
- Status: done
- Size: M
- Proof: `test/engine.test.js`

### WP-2.4 Assisted transitions
- Requirements: REQ-007
- Depends on: WP-2.2, WP-2.3
- Status: done
- Size: M
- Proof: `test/transition.test.js`, `test/review.test.js`, `test/transition-fuzz.test.js`

## 3 Choosing songs

### WP-3.1 Next-song ranking and queue
- Requirements: REQ-011, REQ-013
- Depends on: WP-1.1
- Status: done
- Size: S
- Proof: `test/suggest.test.js`

## 4 Two-thumb screen

### WP-4.1 Decks, waveforms and pads
- Requirements: REQ-020, REQ-021, REQ-102
- Depends on: WP-2.2, WP-2.3
- Status: done
- Size: M
- Proof: opened in the browser at 844 by 390 and 1440 by 860 on 2026-12-25; no control under 44 points

### WP-4.2 Library, suggestions and queue drawer
- Requirements: REQ-011, REQ-013, REQ-020
- Depends on: WP-3.1, WP-4.1
- Status: done
- Size: M
- Proof: browser run on 2026-12-25: queue, load to the free deck, refusal when both decks play

### WP-4.3 Grid repair and recording
- Requirements: REQ-012, REQ-022
- Depends on: WP-4.1
- Status: done
- Size: S
- Proof: `On decks` page; browser run on 2026-12-25: a grid shift was saved and undone, and a 6 second recording had no silent gap

## 5 Proof

### WP-5.1 Genre mix test on real songs
- Requirements: REQ-002, REQ-014, REQ-101
- Depends on: WP-1.2, WP-2.4
- Status: done
- Size: M
- Proof: `test/check_mixes.py`: 16 of 18 genre mixes pass, control catches 18 of 18. The two others are I-02 and I-03

### WP-5.2 End-to-end test in the browser
- Requirements: REQ-020, REQ-101, REQ-103
- Depends on: WP-4.2, WP-4.3
- Status: done
- Size: M
- Proof: third independent review passed on 2026-12-26, in a muted browser with synthetic taps; no request left this Mac

## 6 Run and operate

### WP-6.1 Start command, runbook and credits
- Requirements: REQ-014, REQ-103
- Depends on: WP-4.1
- Status: done
- Size: S
- Proof: `docs/pm/runbook.md`, `library/CREDITS.md`; `npm start` serves the app

## 7 After the MVP

### WP-7.1 Thumb test on kmuz-dev's iPhone
- Requirements: REQ-020
- Depends on: WP-5.2
- Status: todo
- Size: S
- Proof:

### WP-7.2 Native iPhone engine
- Requirements: REQ-001, REQ-102
- Depends on: WP-7.1
- Status: todo
- Size: L
- Proof:

### WP-7.3 USB stick library
- Requirements: REQ-015
- Depends on: WP-7.2
- Status: todo
- Size: M
- Proof:

### WP-7.4 Headphones and party sound test
- Requirements: REQ-101
- Depends on: WP-7.2
- Status: todo
- Size: M
- Proof:
