---
status: active
updated: 2026-12-25
owner: kmuz-dev
---

# Runbook: Two-Thumb DJ

## What it is and who owns it

- Purpose: a two-deck DJ app for two thumbs, running on this Mac.
- Business owner: kmuz-dev
- First contact for bugs: Claude, in a session on this folder
- URL: `http://localhost:8940` while the server runs

## How to run it locally

1. Open a terminal in the `two-thumb-dj` folder.
2. Run `npm start`.
3. Open `http://localhost:8940` in Chrome or Safari.
4. Pick a genre. Two songs load.
5. Press `Z` or the coral play pad.
6. Press space or tap Blend.

## How to add a song

1. Run `.venv/bin/python tools/prepare.py "your song.mp3"`.
2. Reload the page. The song appears under Your songs.

## How to run the tests

1. Run `npm test`.
2. Run `node tools/genre-mixes.mjs /tmp/mixes`. This writes one real mix per genre.
3. Run `.venv/bin/python test/check_mixes.py /tmp/mixes`. This measures them.

## How to deploy

There is no deploy. The app runs on this Mac only.

## How to roll back

There are no releases yet, so there is nothing to roll back.

## Scheduled jobs and alerts

None.

## Common failures and fixes

- "There are no songs yet": the `library` folder is empty. Add a song as above.
- "The sound engine stopped": reload the page.
- "address already in use": the server already runs. Open the page.
- A song's beats drift from the lines: open Songs, then On decks, and use the buttons under Beats look wrong. The app remembers the fix.

## Monthly review

| Month | Metric vs baseline | Cost vs limit | Open P0/P1 | Next roadmap slice |
|---|---|---|---|---|

## Retirement checklist

- [ ] Delete the `two-thumb-dj` folder. Nothing is stored anywhere else except grid fixes and cues in the browser.
