import React, { useState } from "react";
import { ArrowRight, MapPin, Package, ShieldCheck, Zap, X } from "lucide-react";
import {
  DRONE_BATTERY_PROFILES,
  DRONE_IDS,
  DeliveryZone,
  DroneId,
  SECTORS,
} from "@aeropulse/shared";
import { CommandPayload, UIDroneState } from "../lib/wsClient";

interface OrderViewProps {
  drones: UIDroneState[];
  onPlaceOrder: (cmd: CommandPayload) => void;
  onEnterCommandMode: () => void;
}

const ZONE_PRESETS: {
  id: DeliveryZone;
  label: string;
  subtitle: string;
  batteryReq: string;
  color: string;
  defaultDrone: DroneId;
}[] = [
  {
    id: "DISTRICT-2",
    label: "district-2",
    subtitle: "Equidistant drop zone — all drones eligible",
    batteryReq: "All drones",
    color: "#3b82f6",
    defaultDrone: "JACK",
  },
  {
    id: "DISTRICT-1",
    label: "district-1",
    subtitle: "Equidistant drop zone — high battery required",
    batteryReq: "≥ 80% battery",
    color: "#f59e0b",
    defaultDrone: "QUEEN",
  },
  {
    id: "HIGH-RISE",
    label: "high rise apartment",
    subtitle: "Skyscraper district — 145m altitude climb",
    batteryReq: "≥ 50% battery",
    color: "#8b5cf6",
    defaultDrone: "KING",
  },
];

export const OrderView: React.FC<OrderViewProps> = ({
  drones,
  onPlaceOrder,
  onEnterCommandMode,
}) => {
  const [payloadType, setPayloadType] = useState<"Urgent Medical Kit" | "Express Parcel">(
    "Urgent Medical Kit",
  );
  const [selectedZone, setSelectedZone] = useState<DeliveryZone>("DISTRICT-2");
  const [selectedDrone, setSelectedDrone] = useState<DroneId>("JACK");

  const zoneSector = SECTORS[selectedZone];

  // Determine available drones (non-dead ones)
  const availableDrones = drones.filter((d) => d.battery_pct > 15);

  const handlePlaceOrder = () => {
    const orderId = `ORD-${Math.floor(100 + Math.random() * 900)}`;
    onPlaceOrder({
      command: "PLACE_ORDER",
      drone_id: selectedDrone,
      order_id: orderId,
      payload: {
        item: payloadType,
        zone: selectedZone,
        x: zoneSector.center.x,
        z: zoneSector.center.z,
      },
    });
    onEnterCommandMode();
  };

  return (
    <div className="pointer-events-auto absolute inset-0 z-[9999] flex items-center justify-center bg-slate-950/90 backdrop-blur-md p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700/80 bg-[#0a0f1d]/98 p-6 shadow-2xl shadow-sky-500/5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="font-mono text-xs uppercase tracking-widest text-emerald-400">
                AeroPulse 3D · Instant Dispatch
              </span>
            </div>
            <h1 className="mt-1 text-xl font-bold text-white">Place Autonomous Delivery</h1>
          </div>
          <button
            onClick={onEnterCommandMode}
            className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 1. Payload */}
        <div className="mt-5">
          <label className="text-xs font-mono uppercase tracking-wider text-slate-400">
            1. Select Payload
          </label>
          <div className="mt-2 grid grid-cols-2 gap-3">
            {(["Urgent Medical Kit", "Express Parcel"] as const).map((item) => (
              <button
                key={item}
                onClick={() => setPayloadType(item)}
                className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                  payloadType === item
                    ? "border-sky-400 bg-sky-500/15 text-white"
                    : "border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700"
                }`}
              >
                <Package
                  className={`h-4 w-4 ${payloadType === item ? "text-sky-400" : "text-slate-500"}`}
                />
                <div>
                  <div className="text-sm font-semibold">{item}</div>
                  <div className="text-[11px] text-slate-400">
                    {item === "Urgent Medical Kit" ? "Priority Tier 1" : "Standard Express"}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* 2. Delivery Zone */}
        <div className="mt-5">
          <label className="text-xs font-mono uppercase tracking-wider text-slate-400">
            2. Select Delivery Zone
          </label>
          <div className="mt-2 space-y-2">
            {ZONE_PRESETS.map((z) => (
              <button
                key={z.id}
                onClick={() => {
                  setSelectedZone(z.id);
                  setSelectedDrone(z.defaultDrone);
                }}
                className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-3 text-left transition ${
                  selectedZone === z.id
                    ? "border-amber-400/80 bg-amber-500/10 text-white"
                    : "border-slate-800 bg-slate-900/50 text-slate-300 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="h-3 w-3 rounded-full flex-shrink-0"
                    style={{ backgroundColor: z.color }}
                  />
                  <div>
                    <div className="text-sm font-semibold">{z.label}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{z.subtitle}</div>
                  </div>
                </div>
                <div className="text-right">
                  <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">{z.batteryReq}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* 3. Drone selection */}
        <div className="mt-5 flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/50 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span>Dispatch Unit</span>
          </div>
          <select
            value={selectedDrone}
            onChange={(e) => setSelectedDrone(e.target.value as DroneId)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-white focus:border-sky-400 focus:outline-none"
          >
            {DRONE_IDS.map((id) => {
              const liveState = drones.find((d) => d.drone_id === id);
              const bat = liveState ? Math.round(liveState.battery_pct) : DRONE_BATTERY_PROFILES[id];
              const dead = bat <= 15;
              const busy = liveState && liveState.status !== "IDLE";
              return (
                <option key={id} value={id} disabled={dead}>
                  {id} — {bat}%{dead ? " ⚡DEAD" : busy ? " (busy)" : " ✓"}
                </option>
              );
            })}
          </select>
        </div>

        {/* Submit CTA */}
        <button
          onClick={handlePlaceOrder}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-emerald-500 px-4 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:brightness-110 active:scale-[0.98]"
        >
          <Zap className="h-4 w-4" />
          Dispatch Now
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
