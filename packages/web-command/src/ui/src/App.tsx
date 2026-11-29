import React, { useEffect, useRef, useState } from "react";
import { DRONE_IDS, DRONE_TYPES, DroneId, EnrichedDecision } from "@aeropulse/shared";
import { AirspaceCanvas } from "./components/AirspaceCanvas";
import { CommandHUD } from "./components/CommandHUD";
import { OrderView } from "./components/OrderView";
import { PipelineInspector } from "./components/PipelineInspector";
import { CommandPayload, StormCell, UIDroneState, createWSClient } from "./lib/wsClient";

const INITIAL_DRONES: UIDroneState[] = DRONE_IDS.map((id, idx) => {
  const offset = (idx - 2) * 35;
  return {
    drone_id: id,
    drone_type: DRONE_TYPES[id],
    x: offset,
    y: 0,
    z: 0,
    target_x: offset,
    target_y: 0,
    target_z: 0,
    waypoints: [],
    speed_mps: 0,
    battery_pct: 100,
    status: "IDLE",
    holding: false,
  };
});

export const App: React.FC = () => {
  const [mode, setMode] = useState<"ORDER" | "COMMAND">("ORDER");
  const [drones, setDrones] = useState<UIDroneState[]>(INITIAL_DRONES);
  const [selectedDroneId, setSelectedDroneId] = useState<DroneId>("KING");
  const [rainActive, setRainActive] = useState(false);
  const [stormCell, setStormCell] = useState<StormCell | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [kafkaReady, setKafkaReady] = useState(false);
  const [decisions, setDecisions] = useState<EnrichedDecision[]>([]);
  const [reassignRejected, setReassignRejected] = useState<{ reason: string } | null>(null);

  const wsRef = useRef<ReturnType<typeof createWSClient> | null>(null);

  useEffect(() => {
    const client = createWSClient(
      (msg: any) => {
        switch (msg.type) {
        case "INIT":
        case "TELEMETRY":
          if (msg.drones) setDrones(msg.drones);
          if (typeof msg.rainActive === "boolean") setRainActive(msg.rainActive);
          if (msg.stormCell !== undefined) setStormCell(msg.stormCell ?? null);
          if (typeof msg.kafkaReady === "boolean") setKafkaReady(msg.kafkaReady);
          break;
        case "DECISION":
          if (msg.decision) setDecisions((prev) => [...prev.slice(-99), msg.decision!]);
          break;
        case "REASSIGN_REJECTED":
          setReassignRejected({ reason: msg.reason || "Unknown reason" });
          setTimeout(() => setReassignRejected(null), 5000);
          break;
        default:
          break;
        }
      },
      (connected) => setWsConnected(connected),
    );
    wsRef.current = client;
    return () => client.disconnect();
  }, []);

  const handleCommand = (cmd: CommandPayload) => {
    wsRef.current?.sendCommand(cmd);
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#050811] text-slate-100">
      <AirspaceCanvas
        drones={drones}
        selectedDroneId={selectedDroneId}
        onSelectDrone={setSelectedDroneId}
        rainActive={rainActive}
        stormCell={stormCell}
      />

      {mode === "ORDER" && (
        <OrderView
          drones={drones}
          onPlaceOrder={handleCommand}
          onEnterCommandMode={() => setMode("COMMAND")}
        />
      )}

      <CommandHUD
        drones={drones}
        selectedDroneId={selectedDroneId}
        onSelectDrone={setSelectedDroneId}
        rainActive={rainActive}
        wsConnected={wsConnected}
        kafkaReady={kafkaReady}
        onCommand={handleCommand}
        onOpenOrderModal={() => setMode("ORDER")}
        reassignRejected={reassignRejected}
      />

      <PipelineInspector
        decisions={decisions}
        onClear={() => setDecisions([])}
      />
    </div>
  );
};

export default App;
