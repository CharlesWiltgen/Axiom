---
name: profile
description: Run automated performance profiling via xcprof (launches performance-profiler agent)
disable-model-invocation: true
---

# Profile Performance

Launches the **performance-profiler** agent to record and analyze performance traces using the `xcprof` CLI (record → analyze), no Instruments GUI required.
MCP-only clients: follow the agent's instructions from `axiom_get_agent` with `agent: "performance-profiler"`.

## What It Does

The agent will:
1. Detect available simulators, devices and running apps (SwiftUI needs a Mac app or a physical device; the Simulator records no SwiftUI data)
2. Help you select what to profile
3. Record a trace with `xcprof record` (MCP-only clients: `axiom_xcprof_record`) — preset-based, bounded by `--max-duration`, and gated (launch / system-wide capture require explicit opt-in)
4. Analyze it with `xcprof analyze --json` (MCP-only clients: `axiom_xcprof_analyze` with `trace`) — back-references resolved, system frames filtered, work attributed to user code
5. Report findings with an honest per-family support matrix (so an unmeasured family is never reported as clean) and recommendations

## Supported Instruments

`xcprof analyze` produces structured findings for:

- **CPU Profiler** — hot functions and CPU bottlenecks (`cpu` preset)
- **Hangs** — measured hangs with start and duration (`cpu`, `network`, `full` and `full-ios` presets, and the SwiftUI template)
- **Network Connections** — socket-level connection stats (`network` preset)
- **SwiftUI** — views ranked by body time, the state changes that caused their updates, and the app functions those updates ran (the SwiftUI template, which adds Time Profiler, Hangs and Hitches)

These are recorded but **not** parsed by `analyze` — open the trace in Instruments (`open <trace>`) for their views:

- **Allocations / Leaks** — memory usage and growth (`analyze` reports them `not_exportable`)
- **Power Profiler** — energy (records on an iOS or iPadOS device only; `analyze` reports it `not_exportable`)
- **Swift Tasks/Actors** — recorded alongside CPU Profiler
- **Hitches** — recorded by the SwiftUI template

## Prefer Natural Language?

You can also trigger this agent by saying:
- "Profile my app's CPU usage"
- "Run Time Profiler on my app"
- "Record a Leaks trace I can open in Instruments"
- "Profile my app's launch time"
- "Run a headless performance trace"
- "Profile which SwiftUI views make my list scroll badly"
