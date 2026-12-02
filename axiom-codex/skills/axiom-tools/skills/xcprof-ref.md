# xcprof Reference (Structured xctrace Analysis)

xcprof turns an Instruments `.trace` into a structured, token-lean report for LLM consumers. It replaces the old grep-the-XML profiling pipeline: it resolves xctrace's `id`/`ref` back-references (which defeat grep), reports an **honest per-family support matrix** (never "no findings" when it means "couldn't measure"), and attributes CPU work to user code instead of burying it under `dyld`/`libsystem`.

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

The MCP surface is a deliberate subset: no output-format flags (`--json`/`--both`/`--human`), because all four tools return compact JSON; no `--open` (headless); no `--no-prompt` (always non-interactive). With `compare`'s `failOnRegression`, a regression appears as a trailing `(xcprof exit 3: …)` line, traces it could not compare as `(xcprof exit 4: …)`, both after the report, and off-macOS the tools return a clear unavailability message instead of exit `2`. A failure with no report comes back as `xcprof failed (exit N): …` text, and the server stops any call at 300s, so keep `record`'s `timeLimit` well under that to leave time for startup and export. Pass absolute paths: relative paths resolve against the MCP server's working directory. `record` saves into the server's trace sandbox (`XCPROF_TRACE_ROOT`, or its working directory when that is unset) and reports the saved path, so omit `output` unless the user wants the trace elsewhere; then pass an absolute `output`, and if `record` refuses it as outside the sandbox, ask the user before retrying with `allowExternalOutput: true`.

## Prerequisite: run `xcprof doctor`

`xcprof doctor` verifies `xcrun xctrace` and counts available instruments/devices. Exit `0` ready; exit `2` if xctrace is missing.

## Subcommands

- `xcprof record <target> [flags]` — capture a new `.trace`, then analyze it with `xcprof analyze`. Picks instruments by preset, bounds the recording, and enforces security gates (see Recording below).
- `xcprof analyze <trace> [flags]` — analyze an existing `.trace`. Exports the TOC, the `cpu-profile` table, and the `network-connection-stat` and `potential-hangs` tables (when present), resolves back-references into full backtraces, and reports: summary (target, device, duration, recording mode), the support matrix, CPU hot frames (inclusive + self as % of total CPU cycles plus an approximate ms), the hangs the Hangs instrument measured (`hangs`: `count`, `severe` (Severe + Critical), `total_ms`, `longest_ms`, `top_by_duration` with start, duration, type, process, thread; `shorter_events` counts microhangs and briefer, which aren't hangs), an approximate main-thread stall signal as a cross-check, top user-code frames, and a network section (connections aggregated by socket: process, protocol, remote, bytes in/out). Flags:
  - `--json` — compact single-line JSON (LLM-lean). Default is terse markdown.
  - `--both` — markdown then JSON.
  - `--start-ms N` / `--end-ms N` — scope analysis to a time window (the hang-window workflow: see a stall at t=2.0s, re-analyze 2000–2500ms without re-recording).
  - `--hang-threshold-ms N` — main-thread gap counted as a candidate stall (default 250).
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

Two instrument choices are deliberate, verified against real Xcode 26 exports — not guessed:

- The `cpu` preset uses **CPU Profiler** (schema `cpu-profile`), not Time Profiler (`time-profile`/`time-sample`, which `analyze` doesn't parse).
- The `network` preset uses **Network Connections** (schema `network-connection-stat` — socket-level, any process), not HTTP Traffic (cfnetwork tables that only populate for URLSession traffic and `analyze` doesn't read).

Allocations/Leaks stay in the `memory`/`full` presets so the recording is viewable in Instruments.app, but `analyze` can't surface their data (see Honesty caveats).

```bash
xcprof record --preset cpu --attach MyApp --time-limit 10s          # attach (no gate)
xcprof record --allow-launch --time-limit 10s -- /path/to/MyApp     # launch
xcprof record --preset cpu --attach MyApp --dry-run                 # preview the exact xctrace command
```

`record` emits compact JSON by default (the saved `trace` path, resolved `instruments`, a structured `target_mode` of `attach`/`launch`/`all_processes`, effective `time_limit`, and the full `command` for transparency); `--human` for terminal text.

### Security gates (designed up front, not bolted on)

- **Bounded recording request.** `--max-duration` (default `60s`) caps the requested recording duration; an unset `--time-limit` adopts it. A `--time-limit` above the ceiling is refused — raise `--max-duration` to request a longer recording. It does not bound launched-process lifetime or guarantee cleanup (see below).
- **`--allow-launch`** is required before `-- <cmd>` will execute anything.
- **`--allow-all-processes`** is required before system-wide capture.
- **Output sandbox.** `--output` must resolve under `XCPROF_TRACE_ROOT` (or cwd when unset); an outside path is refused unless `--allow-external-output` is passed.
- **`--no-prompt`** is needed for non-interactive use (otherwise xctrace's privacy prompt can stall). Pass it from agents.

### `record` honesty caveat

A launched recording (`-- <cmd>`) terminated at the time limit makes `xctrace` exit non-zero (it returns the killed target's status) **while still saving a valid trace**. `record` trusts the saved bundle, not the exit code: it reports `ok: true` with a `notes` entry explaining the benign non-zero exit.

### Launch cleanup

With Xcode 27.2, `xctrace record --launch` can leave a second copy of the target behind after the recording ends — stopped (state `T`), parented by launchd. Apple lists this as fixed in Xcode 27.3 beta 2 (174176781); the cleanup below stays in place for older Xcodes and reports nothing when there is nothing to kill.

On a launch recorded on this Mac (`-- <cmd>`, no `--device`), `record` passes the target a random per-recording token in its environment (`XCPROF_RECORD_ID`), and afterwards SIGKILLs every process carrying that token — the target or a descendant that inherited its environment — that is stopped and parented by launchd. Processes without this recording's token — ones already running, or launched by another recording — are never touched. Ctrl-C, SIGTERM or a closed terminal interrupts xctrace so it can save the trace, and cleanup still runs.

`launch_cleanup` reports the outcome, including when `ok` is `false`:

- `killed` — PIDs killed and confirmed gone. No action.
- `survivors` — `{pid, ppid, state, command, reason}` for processes this recording launched that `record` would not or could not kill, plus stopped copies of the launch command whose environment `ps` can't read (Apple platform binaries hide it), so ownership isn't proven. Give the user the PID, command and reason; never kill one yourself.
- `errors` — the process listing failed after the recording, so nothing was checked; tell the user a stopped copy may remain.

Absent for `--attach`, `--all-processes`, `--device`, `--dry-run`, and launches that left nothing behind.

The requested time limit bounds recording configuration, not total startup/export time or a suspended process's lifetime.

Direct `xctrace record --launch` (without xcprof) does no such cleanup: check for a stopped copy afterward, and never kill by executable name.

## Comparing traces (regression detection)

`xcprof compare <baseline> <current>` runs the analyze pipeline on each trace and diffs them into function-level deltas — for "did this change regress CPU?" and for CI gating. It matches frames by `(binary, function name)` and reports the change in **inclusive CPU-cycle share** in percentage points (the comparable quantity across two runs of different total work — raw cycles and ms are not).

- A frame whose inclusive share rose by ≥ `--threshold-pct` (default `5`) is a **regression**; fell by ≥ that, an **improvement**; in between is noise and dropped. Lists sort by `severity` = `|incl_pct_delta| × max(baseline,current inclusive ms)` (the "% delta × absolute time" rank).
- `--fail-on-regression` exits **3** when any CPU regression meets the threshold or hangs regressed (below) — the CI gate (distinct from `2` usage / `8` I/O so an agent can tell "slower" from "broke"). It exits **4** when CPU or hangs could not be compared: only one trace has it, the traces share neither, or every app frame in a trace's top frames is a raw address (omit `--dsym` and make both builds' dSYMs findable by Spotlight). Two traces that both lack hangs or both lack CPU pass on what they share. `not_comparable` names them and `notes` says why. `regressed` is false there, so a JSON gate needs both.
- `hangs` (when both traces recorded the Hangs instrument): count, severe, total and longest ms, baseline → current with deltas; a one-sided recording gets a note instead. More hangs or more severe hangs set `hangs.regressed` and `regressed`, so they trip the exit-3 gate; durations alone don't.
- Defaults to compact JSON; `--human` for markdown, `--both` (markdown then JSON). `--dsym` is offered to both traces but symbolicates only the build whose UUID it matches; for two builds, omit it and make both dSYMs findable by Spotlight. (No `--user-binary`/window flags: compare diffs the hot-frame tables over the full trace.)

```bash
xcprof compare baseline.trace current.trace --human                              # read the diff
xcprof compare baseline.trace current.trace --fail-on-regression --threshold-pct 5  # CI gate (exit 3 on regression)
```

Both recordings must exercise the **same workload** or the deltas measure workload differences, not code changes. Raw-address frames (`0x…`) don't match across builds (ASLR) — they're excluded and counted in a note; pass `--dsym` for symbol-level deltas on release builds. Per-connection network matching is unreliable across runs, so only total rx/tx byte deltas are reported. Full workflow + CI recipe: `axiom-performance` (skills/trace-comparison.md).

## Honesty caveats

- **Frame cost is cycle share, not time.** The `%` is the exact share of total CPU cycles; the `ms` figure is an *approximate* wall-time from the frame's sample share × the analyzed window. Cycle-weight is cycles (the export's "Cycles" column), and cycles→time needs per-core frequency under DVFS that the trace doesn't carry — so ms is never derived from cycles.
- **Hangs are measured; main-thread stalls are approximate.** The Hangs section is the Hangs instrument's own `potential-hangs` table, and `--start-ms`/`--end-ms` keep hangs that overlap the window. The Main thread section guesses from gaps between cpu-profile samples (it samples running threads only), so treat it as a cross-check. A trace recorded without Hangs (`--instrument`, `--template`, or an older recording) has only the guess, and `hangs` reads `not_present`.
- **Preset recordings fall back without Hangs.** If a preset's recording fails with "does not support kernel tracing" (possible on an iOS simulator), `record` re-records without Hangs, with a note in `notes`; a `--launch` target runs twice. The first trace is deleted only when xctrace says it has nothing to export and the retry, not interrupted or timed out, exports; otherwise `notes` gives its path. If the retry writes no trace, the first one is kept as the output. If the first trace can't be set aside, there is no retry, and `notes` says so. An explicit `--instrument Hangs` is never dropped.
- **Release builds show addresses.** Stripped binaries report raw `0x…` frame names. xcprof resolves them via `--dsym <path>` or auto-discovery by UUID through Spotlight; frames with no matching dSYM stay raw and are flagged (never invented). Fuller discovery sources (Archives/DerivedData walks, shared with xcsym) come with a later engine-extraction phase. Debug builds symbolicate natively, and Instruments may pre-symbolicate the export when it can find the dSYM at record time.
- **Support matrix is honest about what xctrace can export.** `cpu` and `network` parse (`available` when data is present, `partial` when the table is present but empty). `hangs` is `available` whenever the Hangs table exists, including with zero hangs, since the instrument ran and found none. **memory** and macOS **energy** report `not_exportable`: Allocations/Leaks data lives in the trace's event store (no XML table — open it in Instruments.app), and Power Profiler is iOS/iPadOS-only and unsupported on macOS. A family genuinely absent from the recording is `not_present`. None of these ever reads as a silent "clean". (On-device iOS energy parsing is a future, device-verified addition.)

## Output & exit codes

`analyze`: compact JSON (`--json`) or terse markdown (default); `--both` for both. `record`, `compare`, and `doctor`: compact JSON by default, `--human` for text. (`analyze` defaults to the human-readable report because it's a read-oriented analysis; `record`/`compare`/`doctor` default to JSON because they're scriptable status steps — the same split the rest of the toolkit follows: machine format is always compact JSON, `--human` is the prose escape.) Exit `0` ok · `2` environment/usage error (xctrace missing, trace not found, bad args, refused security gate) · `3` `compare` found a CPU regression at `--threshold-pct` or a hang regression under `--fail-on-regression` · `4` under that flag, CPU or hangs could not be compared (`not_comparable`) · `8` output-write error.

## Scope

Shipped: `doctor`, `analyze` (CPU `cpu-profile` family with `--dsym` symbolication — explicit path + Spotlight auto-discovery — plus the `network-connection-stat` socket family and the Hangs instrument's `potential-hangs` family), `record` (presets + bounded duration + launch/all-processes/output security gates), and `compare` (function-level CPU-share regression detection with a `--fail-on-regression` CI gate). memory and macOS energy are `not_exportable` by design (data not surfaced by xctrace export). The shared dSYM/symbolication engine with fuller discovery, on-device iOS energy parsing, and `cleanup` remain later phases.

## Resources

**Tools**: `xcrun xctrace` (Instruments CLI), companion tools `xclog`, `xcsym`, `axui`

**Skills**: axiom-performance
