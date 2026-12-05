package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"math"
	"os"
	"os/signal"
	"strings"
	"syscall"
)

// compareOpts holds the parsed `compare` flags.
type compareOpts struct {
	human            bool
	both             bool
	failOnRegression bool
	thresholdPct     float64
	dsym             string
}

// parseCompareArgs extracts the two <baseline> <current> positionals and the
// flags. Go's flag parser stops at the first positional, so we Parse the tail
// repeatedly, peeling one positional each pass — flags before, between, or
// after the two traces all work. Returns the traces, options, and an exit code
// (0 = ok, 2 = usage error).
func parseCompareArgs(args []string) (string, string, compareOpts, int) {
	fs := flag.NewFlagSet("compare", flag.ContinueOnError)
	fs.SetOutput(os.Stderr)
	human := fs.Bool("human", false, "human-readable markdown (default: compact JSON)")
	both := fs.Bool("both", false, "emit markdown then compact JSON")
	failOn := fs.Bool("fail-on-regression", false, "exit 3 if a CPU regression meets --threshold-pct or hangs regressed (more hangs or more severe hangs), 4 if CPU or hangs is in only one trace, the traces share neither, their CPU comes from different instruments or failed to export, or app frames are raw addresses")
	threshold := fs.Float64("threshold-pct", 5.0, "inclusive CPU-share increase (percentage points) counted as a regression")
	dsym := fs.String("dsym", "", "path to a .dSYM/Mach-O; symbolicate frames whose build UUID it matches (default: auto-discover each by UUID)")

	positionals, err := parseInterspersed(fs, args)
	if err != nil {
		return "", "", compareOpts{}, 2
	}
	if len(positionals) > 2 {
		fmt.Fprintf(os.Stderr, "compare: unexpected extra argument %q (two traces only: <baseline> <current>)\n", positionals[2])
		return "", "", compareOpts{}, 2
	}
	if len(positionals) != 2 {
		fmt.Fprintln(os.Stderr, "compare: usage: xcprof compare <baseline> <current> [flags]")
		return "", "", compareOpts{}, 2
	}
	// A non-positive threshold is nonsense: 0 makes every unchanged frame (delta
	// 0 >= 0) a regression, and a negative value flips improvements into the
	// regression bucket. Reject it rather than silently mis-gate CI.
	if !(*threshold > 0) || math.IsInf(*threshold, 0) {
		fmt.Fprintf(os.Stderr, "compare: --threshold-pct must be > 0 (got %v)\n", *threshold)
		return "", "", compareOpts{}, 2
	}

	opts := compareOpts{
		human:            *human,
		both:             *both,
		failOnRegression: *failOn,
		thresholdPct:     *threshold,
		dsym:             *dsym,
	}
	return positionals[0], positionals[1], opts, 0
}

func runCompare(out io.Writer, args []string) int {
	baseline, current, opts, code := parseCompareArgs(args)
	if code != 0 {
		return code
	}
	for _, tr := range []string{baseline, current} {
		if _, err := os.Stat(tr); err != nil {
			fmt.Fprintln(os.Stderr, "compare:", err)
			return 2
		}
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
	defer stop()
	// userHints/startMS/endMS are intentionally unset: compare diffs the hot-frame
	// tables (not the user-frame view --user-binary tunes) over the full trace.
	aOpts := analyzeOpts{dsym: opts.dsym, hang: 250}
	baseRep, err := analyzeTrace(ctx, baseline, aOpts)
	if err != nil {
		fmt.Fprintln(os.Stderr, "compare: baseline:", err)
		return 2
	}
	curRep, err := analyzeTrace(ctx, current, aOpts)
	if err != nil {
		fmt.Fprintln(os.Stderr, "compare: current:", err)
		return 2
	}

	rep := diffReports(baseRep, curRep, opts.thresholdPct)
	if wcode := writeCompare(out, rep, opts.human, opts.both); wcode != 0 {
		return wcode
	}
	exit := compareExitCode(rep, opts.failOnRegression)
	if exit == 4 {
		fmt.Fprintf(os.Stderr, "compare: not comparable: %s (see notes)\n", strings.Join(rep.NotComparable, ", "))
	}
	return exit
}

// compareExitCode gates CI under --fail-on-regression: 3 when a CPU regression met
// the threshold or hangs regressed, 4 when something the gate covers could not be
// compared, 0 otherwise. Both are distinct from 2 usage / 8 I/O, so an agent can tell
// "slower" and "not comparable" from "broke".
func compareExitCode(rep CompareReport, failOnRegression bool) int {
	switch {
	case !failOnRegression:
		return 0
	case rep.Regressed:
		return 3
	case len(rep.NotComparable) > 0:
		return 4
	}
	return 0
}

// writeCompare emits compact JSON by default (the toolkit convention), markdown
// with --human, or both. Returns 8 on an output-write error (the diff
// succeeded; the failure is purely I/O).
func writeCompare(out io.Writer, rep CompareReport, human, both bool) int {
	emitJSON := func() bool {
		enc := json.NewEncoder(out) // compact: no SetIndent
		if err := enc.Encode(rep); err != nil {
			fmt.Fprintln(os.Stderr, "compare: write output:", err)
			return false
		}
		return true
	}
	emitMarkdown := func() bool {
		if _, err := fmt.Fprint(out, renderCompareMarkdown(rep)); err != nil {
			fmt.Fprintln(os.Stderr, "compare: write output:", err)
			return false
		}
		return true
	}
	switch {
	case both:
		if !emitMarkdown() {
			return 8
		}
		fmt.Fprintln(out)
		if !emitJSON() {
			return 8
		}
	case human:
		if !emitMarkdown() {
			return 8
		}
	default:
		if !emitJSON() {
			return 8
		}
	}
	return 0
}

func hangVerdict(h *HangsDelta) string {
	return fmt.Sprintf("hangs regressed (%d → %d, severe %d → %d)", h.BaselineCount, h.CurrentCount, h.BaselineSevere, h.CurrentSevere)
}

// renderCompareMarkdown renders a CompareReport as terse, human-glanceable
// markdown: a verdict line, the two traces side by side, then regression and
// improvement tables sorted by severity.
func renderCompareMarkdown(rep CompareReport) string {
	var b strings.Builder
	fmt.Fprintf(&b, "# xcprof compare — %s → %s\n\n", rep.Baseline.Trace, rep.Current.Trace)

	cpuCompared := rep.CPUCompared
	cpu := "no CPU regression"
	switch {
	case !cpuCompared:
		cpu = "CPU not compared"
	case rep.RegressionCount > 0:
		cpu = fmt.Sprintf("%d CPU regression(s)", rep.RegressionCount)
	}
	var verdict string
	switch {
	case rep.Hangs == nil:
		verdict = cpu + "; hangs not compared"
	case rep.Hangs.Regressed:
		verdict = hangVerdict(rep.Hangs) + "; " + cpu
	case !cpuCompared:
		verdict = "no hang regression; " + cpu
	case rep.RegressionCount > 0:
		verdict = cpu
	default:
		verdict = "no regression"
	}
	fmt.Fprintf(&b, "**Verdict:** %s (threshold %.1fpp inclusive CPU share)\n", verdict, rep.ThresholdPct)

	b.WriteString("\n## Traces\n")
	b.WriteString("| | baseline | current |\n|---|---|---|\n")
	fmt.Fprintf(&b, "| trace | %s | %s |\n", rep.Baseline.Trace, rep.Current.Trace)
	fmt.Fprintf(&b, "| duration | %.3fs | %.3fs |\n", rep.Baseline.DurationSec, rep.Current.DurationSec)
	fmt.Fprintf(&b, "| cpu samples | %d | %d |\n", rep.Baseline.CPUSamples, rep.Current.CPUSamples)
	fmt.Fprintf(&b, "| main-thread share | %.1f%% | %.1f%% |\n", rep.Baseline.MainThreadPct, rep.Current.MainThreadPct)

	writeDeltaTable := func(title string, rows []FrameDelta, total int) {
		fmt.Fprintf(&b, "\n## %s\n", title)
		if len(rows) == 0 {
			b.WriteString("- none\n")
			return
		}
		msHead, msFmt := "~ms Δ", "%+.0f"
		if rep.CPUSource == timeProfileSchema {
			msHead, msFmt = "ms Δ", "%+.1f"
		}
		b.WriteString("| function | binary | incl % (base→cur) | self Δpp | " + msHead + " | severity |\n|---|---|---|---|---|---|\n")
		for _, d := range rows {
			tag := ""
			if d.System {
				tag = " ⟨sys⟩"
			}
			kind := ""
			if d.Kind != "changed" {
				kind = " (" + d.Kind + ")"
			}
			fmt.Fprintf(&b, "| %s%s%s | %s | %.1f→%.1f (%+.1f) | %+.1f | "+msFmt+" | %.0f |\n",
				d.Name, tag, kind, d.Binary, d.BaselineInclPct, d.CurrentInclPct, d.InclPctDelta, d.SelfPctDelta, d.InclMSDelta, d.Severity)
		}
		if total > len(rows) {
			fmt.Fprintf(&b, "\n_…and %d more (showing top %d by severity)_\n", total-len(rows), len(rows))
		}
	}
	writeDeltaTable("Regressions", rep.Regressions, rep.RegressionCount)
	writeDeltaTable("Improvements", rep.Improvements, rep.ImprovementCount)

	if n := rep.Network; n != nil {
		b.WriteString("\n## Network\n")
		fmt.Fprintf(&b, "- rx: %s → %s (%+d B)\n", humanBytes(n.BaselineRxBytes), humanBytes(n.CurrentRxBytes), n.RxBytesDelta)
		fmt.Fprintf(&b, "- tx: %s → %s (%+d B)\n", humanBytes(n.BaselineTxBytes), humanBytes(n.CurrentTxBytes), n.TxBytesDelta)
	}

	if h := rep.Hangs; h != nil {
		b.WriteString("\n## Hangs\n")
		fmt.Fprintf(&b, "- hangs: %d → %d (%+d) · severe: %d → %d (%+d)\n",
			h.BaselineCount, h.CurrentCount, h.CountDelta, h.BaselineSevere, h.CurrentSevere, h.SevereDelta)
		fmt.Fprintf(&b, "- total: %dms → %dms (%+dms) · longest: %dms → %dms (%+dms)\n",
			h.BaselineTotalMS, h.CurrentTotalMS, h.TotalMSDelta, h.BaselineLongestMS, h.CurrentLongestMS, h.LongestMSDelta)
	}

	if len(rep.Notes) > 0 {
		b.WriteString("\n## Notes\n")
		for _, note := range rep.Notes {
			fmt.Fprintf(&b, "- %s\n", note)
		}
	}
	return b.String()
}
