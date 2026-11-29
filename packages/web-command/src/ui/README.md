# AeroPulse 3D — Frontend UI (Ticket AERO-05 will implement React Three Fiber scene)

This directory will contain the Vite + React + Tailwind + Three.js / R3F 3D command center.

Planned structure:
```
src/ui/                 # Vite React app
  index.html
  main.tsx
  App.tsx
  components/
    OrderView.tsx       # Customer order entry (Place Instant Delivery)
    CommandHUD.tsx      # 5 drone cards + override buttons
    PipelineInspector.tsx  # Collapsible Kafka inspector drawer
    DroneMesh.tsx       # Quadcopter 3D mesh (rotors, LEDs, cargo)
    SectorVolumes.tsx   # 4 circular color-coded sectors
    StormCell.tsx       # RAIN_HEAVY volumetric visual
  lib/
    wsClient.ts         # WebSocket connection to relay
    kafkaInspector.ts   # Inspector message formatting
```

See AGENTS.md for all hard constraints (no MQTT/FoxMQ, 1Hz telemetry, 60fps interpolation, etc.).
