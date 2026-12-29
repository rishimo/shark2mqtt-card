# shark2mqtt-card

A custom Home Assistant Lovelace card for [shark2mqtt](https://github.com/CamSoper/shark2mqtt) Shark robot vacuums.

![Shark2MQTT card](card.png)

## Features

- **Single-room cleaning** — tap one room, hit *Clean*.
- **Multi-room cleaning** — tap several rooms, hit *Clean N rooms*. Uses `vacuum.send_command` → `clean_rooms` with the right `mode`, `clean_count` and `clean_type`.
- **ALL mode** — one tap *Clean ALL* (`vacuum.start`).
- **Suction power** — Eco / Normal / Max via `vacuum.set_fan_speed`. shark2mqtt remembers the selection while the robot is docked.
- **Clean mode** — Normal / Matrix bound to `select.<name>_clean_mode` (also supports Wet / Dry models).
- **Status** — robot state, battery & charging, bin emptying state (and dustbin errors), dock error code, Wi-Fi RSSI, lifetime runtime, warning/error banner.
- **Floor plan** — shows `image.<name>_floor_plan` when available.
- **Controls** — pause, resume, stop, return to dock, locate.

## Install

### Option 1: HACS (custom repository)

1. HACS → Frontend → ⋮ → *Custom repositories*
2. Add `https://github.com/rishimo/shark2mqtt-card` as type *Dashboard*.
3. Install **Shark2MQTT Card** and reload.

### Option 2: Manual resource

Add a Lovelace resource (Settings → Dashboards → ⋮ → Resources → Add resource):

```
URL: https://cdn.jsdelivr.net/gh/rishimo/shark2mqtt-card@main/shark2mqtt-card.js
Type: JavaScript module
```

## Card config

```yaml
type: custom:shark2mqtt-card
entity: vacuum.rimo
name: Rimo        # optional
show_map: true    # optional, default true
```

The card derives the companion entities from the vacuum's object ID:

| Entity | Used for |
| --- | --- |
| `vacuum.<name>` | state, battery, fan speed, rooms |
| `select.<name>_clean_mode` | Normal/Matrix (or Wet/Dry) |
| `binary_sensor.<name>_emptying_bin` | bin status |
| `sensor.<name>_error_status` | error banner / dustbin errors |
| `sensor.<name>_dock_error_code` | dock error |
| `sensor.<name>_wifi_signal` | Wi-Fi RSSI |
| `sensor.<name>_total_runtime` | lifetime hours |
| `image.<name>_floor_plan` | floor plan |

## Notes

- shark2mqtt does **not** report a bin-fill percentage or a "bin full" flag. The card shows the `emptying_bin` binary sensor and surfaces dustbin errors (e.g. `No dustbin`, `Dustbin blockage`) from `error_status`.
- Multi-room cleaning sends:

```yaml
service: vacuum.send_command
target:
  entity_id: vacuum.<name>
data:
  command: clean_rooms
  params:
    rooms: ["Kitchen", "Living Room"]
    clean_type: dry
    clean_count: 1        # 2 + UltraClean for Matrix
    mode: UserRoom
```

- Matrix mode sets `clean_count: 2` and `mode: UltraClean`; Normal sets `1` / `UserRoom`. Wet/Dry models use `clean_type: wet` when the select is on Wet.
