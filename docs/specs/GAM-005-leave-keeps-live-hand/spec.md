# GAM-005 · Leaving after the betting is over does not forfeit the hand

- **Level:** S (one engine rule, no message shape change) · **Status:** deployed 2026-12-16 (a89b106) · approved 2026-12-16 (Guillermo, with the §5 recommendations) · **Owner:** Guillermo · **Created:** 2026-12-16
- **Repos:** webSocket · **Depends on:** GAM-001 (R-09 leave = fold), GAM-003 (reveal), GAM-004 (showdown evaluation) · **Flags:** —
- **Gate:** nothing is implemented without explicit OK on §1, §4 and the decisions in §5.
- **Origin:** production smoke hand `SMOKEUDN0K` (2026-12-16 06:51) paid the pot and the tournament to the weaker hand.

## 0 — Inherited invariants

| Invariant | How it is preserved |
|---|---|
| Chip conservation | Only *who* is paid changes; conservation tests stay green. |
| Hidden information (GAM-003/004) | A leaver's live hand is revealed exactly like any other showdown hand; folded hands never are. |
| GAM-001 R-09 seat removal | A leaver is still removed when the hand ends; only the fold is skipped once no action can be asked of them. |
| Closing the tab (socket close) | Unchanged: `pause` keeps the hand alive today and keeps doing so. |

## 1 — Audit (reproduced 2026-12-16, local + production logs)

- `lobby.leaveRunningGame` (`match/lobby.js:425`) folds the leaver whenever the game is running and
  they have not folded — also when the betting is over (showdown pending) or they are all-in.
- Entry points: the `close` action (`app.js:254`) and a bot's socket close (`playerLeave`). The web
  client never sends `close`; a human leaving (exit button, closing the tab) only closes the socket,
  which goes through `pause` and keeps the hand live.
- Reproduction (3 runs each, scratch test, not committed):

  | Leave | Result |
  |---|---|
  | `close` at showDown by the better hand | weaker hand paid, `isFold:true`, heads-up → tournament winner + certificate |
  | `close` while all-in preflop, before the runout | the whole stack goes to the caller, board never dealt |
  | bot socket closes at showDown | bot loses the pot it won |
  | human socket close at showDown | correct winner paid |

- Production, all retained websocket logs (58 files since 2026-04-22): 12 `LOBBY:PLAYER_LEFT`; the 8
  from real players/bots were between hands or while the table closed; 0 `BOT_API:DISCONNECT`.
  Only the two smoke hands of 2026-12-16 were affected (`SMOKEUDN0K` paid SmokeA, should be SmokeB).
  Their 3 `SMOKE*` certificates were removed (backup `Logs/certificates.json.bak-20261216-smoke`).
- Latent: `match.getActivePlayers` (`match.js:231`) and `getPlayersWithChips` (`match.js:249`) exclude
  `left` players, so simply not folding is not enough (§7).
- Bot eviction (`lobby.handlePublicBots`, called from `signUp`) can close a bot socket in the middle of
  a hand on a public table with ≥ 4 players.

## 2 — How poker rules handle it

- **Live tournaments (Poker TDA rules, 2026 v1.1).**
  - Rule 17 *Face Up for All-Ins*: all hands are tabled once a player is all-in and the others' betting is complete.
  - Rule 13: *cards speak*.
  - Rule 14C: *dealers cannot kill a properly tabled hand that was obviously the winner*.
  - Rule 33: players with live hands, all-in ones included, must stay at the table. Leaving is *subject to penalty*, and the rule does not say the hand dies.
  - Rule 32: being away from the seat kills the hand only at the initial deal.
  - Rule 31: a hand dies when the player faces a bet and time runs out.
- **Online rooms (PokerStars help).** A disconnected player gets extra time to reconnect. The hand is
  folded only when that time runs out *while action is required*. With no action pending (all-in, or
  the betting is over) the software plays the hand out and cards speak.
- **Conclusion.** A hand dies because of a decision that is owed: folding, or running out of time
  while facing a bet. Walking away when nothing is owed does not kill it. YAYPOKER already follows the
  online rule for socket closes (`pause`); `close` and bot leaves should match it.

## 4 — Requirements (EARS)

- R-01 WHEN a player leaves a running game (`close` action, bot socket close, bot eviction) AND no
  action can be asked of them any more in this hand — they are all-in, or the betting of the hand is
  complete — THE SYSTEM SHALL keep their hand live, mark them `left`/disconnected, and resolve the hand
  normally (cards speak, side pots included).
- R-02 WHEN a player leaves while they can still be asked to act THE SYSTEM SHALL fold them as today
  (GAM-001 R-09).
- R-03 WHEN a hand whose winner(s) include a `left` player ends THE SYSTEM SHALL pay them as any winner,
  then remove them from the table as today; their chips leave with them (§5 D-2).
- R-04 WHEN, after that removal, one player with chips remains THE SYSTEM SHALL declare *that* player
  tournament winner and register the certificate for them — never for a `left` player.
- R-05 THE SYSTEM SHALL reveal a leaver's live hand at showdown exactly like any other live hand and
  SHALL NOT reveal it when the hand ends by fold.

## 5 — Decisions for the human

- **D-1 Scope of "no action can be asked".** Recommended: the player is all-in, or the street's betting
  is complete and no further betting round can involve them (showdown / runout). Alternative: only
  the showdown phase (simpler, but an all-in leaver still loses before the runout, contradicting TDA 17).
- **D-2 Winnings of a leaver.** Recommended: they are paid and leave with the chips (same as any
  leaver's stack today; tournament chips have no cash value). Alternative: the pot goes to the best
  hand among players still seated (TDA forum opinion, not a rule; it rewards leaving for the others).
- **D-3 Bot eviction timing.** Recommended: in `handlePublicBots`, evict a bot only between hands
  (defer while a hand is running), so it never forfeits mid-hand. Alternative: leave it under R-01/R-02.

## 7 — Design

As built (2026-12-16):
- `MatchLobby.owesDecision(player)`: false when the player is all-in, during a runout, or once
  `river_Bet_Step` is granted; otherwise true while another live player can still bet; with everyone
  else all-in, true only if there is a bet to call.
- `leaveRunningGame`: owes a decision → fold (unchanged); nothing owed and it is their turn → checked
  for them (TDA 31); otherwise the hand just stays live.
- `Match.getActivePlayers` no longer drops `left` players (before GAM-005 a started, unfolded `left`
  player could not exist, so nothing else changes); `bettingCore` already skips `left` for turn order.
- `actions.winner`: the tournament champion is `getPlayersWithChips()[0]`, put first in the list given to
  `winnerTournament`.
- `handlePublicBots`: no eviction while a hand runs; `Match.nextRound` calls it again before the next deal.
- `Match.nextRound`: if one seated player with chips is left and `actions.winner` did not already crown
  anyone, that player is declared champion (certificate included). Found by `ship check` under load: when
  the `close` landed just after the payout (between hands), the table ended with "Tournament finished"
  and no champion — pre-existing for any heads-up leave between hands.

Original design notes:

- `leaveRunningGame`: replace the `!player.folded` fold branch with
  `if (!player.folded && this.canStillAct(player)) fold…`, where
  `canStillAct = !player.isAllIn && !bettingComplete` (the step checker's betting-finished/showdown steps).
- Hand membership: introduce `match.getPlayersInHand()` = `isStarted && !folded` (left included) and use
  it wherever the *hand* is evaluated or paid (`getActivePlayers` callers in showdown, odds, winner);
  keep `getActivePlayers` (excludes `left`) for turn order.
- `actions.winner`: compute `isTournamentWinner` *after* removing `left` players from the count (already
  so: `getPlayersWithChips` excludes `left`) and pass the remaining player's info to
  `winnerTournament`, not `winnersInfo` of the hand.
- D-3: `handlePublicBots` returns early for eviction while `stepChecker.checkStep('startGame')` and a hand
  is in progress; re-run at `nextRound`.

## 12 — Test plan / 13 — Acceptance criteria

New `tests/leave_live_hand.test.js` (real WebSocket server, deterministic decks where needed):

- AC-01 `close` at showDown by the better hand → that player is paid, `isFold:false`, both hands in `showDown`.
- AC-02 `close` while all-in preflop → full runout dealt, cards speak (seeded deck: leaver wins and loses).
- AC-03 3 players, short stack all-in and leaves while the other two still bet → leaver can win the
  main pot; side pot to the best of the other two.
- AC-04 `close` when facing a bet → fold as today (R-02).
- AC-05 heads-up, the leaver wins the last hand → tournament winner and certificate go to the seated player (R-04).
- AC-05b heads-up, a player leaves between hands → the seated player is champion, one certificate.
- AC-06 bot socket closes at showDown → bot paid if best (R-01); with D-3, eviction mid-hand is deferred.
- AC-07 chip conservation in all of the above; the leaver's hand is not in any payload when the hand ends by fold
  (checked inside AC-01…AC-06).
- AC-08 both players send `close` at showDown (the smoke hand): the table closes, the hand resolves to the
  best hand, no certificate, no error.

Each test is first run red against current `main`.

## 14 — Rollout

Server only, no client change. Deploy with `yaypoker-deploy`; smoke: a two-client hand where the better
hand sends `close` after `showDown` and the client waits for `winner` before closing (the smoke script
must never leave before the hand result).

## Evidence (2026-12-16)

- `tests/leave_live_hand.test.js` (9 tests, rigged decks): 6 of the first 7 fail on `main` (e96fdc0);
  AC-04 passes on both (behaviour kept). AC-05b failed before the `nextRound` change. All 9 pass, twice in a row.
