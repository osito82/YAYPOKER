# OPS-004 · Tasks

- [ ] Approval of spec §1, §4 and §5 decisions
- [ ] T1 `.dockerignore` for `webSocket/` and `bot/`
- [ ] T2 `docker-compose-prod.yml`: `MAIL_*` from root `.env` for `websocket`
- [ ] T3 `app.disable('x-powered-by')` + test (AC-05)
- [ ] T4 Caddyfile security headers + CSP-Report-Only snippet + guard test (AC-04)
- [ ] T5 Privacy policy text en/es (human reviews the wording); self-host fonts/texture if decided
- [ ] T6 Deploy-skill notes: image must not contain `.env`; header smoke
- [ ] T7 `ship check` green; local `docker compose -f docker-compose-prod.yml build` and check `/app` has no `.env`
- [ ] T8 Deploy (separate OK) + AC-06 smoke (mail, bots, headers, no `.env`)
- [ ] T9 After smoke, with separate OK: rotate secrets / delete server `webSocket/.env`, `bot/.env`
