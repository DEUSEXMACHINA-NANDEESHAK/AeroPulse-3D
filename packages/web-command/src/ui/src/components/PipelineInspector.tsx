import React, { useEffect, useRef, useState } from "react";
import { Activity, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { EnrichedDecision, RuleTrigger } from "@aeropulse/shared";

interface PipelineInspectorProps {
  decisions: EnrichedDecision[];
  onClear: () => void;
}

const RULE_COLOR: Record<RuleTrigger, string> = {
  SAFE_LANDING_HANDOFF: "bg-orange-500/20 text-orange-300 border-orange-500/40",
  RELAY_DISPATCH: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  CASCADE_HANDOFF: "bg-red-500/20 text-red-300 border-red-500/40",
  ALTITUDE_CLIMB: "bg-blue-500/20 text-blue-300 border-blue-500/40",
  RAIN_CIRCLE: "bg-rose-500/20 text-rose-300 border-rose-500/40",
  WEATHER_REROUTE: "bg-purple-500/20 text-purple-300 border-purple-500/40",
  SEPARATION_HOLD: "bg-yellow-500/20 text-yellow-300 border-yellow-500/40",
  OPERATOR_OVERRIDE: "bg-sky-500/20 text-sky-300 border-sky-500/40",
  BATTERY_RESET: "bg-teal-500/20 text-teal-300 border-teal-500/40",
  RESTRICTED_SWAY: "bg-gray-500/20 text-gray-300 border-gray-500/40",
};

export const PipelineInspector: React.FC<PipelineInspectorProps> = ({ decisions, onClear }) => {
  const [open, setOpen] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && autoScroll && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [decisions, open, autoScroll]);

  return (
    <div className="pointer-events-auto absolute bottom-3 left-1/2 z-10 w-[min(960px,calc(100%-2rem))] -translate-x-1/2 rounded-xl border border-slate-800/90 bg-[#0a0f1d]/92 shadow-2xl backdrop-blur-md">
      {/* Header Bar */}
      <div
        onClick={() => setOpen((v) => !v)}
        className="flex cursor-pointer items-center justify-between px-4 py-2 border-b border-slate-800/80"
      >
        <div className="flex items-center gap-2.5">
          <Activity className="h-4 w-4 text-sky-400" />
          <span className="font-mono text-xs font-bold tracking-wider text-white">
            PIPELINE INSPECTOR
          </span>
          <span className="rounded-full bg-sky-500/20 px-2 py-0.5 font-mono text-[10px] text-sky-300">
            {decisions.length} events
          </span>
        </div>

        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <label className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-sky-400"
            />
            Auto-scroll
          </label>
          <button
            onClick={onClear}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            title="Clear Inspector"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setOpen((v) => !v)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Collapsible Stream */}
      {open && (
        <div ref={listRef} className="max-h-48 overflow-y-auto p-2 font-mono text-[11px] space-y-1.5">
          {decisions.length === 0 ? (
            <div className="py-6 text-center text-slate-500">
              Waiting for Condense Transform decisions (`PLACE_ORDER`, `TOGGLE_RAIN`, `DRAIN_BATTERY`, `ABORT`)...
            </div>
          ) : (
            decisions.map((d, idx) => (
              <div
                key={`${d.timestamp}-${d.drone_id}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-900/60 px-3 py-1.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-500">
                    {new Date(d.timestamp).toLocaleTimeString()}
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                    {d.kafka_meta?.topic ?? "N/A"} [p{d.kafka_meta?.partition ?? "?"}:@{d.kafka_meta?.offset ?? "?"}]
                  </span>
                  <span className="font-bold text-white">{d.drone_id}</span>
                  <span className="text-sky-300">{d.action}</span>
                  <span className="text-slate-400">({d.reason})</span>
                </div>

                <div className="flex items-center gap-1.5">
                  {d.triggered_rules.map((rule) => (
                    <span
                      key={rule}
                      className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${
                        RULE_COLOR[rule] || "bg-slate-800 text-slate-300 border-slate-700"
                      }`}
                    >
                      {rule}
                    </span>
                  ))}
                  <span className="ml-1 text-[10px] text-emerald-400">
                    {d.transform_latency_ms}ms
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
