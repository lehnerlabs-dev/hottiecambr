# hottiecambr — BETA design

## Intent and why

Paulo is building a pay-per-minute webcam session service that he runs
alone: he is simultaneously the only performer and the only operator.
A client pays by PIX or card, Paulo confirms the payment, and shares a
one-time video room link with that client manually. The goal of this
phase is a working BETA — not a product launch — with infrastructure
cost near zero, built and run entirely by one person with no ops team
and no on-call. It is deliberately not a cam-site platform: there is no
performer signup, no multi-tenant anything, and no feature that assumes
more than one person will ever operate it.

Development happens on Paulo's Linux Mint laptop end-to-end through
Phase 11; Phase 12 is the only phase that touches the Oracle Cloud VM.
Work proceeds one phase at a time, each gated on an explicit
verification step — the next phase does not start until the current
one's verification passes.

## Goals

- A BETA where a real paying client can: pay, receive a link, watch a
  live 1:1 video session for a set number of minutes, and have the
  session end cleanly and unwatchably-again on expiry.
- Zero recurring infrastructure cost beyond domain/PSP fees (Oracle
  Always Free covers compute + egress).
- A UI that is minimal in scope (three pages: performer, viewer, admin)
  but polished in execution — considered typography, clear state
  feedback (connecting/live/ended/error), no dead ends.
- Security properties that hold even though there is no user login:
  link unguessability, at-most-one-live-viewer per session, server-side
  timers, no client-trusted state.

## Non-goals (explicitly out of BETA scope)

- Multiple performers, any signup/onboarding flow, any operator other
  than Paulo.
- Card payments (PIX ships first; card is a later phase, not this one).
- Automated link delivery (email/WhatsApp/Telegram) — manual send is
  the BETA answer.
- Session recording, analytics/dashboards, user accounts/OAuth, an SFU
  (LiveKit/Jitsi/mediasoup — unnecessary for 1:1), a mobile app.
- A JS framework or build step for the frontend.
- **Viewer-side age/consent verification** — deliberately deferred by
  Paulo for this BETA (not an oversight; confirmed during brainstorming).
  No age-gate or consent step ships on the viewer page. Revisit before
  any launch beyond clients Paulo is personally vetting himself.

## Anti-goals (would make this a failure even if it "works")

- A *different* viewer guessing or being handed someone else's link —
  reconnection by the same client to their own still-active session is
  allowed by design (see Link-gating rule 3) and is not this.
- A session that keeps running, or a client that keeps watching, past
  its paid minutes because the cutoff trusted the browser instead of
  the server.
- A payment webhook replay creating a duplicate session or double
  charge perception.
- The PSP account getting frozen or payments reversed because content
  policy wasn't checked before going live.
- "Minimal" becoming an excuse for a UI that feels unfinished — the
  brief explicitly calls for small scope, high polish.
- Silent failure for the ~15% of users behind symmetric NAT because
  TURN wasn't actually exercised before launch.

## Constraints

- Solo operation: one performer, one operator, same person.
- Exactly one concurrent session: 1 performer ↔ 1 viewer, P2P, no SFU.
- No user accounts anywhere, performer included — the performer page
  authenticates with a single `ADMIN_TOKEN` secret, not a link.
- Must run on Oracle Cloud's Always Free ARM VM (1 OCPU / 6 GB) with
  room to spare — this isn't a scale target, it's a cost ceiling.
- No recording, by default and by design (LGPD + simplicity).
- Payment content policy: adult webcam content is restricted by
  Stripe/Mercado Pago. PIX via InfinitePay is the chosen route
  specifically because it doesn't route through those two. This must
  be re-confirmed against InfinitePay's actual terms before Phase 10b
  goes live — it's a business risk, not just a technical one, and
  sits outside what I can verify for Paulo.
- Server never trusts the client for timing, access control, or token
  state.

## Approaches considered

**Runtime — Node.js vs. Bun vs. Go/Python.** Go and Python were ruled
out: nothing here benefits from Go's concurrency model or Python's
WebRTC libraries, because the server never touches media (pure P2P,
1:1) — it only brokers signaling. Bun was the real contender: built-in
SQLite and WebSocket support would cut two dependencies and allow
shipping Phase 12 as a single compiled binary. Rejected anyway, because
the highest-risk phase in this build is Phase 7 (TURN/NAT traversal
across real networks), and that's the wrong place to also be running a
less battle-tested runtime — it stacks an unproven tool under the
hardest problem instead of under an easy one. **Chosen: Node.js LTS +
Fastify**, matching the runtime already used across Paulo's other
projects (bazaar-oseu's Express backend, vizuh's Next.js).

**Frontend — vanilla vs. a framework.** The brief asks for minimal
scope but polished execution. A framework buys nothing here: three
static pages, no client-side routing, no complex state management
needs. Rejected in favor of **plain HTML/CSS/JS with no build step** —
fewer moving parts, and UI quality is a function of CSS and attention
to state feedback, not of the framework underneath it.

**Media routing — P2P vs. SFU.** With exactly one viewer per session,
an SFU (LiveKit/Jitsi/mediasoup) adds infrastructure and failure modes
for no benefit. **Chosen: direct WebRTC P2P**, STUN first, coturn TURN
relay as the fallback for the ~15% of users behind symmetric NAT.

## Decisions settled in brainstorming (Paulo's calls, carried forward)

- **Session duration**: configurable per session from the admin panel,
  not a fixed global value.
- **Payment rollout order**: Phase 10a (manual payment confirmation)
  ships and is verified first; Phase 10b (InfinitePay PIX + webhook)
  follows once 10a proves the session/link/timer flow end-to-end.
- **Domain**: no domain confirmed yet. Default assumption for BETA is
  `hottiecambr.duckdns.org` (free, matches the doc's own fallback) —
  swap for a real domain later with no architecture change, since Caddy
  only needs a hostname. **Flag if Paulo already owns a domain for
  this.**
- **UI/UX bar**: "minimal but 10/10" — read as minimal *scope* (three
  pages, no framework), not minimal *craft*. Real design effort goes
  into typography, spacing, and every state a page can be in.

## Architecture

```
Client pays (PIX/card)
   |  webhook (Phase 10b) or manual confirm in panel (Phase 10a)
   v
Fastify backend: creates session + signs JWT (TTL = minutes + grace)
   |  Paulo copies the link from the panel, sends it to the client
   v
Viewer opens link -> validates JWT (single-use) -> enters room
   |
WebSocket signaling (SDP/ICE exchange) -- Fastify + ws
   |
WebRTC P2P: performer <-> viewer (media never touches the server)
   |  (only if symmetric NAT)
coturn -- TURN relay fallback
```

Operational flow (Paulo, as performer and operator, in one person):
1. Receives PIX payment.
2. Clicks "generate viewer link" in the panel.
3. Sends the link to the client.
4. Opens the performer page (authenticated via `ADMIN_TOKEN`), camera on, waits.
5. Client opens the link -> P2P connects -> timer runs -> session ends.
6. Timer expires -> server revokes tokens, sends `bye` over the socket, drops peers.

There is no performer *link* — only a page gated by `ADMIN_TOKEN`
(a secret pasted once into `sessionStorage`). Only the viewer ever
receives a signed, single-use URL. This shrinks the attack surface and
the code: one fewer kind of token to validate, one fewer place a leak
can happen.

## Data model (SQLite)

```sql
-- sessions
id TEXT PK
order_id TEXT         -- FK -> orders.id, nullable (settled during builder check: needed for bookkeeping/dispute lookup)
status TEXT          -- 'pending' | 'active' | 'ended'
created_at INTEGER
started_at INTEGER
ended_at INTEGER
minutes_total INTEGER
minutes_used INTEGER

-- join_tokens
jti TEXT PK
session_id TEXT
role TEXT            -- 'viewer' (the performer never uses a join token)
exp INTEGER
revoked INTEGER DEFAULT 0
consumed_at INTEGER

-- orders
id TEXT PK
psp_id TEXT
amount_cents INTEGER
status TEXT          -- 'pending' | 'paid' | 'expired'
created_at INTEGER
paid_at INTEGER
```

Migrations live in `migrations/001_init.sql`, applied idempotently
(`CREATE TABLE IF NOT EXISTS`) on startup. `npm run db:reset` resets
for dev.

## Billing clock vs. link validity (settled during builder check)

The architecture diagram above could be read as the JWT's `exp` being
the same clock as the paid minutes, which would mean a client's paid
time starts burning while Paulo is still copying and sending the link.
That's wrong and is settled here: there are **two independent clocks**.

- **Link validity** — how long the single-use join link stays openable
  before it expires unused. This is generous and has nothing to do with
  minutes paid for: default `LINK_OPEN_TTL_MIN = 60`. The JWT's `exp`
  is `now + LINK_OPEN_TTL_MIN`, set at link-generation time.
- **Session minutes** — the paid countdown. It starts at
  `sessions.started_at`, set the moment the WebRTC connection between
  performer and viewer actually reaches `connected` (not at token
  validation, not at page load, not at link generation). Phase 8's
  server timer keys off `started_at + minutes_total + grace`, never off
  the JWT's `exp`.
- `GRACE_SEC` (already in the `.env` list) scopes only to the end of the
  *session* countdown — a small buffer after paid minutes elapse before
  hard cutoff — not to link validity. `LINK_OPEN_TTL_MIN` is a new,
  separate `.env` value for the other clock.
- A viewer who opens the link but whose WebRTC connection never reaches
  `connected` hasn't started burning paid time — the billing clock is
  independent of link validation, as above.

## Reconnect behavior (settled: Paulo wants reconnect honored)

The original "single-use viewer token" rule was too strict: a dropped
connection (wifi switch, reload, flaky mobile network) is a normal
occurrence, not an edge case, and a client shouldn't lose paid time to
it. Settled design:

- The signaling layer (Phase 6's `Map<session_id, {performer?, viewer?}>`)
  already allows only one live viewer slot per session — that's the
  real enforcement point, not the token.
- The same viewer JWT may be presented again to reconnect to its own
  session as long as `sessions.status === 'active'` (session not yet
  ended) and `LINK_OPEN_TTL_MIN` hasn't elapsed. It is rejected (403)
  once the session has ended, been revoked, or the link TTL expired.
- `join_tokens.consumed_at` now marks *first bind* (useful for logging/
  auditing "when did this client first connect"), not a hard one-shot
  gate — rejection on reuse is driven by session status, not by
  whether `consumed_at` is set.
- Traded-off consequence, accepted knowingly: if a client shares their
  link with someone else while their own session is still active and
  they've disconnected, that second person could take the open viewer
  slot instead of the original client reconnecting. Bounded by there
  only ever being one slot and the link's short TTL — not eliminated.
  Worth knowing, not worth solving for in BETA.

## Link-gating rules (non-negotiable, all five hold at once)

1. Unguessable: UUID/random in the URL.
2. Short TTL for the link itself: JWT `exp = now + LINK_OPEN_TTL_MIN` (see Billing clock above) — independent of session minutes.
3. At-most-one-live-viewer, reconnect-while-active: see Reconnect behavior above — not a strict single-use gate.
4. Session-bound: the token names a `session_id`; only a session in `active` status admits anyone.
5. Server-side close: a server timer ends the room and drops peers — the client's own clock is never trusted.

## Stack

| Layer | Choice | Why |
|---|---|---|
| Runtime | Node.js LTS via nvm | Clean install on Mint, no conflict with the system package |
| Backend | Fastify + `@fastify/websocket` + `@fastify/static` + `@fastify/helmet` | Simple, fast, few dependencies |
| DB | SQLite via `better-sqlite3` | Zero setup, one file, plenty for one session at a time |
| Token | JWT HS256 (`jsonwebtoken`) with `jti`, `exp`, `session_id`, `role` | Short TTL, revocable, single-use for the viewer |
| Frontend | Plain HTML + CSS + JS, served by Fastify | No build step, fewer parts, fewer bugs, design effort goes into CSS/UX instead of tooling |
| Video | Native WebRTC P2P (1:1 needs no SFU) | Lowest latency, zero media cost |
| TURN | coturn (apt) | Mandatory fallback for symmetric NAT (~15% of users) |
| HTTPS/WSS | Caddy (reverse proxy + automatic Let's Encrypt) | ~10 lines of config, auto-renewal |
| Payment | InfinitePay (PIX, zero fee) + manual fallback | Free integration, webhook support, chosen specifically to sidestep Stripe/Mercado Pago's adult-content restrictions (policy risk still needs confirming — see Constraints). **No InfinitePay merchant account exists yet** — opening one and clearing content-policy review takes real lead time; start that process before Phase 10b's window arrives, not during it. |
| Hosting | Oracle Cloud Always Free — 1 ARM VM (Ampere A1) | 10 TB/month egress free, always on |
| Editor | VS Code + ESLint, Prettier, REST Client, SQLite Viewer | Consistent tooling from day one |
| Logs | pino (bundled with Fastify), `session_id` on every relevant line | Minimal but real observability |

## Scope: in vs. out for BETA

**In:** 1 performer (Paulo), 1 viewer at a time, manual link delivery;
PIX via InfinitePay + manual confirmation fallback; server-side timer
with automatic cutoff; coturn TURN fallback; a one-page admin panel
(Sessions/Orders + My Camera); single-use viewer tokens; Oracle deploy
with HTTPS/WSS; structured per-session logs.

**Out (goes in `IDEAS.md` if the urge strikes):** card payments, multiple
performers/signup, a prepaid wallet, automated link delivery, session
recording, analytics, user login/OAuth, an SFU, a mobile app.

## Phase plan (what's left to the builder)

The 14 phases below (0 through the E2E acceptance checklist) are
carried forward from Paulo's own handoff doc essentially unchanged —
they already specify, per phase, what gets built and exactly how it's
verified before the next phase starts. `superpowers:writing-plans` will
turn these into the tracked plan and task log; the phase boundaries and
verification gates themselves are not up for renegotiation, since
Paulo already made those calls:

0. Environment (Mint + VS Code + repo scaffolding)
1. Skeleton (Fastify serving `public/`, `/health`)
2. DB + schema (3 tables, idempotent migrations)
3. JWT + session API (admin routes, `/session/validate`)
4. Performer page (camera preview, `ADMIN_TOKEN` gate)
5. Viewer page (token validation, empty `RTCPeerConnection`)
6. WebSocket signaling + P2P (offer/answer/ice/bye, STUN only)
7. **coturn + off-LAN test** (highest technical risk — budget the most verification time)
8. Server-side timer + clean shutdown
9. Admin panel (one page, two sections, polling)
10. Payment: **10a manual first**, **10b InfinitePay webhook second** (highest business risk — PSP policy)
11. Hardening (HTTPS/WSS, helmet, CORS, rate limits, schema validation, logs, secrets)
12. **Oracle deploy** (second-highest technical risk — real network, systemd, coturn in prod)
13. 12-item E2E acceptance checklist — all 12 must pass, in order, before BETA is called done

## What's left to the builder

- The exact copy/visual design of the three pages (performer, viewer,
  admin) — within the "minimal scope, high polish" bar above.
- Whether DuckDNS or a real domain is used (pending Paulo's answer).
- The precise `.env` variable names, as long as they match the set the
  handoff doc already lists (`JWT_SECRET`, `ADMIN_TOKEN`, `PORT`,
  `TURN_URL`, `TURN_USER`, `TURN_PASS`, `SESSION_TTL_MIN`, `GRACE_SEC`,
  `BASE_URL`).
- Minor implementation details within each phase not specified above —
  to be settled by whoever executes the plan, consistent with this
  design.
