# TODO

Pending work agreed with the product owner and known gaps, in one place. Specs hold the detail;
this list is the index. When something here is done, remove it (and record it in `progress.md`);
when a new gap is found, add it with where it comes from.

Last reviewed: 2026-12-16.

## Next

- [ ] **Rotate the VPS root password and disable password login** (SSH key auth works since 2026-10-16) — `DEPLOYMENT.md` (gitignored, never
      committed) stores it in plain text. Disable root password login afterwards.
- [ ] **Blinds and button when a player busts** (GAM-002 non-goal; confirmed by the external rules audit
      of 2026-12-16). `Match.restartMatch` rotates with `players.push(players.shift())` and drops busted
      players afterwards: if the big blind busts, the next player becomes small blind and **skips the big
      blind**; if the small blind busts, the same player keeps the button. Production logs: 28 times a
      3+ player table lost a player. Needs a small spec (dead button vs. moving button, BB never skipped)
      and tests for SB / BB / button busting and for the drop to heads-up.
- [ ] **Node ≥ 22 locally** — the harness CLI (`ship check`) refuses Node 20.19; Dockerfiles also use
      `node:20-alpine`.

## Game & connection (from the 2026-10-16 UX analysis)

Done in GAM-001..003, OPS-001..002 (see `docs/specs/INDEX.md`). Still open:

- [ ] **BOT — slow bots**: 25s LLM timeout; aim for 6–8s with a heuristic fallback.
- [ ] **OPS — delete `/root/YAYPOKER-backup-20261016-2351`** once the 2026-10-17 release is confirmed
      (keep `-20261017-0314` as the rollback point).

## Gaps

- [ ] PIN still travels in the `/play/:gameCode/:secretCode` URL; with OPS-001 it only recovers a
      disconnected seat (rate limited), but it could move out of the URL.
- [ ] `/verify` checks only the latest certificate per tournament ID: 626 records share 444 IDs, so
      older certificates of a reused ID never verify. Make certificate IDs unique or verify by code.
- [ ] Delete `Logs/certificates.json.bak-20261216-pin`, `Logs/certificates.json.bak-20261216-smoke` `/root/YAYPOKER-backup-20261216-0649` and `-0722` on the
      server once the 2026-12-16 releases are confirmed (they still hold PINs / old `.env`).
- [ ] CSP is report-only (OPS-004): check browser consoles for violations, then enforce it.
- [ ] Remove `/root/YAYPOKER-backup-20261216-0622` once the 2026-12-16 release is confirmed (it still
      holds old `webSocket/.env`, `bot/.env`).
- [ ] Turn length (60 s / 45 s) and a time bank were not changed (GAM-001 non-goal).
- [ ] `bot/` has no ESLint config (only Prettier); add one so `ship check` can lint it.
- [ ] Raw `console.log` in `webSocket/dealer.js` (`talkToSocketById`, `talkToAllSockets`) → `logger`.
- [ ] Lint warning: unused `err` in `client/src/pages/Contact.vue:206`.
- [ ] `npm test` runs Vitest in watch mode in all packages; consider `"test": "vitest run"`.
- [ ] Most client text is hardcoded; vue-i18n (`en`/`es`) is used in only a few components.
- [ ] `webSocket/utils.js` requires `uuid`, but `package.json` declares `uuidv4`; it works only because
      `uuid` is a transitive dependency. Declare `uuid` (or use `crypto.randomUUID`) — needs OK.
- [ ] Unused `webSocket` devDeps/deps: `mocha`, `chai` (no tests use them) and the `http` placeholder package.
- [ ] `README.md` links `DEPLOYMENT.md` with an absolute `file:///home/...` path.

## Accepted simplifications (rules audit 2026-12-16)

Differences from a written Texas Hold'em rules sheet that are kept on purpose; do not reopen without a
new reason.

- **No-Limit, no raise cap.** YAYPOKER is No-Limit Hold'em; the 3-raises-per-round cap is a Limit rule.
- **Tournament format.** Blinds rise every 10 hands and an ante is configurable.
- **Heads-up.** The button posts the small blind, acts first pre-flop and last after the flop (TDA /
  online standard).
- **No burn cards, no cut.** The deck is shuffled with a CSPRNG (Fisher-Yates + `crypto.getRandomValues`);
  burning or cutting changes no probability online. Tests rig decks assuming no burns.
- **First button by sign-up order**, not a high-card draw. Could be randomised with the same CSPRNG (small, optional).
- **Odd chip by sign-up order** (`seatOrderOf` uses `playerNumber`), not by position left of the button.
  0 split pots with an odd chip in all production logs; a one-line fix if that code is touched.
- **No dealer button shown.** The client already has `v-if="player.isDealer"` (`PlayerSidepanel.vue`,
  `PlayerMap.vue`) but the server never sends `isDealer`; UX only.
