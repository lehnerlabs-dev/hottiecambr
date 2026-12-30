# hottiecambr

Live-video beta: performers run sessions, viewers join through signed viewer links that stay valid while their session is active. Design doc: [docs/superpowers/specs/2026-12-30-hottiecambr-design.md](docs/superpowers/specs/2026-12-30-hottiecambr-design.md).

## Run locally

```bash
npm install
cp .env.example .env   # then fill in ADMIN_TOKEN and JWT_SECRET
npm start              # http://localhost:3000
```

Tests: `npm test`.
