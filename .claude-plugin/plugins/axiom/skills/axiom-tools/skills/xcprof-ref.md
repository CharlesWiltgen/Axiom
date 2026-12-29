# xcprof Reference (Structured xctrace Analysis)

xcprof turns an Instruments `.trace` into a structured, token-lean report for LLM consumers. It replaces the old grep-the-XML profiling pipeline: it resolves xctrace's `id`/`ref` back-references (which defeat grep), reports an **honest per-family support matrix** (never "no findings" when it means "couldn't measure"), and attributes CPU work to user code instead of burying it under `dyld`/`libsystem`.

Verify the executable comes from the trusted installation before invoking it. Start with an
existing trace when possible. Keep raw traces local and redact private symbols and network
endpoints before sharing excerpts.

## Invocation

xcprof has two front-ends over the same engine — the CLI and MCP tools; use whichever your harness provides:

- **Claude Code** — `xcprof` is on PATH as a bare command (Axiom's session hook adds the plugin's `tools/` folder). Run `xcprof <subcommand>`; the examples below use this syntax. If `command -v xcprof` finds nothing (hooks off or `--bare`), substitute `<plugin-root>/tools/xcprof` in the examples, where `<plugin-root>` is two levels above the `Base directory for this skill:` path Claude Code printed when it loaded an Axiom skill. Report xcprof unavailable only if that file is missing.
- **Codex** — run `<plugin-root>/tools/xcprof`, where `<plugin-root>` is the directory containing `.codex-plugin/plugin.json` (also in Axiom's startup context), unless `command -v xcprof` confirms PATH availability; substitute that path in the examples. Check it is executable and run `--help` first. Codex also loads the MCP tools: prefer the binary, use them only if that check fails, and report the capability unavailable if neither works.
- **Pi** — the binaries ship in the Axiom clone but are not on PATH unless the user linked them; Axiom's Pi session context lists any that are. If `command -v xcprof` finds nothing, tell the user and point to the one-time setup at charleswiltgen.github.io/Axiom/start/pi-install#command-line-helpers rather than changing their PATH yourself.
- **MCP clients** — the four `axiom_xcprof_*` tools below; your client may list them with a server prefix, such as `mcp__axiom__axiom_xcprof_record`. Map each example's subcommand and flags to the tool's inputs instead of running a bare `xcprof`.

| CLI subcommand | MCP tool | Required input | Flags → params |
|---|---|---|---|
| `xcprof doctor` | `axiom_xcprof_doctor` | — | — |
| `xcprof analyze <trace>` | `axiom_xcprof_analyze` | `trace` | `--start-ms`→`startMs`, `--end-ms`→`endMs`, `--hang-threshold-ms`→`hangThresholdMs`, `--user-binary`→`userBinary`, `--dsym`→`dsym` |
| `xcprof compare <baseline> <current>` | `axiom_xcprof_compare` | `baseline`, `current` | `--fail-on-regression`→`failOnRegression`, `--threshold-pct`→`thresholdPct`, `--dsym`→`dsym` |
| `xcprof record` | `axiom_xcprof_record` | one target — `attach`, `launch`, or `allProcesses` | `--attach`→`attach`, `--all-processes`→`allProcesses`, `--allow-launch`→`allowLaunch`, `--allow-all-processes`→`allowAllProcesses`, `--preset`→`preset`, `--template`→`template`, `--instrument`→`instruments` (repeat the flag; pass one array), `--time-limit`→`timeLimit`, `--max-duration`→`maxDuration`, `--output`→`output`, `--device`→`device`, `--run-name`→`runName`, `--allow-external-output`→`allowExternalOutput`, `--dry-run`→`dryRun` |

The launch target `-- <cmd>` becomes a `launch: [...]` argv array, which also needs `allowLaunch: true`.

The MCP surface is a deliberate subset: no output-format flags (`--json`/`--both`/`--human`), because all four tools return compact JSON; no `--open` (headless); no `--no-prompt` (always non-interactive). With `compare`'s `failOnRegression`, a regression appears as a trailing `(xcprof exit 3: …)` line, traces it could not compare as `(xcprof exit 4: …)`, both after the report, and off-macOS the tools return a clear unavailability message instead of exit `2`. A failure with no report comes back as `xcprof failed (exit N): …` text, and the server stops any call at 300s (`AXIOM_XCPROF_TIMEOUT` raises it), so keep `record`'s `timeLimit` well under that to leave time for startup and export. `analyze` of a 10 s SwiftUI recording already takes 1–2 min; the server gives it a `--deadline` 20 s under its limit, so a slower SwiftUI export comes back as a `partial` row with the other families intact. When that deadline would be 15 s or less (a limit under 36 s), the server omits it, because xcprof holds back 15 s of any deadline from the exports, and `analyze` runs without one, so an export that outlasts the limit ends the call instead of coming back partial. Pass absolute paths: relative paths resolve against the MCP server's working directory. `record` saves into the server's trace sandbox (`XCPROF_TRACE_ROOT`, or its working directory when that is unset) and reports the saved path, so omit `output` unless the user wants the trace elsewhere; then pass an absolute `output`, and if `record` refuses it as outside the sandbox, ask the user before retrying with `allowExternalOutput: true`.

## Prerequisite: run `xcprof doctor`

`xcprof doctor` verifies `xcrun xctrace` and counts available instruments/devices. Exit `0` ready; exit `2` if xctrace is missing.

## Subcommands

- `xcprof record <target> [flags]` — capture a new `.trace`, then analyze it with `xcprof analyze`. Picks instruments by preset, bounds the recording, and enforces security gates (see Recording below).
- `xcprof analyze <trace> [flags]` — analyze an existing `.trace`. Exports the TOC, the CPU table (`cpu-profile` from CPU Profiler, else `time-profile` from Time Profiler, named in `cpu_source`), and the `network-connection-stat`, `potential-hangs`, `swiftui-updates` and `swiftui-causes` tables (when present), resolves back-references into full backtraces, and reports: summary (target, device, duration, recording mode), the support matrix, CPU hot frames (inclusive + self as % of the total weight, plus ms: approximate for CPU Profiler cycles, sampled time for Time Profiler; markdown prints `~` only on the approximate ones), the hangs the Hangs instrument measured (`hangs`: `count`, `severe` (Severe + Critical), `total_ms`, `longest_ms`, `top_by_duration` with start, duration, type, process, thread; `shorter_events` counts microhangs and briefer, which aren't hangs), an approximate main-thread stall signal as a cross-check, top user-code frames (the target, `--user-binary` hints, and the binary images of the app's SwiftUI views), a network section (connections aggregated by socket: process, protocol, remote, bytes in/out), and a SwiftUI section when the trace has the SwiftUI instrument (`swiftui`: `body_updates` (all view body updates), `app_body_updates`, `app_body_ms`, `views_total`, `sources_total` (counts before the top-15 cap; `sources` and `sources_total` are absent when the causes table wasn't read or no source caused an app body update); `views`, the top 15 app views (cause-graph nodes Instruments colors blue) by total body time, each with `view`, `module`, `updates`, `total_ms`, `avg_us`, `max_us`, `long` (updates ≥500 µs, Apple's long-update threshold), `no_output` (updates, not creations, with no downstream effect), `causes` (top 3 app-defined sources), and, when the trace has CPU samples, `hot_samples` (the target's CPU samples that fall inside the view's body updates, long or short, on the update's own thread; a sample inside nested updates belongs to the innermost) and `hot` (top 3 `{fn, binary, pct}`: each sample credited to its leaf-most app frame; `pct` counts samples, not weight, so it reads the same for cycles or time; the app's entry point (`main`, `X.$main()`, or the app frame dyld calls when unsymbolicated) is never credited, and samples with no other app frame make up `framework_pct` (omitted when zero), the share spent in SwiftUI, system and other non-app code (an embedded framework counts as app code when it defines one of the app's views or is passed to `--user-binary`); raw `0x…` names until symbolicated, so pass `--dsym` for device builds; few samples mean a rough split); then `sources`, the top 15 app-defined sources (blue nodes, such as an `@Observable` property) by `body_ms`, the body time of the updates they caused, with `changes` (every recorded change in the window, whatever it caused), `per_s`, `body_updates`, `body_ms`, `fan_out` (body updates per recorded change) and `views` (top 5; `Module.View` when two binary images share a view name)). An update with two sources counts toward both, so never sum `body_ms` across sources. `long`, `no_output` and `causes` are omitted when zero, and `per_s` and `fan_out` only when xctrace recorded none of the source's changes; `per_s` is also omitted when the analyzed window has no length. App views and sources are the nodes Instruments colors as your code, which includes separately compiled, statically linked modules; `module` is the binary image; `--user-binary` doesn't change which views count as app views, though `hot` does credit its binaries. A cheap view that updates thousands of times ranks by its total, so it shows up here though Instruments' Summary: Long View Body Updates omits it. `--start-ms`/`--end-ms` scope this section too, and it covers the target process only. Flags:
  - `--json` — compact single-line JSON (LLM-lean). Default is terse markdown.
  - `--both` — markdown then JSON.
  - `--start-ms N` / `--end-ms N` — scope analysis to a time window (the hang-window workflow: see a stall at t=2.0s, re-analyze 2000–2500ms without re-recording).
  - `--hang-threshold-ms N` — main-thread gap counted as a candidate stall (default 250).
  - `--deadline <dur>` — finish within this budget (e.g. `280s`): the CPU and SwiftUI exports each get the time left minus 15 s and report `partial` if they run out, so the rest of the report still arrives. A CPU export that fails or runs out marks `cpu` `partial` with the reason; hangs, network and SwiftUI still report. The TOC and the small hangs and network tables are exported first, with no budget; a deadline that expires during them fails `analyze` (exit 2), so leave room for them. After that an expired deadline never aborts the run: steps still pending report `partial` or are skipped with a note, symbolication included. Ctrl-C, SIGTERM or SIGHUP stop it at any point. The MCP server passes its own limit minus 20 s, and none when that limit is under 36 s.
  - `--user-binary <names>` — comma-separated extra binaries to treat as user code (embedded frameworks).
  - `--dsym <path>` — symbolicate raw-address frames using a `.dSYM` bundle or Mach-O. Without it, dSYMs are auto-discovered by UUID via Spotlight; frames with no matching dSYM stay raw and are flagged.
  - `--open` — open the trace in Instruments.app after analysis (opt-in; headless by default).
- `xcprof compare <baseline> <current> [flags]` — diff two traces for regressions (see Comparing traces below).
- `xcprof doctor [--human]` — environment check.

Flags may come before or after the positional `<trace>` arguments — xcprof handles the Go-flag positional gotcha for you.

## Recording

`xcprof record` captures a trace and reports the saved path so you can hand it straight to `analyze`. A target is required — exactly one of:

- `--attach <pid|name>` — attach to a running process (the everyday case, no gate).
- `--all-processes` — system-wide capture. Requires `--allow-all-processes`.
- `-- <cmd> [args…]` — launch and profile a process from startup (the command follows a literal `--`). Requires `--allow-launch`.

Instruments come from a `--preset` (default `cpu`), an explicit `--template <name>`, or repeated `--instrument <name>` (mutually exclusive — pick one source). Verified presets:

| Preset | Instruments | Use |
|--------|-------------|-----|
| `cpu` | CPU Profiler, Hangs | "slow" / CPU bottlenecks / hangs (analyze round-trips) |
| `memory` | Allocations, Leaks | growth, retain cycles (Instruments.app only — see below) |
| `network` | CPU Profiler, Hangs, Network Connections | connections, bytes per process (analyze round-trips) |
| `energy` | Power Profiler | battery (iOS/iPadOS only) |
| `full` | CPU Profiler, Hangs, Allocations, Leaks, Network Connections | macOS "find everything" |
| `full-ios` | full + Power Profiler | iOS "find everything" |

Two instrument choices are deliberate, verified against real exports — not guessed:

- The `cpu` preset uses **CPU Profiler** (schema `cpu-profile`). `analyze` also reads Time Profiler's `time-profile` (the SwiftUI template's CPU data) when a trace has no `cpu-profile`.
- The `network` preset uses **Network Connections** (schema `network-connection-stat` — socket-level, any process), not HTTP Traffic (cfnetwork tables that only populate for URLSession traffic and `analyze` doesn't read).

For SwiftUI, record `--template SwiftUI` (SwiftUI, Time Profiler, Hangs, Hitches) on a Mac or a physical device (`--device <name|udid>`). On the iOS Simulator (measured on iOS 27.3) the template fails (Hitches is unsupported), and even `--instrument SwiftUI` alone records no SwiftUI rows. SwiftUI attributes only views created after the recording starts: attached to a screen that's already built, every update records as `[unknown view: created before tracing started?]` and none is attributed (measured on a Mac), so start the recording, then open the slow screen. With a launch target (`-- <cmd>`, MCP `launch`), the app must still be running when the time limit ends the recording, or the SwiftUI tables come back empty. Record one focused interaction for about 10 s: that already exports ~120K–235K rows, and `analyze` takes 1–2 min, more than half of it in `xctrace export`. Run it with a command timeout of at least 5 min, and expect recordings much past 10 s to exceed the MCP server's 300 s limit. Its CPU data is Time Profiler's, which `analyze` reads, so expensive bodies come with the app functions they ran (`hot`).

With `--device`, `record` looks the device up in `xctrace list devices`. For a physical device, online or listed offline (an idle Wi-Fi device is listed offline), it first runs `devicectl device info processes` to wake the connection, and with `--attach` passes the device's name in place of a UDID when no other listed device, simulators included, has that name. Over Wi-Fi (iPadOS 27.3) xctrace attached by name but not by UDID, and an idle connection made every recording fail with "Timed out waiting for device to boot"; if that still happens, `problems` explains it: retry, or, when devicectl couldn't reach the device either, unlock it and keep it on the Mac's network or connect by USB. Not tested over USB.

Allocations/Leaks stay in the `memory`/`full` presets so the recording is viewable in Instruments.app, but `analyze` can't surface their data (see Honesty caveats).

```bash
xcprof record --preset cpu --attach MyApp --time-limit 10s          # attach to approved target
xcprof record --allow-launch --time-limit 10s -- /path/to/MyApp     # launch
xcprof record --preset cpu --attach MyApp --dry-run                 # preview the exact xctrace command
xcprof record --template SwiftUI --attach MyApp --time-limit 10s    # SwiftUI (Mac or device)
```

`record` emits compact JSON by default (the saved `trace` path, resolved `instruments`, a structured `target_mode` of `attach`/`launch`/`all_processes`, effective `time_limit`, and the full `command` for transparency); `--human` for terminal text.

### Security gates (designed up front, not bolted on)

- **Bounded recording request.** `--max-duration` (default `60s`) caps the requested recording duration; an unset `--time-limit` adopts it. A `--time-limit` above the ceiling is refused — raise `--max-duration` to request a longer recording. It does not bound launched-process lifetime or guarantee cleanup (see below).
- **`--allow-launch`** is required before `-- <cmd>` will execute anything.
- **`--allow-all-processes`** is required before system-wide capture.
- **Output sandbox.** `--output` must resolve under `XCPROF_TRACE_ROOT` (or cwd when unset); an outside path is refused unless `--allow-external-output` is passed.
- **Recording consent.** Keep privacy prompts enabled. Confirm the app, device, duration and destination with the user before recording. If a prompt needs interaction, pause for the user or analyze an existing trace. MCP recording is non-interactive, so only use it when the user has already approved that capture.

### `record` honesty caveat

A launched recording (`-- <cmd>`) terminated at the time limit makes `xctrace` exit non-zero (it returns the killed target's status) **while still saving a valid trace**. `record` trusts the saved bundle, not the exit code: it reports `ok: true` with a `notes` entry explaining the benign non-zero exit.

### Launch cleanup

`xctrace record --launch` can leave a second copy of the target behind after the recording ends — stopped (state `T`), parented by launchd. Apple lists this as fixed in Xcode 27.3 (174176781); the cleanup below is a safeguard and reports nothing when there is nothing to kill.

On a launch recorded on this Mac (`-- <cmd>`, no `--device`), `record` passes the target a random per-recording token in its environment (`XCPROF_RECORD_ID`), and afterwards SIGKILLs every process carrying that token — the target or a descendant that inherited its environment — that is stopped and parented by launchd. Processes without this recording's token — ones already running, or launched by another recording — are never touched. Ctrl-C, SIGTERM or a closed terminal interrupts xctrace so it can save the trace, and cleanup still runs.

`launch_cleanup` reports the outcome, including when `ok` is `false`:

- `killed` — PIDs killed and confirmed gone. No action.
- `survivors` — `{pid, ppid, state, command, reason}` for processes this recording launched that `record` would not or could not kill, plus stopped copies of the launch command whose environment `ps` can't read (Apple platform binaries hide it), so ownership isn't proven. Give the user the PID, command and reason; never kill one yourself.
- `errors` — the process listing failed after the recording, so nothing was checked; tell the user a stopped copy may remain.

Absent for `--attach`, `--all-processes`, `--device`, `--dry-run`, and launches that left nothing behind.

The requested time limit bounds recording configuration, not total startup/export time or a suspended process's lifetime.

Direct `xctrace record --launch` (without xcprof) does no such cleanup: check for a stopped copy afterward, and never kill by executable name.

## Comparing traces (regression detection)

`xcprof compare <baseline> <current>` runs the analyze pipeline on each trace and diffs them into function-level deltas — for "did this change regress CPU?" and for CI gating. It matches frames by `(binary, function name)` and reports the change in **inclusive CPU share** in percentage points (cycles for CPU Profiler, sampled time for Time Profiler — the comparable quantity across two runs of different total work; raw weights and ms are not).

- A frame whose inclusive share rose by ≥ `--threshold-pct` (default `5`) is a **regression**; fell by ≥ that, an **improvement**; in between is noise and dropped. Lists sort by `severity` = `|incl_pct_delta| × max(baseline,current inclusive ms)` (the "% delta × absolute time" rank).
- `--fail-on-regression` exits **3** when any CPU regression meets the threshold or hangs regressed (below) — the CI gate (distinct from `2` usage / `8` I/O so an agent can tell "slower" from "broke"). It exits **4** when CPU or hangs could not be compared: only one trace has it, the traces share neither, their CPU comes from different instruments (CPU Profiler vs Time Profiler), a trace's CPU export failed, or every app frame in a trace's top frames is a raw address (omit `--dsym` and make both builds' dSYMs findable by Spotlight). Two traces that both lack hangs or both lack CPU pass on what they share. `not_comparable` names them and `notes` says why. `regressed` is false there, so a JSON gate needs both.
- `hangs` (when both traces recorded the Hangs instrument): count, severe, total and longest ms, baseline → current with deltas; a one-sided recording gets a note instead. More hangs or more severe hangs set `hangs.regressed` and `regressed`, so they trip the exit-3 gate; durations alone don't.
- `compare` does not diff the `swiftui` section; to compare SwiftUI work, run `analyze` on each trace and compare `views`/`sources`. On two SwiftUI-template traces it diffs Time Profiler CPU shares and hangs, so `--fail-on-regression` can pass while SwiftUI body time regressed.
- Defaults to compact JSON; `--human` for markdown, `--both` (markdown then JSON). `--dsym` is offered to both traces but symbolicates only the build whose UUID it matches; for two builds, omit it and make both dSYMs findable by Spotlight. (No `--user-binary`/window flags: compare diffs the hot-frame tables over the full trace.)

```bash
xcprof compare baseline.trace current.trace --human                              # read the diff
xcprof compare baseline.trace current.trace --fail-on-regression --threshold-pct 5  # CI gate (exit 3 on regression)
```

Both recordings must exercise the **same workload** or the deltas measure workload differences, not code changes. Raw-address frames (`0x…`) don't match across builds (ASLR) — they're excluded and counted in a note; pass `--dsym` for symbol-level deltas on release builds. Per-connection network matching is unreliable across runs, so only total rx/tx byte deltas are reported. Full workflow + CI recipe: `axiom-performance` (skills/trace-comparison.md).

## Honesty caveats

- **Frame cost depends on the CPU table.** With CPU Profiler (`cpu_source: cpu-profile`) raw weights (`inclusive`, `self`, `main_thread.weight`) are cycles, the `%` is the share of total cycles, and `ms` is an *approximate* wall-time from the frame's sample share × the analyzed window: cycles→time needs per-core frequency under DVFS that the trace doesn't carry, so ms is never derived from cycles. With Time Profiler (`time-profile`) raw weights are sampled nanoseconds, the `%` is the share of sampled time (the share of samples when the interval is uniform), and `ms` is sampled time (samples × interval); the interval is read from the data (100 µs on the measured Mac and iPad) and named in a note. Samples of waiting threads (Record Waiting Threads) are left out and counted in a note. `compare` refuses to diff frames across the two (`not_comparable: cpu`), and treats a trace whose CPU export failed the same way, naming the failure.
- **Hangs are measured; main-thread stalls are approximate.** The Hangs section is the Hangs instrument's own `potential-hangs` table, and `--start-ms`/`--end-ms` keep hangs that overlap the window. The Main thread section guesses from gaps between CPU samples (both CPU tables sample running threads only), so treat it as a cross-check. A trace that lacks Hangs (some `--instrument`/`--template` recordings, or an older recording) has only the guess, and `hangs` reads `not_present`.
- **Preset recordings fall back without Hangs.** If a preset's recording fails with "does not support kernel tracing" (possible on an iOS simulator), `record` re-records without Hangs, with a note in `notes`; a launch target (`-- <cmd>`) runs twice. The first trace is deleted only when xctrace says it has nothing to export and the retry, not interrupted or timed out, exports; otherwise `notes` gives its path. If the retry writes no trace, the first one is kept as the output. If the first trace can't be set aside, there is no retry, and `notes` says so. An explicit `--instrument Hangs` is never dropped.
- **Release builds show addresses.** Stripped binaries report raw `0x…` frame names. xcprof resolves them via `--dsym <path>` or auto-discovery by UUID through Spotlight; frames with no matching dSYM stay raw and are flagged (never invented). Fuller discovery sources (Archives/DerivedData walks, shared with axsym) come with a later engine-extraction phase. Debug builds symbolicate natively, and Instruments may pre-symbolicate the export when it can find the dSYM at record time.
- **Support matrix is honest about what xctrace can export.** `cpu` and `network` parse (`available` when data is present, `partial` when the table is present but empty). `hangs` is `available` whenever the Hangs table exists, including with zero hangs, since the instrument ran and found none. **memory** and **energy** report `not_exportable` on every trace: Allocations/Leaks data lives in the trace's event store (no XML table — open it in Instruments.app), and Power Profiler records on iOS/iPadOS devices only, where xcprof does not parse it yet. A family genuinely absent from the recording is `not_present`. `swiftui` is `available` when both SwiftUI tables were read and the target process has rows. It is `partial`, with the reason in its note, when `swiftui-updates` is empty (the data was never captured: Simulator, or a launched app that exited early, not "nothing updated"), when the rows belong to another process, when no app view update was attributed because the target's views were created before recording started (the note says to start recording, then open the screen; when only some did, `swiftui` stays `available` and a note gives how many updates came from them), when `swiftui-causes` is missing or failed (views are still reported, without `causes`; `sources` is absent), when an export failed, timed out or ran out of `--deadline` (the other families still report; set `XCPROF_EXEC_TIMEOUT` (seconds; it replaces the SwiftUI export's default of 30 s per recorded second, at least 600 s, so set it above that), or under MCP raise `AXIOM_XCPROF_TIMEOUT`, or record less), and always in `compare`, which doesn't read the SwiftUI tables. The `available` check ignores `--start-ms`/`--end-ms`, so a window holding none of the target's rows reads `available` with empty `views`. None of these ever reads as a silent "clean".

## Output & exit codes

`analyze`: compact JSON (`--json`) or terse markdown (default); `--both` for both. `record`, `compare`, and `doctor`: compact JSON by default, `--human` for text. (`analyze` defaults to the human-readable report because it's a read-oriented analysis; `record`/`compare`/`doctor` default to JSON because they're scriptable status steps — the same split the rest of the toolkit follows: machine format is always compact JSON, `--human` is the prose escape.) Exit `0` ok · `2` environment/usage error (xctrace missing, trace not found, bad args, refused security gate) · `3` `compare` found a CPU regression at `--threshold-pct` or a hang regression under `--fail-on-regression` · `4` under that flag, CPU or hangs could not be compared (`not_comparable`) · `8` output-write error.

## Scope

Shipped: `doctor`, `analyze` (CPU from `cpu-profile` or `time-profile` with `--dsym` symbolication — explicit path + Spotlight auto-discovery — plus the `network-connection-stat` socket family, the Hangs instrument's `potential-hangs` family, and the SwiftUI instrument's `swiftui-updates` and `swiftui-causes`), `record` (presets + bounded duration + launch/all-processes/output security gates), and `compare` (function-level CPU-share regression detection with a `--fail-on-regression` CI gate). memory and energy are `not_exportable` (memory data is not surfaced by xctrace export; energy parsing is not implemented). The shared dSYM/symbolication engine with fuller discovery, on-device iOS energy parsing, SwiftUI in `compare`, and `cleanup` remain later phases.

## Resources

**Tools**: `xcrun xctrace` (Instruments CLI), companion tools `xclog`, `axsym`, `axui`

**Skills**: axiom-performance
