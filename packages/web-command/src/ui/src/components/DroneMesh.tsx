import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, Line } from "@react-three/drei";
import * as THREE from "three";
import { UIDroneState } from "../lib/wsClient";

interface DroneMeshProps {
  drone: UIDroneState;
  selected: boolean;
  onSelect: (id: UIDroneState["drone_id"]) => void;
}

const STATUS_COLOR: Record<string, string> = {
  IDLE: "#94a3b8",
  TAKEOFF: "#38bdf8",
  DELIVERING: "#22c55e",        // Green while holding order
  SAFE_LANDING: "#ef4444",      // Red while landing (fault/abort)
  SAFE_LANDED_RESTING: "#ef4444", // Consistently red once landed
  RETURNING: "#eab308",         // Yellow after delivery
  HOLDING: "#eab308",
  FAULT: "#ef4444",
};

export const DroneMesh: React.FC<DroneMeshProps> = ({ drone, selected, onSelect }) => {
  const groupRef = useRef<THREE.Group>(null);
  const rotorRefs = useRef<(THREE.Mesh | null)[]>([]);
  const posRef = useRef(new THREE.Vector3(drone.x, drone.y, drone.z));
  const dropRef = useRef<THREE.Mesh | null>(null);

  const isBatteryLow = drone.battery_pct < 25;
  const isLanded = drone.status === "SAFE_LANDED_RESTING";
  const hasOrder = !!drone.order_id;
  // Priority: battery low (blinking red) > landed (red) > holding order (green) > status color
  const ledColor = isBatteryLow
    ? (Math.floor(Date.now() / 500) % 2 === 0 ? "#ef4444" : "#1e293b")
    : isLanded
      ? "#ef4444"
      : hasOrder
        ? "#22c55e"  // Green while holding an order
        : (STATUS_COLOR[drone.status] || "#94a3b8");
  const isHeavy = drone.drone_id === "KING";
  const isSpinning = drone.status !== "IDLE" && drone.status !== "SAFE_LANDED_RESTING" && !isBatteryLow;

  // 60fps smooth interpolation between 1Hz/WS updates + continuous rotor spin
  useFrame((_, delta) => {
    const target = new THREE.Vector3(drone.x, drone.y, drone.z);
    posRef.current.lerp(target, Math.min(1, delta * 8));

    if (groupRef.current) {
      groupRef.current.position.copy(posRef.current);
      // Subtle forward pitch when moving
      const vx = target.x - posRef.current.x;
      const vz = target.z - posRef.current.z;
      const speed = Math.hypot(vx, vz);
      if (speed > 0.5) {
        groupRef.current.rotation.y = THREE.MathUtils.lerp(
          groupRef.current.rotation.y,
          Math.atan2(vx, vz),
          Math.min(1, delta * 6),
        );
        groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, 0.14, delta * 5);
      } else {
        groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, 0, delta * 5);
      }
    }

    const spinSpeed = isSpinning ? 28 : 0.4;
    for (const r of rotorRefs.current) {
      if (r) r.rotation.y += spinSpeed * delta;
    }
  });

  // Glowing 3D waypoint spline
  const routePoints = useMemo<[number, number, number][]>(() => {
    if (drone.status === "IDLE" || drone.status === "SAFE_LANDED_RESTING") return [];
    const pts: [number, number, number][] = [
      [drone.x, Math.max(2, drone.y), drone.z],
      [drone.target_x, Math.max(2, drone.target_y), drone.target_z],
    ];
    for (const wp of drone.waypoints) {
      pts.push([wp.x, Math.max(2, wp.y), wp.z]);
    }
    return pts;
  }, [drone.x, drone.y, drone.z, drone.target_x, drone.target_y, drone.target_z, drone.waypoints, drone.status]);

  const armOffset = isHeavy ? 11 : 8;
  const scale = isHeavy ? 1.35 : 1.0;

  return (
    <>
      {routePoints.length >= 2 && (
        <Line
          points={routePoints}
          color={ledColor}
          lineWidth={selected ? 2.5 : 1.5}
          transparent
          opacity={selected ? 0.9 : 0.45}
          dashed
          dashSize={18}
          gapSize={10}
        />
      )}

      <group
        ref={groupRef}
        position={[drone.x, drone.y, drone.z]}
        scale={scale}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(drone.drone_id);
        }}
      >
        {/* Central Chassis */}
        <mesh position={[0, 3, 0]}>
          <boxGeometry args={[10, 4, 14]} />
          <meshStandardMaterial color={selected ? "#e2e8f0" : "#1e293b"} metalness={0.8} roughness={0.2} />
        </mesh>

        {/* Status LED Beacon */}
        <mesh position={[0, 6, 0]}>
          <sphereGeometry args={[2.2, 16, 16]} />
          <meshBasicMaterial color={ledColor} />
        </mesh>

        {/* Cargo Pod (when carrying an order) — green while holding */}
        {drone.order_id && (
          <mesh position={[0, -1, 0]}>
            <boxGeometry args={[7, 4, 9]} />
            <meshStandardMaterial color="#22c55e" emissive="#16a34a" emissiveIntensity={0.4} />
          </mesh>
        )}

        {/* Order drop — falling package when delivering */}
        {drone.status === "RETURNING" && !drone.order_id && (
          <group position={[0, -5, 0]}>
            <mesh>
              <boxGeometry args={[5, 5, 5]} />
              <meshStandardMaterial color="#f59e0b" emissive="#d97706" emissiveIntensity={0.3} />
            </mesh>
            {/* Drop trail */}
            <mesh position={[0, 8, 0]}>
              <cylinderGeometry args={[0.5, 0.5, 16, 8]} />
              <meshBasicMaterial color="#f59e0b" transparent opacity={0.4} />
            </mesh>
          </group>
        )}

        {/* Delivery flash — shows briefly when order just delivered */}
        {drone.status === "RETURNING" && !drone.order_id && (
          <mesh position={[0, 2, 0]}>
            <sphereGeometry args={[8, 16, 16]} />
            <meshBasicMaterial color="#22c55e" transparent opacity={0.6} />
          </mesh>
        )}

        {/* 4 Arms + Spinning Rotors */}
        {[
          [-armOffset, -armOffset],
          [armOffset, -armOffset],
          [-armOffset, armOffset],
          [armOffset, armOffset],
        ].map(([ax, az], idx) => (
          <group key={idx} position={[ax, 4, az]}>
            <mesh position={[-ax / 2, -0.5, -az / 2]} rotation={[0, Math.atan2(ax, az), 0]}>
              <boxGeometry args={[1.4, 1, Math.hypot(ax, az)]} />
              <meshStandardMaterial color="#475569" metalness={0.7} roughness={0.3} />
            </mesh>
            <mesh
              ref={(el) => {
                rotorRefs.current[idx] = el;
              }}
              position={[0, 1.2, 0]}
            >
              <cylinderGeometry args={[5.5, 5.5, 0.35, 16]} />
              <meshBasicMaterial color={ledColor} transparent opacity={isSpinning ? 0.55 : 0.25} />
            </mesh>
          </group>
        ))}

        {/* Selection Ring */}
        {selected && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.5, 0]}>
            <ringGeometry args={[14, 17, 32]} />
            <meshBasicMaterial color="#38bdf8" side={2} />
          </mesh>
        )}

        {/* Floating HUD Label - removed to reduce clutter */}
      </group>
    </>
  );
};
