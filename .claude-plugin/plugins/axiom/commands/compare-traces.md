---
name: compare-traces
description: Diff two performance traces for regressions with xcprof compare
disable-model-invocation: true
---

# Compare Performance Traces

Diffs two Instruments `.trace` recordings with **xcprof compare** — function-level CPU-share deltas, regressions separated from improvements, and a non-zero exit code your CI can gate on. Replaces the old "export both traces and eyeball the XML" workflow.

## When to Use

- Verify a change didn't slow down a hot path ("did this PR regress CPU?").
- Gate a merge on performance (fail when a function's CPU share jumps past a threshold).
- Quantify an optimization (the improvement list shows what got faster).

## Steps

1. **Verify the tool.** `command -v xcprof && xcprof doctor` (MCP-only clients: `axiom_xcprof_doctor`; skip the `command -v` check and use the `axiom_xcprof_*` tools named below). If that finds nothing, use `<plugin-root>/tools/xcprof` wherever this file says `xcprof`: on Claude Code, `<plugin-root>` is two levels above the `Base directory for this skill:` path of a loaded Axiom skill (load `axiom-tools` if none is); on Codex, it is the plugin root named in Axiom's startup context. If `xcprof` is still absent and no `axiom_xcprof_doctor` MCP tool is available, the Axiom install is stale — tell the user to update Axiom.

2. **Get two traces.** Either the user already has `baseline.trace` + `current.trace`, or capture them. Both recordings MUST exercise the **same workload** (same UI flow / benchmark), or the deltas measure workload differences, not regressions:
   ```bash
   mktemp -d   # <dir> below is the path it prints
   # before-revision build, exercise the hot path:
   XCPROF_TRACE_ROOT=<dir> xcprof record --preset cpu --attach MyApp --time-limit 15s --no-prompt \
     --output <dir>/baseline.trace
   # after-revision build, exercise the SAME path:
   XCPROF_TRACE_ROOT=<dir> xcprof record --preset cpu --attach MyApp --time-limit 15s --no-prompt \
     --output <dir>/current.trace
   ```
   MCP-only clients: `axiom_xcprof_record` with `preset: "cpu"`, `attach: "MyApp"`, `timeLimit: "15s"`, and no `output`, once for the baseline and once for the current run; skip the `mktemp -d` line (the server keeps traces in its own sandbox) and keep the trace path each call returns.

3. **Compare.** Default output is compact JSON; add `--human` to read it:
   ```bash
   xcprof compare <dir>/baseline.trace <dir>/current.trace --human
   ```
   MCP-only clients: `axiom_xcprof_compare` with the two returned paths as `baseline` and `current`.
   For a CI gate, add `--fail-on-regression` (exit 3 when any function's inclusive CPU share rose ≥ `--threshold-pct`, default 5, or when both traces recorded hangs and the current one has more hangs or more severe hangs; exit 4 when the traces can't be compared; see Flags):
   ```bash
   xcprof compare <dir>/baseline.trace <dir>/current.trace --fail-on-regression --threshold-pct 5
   ```
   MCP-only clients: `axiom_xcprof_compare` with `baseline`, `current`, `failOnRegression: true`, and `thresholdPct: 5`; a regression shows as a trailing `(xcprof exit 3: …)` line, and traces it could not compare as `(xcprof exit 4: …)`.

4. **Interpret honestly.** Report the regressions (sorted by severity = % delta × absolute time) and improvements. Note when frames were excluded for being unsymbolicated; for release builds, make both dSYMs findable by Spotlight, or pass `--dsym` when both traces come from one build (MCP-only clients: pass `dsym`). Deltas are percentage-points of CPU-cycle share — the only quantity comparable across two runs of different total work.

## Flags

- `--threshold-pct <n>` — inclusive CPU-share rise (percentage points) counted as a regression (default 5).
- `--fail-on-regression` — exit 3 when a CPU regression meets the threshold or hangs regress (the CI gate). Exit 4 means CPU or hangs is in only one trace, or nothing is in common, or the traces' CPU comes from different instruments, or a trace's CPU export failed, or every app frame in a trace's top frames is a raw address; `notes` says why. Two traces that both lack hangs pass on CPU alone.
- `--human` / `--both` — markdown, or markdown then JSON (default is compact JSON).
- `--dsym <path>` — symbolicate with this dSYM or Mach-O (default: auto-discover by UUID). It covers only the build whose UUID it matches; for two builds, omit it and make both dSYMs findable by Spotlight.

## Prefer Natural Language?

You can also trigger this by saying:
- "Did my change regress CPU performance?"
- "Compare these two traces for regressions"
- "Gate my CI on performance regressions"

## Related

- Full workflow, CI recipe, and exit-code semantics: `axiom-performance` (skills/trace-comparison.md)
- Recording + single-trace analysis: `/axiom:profile`, `axiom-tools` (skills/xcprof-ref.md)
