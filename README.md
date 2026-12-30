# hottiecambr

Live-video beta: performers run sessions, viewers join through signed viewer links that stay valid while their session is active. Design doc: [docs/superpowers/specs/2026-12-30-hottiecambr-design.md](docs/superpowers/specs/2026-12-30-hottiecambr-design.md).

## Run locally

```bash
npm install
cp .env.example .env   # then fill in ADMIN_TOKEN and JWT_SECRET
npm start              # http://localhost:3000
```

Tests: `npm test`.

## Status

Phases 0–3 of the design doc are done and tested: environment/config, the
Fastify app skeleton with static file serving, the SQLite DB layer
(sessions, join tokens, orders), JWT sign/verify, the admin session API
(`/admin/sessions`, `/admin/sessions/:id/link`, `/admin/sessions/:id/end`,
gated by `x-admin-token`), and the public reconnect-aware
`POST /session/validate` endpoint. The full session/token/order lifecycle —
create a session, mint a viewer link, validate/reconnect with it, end the
session — is exercisable end-to-end over HTTP.

Not built yet: any video, any UI polish (the files in `public/` are
placeholder stubs), and payment integration. The next plan covers the
performer/viewer pages and WebRTC signaling (Phases 4–8 of the design doc).
