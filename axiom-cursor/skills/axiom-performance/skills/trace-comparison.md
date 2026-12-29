## Cursor MCP Tool Boundary

The `xclog`, `axsym`, and `xcprof` examples below are reference syntax, not executable commands for Cursor. Map each subcommand to the same-named MCP tool—for example, `xclog launch` to `axiom_xclog_launch`, `axsym crash` to `axiom_axsym_crash`, and `xcprof record` to `axiom_xcprof_record`—and preserve its arguments as structured fields. Do not run a bare helper binary. If a required MCP tool is unavailable, stop and report that the Axiom MCP integration is missing; do not fall back to a same-named executable.

# Trace Comparison (Regression Detection)

`xcprof compare <baseline> <current>` diffs two `.trace` recordings into a regression/improvement view and gates CI on the result. It replaces the old "export both traces and eyeball the XML" workflow with function-level deltas and a non-zero exit code your pipeline can fail on.

## When to Use

- Verifying a change didn't slow down a hot path ("did this PR regress CPU?").
- Gating merges on performance in CI (fail the build when a function's CPU share jumps).
- Confirming an optimization actually helped (the improvement list quantifies it).

It is **CPU-share regression detection**, plus hang counts when both traces recorded the Hangs instrument. For absolute "is this fast enough" thresholds on a single trace, use `xcprof analyze`; compare needs two traces.

For interactive (GUI) comparison, Instruments in Xcode 27 has built-in **Run Comparisons** — filter both runs to the same `os_signpost` interval, pick a baseline run, and read per-function deltas as a call tree, flame graph, or Top Functions view (`axiom-performance (skills/performance-profiling.md)`). `xcprof compare` remains the headless/CI path.

## The Two-Trace Workflow

Confirm scope for both recordings. Leave privacy prompts enabled. Use existing traces when interactive approval is unavailable.

The diff is only meaningful when **both recordings exercise the same workload** — drive the identical user flow (a UI test, a benchmark entry point, a scripted CLI run) both times, or the deltas measure workload differences, not code regressions.

```bash
trace_dir=$(mktemp -d) || exit 1

# 1. Baseline — build the BEFORE revision, record while exercising the hot path.
XCPROF_TRACE_ROOT="$trace_dir" xcprof record --preset cpu --attach MyApp --time-limit 15s \
  --output "$trace_dir/baseline.trace"

# 2. Make the change (or check out the PR), rebuild, record the SAME flow.
XCPROF_TRACE_ROOT="$trace_dir" xcprof record --preset cpu --attach MyApp --time-limit 15s \
  --output "$trace_dir/current.trace"

# 3. Compare.
xcprof compare "$trace_dir/baseline.trace" "$trace_dir/current.trace" --human
```

Run these steps in one shell. If the rebuild starts a new shell, set `trace_dir` to the same absolute path again before the next recording.

## Reading the Output

Compare emits compact JSON by default, `--human` for markdown, `--both` for markdown then JSON. Each delta carries:

| Field | Meaning |
|-------|---------|
| `incl_pct_delta` | change in inclusive CPU-cycle share, in percentage points (the headline metric) |
| `self_pct_delta` | change in self (leaf) share, percentage points — pinpoints the function whose own body got hotter |
| `incl_ms_delta` / `self_ms_delta` | approximate wall-time shift (sample-share × window); informational |
| `severity` | `\|incl_pct_delta\| × max(baseline,current inclusive ms)` — the "% delta × absolute time" rank; lists sort by it |
| `kind` | `changed` (in both), `new` (current only), `gone` (baseline only) |

A frame is a **regression** when its inclusive share rose by ≥ `--threshold-pct`, an **improvement** when it fell by ≥ that much; anything between is noise and dropped. `regressed: true` (and the CI exit code) fires when the regression list is non-empty, or when hangs regressed: both traces recorded the Hangs instrument (the default `cpu` preset does) and the current one has more hangs or more severe hangs. Hang durations alone don't trip it; they vary run to run.

Percentage points — not raw cycles or ms — because two traces have different total work; only *share* is comparable across runs. A function rising 51%→85% regressed even if the traces ran for different durations.

**But a share is relative to its trace's total — read each side's `cpu_samples` and `duration_s` first; the gate checks neither.** If the current trace's total CPU is higher, the run regressed regardless of any per-function share drop: a function can do *more absolute work while its share shrinks*, so it lands in the **improvement** list (`incl_pct_delta` is negative) and passes the gate. When the totals diverge, the per-function view tells you *where the new work landed*, not *what got faster* — never read a falling share as an optimization until the totals match (re-record like-for-like). Concretely: `22% of 1.2s = 0.26s` → `17.5% of 2.05s = 0.36s` is a **36% slowdown** wearing an "improvement" label.

## CI Recipe

`--fail-on-regression` turns a regression into a non-zero exit, so a pipeline step gates on it directly:

```bash
#!/usr/bin/env bash
set -euo pipefail
xcprof compare baseline.trace current.trace \
  --fail-on-regression --threshold-pct 5 --both
# exits 3 if any function's inclusive CPU share rose ≥ 5 percentage points,
# or (both traces recorded Hangs) the current trace has more hangs or more severe hangs;
# exits 4 if CPU or hangs is in only one trace, nothing is in common, the CPU comes from
# different instruments, a CPU export failed, or app frames are raw addresses
```

GitHub Actions:

```yaml
name: Performance regression gate
on: pull_request
jobs:
  perf:
    runs-on: macos-26
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      # record-trace.sh: check out the given ref, build, launch, record into $1
      - name: Record baseline
        run: ./scripts/record-trace.sh "${{ github.event.pull_request.base.sha }}" baseline.trace
      - name: Record current
        run: ./scripts/record-trace.sh "${{ github.sha }}" current.trace
      - name: Compare and gate
        run: xcprof compare baseline.trace current.trace --fail-on-regression --threshold-pct 5 --both
```

Start the threshold loose (10–15pp) to catch only gross regressions, then tighten as the recording's workload becomes more deterministic. A flaky workload produces noisy deltas; a fixed UI test or benchmark target keeps the gate trustworthy.

## Exit Codes

| Exit | Meaning |
|------|---------|
| `0` | compared cleanly — no CPU regression met the threshold and hangs didn't regress, OR `--fail-on-regression` wasn't set |
| `2` | usage/environment error (trace missing, bad args, export failed) |
| `3` | a CPU regression met `--threshold-pct` or hangs regressed, AND `--fail-on-regression` was set (the CI gate). A JSON consumer passes only on `regressed: false` with no `not_comparable`; `regression_count` counts CPU frames only |
| `4` | CPU or hangs could not be compared, AND `--fail-on-regression` was set: only one trace has it, the traces share neither, their CPU comes from different instruments (CPU Profiler vs Time Profiler), a trace's CPU export failed, or a trace's app frames are all raw addresses. For those, omit `--dsym` so each trace's dSYM is found by UUID. Two traces that both lack hangs (or both lack CPU) still exit 0 on what they share |
| `8` | output-write error (the diff itself succeeded) |

`3` and `4` are distinct from `2` so an agent can tell "the app got slower" and "the gate couldn't check" from "the tool broke." A regression found in what was compared exits 3 even when something else wasn't.

## Caveats

- **Symbolicate both traces.** Frames are matched by `(binary, function name)`. Raw-address frames (`0x…`) don't match across builds (ASLR), so they're excluded from the diff and counted in a note. Omit `--dsym` so each trace's dSYM is found by UUID through Spotlight; pass it only when both traces come from one build.
- **Top-frame cutoff.** Compare diffs each trace's top frames; a function absent from the other trace's top list is treated as `0%`. A frame just below the cutoff in one trace can therefore overstate its delta slightly. The severity rank and threshold keep trivial frames out of the gate.
- **ms is approximate.** Percentage-point deltas are exact (cycle share); ms deltas are a sample-share estimate and shift with window length. Gate on `--threshold-pct`, not ms.
- **Record both traces the same way.** CPU and hangs are each compared only when both traces have them. If one trace lacks either, `not_comparable` names it, `notes` says why, and the gate exits 4; an idle trace with no CPU samples counts as lacking CPU, so two idle traces pass on hangs alone; if neither trace measured hangs, the gate covers CPU only and the verdict says so. Re-record a baseline made before the presets recorded Hangs. A recording that fell back without Hangs (see `record`'s notes) exits 4 against a baseline that has them: record both again, or record both with `--instrument "CPU Profiler"`. Hang deltas are totals.
- **Network deltas are totals only.** Per-connection matching across runs is unreliable (ephemeral ports, per-run serials), so only total rx/tx byte deltas are reported.

## Resources

**Tools**: `xcprof compare` (companion: `xcprof record`, `xcprof analyze`)

**Skills**: xctrace-ref, performance-profiling, axiom-tools (skills/xcprof-ref.md)
