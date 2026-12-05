package main

import (
	"fmt"
	"strings"
)

// renderMarkdown renders an AnalyzeReport as a terse markdown report following
// the fixed section order. Markdown stays cheap for an LLM while remaining
// human-glanceable; frame cost is shown as % of the CPU weight (cycles or
// sampled time) plus ms: approximate for cycles, sampled time for Time
// Profiler (see enrichWeights).
func renderMarkdown(r AnalyzeReport) string {
	var b strings.Builder
	s := r.Summary

	fmt.Fprintf(&b, "# xcprof analyze — %s\n\n", s.Trace)

	// 1. Summary
	b.WriteString("## Summary\n")
	if s.Target != "" {
		fmt.Fprintf(&b, "- target: %s (pid %d)\n", s.Target, s.TargetPID)
	}
	if s.Device != "" {
		fmt.Fprintf(&b, "- device: %s · %s %s\n", s.Device, s.Platform, s.OSVersion)
	}
	fmt.Fprintf(&b, "- duration: %.3fs · mode: %s · end: %s\n", s.DurationSec, s.RecordingMode, s.EndReason)
	fmt.Fprintf(&b, "- instruments: %s · time-limit: %s\n", s.InstrumentsVersion, s.TimeLimit)
	if r.Scope != nil {
		fmt.Fprintf(&b, "- scope: %d–%dms (%d samples in window)\n", r.Scope.StartMS, r.Scope.EndMS, r.Scope.SamplesInScope)
	}

	// 2. Support matrix
	b.WriteString("\n## Support\n")
	for _, f := range r.Support {
		if f.Note != "" {
			fmt.Fprintf(&b, "- %s: %s — %s\n", f.Family, f.Status, f.Note)
		} else {
			fmt.Fprintf(&b, "- %s: %s\n", f.Family, f.Status)
		}
	}

	// 3. CPU / Time Profiler
	if r.CPUSource != "" {
		fmt.Fprintf(&b, "\n## CPU (%d samples, %s)\n", r.CPUSamples, r.CPUSource)
	} else {
		fmt.Fprintf(&b, "\n## CPU (%d samples)\n", r.CPUSamples)
	}
	ms := msFormatter(r.CPUSource)
	if len(r.HotFrames) == 0 {
		b.WriteString("- no hot frames\n")
	} else {
		b.WriteString("| function | binary | inclusive | self | samples |\n|---|---|---|---|---|\n")
		for _, hf := range r.HotFrames {
			tag := ""
			if hf.System {
				tag = " ⟨sys⟩"
			}
			fmt.Fprintf(&b, "| %s%s | %s | %.1f%% (%s) | %.1f%% (%s) | %d |\n",
				hf.Name, tag, hf.Binary, hf.InclusivePct, ms(hf.InclusiveMS), hf.SelfPct, ms(hf.SelfMS), hf.Samples)
		}
	}

	// 4a. Hangs, as the Hangs instrument measured them
	if r.Hangs != nil {
		h := r.Hangs
		fmt.Fprintf(&b, "\n## Hangs (%d, %d severe)\n", h.Count, h.Severe)
		switch {
		case h.Count == 0 && r.Scope != nil:
			b.WriteString("- none in the analyzed window\n")
		case h.Count == 0:
			b.WriteString("- none recorded by the Hangs instrument\n")
		default:
			fmt.Fprintf(&b, "- total: %dms · longest: %dms\n", h.TotalMS, h.LongestMS)
			b.WriteString("| start | duration | type | process | thread |\n|---|---|---|---|---|\n")
			for _, x := range h.TopByDuration {
				fmt.Fprintf(&b, "| %dms | %dms | %s | %s (%d) | %s |\n", x.StartMS, x.DurationMS, x.Type, x.Process, x.PID, x.Thread)
			}
		}
		if h.ShorterEvents > 0 {
			fmt.Fprintf(&b, "- plus %d shorter event(s) (microhangs or briefer), not counted above\n", h.ShorterEvents)
		}
	}

	// 4b. Main-thread stalls (approximate, from cpu-profile sample gaps)
	if r.MainThread != nil {
		mt := r.MainThread
		b.WriteString("\n## Main thread (approximate)\n")
		fmt.Fprintf(&b, "- samples: %d · cpu share: %.1f%% · max gap: %dms (threshold %dms) · candidate stalls: %d\n",
			mt.Samples, mt.WeightPct, mt.MaxGapMS, mt.GapThresholdMS, mt.CandidateStalls)
	}

	// 5. Top user-code frames
	b.WriteString("\n## Top user-code frames\n")
	if len(r.UserFrames) == 0 {
		b.WriteString("- none attributed (release build without --dsym, or no app frames in window)\n")
	} else {
		b.WriteString("| function | binary | self | inclusive |\n|---|---|---|---|\n")
		for _, hf := range r.UserFrames {
			fmt.Fprintf(&b, "| %s | %s | %.1f%% (%s) | %.1f%% (%s) |\n",
				hf.Name, hf.Binary, hf.SelfPct, ms(hf.SelfMS), hf.InclusivePct, ms(hf.InclusiveMS))
		}
	}

	// 6. Network (socket connections, when the table was exported with data)
	if r.Network != nil {
		n := r.Network
		fmt.Fprintf(&b, "\n## Network (%d connections)\n", n.Connections)
		fmt.Fprintf(&b, "- total: %s in · %s out\n", humanBytes(n.TotalRxBytes), humanBytes(n.TotalTxBytes))
		if n.UnattributedRows > 0 {
			fmt.Fprintf(&b, "- %d interval row(s) had traffic but no connection serial — not counted above\n", n.UnattributedRows)
		}
		if len(n.TopByBytes) > 0 {
			b.WriteString("| process | proto | remote | in | out |\n|---|---|---|---|---|\n")
			for _, c := range n.TopByBytes {
				fmt.Fprintf(&b, "| %s (%d) | %s | %s | %s | %s |\n",
					c.Process, c.PID, c.Protocol, c.Remote, humanBytes(c.RxBytes), humanBytes(c.TxBytes))
			}
		}
	}

	// 6b. SwiftUI (view body updates and what invalidated them)
	if r.SwiftUI != nil {
		sw := r.SwiftUI
		fmt.Fprintf(&b, "\n## SwiftUI (%d view body updates; app views %.2fms)\n", sw.BodyUpdates, sw.AppBodyMS)
		b.WriteString("- views ranked by total body time (updates × avg); long = updates ≥500 µs, the only ones Instruments' long-update summaries list; no-output = updates that changed nothing downstream\n")
		if len(sw.Views) == 0 {
			b.WriteString("- no app view body updates in the analyzed window\n")
		} else {
			if sw.ViewsTotal > len(sw.Views) {
				fmt.Fprintf(&b, "- top %d of %d app views\n", len(sw.Views), sw.ViewsTotal)
			}
			b.WriteString("| view | module | updates | total ms | avg µs | max µs | long | no-output | causes |\n|---|---|---|---|---|---|---|---|---|\n")
			for _, v := range sw.Views {
				fmt.Fprintf(&b, "| %s | %s | %d | %.2f | %.2f | %.2f | %d | %d | %s |\n",
					v.View, v.Module, v.Updates, v.TotalMS, v.AvgUS, v.MaxUS, v.Long, v.NoOutput, strings.Join(v.Causes, ", "))
			}
		}
		for _, v := range sw.Views {
			if v.HotSamples == 0 {
				continue
			}
			parts := make([]string, len(v.Hot))
			for i, h := range v.Hot {
				parts[i] = fmt.Sprintf("%s (%s) %.2f%%", h.Function, h.Binary, h.Pct)
			}
			if len(parts) == 0 {
				fmt.Fprintf(&b, "- %s spent its updates in framework code only (%d samples)\n", v.View, v.HotSamples)
				continue
			}
			fmt.Fprintf(&b, "- %s spent its updates in: %s; framework code %.2f%% (%d samples)\n", v.View, strings.Join(parts, ", "), v.FrameworkPct, v.HotSamples)
		}
		if len(sw.Sources) > 0 {
			b.WriteString("- app-defined invalidation sources, ranked by the body time they triggered; fan-out = body updates per change; an update with two sources counts toward both\n")
			if sw.SourcesTotal > len(sw.Sources) {
				fmt.Fprintf(&b, "- top %d of %d sources\n", len(sw.Sources), sw.SourcesTotal)
			}
			b.WriteString("| source | changes | per s | body updates | body ms | fan-out | views |\n|---|---|---|---|---|---|---|\n")
			for _, s := range sw.Sources {
				perSec, fanOut := "—", "—"
				if s.PerSec != nil {
					perSec = fmt.Sprintf("%.2f", *s.PerSec)
				}
				if s.FanOut != nil {
					fanOut = fmt.Sprintf("%.1f", *s.FanOut)
				}
				fmt.Fprintf(&b, "| %s | %d | %s | %d | %.2f | %s | %s |\n",
					s.Source, s.Changes, perSec, s.BodyUpdates, s.BodyMS, fanOut, strings.Join(s.Views, ", "))
			}
		}
	}

	// 7. (other families) collapse into Support above.
	// 8. Notes / caveats
	if len(r.Notes) > 0 {
		b.WriteString("\n## Notes\n")
		for _, n := range r.Notes {
			fmt.Fprintf(&b, "- %s\n", n)
		}
	}
	return b.String()
}

// msFormatter prints a frame's ms: sampled time for Time Profiler, an
// approximation (~, whole ms) for CPU Profiler cycles.
func msFormatter(source string) func(float64) string {
	if source == timeProfileSchema {
		return func(ms float64) string { return fmt.Sprintf("%.1fms", ms) }
	}
	return func(ms float64) string { return fmt.Sprintf("~%.0fms", ms) }
}

// humanBytes renders a byte count in binary units (KiB/MiB/GiB) for the
// human-glanceable markdown; the JSON keeps the exact integer.
func humanBytes(n int64) string {
	const unit = 1024
	if n < unit {
		return fmt.Sprintf("%d B", n)
	}
	div, exp := int64(unit), 0
	for v := n / unit; v >= unit; v /= unit {
		div *= unit
		exp++
	}
	return fmt.Sprintf("%.1f %ciB", float64(n)/float64(div), "KMGTPE"[exp])
}
