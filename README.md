# Krikbuzz Live 🏏

A mobile-first, real-time cricket match centre built with **React (Vite PWA)**, **Node.js (Express 5 + `ws`)**, **`node:sqlite` (WAL persistent storage)**, optional **Redis Pub/Sub**, and provider-agnostic **grounded AI** (Gemini / Groq / OpenRouter / OpenAI with deterministic zero-hallucination fallback).

## Features

| Requirement | Status | Implementation |
| --- | --- | --- |
| **M1** Auth & Roles | Done | `scrypt` salted hashes (`timingSafeEqual`), HS256 JWT Bearer tokens, public signup always assigns `fan`, admin role enforced server-side (`401` / `403`). |
| **M2** Live Feed & Scorecard | Done | Every delivery persisted with monotonic `seq`. Overs count **legal balls only** (wides & no-balls add runs/extras without incrementing overs). Live CRR, target, RRR, batting & bowling tables, fall of wickets. |
| **M3** Realtime & Replay | Done | `/ws?matchId=<id>&since=<seq>` hub serializes each event once and fans out in milliseconds. Subscribes **before** DB replay with a per-socket buffer to guarantee **zero missed balls & zero duplicates**. |
| **M4** Predictions & Leaderboard | Done | Predict next over bucket (`0-5`, `6-10`, `11+`). Locked once the over begins (`409`), unique DB constraint prevents double predictions (`409`), auto-scored on over end (**10** exact / **3** adjacent / **0** miss), live WS leaderboard. |
| **M5** Fan Chat | Done | Realtime per-match chat, sliding-window rate limit (**5 messages / 10s** → `429`), deterministic + optional LLM moderation blocking abuse (`422`). |
| **M6** Grounded AI | Done | (a) Async non-blocking 1-line ball commentary (never delays the live feed!). (b) "Ask the match" answers strictly from SQLite-computed facts with a numeric anti-hallucination verifier and explicit refusal for out-of-scope questions. |
| **M7** Product Quality | Done | Mobile-first stadium broadcast UI, desktop split layout, loading/empty/error states, ARIA live regions, keyboard-accessible tabs & modals. |
| **G1** 2-Instance Scale-Out | Done | `EventBus` supports Redis pub/sub via `REDIS_URL`; ready-to-run `docker-compose.yml` + `nginx.conf` included. |
| **G2** AI Innings Summary | Done | Grounded 3-highlight innings summary auto-generated when an innings concludes and broadcast via WS. |
| **Bonus** | Done | **PWA + offline cached scorecard** (`manifest.webmanifest`, `sw.js`, localStorage cache), **Wicket Push Notifications** (Web Notifications API + in-app toast + Web Audio chime), **Voice "Ask the match"** (Web Speech API + optional read-aloud). |

---

## Quick Start

```bash
# 1. Install server and client dependencies
npm run install:all

# 2. Build the React PWA frontend
npm run build

# 3. Start the server (serves API, /ws, and built UI on http://localhost:3000)
npm start
```

### Development mode (hot reload)
```bash
npm run dev:server   # API + WS on http://localhost:3000
npm run dev:client   # Vite dev server on http://localhost:5173 (proxies /api & /ws)
```

### Default Demo Accounts
- **Fan**: `fan@krikbuzz.live` / `Fan@12345`
- **Admin**: `admin@krikbuzz.live` / `Admin@12345`

---

## Running Tests

```bash
npm run test:unit       # Scorecard math, legal balls, predictions, moderation, AI verifier, auth
npm run test:contract   # Full HTTP + WS API contract against isolated in-memory server
npm run test:realtime   # 50 concurrent WS clients (<1s latency check) + 10-client reconnect replay
npm test                # Unit + Contract test suites
```

---

## API & WebSocket Contract

| Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok", ... }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `{ token, user }` (always `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET /api/auth/me` | Bearer | Returns current user |
| `GET /api/matches` | Public | Lists matches including always-live `demo` match |
| `GET /api/matches/:id` | Public | Full scorecard, innings summaries, metadata |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` strictly after `seq` in ascending order |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Replays missed `{ type: "ball", seq }` in order before streaming live events |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET /api/matches/:id/predictions/me` | Bearer | User's predictions & next open over |
| `GET /api/matches/:id/leaderboard` | Public | Live ranked prediction leaderboard |
| `GET /api/matches/:id/chat?limit=50` | Public | Recent chat messages |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` — rate limited (5/10s → `429`), moderated (`422`) |
| `POST /api/matches/:id/ask` | Optional | `{ question }` → `{ answer, grounded, refused, verifiedNumbers }` |
| `POST /api/matches/:id/simulate` | **Admin only** | `{ action, count, outcome }` — `401` unauth, `403` fan |

### Optional AI Provider & Redis Scaling
Copy `.env.example` to `.env`:
- Set any one of `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or `OPENAI_API_KEY` to enable live LLM commentary, Ask the Match, moderation, and innings summaries. With no key set, the grounded deterministic engine runs out of the box with zero external dependencies.
- To run 2 instances with Redis pub/sub (G1): `docker compose up --build` (served on `http://localhost:8080`).

---

## Architecture

```mermaid
flowchart LR
  Sim["Ball Simulator (demo loop every 2.5s)"] --> DB["SQLite WAL Ledger (monotonic seq)"]
  Sim --> Bus["EventBus (Local / Redis Pub/Sub)"]
  Sim -. async non-blocking .-> AI["AI Commentary & Innings Summary"]
  AI --> Bus
  Bus --> Hub1["WS Hub Instance 1"]
  Bus --> Hub2["WS Hub Instance 2"]
  Hub1 --> Fans["Mobile-First React PWA Clients"]
  Hub2 --> Fans
```

---

## Walkthrough Q&A

### 1. How does a reconnecting fan get missed balls without gaps or duplicates?
1. The client stores the highest `seq` it has processed (`lastSeqRef`) and reconnects to `/ws?matchId=demo&since=<lastSeq>`.
2. On the server (`server/src/wsHub.js`), the socket **subscribes to the live `EventBus` first** in a `replaying = true` state with a per-socket `buffer` — *before* querying SQLite. This eliminates the classic race condition where a ball arrives between the DB read and subscription.
3. The server streams every persisted row from `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC`.
4. Once DB replay completes, the server flushes `buffer` while filtering `event.seq > client.lastSentSeq`, then emits `caught_up` and flips `replaying = false`.
5. Even when the `demo` match loops to a new cycle, `seq` **keeps increasing monotonically forever** (`current_cycle` separates match scoreboards), so replay order never breaks.

### 2. How do you stop the AI from inventing stats?
1. **Strict grounding packet**: Every call to `Ask the match`, commentary, and innings summary receives ONLY a verified JSON facts object computed directly from the SQLite `balls` ledger (`buildVerifiedFacts`).
2. **Low temperature + explicit refusal prompt**: When an LLM is configured, its system prompt forbids outside knowledge and instructs it to refuse unanswerable questions (`weather`, `career stats`, `umpire names`, etc.).
3. **Post-generation numeric verifier (`verifyNumbersAgainstFacts`)**: Every number emitted by the LLM is regex-extracted and checked against the exact set of numbers present in the facts JSON. If *any* unverified number appears, the LLM response is **blocked** and replaced by our deterministic grounded engine.
4. **Never blocking the live feed**: Ball commentary is initially published synchronously from ball data; any LLM upgrade runs asynchronously out-of-band and updates the feed via `ball_commentary` events.

### 3. What breaks first at 100,000 concurrent fans (and how to scale)?
1. **Single-process SQLite write contention & connection limits**: `node:sqlite` handles single-node writes well, but chat/predictions at 100k fans would saturate its single writer lock. *Fix*: Move to **PostgreSQL** (with read replicas + PgBouncer) and append balls to an event log / Kafka / Redis Streams.
2. **Single Node event-loop & WebSocket fan-out CPU/RAM**: 100k open TCP sockets hold significant RAM (~20–40 KB/socket → 2–4 GB) and looping over 100k sockets on one thread spikes tail latency. *Fix*: Run a fleet of stateless WS edge gateways behind an L4/L7 load balancer, using **Redis Pub/Sub / NATS** (`EventBus` is already designed for this!) to fan out one ball event to all gateways, and **shard/batch** socket writes.
3. **Thundering herd on reconnect / match start**: If a stadium cell tower blinks and 30,000 fans reconnect at once with `?since=<seq>`, hammering SQLite/Postgres with 30,000 identical `SELECT` queries kills the DB. *Fix*: Serve recent balls from a **Redis ring-buffer / in-memory hot cache** (or CDN edge cache for REST `/balls?since=`), add **jittered exponential backoff** on the client, and rate-limit reconnect bursts.
4. **Chat & LLM rate/cost blowup**: 100k fans cannot all hit an LLM simultaneously. *Fix*: Generate AI commentary **once per ball** (shared across all fans), cache popular "Ask the match" answers per `(matchId, lastSeq, normalizedQuestion)` in Redis, and partition chat into room shards with aggressive moderation queues.


## AI Usage Log

AI assistance was used during the development of Krikbuzz Live.

| Task | AI Assistance |
|------|---------------|
| Project planning | Application structure and feature planning |
| Backend development | API and analytics implementation |
| Frontend development | Scoreboard and UI improvements |
| Testing | Unit tests and edge-case validation |
| Documentation | README and architecture documentation |
| Debugging | Identifying and resolving code errors |

AI-generated suggestions were reviewed, modified, and tested
before integration into the project.
