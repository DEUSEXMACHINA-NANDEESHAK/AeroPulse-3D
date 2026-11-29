import React, { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, Ring } from "@react-three/drei";
import * as THREE from "three";
import { StormCell as StormCellType } from "../lib/wsClient";

interface StormCellProps {
  stormCell: StormCellType | null;
  rainActive: boolean;
}

export const StormCell: React.FC<StormCellProps> = ({ stormCell, rainActive }) => {
  const cloudRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (cloudRef.current) {
      cloudRef.current.rotation.y += delta * 0.35;
    }
  });

  if (!rainActive || !stormCell) return null;

  return (
    <group position={[stormCell.center.x, 0, stormCell.center.z]}>
      {/* Ground Storm Footprint */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 2, 0]}>
        <circleGeometry args={[stormCell.radius, 64]} />
        <meshBasicMaterial color="#7c3aed" transparent opacity={0.18} />
      </mesh>
      <Ring
        args={[stormCell.radius - 5, stormCell.radius, 64]}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 3, 0]}
      >
        <meshBasicMaterial color="#a855f7" transparent opacity={0.9} />
      </Ring>

      {/* Volumetric Storm Cylinder */}
      <mesh position={[0, 110, 0]}>
        <cylinderGeometry args={[stormCell.radius, stormCell.radius * 0.92, 220, 48, 1, true]} />
        <meshBasicMaterial
          color="#6d28d9"
          transparent
          opacity={0.14}
          side={2}
          depthWrite={false}
        />
      </mesh>

      {/* Rotating Cloud Canopy */}
      <group ref={cloudRef} position={[0, 210, 0]}>
        {[0, 1, 2, 3, 4].map((i) => {
          const angle = (i / 5) * Math.PI * 2;
          const r = stormCell.radius * 0.42;
          return (
            <mesh key={i} position={[Math.cos(angle) * r, (i % 2) * 14, Math.sin(angle) * r]}>
              <sphereGeometry args={[stormCell.radius * 0.38, 16, 16]} />
              <meshStandardMaterial
                color="#4c1d95"
                emissive="#5b21b6"
                emissiveIntensity={0.35}
                transparent
                opacity={0.45}
              />
            </mesh>
          );
        })}
      </group>

      <Html position={[0, 245, 0]} center distanceFactor={1400}>
        <div className="pointer-events-none whitespace-nowrap rounded border border-purple-400/80 bg-purple-950/90 px-2.5 py-1 font-mono text-[11px] font-bold text-purple-200 shadow-lg">
          ⛈ RAIN_HEAVY STORM CELL · WEATHER_REROUTE ACTIVE
        </div>
      </Html>
    </group>
  );
};
