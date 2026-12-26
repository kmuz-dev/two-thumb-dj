---
status: draft
updated: 2026-12-25
owner: kmuz-dev
baseline: none
---

# Requirements: Two-Thumb DJ

"Original request" means kmuz-dev's first message in this project, on 2026-12-25.
"MVP request" means kmuz-dev's message of 2026-12-25 that asked for the plan and the build.
"Default" marks a choice Claude made because kmuz-dev has not chosen yet.

## Epic: Play and mix

### REQ-001 Two decks
- Priority: must
- Status: proposed
- Story: As a DJ, I want two songs loaded and playing at once, so that I can mix one into the other.
- Source: MVP request: "something that plays across different genres and actually works functionally"
- Acceptance:
  - Given two loaded songs, when both play, then both are heard and the crossfader moves between them.
  - Given a deck is playing out loud, when I load a song, then it goes to the other deck unless I confirm.

### REQ-002 Sync
- Priority: must
- Status: proposed
- Story: As a DJ, I want one tap to match tempo and beats, so that the mix holds together.
- Source: Original request: BPM matching
- Acceptance:
  - Given two songs within range, when I sync, then their beats stay within 15 ms of each other for a whole transition.
  - Given 87 and 174 BPM songs, when I sync, then the app treats them as half and double time.

### REQ-003 Key lock
- Priority: must
- Status: proposed
- Story: As a DJ, I want tempo changes to leave the pitch alone, so that voices sound natural.
- Source: Original request: mixing in key
- Acceptance:
  - Given key lock is on, when tempo changes by 6%, then the pitch of a test tone moves by less than 5 cents.

### REQ-004 Loops, cues and jumps
- Priority: must
- Status: proposed
- Story: As a DJ, I want loops, saved points and beat jumps that land on the beat, so that I can extend, tease and skip.
- Source: Original request: looping
- Acceptance:
  - Given a 4-beat loop, when it repeats 16 times, then its length has no measurable drift.
  - Given a jump, loop or cue, when it lands, then there is no audible click.

### REQ-005 Isolate vocals and other parts
- Priority: must
- Status: proposed
- Story: As a DJ, I want to mute or solo vocals, drums, bass and music on each deck, so that I can layer songs.
- Source: Original request: isolating vocals
- Acceptance:
  - Given a playing song, when I solo the vocal, then the other parts fall silent within a tenth of a second.
  - Given all parts are on, then the output equals the original song.

### REQ-006 EQ, filter and echo
- Priority: must
- Status: proposed
- Story: As a DJ, I want to cut lows, mids and highs, sweep a filter and echo out, so that I can shape a transition.
- Source: Original request: "every kind of functional DJ trick"
- Acceptance:
  - Given the low cut is on, then sound at 60 Hz drops by at least 24 dB.

### REQ-007 Assisted transitions
- Priority: should
- Status: proposed
- Story: As a DJ, I want one tap to run a blend, a cut or an echo out in time, so that I can keep my thumbs on the creative part.
- Source: Default, from the wiki page on techniques. The app acts only when tapped, and any manual touch takes over.
- Acceptance:
  - Given two synced songs, when I tap Blend, then the lows swap on a phrase start and the old song has gone at the end.

### REQ-008 Slip and loop roll
- Priority: should
- Status: proposed
- Story: As a DJ, I want a roll that returns to where the song would have been, so that fills do not break the phrase.
- Source: Default, from the wiki page on loops
- Acceptance:
  - Given a roll of any length, when I let go, then the song is where it would have been without the roll.

## Epic: Know the songs

### REQ-010 Song analysis
- Priority: must
- Status: proposed
- Story: As a DJ, I want tempo, beats, bars, key, sections, loudness and vocal areas for each song, so that I can plan.
- Source: Original request: "duration, hits, highs, lows, mids, song graph, key, tempo"
- Acceptance:
  - Given a demo song, then its page shows all of these, and its waveform is coloured by lows, mids and highs.

### REQ-011 Next song
- Priority: must
- Status: proposed
- Story: As a DJ, I want three to five suggestions with reasons, so that I choose quickly.
- Source: Original request: "suggest the next song"
- Acceptance:
  - Given a playing song, then suggestions rank by tempo first and key second, leave out played songs and each show a reason.

### REQ-012 Fix a wrong beatgrid
- Priority: should
- Status: proposed
- Story: As a DJ, I want to double, halve or shift the grid, so that one bad analysis does not ruin a song.
- Source: Default, from the wiki page on beatgrids
- Acceptance:
  - Given a wrong first beat, when I shift it, then bars, loops and sync follow at once and the fix is remembered.

### REQ-013 Queue
- Priority: must
- Status: proposed
- Story: As a DJ, I want to line up songs, so that the next one is ready early.
- Source: Original request: queue
- Acceptance:
  - Given a queue, when I load the next song, then it goes to the free deck and leaves the queue.

### REQ-014 Demo songs in many genres
- Priority: must
- Status: proposed
- Story: As the owner, I want demo songs from different genres, so that I can see the app is not built for house music only.
- Source: MVP request: "using demo tracks prove that the application works across different genres"
- Acceptance:
  - Given the library, then it holds at least eight genres, slow to fast, with and without vocals, each with a listed licence.

### REQ-015 Add my own song
- Priority: could
- Status: proposed
- Story: As the owner, I want to add a file with one command, so that I can try songs I own.
- Source: Default. kmuz-dev said getting songs locally is "a bit far" for now.
- Acceptance:
  - Given an audio file, when I run the add command, then it appears in the library with full analysis.

## Epic: Two thumbs

### REQ-020 Everything in a transition under the thumbs
- Priority: must
- Status: proposed
- Story: As a DJ, I want both decks and all transition controls on one sideways screen, so that I never open a menu mid-mix.
- Source: Original request: phone held sideways, two thumbs
- Acceptance:
  - Given a screen of 844 by 390, then both waveforms and all pads show, no target is under 44 points, and nothing overlaps.
  - Given the library is open, then the playing deck's waveform and the crossfader stay visible.

### REQ-021 Play with a keyboard on the Mac
- Priority: must
- Status: proposed
- Story: As the owner, I want keyboard keys for the pads, so that I can play two-handed on the computer.
- Source: MVP request: "you could just use it on the computer"
- Acceptance:
  - Given the app is open, when I hold a pad's key, then it acts like a held thumb.

### REQ-022 Record a mix
- Priority: should
- Status: proposed
- Story: As the owner, I want to save a mix as an audio file, so that I can listen back.
- Source: Default. It also lets tests inspect the app's real output.
- Acceptance:
  - Given I record, when I stop, then I get a WAV of exactly what was played.

## Non-functional requirements

### REQ-101 The music never stops
- Priority: must
- Status: proposed
- Story: As a DJ, I want sound to continue whatever I press, so that the floor never goes silent by accident.
- Source: Wiki: playing a party
- Acceptance:
  - Given a long random series of taps, then the output has no gap, no broken sample and no crash.

### REQ-102 Immediate response
- Priority: must
- Status: proposed
- Story: As a DJ, I want pads to answer at once, so that the app feels like an instrument.
- Source: Wiki: two-thumb control
- Acceptance:
  - Given a tap, then the engine acts within 30 ms, or on the next beat when quantize is on, and the pad lights at once.

### REQ-103 Works offline and private
- Priority: must
- Status: proposed
- Story: As the owner, I want no internet needed and nothing sent out, so that it works anywhere.
- Source: Wiki: playing a party
- Acceptance:
  - Given the app is running, then it makes no request to any address other than this Mac.

## Out of scope

- Spotify and other streaming sound: their rules forbid it in a personal app.
- USB stick, adapters and speaker tests: kmuz-dev moved these after the MVP.
- Sale, accounts or cloud.
