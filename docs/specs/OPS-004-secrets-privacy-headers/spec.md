# OPS-004 · Secrets out of images, honest privacy policy, security headers

- **Level:** M (production configuration + secrets) · **Status:** deployed 2026-12-16 (1c7d935) · approved 2026-12-16 (Guillermo, with the §5 recommendations) · **Owner:** Guillermo · **Created:** 2026-12-16
- **Repos:** webSocket, bot, client, root (compose, Caddyfile) · **Depends on:** — · **Flags:** —
- **Gate:** nothing is implemented without explicit OK on §1, §4 and §5. Deploy, secret rotation and
  deleting server files each need their own explicit OK (AGENTS.md constitution 3).
- **Origin:** external audit of 2026-12-16, reproduced on branch `test/audit-repro`.

## 0 — Inherited invariants

| Invariant | How it is preserved |
|---|---|
| Secrets never in git, logs or images (constitution 2) | Images are built without any `.env`; values reach containers only at runtime. |
| Manual, reversible deploy (`yaypoker-deploy`) | Same flow: backup, `git archive`, rebuild, smoke, rollback to the previous image. |
| Server-only files survive deploys | Root `.env`, `Logs/`, `DEPLOYMENT.md` untouched. |
| Mail and bots keep working | A guard test checks every `process.env` variable the code reads is provided by compose. |

## 1 — Audit (current state)

**A. `.env` baked into production images (verified on the VPS 2026-12-16, file names only).**
- `webSocket/Dockerfile` and `bot/Dockerfile` run `COPY . .` and neither context has a `.dockerignore`.
- The running `yaypoker-websocket` and `yaypoker-bot` images contain `/app/.env` (copied from the
  server's `webSocket/.env` and `bot/.env`, which are not in git).
- The `websocket` service gets `MAIL_HOST/PORT/SECURE/USER/PASS/FROM` **only** from that baked file:
  `docker-compose-prod.yml` does not pass them. Adding `.dockerignore` alone would silently stop all mail.
- The server's root `.env` (read by compose for `${VAR}` interpolation) already holds `MAIL_*`,
  `GEMINI_API_KEY` and `DEEPSEEK_API_KEY` (presence checked, values not read).
- Images exist only on the VPS (no registry), so exposure = anyone with access to the server or to an
  exported image.

**B. Privacy policy contradicts the page (P0-5).**
- `client/src/main.js` loads Google Analytics (`G-WL3B425CCF`) unconditionally in production.
- `pages.privacy.section4_content` (en/es) says the site uses no third-party analytics.
- The page also loads Google Fonts (`WinnerOverlay`, `WinnerTournamentOverlay`, `VerifyCertificate`) and
  a texture from `transparenttextures.com` (`Home`, `PokerTable`); none is mentioned.
- **Decision (human, 2026-12-16): no consent banner for now.**

**C. No security headers.**
- `Caddyfile` only proxies; client nginx adds none; Express sends `X-Powered-By: Express`.
- Constraints for any policy: voice chat needs the microphone (`getUserMedia`); the WebSocket/API is on
  `wss://yaypoker.com:8888`; `client/index.html` has one inline `<script>` (line 10) plus JSON-LD; GA
  loads from `googletagmanager.com` and sends to `*.google-analytics.com`.

## 4 — Requirements (EARS)

- R-01 THE SYSTEM SHALL build the `webSocket` and `bot` images without any `.env*` file except
  `.env.example` (and without `node_modules`, logs or tests from the host).
- R-02 THE SYSTEM SHALL provide every variable the server and bot code read through
  `docker-compose-prod.yml` at runtime, from the server's root `.env`.
- R-03 WHEN the release is deployed THE SYSTEM SHALL still send contact mail and spawn bots (smoke).
- R-04 THE privacy policy (en and es) SHALL name Google Analytics, what it collects and how to opt out,
  and every other third-party host the page loads, and SHALL NOT claim the site uses no analytics.
- R-05 THE SYSTEM SHALL send on every HTTPS response of `yaypoker.com` (and `:8888`):
  `Strict-Transport-Security: max-age=31536000`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`,
  `Permissions-Policy: camera=(), geolocation=(), payment=(), microphone=(self)`.
- R-06 THE SYSTEM SHALL send a `Content-Security-Policy-Report-Only` header listing exactly the sources
  the app needs; enforcement is a later, separate step after a clean observation period.
- R-07 THE SYSTEM SHALL NOT send `X-Powered-By`.

## 5 — Decisions for the human

1. **Secret rotation:** rotate the mail password and the Gemini/DeepSeek keys after the new images are
   live (recommended if images were ever copied off the server; otherwise optional).
2. **Server files:** after a successful deploy, delete the now unused `webSocket/.env` and `bot/.env` on
   the VPS (recommended, one source of truth = root `.env`), or keep them.
3. **Third-party fonts/texture:** self-host Google Fonts and the texture (recommended: two fewer third
   parties to disclose, works under a strict CSP) vs. keep them and disclose them.
4. **HSTS preload:** not now (hard to undo); revisit later.

## 7 — Design

- `webSocket/.dockerignore`, `bot/.dockerignore`: `node_modules`, `.env`, `.env.*`, `!.env.example`,
  `logs`, `Logs`, `tests`, `coverage`, `*.log`.
- `docker-compose-prod.yml` `websocket.environment`: add `MAIL_HOST=${MAIL_HOST:-}` … `MAIL_FROM=${MAIL_FROM:-}`
  (same pattern as `bot`). The bot already receives its keys this way; `DEFAULT_AI_PROVIDER`,
  `OLLAMA_URL`, `DEEPSEEK_BASE_URL` are already literal values.
- `webSocket/app.js`: `app.disable('x-powered-by')`.
- `Caddyfile`: a `(security_headers)` snippet imported by the `yaypoker.com` and `:8888` blocks; the CSP
  (Report-Only) only on the page host. Starting CSP:
  `default-src 'self'; script-src 'self' 'sha256-<index.html inline script>' https://www.googletagmanager.com;
  connect-src 'self' https://yaypoker.com:8888 wss://yaypoker.com:8888 https://*.google-analytics.com
  https://*.analytics.google.com https://www.googletagmanager.com; img-src 'self' data:
  https://*.google-analytics.com https://www.googletagmanager.com; style-src 'self' 'unsafe-inline';
  font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
  (+ Google Fonts / texture hosts if decision 3 keeps them).
- Locales: rewrite `pages.privacy.section4_content` in `en` and `es` (text reviewed by the human before
  merge).
- Deploy notes in `.claude/skills/yaypoker-deploy/SKILL.md`: images must not contain `.env`; smoke adds
  `docker exec yaypoker-websocket-1 ls -A /app` (no `.env`) and `curl -sI https://yaypoker.com`
  (headers present).

## 8 — Contract changes

None for WebSocket messages. HTTP responses gain headers; `X-Powered-By` disappears.

## 12 — Test plan / 13 — Acceptance criteria

| ID | Criterion | Test |
|---|---|---|
| AC-01 | No secret file in any build context; `.dockerignore` present | `webSocket/tests/guards/deploy_secrets.test.js` (red today) |
| AC-02 | Every `process.env` variable read by webSocket/bot is provided by compose | same file (red today: `MAIL_*`) |
| AC-03 | Policy names every third-party host loaded and does not deny analytics (en/es) | `client/src/tests/guards/thirdPartyDisclosure.test.js` (red today) |
| AC-04 | Caddyfile serves the R-05 headers and a CSP-Report-Only on both hosts | *new* guard test parsing `Caddyfile` |
| AC-05 | Express sends no `X-Powered-By` | *new* case in `tests/app.test.js` |
| AC-06 | Production: no `/app/.env` in the new images; headers present; contact mail and bot spawn work | deploy smoke (manual, recorded in `progress.md`) |
| AC-07 | Existing suites green | `ship check` |

## 14 — Rollout

Ship together with GAM-004 or alone (independent). Order on the VPS: backup → deploy → smoke (AC-06) →
only then the decisions 1–2 (rotation, deleting server `.env` copies), each with its own OK. Rollback:
previous images are kept by the deploy skill; root `.env` is unchanged, so rolling back restores the
old behaviour.

## Evidence (2026-12-16)

- Branch `test/audit-repro`. Decision 3 applied: Bebas Neue, DM Mono and DM Sans (latin, OFL) are
  served from `client/public/fonts/` via `src/assets/fonts.css`; the felt and carbon-fibre textures from
  `client/public/textures/`. Google Analytics is now the only third party.
- Local images built from `webSocket/` and `bot/`: `/app` has no `.env` and no `tests`.
  `docker compose -f docker-compose-prod.yml config -q` OK (values never printed).
- `caddy adapt --validate` on the new Caddyfile (caddy:2-alpine): OK. CSP hash = the theme script in
  `client/index.html`, identical in all 18 prerendered pages.
- Guards green: `deploy_secrets` (8), `caddy_headers` (12), `thirdPartyDisclosure` (5); `tests/http_headers.test.js` (no X-Powered-By).
- `node ../harnes/scripts/harness.mjs ship check`: green (webSocket lint `--max-warnings=0` + tests,
  client lint + tests, bot tests, client build) in 78 s.
- Privacy policy text (en/es) rewritten: sections 1–5 and date; **to be reviewed by the human before merge**.
- Not yet: deploy, AC-06 production smoke, decisions 1–2 (rotation, deleting server `.env` copies).
- Deployed 2026-12-16 as 1c7d935; production smoke recorded in `progress.md`.
