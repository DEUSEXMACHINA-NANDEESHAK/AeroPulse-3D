// ============================================================================
// @aeropulse/shared — Foundation: types, sector geometry, geofence rules, helpers
// AeroPulse 3D — Configure 2026
// ============================================================================

/*-----------------------------------------------------------------------------
  World / coordinate constants
-----------------------------------------------------------------------------*/
export const WORLD_BOUND = 2000; // meters, x and z in [-2000, 2000]
export const MAX_ALTITUDE = 400; // meters, y in [0, 400]
export const FACTORY_ORIGIN = { x: 0, y: 0, z: 0 }; // Factory pad at origin

// Drone fleet — 5 drones with unique immutable names
export const DRONE_IDS = [
  "KING",
  "JACK",
  "QUEEN",
  "JOKER",
  "ACE",
] as const;

export type DroneId = (typeof DRONE_IDS)[number];

// All drones are normal delivery drones (no cargo type distinction)
export const DRONE_TYPES: Record<DroneId, "DELIVERY_DRONE"> = {
  "KING": "DELIVERY_DRONE",
  "JACK": "DELIVERY_DRONE",
  "QUEEN": "DELIVERY_DRONE",
  "JOKER": "DELIVERY_DRONE",
  "ACE": "DELIVERY_DRONE",
};

// Battery profiles per drone (initial battery %) — ALL drones start at 100%
export const DRONE_BATTERY_PROFILES: Record<DroneId, number> = {
  "KING": 100,
  "JACK": 100,
  "QUEEN": 100,
  "JOKER": 100,
  "ACE": 100,
};

// Battery drain SPEED per drone (different drain rates — higher = drains faster)
export const DRONE_BATTERY_DRAIN_SPEED: Record<DroneId, number> = {
  "KING": 0.8,   // Efficient — drains 0.8x
  "JACK": 1.0,   // Normal
  "QUEEN": 1.1,  // Slightly fast
  "JOKER": 1.3,  // Moderate
  "ACE": 1.5,    // Fastest — drains 1.5x
};

// Battery thresholds
export const BATTERY_CRITICAL_PCT = 25;
export const BATTERY_DEAD_PCT = 15;        // Cannot be reassigned below this
export const BATTERY_RESET_ON_RETURN = true; // Reset to 100% when drone returns to base

/*-----------------------------------------------------------------------------
  Speed / timing constants
  Target: farthest sector (IRONCLAD MESA at z=-1700) must be reached in ~15s.
  At 60fps, each tick dt=1/60s.  dist ≈ 1700m.  speed = 1700/15 ≈ 113 m/s.
  We use capped linear velocity approach (not lerp) so the time is predictable.
-----------------------------------------------------------------------------*/
export const MAX_SPEED_MPS = 115;           // Max m/s — farthest sector in ~15s
export const ACCELERATION_MPS2 = 60;        // Smooth ramp up
export const BATTERY_DRAIN_PER_METER = 0.004; // Less drain for bigger world

// Separation guard thresholds (4D corridor)
export const SEPARATION_HORIZ_M = 80;
export const SEPARATION_VERT_M = 20;

// High-rise altitude floor
export const HIGH_RISE_ALT_M = 145;

// Kafka topic prefix placeholder — replaced at runtime by process.env.TEAM_PREFIX
export const TEAM_PREFIX_PLACEHOLDER = "<team_prefix>";

/*-----------------------------------------------------------------------------
  Enums / types
-----------------------------------------------------------------------------*/
export type DroneType = "DELIVERY_DRONE";

export type DroneStatus =
  | "IDLE"
  | "TAKEOFF"
  | "DELIVERING"
  | "SAFE_LANDING"
  | "SAFE_LANDED_RESTING"
  | "RETURNING"
  | "HOLDING"
  | "FAULT";

export type CommandType =
  | "PLACE_ORDER"
  | "DRAIN_BATTERY"
  | "TOGGLE_RAIN"
  | "ABORT"
  | "REASSIGN"
  | "RECALL";

export type RuleTrigger =
  | "SAFE_LANDING_HANDOFF"
  | "RELAY_DISPATCH"
  | "ALTITUDE_CLIMB"
  | "WEATHER_REROUTE"
  | "SEPARATION_HOLD"
  | "OPERATOR_OVERRIDE"
  | "CASCADE_HANDOFF"
  | "BATTERY_RESET";

// Delivery zone IDs
export type DeliveryZone = "IRONCLAD-MESA" | "SKYPORT-DELTA" | "AURORA-SPIRE";

/*-----------------------------------------------------------------------------
  Core event schemas
-----------------------------------------------------------------------------*/
export interface Coord3D {
  x: number;
  y: number;
  z: number;
}

export interface Coord2D {
  x: number;
  z: number;
}

export interface Sector {
  id: "FACTORY" | "IRONCLAD-MESA" | "SKYPORT-DELTA" | "AURORA-SPIRE";
  name: string;
  color: string;
  center: Coord2D;
  radius: number;
  altitudeFloor?: number;
  minBatteryPct?: number; // Minimum battery required to enter this zone
  restricted?: boolean;   // If true, drones must route around it
}

export interface DroneTelemetry {
  event_type: "TELEMETRY";
  timestamp: string;
  drone_id: DroneId;
  drone_type: DroneType;
  x: number;
  y: number;
  z: number;
  speed_mps: number;
  battery_pct: number;
  status: DroneStatus;
  order_id?: string;
  target_zone?: string;
}

export interface CommandEvent {
  event_type: "COMMAND";
  command: CommandType;
  timestamp: string;
  drone_id?: DroneId;
  target_drone_id?: DroneId;
  order_id?: string;
  payload?: Record<string, unknown>;
}

export interface KafkaMeta {
  topic: string;
  partition: number;
  offset: string | number;
}

export interface Handoff {
  order_id: string;
  from_drone: DroneId;
  to_drone: DroneId;
  pickup_coords: Coord3D;
}

export interface EnrichedDecision {
  event_type: "DECISION_UPDATE";
  timestamp: string;
  drone_id: DroneId;
  action: string;
  reason: string;
  transform_latency_ms: number;
  kafka_meta: KafkaMeta;
  handoff?: Handoff;
  waypoints?: Coord3D[];
  alerts?: string[];
  triggered_rules: RuleTrigger[];
}

/*-----------------------------------------------------------------------------
  Sector definitions — FACTORY (hub) + 3 delivery zones
  Sectors placed FAR APART so longest flight is ~15s at MAX_SPEED_MPS.

  Layout (top-down, z goes south):
    AURORA-SPIRE   — NW at (-1300,  900) — High-rise luxury towers
    FACTORY        — Centre at (0, 0)
    SKYPORT-DELTA  — NE at (1200, -700) — Elevated aerial port
    IRONCLAD-MESA  — South at (0, -1700) — Industrial mesa district
-----------------------------------------------------------------------------*/
export const SECTORS: Record<string, Sector> = {
  "FACTORY": {
    id: "FACTORY",
    name: "Factory Hub",
    color: "#22c55e",
    center: { x: 0, z: 0 },
    radius: 220,
  },
  "IRONCLAD-MESA": {
    id: "IRONCLAD-MESA",
    name: "Ironclad Mesa",
    color: "#f59e0b",
    center: { x: 0, z: -1700 },
    radius: 350,
    minBatteryPct: 30,
  },
  "SKYPORT-DELTA": {
    id: "SKYPORT-DELTA",
    name: "Skyport Delta",
    color: "#3b82f6",
    center: { x: 1200, z: -700 },
    radius: 300,
    minBatteryPct: 0,
  },
  "AURORA-SPIRE": {
    id: "AURORA-SPIRE",
    name: "Aurora Spire",
    color: "#8b5cf6",
    center: { x: -1300, z: 900 },
    radius: 380,
    altitudeFloor: HIGH_RISE_ALT_M,
    minBatteryPct: 50,
  },
} as const;

export const SECTOR_LIST: Sector[] = Object.values(SECTORS);

/*-----------------------------------------------------------------------------
  Rain corridor zones — these are midpoints between factory and each sector.
  Rain can spawn anywhere in these "flight corridors".
-----------------------------------------------------------------------------*/
export const RAIN_CORRIDOR_POSITIONS: Array<{ x: number; z: number; label: string }> = [
  // Factory → Ironclad Mesa corridor (south)
  { x: -150, z: -800,  label: "South Corridor A" },
  { x:  150, z: -1000, label: "South Corridor B" },
  // Factory → Skyport Delta corridor (east)
  { x:  600, z: -350,  label: "East Corridor A" },
  { x:  900, z: -550,  label: "East Corridor B" },
  // Factory → Aurora Spire corridor (NW)
  { x: -600, z:  400,  label: "NW Corridor A" },
  { x: -950, z:  600,  label: "NW Corridor B" },
  // Cross-district
  { x:  200, z: -1300, label: "Deep South" },
  { x: -400, z: -600,  label: "Mid-West" },
];

/*-----------------------------------------------------------------------------
  Pure geometry helpers
-----------------------------------------------------------------------------*/

export function dist2D(a: Coord2D, b: Coord2D): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function dist3D(a: Coord3D, b: Coord3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function pointInCircle(x: number, z: number, sector: Sector): boolean {
  return dist2D({ x, z }, sector.center) <= sector.radius;
}

export function sectorsAt(x: number, z: number): string[] {
  return SECTOR_LIST.filter((s) => pointInCircle(x, z, s)).map((s) => s.id);
}

// All drones are normal delivery drones — no type-based restrictions
export function isAuthorized(_droneType: DroneType, _sector: Sector): boolean {
  return true;
}

export function separationCheck(a: Coord3D, b: Coord3D): boolean {
  const horizontal = dist2D({ x: a.x, z: a.z }, { x: b.x, z: b.z });
  const vertical = Math.abs(a.y - b.y);
  return horizontal < SEPARATION_HORIZ_M && vertical < SEPARATION_VERT_M;
}

export function clampToWorldBounds(x: number, z: number): Coord2D {
  return {
    x: Math.max(-WORLD_BOUND, Math.min(WORLD_BOUND, x)),
    z: Math.max(-WORLD_BOUND, Math.min(WORLD_BOUND, z)),
  };
}

export function scoreBackupDrone(
  batteryPct: number,
  distanceToResting: number,
  isZoneAuthorized: boolean,
): number {
  if (!isZoneAuthorized) return -Infinity;
  return batteryPct - distanceToResting * 0.1;
}

export function topicName(suffix: string, teamPrefix: string): string {
  return `${teamPrefix}_${suffix}`;
}

export const TOPICS = {
  TELEMETRY_RAW: "drone_telemetry_raw",
  COMMANDS: "env_and_commands",
  DECISIONS_ENRICHED: "drone_decisions_enriched",
} as const;

/*-----------------------------------------------------------------------------
  Circle / line intersection helpers (for sway & weather reroute)
-----------------------------------------------------------------------------*/

export function lineIntersectsCircle(
  p1: Coord2D,
  p2: Coord2D,
  center: Coord2D,
  radius: number,
): boolean {
  const dx = p2.x - p1.x;
  const dz = p2.z - p1.z;
  const len2 = dx * dx + dz * dz;
  if (len2 === 0) return dist2D(p1, center) < radius - 1e-6;

  let t = ((center.x - p1.x) * dx + (center.z - p1.z) * dz) / len2;
  t = Math.max(0, Math.min(1, t));

  const closestX = p1.x + t * dx;
  const closestZ = p1.z + t * dz;
  return dist2D({ x: closestX, z: closestZ }, center) < radius - 1e-6;
}

export function tangentPoints(
  point: Coord2D,
  center: Coord2D,
  radius: number,
): Coord2D[] {
  const d = dist2D(point, center);
  if (d <= radius) return [];

  const theta = Math.atan2(center.z - point.z, center.x - point.x);
  const alpha = Math.acos(Math.min(1, radius / d));

  const results: Coord2D[] = [];
  for (const sign of [-1, 1]) {
    const angle = theta + sign * alpha;
    results.push({
      x: center.x + radius * Math.cos(angle),
      z: center.z + radius * Math.sin(angle),
    });
  }
  return results;
}

/**
 * Restricted zone sway — drone flies along the circular border to the other side.
 * Returns a waypoint on the circle boundary that routes around the restricted zone.
 */
export function restrictedSwayWaypoint(
  current: Coord3D,
  target: Coord3D,
  restrictedSector: Sector,
): Coord3D | null {
  const p1: Coord2D = { x: current.x, z: current.z };
  const p2: Coord2D = { x: target.x, z: target.z };
  const { center, radius } = restrictedSector;

  if (!lineIntersectsCircle(p1, p2, center, radius)) {
    return null; // No intersection — no sway needed
  }

  const tangents = tangentPoints(p1, center, radius);
  if (tangents.length === 0) return null;

  let best: Coord3D | null = null;
  let bestCost = Infinity;

  for (const t of tangents) {
    const leg1 = dist2D(p1, t);
    const leg2 = dist2D(t, p2);
    const total = leg1 + leg2;
    if (lineIntersectsCircle(t, p2, center, radius)) continue;
    if (total < bestCost) {
      bestCost = total;
      best = { x: t.x, y: current.y, z: t.z };
    }
  }

  return best;
}

/**
 * Weather circumnavigation routing:
 * Returns the FULL arc path (multiple waypoints) around the storm circle.
 * The drone should traverse these waypoints in order to stay on the boundary.
 */
export function weatherRerouteWaypoints(
  current: Coord3D,
  target: Coord3D,
  storm: { id: string; center: Coord2D; radius: number; severity: string; active: boolean },
  arcSteps: number = 8,
): Coord3D[] {
  if (!storm.active) return [];

  const p1: Coord2D = { x: current.x, z: current.z };
  const p2: Coord2D = { x: target.x, z: target.z };

  const margin = 1.3; // buffer margin around storm
  const effectiveRadius = storm.radius * margin;

  if (!lineIntersectsCircle(p1, p2, storm.center, effectiveRadius)) {
    return []; // path doesn't cross storm
  }

  // If we're already inside the storm circle, push outward immediately
  const distToCenter = dist2D(p1, storm.center);
  let startPt = p1;
  if (distToCenter < effectiveRadius) {
    // Push directly outward to circle boundary
    const angle = Math.atan2(p1.z - storm.center.z, p1.x - storm.center.x);
    startPt = {
      x: storm.center.x + Math.cos(angle) * (effectiveRadius + 10),
      z: storm.center.z + Math.sin(angle) * (effectiveRadius + 10),
    };
  }

  const tangents = tangentPoints(startPt, storm.center, effectiveRadius);
  if (tangents.length === 0) return [];

  // Pick the tangent that gives the shortest arc to destination
  let bestEntry: Coord2D | null = null;
  let bestCost = Infinity;

  for (const t of tangents) {
    const leg1 = dist2D(startPt, t);
    const leg2 = dist2D(t, p2);
    if (leg1 + leg2 < bestCost) {
      bestCost = leg1 + leg2;
      bestEntry = t;
    }
  }

  if (!bestEntry) return [];

  // Find entry and exit angles on the storm circle
  const entryAngle = Math.atan2(bestEntry.z - storm.center.z, bestEntry.x - storm.center.x);
  
  // Find exit tangent from circle to target
  const exitTangents = tangentPoints(p2, storm.center, effectiveRadius);
  let bestExit: Coord2D = bestEntry;
  let bestExitCost = Infinity;
  for (const t of exitTangents) {
    const cost = dist2D(t, p2);
    if (!lineIntersectsCircle(t, p2, storm.center, effectiveRadius) && cost < bestExitCost) {
      bestExitCost = cost;
      bestExit = t;
    }
  }

  const exitAngle = Math.atan2(bestExit.z - storm.center.z, bestExit.x - storm.center.x);

  // Generate arc waypoints from entryAngle to exitAngle, going the shorter way round
  let deltaAngle = exitAngle - entryAngle;
  // Normalize to [-π, π]
  while (deltaAngle > Math.PI) deltaAngle -= 2 * Math.PI;
  while (deltaAngle < -Math.PI) deltaAngle += 2 * Math.PI;

  const waypoints: Coord3D[] = [];
  for (let i = 0; i <= arcSteps; i++) {
    const frac = i / arcSteps;
    const angle = entryAngle + deltaAngle * frac;
    waypoints.push({
      x: storm.center.x + Math.cos(angle) * effectiveRadius,
      y: current.y,
      z: storm.center.z + Math.sin(angle) * effectiveRadius,
    });
  }

  // Add final destination
  waypoints.push({ x: target.x, y: target.y, z: target.z });

  return waypoints;
}

/** Legacy single-waypoint version kept for backward compat */
export function weatherRerouteWaypoint(
  current: Coord3D,
  target: Coord3D,
  storm: { id: string; center: Coord2D; radius: number; severity: string; active: boolean },
): Coord3D | null {
  const pts = weatherRerouteWaypoints(current, target, storm, 1);
  return pts.length > 0 ? pts[0] : null;
}

export function canEnterZone(droneBatteryPct: number, zone: Sector): boolean {
  if (!zone.minBatteryPct) return true;
  return droneBatteryPct >= zone.minBatteryPct;
}

export const STORM_CELL_DEFAULT = {
  id: "STORM-1",
  center: { x: -150, z: -800 },
  radius: 280,
  severity: "RAIN_HEAVY",
  active: false, // starts inactive
};
