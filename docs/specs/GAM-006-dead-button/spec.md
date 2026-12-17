# GAM-006 · Dead button: nobody skips the big blind when a player busts

- **Level:** S (seat rotation and blind posting; no message shape change) · **Status:** implemented 2026-12-17 · approved 2026-12-17 (Guillermo, option A: TDA dead button) · **Owner:** Guillermo · **Created:** 2026-12-17
- **Repos:** webSocket · **Depends on:** GAM-002 (automatic blinds, action order) · **Flags:** —
- **Origin:** external rules audit 2026-12-16 (TODO "Blinds and button when a player busts"), seen in
  production on table `5F6BC-79ADE` (2026-12-17).

## 0 — Inherited invariants

| Invariant | How it is preserved |
|---|---|
| GAM-002 action order | Pre-flop: the player after the big blind acts first; post-flop: index 0. Only the index of the big blind changes on a dead-small-blind hand. |
| Heads-up convention | Button = small blind, acts first pre-flop, last after the flop. |
| Chip conservation | Only who posts which blind changes. |
| Client contract | Unchanged: blinds reach the client as `blindsPosted.posts` and `lastAction` text. |

## 1 — Audit

- `Match.restartMatch` rotated with `players.push(players.shift())` and then dropped busted players;
  `postBlinds` posts SB on index 0 and BB on index 1.
- Simulated against the TDA dead-button rule: correct when the small blind, the button or any other
  player busts; **wrong whenever the big blind busts** — the next player posts the small blind and
  skips the big blind (also when going from 3 to 2 players).
- Production `5F6BC-79ADE` (seats Lococo, ori, shai, EL GRAN PATRIARCA, pitoñico): Lococo busted in h3,
  ori — big blind of h4 — busted in h4. h5 posted SB shai / BB EL GRAN PATRIARCA; under the rule shai
  posts the big blind and no small blind is posted.

## 2 — Rule (Poker TDA)

- Tournament play uses a dead button. The big blind moves exactly one live seat each hand.
- The small blind is posted by the previous big blind; if that player busted, no small blind that hand.
- Starting heads-up, the button may need adjusting so no player has the big blind twice in a row.

## 4 — Requirements (EARS)

- R-01 WHEN a hand starts THE SYSTEM SHALL give the big blind to the next live player after the previous
  big blind.
- R-02 WHEN the previous big blind is still in THE SYSTEM SHALL have them post the small blind.
- R-03 WHEN the previous big blind busted and 3+ players remain THE SYSTEM SHALL post no small blind;
  pre-flop the player after the big blind acts first, after the flop the big blind acts first.
- R-04 WHEN 2 players remain THE SYSTEM SHALL make the player who is not the big blind button and small
  blind, so nobody posts the big blind twice in a row.

## 5 — Decisions

- **D-1 Option A, dead button (approved).** Rejected option B (always post a small blind, by the
  previous small blind again): same big blind in every case, but one player paid the small blind twice
  and lost the button in 2.9 % of simulated hands.
- Out of scope (TODO, accepted simplifications): odd chip by position, dealer button shown, random first button.

## 7 — Design (as built)

- `webSocket/seating.js` `nextHandOrder(players, isLive, deadSmallBlind)` → `{ order, deadSmallBlind }`:
  live players in table order starting after the previous big blind; the previous big blind (if live)
  goes first as small blind; otherwise the order starts at the new big blind with `deadSmallBlind`.
  Heads-up: `[other, bigBlind]`.
- `Match.restartMatch` uses it and keeps `match.deadSmallBlind` (reset when a public table restarts).
  It rotates from `match.lastHandOrder`, the order saved by `postBlinds`, because public tables free
  stale seats between hands (`releaseStaleSeats` splices `players`): rotating the spliced list made the
  next player skip the big blind (AC-05). Players who sat down since the last deal go last.
- `postBlinds`: on a dead-small-blind hand with 3+ players only the big blind is posted, at index 0.
- `bettingCore`: pre-flop first actor index is 1 instead of 2 on such a hand.

## 12 — Test plan / 13 — Acceptance criteria

- `tests/seating.test.js`: no bust; the `5F6BC-79ADE` sequence; heads-up alternation; property test
  against an independent TDA model over 20,000 random tournaments (2–10 players, 1–3 busts at once).
- `tests/blinds_after_bust.test.js` (real WebSocket games, players fold through):
  - AC-01 replays `5F6BC-79ADE` (same seats and busts): h0–h4 equal production, h5 dead small blind
    and shai big blind, EL GRAN PATRIARCA first to act, h6 SB shai / BB EL GRAN PATRIARCA.
  - AC-02 3 players, big blind busts → heads-up, the next player posts the big blind.
  - AC-03 small blind busts (already correct; regression guard).
  - AC-04 big blind and the next player bust together.
  - AC-05 the big blind's seat is released between hands (public stale seat).

## Evidence (2026-12-17)

- Before the change: AC-01, AC-02, AC-04 fail (AC-01 got h5 SB shai / BB Patriarca, as production);
  AC-03 passes. The property test fails 3/4 with the old rotation plugged into `nextHandOrder`.
- After: 8/8 pass. AC-05 (found while checking the change) failed with the first version — SB Oto /
  BB Pau — and passes rotating from `lastHandOrder`: 9/9.
