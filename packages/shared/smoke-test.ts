// Smoke test for @aeropulse/shared
import {
  isAuthorized,
  separationCheck,
  SECTORS,
  DRONE_TYPES,
  BATTERY_CRITICAL_PCT,
  HIGH_RISE_ALT_M,
  pointInCircle,
  sectorsAt,
  detourWaypoint,
  weatherRerouteWaypoint,
  lineIntersectsCircle,
  tangentPoints,
  clampToWorldBounds,
  scoreBackupDrone,
  dist2D,
  dist3D,
  Coord3D,
} from "./src/index.ts";

let failures = 0;
function assert(cond: boolean, msg: string) {
  if (cond) {
    console.log("PASS:", msg);
  } else {
    console.error("FAIL:", msg);
    failures++;
  }
}

// ---- Authorization ----
assert(isAuthorized("HEAVY_CARGO", SECTORS["SEC-EAST"]) === false, "HEAVY_CARGO blocked from SEC-EAST");
assert(isAuthorized("LIGHT_EXPRESS", SECTORS["SEC-EAST"]) === true, "LIGHT_EXPRESS allowed in SEC-EAST");
assert(isAuthorized("HEAVY_CARGO", SECTORS["SEC-NORTH"]) === true, "HEAVY_CARGO allowed in open SEC-NORTH");
assert(isAuthorized("LIGHT_EXPRESS", SECTORS["SEC-CENTRAL"]) === true, "LIGHT_EXPRESS allowed in SEC-CENTRAL");

// ---- Sector occupancy ----
assert(pointInCircle(0, 600, SECTORS["SEC-NORTH"]) === true, "Factory center inside SEC-NORTH");
assert(pointInCircle(300, 600, SECTORS["SEC-NORTH"]) === false, "300m east of factory outside SEC-NORTH (r=250)");
assert(sectorsAt(-700, 400).includes("SEC-CENTRAL"), "SEC-CENTRAL center inside SEC-CENTRAL");
assert(sectorsAt(400, -800).includes("SEC-SOUTH"), "SEC-SOUTH center inside SEC-SOUTH");

// ---- Distances ----
assert(dist2D({ x: 0, z: 0 }, { x: 3, z: 4 }) === 5, "3-4-5 triangle in 2D");
assert(dist3D({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }) === 5, "3-4-0 triangle in 3D");

// ---- Separation ----
assert(separationCheck({ x: 0, y: 100, z: 0 }, { x: 50, y: 110, z: 0 }) === true, "Separation: 50m horiz + 10m vert -> hold");
assert(separationCheck({ x: 0, y: 100, z: 0 }, { x: 100, y: 110, z: 0 }) === false, "No separation: 100m horiz > 80m");
assert(separationCheck({ x: 0, y: 100, z: 0 }, { x: 50, y: 130, z: 0 }) === false, "No separation: 30m vert > 20m");

// ---- Constants ----
assert(BATTERY_CRITICAL_PCT === 25, "Critical battery threshold 25%");
assert(HIGH_RISE_ALT_M === 145, "High-rise altitude floor 145m");
assert(Object.keys(SECTORS).length === 4, "4 sectors defined");

// ---- Line-circle intersection ----
const center = { x: 0, z: 0 };
assert(lineIntersectsCircle({ x: -10, z: 0 }, { x: 10, z: 0 }, center, 5) === true, "Line through circle intersects");
assert(lineIntersectsCircle({ x: -10, z: 10 }, { x: 10, z: 10 }, center, 5) === false, "Line above circle misses");
assert(lineIntersectsCircle({ x: 0, z: 0 }, { x: 0, z: 0 }, center, 5) === true, "Point inside circle counts as intersect");

// ---- Tangent points ----
const tangents = tangentPoints({ x: -10, z: 0 }, { x: 0, z: 0 }, 5);
assert(tangents.length === 2, "Two tangents from external point");
const inside = tangentPoints({ x: 0, z: 0 }, { x: 0, z: 0 }, 5);
assert(inside.length === 0, "No tangents from center point");

// ---- Detour waypoint ----
const restricted = SECTORS["SEC-EAST"]; // center (700,-400), r=400

// Path that crosses SEC-EAST should get a detour
const crossing = detourWaypoint(
  { x: 200, y: 100, z: -400 },  // west of SEC-EAST, outside (dist=500>400)
  { x: 1200, y: 100, z: -400 }, // east of SEC-EAST, outside (dist=500>400)
  restricted,
);
assert(crossing !== null, "Detour waypoint returned for crossing path");
if (crossing) {
  assert(crossing.y === 100, "Detour preserves altitude");
  // Detour point should be at or near the circle boundary
  const d = dist2D({ x: crossing.x, z: crossing.z }, restricted.center);
  assert(d >= restricted.radius * 0.9 && d <= restricted.radius * 1.1, "Detour on circle boundary");
}

// Path that misses SEC-EAST should get null
const clear = detourWaypoint(
  { x: -1400, y: 100, z: 1400 },
  { x: -1300, y: 100, z: 1300 },
  restricted,
);
assert(clear === null, "No detour for path clear of SEC-EAST");

// ---- Weather reroute ----
const storm: import("./src/index.ts").StormCell = {
  id: "STORM-1",
  center: { x: 0, z: 0 },
  radius: 200,
  severity: "RAIN_HEAVY",
  active: true,
};

const weatherCrossing = weatherRerouteWaypoint(
  { x: -500, y: 100, z: 0 },
  { x: 500, y: 100, z: 0 },
  storm,
);
assert(weatherCrossing !== null, "Weather reroute returned for crossing storm path");

const inactiveStorm = { ...storm, active: false };
assert(weatherRerouteWaypoint({ x: -500, y: 100, z: 0 }, { x: 500, y: 100, z: 0 }, inactiveStorm) === null, "No reroute for inactive storm");

// ---- Clamp ----
const clamped = clampToWorldBounds(2000, -2000);
assert(clamped.x === 1500 && clamped.z === -1500, "Clamp to world bounds");

// ---- Score backup ----
const authorized = scoreBackupDrone(80, 100, true);
const unauthorized = scoreBackupDrone(90, 50, false);
assert(authorized > unauthorized, "Authorized drone scores higher than unauthorized");
assert(authorized === 80 - 100 * 0.1, "Score formula: battery - distance*0.1");

// ---- Topic naming ----
import { topicName, TOPICS } from "./src/index.ts";
assert(topicName(TOPICS.TELEMETRY_RAW, "team-a") === "team-a_drone_telemetry_raw", "Team-prefixed topic");

if (failures > 0) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
} else {
  console.log("\nAll shared smoke tests passed.");
}
