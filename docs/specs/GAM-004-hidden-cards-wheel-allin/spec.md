# GAM-004 · Hole cards stay hidden, the wheel is a straight, All-In is an action

- **Level:** M (hand ranking + WebSocket message shapes) · **Status:** deployed 2026-12-16 (1c7d935) · approved 2026-12-16 (Guillermo, with the §5 recommendations) · **Owner:** Guillermo · **Created:** 2026-12-16
- **Repos:** webSocket, client · **Depends on:** GAM-003 (reveal rules) · **Flags:** —
- **Gate:** nothing is implemented without explicit OK on §1, §4 and the decisions in §5.
- **Origin:** external audit of 2026-12-16, reproduced on branch `test/audit-repro`.

## 0 — Inherited invariants

| Invariant | How it is preserved |
|---|---|
| Hidden information (game-engine §4, GAM-003) | No public payload carries a hole card or anything derived from one before a real showdown/runout; folded hands are never revealed. |
| Server-authoritative engine | The server keeps evaluating hands; the client only displays what it receives. |
| Chip conservation | Payout code is untouched except for which hand wins; existing conservation tests must stay green. |
| Hand ranking | Every change is checked against an independent reference evaluator (2,598,960-hand self-check + seeded random showdowns). |

## 1 — Audit (current state, all reproduced by tests)

**A. Hole-card leak (critical).**
- `actions.checkPrizes` (`match/actions.js:1154`) stores `PokerCore.betterHand(board, holeCards)` in
  `player.currentPrize` on the flop, turn and river. The object holds `show` and `cards` — the best
  five cards, hole cards included.
- `Player.toJson()` (`player.js:168`) serialises `currentPrize`; `censoredPlayersInfo` only censors `cards`.
  Every public broadcast from the flop on therefore carries every opponent's hole cards
  (45 occurrences in one heads-up check-down; 738–1,033 in 4 random 3-player hands).
- It also leaks in hands won by a fold, which GAM-003 R-01 forbids.
- `restartMatch`/`initHand` never reset `currentPrize`, so the previous hand's cards survive into the next
  hand's pre-flop broadcasts.
- Found while designing (not yet covered by a test): `dealer.setFinalHands` spreads `currentPrize` for
  **every** player, folded ones included, into the `showDown` broadcast. A player who folded on the turn
  has the flop prize with their hole cards in it.
- Even `pokerHand` alone is information ("pair" on the flop); the hand name of an opponent must not be
  public before showdown either.
- Client: `pokerStore.getCurrentHand` reads the hand name from the player's own `currentPrize` in the
  public list; `PlayerSidepanel.getPlayerCards` falls back to `currentPrize.cards` (and shows the first
  two of the best five, which may be board cards).

**B. Wheel (A-2-3-4-5) not ranked (fairness).**
- `detectStraight` (`pokerCore.js:150`) only accepts consecutive values with the ace high: A-2-3-4-5 is
  `highCard`, the steel wheel is `flush`.
- 105 wrong winners in 8,000+ heads-up showdowns (~0.5%); every mismatch involves a wheel. 15,000
  three-way deals without a wheel agree 100% with the reference (the suspected "sum" tie-break bug is
  ruled out).
- Latent: once the wheel is detected, `betterHand` (best five by card sum) and `WinnerCore` straights
  (`tieBreakerByNums` on card values) would rank A-5 above 6-high because the ace counts 14.
- `pokerOdds.js` uses the same evaluator, so live odds are also wrong for wheels.
- `tests/pokerCore.test.js` mocks `utils`, so no test ever ran real card values.

**C. All-In is not an action.**
- The All-In button in all four templates only does `emit('update:betAmount', maxBet)`; the player must
  then press Bet/Raise. `Game.vue` already handles action `'allin'` (`setBet` with the whole stack) but
  nothing emits it.
- `isRaiseActionDisabled` disables Bet/Raise when `maxBet === minBet`, so a short stack whose whole
  stack is the minimum raise cannot go all-in by betting/raising at all.
- `client/src/tests/components/actionBar.test.js` ("allows Raise when it is an All-in situation") asserts
  the disabled button: it documents the bug.
- Server side is fine: `validateBet` already accepts a total of `chips + currentBet` as `allin`
  (also below the call amount), and rejects a raise when the player may only call or fold.

**D. "Sit In unreachable" — not a defect.** Desktop: the Sit In button lives outside the
`pointer-events-none` area and emits `sitIn` (tests pass in all four templates). The 0-chip case cannot
happen: busted players are removed in `restartMatch`, and a seated player with cards always has the row.
No change; the passing tests stay as guards.

## 4 — Requirements (EARS)

- R-01 THE SYSTEM SHALL NOT include `currentPrize`, nor any hole card, hand name or hand rank of a player,
  in the public player list (`players[]`) of any message.
- R-02 WHEN the flop, turn or river is dealt THE SYSTEM SHALL send each player still in the hand a private
  message with their own `{ pokerHand, prizeRank }`, and include the same value in `myPlayerInfo` of
  every private message (reconnects keep the hand name).
- R-03 WHEN a hand ends THE SYSTEM SHALL clear every player's evaluated hand before the next hand starts.
- R-04 WHEN the `showDown` message is built THE SYSTEM SHALL include hand details (cards, best five, hand
  name) only for players who did not fold.
- R-05 WHEN the payout is computed THE SYSTEM SHALL evaluate each remaining hand from the final board and
  the player's hole cards, not from a stored value.
- R-06 THE SYSTEM SHALL rank A-2-3-4-5 as a straight (5-high) and A-2-3-4-5 suited as a straight flush
  (5-high), below 2-3-4-5-6.
- R-07 WHEN two straights or straight flushes are compared THE SYSTEM SHALL compare only their top card,
  with the ace counting as 5 in the wheel.
- R-08 WHEN a player presses All-In THE SYSTEM SHALL ask for confirmation in place (the button turns into
  "Confirm all-in <amount>" for 4 s) and on the second press send the all-in (`setBet` with the whole
  stack).
- R-09 WHEN the player may only call or fold (betting not reopened) and the stack exceeds the call
  amount THE SYSTEM SHALL disable All-In; WHEN the stack is at most the call amount All-In SHALL be
  enabled (it is a call for less).
- R-10 WHEN `maxBet === minBet` THE SYSTEM SHALL still let the player commit the stack through All-In.

## 5 — Decisions for the human

1. **Own hand name delivery (R-02):** new private message `handUpdate` (recommended: the hand name
   changes with public cards, and private messages today only arrive on the player's own turn) vs. only on
   the next own turn (simpler, the label lags behind the board).
2. **All-In confirmation (R-08):** two-step in-place button (recommended: no modal, works at 360 px,
   keyboard friendly) vs. modal dialog vs. no confirmation.
3. **Fold confirmation** (also in the audit): out of scope here; it belongs to the Phase 1 UX spec.

## 7 — Design

**Server**
- `player.js`: `toJson()` drops `currentPrize`; new `resetHand()` clears `currentPrize` (used by
  `restartMatch`/`initHand`). `getCurrentPrize()` keeps working server side (logs, odds).
- `communicator.myPrivateInfo(player)` adds `currentHand: { pokerHand, prizeRank } | null`.
- `actions.checkPrizes`: after evaluating, `Socket.sendToPlayer` a private `handUpdate`
  `{ pokerHand, prizeRank }` to each non-folded human/bot.
- `dealer.setFinalHands`: for folded players push only `{ name, playerId, folded: true, chips, connected,
  lastAction }`.
- `actions` payout (`showdownEvaluations`): always `PokerCore.betterHand(dealerCards, p.cards)`.
- `pokerCore.detectStraight` / `detectStraightFlush`: accept `[2,3,4,5,14]`; return `straightHigh`
  (5 for the wheel, otherwise the top value) and `cards` ordered from the top card down with the ace
  last for the wheel. `betterHand` compares two same-rank straights by `straightHigh`.
- `winnerCore` cases `straight`/`straightFlush`/`royalFlush`: winners = max `straightHigh`.
- `tests/pokerCore.test.js`: replace the `utils` mock with real cards (keep the cases).

**Client**
- `pokerStore`: `myInfo.currentHand` from `myPlayerInfo.currentHand` and `handUpdate`;
  `getCurrentHand` reads it.
- `PlayerSidepanel`: remove the `currentPrize` fallbacks (cards come from the showdown payload).
- `QuickChipsRow`: All-In becomes a two-step button (`armed` state, 4 s timeout, label
  `game.confirm_all_in` with the amount, Esc/blur disarms); emits `action` `'allin'`; disabled per R-09
  (new prop `canAllIn` from `useActionBar`).
- The four templates forward `@allIn` as `$emit('action', 'allin')`.
- i18n: `game.confirm_all_in` in `en` and `es`.

## 8 — Contract changes

| Message | Change | Compatible? |
|---|---|---|
| any message `players[]` | `currentPrize` removed | client updated in the same release; bot does not read it |
| private messages `myPlayerInfo` | `currentHand` added | yes (additive) |
| `handUpdate` (new, private) | `{ pokerHand, prizeRank }` | yes (unknown actions are ignored by old clients) |
| `showDown` | folded players carry no hand fields | yes |

## 12 — Test plan / 13 — Acceptance criteria

Tests written on `test/audit-repro` before the fix (all red at the time, green since 75ab850). *new* = added during implementation.

| ID | Criterion | Test |
|---|---|---|
| AC-01 | `Player.toJson` has the reviewed field list and no card string | `tests/guards/player_json_contract.test.js` (field list updated: `currentPrize` removed) |
| AC-02 | No opponent card reaches a client before runout/showDown, random 3-player hands | `tests/guards/hidden_cards_fuzz.test.js` |
| AC-03 | Check-down and fold-win: no leak; new hand starts with no evaluated prize | `tests/audit/hidden_cards_leak.audit.test.js` |
| AC-04 | A player who folded after the flop is not revealed in `showDown` | `hidden_cards_leak.audit.test.js` (seen red first) |
| AC-05 | Own hand name arrives privately on each street and after a reconnect | *new* `tests/hand_update.test.js` |
| AC-06 | Wheel and steel wheel ranked; 6-high beats the wheel; random showdowns match the reference | `tests/audit/hand_evaluation.audit.test.js` |
| AC-07 | `pokerCore` unit tests run with real values | `tests/pokerCore.test.js` (mock removed) |
| AC-08 | All-In emits `allin` after confirmation in all 4 templates; short stack can go all-in | `client/src/tests/audit/actionBar.audit.test.js` (adjusted for the confirm step) |
| AC-09 | All-In disabled when only call/fold and stack > call | *new* client test |
| AC-10 | Hand label reads `myInfo.currentHand` | *new* in `client/src/tests/pokerStore.test.js` |
| AC-11 | Existing suites green: webSocket 197, client 46, bot 9; lint `--max-warnings=0` | `ship check` |

## 14 — Rollout

One release (server and client together, because `players[].currentPrize` disappears). Deploy with the
`yaypoker-deploy` skill after explicit OK; smoke: play one hand on production with two browsers and
confirm in DevTools that no opponent card is in any frame before the showdown.

## Evidence (2026-12-16)

- Implemented in 75ab850 and d0400cb, merged as 1c7d935, deployed 2026-12-16 (smoke in `progress.md`:
  two WebSocket clients, 0 opponent cards before showDown, 3 private `handUpdate` each).
- Red first: the audit tests and AC-04 failed before the fix; AC-05 was written after the implementation.
- Random showdowns (8,000 heads-up, 2,000 six-handed, 15,000 three-way) agree 100% with the reference
  evaluator; `tests/pokerCore.test.js` uses real cards.
- Fresh-context review (`/code-review medium`): first pass no findings; second pass found that players
  seated mid-hand got a board-only hand → fixed in d0400cb with `tests/not_dealt_in.test.js`.
- Follow-up (2026-12-16, after deploy): `showdownEvaluations()` extracted and covered (a no-card player
  never competes; shown red with the filter removed); All-In short-stack test made strict (`['allin']`
  only) plus timeout, blur and lost-turn cases.
