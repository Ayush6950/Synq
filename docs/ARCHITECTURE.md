# Synq — High-Level Architecture

Synq is a real-time collaborative project management tool. Users organise work as
**Workspace → Project → Board → Column → Task**, and every change is pushed live to
teammates viewing the same board.

This document explains how the pieces fit together and how data flows through them.
For the full data model see [`Backend/prisma/schema.prisma`](../Backend/prisma/schema.prisma).

---

## 1. System Overview

```mermaid
flowchart LR
    subgraph Client["Browser"]
        FE["Next.js + TypeScript<br/>(dashboard, boards, drag & drop)"]
    end

    subgraph Server["Backend (Node.js)"]
        API["Express REST API<br/>auth · business logic"]
        WS["Socket.io Gateway<br/>rooms per board / user"]
        RELAY["Outbox Relay Worker"]
        WORKER["BullMQ Workers<br/>email · notifications · cleanup"]
    end

    subgraph Data["Data Layer (Docker Compose)"]
        PG[("PostgreSQL<br/>source of truth")]
        RD[("Redis<br/>pub/sub · cache · queues · presence")]
    end

    FE -- "HTTPS / REST" --> API
    FE <-- "WebSocket" --> WS
    API -- "Prisma (tx: data + outbox)" --> PG
    RELAY -- "poll unpublished events" --> PG
    RELAY -- "PUBLISH board:{id}" --> RD
    RD -- "SUBSCRIBE" --> WS
    API -- "enqueue jobs" --> RD
    RD -- "dequeue" --> WORKER
    WORKER --> PG
    API -- "cache / rate limit" --> RD
    WS -- "presence / typing" --> RD
```

**Core idea:** PostgreSQL is the single source of truth. Redis is used for everything
fast and ephemeral (fan-out, caching, queues, presence). WebSockets are *only* a
delivery channel — all writes go through the REST API.

---

## 2. Components

| Component | Responsibility |
|---|---|
| **Next.js frontend** | Dashboard, board view, drag-and-drop. Calls REST for reads/writes; holds a Socket.io connection per open board and applies incoming events to local state. |
| **Express API** | Authentication, authorization (workspace/board roles), validation, business logic. Every mutation runs in a DB transaction. |
| **Prisma + PostgreSQL** | Type-safe access and migrations. Stores users, workspaces, tasks, activity log, outbox, notifications. |
| **Outbox relay** | Reads unpublished `OutboxEvent` rows and publishes them to Redis. Guarantees DB writes and realtime events never diverge. |
| **Redis** | Pub/sub between server instances, session/permission cache, rate limiting, BullMQ backend, ephemeral presence/typing/cursors. |
| **Socket.io gateway** | Authenticates sockets, manages rooms (`board:{id}`, `user:{id}`), forw# Synq

**Synq** is a real-time collaborative project management tool (Trello/Linear-style) built to demonstrate a production-style full-stack architecture.

Teams create Workspaces → Projects → Boards → Tasks, and see changes from teammates live, without refreshing — powered by WebSockets and Redis pub/sub.

## Tech Stack

| Layer | Tech | Purpose |
|---|---|---|
| Frontend | Next.js + TypeScript | Dashboard, boards, drag-and-drop UI |
| API | Express + TypeScript | REST API, auth, business logic |
| ORM | Prisma | Type-safe DB access + migrations |
| Database | PostgreSQL | Source of truth (users, workspaces, tasks...) |
| Cache / Realtime | Redis | Session cache, rate limiting, pub/sub, BullMQ queue backend |
| Background Jobs | BullMQ | Email/notification sending, async work |
| Realtime transport | Socket.io | Live board updates pushed to connected clients |
| Infra | Docker Compose | One-command local environment |ards Redis messages to connected clients. |
| **BullMQ workers** | Async work off the request path: emails, invite delivery, due-soon reminders, session cleanup, outbox purge. |

---

## 3. Request Lifecycle (a write)

Example: user drags a task to another column.

```mermaid
sequenceDiagram
    participant A as Client A (mover)
    participant API as Express API
    participant PG as PostgreSQL
    participant R as Outbox Relay
    participant RD as Redis
    participant WS as Socket.io Gateway
    participant B as Client B (teammate)

    A->>A: Optimistic UI update
    A->>API: PATCH /tasks/:id/move {columnId, position, version}
    API->>API: Verify JWT + board role (EDITOR+)
    API->>PG: BEGIN
    API->>PG: UPDATE Task ... WHERE id=? AND version=?
    API->>PG: INSERT Activity (TASK_MOVED)
    API->>PG: INSERT OutboxEvent (channel board:{id})
    API->>PG: COMMIT
    API-->>A: 200 {task, version+1}
    R->>PG: SELECT unpublished ... FOR UPDATE SKIP LOCKED
    R->>RD: PUBLISH board:{id} event
    R->>PG: SET publishedAt
    RD-->>WS: message on board:{id}
    WS-->>B: emit "task:moved"
    WS-->>A: emit "task:moved" (reconciles / ignores own echo)
    B->>B: Apply change to UI
```

Key points:

1. **Optimistic UI** — the mover sees the change instantly; rolled back on error.
2. **Optimistic concurrency** — `Task.version` makes concurrent edits safe. A stale
   write returns `409`, and the client refetches.
3. **One transaction** writes the change, the `Activity` row, and the `OutboxEvent`.
   There is no "DB updated but event lost" window.
4. **Fractional-index positions** — moving a card updates exactly one row; no
   renumbering of siblings.

---

## 4. Realtime Design

### Transport
- Socket.io, authenticated at handshake with the JWT access token.
- On connect the client joins `user:{userId}` (notifications) and, when a board is
  opened, `board:{boardId}` after the server verifies board access.

### Fan-out across instances
Each backend instance subscribes to Redis channels for the boards its sockets are in.
Because events travel through Redis pub/sub, any number of API/WS instances can run
behind a load balancer and all clients still get every event.

### Reliable delivery: transactional outbox
Publishing to Redis directly after a DB commit is a dual-write: a crash between the
two loses the event. Instead the event is stored in `OutboxEvent` in the same
transaction, and the relay publishes it afterwards (at-least-once delivery).
Clients de-duplicate by event id.

### Reconnect / resync
`Activity.id` is a monotonic `BigInt`. The client remembers its `lastEventId`; on
reconnect it asks for `GET /boards/:id/events?after=<lastEventId>` (or sends it in
the socket handshake) and the server replays missed events. If the gap is too large,
the client simply refetches the board.

### Ephemeral state (never hits Postgres)
Presence ("who's viewing"), typing indicators and live cursors are stored in Redis
with short TTLs and broadcast over sockets.

---

## 5. Authentication & Authorization

- **Access token**: short-lived JWT (stateless), sent as `Authorization: Bearer`.
- **Refresh token**: opaque, stored hashed in `Session`; rotated on use, revocable.
- **Authorization** is role-based at two levels:
  - Workspace: `OWNER / ADMIN / MEMBER / GUEST`
  - Board: `ADMIN / EDITOR / VIEWER`, plus `Board.visibility` (`PRIVATE` / `WORKSPACE`)
- `workspaceId` is denormalised onto hot tables, so most permission checks are a single
  indexed lookup. Resolved permissions are cached in Redis (short TTL, invalidated on
  membership change).
- Sockets re-use the same checks when joining a room.

---

## 6. Background Jobs (BullMQ)

| Job | Trigger | Notes |
|---|---|---|
| Send invite / notification email | Invite created, user assigned/mentioned | Retries with backoff |
| Create `Notification` rows + push to `user:{id}` | Activity events | Fan-out off the request path |
| Due-soon reminders | Repeatable cron job | Uses `Task(workspaceId, dueDate)` index |
| Expired session cleanup | Daily | Uses `Session(expiresAt)` index |
| Outbox purge | Daily | Deletes rows with `publishedAt` older than N days |
| Fractional-index rebalance | On demand | If position strings grow too long |

---

## 7. Caching & Rate Limiting (Redis)

- **Rate limiting**: sliding window per IP / user on auth and write endpoints.
- **Cache**: permission lookups and hot read models (e.g. board snapshot), invalidated
  by the same events that drive realtime.
- **Rule of thumb**: Redis may be wiped at any time without data loss; Postgres cannot.

---

## 8. Data Model Summary

```mermaid
erDiagram
    User ||--o{ WorkspaceMember : joins
    Workspace ||--o{ WorkspaceMember : has
    Workspace ||--o{ Project : contains
    Project ||--o{ Board : contains
    Board ||--o{ BoardColumn : has
    BoardColumn ||--o{ Task : holds
    Task ||--o{ Comment : has
    Task ||--o{ Attachment : has
    Task }o--o{ Label : tagged
    Task }o--o{ User : assigned
    Board ||--o{ Activity : logs
    Workspace ||--o{ OutboxEvent : emits
    User ||--o{ Notification : receives
```

Design choices worth knowing: soft delete via `archivedAt` (undo/audit), per-project
task numbers (`SYN-42`), `workspaceId` as a future sharding key, composite indexes
that match real queries. Attachments store only metadata; files live in S3/R2.

---

## 9. Deployment & Local Environment

**Local:** `docker compose up` starts PostgreSQL 16 and Redis 7
(see [`Backend/Docker-compose.yml`](../Backend/Docker-compose.yml)). The API,
workers and frontend run on the host in dev mode.

**Production shape (target):**

```mermaid
flowchart LR
    U[Users] --> LB[Load Balancer / CDN]
    LB --> FE[Next.js]
    LB --> A1[API + Socket.io #1]
    LB --> A2[API + Socket.io #2]
    A1 & A2 --> PGP[(Managed Postgres)]
    A1 & A2 <--> RDP[(Managed Redis)]
    W[Workers: BullMQ + Outbox relay] --> PGP
    W --> RDP
```

- API/WS instances are stateless and horizontally scalable (Redis pub/sub handles
  cross-instance fan-out; sticky sessions needed only for Socket.io long-polling fallback).
- Workers scale independently from the API.
- The outbox relay uses `FOR UPDATE SKIP LOCKED`, so multiple relay instances are safe.

---

## 10. Suggested Folder Structure

```
Synq/
├── Backend/
│   ├── prisma/            # schema + migrations
│   ├── src/
│   │   ├── modules/       # auth, workspaces, projects, boards, tasks, comments...
│   │   ├── realtime/      # socket gateway, redis subscriber
│   │   ├── workers/       # bullmq processors, outbox relay
│   │   ├── middleware/    # auth, rate limit, error handling
│   │   └── lib/           # prisma client, redis client, config
│   └── Docker-compose.yml
├── Frontend/              # Next.js app
└── docs/
    └── ARCHITECTURE.md
```

---

## 11. Suggested Build Order

1. Auth (register/login/refresh) + workspace CRUD + membership roles
2. Projects, boards, columns, tasks REST API with fractional positions
3. Activity log + outbox + relay → Redis
4. Socket.io gateway: rooms, auth, board events, reconnect replay
5. Frontend board UI with drag-and-drop and optimistic updates
6. Comments, labels, assignees, attachments
7. BullMQ: emails, notifications, reminders
8. Presence/typing, rate limiting, caching, hardening
