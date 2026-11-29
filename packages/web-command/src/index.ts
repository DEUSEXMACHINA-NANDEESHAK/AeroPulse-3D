// ============================================================================
// @aeropulse/web-command — 5-Drone Simulator + WS/Kafka Relay
// AeroPulse 3D — Configure 2026
//
// Key behaviours:
//   • 60fps kinematic sim with velocity-based movement (not lerp)
//   • 1Hz Kafka telemetry publish
//   • Rain toggle publishes to Kafka; rain spawns in FLIGHT CORRIDORS (not sectors)
//   • Dead drones (battery < BATTERY_DEAD_PCT) cannot be reassigned
//   • Drones navigate AROUND rain circles via arc waypoint queue
//   • Safe-land + relay handoff on battery < BATTERY_CRITICAL_PCT
// ============================================================================

import {
  DroneTelemetry,
  EnrichedDecision,
  CommandEvent,
  DroneStatus,
  DroneType,
  DRONE_IDS,
  DRONE_TYPES,
  DRONE_BATTERY_PROFILES,
  DRONE_BATTERY_DRAIN_SPEED,
  BATTERY_CRITICAL_PCT,
  BATTERY_DEAD_PCT,
  SECTORS,
  FACTORY_ORIGIN,
  MAX_SPEED_MPS,
  ACCELERATION_MPS2,
  BATTERY_DRAIN_PER_METER,
  canEnterZone,
  dist3D,
  dist2D,
  separationCheck,
  scoreBackupDrone,
  SEPARATION_HORIZ_M,
  SEPARATION_VERT_M,
  HIGH_RISE_ALT_M,
  Coord3D,
} from "../../shared/src/index";
import express from "express";
import { createServer } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { Kafka, Producer, Consumer, logLevel, EachMessagePayload } from "kafkajs";
import dotenv from "dotenv";

dotenv.config({ path: "../../.env" });

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------
const TEAM_PREFIX = process.env.TEAM_PREFIX || "aeropulse";
const INPUT_TELEMETRY_TOPIC = process.env.INPUT_TELEMETRY_TOPIC || `${TEAM_PREFIX}_drone_telemetry_raw`;
const INPUT_CMD_TOPIC = process.env.INPUT_CMD_TOPIC || `${TEAM_PREFIX}_env_and_commands`;
const OUTPUT_TOPIC = process.env.OUTPUT_TOPIC || `${TEAM_PREFIX}_drone_decisions_enriched`;
const CONSUMER_GROUP = process.env.CONSUMER_GROUP || `${TEAM_PREFIX}_web_command`;
const PORT = Number(process.env.PORT || 3001);

const brokers = (process.env.KAFKA_BROKERS || "localhost:9092").split(",").map((s) => s.trim());

const kafka = new Kafka({
  clientId: "aeropulse-web-command",
  brokers,
  ssl: process.env.SSL_ENABLED === "true",
  sasl:
    process.env.SASL_MECHANISM && process.env.KAFKA_USERNAME && process.env.KAFKA_PASSWORD
      ? { mechanism: process.env.SASL_MECHANISM as any, username: process.env.KAFKA_USERNAME, password: process.env.KAFKA_PASSWORD }
      : undefined,
  logLevel: logLevel.INFO,
});

const producer: Producer = kafka.producer();
const consumer: Consumer = kafka.consumer({ groupId: CONSUMER_GROUP });

let kafkaReady = false;
let kafkaAttempts = 0;

// ---------------------------------------------------------------------------
// Drone kinematic state
// ---------------------------------------------------------------------------
interface SimDrone {
  drone_id: string;
  drone_type: DroneType;
  x: number;
  y: number;
  z: number;
  // Velocity vector (m/s)
  vx: number;
  vy: number;
  vz: number;
  speed_mps: number;
  battery_pct: number;
  status: DroneStatus;
  order_id?: string;
  target_zone?: string;
  last_telemetry: number;
  holding_until: number;
  // Waypoint queue — drone visits each in order
  waypoints: Coord3D[];
  // Store delivery target before altitude climb
  delivery_target?: { x: number; y: number; z: number };
  // Circular motion state for WEATHER_CIRCLE — updated each frame
  weatherCirclePhase: number;
  // Cached circle center/radius from WEATHER_CIRCLE decision
  weatherCircleCenter: { x: number; z: number };
  weatherCircleRadius: number;
  // Track if drone is currently in rain area
  in_rain: boolean;
}

const drones = new Map<string, SimDrone>();

// Initialize 5 drones at factory spread across the pad
for (const id of DRONE_IDS) {
  const idx = DRONE_IDS.indexOf(id);
  const offset = (idx - 2) * 30; // spread: -60, -30, 0, 30, 60
  drones.set(id, {
    drone_id: id,
    drone_type: DRONE_TYPES[id],
    x: offset,
    y: 0,
    z: 0,
    vx: 0, vy: 0, vz: 0,
    speed_mps: 0,
    battery_pct: DRONE_BATTERY_PROFILES[id],
    status: "IDLE",
    last_telemetry: Date.now(),
    holding_until: 0,
    waypoints: [],
    weatherCirclePhase: 0,
    weatherCircleCenter: { x: 0, z: 0 },
    weatherCircleRadius: 0,
    in_rain: false,
  });
}

console.log(`[web-command] Initialized ${drones.size} drones at FACTORY HUB`);
for (const [id, d] of drones) {
  console.log(`  ${id}: battery=${d.battery_pct}%`);
}

// ---------------------------------------------------------------------------
// Storm / rain state (fleet-wide)
// ---------------------------------------------------------------------------
let rainActive = false;
let stormCell: { id: string; center: { x: number; z: number }; radius: number; severity: "RAIN_HEAVY"; active: boolean } | null = null;

// ---------------------------------------------------------------------------
// Helper: get current target (first waypoint or final target if no waypoints)
// ---------------------------------------------------------------------------
function getCurrentTarget(drone: SimDrone): Coord3D {
  if (drone.waypoints.length > 0) {
    return drone.waypoints[0];
  }
  return { x: drone.x, y: drone.y, z: drone.z };
}

// ---------------------------------------------------------------------------
// Kinematic movement (60fps velocity-based)
// ---------------------------------------------------------------------------
function moveDrone(drone: SimDrone, dt: number): void {
  // 1. If holding, stay still
  if (drone.holding_until > Date.now()) {
    drone.vx = 0; drone.vy = 0; drone.vz = 0;
    drone.speed_mps = 0;
    return;
  }
  // Clear stale hold
  if (drone.holding_until > 0 && drone.holding_until <= Date.now()) {
    drone.holding_until = 0;
    if (drone.status === "HOLDING") drone.status = "DELIVERING";
  }

  // 2. If no waypoints and idle/resting, nothing to do
  if (drone.waypoints.length === 0) {
    drone.vx = 0; drone.vy = 0; drone.vz = 0;
    drone.speed_mps = 0;
    return;
  }

  // 3. Move toward current waypoint
  const target = drone.waypoints[0];
  const dx = target.x - drone.x;
  const dy = target.y - drone.y;
  const dz = target.z - drone.z;
  const dist = Math.hypot(dx, dy, dz);

  if (dist < 5) {
    // Reached waypoint — advance to next
    drone.x = target.x;
    drone.y = target.y;
    drone.z = target.z;
    drone.waypoints.shift();

    // Handle arrival at final destination (empty waypoints after shift)
    if (drone.waypoints.length === 0) {
      drone.vx = 0; drone.vy = 0; drone.vz = 0;
      drone.speed_mps = 0;
      // Reset rain flag if drone was in rain
      if (drone.in_rain) {
        drone.in_rain = false;
        console.log(`[web-command] ${drone.drone_id} exited rain area — resuming journey`);
      }
      onDroneArrived(drone);
    }
    return;
  }

  // Accelerate toward target with velocity-based movement
  const dirX = dx / dist;
  const dirY = dy / dist;
  const dirZ = dz / dist;

  const maxSpd = MAX_SPEED_MPS;
  // Decelerate in final 150m
  const brakingDist = 150;
  const targetSpeed = dist < brakingDist ? maxSpd * (dist / brakingDist) : maxSpd;
  const currentSpd = Math.hypot(drone.vx, drone.vy, drone.vz);

  let newSpd: number;
  if (currentSpd < targetSpeed) {
    newSpd = Math.min(targetSpeed, currentSpd + ACCELERATION_MPS2 * dt);
  } else {
    newSpd = Math.max(targetSpeed, currentSpd - ACCELERATION_MPS2 * dt * 2);
  }
  newSpd = Math.max(1, newSpd);

  drone.vx = dirX * newSpd;
  drone.vy = dirY * newSpd;
  drone.vz = dirZ * newSpd;

  drone.x += drone.vx * dt;
  drone.y += drone.vy * dt;
  drone.z += drone.vz * dt;
  drone.speed_mps = newSpd;

  // Battery drain proportional to distance moved
  const moved = newSpd * dt;
  const drainSpeed = DRONE_BATTERY_DRAIN_SPEED[drone.drone_id as keyof typeof DRONE_BATTERY_DRAIN_SPEED] || 1.0;
  drone.battery_pct = Math.max(0, drone.battery_pct - moved * BATTERY_DRAIN_PER_METER * drainSpeed);

  // 5. Battery critical check — force safe landing (not for IDLE/RETURNING/RESTING)
  if (
    drone.battery_pct < BATTERY_CRITICAL_PCT &&
    drone.status !== "IDLE" &&
    drone.status !== "SAFE_LANDING" &&
    drone.status !== "SAFE_LANDED_RESTING" &&
    drone.status !== "RETURNING"
  ) {
    console.log(`[web-command] ${drone.drone_id} battery critical (${drone.battery_pct.toFixed(1)}%) — forcing safe landing`);
    forceSafeLanding(drone);
    tryDispatchRelay(drone);
  }
}

function onDroneArrived(drone: SimDrone): void {
  if (drone.status === "SAFE_LANDING") {
    drone.status = "SAFE_LANDED_RESTING";
    drone.y = 0;
    console.log(`[web-command] ${drone.drone_id} safe-landed at (${drone.x.toFixed(0)}, ${drone.z.toFixed(0)})`);
    return;
  }
  if (drone.status === "DELIVERING") {
    console.log(`[web-command] ${drone.drone_id} delivered ${drone.order_id} — returning to factory`);
    drone.status = "RETURNING";
    const orderId = drone.order_id;
    drone.order_id = undefined;
    drone.delivery_target = undefined;
    // Fly back to factory
    drone.waypoints = [{ x: FACTORY_ORIGIN.x, y: 80, z: FACTORY_ORIGIN.z }, { x: FACTORY_ORIGIN.x, y: 0, z: FACTORY_ORIGIN.z }];
    broadcast({ type: "DELIVERY_COMPLETE", drone_id: drone.drone_id, order_id: orderId, timestamp: Date.now() });
    return;
  }
  if (drone.status === "RETURNING") {
    const horizDist = Math.hypot(drone.x - FACTORY_ORIGIN.x, drone.z - FACTORY_ORIGIN.z);
    if (horizDist < 100) {
      drone.status = "IDLE";
      drone.y = 0;
      drone.battery_pct = 100;
      drone.order_id = undefined;
      drone.waypoints = [];
      console.log(`[web-command] ${drone.drone_id} returned to factory — battery reset 100%`);
    }
    return;
  }
  if (drone.status === "TAKEOFF") {
    // Finished climbing — now fly to delivery destination
    if (drone.delivery_target) {
      drone.status = "DELIVERING";
      drone.waypoints = [
        { x: drone.delivery_target.x, y: HIGH_RISE_ALT_M, z: drone.delivery_target.z },
      ];
      drone.delivery_target = undefined;
    }
  }
}

function forceSafeLanding(drone: SimDrone): void {
  drone.status = "SAFE_LANDING";
  // Land at current position (y=0)
  drone.waypoints = [{ x: drone.x, y: 0, z: drone.z }];
}

function tryDispatchRelay(landingDrone: SimDrone): void {
  // Find the best idle drone with enough battery
  const candidates = Array.from(drones.values()).filter(
    (d) =>
      d.drone_id !== landingDrone.drone_id &&
      d.status === "IDLE" &&
      d.battery_pct > BATTERY_DEAD_PCT + 10 &&
      d.battery_pct > BATTERY_CRITICAL_PCT,
  );

  if (candidates.length === 0) {
    console.log(`[web-command] No relay drones available for ${landingDrone.drone_id}`);
    return;
  }

  // Pick drone with highest battery
  candidates.sort((a, b) => b.battery_pct - a.battery_pct);
  const relay = candidates[0];
  relay.status = "DELIVERING";
  relay.order_id = landingDrone.order_id;
  relay.target_zone = landingDrone.target_zone;

  // Pick up from landing drone's position, then continue to destination
  const pickupX = landingDrone.x;
  const pickupZ = landingDrone.z;
  const destX = landingDrone.delivery_target?.x ?? pickupX;
  const destZ = landingDrone.delivery_target?.z ?? pickupZ;

  relay.waypoints = [
    { x: pickupX, y: 80, z: pickupZ },
    { x: destX, y: 80, z: destZ },
  ];
  relay.holding_until = 0;
  landingDrone.order_id = undefined;
  landingDrone.delivery_target = undefined;

  console.log(`[web-command] Relay dispatch: ${relay.drone_id} → picks up from ${landingDrone.drone_id} at (${pickupX.toFixed(0)}, ${pickupZ.toFixed(0)})`);
  broadcast({
    type: "RELAY_DISPATCH",
    from_drone: landingDrone.drone_id,
    relay_drone: relay.drone_id,
    timestamp: Date.now(),
  });
}

function dispatchDrone(drone: SimDrone, zone: string, orderId: string): void {
  const sector = SECTORS[zone];
  if (!sector) {
    console.warn(`[web-command] Unknown zone: ${zone}`);
    return;
  }

  const isHighRise = sector.id === "HIGH-RISE";
  drone.status = isHighRise ? "TAKEOFF" : "DELIVERING";
  drone.order_id = orderId;
  drone.target_zone = zone;
  drone.holding_until = 0;

  if (isHighRise) {
    // Store final destination, first climb to 145m
    drone.delivery_target = { x: sector.center.x, y: HIGH_RISE_ALT_M, z: sector.center.z };
    drone.waypoints = [
      { x: drone.x, y: HIGH_RISE_ALT_M, z: drone.z }, // climb first
      { x: sector.center.x, y: HIGH_RISE_ALT_M, z: sector.center.z }, // then fly to destination
    ];
    console.log(`[web-command] ${drone.drone_id} → HIGH-RISE (climb first to ${HIGH_RISE_ALT_M}m)`);
  } else {
    // Non-high-rise: fly directly to sector at cruising altitude
    drone.waypoints = [{ x: sector.center.x, y: 80, z: sector.center.z }];
    console.log(`[web-command] ${drone.drone_id} dispatched to ${zone}: (${sector.center.x}, ${sector.center.z})`);
  }
}

// ---------------------------------------------------------------------------
// Telemetry publisher (1Hz)
// ---------------------------------------------------------------------------
async function publishTelemetry(): Promise<void> {
  try {
    const ts = Date.now();
    const messages: { key: string; value: string }[] = [];

    for (const [id, drone] of drones) {
      const sector = Object.values(SECTORS).find((s) => {
        const d = Math.hypot(drone.x - s.center.x, drone.z - s.center.z);
        return d <= s.radius;
      });

      const telemetry: DroneTelemetry = {
        event_type: "TELEMETRY",
        timestamp: new Date(ts).toISOString(),
        drone_id: id as any,
        drone_type: drone.drone_type,
        x: drone.x,
        y: drone.y,
        z: drone.z,
        speed_mps: drone.speed_mps,
        battery_pct: drone.battery_pct,
        status: drone.status,
        order_id: drone.order_id,
        target_zone: sector?.id,
      };

      messages.push({ key: id, value: JSON.stringify(telemetry) });
      drone.last_telemetry = ts;
    }

    await producer.send({ topic: INPUT_TELEMETRY_TOPIC, messages });
    kafkaReady = true;
    kafkaAttempts = 0;
  } catch (err) {
    kafkaAttempts++;
    if (kafkaAttempts >= 3) {
      kafkaReady = false;
    }
  }
}

// ---------------------------------------------------------------------------
// Kafka consumer — decisions from Condense transform
// ---------------------------------------------------------------------------
async function consumeDecisions(): Promise<void> {
  try {
    await consumer.subscribe({ topics: [OUTPUT_TOPIC], fromBeginning: false });
    await consumer.run({
      eachMessage: async (payload: EachMessagePayload) => {
        try {
          const raw = payload.message.value ? payload.message.value.toString() : "";
          const decision: EnrichedDecision = JSON.parse(raw);
          const drone = drones.get(decision.drone_id);
          if (drone) {
            // Apply WEATHER_CIRCLE decision from transform — drone follows half-circle arc around rain
            if (decision.action === "WEATHER_CIRCLE" && decision.waypoints?.[0] && !drone.in_rain) {
              drone.holding_until = 0;
              drone.in_rain = true;
              // Save original destination (last waypoint before rain)
              const originalDest = drone.waypoints.length > 0 ? drone.waypoints[drone.waypoints.length - 1] : null;
              // Set waypoints to half-circle arc from transform
              drone.waypoints = [...decision.waypoints];
              // Append original destination after the arc so journey continues
              if (originalDest) {
                drone.waypoints.push(originalDest);
              }
              // Disable smooth circular motion — use waypoint-to-waypoint for the arc
              drone.weatherCircleRadius = 0;
              console.log(`[web-command] ${drone.drone_id} entering rain half-circle — ${decision.waypoints.length} arc waypoints + destination`);
            } else if (decision.action === "WEATHER_CLEAR") {
              // Clear rain waypoints — resume direct flight to target
              drone.in_rain = false;
              const targetZone = drone.target_zone ? SECTORS[drone.target_zone as keyof typeof SECTORS] : null;
              if (targetZone) {
                drone.waypoints = [{ x: targetZone.center.x, y: 80, z: targetZone.center.z }];
              }
            } else if (decision.action === "ORDER_ASSIGNED") {
              // Dispatch drone for delivery — set waypoints from decision
              const droneId = decision.drone_id;
              const d = drones.get(droneId);
              if (d && decision.waypoints?.[0]) {
                d.status = "DELIVERING";
                d.order_id = decision.reason?.replace("PLACE_ORDER_", "") || "ORD-UNKNOWN";
                d.holding_until = 0;
                d.waypoints = decision.waypoints;
                console.log(`[web-command] ORDER_ASSIGNED → dispatched ${droneId} at (${decision.waypoints[0].x}, ${decision.waypoints[0].z}) order=${d.order_id}`);
              } else if (d) {
                // Fallback: if no waypoints, use target_zone
                const zone = d.target_zone ? SECTORS[d.target_zone as keyof typeof SECTORS] : null;
                if (zone) {
                  d.status = "DELIVERING";
                  d.order_id = decision.reason?.replace("PLACE_ORDER_", "") || "ORD-UNKNOWN";
                  d.target_zone = zone.id;
                  d.holding_until = 0;
                  d.waypoints = [{ x: zone.center.x, y: 80, z: zone.center.z }];
                  console.log(`[web-command] ORDER_ASSIGNED → fallback dispatch ${droneId} to ${zone.id}`);
                }
              }
            }
            console.log(`[web-command] Kafka decision: ${decision.action} → ${decision.drone_id}`);
          }
          broadcast({ type: "DECISION", decision });
        } catch (err) {
          console.error("[web-command] Error processing decision:", err);
        }
      },
    });
  } catch (err) {
    console.error("[web-command] Kafka consumer error:", err);
  }
}

// ---------------------------------------------------------------------------
// Express + WebSocket
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json());

// Serve static files for the UI (Vite build output)
app.use(express.static("src/ui/dist"));

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "aeropulse-web-command",
    drones: drones.size,
    rainActive,
    stormCell,
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/drones", (_req, res) => {
  const states = Array.from(drones.values()).map((d) => ({
    drone_id: d.drone_id,
    drone_type: d.drone_type,
    x: d.x, y: d.y, z: d.z,
    target_x: d.waypoints[0]?.x ?? d.x,
    target_y: d.waypoints[0]?.y ?? d.y,
    target_z: d.waypoints[0]?.z ?? d.z,
    waypoints: d.waypoints.slice(1),
    speed_mps: d.speed_mps,
    battery_pct: d.battery_pct,
    status: d.status,
    order_id: d.order_id,
    target_zone: d.target_zone,
    holding: d.holding_until > Date.now(),
  }));
  res.json({ drones: states, rainActive, stormCell, timestamp: Date.now() });
});

app.post("/api/command", async (req, res) => {
  const cmd: CommandEvent = {
    event_type: "COMMAND",
    ...req.body,
    timestamp: new Date().toISOString(),
  };
  handleCommandLocally(cmd);
  if (kafkaReady) {
    try {
      await producer.send({
        topic: INPUT_CMD_TOPIC,
        messages: [{ key: cmd.drone_id || "FLEET", value: JSON.stringify(cmd) }],
      });
      res.json({ accepted: true, command: cmd, kafka: true });
      return;
    } catch {}
  }
  res.json({ accepted: true, command: cmd, kafka: false, warning: "Kafka unavailable — applied locally" });
});

const server = createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

const clients = new Set<WebSocket>();

function buildTelemetryPayload() {
  return {
    type: "TELEMETRY",
    timestamp: Date.now(),
    drones: Array.from(drones.values()).map((d) => ({
      drone_id: d.drone_id,
      drone_type: d.drone_type,
      x: d.x, y: d.y, z: d.z,
      target_x: d.waypoints[0]?.x ?? d.x,
      target_y: d.waypoints[0]?.y ?? d.y,
      target_z: d.waypoints[0]?.z ?? d.z,
      waypoints: d.waypoints.slice(1),
      speed_mps: d.speed_mps,
      battery_pct: d.battery_pct,
      status: d.status,
      order_id: d.order_id,
      holding: d.holding_until > Date.now(),
    })),
    rainActive,
    stormCell,
    kafkaReady,
  };
}

wss.on("connection", (ws) => {
  clients.add(ws);
  console.log(`[web-command] WS client connected (${clients.size} total)`);

  // Send full state on connect
  ws.send(JSON.stringify({ ...buildTelemetryPayload(), type: "INIT" }));

  ws.on("message", async (raw: Buffer) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === "COMMAND") {
        const cmd: CommandEvent = {
          event_type: "COMMAND",
          command: msg.command,
          drone_id: msg.drone_id,
          target_drone_id: msg.target_drone_id,
          order_id: msg.order_id,
          payload: msg.payload,
          timestamp: new Date().toISOString(),
        };
        handleCommandLocally(cmd);
        // Also publish to Kafka
        try {
          await producer.send({
            topic: INPUT_CMD_TOPIC,
            messages: [{ key: cmd.drone_id || "FLEET", value: JSON.stringify(cmd) }],
          });
          kafkaReady = true;
          console.log(`[web-command] Kafka command: ${cmd.command} for ${cmd.drone_id || "FLEET"}`);
        } catch (err) {
          console.debug(`[web-command] Kafka command publish failed (local fallback applied):`, (err as Error).message);
        }
      }
    } catch (err) {
      console.error("[web-command] Invalid WS message:", err);
    }
  });

  ws.on("close", () => {
    clients.delete(ws);
    console.log(`[web-command] WS client disconnected (${clients.size} remaining)`);
  });
});

function broadcast(msg: unknown): void {
  const payload = JSON.stringify(msg);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

// ---------------------------------------------------------------------------
// Central command handler (applied both from WS and REST)
// ---------------------------------------------------------------------------
function handleCommandLocally(cmd: CommandEvent): void {
  let drone = cmd.drone_id ? drones.get(cmd.drone_id) : undefined;

  switch (cmd.command) {
    case "PLACE_ORDER": {
      // If requested drone is busy, find any idle drone
      if (drone && drone.status !== "IDLE") {
        const idle = Array.from(drones.values()).find((d) => d.status === "IDLE" && d.battery_pct > BATTERY_DEAD_PCT);
        if (idle) {
          console.log(`[web-command] Preferred drone ${drone.drone_id} busy (${drone.status}) — using ${idle.drone_id}`);
          drone = idle;
          console.warn(`[web-command] No idle drones available for PLACE_ORDER`);
          return;
        }
      }
      if (!drone) {
        // No specific drone requested — pick best idle
        const idle = Array.from(drones.values())
          .filter((d) => d.status === "IDLE" && d.battery_pct > BATTERY_DEAD_PCT)
          .sort((a, b) => b.battery_pct - a.battery_pct)[0];
        if (!idle) {
          console.warn(`[web-command] No idle drones available`);
          return;
        }
        drone = idle;
      }
      const zone = (cmd.payload as any)?.zone as string || "DISTRICT-2";
      const orderId = cmd.order_id || `ORD-${Math.floor(100 + Math.random() * 900)}`;
      dispatchDrone(drone, zone, orderId);
      broadcast({ type: "ORDER_PLACED", drone_id: drone.drone_id, order_id: orderId, zone, timestamp: Date.now() });
      break;
    }

    case "DRAIN_BATTERY": {
      if (!drone) return;
      const amount = (cmd.payload as any)?.amount ?? 65;
      drone.battery_pct = Math.max(0, drone.battery_pct - amount);
      console.log(`[web-command] Drained ${drone.drone_id} battery to ${drone.battery_pct.toFixed(1)}%`);
      // If now critical, force landing
      if (drone.battery_pct < BATTERY_CRITICAL_PCT && drone.status !== "IDLE" && drone.status !== "SAFE_LANDING" && drone.status !== "SAFE_LANDED_RESTING") {
        forceSafeLanding(drone);
        tryDispatchRelay(drone);
      }
      break;
    }

    case "TOGGLE_RAIN": {
      rainActive = !rainActive;
      if (rainActive) {
        // Fixed rain location between Factory (0,0) and District-2 (1200,0)
        // Midpoint: (600, 0), radius 200
        stormCell = {
          id: "STORM-1",
          center: { x: 600, z: 0 },
          radius: 200,
          severity: "RAIN_HEAVY",
          active: true,
        };
        // Include storm center in command payload for transform
        cmd.payload = { ...cmd.payload, stormCenter: stormCell.center, stormRadius: stormCell.radius };
        console.log(`[web-command] Rain activated between FACTORY and DISTRICT-2 at (${stormCell.center.x}, ${stormCell.center.z}) r=${stormCell.radius}m`);
      } else {
        stormCell = null;
        console.log(`[web-command] Rain deactivated`);
      }
      // Broadcast storm update immediately
      broadcast(buildTelemetryPayload());
      break;
    }

    case "ABORT": {
      if (!drone) return;
      drone.status = "RETURNING";
      drone.order_id = undefined;
      drone.delivery_target = undefined;
      drone.holding_until = 0;
      drone.waypoints = [{ x: FACTORY_ORIGIN.x, y: 80, z: FACTORY_ORIGIN.z }, { x: FACTORY_ORIGIN.x, y: 0, z: FACTORY_ORIGIN.z }];
      console.log(`[web-command] ABORT: ${drone.drone_id} returning to factory`);
      break;
    }

    case "RECALL": {
      // Recall all drones to factory
      for (const d of drones.values()) {
        if (d.status !== "IDLE" && d.status !== "SAFE_LANDED_RESTING") {
          d.status = "RETURNING";
          d.order_id = undefined;
          d.delivery_target = undefined;
          d.holding_until = 0;
          d.waypoints = [{ x: FACTORY_ORIGIN.x, y: 80, z: FACTORY_ORIGIN.z }, { x: FACTORY_ORIGIN.x, y: 0, z: FACTORY_ORIGIN.z }];
        }
      }
      console.log(`[web-command] RECALL: all drones returning to factory`);
      break;
    }

    case "REASSIGN": {
      if (!drone || !cmd.target_drone_id) return;
      const targetDrone = drones.get(cmd.target_drone_id);
      if (!targetDrone) {
        console.warn(`[web-command] REASSIGN: target drone ${cmd.target_drone_id} not found`);
        return;
      }
      // Guard: cannot reassign to a dead or busy drone
      if (targetDrone.battery_pct <= BATTERY_DEAD_PCT) {
        console.warn(`[web-command] REASSIGN rejected: ${targetDrone.drone_id} battery dead (${targetDrone.battery_pct.toFixed(1)}%)`);
        broadcast({
          type: "REASSIGN_REJECTED",
          reason: `${targetDrone.drone_id} battery is dead (${targetDrone.battery_pct.toFixed(1)}%)`,
          timestamp: Date.now(),
        });
        return;
      }
      if (targetDrone.status !== "IDLE") {
        console.warn(`[web-command] REASSIGN rejected: ${targetDrone.drone_id} is ${targetDrone.status}`);
        broadcast({
          type: "REASSIGN_REJECTED",
          reason: `${targetDrone.drone_id} is not idle (status: ${targetDrone.status})`,
          timestamp: Date.now(),
        });
        return;
      }
      // Transfer order
      targetDrone.status = "DELIVERING";
      targetDrone.order_id = cmd.order_id || drone.order_id;
      targetDrone.target_zone = drone.target_zone;
      targetDrone.holding_until = 0;
      // Fly to where source drone is (pick up point) then to destination
      const destZone = drone.target_zone ? SECTORS[drone.target_zone] : null;
      targetDrone.waypoints = [
        { x: drone.x, y: 80, z: drone.z }, // go to source drone's position
        ...(destZone ? [{ x: destZone.center.x, y: 80, z: destZone.center.z }] : []),
      ];
      // Abort source drone
      drone.status = "RETURNING";
      drone.order_id = undefined;
      drone.delivery_target = undefined;
      drone.waypoints = [{ x: FACTORY_ORIGIN.x, y: 80, z: FACTORY_ORIGIN.z }, { x: FACTORY_ORIGIN.x, y: 0, z: FACTORY_ORIGIN.z }];
      console.log(`[web-command] REASSIGN: ${drone.drone_id} → ${targetDrone.drone_id} (order: ${targetDrone.order_id})`);
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Main sim loop — 60fps + 1Hz telemetry broadcast
// ---------------------------------------------------------------------------
let lastTelemetryTs = 0;
const SIM_INTERVAL_MS = 1000 / 60;

function simTick(): void {
  const now = Date.now();
  const dt = SIM_INTERVAL_MS / 1000;

  for (const drone of drones.values()) {
    moveDrone(drone, dt);
  }

  if (now - lastTelemetryTs >= 1000) {
    publishTelemetry().catch(() => {});
    lastTelemetryTs = now;
    broadcast(buildTelemetryPayload());
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  console.log("[web-command] Starting AeroPulse 3D simulator...");
  console.log(`[web-command] Team prefix: ${TEAM_PREFIX}`);
  console.log(`[web-command] Telemetry: ${INPUT_TELEMETRY_TOPIC}`);
  console.log(`[web-command] Commands:  ${INPUT_CMD_TOPIC}`);
  console.log(`[web-command] Decisions: ${OUTPUT_TOPIC}`);

  server.listen(PORT, () => {
    console.log(`[web-command] HTTP + WS → http://localhost:${PORT}`);
    setInterval(simTick, SIM_INTERVAL_MS);
  });

  // Try Kafka (non-blocking)
  (async () => {
    try {
      await producer.connect();
      await consumer.connect();
      await consumeDecisions();
      kafkaReady = true;
      console.log("[web-command] Kafka connected ✓");
    } catch (err) {
      console.warn("[web-command] Kafka unavailable — local-only mode:", (err as Error).message);
    }
  })();

  for (const sig of ["SIGINT", "SIGTERM"] as NodeJS.Signals[]) {
    process.on(sig, async () => {
      wss.close();
      server.close();
      if (kafkaReady) {
        await consumer.stop().catch(() => {});
        await producer.disconnect().catch(() => {});
      }
      process.exit(0);
    });
  }
}

main().catch((err) => {
  console.error("[web-command] Fatal:", err);
  process.exit(1);
});
