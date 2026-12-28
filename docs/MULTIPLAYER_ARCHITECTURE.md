# PROJECT: LAST ZONE — Multiplayer Architecture Blueprint

> **Status:** Architectural preparation only. Online multiplayer networking and dedicated game servers are **not implemented** in the current single-player browser prototype. All matches currently run locally in the browser using `LocalSinglePlayerTransport`.

## 1. Client vs. Server Responsibilities

| Layer | Client (Browser / Three.js) | Authoritative Dedicated Server |
| --- | --- | --- |
| Rendering & Audio | Terrain, structures, rigs, VFX, Web Audio | None (headless Node/Go/Rust simulation) |
| Input Capture | Keyboard/mouse sampling (`ClientInputFrame`) | Validates rate limits, yaw/pitch bounds |
| Physics & Collision | Local **client-side prediction** using shared `worldData` + `physics.ts` | **Authoritative simulation** on `20 Hz` tick; reconciles mismatches |
| Ballistics & Damage | Immediate visual tracer & predicted feedback | **Lag-compensated hit validation** against rewound operative hitboxes |
| Loot & Inventory | Renders world pickups & displays `PrivateInventorySync` | Atomic pickup locks, prevents duplication, validates slot capacity |
| Safe Zone | Renders translucent zone wall & mini-map overlay | Owns canonical phase timers, centers, radii, and hazard damage |
| AI Operatives | Interpolates replicated bot states | Runs `aiBots.ts` FSM server-side to backfill empty match slots |
| Progression & `LAST COINS` | Displays cached profile & lobby UI | Persisted in backend DB (never trusted from client `localStorage`) |

## 2. Synchronized Protocol (`src/network/protocol.ts`)

- **Tick rates:** `SERVER_TICK_RATE_HZ = 20`, `CLIENT_INPUT_RATE_HZ = 60`, `INTERPOLATION_DELAY_MS = 100 ms`.
- **Upstream (`ClientToServerMessage`):** `hello`, `queue_join`, `queue_cancel`, `input` (sequence-numbered `ClientInputFrame`), `drop_item`, `ping`.
- **Downstream (`ServerToClientMessage`):** `welcome`, `match_found`, `snapshot` (`AuthoritativeMatchSnapshot`), `inventory_sync` (`PrivateInventorySync`), `kill_event`, `match_ended`, `pong`, `error`.
- **Bandwidth hygiene:**
  - Public snapshots only contain replicated transforms, stance, active weapon, health, and cosmetics.
  - Private inventories (backpack items, reserve ammo) are sent only to the owning `SessionId`.
  - World loot uses one deterministic `seed` per match plus `removedLootUids` deltas.

## 3. Matchmaking & Session Lifecycle

```text
Client                    Auth / Profile API             Matchmaker              Dedicated Game Server
  |--- login / token --------->|                             |                             |
  |<-- PlayerSession ----------|                             |                             |
  |--- queue_join (region, mode) --------------------------->|                             |
  |                                                          |--- allocate (seed, bots) -->|
  |<-- match_found (MatchAllocation) ------------------------|                             |
  |--- hello (WebSocket/WebRTC DataChannel) ---------------------------------------------->|
  |<-- snapshot @ 20Hz + inventory_sync ---------------------------------------------------|
  |--- input @ 60Hz ---------------------------------------------------------------------->|
  |<-- match_ended (authoritative placement, XP, LC) --------------------------------------|
  |                                                          |    save rewards ---> DB     |
```

## 4. Migration Path

1. Reuse pure simulation modules (`src/data/islandLayout.ts`, `src/game/worldData.ts`, `src/game/physics.ts`, `src/game/matchSystem.ts`, `src/game/aiBots.ts`, `src/game/lootSystem.ts`) directly inside a headless Node.js authoritative server process (none depend on the DOM or WebGL).
2. Implement `WebSocketMatchTransport` conforming to `IMatchTransport` in `src/network/sessionBoundary.ts`.
3. Add client-side snapshot interpolation ring buffer for remote operatives and reconciliation replay for `lastProcessedInputSeq`.
4. Move `localStorage` progression (`src/game/progression.ts`) behind authenticated REST/RPC endpoints with server-verified match reward signing.
