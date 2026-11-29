import React from "react";
import { Canvas } from "@react-three/fiber";
import { Grid, OrbitControls, Stars } from "@react-three/drei";
import { DroneId } from "@aeropulse/shared";
import { StormCell as StormCellType, UIDroneState } from "../lib/wsClient";
import { SectorVolumes } from "./SectorVolumes";
import { DroneMesh } from "./DroneMesh";
import { StormCell } from "./StormCell";

interface AirspaceCanvasProps {
  drones: UIDroneState[];
  selectedDroneId: DroneId;
  onSelectDrone: (id: DroneId) => void;
  rainActive: boolean;
  stormCell: StormCellType | null;
}

export const AirspaceCanvas: React.FC<AirspaceCanvasProps> = ({
  drones,
  selectedDroneId,
  onSelectDrone,
  rainActive,
  stormCell,
}) => {
  return (
    <div className="absolute inset-0 z-0 h-full w-full">
      <Canvas
        camera={{ position: [0, 800, 1200], fov: 55, near: 5, far: 6000 }}
        dpr={[1, 1.5]}
        frameloop="demand"
      >
        <color attach="background" args={["#050811"]} />
        <fog attach="fog" args={["#050811", 1800, 4000]} />

        <ambientLight intensity={0.6} />
        <directionalLight position={[400, 800, 600]} intensity={0.9} color="#e2e8f0" />

        <SectorVolumes />
        <StormCell stormCell={stormCell} rainActive={rainActive} />

        {drones.map((drone) => (
          <DroneMesh
            key={drone.drone_id}
            drone={drone}
            selected={drone.drone_id === selectedDroneId}
            onSelect={onSelectDrone}
          />
        ))}

        <OrbitControls
          makeDefault
          enableDamping
          dampingFactor={0.08}
          minDistance={80}
          maxDistance={2000}
          maxPolarAngle={Math.PI / 2 - 0.04}
          target={[0, 10, -50]}
        />
      </Canvas>
    </div>
  );
};
