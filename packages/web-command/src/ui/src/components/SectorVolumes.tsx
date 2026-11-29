import React, { useMemo } from "react";
import { Html, Ring } from "@react-three/drei";
import { FACTORY_ORIGIN, HIGH_RISE_ALT_M, SECTOR_LIST, SECTORS } from "@aeropulse/shared";

interface BuildingSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
}

export const SectorVolumes: React.FC = () => {
  // Skyscrapers inside HIGH-RISE (-700, 400)
  const skyscrapers = useMemo<BuildingSpec[]>(() => {
    const center = SECTORS["HIGH-RISE"].center;
    const specs: BuildingSpec[] = [];
    const offsets = [
      [-160, -120, 55, 55, 128],
      [-50, -170, 62, 50, 148],
      [90, -130, 50, 65, 120],
      [-200, 20, 58, 58, 134],
      [-60, 30, 72, 72, 155],
      [100, 50, 55, 55, 130],
      [-140, 160, 60, 52, 118],
      [30, 170, 65, 58, 136],
      [190, -30, 48, 48, 106],
      [-240, -100, 46, 46, 112],
      [150, 110, 52, 52, 125],
      [-100, -50, 68, 60, 160],
    ];
    for (const [ox, oz, w, d, h] of offsets) {
      specs.push({ x: center.x + ox, z: center.z + oz, w, d, h });
    }
    return specs;
  }, []);

  // Industrial structures for DISTRICT-1 (0, -1200)
  const mesaStructures = useMemo<BuildingSpec[]>(() => {
    const center = SECTORS["DISTRICT-1"].center;
    return [
      { x: center.x - 120, z: center.z + 80, w: 80, d: 60, h: 55 },
      { x: center.x + 100, z: center.z - 60, w: 100, d: 80, h: 42 },
      { x: center.x - 40, z: center.z - 120, w: 70, d: 70, h: 65 },
      { x: center.x + 160, z: center.z + 100, w: 60, d: 50, h: 38 },
      { x: center.x - 180, z: center.z - 80, w: 55, d: 55, h: 50 },
      { x: center.x + 20, z: center.z + 150, w: 90, d: 65, h: 45 },
    ];
  }, []);

  const secSkyport = SECTORS["DISTRICT-2"];
  const secAurora = SECTORS["HIGH-RISE"];
  const secMesa = SECTORS["DISTRICT-1"];

  return (
    <group>
      {/* Sector rings and discs */}
      {SECTOR_LIST.map((sector) => {
        const isAurora = sector.id === "HIGH-RISE";
        const isFactory = sector.id === "FACTORY";
        return (
          <group key={sector.id} position={[sector.center.x, 0, sector.center.z]}>
            {/* Ground disc */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.5, 0]}>
              <circleGeometry args={[sector.radius, 64]} />
              <meshBasicMaterial color={sector.color} transparent opacity={0.07} />
            </mesh>

            {/* Outer glowing ring */}
            <Ring
              args={[sector.radius - 5, sector.radius, 80]}
              rotation={[-Math.PI / 2, 0, 0]}
              position={[0, 1.5, 0]}
            >
              <meshBasicMaterial color={sector.color} transparent opacity={0.88} />
            </Ring>

            {/* Altitude floor ring for HIGH-RISE */}
            {isAurora && (
              <>
                <Ring
                  args={[sector.radius - 8, sector.radius, 64]}
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[0, HIGH_RISE_ALT_M, 0]}
                >
                  <meshBasicMaterial color="#60a5fa" transparent opacity={0.65} side={2} />
                </Ring>
                {/* Vertical guide pillars */}
                {[0, 60, 120, 180, 240, 300].map((deg, i) => {
                  const rad = (deg * Math.PI) / 180;
                  return (
                    <mesh key={i} position={[Math.cos(rad) * sector.radius, HIGH_RISE_ALT_M / 2, Math.sin(rad) * sector.radius]}>
                      <cylinderGeometry args={[1.5, 1.5, HIGH_RISE_ALT_M, 8]} />
                      <meshBasicMaterial color="#60a5fa" transparent opacity={0.2} />
                    </mesh>
                  );
                })}
              </>
            )}

            {/* Sector label (3D floating HTML) */}
            <Html
              position={[0, isAurora ? HIGH_RISE_ALT_M + 30 : 25, 0]}
              center
              distanceFactor={1200}
              zIndexRange={[0, 10]}
            >
              <div
                className="pointer-events-none whitespace-nowrap rounded border px-2.5 py-1 font-mono text-[12px] font-bold shadow-lg backdrop-blur-sm"
                style={{
                  borderColor: sector.color + "aa",
                  backgroundColor: sector.color + "22",
                  color: sector.color,
                }}
              >
                {isFactory ? "⚙ FACTORY HUB" :
                  sector.id === "DISTRICT-1" ? "🏭 IRONCLAD MESA" :
                  sector.id === "DISTRICT-2" ? "✈ SKYPORT DELTA" :
                  sector.id === "HIGH-RISE" ? "🏙 AURORA SPIRE" : "🏙 High-Rise"}
              </div>
            </Html>
          </group>
        );
      })}

      {/* ── FACTORY HUB ── */}
      <group position={[FACTORY_ORIGIN.x, 0, FACTORY_ORIGIN.z]}>
        {/* Helipad circle */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.8, 0]}>
          <circleGeometry args={[100, 48]} />
          <meshBasicMaterial color="#22c55e" transparent opacity={0.15} />
        </mesh>
        <Ring args={[96, 100, 48]} rotation={[-Math.PI / 2, 0, 0]} position={[0, 1.5, 0]}>
          <meshBasicMaterial color="#22c55e" transparent opacity={0.9} />
        </Ring>
        {/* 5 Drone pads */}
        {[-60, -30, 0, 30, 60].map((ox, idx) => (
          <mesh key={idx} position={[ox, 2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[9, 13, 24]} />
            <meshBasicMaterial color="#4ade80" transparent opacity={0.85} />
          </mesh>
        ))}
        {/* Factory tower */}
        <mesh position={[0, 25, -65]}>
          <boxGeometry args={[80, 50, 40]} />
          <meshStandardMaterial color="#0f172a" metalness={0.7} roughness={0.25} />
        </mesh>
        {/* Factory tower antenna */}
        <mesh position={[0, 60, -65]}>
          <cylinderGeometry args={[1, 1, 30, 8]} />
          <meshBasicMaterial color="#22c55e" transparent opacity={0.8} />
        </mesh>
        {/* Dispatch control building */}
        <mesh position={[-70, 12, 20]}>
          <boxGeometry args={[55, 24, 35]} />
          <meshStandardMaterial color="#0f172a" metalness={0.6} roughness={0.3} />
        </mesh>
      </group>

      {/* ── AURORA SPIRE — High-rise towers ── */}
      {skyscrapers.map((b, idx) => (
        <group key={`spire-${idx}`} position={[b.x, b.h / 2, b.z]}>
          <mesh>
            <boxGeometry args={[b.w, b.h, b.d]} />
            <meshStandardMaterial color="#0f172a" metalness={0.8} roughness={0.2} />
          </mesh>
          {/* Rooftop glow */}
          <mesh position={[0, b.h / 2 + 1, 0]}>
            <boxGeometry args={[b.w + 1.5, 2, b.d + 1.5]} />
            <meshBasicMaterial color="#8b5cf6" transparent opacity={0.5} />
          </mesh>
          {/* Window grid light effect */}
          <mesh position={[0, 0, 0]}>
            <boxGeometry args={[b.w - 1, b.h - 2, b.d - 1]} />
            <meshStandardMaterial
              color="#1e1b4b"
              emissive="#6d28d9"
              emissiveIntensity={0.08}
              transparent
              opacity={0.9}
            />
          </mesh>
        </group>
      ))}

      {/* ── IRONCLAD MESA — Industrial zone ── */}
      {mesaStructures.map((b, idx) => (
        <group key={`mesa-${idx}`} position={[b.x, b.h / 2, b.z]}>
          <mesh>
            <boxGeometry args={[b.w, b.h, b.d]} />
            <meshStandardMaterial color="#1c1008" metalness={0.6} roughness={0.4} />
          </mesh>
          {/* Industrial rooftop detail */}
          <mesh position={[0, b.h / 2 + 2, 0]}>
            <cylinderGeometry args={[6, 6, 15, 8]} />
            <meshStandardMaterial color="#292524" metalness={0.5} roughness={0.5} />
          </mesh>
          {/* Amber warning lights */}
          <mesh position={[0, b.h / 2 + 10, 0]}>
            <sphereGeometry args={[3, 8, 8]} />
            <meshBasicMaterial color="#f59e0b" transparent opacity={0.8} />
          </mesh>
        </group>
      ))}

      {/* ── SKYPORT DELTA — Elevated aerial port (1200, -700) ── */}
      {/* Elevated platform */}
      <group position={[secSkyport.center.x, 0, secSkyport.center.z]}>
        {/* Support pillars */}
        {[-80, 80].map((ox, i) =>
          [-80, 80].map((oz, j) => (
            <mesh key={`pillar-${i}-${j}`} position={[ox, 30, oz]}>
              <cylinderGeometry args={[8, 10, 60, 8]} />
              <meshStandardMaterial color="#1e293b" metalness={0.7} roughness={0.3} />
            </mesh>
          ))
        )}
        {/* Landing platform */}
        <mesh position={[0, 60, 0]}>
          <boxGeometry args={[280, 8, 220]} />
          <meshStandardMaterial color="#0f172a" metalness={0.6} roughness={0.3} />
        </mesh>
        {/* Platform surface markings */}
        {[-80, 0, 80].map((ox, i) => (
          <mesh key={`mark-${i}`} position={[ox, 65, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[14, 18, 24]} />
            <meshBasicMaterial color="#3b82f6" transparent opacity={0.8} />
          </mesh>
        ))}
        {/* Control tower */}
        <mesh position={[110, 100, -60]}>
          <boxGeometry args={[25, 80, 25]} />
          <meshStandardMaterial color="#0f172a" metalness={0.7} roughness={0.25} />
        </mesh>
        {/* Tower beacon */}
        <mesh position={[110, 142, -60]}>
          <sphereGeometry args={[5, 12, 12]} />
          <meshBasicMaterial color="#3b82f6" transparent opacity={0.9} />
        </mesh>
      </group>

      {/* ── HIGH-RISE altitude floor plane ── */}
      <mesh
        position={[secAurora.center.x, HIGH_RISE_ALT_M, secAurora.center.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[secAurora.radius, 48]} />
        <meshBasicMaterial color="#8b5cf6" transparent opacity={0.04} side={2} depthWrite={false} />
      </mesh>

      {/* Ground grid reference lines between sectors */}
      {[
        { from: [0, 0], to: [0, -1700], color: "#f59e0b" },      // Factory → Ironclad Mesa
        { from: [0, 0], to: [1200, -700], color: "#3b82f6" },    // Factory → Skyport Delta
        { from: [0, 0], to: [-1300, 900], color: "#8b5cf6" },    // Factory → Aurora Spire
      ].map(({ from, to, color }, i) => (
        <group key={`lane-${i}`}>
          <mesh
            position={[
              (from[0] + to[0]) / 2,
              0.3,
              (from[1] + to[1]) / 2,
            ]}
            rotation={[
              -Math.PI / 2,
              0,
              -Math.atan2(to[0] - from[0], to[1] - from[1]),
            ]}
          >
            <planeGeometry
              args={[
                4,
                Math.hypot(to[0] - from[0], to[1] - from[1]),
              ]}
            />
            <meshBasicMaterial color={color} transparent opacity={0.08} />
          </mesh>
        </group>
      ))}
    </group>
  );
};