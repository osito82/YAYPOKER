# Progress Log

Recent sessions only.

## 2026-12-17 — Deployed fe6f59f (GAM-006 + spectator mic)

- Merged and pushed fe6f59f. No live tournaments. Backup `/root/YAYPOKER-backup-20261217-0544`; `git archive` + rebuild `UP_EXIT=0`.
- Smoke: `/health` healthy, home 200, `/Logs/certificates.json` 404, fresh `startTime`, 6 security headers, no `.env` in images, `MAIL_*` set, served bundle has the spectator mic text, `deadSmallBlind` present on the server. Production hand `SMOKEN0VBE` reached showdown with no leaks; 0 SMOKE certificates, 0 errors in the websocket log.

## 2026-12-17 — GAM-006: dead button (nobody skips the big blind)

- Production table `5F6BC-79ADE`: the user thought it had disconnected; the tournament had simply ended (EL GRAN PATRIARCA won h5, all hands and pots correct, 0 errors) and everyone left. The log showed the TODO blinds bug live: ori (big blind of h4) busted and in h5 shai posted the small blind, skipping the big blind.
- Simulation vs. the TDA dead-button rule: the old rotation is right when SB, button or others bust and wrong whenever the big blind busts. Option A (TDA) approved.
- `webSocket/seating.js` `nextHandOrder`; `Match.restartMatch`, `postBlinds` (dead small blind) and the pre-flop first actor use it. Tests: `tests/seating.test.js` (incl. property test vs. a TDA model, 20,000 tournaments) and `tests/blinds_after_bust.test.js` (replays `5F6BC-79ADE` over real WebSocket games). Red before, green after. Also fixed: rotating after a public table freed the big blind's seat between hands (AC-05).
- Watch mode: the mic button is disabled for spectators (tooltip explains why) and never records; the server already dropped spectator voice. `client/src/tests/components/voiceButton.test.js`.

## 2026-12-16 — Deployed a89b106 (GAM-005)

- `ship check` green 3/3 on the branch and on a89b106; pushed. Backup `/root/YAYPOKER-backup-20261216-0722`; `git archive` + rebuild `UP_EXIT=0`.
- GAM-005 smoke on production (3 players, check-down): the best hand (SmokeC) sent `close` at showDown and was paid, `isFold:false`, tournament not ended, no certificate created.
- Smoke: `/health` healthy; `/`, `/es`, `/privacy` 200; `/Logs/certificates.json` 404; headers present; no `/app/.env`; `MAIL_*` set; 624 certificates, 0 `SMOKE`, 0 with PIN; no errors in the websocket log; two-client leak smoke 0 leaks (the script now leaves only after the hand result, by socket close).

## 2026-12-16 — GAM-005: leaving after the betting is over keeps the hand

- Origin: production smoke hand `SMOKEUDN0K` paid the pot and the tournament to the weaker hand because the `close` action at showDown folded the better one. Production logs (58 files) show no real player or bot hand affected; the 3 `SMOKE*` certificates were removed (backup `Logs/certificates.json.bak-20261216-smoke`, 624 left).
- Researched Poker TDA 2026 rules (13, 14C, 17, 31, 32, 33) and online disconnect policy: a hand dies only when a decision is owed. Spec `docs/specs/GAM-005-leave-keeps-live-hand/`, approved with D-1/D-2/D-3 as recommended.
- Implemented in `match/lobby.js` (`owesDecision`, `leaveRunningGame`, bot eviction deferred), `match.js` (`getActivePlayers`, `nextRound`), `match/actions.js` (tournament champion). `tests/leave_live_hand.test.js` 8 tests, red on main before the change.
- The web client never sends `close` (closing the tab goes through `pause`, already correct).

## 2026-12-16 — Deployed 379b4b9 (audit follow-ups) + certificate PIN removal

- `ship check` green 3/3 on the branch and on 379b4b9; pushed. Backup `/root/YAYPOKER-backup-20261216-0649`; `git archive` + rebuild `UP_EXIT=0`.
- Smoke: `/health` healthy; `/`, `/es`, `/privacy`, `/es/privacy`, `/fonts/OFL-DMSans.txt` 200; `/Logs/certificates.json` 404; new policy text live (en/es); headers present; no `/app/.env`; `MAIL_*` set; two-client hand: 0 opponent cards before showDown, 3 `handUpdate` each.
- Certificates (approved): backup `Logs/certificates.json.bak-20261216-pin` (same size), then `winnerSecret` removed from all 626 records after checking every stored `code` matched the PIN-derived code (0 mismatches). Verifiable via `/verify`: 453 before and after. Over HTTP the latest record (no PIN) verifies with its code and rejects a wrong one.
- Found: 626 records but only 444 distinct tournament IDs; `/verify` checks only the latest record per ID, so older records of a reused ID never verify (pre-existing, TODO).
- The `.bak-20261216-pin` file and both 2026-12-16 server backups still contain PINs / old `.env`: delete once the release is confirmed.

## 2026-12-16 — Second review follow-up (not deployed yet)

- `disconnect_keeps_seat` AC-04 (failed once in an external `ship check` by 7 ms) now measures on the server: `turnStartedAt` unchanged after the reconnect, and the autofold fires 1,480–1,900 ms after the turn start (a restarted clock would be ~2,100 ms). Red when the reconnect restarts the clock.
- Certificates: new records no longer store `winnerSecret`; `/verify` compares against the stored `code` (falls back to the PIN only for legacy records); a record with neither never verifies (an `undefined` code used to match). `tests/certificate_secret.test.js`. The PIN was never broadcast (`winnerTournament` already sent only `code`).
- Production has 626 legacy certificate records, all with `winnerSecret` and `code` (counted, not read): stripping `winnerSecret` is a production data change pending OK (TODO).
- Privacy policy: certificate fields now include tournament ID and verified flag; states the PIN is not stored. TODO `Last reviewed` updated.

## 2026-12-16 — Follow-up after the 1c7d935 deploy (not deployed yet)

- Server: `webSocket/.env` and `bot/.env` deleted from `/root/YAYPOKER` (compose did not reference them, containers only mount `Logs/`); `/health` stayed healthy. Copies remain in `/root/YAYPOKER-backup-20261216-0622`. Secret rotation is pending on the human (mail, Gemini, DeepSeek → server root `.env`).
- Privacy policy (en/es): now states what local storage keeps (nickname, private-table PIN, per-table session token, language, theme), the server game logs (nicknames, actions, cards) and every certificate field (nickname, player ID, chips won, players, date, PIN, verification code; public page shows nickname, date, players).
- Fonts: SIL OFL 1.1 license files (`OFL-BebasNeue.txt`, `OFL-DMMono.txt`, `OFL-DMSans.txt`) and a README in `client/public/fonts/`.
- Tests: `MatchActions.showdownEvaluations()` extracted and covered (no-card player never competes; red with the filter removed); All-In short-stack test strict + timeout/blur/lost-turn cases; `gameplay.test.js` T0003/T0007 wait for the private turn prompt (a public `bettingCore-*` announcement let a player act before their turn → stalls under load); fold-leak audit test no longer flags the folder's own next-hand cards (false positive seen once), still red on a real leak.
- Spec evidence sections rewritten to the final state; TODO: plain-text PIN in certificates, enforce CSP, remove the 2026-12-16 backup.

## 2026-12-16 — Deployed 1c7d935 (GAM-004 + OPS-004)

- Merged `test/audit-repro` into `main` (`--no-ff`), `ship check` green on 1c7d935, pushed. Review finding fixed before merge (d0400cb: no hand for players not dealt in). `gameplay.test.js` T0007 flaked once under load in `ship check` (passes 3/3 alone; known timing issue).
- Deploy with `yaypoker-deploy`: backup `/root/YAYPOKER-backup-20261216-0622`, `git archive`, rebuild `UP_EXIT=0`.
- Smoke: `/health` healthy; `/`, `/es`, `/privacy`, `/es/privacy` 200; `/Logs/certificates.json` 404; fonts/textures served as `font/woff2`/`image/png`; no Google Fonts/textures hosts in the HTML; new policy text live (en/es); bundle has `handUpdate` and `confirm_all_in`.
- OPS-004: no `/app/.env` in websocket/bot containers; `MAIL_*`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY` set (names only checked); HSTS, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy (microphone=self) and CSP-Report-Only served; no `X-Powered-By`/`Server`.
- GAM-004 production smoke: two WebSocket clients played a check-down hand on a private table (`SMOKE…`): 36 messages each before showDown, 0 opponent cards, 3 private `handUpdate` each, no `currentPrize` in `players[]`.
- Pending (human): send one message through `/contact` to confirm mail; watch the first bot turn in `Logs/bot/`; check the browser console for CSP report-only violations before enforcing; rotate mail/Gemini/DeepSeek secrets and delete server `webSocket/.env`, `bot/.env` (separate OK); delete old `/root/YAYPOKER-backup-*` once confirmed.

## 2026-12-16 — OPS-004 implemented (branch `test/audit-repro`, not deployed)

- `.dockerignore` in `webSocket/` and `bot/` (local image check: no `.env`, no `tests` in `/app`); `MAIL_*` passed by both compose files from the root `.env`; dev compose also gets DeepSeek vars.
- Express `x-powered-by` disabled; Caddy `(security_headers)` on all public hosts and `(csp_report_only)` on the page host (hash of the `index.html` theme script); `caddy adapt --validate` OK.
- Google Fonts and transparenttextures.com self-hosted (`client/public/fonts`, `client/public/textures`); Google Analytics is the only third party. Privacy policy en/es rewritten — pending human review of the wording.
- Deploy skill: smoke steps for `.env`-free images, `MAIL_*` presence (names only) and headers.
- Evidence: `ship check` green in 78 s (all packages, including the audit tests and guards).
- Next: human review of policy text → merge → deploy with `yaypoker-deploy` (separate OK) → smoke → secret rotation and deleting server `webSocket/.env`/`bot/.env` (separate OK).

## 2026-12-16 — GAM-004 implemented (branch `test/audit-repro`, not deployed)

- GAM-004 and OPS-004 approved with the §5 recommendations (handUpdate message, two-step All-In, rotate secrets and delete server `webSocket/.env`/`bot/.env` after a good deploy, self-host fonts/texture, no HSTS preload).
- Server: `currentPrize` out of `Player.toJson`; own hand via private `handUpdate` + `myPlayerInfo.currentHand`; reset in `initHand` and on fold; folded players carry no hand fields in `showDown`; payout always re-evaluates; wheel / steel wheel with `straightHigh`. `tests/pokerCore.test.js` now uses real cards.
- Client: store reads `myInfo.currentHand`; `PlayerSidepanel` `currentPrize` fallbacks removed; All-In two-step (`game.confirm_all_in`), `canAllIn`; old test asserting the all-in bug replaced.
- Evidence: webSocket `npx vitest run` 277 passed / 4 failed (all `tests/guards/deploy_secrets.test.js` = OPS-004, pending), `npx eslint .` clean; client 76 passed / 4 failed (`thirdPartyDisclosure` = OPS-004), `npx vite build` OK; bot 9 passed. Fresh-context `/code-review medium`: no important findings.
- `ship check` was red until OPS-004 landed (now green, see above).
- Pre-existing lint warning: `client/src/pages/Contact.vue:209` unused `err` (fails `--max-warnings=0`).

## 2026-12-16 — Audit P0 reproduction tests and regression guards (branch `test/audit-repro`)

- Audit P0 reproduction tests added on branch `test/audit-repro`. They are expected to FAIL until the fixes land; do not merge before GAM-004/OPS-004.
- `webSocket/tests/audit/`:
  - `hand_evaluation.audit.test.js`: uses an independent reference evaluator (`referenceEvaluator.js`), self-checked against the 2,598,960 five-card category counts. Wheel A-5 is not detected, so ~0.5% of showdowns pay the wrong winner; all non-wheel deals agree.
  - `hidden_cards_leak.audit.test.js`: hole cards leak through `Player.toJson().currentPrize` from the flop on, also in fold wins. `currentPrize` is not reset between hands.
- `webSocket/tests/guards/` (permanent regression guards):
  - `player_json_contract.test.js`: fixed public field list; no card strings in `toJson`/`censoredPlayersInfo`.
  - `hidden_cards_fuzz.test.js`: 3-player random hands over WebSocket; no opponent card before runout/showDown.
  - `deploy_secrets.test.js`: `.dockerignore` present and no secret files in build contexts; every `process.env` var read by the code is provided by `docker-compose-prod.yml`.
- `client/src/tests/audit/actionBar.audit.test.js`: All-In emits no action in all 4 templates; a short stack cannot go all-in; Sit In disappears with 0 chips and no cards. Sit In on desktop is clickable, so the audit claim was wrong.
- `client/src/tests/guards/thirdPartyDisclosure.test.js`: every external host loaded must be named in the privacy policy (en/es); the policy must not deny analytics while GA loads.
- User decision: no consent banner for now.
- Production check 2026-12-16 (read-only, file names only): the running `yaypoker-websocket` and `yaypoker-bot` images contain `/app/.env`. `MAIL_*` reach the container only through that baked file, so adding `.dockerignore` requires `env_file`/`environment` in `docker-compose-prod.yml` at the same time. Secrets in those images should be rotated if the images ever left the server.
- Note: the existing client test "allows Raise when it is an All-in situation" in `client/src/tests/components/actionBar.test.js` asserts the buggy behaviour. Replace it with the fix.
- Heavy simulations were sized down because CPU contention made the timing-sensitive `gameplay.test.js` flaky when everything runs in parallel.

## 2026-11-24 — SEO audit, Search Console, share previews and gzip (branch `feat/seo-share-previews`)

- Audit of yaypoker.com: technical SEO fine (titles, canonicals, hreflang, prerender, 404s). Search
  Console: 1 indexed page, 1 click in 3 months, sitemap never submitted. Submitted the sitemap and
  requested indexing for `/`, `/es`, `/rules`, `/es/rules`, `/hand-rankings`, `/es/hand-rankings`.
- Built (OPS-003 Addendum A): `/join` and `/watch` get their own shells with link-preview tags
  (`invite.html`, `watch.html`, still noindex); nginx gzip (main JS 418 → 140 KB).
- Verified: client 46/46, ESLint 0 errors, `npm run build` writes both shells, local nginx checks.
- **Deployed 2026-11-24** `cd5b193` (06:19 UTC) then `5dae2f6` (06:22 UTC): the first deploy served the
  previews but not gzip, because Caddy's `Via` header makes nginx skip gzip for proxied requests; fixed
  with `gzip_proxied any` (`fix/gzip-behind-caddy`, test added). Smoke: health OK, `/`, `/rules`, `/es`,
  `/lobby` 200, `/Logs/certificates.json` and `/nope` 404, `/join/<code>` shows the invite preview and
  `X-Robots-Tag: noindex`; main JS 418 → 140 KB, CSS 124 → 18 KB, home HTML 32 → 7 KB on the wire.
  Backups on the server: `YAYPOKER-backup-20261124-0617` (before both) and `-0621`.
- Next: watch Search Console (Pages, Performance → Queries) over the next 1–2 weeks.

## 2026-11-21 — Fix slider step shortfall, unload cleanup, and duplicate logging (branch `fix/slider-step-and-socket-logging`)

- Analyzed production match log (`E3D57-B5A7E` and `22581-FA824`): identified slider step limitation preventing exact all-in bets, duplicate socket connection/disconnection logs, and client unmount socket lingering.
- Built & verified:
  - `client/src/components/actionBar/BettingSlider.vue`: changed slider step from 5 to 1, clamped `betProxy` to `[sliderMin, maxBet]` integers so all-in bets never leave 1-4 micro-stacks. Added unit tests in `client/src/tests/components/bettingSlider.test.js`.
  - `client/src/use/useSockets.js`: `pagehide` tears the socket down only on a real unload; when the page goes into the back/forward cache (`persisted`) it just closes the socket and `pageshow` reconnects (the first version destroyed it and froze the table after Back). Close events from a replaced socket are ignored (compared with `toRaw`, since `socket` is a ref proxy). Tests in `client/src/tests/use/useSockets.test.js`.
  - Note: the "lingering" sockets in the log were old tabs left open while joining a new table; browsers already close WebSockets on unload, so this is hardening, not the fix for that log entry.
  - `webSocket/sockets.js` & `webSocket/app.js`: eliminated duplicate `SERVER:NEW_CONNECTION` and `SERVER:DISCONNECTION` logs by centralizing registration in `Socket.addSocket` (with `isSpectator`) and `Socket.removeSocket`. Added unit test in `webSocket/tests/sockets.test.js`.
- Verified: client 43/43 tests green, webSocket test suite green, ESLint 0 errors, `npx vite build` clean (1.92s).
- Merged to `main` (`bb24f04`) and **deployed to production 2026-11-21 15:17 UTC**: harness ship check
  green; backup `/root/YAYPOKER-backup-20261121-1516` (14 MB); `git archive` upload; `down` +
  `up --build -d` → `UP_EXIT=0`. Smoke: `/health` healthy, home 200, `/Logs/certificates.json` 404,
  fresh `startTime`, served bundle `index-BbAyskyN.js` contains the `pageshow` fix. Disk 79% (2.0 GB
  free); 4 backups now on the server (3 from October can be deleted). Bot Gemini check pending first
  bot turn.


## 2026-10-17 — OPS-003 SEO (branch `feat/ops-003-seo`)

- Approvals: 2026-10-17 direction (fix SEO, `/es` URLs, rules + hand rankings pages) and spec OK
  (Guillermo).
- Built: build-time Vue SSR prerender (`client/scripts/prerender.mjs`, jsdom globals, no Chromium) of
  14 pages (7 × en/es), `dist/app.html` (noindex shell), `dist/404.html`, generated sitemap;
  `client/nginx.conf` (real 404s, trailing-slash 301, noindex app routes); Caddy `www` → apex 301;
  new `/rules` and `/hand-rankings`; `og-image.jpg`; theme applied before paint.
- Verified locally (nginx:alpine container + browser); client 34/34, webSocket 196/196.
- Deployed 2026-10-17 (`c01a214`): backup `/root/YAYPOKER-backup-20261017-1903`, VPS build ran the
  prerender (14 pages), prod checks OK (titles per page, 301s, noindex app routes, 404s incl.
  `/Logs/*`, og-image, sitemap 14 URLs, `www` → apex, lobby loads). 79 merged remote branches and 99
  local ones deleted (owner OK); 5 unmerged kept: callButton, integrated-bots, reOrg, sidePot, winston.
- Pending: AC-10 text review; submit the sitemap in Google Search Console (owner); delete old
  server backups once confirmed.

## 2026-10-17 — Production deploy of `5ab037f` (GAM-001..003, OPS-001..002)

- `yaypoker-deploy` skill: backup `/root/YAYPOKER-backup-20261017-0314`, old
  `/root/YAYPOKER-backup-20261016` deleted (OPS-002 R-04; kept `-20261016-2351` and the new one),
  `git archive` upload, `down` + `up --build -d` (UP_EXIT=0, no prerender/Chromium in the build).
- Checks: 4 containers up, `/health` healthy, home 200, `certificates.json` served as text/html, new
  bundle `index-Ce84qf_5.js` contains the session-token code.
- Live smoke (two scripted players, temporary private table): same PIN → both connected, session
  token issued and not leaked, `blindsPosted` "SB 10 / BB 20", no `askForBlindBets`, first turn
  fold/call/raise; table removed afterwards (0 tournaments).
- Pending: watch the next real games' logs (`MATCH:IDLE`, `LOBBY:PLAYER_DISCONNECTED`, bot
  `AI:GEMINI_REQUEST`).

## 2026-10-16 — Specs GAM-001..003, OPS-001..002 implemented (branch `feat/gam-ops-specs`)

- Approvals: 2026-10-16 direction + spec OK (Guillermo). Decisions: keep the seat on disconnect,
  token + rate-limited PIN, drop prerender, no certificate for bot winners, per-player ante.
- GAM-001: no table pause; disconnected seats are dealt in, post blinds and auto check/fold after 10 s;
  reconnect keeps the turn clock; no humans connected → `tableIdle` (NO_HUMANS); public seats freed
  after 60 s; leaving mid-hand folds and keeps the chips in the pot (was losing them: 2000 vs 2020).
- GAM-002: server posts antes/blinds (`blindsPosted`), one `validateBet` (decimals, below call, min
  bet 1 BB, min raise, incomplete all-in does not reopen); order from hand seats (post-flop starts at
  the SB). Found and fixed: after any action the turn restarted from the first seat of the street
  (now continues clockwise from the last actor, R-10). `tests/tournament.test.js` rewritten (it
  encoded the old wrong order).
- GAM-003: fold wins no longer reveal the winner's cards; folded cards kept in the log
  (`muckedCards`); bot winners get no certificate; `totalPlayers` counts entrants; "Robot" is human.
- OPS-001: session token (UUID) in the private signUp; PIN + name only recovers a disconnected seat,
  5 failures / 10 min lock; sockets no longer evicted by PIN; private messages routed by socket id;
  client stores the token per table and stops reconnecting on close code 4000.
- OPS-002: prerender/Puppeteer/Chromium removed, `osongo` removed from the Caddyfile, skill updated.
- Client blind-button removal delegated to the `simple-tasks` subagent (reviewed).
- Evidence: webSocket 196 passed + eslint clean; client 24 passed, eslint (1 old warning), build OK;
  bot 9 passed. Not deployed.
- Browser test (local, 2026-10-16): auto blinds, UTG-first and SB-first post-flop order, min raise
  40 / min bet 20, reload mid-turn keeps seat/cards/turn, second tab takes the seat without
  ping-pong, disconnect → `MATCH:IDLE NO_HUMANS` (no bot tournament win) → reconnect resumes
  (blinds 13/26 after 10 hands). Fixes from it: "open in another tab" banner instead of
  "Reconnecting…", `MATCH:IDLE` log line; test grace for disconnected turns 3 s.

## 2026-10-16 — Production deploy of `830d2ee` (log findings)

- Deployed with the `yaypoker-deploy` skill: backup `/root/YAYPOKER-backup-20261016-2351`,
  `git archive` upload, `down` + `up --build -d` (UP_EXIT=0). Checks: 4 containers up, `/health`
  healthy, home 200, new bundle served, `/Logs/certificates.json` not served.
- Verified in production: blinds stayed 10/20 after the first hand (h1); a direct call from the bot
  container to `gemini-3.5-flash-lite` answered in 780 ms (was 404 on every call before).
- Skill fixed: backup name now includes the time (a same-day backup used to nest inside the
  previous one) and a bot/Gemini smoke check was added.
- Seen again: the human disconnected and the bot won the tournament after 15 s (open item).

## 2026-10-16 — Fixes from the production logs (branch `fix/log-findings`)

Found in `webSocket-2026-10-09.log` / `-10-16.log` and the bot logs on the VPS:
- Blinds went up after the first hand (`handCount % 10` with handCount 0) → `Match.handsPlayed()`.
- Min raise was BB − SB after the blinds (raise to 30 over BB 20 accepted) → last raise reset to
  the big blind when blinds complete.
- Blind levels 13/25, 17/32 → big blind is exactly 2× the rounded small blind (13/26, 17/34).
- Every Gemini call failed with 404 (`gemini-2.0-flash` shut down), bots always used the fallback →
  `gemini-3.5-flash-lite` (bot default, both compose files, npm script).
- Double click sent a second bet → client `useActionGuard` (one turn action until the server answers,
  3s safety timeout).
- Tests: `webSocket/tests/blinds_and_min_raise.test.js` (3, fail on the old code),
  `client/src/tests/use/useActionGuard.test.js` (3). webSocket 164, client 20, bot 9, lint, build OK.
- Still open (need specs): tournament lost on a 15s disconnect, certificates issued to bots,
  manual blinds.

## 2026-10-16 — Production deploy of `a505048` + deploy skill

- Deployed `main` (`a505048`) to the VPS: backup `/root/YAYPOKER-backup-20261016`, `git archive`
  upload, `down` + `up --build -d`. Checks: 4 containers up, `/health` healthy, home 200, new bundle
  served (tico heart, reconnect banner), `/Logs/certificates.json` no longer served. Downtime ~3 min.
- Learned: the client build fails while the old containers run (864 MB RAM, Chromium for prerender);
  `--rmi all -v` would have removed the rollback images and Caddy's certs; the tarball would have
  overwritten production `Logs/`. Prerender still logs "Unable to prerender all routes" (SEO only);
  Caddy cannot get a cert for `osongo.duckdns.org`.
- New project skill `.claude/skills/yaypoker-deploy/SKILL.md`; SSH key auth set up for root.

## 2026-10-16 — Quick wins from the UX analysis (branch `fix/quick-wins-game-safety`)

- Server no longer obeys client `dealtPrivateCards`; `nextRound` only after a tournament ends;
  `startGame` is ignored once the game runs and table settings (blinds, ante, initial stack) are
  host-only, private-only, pre-start and zod-validated. The lobby's initial stack now works.
- Stacks are server-owned (client `totalChips` only honoured under `NODE_ENV=test`).
- Turn timeout auto-checks when there is nothing to call (still folds facing a bet / on blinds).
- No hand is dealt while every player with chips sits out; resumes when one returns (tables used
  to play themselves forever).
- Spectators (`role=guest`) never take a seat or knock players off; same-name joins get a
  `NAME_TAKEN` message instead of hanging.
- WebSocket: 20s ping/pong heartbeat, 1 MiB max payload, voice limited to seated players and
  rate-limited, socket registry cleaned on close. Secrets removed from logs and from the
  tournament-winner broadcast. `Logs` no longer mounted into the client web root (read over
  SSH/FTP from `./Logs` on the host). (The public `Logs` mount in docker-compose was kept on purpose.)
- Client: reconnect with exponential backoff + jitter, immediate reconnect on `online` /
  tab visible, "Reconnecting…" banner, no action controls while offline.
- Tests: new `webSocket/tests/client_guardrails.test.js` (9); updated `allin_conservation`,
  `allin_uncalled_bet` (seed blinds server-side) and `gameplay` T0006 (expects `NAME_TAKEN`).
  webSocket 161 tests: 4 of 5 full runs green (1 run had 1 unidentified failure; baseline was
  already flaky, e.g. T0006 failed 1 of 3 before these changes). Client 15, bot 9, lint, build OK.

## 2026-10-15 — Harness adapted to YAYPOKER (modeled on sociablesquad)

- `AGENTS.md`: repo-owned "Harness adaptation" section (real stack, skill applicability table,
  local conventions), overview, key files, verified commands and a numbered rules index.
- New `.agents/rules/`: `code-standards.md`, `game-engine.md`, `ui-standards.md`,
  `secrets-and-deploy.md`, `spec-workspace.md`, `rule-management.md`.
- `CLAUDE.md` (pointers + model delegation), `.claude/agents/simple-tasks.md` (Haiku subagent),
  `.github/copilot-instructions.md`, `docs/specs/INDEX.md` (families GAM/UXP/BOT/OPS), `TODO.md`.
- `.harness.json` pipeline: lint + `vitest run` per package + client build; compose build; manual
  deploy; health smoke.
- Evidence: webSocket 152 tests, client 15, bot 9 — all pass; eslint 0 errors; client build OK.
