package main

import (
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
)

// compareTopN caps each delta list so a noisy diff stays glanceable; severity
// sorting guarantees the worst shifts survive the cut.
const compareTopN = 15

// FrameDelta is one function's change between two traces, matched by (binary,
// name). Percentages are percentage-POINTS of CPU-cycle (or, for Time Profiler,
// sampled-time) share — the comparable
// quantity across traces of different total work (raw cycle-weights and ms are
// not directly comparable between runs). The *MS deltas are the approximate
// sample-share wall-time shift, informational only.
type FrameDelta struct {
	Name            string  `json:"name"`
	Binary          string  `json:"binary,omitempty"`
	System          bool    `json:"system,omitempty"`
	BaselineInclPct float64 `json:"baseline_incl_pct"`
	CurrentInclPct  float64 `json:"current_incl_pct"`
	InclPctDelta    float64 `json:"incl_pct_delta"`
	SelfPctDelta    float64 `json:"self_pct_delta"`
	InclMSDelta     float64 `json:"incl_ms_delta"`
	SelfMSDelta     float64 `json:"self_ms_delta"`
	Severity        float64 `json:"severity"` // |incl_pct_delta| × max(baseline,current inclusive ms)
	Kind            string  `json:"kind"`     // "new" (current only), "gone" (baseline only), "changed"
}

// CompareSide is the per-trace context shown alongside the deltas.
type CompareSide struct {
	Trace         string  `json:"trace"`
	DurationSec   float64 `json:"duration_s,omitempty"`
	CPUSamples    int     `json:"cpu_samples"`
	MainThreadPct float64 `json:"main_thread_pct,omitempty"`
}

// NetworkDelta is the trace-level network byte shift. Per-connection matching
// across runs is unreliable (ephemeral ports + per-run serials), so only the
// totals are diffed.
type NetworkDelta struct {
	BaselineRxBytes int64 `json:"baseline_rx_bytes"`
	CurrentRxBytes  int64 `json:"current_rx_bytes"`
	RxBytesDelta    int64 `json:"rx_bytes_delta"`
	BaselineTxBytes int64 `json:"baseline_tx_bytes"`
	CurrentTxBytes  int64 `json:"current_tx_bytes"`
	TxBytesDelta    int64 `json:"tx_bytes_delta"`
}

// HangsDelta is the trace-level shift in what the Hangs instrument measured.
// Hangs aren't matched one to one across runs (timing differs), so only the
// totals are diffed. Regressed is true when the current trace has more hangs or
// more severe hangs: each is a main-thread block Instruments calls a hang, so a new one in a
// same-workload comparison is a user-visible change. Durations alone don't
// count, since they vary run to run; a hang that grows enough turns severe.
type HangsDelta struct {
	BaselineCount     int   `json:"baseline_count"`
	CurrentCount      int   `json:"current_count"`
	CountDelta        int   `json:"count_delta"`
	BaselineSevere    int   `json:"baseline_severe"`
	CurrentSevere     int   `json:"current_severe"`
	SevereDelta       int   `json:"severe_delta"`
	BaselineTotalMS   int64 `json:"baseline_total_ms"`
	CurrentTotalMS    int64 `json:"current_total_ms"`
	TotalMSDelta      int64 `json:"total_ms_delta"`
	BaselineLongestMS int64 `json:"baseline_longest_ms"`
	CurrentLongestMS  int64 `json:"current_longest_ms"`
	LongestMSDelta    int64 `json:"longest_ms_delta"`
	Regressed         bool  `json:"regressed"`
}

// CompareReport is the structured output of `xcprof compare`. RegressionCount /
// ImprovementCount are the TRUE totals that met the threshold; the Regressions /
// Improvements arrays are capped at compareTopN by severity, so a consumer
// compares the count against the array length to know how many were elided.
// RegressionCount and Regressions cover CPU frames only. Regressed is true when
// there is a CPU regression OR Hangs.Regressed, so gate on Regressed, not on
// RegressionCount: a hang-only regression has regression_count 0. Check NotComparable
// too: a trace pair that could not be compared has Regressed false.
type CompareReport struct {
	Tool             string        `json:"tool"`
	Version          string        `json:"version"`
	ThresholdPct     float64       `json:"threshold_pct"`
	Baseline         CompareSide   `json:"baseline"`
	Current          CompareSide   `json:"current"`
	RegressionCount  int           `json:"regression_count"`
	ImprovementCount int           `json:"improvement_count"`
	Regressions      []FrameDelta  `json:"regressions,omitempty"`
	Improvements     []FrameDelta  `json:"improvements,omitempty"`
	Network          *NetworkDelta `json:"network,omitempty"`
	Hangs            *HangsDelta   `json:"hangs,omitempty"`
	Regressed        bool          `json:"regressed"`
	// CPUCompared is whether CPU frames were diffed; the verdict reads it.
	CPUCompared bool `json:"cpu_compared"`
	// CPUSource is the CPU table both traces' frames came from, when diffed.
	CPUSource string `json:"cpu_source,omitempty"`
	// NotComparable names what the gate covers ("cpu", "hangs") but could not compare:
	// only one trace has it, or its CPU frames are all raw addresses. It names both when
	// nothing could be compared. A pass needs !Regressed and an empty NotComparable.
	NotComparable []string `json:"not_comparable,omitempty"`
	Notes         []string `json:"notes,omitempty"`
}

// diffReports diffs two analyze reports into a regression/improvement view.
// Frames are matched by (binary, name) across each trace's top frames; a frame
// present in only one side compares against 0% (kind new/gone). A frame whose
// inclusive CPU share rose by ≥ thresholdPct is a regression, fell by ≥
// thresholdPct an improvement, and anything in between is noise and dropped.
// Raw-address frames (0x…) are excluded — ASLR makes them unmatchable across
// builds — and counted in a note.
func diffReports(baseline, current AnalyzeReport, thresholdPct float64) CompareReport {
	rep := CompareReport{
		Tool:         "xcprof",
		Version:      version,
		ThresholdPct: thresholdPct,
		Baseline:     compareSide(baseline),
		Current:      compareSide(current),
	}

	type pair struct{ base, cur *HotFrame }
	merged := map[string]*pair{}
	order := []string{}
	var skipped int
	index := func(frames []HotFrame, isCur bool) {
		for i := range frames {
			f := &frames[i]
			if strings.HasPrefix(f.Name, "0x") {
				skipped++
				continue
			}
			k := f.Binary + "\x00" + f.Name
			p := merged[k]
			if p == nil {
				p = &pair{}
				merged[k] = p
				order = append(order, k)
			}
			if isCur {
				p.cur = f
			} else {
				p.base = f
			}
		}
	}
	// Frame deltas only when both traces sampled the CPU: against an unmeasured
	// trace every frame would read as new or gone.
	switch {
	case cpuExportFailed(baseline) || cpuExportFailed(current):
		rep.NotComparable = append(rep.NotComparable, "cpu")
		var sides, reasons []string
		for _, side := range []struct {
			name string
			rep  AnalyzeReport
		}{{"baseline", baseline}, {"current", current}} {
			if cpuExportFailed(side.rep) {
				sides = append(sides, side.name)
				reasons = append(reasons, strings.TrimPrefix(supportOf(side.rep, "cpu").Note, cpuExportFailedPrefix))
			}
		}
		owner := "the " + sides[0] + " trace's"
		if len(sides) == 2 {
			owner = "the baseline and current traces'"
		}
		rep.Notes = append(rep.Notes, fmt.Sprintf("%s CPU export failed (%s), so CPU was not compared", owner, strings.Join(slices.Compact(reasons), "; ")))
	case cpuMeasured(baseline) && cpuMeasured(current) && baseline.CPUSource != current.CPUSource:
		rep.NotComparable = append(rep.NotComparable, "cpu")
		rep.Notes = append(rep.Notes, fmt.Sprintf(
			"the traces' CPU data comes from different instruments (%s and %s), whose shares measure different things; record both with the same template or preset",
			baseline.CPUSource, current.CPUSource))
	case cpuMeasured(baseline) && cpuMeasured(current) && (rawAppFrames(baseline) || rawAppFrames(current)):
		rep.NotComparable = append(rep.NotComparable, "cpu")
		var raw []string
		for _, side := range []struct {
			name string
			rep  AnalyzeReport
		}{{"baseline", baseline}, {"current", current}} {
			if rawAppFrames(side.rep) {
				raw = append(raw, side.name)
			}
		}
		rep.Notes = append(rep.Notes, fmt.Sprintf(
			"every app frame is a raw address (%s), and those don't match across builds, so CPU was not compared. Symbolicate both: --dsym covers only the build whose UUID it matches, so omit it and make both builds' dSYMs findable by Spotlight (for example, mdimport the folder holding them)",
			strings.Join(raw, " and ")))
	case cpuMeasured(baseline) && cpuMeasured(current):
		index(baseline.HotFrames, false)
		index(current.HotFrames, true)
	case cpuMeasured(baseline) || cpuMeasured(current):
		rep.NotComparable = append(rep.NotComparable, "cpu")
		recorded, missing, missingRep := "current", "baseline", baseline
		if !cpuMeasured(current) {
			recorded, missing, missingRep = "baseline", "current", current
		}
		if hasCPUTable(missingRep) {
			rep.Notes = append(rep.Notes, fmt.Sprintf(
				"the %s trace has a CPU table but no samples (idle, or too short a window); frame deltas omitted. Exercise the same workload in both", missing))
		} else {
			rep.Notes = append(rep.Notes, fmt.Sprintf(
				"CPU samples were recorded in only the %s trace; frame deltas omitted (can't compare measured against unmeasured)", recorded))
		}
	default:
		rep.Notes = append(rep.Notes, "CPU samples were recorded in neither trace; frame deltas omitted")
	}

	for _, k := range order {
		p := merged[k]
		d := frameDelta(p.base, p.cur)
		switch {
		case d.InclPctDelta >= thresholdPct:
			rep.Regressions = append(rep.Regressions, d)
		case d.InclPctDelta <= -thresholdPct:
			rep.Improvements = append(rep.Improvements, d)
		}
	}
	sortBySeverity(rep.Regressions)
	sortBySeverity(rep.Improvements)
	rep.Regressed = len(rep.Regressions) > 0
	// Record the TRUE totals before the display cap so a truncated list never
	// reads as "that's all of them" (the honesty contract); the markdown verdict
	// and any consumer read these, not len(Regressions).
	rep.RegressionCount = len(rep.Regressions)
	rep.ImprovementCount = len(rep.Improvements)
	if rep.RegressionCount > compareTopN {
		rep.Regressions = rep.Regressions[:compareTopN]
	}
	if rep.ImprovementCount > compareTopN {
		rep.Improvements = rep.Improvements[:compareTopN]
	}

	// Network deltas only when BOTH traces measured the network instrument — a
	// one-sided delta would conflate "measured nothing" with "didn't measure"
	// (the same honesty contract the support matrix enforces).
	switch {
	case baseline.Network != nil && current.Network != nil:
		b, c := *baseline.Network, *current.Network
		rep.Network = &NetworkDelta{
			BaselineRxBytes: b.TotalRxBytes, CurrentRxBytes: c.TotalRxBytes, RxBytesDelta: c.TotalRxBytes - b.TotalRxBytes,
			BaselineTxBytes: b.TotalTxBytes, CurrentTxBytes: c.TotalTxBytes, TxBytesDelta: c.TotalTxBytes - b.TotalTxBytes,
		}
	case baseline.Network != nil || current.Network != nil:
		recorded := "current"
		if current.Network == nil {
			recorded = "baseline"
		}
		rep.Notes = append(rep.Notes, fmt.Sprintf(
			"network was recorded in only the %s trace; byte deltas omitted (can't compare measured against unmeasured)", recorded))
	}

	// Hangs follow the same rule: a delta only when both traces measured them.
	switch {
	case baseline.Hangs != nil && current.Hangs != nil:
		b, c := *baseline.Hangs, *current.Hangs
		rep.Hangs = &HangsDelta{
			BaselineCount: b.Count, CurrentCount: c.Count, CountDelta: c.Count - b.Count,
			BaselineSevere: b.Severe, CurrentSevere: c.Severe, SevereDelta: c.Severe - b.Severe,
			BaselineTotalMS: b.TotalMS, CurrentTotalMS: c.TotalMS, TotalMSDelta: c.TotalMS - b.TotalMS,
			BaselineLongestMS: b.LongestMS, CurrentLongestMS: c.LongestMS, LongestMSDelta: c.LongestMS - b.LongestMS,
			Regressed: c.Count > b.Count || c.Severe > b.Severe,
		}
		rep.Regressed = rep.Regressed || rep.Hangs.Regressed
	case baseline.Hangs != nil || current.Hangs != nil:
		rep.NotComparable = append(rep.NotComparable, "hangs")
		recorded := "current"
		if current.Hangs == nil {
			recorded = "baseline"
		}
		rep.Notes = append(rep.Notes, fmt.Sprintf(
			"hangs were recorded in only the %s trace; hang deltas omitted (can't compare measured against unmeasured)", recorded))
	default:
		rep.Notes = append(rep.Notes, "hangs were recorded in neither trace; hang deltas omitted")
	}

	cpuCompared := cpuMeasured(baseline) && cpuMeasured(current) && !slices.Contains(rep.NotComparable, "cpu")
	rep.CPUCompared = cpuCompared
	if cpuCompared {
		rep.CPUSource = baseline.CPUSource
	}
	if !cpuCompared && rep.Hangs == nil {
		raw := slices.Contains(rep.NotComparable, "cpu") && cpuMeasured(baseline) && cpuMeasured(current)
		rep.NotComparable = []string{"cpu", "hangs"}
		if !raw {
			rep.Notes = append(rep.Notes, "no CPU or hang measurement could be compared; record both traces with the same preset, such as cpu")
		}
	}

	if supportOf(baseline, "swiftui").Note == swiftUISkippedNote || supportOf(current, "swiftui").Note == swiftUISkippedNote {
		rep.Notes = append(rep.Notes, "SwiftUI tables were not read; compare doesn't diff SwiftUI yet, so run analyze on each trace and compare views and sources")
	}
	if skipped > 0 {
		rep.Notes = append(rep.Notes, fmt.Sprintf(
			"%d unsymbolicated frame(s) excluded from matching (raw addresses don't match across builds); pass --dsym for symbol-level deltas", skipped))
	}
	if len(rep.Regressions) > 0 || len(rep.Improvements) > 0 {
		share := "CPU-cycle share; ms deltas are approximate (sample-share × window)"
		if baseline.CPUSource == timeProfileSchema {
			share = "sampled-time share; ms deltas are sampled time (samples × interval)"
		}
		rep.Notes = append(rep.Notes,
			"deltas are percentage-points of "+share+"; a frame absent from the other trace's top frames is treated as 0% (it may have been just below the top-frame cutoff)")
	}
	return rep
}

// cpuExportFailedPrefix starts the cpu support note when its export failed.
const cpuExportFailedPrefix = "export failed, so CPU is not reported (the other families stand): "

// cpuExportFailed: the trace has a CPU table, but exporting it failed.
func cpuExportFailed(r AnalyzeReport) bool {
	f := supportOf(r, "cpu")
	return f.Status == statusPartial && strings.HasPrefix(f.Note, cpuExportFailedPrefix)
}

// supportOf returns a family's row of a report's support matrix.
func supportOf(r AnalyzeReport, family string) FamilyStatus {
	i := slices.IndexFunc(r.Support, func(f FamilyStatus) bool { return f.Family == family })
	if i < 0 {
		return FamilyStatus{}
	}
	return r.Support[i]
}

// hasCPUTable: the trace has a CPU table (CPU Profiler or Time Profiler), whether or not it has samples.
func hasCPUTable(r AnalyzeReport) bool {
	return slices.ContainsFunc(r.Support, func(f FamilyStatus) bool {
		return f.Family == "cpu" && (f.Status == statusAvailable || f.Status == statusPartial)
	})
}

// cpuMeasured: the trace has CPU samples and frames to attribute them to.
func cpuMeasured(r AnalyzeReport) bool {
	return r.CPUSamples > 0 && len(r.HotFrames) > 0
}

// rawAppFrames reports whether none of a trace's app frames is symbolicated. A stripped
// build keeps named system frames (dyld's start), so those don't count unless the
// trace has nothing else.
func rawAppFrames(r AnalyzeReport) bool {
	frames := slices.DeleteFunc(slices.Clone(r.HotFrames), func(f HotFrame) bool { return f.System })
	if len(frames) == 0 {
		frames = r.HotFrames
	}
	return !slices.ContainsFunc(frames, func(f HotFrame) bool { return !strings.HasPrefix(f.Name, "0x") })
}

// frameDelta computes the delta for a matched (binary, name) pair. Either side
// may be nil (frame present in only one trace); the absent side reads as 0%.
func frameDelta(base, cur *HotFrame) FrameDelta {
	var d FrameDelta
	switch {
	case base != nil && cur != nil:
		d = FrameDelta{Name: cur.Name, Binary: cur.Binary, System: cur.System || base.System, Kind: "changed"}
	case cur != nil:
		d = FrameDelta{Name: cur.Name, Binary: cur.Binary, System: cur.System, Kind: "new"}
	default:
		d = FrameDelta{Name: base.Name, Binary: base.Binary, System: base.System, Kind: "gone"}
	}
	var bIncl, cIncl, bSelf, cSelf, bInclMS, cInclMS, bSelfMS, cSelfMS float64
	if base != nil {
		bIncl, bSelf, bInclMS, bSelfMS = base.InclusivePct, base.SelfPct, base.InclusiveMS, base.SelfMS
	}
	if cur != nil {
		cIncl, cSelf, cInclMS, cSelfMS = cur.InclusivePct, cur.SelfPct, cur.InclusiveMS, cur.SelfMS
	}
	d.BaselineInclPct = bIncl
	d.CurrentInclPct = cIncl
	d.InclPctDelta = round2(cIncl - bIncl)
	d.SelfPctDelta = round2(cSelf - bSelf)
	d.InclMSDelta = round1(cInclMS - bInclMS)
	d.SelfMSDelta = round1(cSelfMS - bSelfMS)
	d.Severity = round1(math.Abs(d.InclPctDelta) * math.Max(bInclMS, cInclMS))
	return d
}

func sortBySeverity(deltas []FrameDelta) {
	sort.SliceStable(deltas, func(i, j int) bool {
		if deltas[i].Severity != deltas[j].Severity {
			return deltas[i].Severity > deltas[j].Severity
		}
		return math.Abs(deltas[i].InclPctDelta) > math.Abs(deltas[j].InclPctDelta)
	})
}

func compareSide(r AnalyzeReport) CompareSide {
	s := CompareSide{Trace: r.Summary.Trace, DurationSec: r.Summary.DurationSec, CPUSamples: r.CPUSamples}
	if r.MainThread != nil {
		s.MainThreadPct = r.MainThread.WeightPct
	}
	return s
}
