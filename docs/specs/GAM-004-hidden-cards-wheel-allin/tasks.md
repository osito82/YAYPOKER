# GAM-004 · Tasks

- [ ] Approval of spec §1, §4 and §5 decisions
- [ ] T1 Write AC-04 test (folded player revealed in `showDown`) and see it fail
- [ ] T2 Server: drop `currentPrize` from `Player.toJson`, `resetHand()`, reset in `restartMatch`/`initHand`
- [ ] T3 Server: `myPlayerInfo.currentHand` + private `handUpdate` after `checkPrizes` (AC-05 test first)
- [ ] T4 Server: `setFinalHands` hides folded players' hand fields; payout evaluates fresh
- [ ] T5 Evaluator: wheel / steel wheel with `straightHigh`; `betterHand` + `WinnerCore` straight tie-break
- [ ] T6 Replace the `utils` mock in `tests/pokerCore.test.js` with real cards
- [ ] T7 Client: store `currentHand` + `handUpdate`; remove `currentPrize` fallbacks in `PlayerSidepanel`
- [ ] T8 Client: two-step All-In emitting `allin`, `canAllIn`, i18n `game.confirm_all_in` (en/es)
- [ ] T9 Replace the client test that asserts the disabled Raise for all-in; adjust audit test for confirm step
- [ ] T10 Update `player_json_contract` field list; all audit/guard tests green
- [ ] T11 `ship check` green; update spec status, INDEX, `progress.md`
- [ ] T12 Deploy (separate OK) + production smoke with two browsers
