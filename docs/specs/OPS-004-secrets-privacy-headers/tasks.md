# OPS-004 · Tasks

- [x] Approval of spec §1, §4 and §5 decisions
- [x] T1 `.dockerignore` for `webSocket/` and `bot/`
- [x] T2 `docker-compose-prod.yml`: `MAIL_*` from root `.env` for `websocket`
- [x] T3 `app.disable('x-powered-by')` + test (AC-05)
- [x] T4 Caddyfile security headers + CSP-Report-Only snippet + guard test (AC-04)
- [x] T5 Privacy policy text en/es (human reviews the wording); self-host fonts/texture if decided
- [x] T6 Deploy-skill notes: image must not contain `.env`; header smoke
- [x] T7 `ship check` green; local `docker compose -f docker-compose-prod.yml build` and check `/app` has no `.env`
- [x] T8 Deploy (separate OK) + AC-06 smoke (mail, bots, headers, no `.env`)
- [x] T9a Delete server `webSocket/.env`, `bot/.env` (done 2026-12-16)
- [ ] T9b Rotate mail / Gemini / DeepSeek secrets and update the server root `.env` (human)
