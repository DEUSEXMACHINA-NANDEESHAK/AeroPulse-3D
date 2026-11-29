import React, { useState } from "react";
import {
  BatteryWarning,
  CloudRain,
  Plus,
  Radio,
  RotateCcw,
  ShieldAlert,
  Shuffle,
  Sun,
  AlertTriangle,
} from "lucide-react";
import { DRONE_IDS, DroneId, BATTERY_DEAD_PCT } from "@aeropulse/shared";
import { CommandPayload, UIDroneState } from "../lib/wsClient";

interface CommandHUDProps {
  drones: UIDroneState[];
  selectedDroneId: DroneId;
  onSelectDrone: (id: DroneId) => void;
  rainActive: boolean;
  wsConnected: boolean;
  kafkaReady: boolean;
  onCommand: (cmd: CommandPayload) => void;
  onOpenOrderModal: () => void;
  reassignRejected?: { reason: string } | null;
}

const STATUS_BADGE: Record<string, string> = {
  IDLE: "bg-slate-800 text-slate-300 border-slate-700",
  TAKEOFF: "bg-sky-500/20 text-sky-300 border-sky-500/40",
  DELIVERING: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  SAFE_LANDING: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  SAFE_LANDED_RESTING: "bg-orange-500/20 text-orange-300 border-orange-500/40",
  RETURNING: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
  HOLDING: "bg-yellow-500/20 text-yellow-300 border-yellow-500/40",
  FAULT: "bg-red-500/20 text-red-300 border-red-500/40",
};

export const CommandHUD: React.FC<CommandHUDProps> = ({
  drones,
  selectedDroneId,
  onSelectDrone,
  rainActive,
  wsConnected,
  kafkaReady,
  onCommand,
  onOpenOrderModal,
  reassignRejected,
}) => {
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignTarget, setReassignTarget] = useState<DroneId>("JACK");

  const selectedDrone = drones.find((d) => d.drone_id === selectedDroneId) || drones[0];

  // Eligible reassign targets: idle drones with battery > dead threshold
  const eligibleTargets = DRONE_IDS.filter((id) => {
    if (id === selectedDroneId) return false;
    const d = drones.find((x) => x.drone_id === id);
    if (!d) return false;
    return d.status === "IDLE" && d.battery_pct > BATTERY_DEAD_PCT;
  });

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-4">
      {/* Top Bar */}
      <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#0a0f1d]/88 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400">
            <Radio className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold tracking-tight text-white">AeroPulse 3D</span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                CONFIGURE 2026
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-[11px]">
              <span className={wsConnected ? "text-emerald-400" : "text-red-400"}>
                ● {wsConnected ? "WS LIVE" : "WS DISCONNECTED"}
              </span>
              <span className="text-slate-600">|</span>
              <span className={kafkaReady ? "text-sky-400" : "text-amber-400"}>
                {kafkaReady ? "⚡ KAFKA LIVE" : "⚙ LOCAL ENGINE"}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Rain Toggle */}
          <button
            onClick={() => onCommand({ command: "TOGGLE_RAIN" })}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              rainActive
                ? "border-purple-400/70 bg-purple-500/25 text-purple-200 hover:bg-purple-500/35"
                : "border-slate-700 bg-slate-900/80 text-slate-200 hover:border-purple-400/50"
            }`}
          >
            {rainActive ? <Sun className="h-3.5 w-3.5" /> : <CloudRain className="h-3.5 w-3.5" />}
            {rainActive ? "Clear Storm" : "⛈ Trigger Rain"}
          </button>

          {/* Place Order */}
          <button
            onClick={onOpenOrderModal}
            className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-sky-400 active:scale-95"
          >
            <Plus className="h-3.5 w-3.5" />
            Place Order
          </button>
        </div>
      </div>

      {/* Rain active banner */}
      {rainActive && (
        <div className="pointer-events-none mx-auto mt-2 rounded-lg border border-purple-400/60 bg-purple-950/80 px-4 py-1.5 text-center font-mono text-xs text-purple-200 backdrop-blur-sm">
          ⛈ STORM ACTIVE — DRONES CIRCUMNAVIGATING RAIN CELL
        </div>
      )}

      {/* Reassign rejection toast */}
      {reassignRejected && (
        <div className="pointer-events-auto mx-auto mt-2 flex items-center gap-2 rounded-lg border border-red-400/60 bg-red-950/90 px-4 py-2 text-xs text-red-200 backdrop-blur-sm">
          <AlertTriangle className="h-3.5 w-3.5 text-red-400" />
          REASSIGN REJECTED: {reassignRejected.reason}
        </div>
      )}

      {/* Middle: Left Fleet Cards + Right Override Panel */}
      <div className="my-3 flex flex-1 items-start justify-between gap-4 overflow-hidden">
        {/* 5 Drone Cards */}
        <div className="pointer-events-auto flex w-72 flex-col gap-2 overflow-y-auto pr-1 max-h-full">
          {drones.map((drone) => {
            const isSelected = drone.drone_id === selectedDroneId;
            const isDead = drone.battery_pct <= BATTERY_DEAD_PCT;
            const batColor = isDead
              ? "bg-slate-600"
              : drone.battery_pct < 25
                ? "bg-red-500"
                : drone.battery_pct < 50
                  ? "bg-amber-400"
                  : "bg-emerald-400";
            return (
              <div
                key={drone.drone_id}
                onClick={() => onSelectDrone(drone.drone_id)}
                className={`cursor-pointer rounded-xl border p-2.5 backdrop-blur-md transition ${
                  isSelected
                    ? "border-sky-400 bg-slate-900/90 shadow-lg shadow-sky-500/10"
                    : "border-slate-800/90 bg-[#0a0f1d]/80 hover:border-slate-700"
                } ${isDead ? "opacity-60" : ""}`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-white">{drone.drone_id}</span>
                    {isDead && (
                      <span className="rounded bg-red-900/70 px-1.5 py-0.5 font-mono text-[9px] text-red-300">
                        ⚡ DEAD
                      </span>
                    )}
                  </div>
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                      STATUS_BADGE[drone.status] || STATUS_BADGE.IDLE
                    }`}
                  >
                    {drone.status}
                  </span>
                </div>

                {/* Battery Bar */}
                <div className="mt-2 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all duration-300 ${batColor}`}
                      style={{ width: `${Math.max(0, Math.min(100, drone.battery_pct))}%` }}
                    />
                  </div>
                  <span className="w-9 text-right font-mono text-[11px] text-slate-200">
                    {Math.round(drone.battery_pct)}%
                  </span>
                </div>

                <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-400">
                  <span>Alt {Math.round(drone.y)}m</span>
                  <span className="text-amber-400">{drone.order_id || "—"}</span>
                </div>

                <div className="mt-2 flex items-center justify-end gap-1.5">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onCommand({ command: "DRAIN_BATTERY", drone_id: drone.drone_id });
                    }}
                    className="flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2 py-0.5 font-mono text-[10px] text-red-300 hover:bg-red-500/20 transition"
                    title="Drain battery by 65%"
                  >
                    <BatteryWarning className="h-3 w-3" />
                    Drain
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onCommand({ command: "ABORT", drone_id: drone.drone_id });
                    }}
                    className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-300 hover:bg-amber-500/20 transition"
                    title="Abort — return to factory"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Abort
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Override Panel */}
        {selectedDrone && (
          <div className="pointer-events-auto w-64 rounded-xl border border-slate-800/90 bg-[#0a0f1d]/88 p-3.5 backdrop-blur-md">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="font-mono text-xs font-bold text-sky-400">
                OVERRIDE · {selectedDrone.drone_id}
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {Math.round(selectedDrone.speed_mps)} m/s
              </span>
            </div>

            {/* Drone detail */}
            <div className="mt-2 space-y-1">
              {[
                ["Status", selectedDrone.status],
                ["Battery", `${Math.round(selectedDrone.battery_pct)}%`],
                ["Altitude", `${Math.round(selectedDrone.y)}m`],
                ["Order", selectedDrone.order_id || "none"],
              ].map(([label, val]) => (
                <div key={label} className="flex justify-between rounded bg-slate-900/60 px-2 py-1">
                  <span className="font-mono text-[10px] text-slate-500">{label}</span>
                  <span className="font-mono text-[10px] text-slate-200">{val}</span>
                </div>
              ))}
            </div>

            <div className="mt-3 space-y-2">
              <button
                onClick={() => onCommand({ command: "ABORT", drone_id: selectedDrone.drone_id })}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-500/50 bg-red-500/15 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/25 transition"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                ABORT (Return to Factory)
              </button>

              <button
                onClick={() => setReassignOpen((v) => !v)}
                disabled={eligibleTargets.length === 0}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 transition disabled:opacity-40 disabled:cursor-not-allowed"
                title={eligibleTargets.length === 0 ? "No eligible drones (all busy or dead)" : "Reassign order to another drone"}
              >
                <Shuffle className="h-3.5 w-3.5" />
                REASSIGN Order
              </button>

              {reassignOpen && eligibleTargets.length > 0 && (
                <div className="rounded-lg border border-slate-700 bg-slate-900/90 p-2">
                  <div className="text-[10px] font-mono text-slate-400 mb-1.5">
                    Select idle target drone:
                  </div>
                  <div className="flex gap-1.5">
                    <select
                      value={reassignTarget}
                      onChange={(e) => setReassignTarget(e.target.value as DroneId)}
                      className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white"
                    >
                      {eligibleTargets.map((id) => {
                        const d = drones.find((x) => x.drone_id === id);
                        return (
                          <option key={id} value={id}>
                            {id} — {d ? Math.round(d.battery_pct) : "?"}%
                          </option>
                        );
                      })}
                    </select>
                    <button
                      onClick={() => {
                        onCommand({
                          command: "REASSIGN",
                          drone_id: selectedDrone.drone_id,
                          target_drone_id: reassignTarget,
                          order_id: selectedDrone.order_id,
                        });
                        setReassignOpen(false);
                      }}
                      className="rounded bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400 transition"
                    >
                      Go
                    </button>
                  </div>
                </div>
              )}

              {eligibleTargets.length === 0 && reassignOpen && (
                <div className="rounded-lg border border-red-800 bg-red-950/60 p-2 text-[10px] font-mono text-red-300">
                  No eligible drones — all busy or battery dead.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
