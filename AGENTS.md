# AeroPulse 3D — Local IDE Prompt & Access Rules

## Project Overview
We are building **AeroPulse 3D** for Configure 2026: an autonomous drone delivery and airspace orchestration system using **Condense** (Kafka backbone + Custom Transform) and a **React Three Fiber 3D UI** with a live **Pipeline Inspector**.

## Hard Constraints (Do Not Violate)
1. **Kafka Only (No MQTT / FoxMQ):** Use `kafkajs` with Condense team-prefixed topics. Do not introduce MQTT or FoxMQ dependencies anywhere in the repo.
2. **1Hz Stream + 60fps Rendering:** Emit telemetry to Kafka every `1000ms` (`1Hz`). Interpolate smooth `60fps` drone motion, rotor spin, and storm/UI effects on the client. Do not put 30ms physics loops inside Kafka.
3. **Safe-Landing + Relay Pickup (No Mid-Air Transfer):** When a drone's battery drops `< 25%` or a fault/`ABORT` occurs, it descends to a safe rest coordinate (`SAFE_LANDED_RESTING`, `y = 0`) and a backup drone dispatches to pick up and finish the order (supporting cascading handoffs if a backup's battery is also drained).
4. **4 Airspace Sectors & Rules:**
   - `SEC-NORTH`: Factory / dispatch & recall hub at `(0, 0, 0)`.
   - `SEC-CENTRAL`: Circular high-rise zone requiring altitude climb (`target_alt_m >= 145`).
   - `SEC-EAST`: Circular restricted zone; only `LIGHT_EXPRESS` authorized (`HEAVY_CARGO` must reroute around it).
   - `SEC-SOUTH`: Circular primary delivery drop zone.
5. **Weather & 4D Corridor Separation:**
   - `RAIN_HEAVY` triggers reroutes across all 5 drones around the storm cell.
   - Pairwise 3D separation check (`< 80m` horizontal and `< 20m` vertical) triggers a separation hold on the lower-priority drone.
6. **Operator Overrides:** Support `PLACE_ORDER`, `DRAIN_BATTERY`, `TOGGLE_RAIN`, `ABORT`, `RECALL`, and `REASSIGN` through `<team_prefix>_env_and_commands` -> Condense Custom Transform -> `<team_prefix>_drone_decisions_enriched`.
7. **Pipeline Inspector Metadata:** Include `topic`, `partition`, `offset`, `transform_latency_ms`, and triggered rules on decision messages surfaced to the UI.
8. **Security & Synthetic Data:** Use synthetic simulation data only. Never hardcode Kafka credentials or secrets; always read from `process.env`.

## Coding Style
- Use strict TypeScript with shared types/geometry in `packages/shared`.
- Keep changes modular, runnable, and well-typed. Explain file paths and verification steps clearly.
- All Kafka topic names and consumer groups must be team-prefixed (`<team_prefix>_*`).
- All secrets/connection strings must come from environment variables, never committed to Git.
