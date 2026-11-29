// ============================================================================
// @aeropulse/condense-transform — Rule evaluation (updated: 7 drones, 3 zones, no cargo types)
// AeroPulse 3D — Configure 2026
// ============================================================================

import {
  DroneTelemetry,
  CommandEvent,
  EnrichedDecision,
  KafkaMeta,
  DroneStatus,
  DroneType,
  RuleTrigger,
  SECTORS,
  BATTERY_CRITICAL_PCT,
  HIGH_RISE_ALT_M,
  restrictedSwayWaypoint,
  separationCheck,
  isAuthorized,
  scoreBackupDrone,
  dist2D,
  dist3D,
  Coord3D,
  Sector,
  DroneId,
  canEnterZone,
  STORM_CELL_DEFAULT,
  weatherRerouteWaypoint,
} from "@aeropulse/shared";

// ---------------------------------------------------------------------------
// Drone state
// ---------------------------------------------------------------------------
export interface DroneState {
  drone_id: string;
  drone_type: DroneType;
  x: number;
  y: number;
  z: number;
  speed_mps: number;
  battery_pct: number;
  status: DroneStatus;
  order_id?: string;
  target_zone?: string;
  last_seen: string;
  target_alt_m?: number;
  holding_until?: number;
}

// ---------------------------------------------------------------------------
// Fleet-level weather
// ---------------------------------------------------------------------------
let rainActive = false;
let stormCenter: { x: number; z: number } | null = null;
let stormRadius = 0;

export function setRain(active: boolean, center?: { x: number; z: number }, radius?: number): void {
  rainActive = active;
  stormCenter = active ? (center ?? STORM_CELL_DEFAULT.center) : null;
  stormRadius = active ? (radius ?? STORM_CELL_DEFAULT.radius) : 0;
}

export function getRainActive(): boolean {
  return rainActive;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
export function nowIso(): string {
  return new Date().toISOString();
}

export function nowMs(): number {
  return Date.now();
}

export function getOrCreateDrone(
  drones: Map<string, DroneState>,
  id: string,
  type: DroneType,
): DroneState {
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

export function sectorAt(x: number, z: number): Sector | undefined {
  return Object.values(SECTORS).find((s) => {
    const dx = x - s.center.x;
    const dz = z - s.center.z;
    return Math.hypot(dx, dz) <= s.radius;
  });
}

export function backupCandidates(
  drones: Map<string, DroneState>,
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
// Rule 1: Battery & Fault Handoff
// ---------------------------------------------------------------------------
export function ruleBatteryHandoff(
  drone: DroneState,
  kafkaMeta: KafkaMeta,
  drones: Map<string, DroneState>,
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

  const candidates = backupCandidates(drones, drone.drone_id, drone.target_zone);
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
  const handoff = {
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

// ---------------------------------------------------------------------------
// Rule 2: High-Rise Altitude Climb
// ---------------------------------------------------------------------------
export function ruleAltitudeClimb(
  drone: DroneState,
  kafkaMeta: KafkaMeta,
): EnrichedDecision | null {
  const sector = sectorAt(drone.x, drone.z);
  if (!sector || sector.id !== "HIGH-RISE") return null;
  if (sector.altitudeFloor === undefined) return null;
  if (drone.y >= sector.altitudeFloor) return null;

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

// ---------------------------------------------------------------------------
// Rule 3: Restricted Zone Sway (all drones must sway around restricted circle)
// ---------------------------------------------------------------------------
export function ruleRestrictedSway(
  drone: DroneState,
  kafkaMeta: KafkaMeta,
): EnrichedDecision | null {
  const restricted = SECTORS["RESTRICTED"];
  if (!restricted || !restricted.restricted) return null;

  const sway = restrictedSwayWaypoint(
    { x: drone.x, y: drone.y, z: drone.z },
    { x: drone.x + drone.speed_mps * 2, y: drone.y, z: drone.z + drone.speed_mps * 2 },
    restricted,
  );

  if (!sway) return null;

  return {
    event_type: "DECISION_UPDATE",
    timestamp: nowIso(),
    drone_id: drone.drone_id as DroneId,
    action: "RESTRICTED_SWAY",
    reason: `SWAY_AROUND_${restricted.id}`,
    transform_latency_ms: 0,
    kafka_meta: kafkaMeta,
    waypoints: [sway],
    alerts: [`RESTRICTED_SWAY_${restricted.id}`],
    triggered_rules: ["RESTRICTED_SWAY"],
  };
}

// ---------------------------------------------------------------------------
// Rule 4: Heavy Rain Broadcast
// ---------------------------------------------------------------------------
export function ruleWeatherReroute(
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

  const destSector = drone.target_zone ? SECTORS[drone.target_zone as keyof typeof SECTORS] : undefined;
  const target: Coord3D = destSector
    ? { x: destSector.center.x, y: drone.y, z: destSector.center.z }
    : { x: drone.x + 1000, y: drone.y, z: drone.z + 1000 };

  const reroute = weatherRerouteWaypoint(
    { x: drone.x, y: drone.y, z: drone.z },
    target,
    storm,
  );

  if (!reroute) return null;

  return {
    event_type: "DECISION_UPDATE",
    timestamp: nowIso(),
    drone_id: drone.drone_id as DroneId,
    action: "WEATHER_REROUTE",
    reason: `RAIN_HEAVY_STORM_${storm.id}`,
    transform_latency_ms: 0,
    kafka_meta: kafkaMeta,
    waypoints: [reroute],
    alerts: [`WEATHER_REROUTE_${storm.id}`],
    triggered_rules: ["WEATHER_REROUTE"],
  };
}

// ---------------------------------------------------------------------------
// Rule 5: 4D Separation Guard
// ---------------------------------------------------------------------------
export function ruleSeparationHold(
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
      if (
        a.status === "SAFE_LANDED_RESTING" ||
        b.status === "SAFE_LANDED_RESTING" ||
        a.status === "SAFE_LANDING" ||
        b.status === "SAFE_LANDING"
      )
        continue;

      if (
        !separationCheck(
          { x: a.x, y: a.y, z: a.z },
          { x: b.x, y: b.y, z: b.z },
        )
      )
        continue;

      // Lower-priority drone holds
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
      setRain(!getRainActive());
      decisions.push({
        event_type: "DECISION_UPDATE",
        timestamp: nowIso(),
        drone_id: "DRONE-01" as DroneId,
        action: getRainActive() ? "WEATHER_REROUTE" : "WEATHER_CLEAR",
        reason: getRainActive() ? "RAIN_HEAVY_ACTIVATED" : "STORM_CLEARED",
        transform_latency_ms: 0,
        kafka_meta: kafkaMeta,
        alerts: [getRainActive() ? "RAIN_HEAVY_ACTIVE" : "STORM_CLEARED"],
        triggered_rules: [getRainActive() ? "WEATHER_REROUTE" : "OPERATOR_OVERRIDE"],
      });
      break;
    }
    case "ABORT": {
      const target = cmd.drone_id ? drones.get(cmd.drone_id) : undefined;
      if (target) {
        target.status = "SAFE_LANDING";
        target.order_id = undefined;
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
    case "RECALL": {
      const target = cmd.drone_id ? drones.get(cmd.drone_id) : undefined;
      if (target) {
        target.status = "RETURNING";
        target.order_id = undefined;
        target.target_zone = "FACTORY";
        decisions.push({
          event_type: "DECISION_UPDATE",
          timestamp: nowIso(),
          drone_id: target.drone_id as DroneId,
          action: "OPERATOR_OVERRIDE",
          reason: `RECALL_${target.drone_id}`,
          transform_latency_ms: 0,
          kafka_meta: kafkaMeta,
          alerts: [`OPERATOR_RECALL_${target.drone_id}`],
          triggered_rules: ["OPERATOR_OVERRIDE"],
        });
      }
      break;
    }
    case "REASSIGN": {
      const target = cmd.target_drone_id ? drones.get(cmd.target_drone_id) : undefined;
      if (target) {
        target.status = "DELIVERING";
        target.order_id = cmd.order_id || "UNKNOWN";
        decisions.push({
          event_type: "DECISION_UPDATE",
          timestamp: nowIso(),
          drone_id: target.drone_id as DroneId,
          action: "OPERATOR_OVERRIDE",
          reason: `REASSIGN_TO_${target.drone_id}`,
          transform_latency_ms: 0,
          kafka_meta: kafkaMeta,
          alerts: [`OPERATOR_REASSIGN_${target.drone_id}`],
          triggered_rules: ["OPERATOR_OVERRIDE"],
        });
      }
      break;
    }
    case "PLACE_ORDER": {
      // Find best available drone for the delivery zone
      const zone = cmd.payload?.zone as string || "DISTRICT-2";
      const targetSector = SECTORS[zone as keyof typeof SECTORS];
      const candidates = Array.from(drones.values()).filter((d) => {
        if (d.status !== "IDLE") return false;
        if (d.battery_pct < BATTERY_CRITICAL_PCT) return false;
        if (targetSector && !canEnterZone(d.battery_pct, targetSector)) return false;
        return true;
      });

      if (candidates.length === 0) {
        decisions.push({
          event_type: "DECISION_UPDATE",
          timestamp: nowIso(),
          drone_id: "DRONE-01" as DroneId,
          action: "NO_AVAILABLE_DRONE",
          reason: `NO_ELIGIBLE_DRONE_FOR_${zone}`,
          transform_latency_ms: 0,
          kafka_meta: kafkaMeta,
          alerts: [`NO_AVAILABLE_DRONE_${zone}`],
          triggered_rules: ["OPERATOR_OVERRIDE"],
        });
        break;
      }

      // Score: highest battery, prefer drones that can complete the trip
      const best = candidates
        .map((c) => ({
          drone: c,
          score: c.battery_pct - (targetSector ? dist2D({ x: c.x, z: c.z }, targetSector.center) * 0.05 : 0),
        }))
        .sort((a, b) => b.score - a.score)[0];

      const lead = best.drone;
      lead.status = "DELIVERING";
      lead.order_id = cmd.order_id || "ORD-UNKNOWN";
      lead.target_zone = zone;

      decisions.push({
        event_type: "DECISION_UPDATE",
        timestamp: nowIso(),
        drone_id: lead.drone_id as DroneId,
        action: "ORDER_ASSIGNED",
        reason: `PLACE_ORDER_${cmd.order_id}_TO_${zone}`,
        transform_latency_ms: 0,
        kafka_meta: kafkaMeta,
        waypoints: targetSector
          ? [{ x: targetSector.center.x, y: 100, z: targetSector.center.z }]
          : undefined,
        alerts: [`ORDER_PLACED_${cmd.order_id}`],
        triggered_rules: ["OPERATOR_OVERRIDE"],
      });
      break;
    }
  }
  return decisions;
}
