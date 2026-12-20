# Synq — Project Overview

> A real-time collaborative project management tool (Trello / Linear style), built as a
> showcase of production-style full-stack architecture.

See also: [ARCHITECTURE.md](./ARCHITECTURE.md) for how the system is wired together.

---

## 1. The Idea

Teams lose time to stale information: someone moves a card, and everyone else sees the
old state until they refresh. **Synq** removes that gap. Work is organised in a simple
hierarchy, and every change a teammate makes appears on your screen instantly.

```
Workspace  (a team / company)
 └── Project  (a body of work, e.g. "Website Redesign", key = WEB)
      └── Board  (a view of the work, e.g. "Sprint 12")
           └── Column  (a stage: To Do / In Progress / Done)
                └── Task  (a card: WEB-42 "Fix login redirect")
```

### Goals
- **Feel instant**: optimistic UI plus live push, no manual refresh.
- **Be correct under concurrency**: two people editing/moving the same card never corrupt data.
- **Be production-shaped**: auth, roles, queues, caching, rate limiting, containers — not a toy CRUD app.
- **Be a learning vehicle**: each piece of the stack exists for a real reason (see §7).

### Non-goals (for v1)
- Gantt charts, time tracking, billing, mobile apps
- Third-party integrations (GitHub, Slack) — possible later
- Self-serve enterprise SSO

---

## 2. Who It's For

| Persona | Needs |
|---|---|
| **Team member** | See my tasks, move cards, comment, get notified when assigned |
| **Team lead / admin** | Create projects and boards, manage members and roles, see activity |
| **Guest / client** | View (or lightly contribute to) specific boards only |

---

## 3. Features in Detail

### 3.1 Authentication & Sessions
- Sign up / log in with email + password (hashed with argon2/bcrypt).
- **Access token** (JWT, ~15 min) for API calls; **refresh token** (opaque, hashed in DB, rotated on use).
- Sessions are cached in Redis for fast validation and instant revocation ("log out everywhere").
- Optional later: email verification, password reset, OAuth (Google/GitHub).

### 3.2 Workspaces, Projects, Boards, Tasks
- **Workspaces** with members and roles: `OWNER / ADMIN / MEMBER / GUEST`.
- Invite teammates by email (token link, expiring).
- **Projects** have a short key (`SYN`) so tasks get readable IDs like `SYN-42`.
- **Boards** belong to a project; visibility is `PRIVATE` (explicit members) or `WORKSPACE`.
  Board roles: `ADMIN / EDITOR / VIEWER`.
- **Columns** with optional WIP limits and a "done" flag that stamps `completedAt`.
- **Tasks** support: description, priority, start/due dates, assignees, labels, sub-tasks,
  comments, attachments, archive/restore.
- **Drag and drop** for tasks and columns, using fractional indexing so a move updates a single row.

### 3.3 Real-time Collaboration
- Task created / edited / moved / archived, comments, assignment changes — all pushed live.
- **Presence**: avatars of who is currently viewing the board.
- **Typing / editing indicators** and (stretch) live cursors.
- **Reconnect-safe**: after a dropped connection the client replays missed events from the activity log.

### 3.4 Notifications & Background Jobs
- In-app inbox (unread badge, mark as read) pushed live to the user's socket.
- Email for invites, assignments, mentions, and due-soon reminders.
- All of it runs in **BullMQ workers**, never blocking an API request; failed jobs retry with backoff.

### 3.5 Search
- Full-text search over task titles, descriptions and comments using Postgres `tsvector` + GIN index.
- Filters: project, board, assignee, label, priority, due date, archived.
- Ranked results with highlighted snippets.

### 3.6 Activity & History
- Every mutation writes an `Activity` row: who did what, to which task, with before/after metadata.
- Powers the board activity feed, per-task history, and realtime replay.

### 3.7 Platform Protections
- **Redis-backed rate limiting** (stricter on login/signup, looser on reads).
- Input validation (e.g. zod) on every endpoint, consistent error format.
- Optimistic concurrency (`Task.version`) returns `409 Conflict` on stale writes.

### 3.8 Fully Dockerized
`docker compose up` starts Postgres, Redis, the API, the worker, and the web app —
one command from clone to running.

---

## 4. Key User Flows

**Onboarding**
1. Sign up → auto-create a first workspace.
2. Create a project (name + key) → a default board with *To Do / In Progress / Done*.
3. Invite teammates by email.

**Daily use**
1. Open a board → socket joins the board room, presence appears.
2. Drag a card between columns → UI updates instantly; teammates see it within ~100 ms.
3. Assign a teammate → they get a live notification and an email.
4. Comment with `@mention` → mentioned user is notified.

**Conflict case**
1. Alice and Bob both edit the title of `SYN-42`.
2. Bob's save arrives second with a stale `version` → `409`.
3. Bob's client refetches, shows the latest title, lets him re-apply his change.

---

## 5. API Surface (sketch)

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register` · `/auth/login` · `/auth/refresh` · `/auth/logout` |
| Workspaces | `GET/POST /workspaces` · `GET/PATCH /workspaces/:id` · `POST /workspaces/:id/invites` |
| Projects | `GET/POST /workspaces/:id/projects` · `PATCH /projects/:id` |
| Boards | `GET/POST /projects/:id/boards` · `GET /boards/:id` (full snapshot) |
| Columns | `POST /boards/:id/columns` · `PATCH /columns/:id` · `PATCH /columns/:id/move` |
| Tasks | `POST /columns/:id/tasks` · `PATCH /tasks/:id` · `PATCH /tasks/:id/move` · `DELETE /tasks/:id` (archive) |
| Collab | `POST /tasks/:id/comments` · `PUT /tasks/:id/assignees` · `PUT /tasks/:id/labels` |
| Search | `GET /search?q=&project=&assignee=...` |
| Notifications | `GET /notifications` · `POST /notifications/:id/read` |
| Replay | `GET /boards/:id/events?after=<lastEventId>` |

**Socket events** (server → client): `task:created`, `task:updated`, `task:moved`,
`task:archived`, `column:*`, `comment:added`, `presence:update`, `notification:new`.

---

## 6. Data Model Highlights

Full schema: [`Backend/prisma/schema.prisma`](../Backend/prisma/schema.prisma).

- **Fractional-index positions** → moving a card is a single-row update.
- **`workspaceId` denormalised** on hot tables → cheap authorization and a future sharding key.
- **`Task.version`** → optimistic concurrency control.
- **`Activity` with monotonic `BigInt` id** → audit trail *and* realtime replay cursor.
- **`OutboxEvent`** → reliable DB → Redis publishing (no lost events).
- **Soft delete / archive** → undo, audit, GDPR-friendly anonymisation.
- **Ephemeral data (presence, typing)** lives in Redis only.

---

## 7. Why Each Technology

| Tech | Why it's here |
|---|---|
| **Next.js + TypeScript** | Component-driven UI, routing, type safety shared with the API's types |
| **Express + TypeScript** | Simple, explicit REST layer; easy to reason about middleware (auth, rate limit) |
| **Prisma** | Type-safe queries, migrations, readable schema |
| **PostgreSQL** | Relational integrity, transactions, full-text search (`tsvector`) — one DB does it all |
| **Redis** | Pub/sub for cross-instance realtime, session cache, rate limiting, BullMQ backend |
| **BullMQ** | Durable, retryable background jobs on top of Redis |
| **Socket.io** | WebSockets with rooms, auto-reconnect and fallbacks |
| **Docker Compose** | Reproducible local environment; mirrors production topology |

---

## 8. Quality Attributes

| Attribute | Approach |
|---|---|
| **Latency** | Optimistic UI, Redis fan-out, indexed queries matching real access patterns |
| **Consistency** | Transactions, optimistic locking, transactional outbox |
| **Scalability** | Stateless API/WS nodes, Redis pub/sub, independent worker scaling, `SKIP LOCKED` relay |
| **Security** | Hashed passwords & refresh tokens, role checks on every route and socket join, rate limits, validation |
| **Reliability** | Job retries, event replay on reconnect, idempotent event handling by id |
| **Observability** | Structured logs, request IDs, health endpoints, queue metrics (later: OpenTelemetry) |
| **Testability** | Service layer separated from HTTP, integration tests against containerised Postgres/Redis |

---

## 9. Roadmap

| Phase | Scope | Outcome |
|---|---|---|
| **0 — Foundation** ✅ in progress | Repo, Docker Postgres + Redis, Prisma schema | Environment runs locally |
| **1 — Core API** | Auth, workspaces, members, projects | Users can sign in and create workspaces |
| **2 — Boards & Tasks** | Boards, columns, tasks, fractional ordering, activity log | Full Kanban CRUD via API |
| **3 — Realtime** | Outbox relay, Redis pub/sub, Socket.io gateway, replay | Live board updates |
| **4 — Frontend** | Dashboard, board UI, drag & drop, optimistic updates | Usable product |
| **5 — Collaboration** | Comments, labels, assignees, attachments, presence | Team features |
| **6 — Async & Search** | BullMQ (email, notifications, reminders), tsvector search | Background work + discovery |
| **7 — Hardening** | Rate limiting, caching, tests, CI, full Dockerisation | Production-ready demo |

### Stretch ideas
- Live cursors, rich-text descriptions, keyboard shortcuts / command palette
- Calendar and list views, saved filters
- Webhooks and a public API with API keys
- OAuth login, 2FA
- Analytics (cycle time, burndown)

---

## 10. Success Criteria

- Two browsers on the same board see each other's changes in < 200 ms.
- Killing and restarting the API loses no events; reconnecting clients catch up automatically.
- Concurrent edits to the same task never silently overwrite each other.
- `docker compose up` brings the whole stack up with no manual steps.
- Searching 100k tasks returns ranked results in well under a second.
