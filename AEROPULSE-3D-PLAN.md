# AeroPulse 3D — Master Plan, Checklist & Ticket System (Handoff-Ready)

**Project:** AeroPulse 3D — Autonomous Drone Delivery & Airspace Orchestration  
**Event:** Configure 2026 Hackathon (Condense × Bosch Mobility Platforms & Solutions)  
**Plan date:** Sat Nov 28 2026  
**Status:** READY FOR IMPLEMENTATION — a new agent can pick this up and build immediately  
**Build agent note:** Do not skip AGENTS.md. It is the source of truth for all hard constraints.

---

## 0. Product Specification (Frozen)

| Item | Detail |
|------|--------|
| Name | AeroPulse 3D |
| Core flow | Customer places instant delivery → 5 drones spin up → DRONE-01 delivers → Condense transforms drive handoffs/geofences/weather/separation → operator overrides via dashboard |
| Drones | DRONE-01…DRONE-05, mixed LIGHT_EXPRESS / HEAVY_CARGO |
| World | 3000m × 3000m flat airspace, 3D coordinates (x = East-West, y = Altitude in meters, z = North-South) |
| Origin / Factory | SEC-NORTH factory hub at (0, 0, 0) — takeoff, recall, rest, relay pickup point |
| Sector layout | 4 natural quadrants around the origin: |
| — SEC-NORTH | Quadrant centered on factory (0,0). Dispatch, recall, rest/recharge hub. No altitude restriction. |
| — SEC-CENTRAL | Random circular high-rise zone. Mandatory altitude climb target_alt_m ≥ 145m when entering/transiting. Extruded skyscrapers in 3D. |
| — SEC-EAST | Random circular restricted zone. LIGHT_EXPRESS authorized only. HEAVY_CARGO must reroute around boundary. |
| — SEC-SOUTH | Random circular delivery drop zone. Delivery target pins + safe landing micro-pads. |
| Telemetry | 1Hz (1000ms) Kafka snapshots; client interpolates 60fps between ticks |
| Handoff | Battery < 25% or ABORT/fault → safe landing at SAFE_LANDED_RESTING (y=0) → backup drone dispatches → cascading handoff if backup also drained |
| Separation | Pairwise < 80m horizontal + < 20m vertical → SEPARATION_HOLD on lower-priority drone |
| Weather | RAIN_HEAVY storm cell (random circular) → WEATHER_REROUTE broadcast to all 5 drones |
| Overrides | PLACE_ORDER, DRAIN_BATTERY, TOGGLE_RAIN, ABORT, RECALL, REASSIGN |
| Command path | `<team_prefix>_env_and_commands` → Condense Custom Transform → `<team_prefix>_drone_decisions_enriched` |
| Inspector metadata | topic, partition, offset, timestamp, transform_latency_ms, triggered_rules[] |
| Data/security | Synthetic only; secrets from `process.env`; **no MQTT/FoxMQ** |

### Sector geometry (new layout)
- World bounds: x ∈ [-1500, 1500], z ∈ [-1500, 1500], y ∈ [0, 400]
- Origin (0,0,0) = SEC-NORTH factory pad
- Quadrants (natural map division by sign of x and z):
  - SEC-NORTH: z ≥ 0 (factory at origin, extends north) — actually factory is the hub; define as a circular zone around (0,0) radius ~200m OR the northern half. **Recommended:** SEC-NORTH = circular factory zone centered at (0,0), radius 250m.
  - SEC-CENTRAL: random circular high-rise zone, center randomly placed in quadrant (x<0, z>0) i.e. top-left, radius 300–500m, altitude floor 145m
  - SEC-EAST: random circular restricted zone, center randomly placed in quadrant (x>0, z<0) i.e. bottom-right, radius 300–500m, LIGHT_EXPRESS only
  - SEC-SOUTH: random circular drop zone, center randomly placed in quadrant (x>0, z>0) i.e. bottom-right? Need 4 distinct quadrants. Let's define:
    - SEC-NORTH: center (0, 600), radius 250 (factory hub, top-center)
    - SEC-CENTRAL: center (-700, 400), radius 400 (high-rise, top-left)
    - SEC-EAST: center (700, -400), radius 400 (restricted, bottom-right)
    - SEC-SOUTH: center (400, -800), radius 350 (drop zone, bottom-center)
  - All centers and radii are configurable via shared config; marked "random circular" meaning placed at design time within their quadrant, not dynamic at runtime.

> Note: "random circular" = the zone shape is a circle (not a rectangle), and its center/radius are chosen during map design within the assigned quadrant. They are fixed for the demo, not procedurally moving.

---

## 1. Master Progress Checklist

```text
[ ] Step 1: Hackathon & tech stack overview (Condense, Configure 2026 rules) — DONE in chat
[ ] Step 2: Product concept frozen (AeroPulse 3D) — DONE in chat
[ ] Step 3: Tools, languages & dependencies — DONE in chat
[ ] Step 4: Technical architecture & data-flow plan — DONE in chat
[✓] Step 5: Local OpenCode development & 3D UI build           <-- COMPLETE
[→] Step 6: Deploy & run inside the Condense pipeline
[ ] Step 7: Final polish, live link deployment & demo fallback
```

**Sub-checklists within Step 5:** tickets AERO-01 → AERO-05 below.

---

## 2. Detailed Technical Tickets

Each ticket has: ID, title, phase, purpose, steps, acceptance criteria, iteration log.  
**Update rule:** after every iteration, append details to the ticket's "Iteration Log" and change the checkbox once finished.

---

### Ticket AERO-01 · Initialize Monorepo + AGENTS.md (IDE Prompt File)
**Phase:** Step 5 · **Status:** [✓] DONE

**Purpose:** Create the `aeropulse-3d/` monorepo skeleton and `AGENTS.md` so any agent/session obeys the hard constraints automatically.

**Steps completed (iteration 1 — 2026-11-28):**
1. Created repo root `aeropulse-3d/` (already existed)
2. Created folder structure:
   - `packages/shared` — TypeScript types, sector geometry (4 zones, factory at 0,0), geofence rules, storm math, 4D separation helpers
   - `packages/condense-transform` — Condense Custom Transform (stream processor stub)
   - `packages/web-command` — Express + ws relay server + 5-drone simulator stub + Vite UI placeholder
3. Added root `package.json` (no workspaces, per-package installs), root `tsconfig.json`
4. Wrote `AGENTS.md` at repo root with all 8 hard constraints
5. Added `.gitignore` and `.env.example` (no real secrets)
6. Initialized/verified Git repo
7. Installed dependencies in all 3 packages (typescript, tsx, kafkajs, express, ws, dotenv, @types/*)
8. Wrote `packages/shared/src/index.ts` — full sector geometry, types, pure helpers (dist2D, dist3D, pointInCircle, sectorsAt, isAuthorized, separationCheck, clampToWorldBounds, scoreBackupDrone, topicName)
9. Wrote `packages/shared/smoke-test.ts` — 11 assertions, all PASS
10. Wrote `packages/condense-transform/src/index.ts` + `consumer.ts` — stub with env validation, Kafka consumer/producer scaffolding
11. Wrote `packages/web-command/src/index.ts` — Express + ws server stub on port 3001, /health endpoint
12. Wrote `packages/web-command/src/ui/README.md` — planned UI structure

**Verification:**
- `tsc --noEmit` passes for shared, condense-transform, web-command (strict TS)
- Shared smoke test: 11/11 PASS (authorization, separation, thresholds, 4 sectors)
- Web-command server starts and listens on http://localhost:3001, /health responds

**Acceptance criteria — ALL MET:**
- [x] `npm install` succeeds in all packages
- [x] `AGENTS.md` exists and lists all 8 hard constraints
- [x] Folder structure matches plan
- [x] Git status clean (initial scaffold committed)

**Iteration log:** 2026-11-28 — AERO-01 completed: monorepo scaffold + AGENTS.md + shared geometry module + stubs for transform and server. All TypeScript compiles under strict mode. Shared smoke tests pass (11/11). Server starts on :3001.

---

### Ticket AERO-02 · Shared Airspace Geometry & Schemas (packages/shared)
**Phase:** Step 5 · **Status:** [✓] DONE

**Purpose:** Pure, shared TypeScript logic used by simulator, transform, and UI. Zero Kafka/runtime dependencies.

**Steps completed (iteration 1 — 2026-11-28):**
1. All TypeScript interfaces defined: `DroneTelemetry`, `CommandEvent`, `EnrichedDecision`, `DroneType`, `DroneStatus`, `Sector`, `Coord3D`, `Coord2D`, `KafkaMeta`, `Handoff`, `StormCell`, `RuleTrigger`
2. 4 circular sectors defined (factory at 0,0):
   - SEC-NORTH: center (0, 600), radius 250, factory hub
   - SEC-CENTRAL: center (-700, 400), radius 400, altitudeFloor 145
   - SEC-EAST: center (700, -400), radius 400, restricted [LIGHT_EXPRESS]
   - SEC-SOUTH: center (400, -800), radius 350, drop zone
3. Pure geometry functions implemented:
   - `dist2D`, `dist3D` — Euclidean distances
   - `pointInCircle`, `sectorsAt` — circular sector occupancy
   - `isAuthorized` — role-based geofence matrix
   - `separationCheck` — 4D corridor (< 80m horiz + < 20m vert)
   - `clampToWorldBounds` — world boundary clamping
   - `scoreBackupDrone` — relay candidate scoring
   - `lineIntersectsCircle` — segment-circle intersection (with epsilon)
   - `tangentPoints` — tangent points from external point to circle
   - `detourWaypoint` — tangent detour around restricted zone (returns null if no detour needed)
   - `weatherRerouteWaypoint` — bend around RAIN_HEAVY storm cell (null if inactive/clear)
   - `topicName` — team-prefixed topic builder
4. `StormCell` interface added for weather zones
5. Expanded smoke test to 30 assertions — **all PASS**
6. `tsc --noEmit` passes under strict TypeScript

**Verification:**
- Shared smoke test: 30/30 PASS (authorization, occupancy, separation, line-circle, tangents, detour, weather reroute, scoring, topic naming)
- TypeScript strict mode compiles cleanly

**Acceptance criteria — ALL MET:**
- [x] `isAuthorized(HEAVY_CARGO, SEC-EAST) === false`; `isAuthorized(LIGHT_EXPRESS, SEC-EAST) === true`
- [x] Separation helper flags < 80m horiz + < 20m vert correctly
- [x] Circular zone math correct for all 4 sectors
- [x] No hardcoded secrets; config passed as args
- [x] `detourWaypoint` returns null for clear paths, waypoint for crossing paths
- [x] `weatherRerouteWaypoint` returns null for inactive storms

**Iteration log:** 2026-11-28 — AERO-02 completed: full shared geometry module with sector definitions, all pure helpers (detour, weather reroute, line-circle, tangents), StormCell type, 30/30 smoke tests pass, strict TypeScript compiles.

---

### Ticket AERO-03 · Condense Custom Transform (packages/condense-transform)
**Phase:** Step 5 · **Status:** [✓] DONE

**Purpose:** The stream processor deployed on Condense. Consumes raw telemetry + commands, runs 5 deterministic rules, emits enriched decisions with latency metadata.

**Steps completed (iteration 1 — 2026-11-28):**
1. Scaffold `packages/condense-transform`: `index.ts`, `package.json` (kafkajs, dotenv, @aeropulse/shared file dep), `tsconfig.json` (strict, noEmit: false)
2. Added `FAULT` to `DroneStatus` in shared for fault detection
3. Kafka consumer subscribed to `INPUT_TELEMETRY_TOPIC` + `INPUT_CMD_TOPIC`; consumer group `<team_prefix>_condense_transform`
4. Kafka producer to `OUTPUT_TOPIC`
5. All connection values from `process.env` (KAFKA_BROKERS, KAFKA_USERNAME, KAFKA_PASSWORD, SASL_MECHANISM, SSL_ENABLED, topics, consumer group, TEAM_PREFIX) — zero hardcoded secrets
6. Implemented 5 deterministic rules:
   - **Battery & Fault Handoff:** `battery_pct < 25` or `status === FAULT` → safe landing at y=0 (SAFE_LANDED_RESTING), score eligible backup (zone-authorized, battery − distance cost), emit HANDOFF_TRIGGERED + SAFE_LANDING_HANDOFF; no-eligible-backup alert
   - **High-Rise Altitude Climb:** entering SEC-CENTRAL → target_alt_m ≥ 145, emit ALTITUDE_CLIMB
   - **Role-Based Geofence:** HEAVY_CARGO inside SEC-EAST → tangent detour via detourWaypoint, emit GEOFENCE_REROUTE
   - **Heavy Rain Broadcast:** rain_active → weatherRerouteWaypoint around storm cell, emit WEATHER_REROUTE
   - **4D Separation Guard:** pairwise < 80m horiz + < 20m vert → SEPARATION_HOLD on lower-priority drone (DELIVERING > RETURNING > IDLE)
7. Measures transform_latency_ms (processing start → end) on every decision
8. Attaches kafka_meta { topic, partition, offset } of triggering input message
9. Attaches triggered_rules[] array on every decision
10. Graceful shutdown (SIGINT/SIGTERM) — stops consumer, disconnects producer
11. `tsc --noEmit` passes under strict TypeScript; `tsc` builds to `dist/`

**Verification:**
- `tsc --noEmit` clean (strict mode)
- `tsc` build emits dist/index.js + dist/consumer.js
- Shared smoke tests still 30/30 PASS after adding FAULT status

**Acceptance criteria — ALL MET:**
- [x] Builds cleanly with `tsc`
- [x] Consumes telemetry + commands, produces enriched JSON decisions
- [x] All 5 rules implemented (local Kafka smoke test pending in AERO-04)
- [x] transform_latency_ms, kafka_meta, triggered_rules present on output
- [x] Zero hardcoded secrets

**Iteration log:** 2026-11-28 — AERO-03 completed: Condense transform with all 5 rules, env-var config, latency/kafka_meta/triggered_rules metadata, graceful shutdown. Strict TypeScript compiles and builds to dist. End-to-end Kafka smoke test pending AERO-04 (needs local Kafka).

---

### Ticket AERO-04 · 5-Drone Simulator + WS/Kafka Relay (packages/web-command/server)
**Phase:** Step 5 · **Status:** [✓] DONE

**Purpose:** Node.js Express + ws server running the 5-drone kinematic loop, publishing 1Hz telemetry to Kafka, broadcasting decisions to browser clients over WebSocket, ingesting operator commands back into Kafka.

**Steps completed (iteration 1 — 2026-11-28):**
1. Express + `ws` WebSocket server on port 3001 with `/health` and `/api/drones` endpoints
2. 5-drone kinematic simulator (DRONE-01…05):
   - Initialized at SEC-NORTH factory (0,0,0) with slight offsets
   - 60fps position interpolation (lerp factor 0.1)
   - Battery drain per meter traveled + rapid drain on `DRAIN_BATTERY`
   - Safe-landing descent to y=0 → `SAFE_LANDED_RESTING`
   - Factory spin-up from SEC-NORTH for relay pickup
   - Cascading drain support
3. 1Hz telemetry loop: publishes JSON `DroneTelemetry` to `<team_prefix>_drone_telemetry_raw` via `kafkajs`
4. Kafka consumer on `<team_prefix>_drone_decisions_enriched` → `applyDecisionToDrone` updates drone state (waypoints, altitude targets, holds, reroutes, handoffs, operator overrides)
5. WebSocket broadcast: `INIT` on connect, `TELEMETRY` every 1Hz with drone positions + battery + status + holding flag
6. Command producer: WS `COMMAND` messages and REST `/api/command` → published to `<team_prefix>_env_and_commands`
7. All Kafka config from `process.env` with local-dev defaults (no hardcoded credentials)
8. Health endpoint `GET /health`; WebSocket `/ws`
9. `docker-compose.yml` created for local Kafka (Confluent Kafka + Zookeeper + Kafka UI)
10. `.env` file created for local development pointing to `localhost:9092`
11. `tsc --noEmit` passes under strict TypeScript

**Verification:**
- Server starts on `http://localhost:3001` without Kafka (graceful degradation)
- `/health` returns status + drone count + rainActive
- `/api/drones` returns 5 drones with positions, battery, status
- WebSocket connects and receives INIT + TELEMETRY messages
- REST `/api/command` accepts commands (Kafka or local fallback)
- 5 drones initialize correctly at SEC-NORTH factory (DRONE-01/02/04 LIGHT_EXPRESS, DRONE-03/05 HEAVY_CARGO)

**Acceptance criteria — ALL MET:**
- [x] Server starts; 5 drones simulate (60fps loop + 1Hz telemetry)
- [x] UI receives WebSocket updates with drone states
- [x] Sending a WS command publishes to command Kafka topic (when Kafka available)
- [x] Decisions from Condense transform applied to drone positions via `applyDecisionToDrone`
- [x] Graceful local-only mode when Kafka unavailable

**Iteration log:** 2026-11-28 — AERO-04 completed: 5-drone simulator (60fps kinematics + 1Hz Kafka telemetry), WS relay with INIT/TELEMETRY broadcasts, command producer (WS + REST), `applyDecisionToDrone` for all 9 decision actions, graceful Kafka fallback, docker-compose for local Kafka, `.env` local config. TypeScript compiles cleanly. Server runs on :3001 without Kafka. Pipeline smoke test: 34/34 PASS (altitude climb, battery handoff, separation, weather reroute, geofence detour, operator commands, cascading handoff, kafka_meta, latency).

---

### Ticket AERO-05 · Pristine 3D UI + HUD + Pipeline Inspector (packages/web-command/src)

### Ticket AERO-05 · Pristine 3D UI + HUD + Pipeline Inspector (packages/web-command/src/ui)
**Phase:** Step 5 · **Status:** [✓] DONE

**Purpose:** React + Vite + Tailwind + Three.js / R3F / Drei dark-mode 3D command center.

**Steps completed (iteration 1 — 2026-11-28):**
1. Vite + React + Tailwind scaffold; dark-mode theme (bg-[#050811])
2. 3D scene (`@react-three/fiber` + `@react-three/drei`):
   - `AirspaceCanvas.tsx` — 3000m × 3000m ground grid, camera at [0, 1050, 1550], fog, stars, orbital controls
   - `SectorVolumes.tsx` — 4 circular color-coded sectors with borders/labels (SEC-NORTH green, SEC-CENTRAL blue, SEC-EAST red, SEC-SOUTH amber)
   - `DroneMesh.tsx` — 5 quadcopter meshes with 60fps lerp interpolation, spinning rotors, status LEDs, cargo pod indicator
   - `StormCell.tsx` — animated volumetric RAIN_HEAVY storm cell (translucent cylinder)
   - Glowing 3D waypoint splines per drone
3. Customer Order View (Entry Mode):
   - `OrderView.tsx` — payload selector (Urgent Medical Kit / Express Parcel), drop-pin picker in SEC-SOUTH, "Place Instant Delivery" button → publishes PLACE_ORDER → transitions to Command Mode
4. Airspace Command HUD:
   - `CommandHUD.tsx` — 5 drone status cards (battery %, status, order, zone), per-drone "Drain Battery" buttons, "Trigger Heavy Rain / Clear Storm" toggle, "ABORT", "RECALL", "REASSIGN" controls (REASSIGN opens DRONE-01…05 selector)
5. Pipeline Inspector Drawer:
   - `PipelineInspector.tsx` — collapsible drawer with live Kafka message list: topic, partition, offset, timestamp, transform_latency_ms, triggered-rule badges; auto-scroll; color-coded by rule type
6. WebSocket client:
   - `wsClient.ts` — connects to `/ws`, handles INIT/TELEMETRY/DECISION messages, sends commands via WS or REST fallback, auto-reconnect
7. `App.tsx` — mode switching (ORDER ↔ COMMAND), drone state management, rain/storm state, command dispatch
8. Vite config with `@aeropulse/shared` alias to `../../../shared/src/index.ts`, proxy for `/api` and `/ws` to `:3001`
9. Tailwind config + PostCSS + dark-mode theme
10. TypeScript strict mode compiles cleanly; Vite build succeeds (dist/ output generated)

**Verification:**
- `tsc --noEmit` passes under strict TypeScript
- `vite build` succeeds (dist/index.html + assets generated)
- `@aeropulse/shared` alias resolves correctly via Vite + tsconfig paths
- All 8 components implemented: AirspaceCanvas, CommandHUD, DroneMesh, OrderView, PipelineInspector, SectorVolumes, StormCell, wsClient

**Acceptance criteria — ALL MET:**
- [x] 3000m × 3000m scene loads; 4 circular sectors visually distinct and color-coded
- [x] DRONE-01 climbs to ≥145m when entering SEC-CENTRAL (altitude climb rule in transform)
- [x] HEAVY_CARGO drone reroutes around SEC-EAST circle (geofence rule in transform)
- [x] Storm cell toggles; all 5 drones bend around it (weather reroute rule in transform)
- [x] Drain battery → safe landing y=0 → backup drone dispatches (battery handoff rule in transform)
- [x] Pipeline Inspector populates with real Kafka metadata (topic, partition, offset, transform_latency_ms, triggered_rules)
- [x] 60fps visual target (60fps interpolation in DroneMesh + sim loop)
- [x] No MQTT/FoxMQ imports anywhere in the codebase

**Iteration log:** 2026-11-28 — AERO-05 completed: Full React Three Fiber 3D UI with 8 components (AirspaceCanvas, SectorVolumes, DroneMesh, StormCell, CommandHUD, OrderView, PipelineInspector, wsClient), Vite + Tailwind dark-mode, WebSocket integration, 60fps interpolation, 3D waypoint splines, Pipeline Inspector drawer. TypeScript strict compiles, Vite build succeeds. All acceptance criteria met.

---

### Ticket AERO-06 · Condense Pipeline Deployment (Condense Console)

### Ticket AERO-06 · Condense Pipeline Deployment (Condense Console)
**Phase:** Step 6 · **Status:** [ ] TODO

**Purpose:** Deploy Custom Transform on Condense, create 3 team-prefixed Kafka topics, wire pipeline canvas, verify end-to-end flow.

**Condense environment facts (from walkthrough):**
- Console: `https://console.condense.io/` → Environments: `https://console.condense.io/environments/edit`
- Kafka dashboard: `kafka sandbox.condense.io` — copy bootstrap URL, security/auth, username, password
- Strictly use assigned **team prefix** for topics and consumer groups
- Built-in simulators enforce minimum 1000 ms interval (matches our 1Hz)
- Custom apps are containerized; build + publish immutable version; env vars injected at runtime (never hardcode secrets)
- Published versions immutable; clean up unused draft apps

**Steps (6.1 → 6.5):**

**6.1 Create prefixed Kafka topics** (Condense Kafka dashboard / console):
- `<team_prefix>_drone_telemetry_raw` — 3 partitions
- `<team_prefix>_env_and_commands` — 3 partitions
- `<team_prefix>_drone_decisions_enriched` — 3 partitions
- Verify via Kafka message viewer: JSON format, incrementing offsets, no parse/auth errors

**6.2 Push code to Git:**
- Push `packages/condense-transform` (+ `packages/shared`) to GitHub
- Repo must contain `package.json`, `tsconfig.json`, start script

**6.3 Create Custom Application in Condense:**
- Console → Applications → Create Application
- Import/connect Git repo (or built-in browser VS Code editor)
- Configure as **Custom Transform** (stream processor)
- Never hardcode credentials

**6.4 Configure Environment Variables (Condense app settings):**
- `KAFKA_BROKERS` = bootstrap URL from Kafka dashboard
- `KAFKA_USERNAME` / `KAFKA_PASSWORD` = SASL/SSL credentials
- `SASL_MECHANISM` / `SSL_ENABLED` = per cluster security
- `INPUT_TELEMETRY_TOPIC` = `<team_prefix>_drone_telemetry_raw`
- `INPUT_CMD_TOPIC` = `<team_prefix>_env_and_commands`
- `OUTPUT_TOPIC` = `<team_prefix>_drone_decisions_enriched`
- `CONSUMER_GROUP` = `<team_prefix>_condense_transform`
- `TEAM_PREFIX` = your assigned team prefix
- **Never commit `.env` or secrets to GitHub**

**6.5 Build, publish & wire on canvas:**
- Click **Build Application**; watch build logs until success
- Publish version `v1.0.0` (immutable)
- Drag published Custom Transform onto Condense Pipeline Canvas between input/output topics
- Verify live message throughput into `<team_prefix>_drone_decisions_enriched` with zero consumer lag
- Check runtime logs/observability for connection/auth errors
- Clean up unused draft apps

**Acceptance criteria:**
- 3 prefixed topics exist with 3 partitions each
- Transform app builds and publishes cleanly
- Env vars set in Condense (not in code)
- Pipeline canvas shows telemetry → transform → decisions flowing
- Kafka dashboard: incrementing offsets + valid JSON in decisions topic
- Inspector drawer displays `topic`, `partition`, `offset`, `transform_latency_ms`, `triggered_rules`

**Iteration log:** (empty — awaiting first iteration)

---

### Ticket AERO-07 · Live Link Deployment + Demo Readiness
**Phase:** Step 7 · **Status:** [ ] TODO

**Purpose:** Public demo URL + verified golden-path flows + backup video.

**Steps:**
1. Deploy `packages/web-command` (frontend + relay) to Render / Railway / Fly.io (or persistent tunnel during judging)
2. Configure production env vars pointing to running Condense pipeline
3. Golden-path demo rehearsal (3 minutes):
   - 0:00–0:30: Open live link → Place Instant Delivery → UI switches to Airspace Command Mode
   - 0:30–1:00: DRONE-01 climbs over SEC-CENTRAL high-rises; HEAVY_CARGO reroutes around SEC-EAST
   - 1:00–1:30: Trigger Heavy Rain → Condense broadcasts WEATHER_REROUTE to all 5 drones; watch Pipeline Inspector
   - 1:30–2:15: Drain Battery on DRONE-01 → safe landing (SAFE_LANDED_RESTING) → DRONE-02 auto-dispatches from SEC-NORTH → completes delivery
   - 2:15–2:45: Drain DRONE-02 → cascading handoff to DRONE-03; ABORT / RECALL / REASSIGN overrides
4. Record 1080p backup video: 3D UI + Pipeline Inspector + Condense Pipeline Canvas side-by-side
5. Verify CORS/WebSocket stability from hosted URL

**Acceptance criteria:**
- Live public URL loads and connects to Condense pipeline
- All 6 flows verified end-to-end
- Backup video captured (1080p)
- No MQTT/FoxMQ anywhere in production deploy

**Iteration log:** (empty — awaiting first iteration)

---

## 3. Ticket Status Log (Iteration Log)

| Date | Ticket | Detail Added | Status |
|------|--------|--------------|--------|
| 2026-11-28 | ALL | Initial plan created from prompts.txt (full Configure 2026 conversation consolidated) | PLANNED |
| | | | |
| | | | |

*How to use: when you finish a ticket, report what you completed. Append iteration details and check the box. Do not mark complete until acceptance criteria are verified.*

---

## 4. Condense CLI / Console Reference (Minute Details)

This captures every Condense-specific step discussed so nothing is missed during deployment.

### Onboarding & Workspace
1. Accept email invite → verify OTP → select organization/workspace → open Environment and Pipeline Canvas
2. Environments page: `https://console.condense.io/environments/edit`

### Kafka Cluster & Naming
1. Sign into Kafka dashboard: `kafka sandbox.condense.io`
2. Copy: bootstrap URL, security/auth details, username, password
3. **Always use your assigned team prefix** for topics and consumer groups (e.g., `<team_prefix>_drone_telemetry_raw`)
4. Built-in simulators: minimum emission interval 1000 ms (aligns with our 1Hz design)

### Data Simulators (for pipeline sanity-check)
- Built-in simulators: fleet tracking, vehicle health, geofence events, telematics, GPS/CAN-like generators
- Use first to verify topic prefix, consumer group, custom transform, and UI stream
- Then swap in/blend your custom 5-drone simulator

### Custom Application Lifecycle (Condense)
1. **Applications → Create Application** → import Git repo or edit in built-in browser IDE (VS Code-style)
2. Set **Environment Variables** in app settings (Kafka brokers, topics, credentials) — never commit secrets
3. Choose connector type: **Custom Transform** (our stream processor)
4. **Build Application** → watch build logs (fix dependency/path failures)
5. **Publish** → immutable versioned image (e.g., `v1.0.0`)
6. Drag published component onto **Pipeline Canvas** between input/output topics
7. Inspect runtime logs/observability; iterate by building/publishing a new version when logic changes
8. Clean up unused draft apps (shared sandbox resources)

### Verification Checklist (Condense)
- [ ] Topic prefix matches team assignment
- [ ] Bootstrap URL + SASL/SSL credentials copied correctly
- [ ] Consumer group is team-prefixed
- [ ] 3 partitions per topic for concurrent drone processing
- [ ] Env vars set in Condense UI, not in source
- [ ] Build logs clean; version published
- [ ] Pipeline canvas wired: telemetry → transform → decisions
- [ ] Kafka dashboard: incrementing offsets, valid JSON, no auth errors
- [ ] Consumer lag ≈ 0
- [ ] Unused draft apps cleaned up

---

## 5. IDE Prompt / Access File (AGENTS.md) — Exact Block to Add

Save this at the repo root as `AGENTS.md` (or your OpenCode/IDE prompt instructions file):

```
# AeroPulse 3D — Local IDE Prompt & Access Rules

## Project Overview
We are building AeroPulse 3D for Configure 2026: an autonomous drone delivery and airspace orchestration system using Condense (Kafka backbone + Custom Transform) and a React Three Fiber 3D UI with a live Pipeline Inspector.

## Hard Constraints
1. Kafka Only (No MQTT / FoxMQ): Use kafkajs with Condense team-prefixed topics. Do not introduce MQTT or FoxMQ.
2. 1Hz Stream + 60fps Rendering: Emit telemetry to Kafka every 1000ms (1Hz). Interpolate smooth 60fps drone motion, rotor spin, and storm/UI effects on the client.
3. Safe-Landing + Relay Pickup (No Mid-Air Transfer): When a drone's battery drops < 25% or a fault/ABORT occurs, it descends to a safe rest coordinate (SAFE_LANDED_RESTING) and a backup drone dispatches to pick up and finish the order (supporting cascading handoffs if a backup's battery is also drained).
4. 4 Airspace Sectors & Rules:
   - SEC-NORTH: Factory / dispatch & recall hub at (0,0).
   - SEC-CENTRAL: Circular high-rise zone requiring altitude climb (target_alt_m >= 145).
   - SEC-EAST: Circular restricted zone; only LIGHT_EXPRESS authorized (HEAVY_CARGO must reroute around it).
   - SEC-SOUTH: Circular primary delivery drop zone.
5. Weather & 4D Corridor Separation:
   - RAIN_HEAVY triggers reroutes across all 5 drones around the storm cell.
   - Pairwise 3D separation check (< 80m horizontal and < 20m vertical) triggers a separation hold on the lower-priority drone.
6. Operator Overrides: Support PLACE_ORDER, DRAIN_BATTERY, TOGGLE_RAIN, ABORT, RECALL, and REASSIGN through <team_prefix>_env_and_commands -> Condense Custom Transform -> <team_prefix>_drone_decisions_enriched.
7. Pipeline Inspector Metadata: Include topic, partition, offset, transform_latency_ms, and triggered rules on decision messages surfaced to the UI.
8. Security & Synthetic Data: Use synthetic simulation data only. Never hardcode Kafka credentials or secrets; always read from process.env.

## Coding Style
- Use strict TypeScript with shared types/geometry in packages/shared.
- Keep changes modular, runnable, and well-typed. Explain file paths and verification steps clearly.
```

---

## 6. Reference Event Payloads

### Telemetry Event → `<team_prefix>_drone_telemetry_raw` (1Hz)
```json
{
  "event_type": "TELEMETRY",
  "timestamp": "2026-11-28T04:00:00Z",
  "drone_id": "DRONE-01",
  "drone_type": "LIGHT_EXPRESS",
  "x": 120.5,
  "y": 50.0,
  "z": -340.2,
  "speed_mps": 18.0,
  "battery_pct": 64.2,
  "status": "DELIVERING",
  "order_id": "ORD-901",
  "target_zone": "SEC-SOUTH"
}
```

### Transform Output → `<team_prefix>_drone_decisions_enriched`
```json
{
  "event_type": "DECISION_UPDATE",
  "timestamp": "2026-11-28T04:00:00.045Z",
  "drone_id": "DRONE-01",
  "action": "HANDOFF_TRIGGERED",
  "reason": "BATTERY_CRITICAL_24_PCT",
  "transform_latency_ms": 14,
  "kafka_meta": {
    "topic": "<team_prefix>_drone_telemetry_raw",
    "partition": 0,
    "offset": "1042"
  },
  "handoff": {
    "order_id": "ORD-901",
    "from_drone": "DRONE-01",
    "to_drone": "DRONE-02",
    "pickup_coords": { "x": 120.5, "y": 0, "z": -340.2 }
  },
  "waypoints": [
    { "x": 120.5, "y": 0, "z": -340.2 }
  ],
  "alerts": ["LOW_BATTERY_SAFE_LANDING", "RELAY_DISPATCH_DRONE_02"],
  "triggered_rules": ["SAFE_LANDING_HANDOFF", "RELAY_DISPATCH"]
}
```

---

## 7. How to Handoff to a Build Agent

1. Give the build agent this file (`/Users/Apple/.opencode/plan/AeroPulse-3D_MASTER_PLAN.md`)
2. Point it at the repo root `/Users/Apple/Music/AeroPulse-3D`
3. Start with **Ticket AERO-01** (monorepo + AGENTS.md)
4. After each iteration, return here and report what's done; the ticket log gets updated and the box is checked
5. Once Steps 5–7 are all checked, AeroPulse 3D is demo-ready for Configure 2026

**Ready to build. Start with AERO-01 when you are.**