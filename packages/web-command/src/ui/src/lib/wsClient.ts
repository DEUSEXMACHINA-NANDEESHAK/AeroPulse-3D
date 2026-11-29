import {
  CommandEvent,
  CommandType,
  Coord3D,
  DroneId,
  DroneStatus,
  DroneType,
  EnrichedDecision,
  Sector,
} from "@aeropulse/shared";

export interface StormCell {
  id: string;
  center: { x: number; z: number };
  radius: number;
  severity: "RAIN_HEAVY";
  active: boolean;
}

export interface UIDroneState {
  drone_id: DroneId;
  drone_type: DroneType;
  x: number;
  y: number;
  z: number;
  target_x: number;
  target_y: number;
  target_z: number;
  waypoints: Coord3D[];
  speed_mps: number;
  battery_pct: number;
  status: DroneStatus;
  order_id?: string;
  target_zone?: Sector["id"];
  current_sector?: string;
  holding: boolean;
}

export interface WSMessage {
  type: "INIT" | "TELEMETRY" | "DECISION";
  timestamp?: number;
  drones?: UIDroneState[];
  rainActive?: boolean;
  stormCell?: StormCell | null;
  kafkaReady?: boolean;
  decision?: EnrichedDecision;
}

export interface CommandPayload {
  command: CommandType;
  drone_id?: DroneId;
  target_drone_id?: DroneId;
  order_id?: string;
  payload?: Record<string, unknown>;
}

export function createWSClient(
  onMessage: (msg: WSMessage) => void,
  onStatusChange: (connected: boolean) => void,
) {
  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: number | undefined;

  const connect = () => {
    if (closed) return;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${protocol}//${window.location.host}/ws`;
    ws = new WebSocket(url);

    ws.onopen = () => {
      onStatusChange(true);
    };

    ws.onmessage = (event) => {
      try {
        const parsed: WSMessage = JSON.parse(event.data);
        onMessage(parsed);
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      onStatusChange(false);
      if (!closed) {
        reconnectTimer = window.setTimeout(connect, 1500);
      }
    };

    ws.onerror = () => {
      ws?.close();
    };
  };

  connect();

  return {
    sendCommand(cmd: CommandPayload) {
      const packet: { type: "COMMAND" } & Omit<CommandEvent, "event_type" | "timestamp"> & {
        command: CommandType;
      } = {
        type: "COMMAND",
        ...cmd,
      };
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(packet));
      } else {
        // REST fallback
        fetch("/api/command", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cmd),
        }).catch(() => {});
      }
    },
    disconnect() {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    },
  };
}
