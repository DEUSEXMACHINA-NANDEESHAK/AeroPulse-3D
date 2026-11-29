// ============================================================================
// @aeropulse/condense-transform — Condense Custom Transform (stream processor)
// AeroPulse 3D — Configure 2026
//
// Consumes <team_prefix>_drone_telemetry_raw + <team_prefix>_env_and_commands,
// runs 5 deterministic airspace rules per 1Hz tick, and publishes enriched
// decisions to <team_prefix>_drone_decisions_enriched.
//
// All connection values come from process.env — never hardcoded.
// Kafka is optional — if brokers are not configured, runs in local-only mode.
//
// ============================================================================

import dotenv from "dotenv";
dotenv.config({ path: "../../.env" });

import { Kafka, logLevel, type Consumer, type Producer, type EachMessagePayload } from "kafkajs";
import {
  DroneTelemetry,
  CommandEvent,
  EnrichedDecision,
  Handoff,
  KafkaMeta,
  DroneStatus,
  DroneType,
  RuleTrigger,
  SECTORS,
  BATTERY_CRITICAL_PCT,
  HIGH_RISE_ALT_M,
  weatherRerouteWaypoint,
  separationCheck,
  isAuthorized,
  scoreBackupDrone,
  dist3D,
  Coord3D,
  Sector,
  DroneId,
  canEnterZone,
} from "@aeropulse/shared";

// ---------------------------------------------------------------------------
// Environment (Kafka optional — local-only mode if not configured)
// ---------------------------------------------------------------------------
const TEAM_PREFIX = process.env.TEAM_PREFIX || "aeropulse";
const INPUT_TELEMETRY_TOPIC = process.env.INPUT_TELEMETRY_TOPIC || `${TEAM_PREFIX}_drone_telemetry_raw`;
const INPUT_CMD_TOPIC = process.env.INPUT_CMD_TOPIC || `${TEAM_PREFIX}_env_and_commands`;
const OUTPUT_TOPIC = process.env.OUTPUT_TOPIC || `${TEAM_PREFIX}_drone_decisions_enriched`;
const CONSUMER_GROUP = process.env.CONSUMER_GROUP || `${TEAM_PREFIX}_condense_transform`;

const kafkaBrokers = process.env.KAFKA_BROKERS;
const brokers = kafkaBrokers ? kafkaBrokers.split(",").map((s) => s.trim()) : [];

const kafka = new Kafka({
  clientId: "aeropulse-condense-transform",
  brokers,
  ssl: process.env.SSL_ENABLED === "true",
  sasl:
    process.env.SASL_MECHANISM && process.env.KAFKA_USERNAME && process.env.KAFKA_PASSWORD
      ? {
          mechanism: process.env.SASL_MECHANISM as any,
          username: process.env.KAFKA_USERNAME,
          password: process.env.KAFKA_PASSWORD,
        }
      : undefined,
  logLevel: logLevel.INFO,
});

const consumer: Consumer = kafka.consumer({ groupId: CONSUMER_GROUP });
const producer: Producer = kafka.producer();

// ---------------------------------------------------------------------------
// In-memory drone state (stateful across 1Hz ticks)
// ---------------------------------------------------------------------------
interface DroneState {
  drone_id: string;
  drone_type: DroneType;
  x: number;
  y: number;
  z: number;
  target_x?: number;
  target_y?: number;
  target_z?: number;
  speed_mps: number;
  battery_pct: number;
  status: DroneStatus;
  order_id?: string;
  target_zone?: string;
  last_seen: string;
  target_alt_m?: number;
  holding_until?: number;
}

const drones = new Map<string, DroneState>();

// Fleet-level weather (shared across all drones)
let rainActive = false;
let stormCenter: { x: number; z: number } | null = null;
let stormRadius = 0;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function nowIso(): string {
  return new Date().toISOString();
}

function nowMs(): number {
  return Date.now();
}

function getOrCreateDrone(id: string, type: DroneType): DroneState {
  let s = drones.get(id);
  if (!s) {
    s = {
      drone_id: id,
      drone_type: type,
      x: 0, y: 0, z: 0,
      speed_mps: 0,
      battery_pct: 100,
      status: "IDLE",
      last_seen: nowIso(),
    };
    drones.set(id, s);
  }
  return s;
}

function sectorAt(x: number, z: number): Sector | undefined {
  return Object.values(SECTORS).find((s) => {
    const dx = x - s.center.x;
    const dz = z - s.center.z;
    return Math.hypot(dx, dz) <= s.radius;
  });
}

function backupCandidates(
  excludedDroneId: string,
  targetZone: string | undefined,
): DroneState[] {
  const targetSector = targetZone ? SECTORS[targetZone as keyof typeof SECTORS] : undefined;
  return Array.from(drones.values()).filter((d) => {
    if (d.drone_id === excludedDroneId) return false;
    if (d.status === "SAFE_LANDED_RESTING" || d.status === "SAFE_LANDING") return false;
    if (d.battery_pct < BATTERY_CRITICAL_PCT) return false;
    if (targetSector && !canEnterZone(d.battery_pct, targetSector)) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// Rule evaluations
// ---------------------------------------------------------------------------

function ruleBatteryHandoff(
  drone: DroneState,
  kafkaMeta: KafkaMeta,
): EnrichedDecision | null {
  const critical = drone.battery_pct < BATTERY_CRITICAL_PCT;
  const fault = drone.status === "FAULT";
  if (!critical && !fault) return null;

  const reason = critical
    ? `BATTERY_CRITICAL_${Math.round(drone.battery_pct)}_PCT`
    : "FAULT_DETECTED";

  const resting: Coord3D = { x: drone.x, y: 0, z: drone.z };
  drone.status = "SAFE_LANDED_RESTING";
  drone.target_alt_m = 0;

  const candidates = backupCandidates(drone.drone_id, drone.target_zone);
  if (candidates.length === 0) {
    return {
      event_type: "DECISION_UPDATE",
      timestamp: nowIso(),
      drone_id: drone.drone_id as DroneId,
      action: "SAFE_LANDING_HANDOFF",
      reason,
      transform_latency_ms: 0,
      kafka_meta: kafkaMeta,
      alerts: [reason, "NO_ELIGIBLE_BACKUP"],
      triggered_rules: ["SAFE_LANDING_HANDOFF"],
    };
  }

  const best = candidates
    .map((c) => ({
      drone: c,
      score: scoreBackupDrone(
        c.battery_pct,
        dist3D({ x: c.x, y: c.y, z: c.z }, resting),
        true,
      ),
    }))
    .sort((a, b) => b.score - a.score)[0];

  const toDrone = best.drone;
  const handoff: Handoff = {
    order_id: drone.order_id || "UNKNOWN",
    from_drone: drone.drone_id as DroneId,
    to_drone: toDrone.drone_id as DroneId,
    pickup_coords: resting,
  };

  toDrone.status = "DELIVERING";
  toDrone.order_id = drone.order_id;

  return {
    event_type: "DECISION_UPDATE",
    timestamp: nowIso(),
    drone_id: drone.drone_id as DroneId,
    action: "HANDOFF_TRIGGERED",
    reason,
    transform_latency_ms: 0,
    kafka_meta: kafkaMeta,
    handoff,
    waypoints: [resting],
    alerts: [reason, `RELAY_DISPATCH_${toDrone.drone_id}`],
    triggered_rules: ["SAFE_LANDING_HANDOFF", "RELAY_DISPATCH"],
  };
}

function ruleAltitudeClimb(
  drone: DroneState,
  kafkaMeta: KafkaMeta,
): EnrichedDecision | null {
  const sector = sectorAt(drone.x, drone.z);
  if (!sector || sector.id !== "HIGH-RISE") return null;
  if (sector.altitudeFloor === undefined) return null;
  if (drone.y >= sector.altitudeFloor - 5) return null; // Already at or near altitude (5m tolerance)
  // Don't trigger climb for returning drones (they're flying back to base)
  if (drone.status === "RETURNING" || drone.status === "SAFE_LANDING" || drone.status === "SAFE_LANDED_RESTING") return null;

  drone.target_alt_m = sector.altitudeFloor;
  return {
    event_type: "DECISION_UPDATE",
    timestamp: nowIso(),
    drone_id: drone.drone_id as DroneId,
    action: "ALTITUDE_CLIMB",
    reason: `ENTERED_${sector.id}_ALTITUDE_FLOOR_${sector.altitudeFloor}M`,
    transform_latency_ms: 0,
    kafka_meta: kafkaMeta,
    waypoints: [{ x: drone.x, y: sector.altitudeFloor, z: drone.z }],
    alerts: [`ALTITUDE_CLIMB_${sector.id}`],
    triggered_rules: ["ALTITUDE_CLIMB"],
  };
}

function ruleRainCircle(
  drone: DroneState,
  kafkaMeta: KafkaMeta,
): EnrichedDecision | null {
  if (!rainActive || !stormCenter) return null;

  const storm = {
    id: "STORM-1",
    center: stormCenter,
    radius: stormRadius,
    severity: "RAIN_HEAVY" as const,
    active: true,
  };

  const distFromCenter = Math.hypot(drone.x - storm.center.x, drone.z - storm.center.z);

  // Drone is inside the rain circle — compute circumference waypoints
  if (distFromCenter < storm.radius) {
    // Compute angle from storm center to drone position
    const angle = Math.atan2(drone.z - storm.center.z, drone.x - storm.center.x);

    // Compute waypoints along HALF circumference (180° arc, 8 points)
    // Drone enters at one point, follows half-circle, exits at opposite point
    const waypoints: Coord3D[] = [];
    const numPoints = 8;
    const arcAngle = Math.PI; // 180 degrees
    for (let i = 1; i <= numPoints; i++) {
      const stepAngle = angle + (i * (arcAngle / numPoints));
      waypoints.push({
        x: storm.center.x + Math.cos(stepAngle) * storm.radius,
        y: drone.y, // maintain current altitude while circling
        z: storm.center.z + Math.sin(stepAngle) * storm.radius,
      });
    }

    return {
      event_type: "DECISION_UPDATE",
      timestamp: nowIso(),
      drone_id: drone.drone_id as DroneId,
      action: "WEATHER_CIRCLE",
      reason: `RAIN_CIRCLE_${storm.id}`,
      transform_latency_ms: 0,
      kafka_meta: kafkaMeta,
      waypoints: waypoints,
      alerts: [`RAIN_CIRCLE_${storm.id}`],
      triggered_rules: ["RAIN_CIRCLE"],
    };
  }

  return null;
}

function ruleSeparationHold(
  allDrones: DroneState[],
  kafkaMeta: KafkaMeta,
): EnrichedDecision[] {
  const decisions: EnrichedDecision[] = [];
  const n = allDrones.length;
  const ts = nowMs();

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = allDrones[i];
      const b = allDrones[j];
      // Skip idle/resting/holding drones — only check actively flying drones
      if (
        a.status === "IDLE" ||
        b.status === "IDLE" ||
        a.status === "SAFE_LANDED_RESTING" ||
        b.status === "SAFE_LANDED_RESTING" ||
        a.status === "SAFE_LANDING" ||
        b.status === "SAFE_LANDING" ||
        a.status === "HOLDING" ||
        b.status === "HOLDING"
      )
        continue;

      // Skip drones near the factory (within 100m) — they'll separate as they take off
      const aDistFromFactory = Math.hypot(a.x, a.z);
      const bDistFromFactory = Math.hypot(b.x, b.z);
      if (aDistFromFactory < 100 || bDistFromFactory < 100) continue;

      if (
        !separationCheck(
          { x: a.x, y: a.y, z: a.z },
          { x: b.x, y: b.y, z: b.z },
        )
      )
        continue;

      const holder = a.battery_pct <= b.battery_pct ? a : b;
      const other = holder === a ? b : a;

      holder.holding_until = ts + 5000;
      holder.status = "HOLDING";
      holder.target_alt_m = holder.y;

      decisions.push({
        event_type: "DECISION_UPDATE",
        timestamp: nowIso(),
        drone_id: holder.drone_id as DroneId,
        action: "SEPARATION_HOLD",
        reason: `CORRIDOR_CONFLICT_WITH_${other.drone_id}`,
        transform_latency_ms: 0,
        kafka_meta: kafkaMeta,
        waypoints: [{ x: holder.x, y: holder.y, z: holder.z }],
        alerts: [`SEPARATION_HOLD_VS_${other.drone_id}`],
        triggered_rules: ["SEPARATION_HOLD"],
      });
    }
  }
  return decisions;
}

// ---------------------------------------------------------------------------
// Command application
// ---------------------------------------------------------------------------
export function applyCommand(
  cmd: CommandEvent,
  drones: Map<string, DroneState>,
  kafkaMeta: KafkaMeta,
): EnrichedDecision[] {
  const decisions: EnrichedDecision[] = [];

  switch (cmd.command) {
    case "DRAIN_BATTERY": {
      const target = cmd.drone_id ? drones.get(cmd.drone_id) : undefined;
      if (target) {
        target.battery_pct = Math.max(0, target.battery_pct - 60);
        target.status = "DELIVERING";
        decisions.push({
          event_type: "DECISION_UPDATE",
          timestamp: nowIso(),
          drone_id: target.drone_id as DroneId,
          action: "OPERATOR_OVERRIDE",
          reason: `DRAIN_BATTERY_${target.drone_id}`,
          transform_latency_ms: 0,
          kafka_meta: kafkaMeta,
          alerts: [`OPERATOR_DRAIN_${target.drone_id}`],
          triggered_rules: ["OPERATOR_OVERRIDE"],
        });
      }
      break;
    }
    case "TOGGLE_RAIN": {
      rainActive = !rainActive;
      if (rainActive) {
         // Fixed storm center between Factory (0,0) and District-2 (1200,0)
         // Midpoint: (600, 0), radius 200
         stormCenter = { x: 600, z: 0 };
         stormRadius = 200;
      } else {
        stormCenter = null;
        stormRadius = 0;
      }
      decisions.push({
        event_type: "DECISION_UPDATE",
        timestamp: nowIso(),
        drone_id: "KING" as DroneId,
        action: rainActive ? "WEATHER_REROUTE" : "WEATHER_CLEAR",
        reason: rainActive ? "RAIN_HEAVY_ACTIVATED" : "STORM_CLEARED",
        transform_latency_ms: 0,
        kafka_meta: kafkaMeta,
        alerts: [rainActive ? "RAIN_HEAVY_ACTIVE" : "STORM_CLEARED"],
        triggered_rules: [rainActive ? "WEATHER_REROUTE" : "OPERATOR_OVERRIDE"],
      });
      break;
    }
    case "ABORT": {
      const target = cmd.drone_id ? drones.get(cmd.drone_id) : undefined;
      if (target) {
        target.status = "RETURNING";
        target.order_id = undefined;
        target.target_zone = "FACTORY";
        target.target_x = 0;
        target.target_y = 0;
        target.target_z = 0;
        decisions.push({
          event_type: "DECISION_UPDATE",
          timestamp: nowIso(),
          drone_id: target.drone_id as DroneId,
          action: "OPERATOR_OVERRIDE",
          reason: `ABORT_${target.drone_id}`,
          transform_latency_ms: 0,
          kafka_meta: kafkaMeta,
          alerts: [`OPERATOR_ABORT_${target.drone_id}`],
          triggered_rules: ["OPERATOR_OVERRIDE"],
        });
      }
      break;
    }

    case "REASSIGN": {
      const sourceDrone = cmd.drone_id ? drones.get(cmd.drone_id) : undefined;
      const target = cmd.target_drone_id ? drones.get(cmd.target_drone_id) : undefined;
      if (target) {
        // Track where the earlier drone dropped off the order
        const destX = sourceDrone?.target_x ?? sourceDrone?.x ?? 0;
        const destY = sourceDrone?.target_y ?? 100;
        const destZ = sourceDrone?.target_z ?? sourceDrone?.z ?? 0;
        const destZone = sourceDrone?.target_zone;

        target.status = "DELIVERING";
        target.order_id = cmd.order_id || sourceDrone?.order_id || "UNKNOWN";
        target.target_zone = destZone;
        target.target_x = destX;
        target.target_y = destY;
        target.target_z = destZ;

        decisions.push({
          event_type: "DECISION_UPDATE",
          timestamp: nowIso(),
          drone_id: target.drone_id as DroneId,
          action: "OPERATOR_OVERRIDE",
          reason: `REASSIGN_TO_${target.drone_id}`,
          transform_latency_ms: 0,
          kafka_meta: kafkaMeta,
          waypoints: [{ x: destX, y: destY, z: destZ }],
          alerts: [`OPERATOR_REASSIGN_${target.drone_id}`, `TRACKING_DROPOFF_FROM_${cmd.drone_id}`],
          triggered_rules: ["OPERATOR_OVERRIDE"],
        });
      }
      break;
    }
    case "PLACE_ORDER": {
      console.log(`[condense-transform] PLACE_ORDER received: drone_id=${cmd.drone_id}`);
      const preferredId = cmd.drone_id || null;

      // Find the best available drone:
      // 1. If preferredId is specified and that drone is IDLE, use it
      // 2. If preferredId is specified but busy, find next IDLE drone
      // 3. If no drone specified, find first IDLE drone
      // 4. Drone names/IDs are immutable — once assigned, they don't change
      let lead: DroneState | undefined;

      if (preferredId) {
        const preferred = drones.get(preferredId);
        if (preferred && preferred.status === "IDLE") {
          lead = preferred;
        } else if (preferred) {
          console.log(`[condense-transform] Preferred drone ${preferredId} is ${preferred.status} — finding next idle drone`);
        }
      }

      // If preferred drone is busy or not specified, find next idle drone
      if (!lead) {
        lead = Array.from(drones.values()).find((d) => d.status === "IDLE");
      }

      // If no idle drone, try to create the preferred one on demand
      if (!lead && preferredId) {
        lead = getOrCreateDrone(preferredId as DroneId, "DELIVERY_DRONE");
        console.log(`[condense-transform] Created drone ${preferredId} on demand`);
      }

      // Final fallback: KING (only if it exists and is idle)
      if (!lead) {
        lead = drones.get("KING");
        if (lead && lead.status !== "IDLE") {
          console.log(`[condense-transform] WARNING: No idle drones available — all ${drones.size} drones are busy`);
        }
      }

      if (!lead) {
        console.log(`[condense-transform] ERROR: No drone available for order`);
        break;
      }

      console.log(`[condense-transform] Selected lead: ${lead.drone_id} (preferred=${preferredId || "none"}, status=${lead.status})`);
      if (lead) {
        const zoneId =
          typeof cmd.payload?.zone === "string" && SECTORS[cmd.payload.zone]
            ? cmd.payload.zone
            : "DISTRICT-2";
        const sector = SECTORS[zoneId];
        const destX = typeof cmd.payload?.x === "number" ? cmd.payload.x : sector.center.x;
        const destZ = typeof cmd.payload?.z === "number" ? cmd.payload.z : sector.center.z;

        lead.status = "DELIVERING";
        lead.order_id = cmd.order_id || "ORD-UNKNOWN";
        lead.target_zone = zoneId;
        decisions.push({
          event_type: "DECISION_UPDATE",
          timestamp: nowIso(),
          drone_id: lead.drone_id as DroneId,
          action: "ORDER_ASSIGNED",
          reason: `PLACE_ORDER_${lead.order_id}`,
          transform_latency_ms: 0,
          kafka_meta: kafkaMeta,
          waypoints: [{ x: destX, y: Math.max(100, sector.altitudeFloor ?? 100), z: destZ }],
          alerts: [`ORDER_PLACED_${lead.order_id}`],
          triggered_rules: ["OPERATOR_OVERRIDE"],
        });
      }
      break;
    }
  }
  return decisions;
}

// ---------------------------------------------------------------------------
// Main processing loop
// ---------------------------------------------------------------------------
async function processMessage(payload: EachMessagePayload): Promise<void> {
  const startMs = nowMs();
  const { topic, partition, message } = payload;
  const raw = message.value ? message.value.toString() : "";

  const kafkaMeta: KafkaMeta = {
    topic,
    partition,
    offset: message.offset ? message.offset.toString() : "-1",
  };

  let decisions: EnrichedDecision[] = [];

  try {
    console.log(`[condense-transform] RAW on ${topic} [p${partition}:${kafkaMeta.offset}] — ${raw.slice(0, 200)}`);
    const json = JSON.parse(raw);
    const event_type = json.event_type;

    if (event_type === "TELEMETRY") {
      console.log(`[condense-transform] TELEMETRY for drone ${json.drone_id} at (${json.x}, ${json.y}, ${json.z})`);
      const tel = json as DroneTelemetry;
      const drone = getOrCreateDrone(tel.drone_id, tel.drone_type);
      drone.x = tel.x;
      drone.y = tel.y;
      drone.z = tel.z;
      drone.speed_mps = tel.speed_mps;
      drone.battery_pct = tel.battery_pct;
      drone.status = tel.status;
      drone.order_id = tel.order_id;
      drone.target_zone = tel.target_zone;
      drone.last_seen = tel.timestamp;

      const r1 = ruleBatteryHandoff(drone, kafkaMeta);
      const r2 = ruleAltitudeClimb(drone, kafkaMeta);
      const r3 = ruleRainCircle(drone, kafkaMeta);

      [r1, r2, r3].forEach((d) => d && decisions.push(d));

      const active = Array.from(drones.values());
      decisions.push(...ruleSeparationHold(active, kafkaMeta));

      console.log(`[condense-transform] TELEMETRY processed → ${decisions.length} decisions`);
    } else if (event_type === "COMMAND") {
      console.log(`[condense-transform] COMMAND: ${json.command} for drone=${json.drone_id}`);
      decisions = applyCommand(json as CommandEvent, drones, kafkaMeta);

      console.log(`[condense-transform] COMMAND processed → ${decisions.length} decisions`);
    }

    const latencyMs = nowMs() - startMs;
    for (const d of decisions) {
      d.transform_latency_ms = latencyMs;
      d.kafka_meta = kafkaMeta;
      console.log(`[condense-transform] PUBLISH decision: action=${d.action} drone=${d.drone_id} reason=${d.reason} topic=${OUTPUT_TOPIC}`);
      await producer.send({
        topic: OUTPUT_TOPIC,
        messages: [
          {
            key: d.drone_id,
            value: JSON.stringify(d),
          },
        ],
      });
    }
  } catch (err) {
    console.error(`[condense-transform] Error processing message on ${topic}:`, err);
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  console.log("[condense-transform] Starting AeroPulse 3D transform...");
  console.log(`[condense-transform] Team prefix: ${TEAM_PREFIX}`);
  console.log(`[condense-transform] Input telemetry: ${INPUT_TELEMETRY_TOPIC}`);
  console.log(`[condense-transform] Input commands: ${INPUT_CMD_TOPIC}`);
  console.log(`[condense-transform] Output decisions: ${OUTPUT_TOPIC}`);

  // Connect Kafka if brokers are configured, otherwise run in local-only mode
  try {
    if (kafkaBrokers && kafkaBrokers.length > 0) {
      await consumer.connect();
      await producer.connect();
      console.log("[condense-transform] Kafka consumer + producer connected.");
    } else {
      console.warn("[condense-transform] No Kafka brokers configured — running in local-only mode");
    }

    await consumer.subscribe({
      topics: [INPUT_TELEMETRY_TOPIC, INPUT_CMD_TOPIC],
      fromBeginning: false,
    });
    await consumer.run({
      eachMessage: processMessage,
    });

    console.log("[condense-transform] Subscribed to topics. Waiting for messages...");
  } catch (err) {
    console.error("[condense-transform] Fatal error:", err);
    process.exit(1);
  }

  const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM"];
  for (const sig of signals) {
    process.on(sig, async () => {
      console.log(`[condense-transform] Received ${sig}, shutting down...`);
      await consumer.stop();
      if (kafkaBrokers && kafkaBrokers.length > 0) {
        await producer.disconnect();
      }
      process.exit(0);
    });
  }
}

main().catch((err) => {
  console.error("[condense-transform] Fatal error:", err);
  process.exit(1);
});