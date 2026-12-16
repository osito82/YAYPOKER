# GAM-004 · Tasks

- [x] Approval of spec §1, §4 and §5 decisions
- [x] T1 Write AC-04 test (folded player revealed in `showDown`) and see it fail
- [x] T2 Server: drop `currentPrize` from `Player.toJson`, `resetHand()`, reset in `restartMatch`/`initHand`
- [x] T3 Server: `myPlayerInfo.currentHand` + private `handUpdate` after `checkPrizes` (AC-05 test first)
- [x] T4 Server: `setFinalHands` hides folded players' hand fields; payout evaluates fresh
- [x] T5 Evaluator: wheel / steel wheel with `straightHigh`; `betterHand` + `WinnerCore` straight tie-break
- [x] T6 Replace the `utils` mock in `tests/pokerCore.test.js` with real cards
- [x] T7 Client: store `currentHand` + `handUpdate`; remove `currentPrize` fallbacks in `PlayerSidepanel`
- [x] T8 Client: two-step All-In emitting `allin`, `canAllIn`, i18n `game.confirm_all_in` (en/es)
- [x] T9 Replace the client test that asserts the disabled Raise for all-in; adjust audit test for confirm step
- [x] T10 Update `player_json_contract` field list; all audit/guard tests green
- [ ] T11 `ship check` green; update spec status, INDEX, `progress.md`
- [ ] T12 Deploy (separate OK) + production smoke with two browsers
