# /axiom:profile

Run automated performance profiling via the `xcprof` CLI, which drives `xctrace` (launches the `performance-profiler` agent).

## Command

```bash
/axiom:profile
```

## What It Does

1. **Detect targets** – Finds booted simulators, connected devices and running apps (SwiftUI needs a Mac app or a physical device)
2. **Select instrument** – CPU Profiler, Allocations, Leaks, SwiftUI, or Swift Tasks
3. **Record trace** – Captures a time-bounded trace with `xcprof record`
4. **Analyze** – `xcprof analyze` turns the trace into structured results and attributes work to your app's code
5. **Report findings** – Top app-code frames, hangs, and a per-instrument support matrix that names anything not measured, with recommendations

## When to Use

- You want to profile CPU usage without opening Instruments
- You want to record an Allocations or Leaks trace from the command line, then read it in Instruments
- You want to analyze app launch time
- You want to know which SwiftUI views make an interaction slow, and what made them update
- You need headless performance tracing for CI

## Related

- [performance-profiler](/agents/performance-profiler) – The agent behind this command
- [performance-profiling](/skills/debugging/performance-profiling) – Manual Instruments workflows
- [/axiom:compare-traces](/commands/debugging/compare-traces) – Diff two traces from this command to catch regressions
