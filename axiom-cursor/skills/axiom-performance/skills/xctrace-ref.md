## Cursor MCP Tool Boundary

The `xclog`, `axsym`, and `xcprof` examples below are reference syntax, not executable commands for Cursor. Map each subcommand to the same-named MCP tool—for example, `xclog launch` to `axiom_xclog_launch`, `axsym crash` to `axiom_axsym_crash`, and `xcprof record` to `axiom_xcprof_record`—and preserve its arguments as structured fields. Do not run a bare helper binary. If a required MCP tool is unavailable, stop and report that the Axiom MCP integration is missing; do not fall back to a same-named executable.


# xctrace CLI Reference

Command-line interface for Instruments profiling. Enables headless performance analysis without GUI.

## Overview

`xctrace` is the CLI tool behind Instruments.app. Use it for:
- Automated profiling in CI/CD pipelines
- Headless trace collection without GUI
- Programmatic trace analysis via XML export
- Performance regression detection

## Quick Reference

```bash
# Record a 10-second CPU profile
xcrun xctrace record --instrument 'CPU Profiler' --attach 'MyApp' --time-limit 10s --output profile.trace

# Export to XML for analysis
xcrun xctrace export --input profile.trace --toc  # See available tables
xcrun xctrace export --input profile.trace --xpath '/trace-toc/run[@number="1"]/data/table[@schema="cpu-profile"]'

# List available instruments
xcrun xctrace list instruments

# List available templates
xcrun xctrace list templates
```

## Recording Traces

### Basic Recording

```bash
# Using an instrument (recommended for CLI automation)
xcrun xctrace record --instrument 'CPU Profiler' --attach 'AppName' --time-limit 10s --output trace.trace

# Using a template
xcrun xctrace record --template 'Time Profiler' --attach 'AppName' --time-limit 10s --output trace.trace
```

**Note**: Record SwiftUI with `--template SwiftUI` (see SwiftUI below); `--instrument SwiftUI` alone records no Time Profiler or Hangs data.

### Target Selection

```bash
# Attach to running process by name
xcrun xctrace record --instrument 'CPU Profiler' --attach 'MyApp' --time-limit 10s

# Attach to running process by PID
xcrun xctrace record --instrument 'CPU Profiler' --attach 12345 --time-limit 10s

# Profile all processes
xcrun xctrace record --instrument 'CPU Profiler' --all-processes --time-limit 10s

# Launch and profile
xcrun xctrace record --instrument 'CPU Profiler' --launch -- /path/to/app arg1 arg2

# Target specific device (simulator or physical)
xcrun xctrace record --instrument 'CPU Profiler' --device 'iPhone 17 Pro' --attach 'MyApp' --time-limit 10s
xcrun xctrace record --instrument 'CPU Profiler' --device 1A2B3C4D-5E6F-7890-ABCD-EF1234567890 --all-processes --time-limit 10s
```

**Physical device over Wi-Fi** (iPadOS 27.3, Xcode 27.3; not tested over USB): attach with the device's name, since `--device <UDID> --attach` fails with "Cannot find process" while the name attaches (`--device <UDID> --launch` worked). An idle wireless connection lists the device under `== Devices Offline ==` and makes every recording fail after ~30 s with "Timed out waiting for device to boot", although the device is reachable: run `xcrun devicectl device info processes --device <udid>` just before `xctrace record`. `xcprof record` does both for you.

### Recording Options

| Flag | Description |
|------|-------------|
| `--output <path>` | Output .trace file path |
| `--time-limit <time>` | Recording duration (e.g., `10s`, `1m`, `500ms`) |
| `--no-prompt` | Suppresses privacy warnings. Leave prompts enabled. |
| `--append-run` | Add run to existing trace |
| `--run-name <name>` | Name the recording run |
| `--target-stdin <file>` | Feed a launched process's standard input from a file |
| `--show-recording-options` | Print the selected template's or instruments' configurable options as JSON; records nothing |
| `--recording-options <file>` | Apply an edited copy of that JSON, saved to a file (Time Profiler, Processor Trace, Allocations, Leaks, VM Tracker…) |

## Core Instruments

### CPU Profiler
CPU sampling for finding hot functions.

```bash
xcrun xctrace record --instrument 'CPU Profiler' --attach 'MyApp' --time-limit 10s --output cpu.trace
```

**Schema**: `cpu-profile`
**Columns**: time, thread, process, core, thread-state, weight (cycles), stack

### Allocations
Memory allocation tracking.

```bash
xcrun xctrace record --instrument 'Allocations' --attach 'MyApp' --time-limit 30s --output alloc.trace
```

**Export**: none — Allocations and Leaks data is not exposed by `xctrace export`; open the trace in Instruments
**Use for**: Finding memory growth, object counts, allocation patterns

### Leaks
Memory leak detection.

```bash
xcrun xctrace record --instrument 'Leaks' --attach 'MyApp' --time-limit 30s --output leaks.trace
```

**Export**: none (see Allocations)
**Use for**: Detecting unreleased memory, retain cycles

### SwiftUI
SwiftUI view body analysis.

```bash
xcrun xctrace record --template SwiftUI --attach 'MyApp' --time-limit 10s --output swiftui.trace
```

**Schemas**: `swiftui-updates` (one row per update: `view-name`, `duration`, `severity`, `downstream-events`), `swiftui-causes` (cause-graph edges: `source-node` → `destination-node`), `swiftui-update-groups`, `swiftui-changes`. Volume is high: 120K–235K update rows for 10 s of a busy view, and 235K rows exported to ~0.9 GB of XML, so export one table at a time and stream-parse it.
**Read summaries with `show` first**: `xctrace toc <trace>` lists the details; `xctrace show <trace> --track SwiftUI --summary "Summary: All Updates" --format json` gives per-view count, total/avg/max duration and downstream cost in ~2 s, instead of a ~0.9 GB XML export that took 81 s. `--track "SwiftUI/View Body Updates" --summary "Summary: Long View Body Updates"` holds only long updates (Apple's 500 µs threshold). The Cause & Effect Graph is an object graph: `show` prints it directly (`--track SwiftUI --object-graph "Cause & Effect Graph"`) or by focusing from a row (Object graphs, below).
**Use for**: Finding excessive view updates, body re-evaluations
**Record on a Mac or a physical device.** On the iOS Simulator (Xcode 27.3) the SwiftUI instrument records nothing ("Trace file had no SwiftUI data"), and the SwiftUI template fails outright because its Hitches instrument is unsupported there. With `--attach`, start recording before the slow screen appears: views created before tracing started record as `[unknown view: created before tracing started?]`, unattributed. With `--launch`, keep the app running until the time limit ends the recording: an app that exits first leaves the SwiftUI tables empty. To read the tables without parsing XML, use `xcprof analyze` (`axiom-tools (skills/xcprof-ref.md)`).

### Swift Concurrency
Actor and Task analysis.

```bash
xcrun xctrace record --instrument 'Swift Tasks' --instrument 'Swift Actors' --attach 'MyApp' --time-limit 10s --output concurrency.trace
```

**Schemas** (Swift Tasks): `SwiftTaskStateTable`, `SwiftTaskLifetime`, `SwiftTaskCreationEvent`, `SwiftTaskRelationship` (the `Task Forest` object graph); (Swift Actors): `SwiftActorLifetime`, and its `Actor Execution` list reads `SwiftTaskStateTable`; `xctrace toc` lists each track's details and schemas
**Use for**: Task scheduling, actor isolation, async performance

## All Available Instruments

`xcrun xctrace list instruments` on Xcode 27.3 (61):

```
Activity Monitor              Advanced Graphics Statistics  Allocations
Audio Client                  Audio Server                  Audio Statistics
CPU Counters                  CPU Profiler                  Core AI
Core Animation Activity       Core Animation Commits        Core Animation FPS
Core Animation Server         Core ML                       Data Faults
Data Fetches                  Data Saves                    Disk I/O Latency
Disk Usage                    Display                       Filesystem Activity
Filesystem Suggestions        Foundation Models             Foveated Streaming Statistics
Frame Lifetimes               GCD Performance               GPU
HTTP Traffic                  Hangs                         Hitches
Leaks                         Location Energy Model         Metal Application
Metal GPU Counters            Metal Performance Overview    Metal Resource Events
Network Connections           Neural Engine                 Points of Interest
Power Profiler                Processor Trace               RealityKit Frames
RealityKit Metrics            Run Loops                     Sampler
SceneKit Application          Swift Actors                  Swift Executors
Swift Tasks                   SwiftUI                       System Call Trace
System Load                   Thermal State                 Thread Activity
Time Profiler                 VM Tracker                    Virtual Memory Trace
dyld Activity                 os_log                        os_signpost
stdout/stderr
```

## Reading Traces Without XML

`toc`, `show` and `triage` read a trace (or an `.atrc`, imported on the fly) by its displayed track and detail names and print text, Markdown or JSON. Prefer them to XPath export when you want an answer rather than raw rows.

```bash
xcrun xctrace toc app.trace                                   # tracks → details (calltree/summary/list) → focus destinations
xcrun xctrace list runs --input app.trace                     # run numbers; pass --run N when there are several
xcrun xctrace show app.trace --track "Time Profiler" --calltree "Profile" --time-start 1s --duration 500ms
xcrun xctrace show app.trace --track "MyApp/Main Thread" --list "Run Loop Busy Intervals" --sort Duration
xcrun xctrace triage app.trace --style hangs --limit 5          # needs Hangs + Time Profiler in the trace
```

- **Node IDs only work in their own context**: reuse an ID with the same track, detail, run, time range and filters it was printed with.
- **Focus**: there is no `--title`; name the destination listed under the rows (`--focus <ID> --list "Self + Callee Samples"`). Call-tree nodes have `--calltree "Subtree"`/`Self …`/`Self + Callee …` destinations, and `--focus` repeats to chain. `Self Samples` fails on a node with no samples of its own. Options before `--focus` shape the source detail and options after it shape the destination, so a Subtree's `--function`/`--top-functions` go before `--focus`.
- **Narrowing**: filters are `--function` expressions, repeatable (there is no `--filter`, `--match-any`/`--match-all`, `--minimum-value`/`--maximum-value` or `--list-functions` option: `unrecognized option`): `string-matching:<column>=<value>` (a case-insensitive substring: `hang-type=severe` matches "Severe Hang"), `minimum-value:`/`maximum-value:<column>=<value>` naming a column the detail has (`Duration=10ms` on the Hangs list, `"Max Duration=1s"` on its summary, which has no `Duration`), `minimum-threshold:"# Samples=10%"` and `minimum-sample:<n>` (call trees), `match-any`/`match-all`. `--overview` prints the detail's columns with types and units, its weights, every function it accepts, and its focus destinations. `--hide-ids` drops the ID column (`--hide-node-ids` is accepted too). Also: `--sort`, `--arrange-columns 'Weight|...'`, `--function invert-calltree`, `--source <ID>` for cost-annotated source (`--source-mode disassembly|interleave`).
- **Object graphs**: `toc` marks them `[object-graph]` (Swift Tasks' `Task Forest`; SwiftUI's `Cause & Effect Graph` and `Cause & Effect Graph [Full]`, which `toc` lists as SwiftUI details; SwiftUI summaries and lists, except Update Groups, focus into `Cause & Effect Graph`, and all but the `SwiftUI Update` track's summaries also into `Cause & Effect Graph [No Abstractions]`; View Hierarchy call-tree nodes focus into `Self Cause & Effect Graph` and `Self + Callee Cause & Effect Graph` and their `[No Abstractions]` forms). `show --track "Swift Tasks" --object-graph "Task Forest"` lists the outline's nodes with `[ID]`s; add `--seed <ID,…|all>` and `--depth <n|none>` (default 2) to print each seed's neighborhood: annotations, creation backtrace, incoming IDs, and edges. `--format markdown` draws it as a Mermaid diagram; `--format json` gives `nodes` (each with `outgoing` edges), `graph`, and `backtraces`. Node IDs stay the same across loads of a trace. A summary or list row can `--focus` into a graph (Apple's help: `--list "Long Updates" --focus <ID> --object-graph "Cause & Effect Graph"`). `--focus` and `--seed` are mutually exclusive: a focused graph seeds itself from the row. Measured on a Swift Tasks Task Forest and a macOS SwiftUI trace (15.8 s, 7,018 updates): `--track SwiftUI --object-graph "Cause & Effect Graph" --seed all --depth none --format json` took 1.5–1.8 s across the direct and focused forms, against 2.9 s for exporting `swiftui-causes`, and matched the export's per-source, per-destination counts exactly; on a busier 8.9 s trace recorded on macOS 27.3 (242 changes fanning out to 40 rows, a 107 MB `swiftui-causes` export) the graph took 2.6–6.0 s against 13.9–15.0 s (two runs each). Counts are per instance (`Ticker.tick` → `Row` body "Update: 9680" = 242 × 40; that trace labels body nodes `StaticBody<ViewBodyAccessor<Row>, MainThreadFlags>`, not `Row.body`). Each edge's label carries its count (`@Observable Ticker.tick` → `SpinCard.body` "Update: 42"; a bare `Update` or `Creation` means 1), counts follow `--time-start`/`--duration` (a zero `--time-start` is rejected; omit it), and an `@Observable` source node's `Backtrace` reaches the app code that changed the value: the first app frame below `ObservationRegistrar.willSet` is that code (`closure #2 in ContentView.body.getter`), unless it's the property's own accessor (`Ticker.tick.modify`, an inlined frame in one Release build and absent in another trace), in which case take the next app frame. A node merges every event from one source (label plus backtrace), and edges carry only counts, with no event IDs, timestamps or durations, so the graph can't charge body-update durations to a source; per-event analysis still needs `swiftui-causes` joined to `swiftui-updates`.
- **Output formats**: `show --format text|markdown|json`, `--summary` included; `triage --format text|markdown`. `show --format json` gives call trees as a flat `nodes` array with `parentIndex`, lists as `rows`, each cell `{value, formatted}`, `columns` giving type and unit; not with `--overview`, `--resolve` or `--hide-heaviest-stack`.
- **Also**: `--top-functions` (self + total weight per function), `--include-backtraces` (`--list`), plain `list runs` printing device, template, start, duration, recording mode and end reason, `list runs --verbose` adding CPU cores, memory and instrument settings, and `export --toc` reporting `<cpu core-count>` with `<core-type>` under `info/target/device`. There is no `remodel` subcommand.
- **Record for triage**: `xctrace record --template 'Time Profiler' --instrument Hangs …`. With no hang in the trace, triage prints its summary with "No Data", not an error.

## Exporting Traces

### Table of Contents

```bash
# See all available data tables in a trace
xcrun xctrace export --input trace.trace --toc
```

Output structure:
```xml
<trace-toc>
    <run number="1">
        <info>
            <target>...</target>
            <summary>...</summary>
        </info>
        <processes>...</processes>
        <data>
            <table schema="cpu-profile" .../>
            <table schema="thread-info"/>
            <table schema="process-info"/>
        </data>
    </run>
</trace-toc>
```

### XPath Export

```bash
# Export specific table by schema
xcrun xctrace export --input trace.trace --xpath '/trace-toc/run[@number="1"]/data/table[@schema="cpu-profile"]'

# Export process info
xcrun xctrace export --input trace.trace --xpath '/trace-toc/run[@number="1"]/data/table[@schema="process-info"]'

# Export thread info
xcrun xctrace export --input trace.trace --xpath '/trace-toc/run[@number="1"]/data/table[@schema="thread-info"]'
```

### CPU Profile Schema

```xml
<schema name="cpu-profile">
    <col><mnemonic>time</mnemonic><name>Sample Time</name></col>
    <col><mnemonic>thread</mnemonic><name>Thread</name></col>
    <col><mnemonic>process</mnemonic><name>Process</name></col>
    <col><mnemonic>core</mnemonic><name>Core</name></col>
    <col><mnemonic>thread-state</mnemonic><name>State</name></col>
    <col><mnemonic>weight</mnemonic><name>Cycles</name></col>
    <col><mnemonic>stack</mnemonic><name>Backtrace</name></col>
</schema>
```

Each row contains:
- `sample-time`: Timestamp in nanoseconds
- `thread`: Thread ID and name
- `process`: Process name and PID
- `core`: CPU core number
- `thread-state`: Running, Blocked, etc.
- `cycle-weight`: CPU cycles
- `tagged-backtrace`: Call stack — a nested `backtrace` of `frame` elements with function names and binaries

## Process Discovery

### Find Running Simulator Apps

```bash
# List apps in the simulator
# $UDID: your simulator's UDID from `xcrun simctl list devices booted`. Not `booted`: with several up, it silently targets one of them
xcrun simctl spawn $UDID launchctl list | grep UIKitApplication

# Output format: PID  Status  com.apple.UIKitApplication:com.bundle.id[xxxx][rb-legacy]
```

### Find Device UUID

```bash
# List booted simulators (JSON)
xcrun simctl list devices booted -j

# List all devices
xcrun simctl list devices
```

### Find Process by Name

```bash
# Get PID of running app
pgrep -f "MyApp"

# List all processes with app name
ps aux | grep MyApp
```

## Automation Patterns

### CI/CD Integration

Only record on a dedicated runner already authorized for the selected target. If a privacy prompt blocks capture, stop and have the owner record interactively. Keep raw traces private.

```bash
#!/bin/bash
# performance-test.sh
set -eu
: "${SIMULATOR_UDID:?Set the UDID of the dedicated test simulator}"
APP_NAME="MyApp"
TRACE_DIR=$(mktemp -d)
printf 'Private trace directory: %s\n' "$TRACE_DIR"
TIME_LIMIT="30s"

# Boot this simulator if necessary and wait until it is ready
xcrun simctl bootstatus "$SIMULATOR_UDID" -b
xcrun simctl launch "$SIMULATOR_UDID" com.example.MyApp

# Wait for app to launch
sleep 5

# Record CPU profile
xcrun xctrace record \
    --instrument 'CPU Profiler' \
    --device "$SIMULATOR_UDID" \
    --attach "$APP_NAME" \
    --time-limit "$TIME_LIMIT" \
    --output "$TRACE_DIR/cpu.trace"

# Export for analysis
xcrun xctrace export \
    --input "$TRACE_DIR/cpu.trace" \
    --xpath '/trace-toc/run[@number="1"]/data/table[@schema="cpu-profile"]' \
    > "$TRACE_DIR/cpu-profile.xml"

# Parse and check thresholds
# (Use xmllint, python, or custom tool to parse XML)
```

### Before/After Comparison

Don't export both traces and diff the XML by hand — `xcprof compare` does function-level deltas with a CI-gating exit code. Both recordings must exercise the **same workload**:

```bash
# Record baseline (before-revision build), then after changes
xcprof record --preset cpu --attach MyApp --time-limit 10s --output baseline.trace
# ...rebuild...
xcprof record --preset cpu --attach MyApp --time-limit 10s --output current.trace

# Diff them; --fail-on-regression sets exit 3 when a function's CPU share jumps
xcprof compare baseline.trace current.trace --fail-on-regression --threshold-pct 5 --human
```

Full workflow, CI recipe, and exit-code semantics: skills/trace-comparison.md.

## Troubleshooting

### "Unable to attach to process"

**Causes**:
1. Process not running
2. Insufficient permissions
3. System Integrity Protection blocking

**Fix**:
```bash
# Verify process exists
pgrep -f "AppName"

# For simulator apps, verify simulator is booted
xcrun simctl list devices booted

# Try with --all-processes instead of --attach
xcrun xctrace record --instrument 'CPU Profiler' --all-processes --time-limit 5s
```

### Empty Trace Export

**Cause**: Recording too short or no activity during recording. For SwiftUI tables: an iOS Simulator target, or a `--launch`ed app that exited before the time limit (see SwiftUI above)
**Fix**: Increase `--time-limit` or exercise the app while recording; for SwiftUI tables, record on a Mac or device and keep a `--launch`ed app running past the time limit

### Symbolication Issues

Raw addresses in backtraces (e.g., `0x18f17ed94`) instead of function names.

**Fix**: Ensure dSYMs are available:
```bash
# Symbolicate trace (if needed)
xcrun xctrace symbolicate --input trace.trace --dsym /path/to/App.dSYM
```

## Post-Processing with filtercalltree

`filtercalltree` transforms call tree output for targeted analysis. It takes text files in the format produced by `sample`.

```bash
# 1. Capture a call tree with sample (writes to /tmp/*.sample.txt)
xcrun sample MyApp 5

# 2. Invert the call tree (show hottest leaf frames first)
xcrun filtercalltree -i /tmp/MyApp_*.sample.txt

# 3. Charge library costs to callers (attribute UIKitCore time to your code)
xcrun filtercalltree -chargeLibrary=UIKitCore /tmp/MyApp_*.sample.txt

# 4. Combine: invert + charge system libraries + prune noise
xcrun filtercalltree -i -chargeSystemLibraries -pruneCount 5 /tmp/MyApp_*.sample.txt
```

| Flag | Effect |
|------|--------|
| `-i` | Invert call tree — hottest leaf frames first (like Instruments "Invert Call Tree") |
| `-chargeLibrary=X` | Attribute framework X time to your calling code (repeatable) |
| `-chargeSystemLibraries` | Charge all /System and /usr libraries to callers |
| `-pruneCount N` | Remove branches with fewer than N samples |
| `-pruneMallocSize S` | Remove branches with malloc size below S (e.g., `500K`, `1.2M`) |

## Companion CLI Tools

These tools complement xctrace for specific profiling needs:

```bash
# Quick CPU sample without full trace (5-second sample)
xcrun sample MyApp 5

# Sample by PID, save to file
xcrun sample 12345 5 -file output.txt
```

`sample` is lighter than xctrace — use for quick CPU checks when you don't need the full Instruments pipeline.

## Limitations

1. **Privacy restrictions**: Some instruments require privacy permissions granted in System Settings
2. **Device support**: Physical device profiling requires Developer Mode enabled
3. **Background apps**: Limited profiling of backgrounded apps
4. **Export format**: `export` writes XML (or an HTTP Archive with `--har`); `show --format json` returns details as JSON

## Resources

**Skills**: axiom-performance (skills/performance-profiling.md), axiom-performance (skills/memory-debugging.md), axiom-swiftui

**Docs**: /xcode/improving-your-app-s-performance, /os/recording-performance-data
