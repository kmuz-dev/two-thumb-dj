---
status: active
updated: 2026-12-25
owner: Claude
---

# RAID log: Two-Thumb DJ

## Risks

### R-01 Two decks with stems are too heavy for a phone
- Likelihood: medium
- Impact: high
- Mitigation: Each loaded song uses about 210 MB of memory. Measure on the iPhone in M2 before building native. Fall back to two stems (vocals and music) per deck.
- Status: open

### R-02 Songs with a drifting tempo do not hold a straight grid
- Likelihood: high
- Impact: medium
- Mitigation: Score every grid. Show a warning on songs with a low score and leave sync to the DJ.
- Status: open

### R-03 A mix can pass every measurement and still sound bad
- Likelihood: medium
- Impact: high
- Mitigation: kmuz-dev listens to the demo mixes. No claim about taste rests on numbers.
- Status: open

### R-04 Separated vocals have audible traces of other parts
- Likelihood: high
- Impact: low
- Mitigation: Keep the four parts summing to the exact original, so nothing is lost when all are on.
- Status: open

## Assumptions

### A-01 The 18 demo genres in the library are a fair spread of what kmuz-dev plays
- Check: kmuz-dev reviews the library in the demo
- Status: open

### A-02 The app assists when tapped and never acts alone
- Check: kmuz-dev tries the transition buttons in the demo
- Status: open

### A-03 The look is Claude's choice until kmuz-dev reacts
- Check: kmuz-dev reviews the demo. On 2026-12-26 they said they like how it looks.
- Status: open

## Issues

### I-01 Xcode is not installed
- Severity: P2
- Status: open
- Found: 2026-12-25, checked with xcode-select
- Work package: WP-7.2

### I-02 The cumbia band drifts around its beat grid
- Severity: P3
- Status: open
- Found: 2026-12-25, `test/check_mixes.py`. The drums of "Borracha" sit up to 17 ms from a straight grid, because people play them.
- Work package: WP-5.1

### I-03 The drum and bass mix is hard to measure
- Severity: P3
- Status: open
- Found: 2026-12-25, `test/check_mixes.py`. The checker placed both decks at 2 of 8 moments only. Those two were under 1 ms apart.
- Work package: WP-5.1

### I-04 "What fits" ranked songs at random
- Severity: P1
- Status: closed
- Found: 2026-12-25, in the browser. The loaded song had no energy score. Fixed, and the ranking now refuses such a song (`test/suggest.test.js`).
- Work package: WP-3.1

### I-05 Blends dropped into quiet song openings
- Severity: P2
- Status: closed
- Found: 2026-12-25, `test/check_mixes.py`. The start cue now waits for the drums and the band.
- Work package: WP-1.1

### I-06 Pausing before a blend began still handed over to the other deck
- Severity: P2
- Status: closed
- Found: 2026-12-25, in the browser. A pause while the blend waits now calls it off. A song that runs out still hands over (`test/transition.test.js`).
- Work package: WP-2.4

### I-07 One tap could silence the whole mix
- Severity: P1
- Status: closed
- Found: 2026-12-25, first independent review. Stopping the new song before a transition began still faded to it. The old song now carries on (`test/review.test.js`).
- Work package: WP-2.4

### I-08 Seven smaller faults from the first independent review
- Severity: P2
- Status: closed
- Found: 2026-12-25. Held pads stuck when the page changed. A roll ended the loop under it. The bottom row was dead under the songs list. A transition could start from the wrong deck. Stopping one overrode the DJ's settings. A song that failed to load left the queue. The Tone page had no Play or Sync.
- Work package: WP-4.1

### I-09 Stopping and restarting mixes could lose the bass and vocal
- Severity: P1
- Status: closed
- Found: 2026-12-25, second independent review, then a random test found more cases. A deck heard alone now always gets its bass and vocal back (`test/transition-fuzz.test.js`, `test/review.test.js`).
- Work package: WP-2.4

## Decisions

### D-01 Go
- Date: 2026-12-25
- Decided by: kmuz-dev
- Options considered: more research; build an MVP on the computer
- Why: kmuz-dev wants proof that it runs before any adapter work.

### D-02 Speaker, adapter and own-song work wait until after the MVP
- Date: 2026-12-25
- Decided by: kmuz-dev
- Options considered: test the whole party setup now; demo songs first
- Why: kmuz-dev called those steps "a bit far" for this stage.

### D-03 Design for someone who has DJed
- Date: 2026-12-25
- Decided by: kmuz-dev
- Options considered: beginner guidance; manual control first
- Why: kmuz-dev said the research was wrong to treat them as new to DJing.

### D-04 Local web app for the MVP
- Date: 2026-12-25
- Decided by: Claude, for review
- Options considered: web app; Mac app in Swift
- Why: ADR-001.

### D-05 Demo songs come from the FMA research dataset
- Date: 2026-12-25
- Decided by: Claude, for review
- Options considered: Free Music Archive site (login needed to download); Internet Archive (mislabelled commercial songs); generated music
- Why: full songs, 18 genres, a stated licence for each, and an official download.

### D-06 Backlit pads in two colours
- Date: 2026-12-25
- Decided by: Claude, for review
- Options considered: a light screen like the thumb test; a dark screen with lit pads
- Why: parties are dark, and a lit pad says "on" without a label. The coral and teal come from the thumb test. See `DESIGN.md`.

### D-07 Beat grid repair moved to the On decks page
- Date: 2026-12-25
- Decided by: Claude, for review
- Options considered: keep it on the Tone page; a third pad page; the songs list
- Why: it is rare work, and it took the place of Play and Sync. The same page now shows the full song analysis.

### D-08 Moving the crossfader ends an assisted mix
- Date: 2026-12-26
- Decided by: Claude, for review
- Options considered: let the app finish its other steps; hand the whole mix to the DJ
- Why: the app could stop the song the DJ had just faded back to. A message says when the app lets go.

### D-09 Pause after the MVP and put it in a public repo
- Date: 2026-12-26
- Decided by: kmuz-dev
- Options considered: go on to the iPhone thumb test; pause here
- Why: the owner likes how it looks and what it does, and wants to move to other work. The songs stay out of the repo because of their size; `tools/fetch-demo.py` gets them.

### D-10 Release the code under the MIT licence
- Date: 2026-12-26
- Decided by: kmuz-dev
- Options considered: no licence; PolyForm Noncommercial; MIT; Apache 2.0; MPL 2.0; GPL 3.0; AGPL 3.0
- Why: the owner wants anyone to be able to use the code, and even sell it. The demo songs and the typeface keep their own licences.

## Change requests
