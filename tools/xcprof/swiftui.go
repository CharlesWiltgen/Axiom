package main

import (
	"fmt"
	"sort"
	"strings"
)

// The SwiftUI lane's analysis, over the records swiftui_xctrace.go reads: app
// views ranked by the body time they cost, and app-defined invalidation sources
// ranked by the body time they triggered.

const swiftUIEmptyNote = "swiftui-updates is empty: the iOS Simulator records no SwiftUI data, and a launched app (`-- <cmd>`) that exits before the time limit loses it; record on a Mac or device and keep the app running"

// longUpdateNS is Apple's long-update threshold: the Long View Body Updates
// lane marks bodies that run longer than 500 µs orange and longer than 1 ms red
// (/xcode/understanding-and-improving-swiftui-performance). Long counts updates
// at or over it.
const longUpdateNS = 500_000

// SwiftUIReport ranks app views by the body time they cost and app-defined
// sources by the body time they triggered, keeping the top topN of each; the
// totals give the uncapped counts.
type SwiftUIReport struct {
	BodyUpdates    int             `json:"body_updates"`
	AppBodyUpdates int             `json:"app_body_updates"`
	AppBodyMS      float64         `json:"app_body_ms"`
	ViewsTotal     int             `json:"views_total"`
	Views          []SwiftUIView   `json:"views"`
	SourcesTotal   int             `json:"sources_total,omitempty"`
	Sources        []SwiftUISource `json:"sources,omitempty"`
}

// SwiftUIView is one app view's body updates. Long counts updates at or over
// 500 µs; NoOutput counts updates (not creations) that changed nothing
// downstream.
type SwiftUIView struct {
	View     string   `json:"view"`
	Module   string   `json:"module"`
	Updates  int      `json:"updates"`
	TotalMS  float64  `json:"total_ms"`
	AvgUS    float64  `json:"avg_us"`
	MaxUS    float64  `json:"max_us"`
	Long     int      `json:"long,omitempty"`
	NoOutput int      `json:"no_output,omitempty"`
	Causes   []string `json:"causes,omitempty"`
	// HotSamples counts CPU samples inside the view's body updates, on their
	// thread; Hot names the app functions they were spent in.
	HotSamples   int               `json:"hot_samples,omitempty"`
	Hot          []SwiftUIHotFrame `json:"hot,omitempty"`
	FrameworkPct float64           `json:"framework_pct,omitempty"` // samples with no app frame below the entry point
}

// SwiftUIHotFrame is an app function's share of the CPU samples taken during a
// view's body updates, each sample credited to its leaf-most app frame. Pct
// counts samples, not their weight, so it reads the same for cycles or time;
// samples with no app frame count toward the total only.
type SwiftUIHotFrame struct {
	Function string  `json:"fn"`
	Binary   string  `json:"binary"`
	Pct      float64 `json:"pct"`
}

// SwiftUISource is one app-defined node that caused app view body updates.
// Changes counts its recorded events in the window, whatever they caused;
// FanOut is body updates per change, from edges whose source event is known.
// PerSec and FanOut are nil (omitted) only when no change was recorded, so a
// fan-out that rounds to 0.0 still shows. A body update with
// two app-defined causes counts toward both.
type SwiftUISource struct {
	Source      string   `json:"source"`
	Changes     int      `json:"changes"`
	PerSec      *float64 `json:"per_s,omitempty"`
	BodyUpdates int      `json:"body_updates"`
	BodyMS      float64  `json:"body_ms"`
	FanOut      *float64 `json:"fan_out,omitempty"`
	Views       []string `json:"views"`
}

type swiftUIWindow struct {
	startMS, endMS int64
	pid            int // 0 keeps every process
}

func (w swiftUIWindow) keeps(pid int, ns int64) bool {
	if w.pid > 0 && pid != w.pid {
		return false
	}
	ms := ns / 1_000_000
	return ms >= w.startMS && (w.endMS <= 0 || ms <= w.endMS)
}

type viewKey struct{ module, view string }

type bodyKey struct {
	pid int
	id  int64
}

type viewAgg struct {
	updates, long, noOutput int
	totalNS, maxNS          int64
	causes                  map[string]int
}

type sourceAgg struct {
	changes     map[bodyKey]bool // {pid, source event id}
	bodies      map[bodyKey]bool
	knownBodies map[bodyKey]bool
	views       map[viewKey]int
}

// summarizeSwiftUI scopes the records to the window and target process, then
// ranks views and sources. windowSec is the analyzed span, for per_s.
func summarizeSwiftUI(t *swiftUITables, w swiftUIWindow, windowSec float64, topN int) SwiftUIReport {
	views := map[viewKey]*viewAgg{}
	bodies := map[bodyKey]viewKey{}
	bodyNS := map[bodyKey]int64{}
	rep := SwiftUIReport{Views: []SwiftUIView{}}
	for _, u := range t.Updates {
		if !w.keeps(u.PID, u.StartNS) {
			continue
		}
		rep.BodyUpdates++
		if !u.App {
			continue
		}
		key := viewKey{u.Module, u.View}
		v := views[key]
		if v == nil {
			v = &viewAgg{causes: map[string]int{}}
			views[key] = v
		}
		v.updates++
		v.totalNS += u.DurationNS
		v.maxNS = max(v.maxNS, u.DurationNS)
		if u.DurationNS >= longUpdateNS {
			v.long++
		}
		if !u.Creation && u.Output == outputNone {
			v.noOutput++
		}
		b := bodyKey{u.PID, u.ID}
		bodies[b], bodyNS[b] = key, u.DurationNS
	}

	sources := map[string]*sourceAgg{}
	for _, e := range t.Edges {
		if !e.SourceApp || !w.keeps(e.PID, e.TimeNS) {
			continue
		}
		s := sources[e.Source]
		if s == nil {
			s = &sourceAgg{changes: map[bodyKey]bool{}, bodies: map[bodyKey]bool{}, knownBodies: map[bodyKey]bool{}, views: map[viewKey]int{}}
			sources[e.Source] = s
		}
		known := e.SourceEvent != unknownEventID
		if known {
			s.changes[bodyKey{e.PID, e.SourceEvent}] = true
		}
		b := bodyKey{e.PID, e.DestEvent}
		view, ok := bodies[b]
		if !e.DestApp || !strings.HasSuffix(e.Dest, ".body") || !ok {
			continue
		}
		if known {
			s.knownBodies[b] = true
		}
		if !s.bodies[b] {
			s.bodies[b] = true
			s.views[view]++
			views[view].causes[e.Source]++
		}
	}

	display := viewNames(views)
	var appNS int64
	for key, v := range views {
		appNS += v.totalNS
		rep.AppBodyUpdates += v.updates
		rep.Views = append(rep.Views, SwiftUIView{
			View: key.view, Module: key.module, Updates: v.updates,
			TotalMS: round2(float64(v.totalNS) / 1e6), AvgUS: round2(float64(v.totalNS) / float64(v.updates) / 1e3),
			MaxUS: round2(float64(v.maxNS) / 1e3), Long: v.long, NoOutput: v.noOutput, Causes: topKeys(v.causes, 3),
		})
	}
	rep.AppBodyMS = round2(float64(appNS) / 1e6)
	sort.Slice(rep.Views, func(i, j int) bool {
		a, b := rep.Views[i], rep.Views[j]
		an, bn := views[viewKey{a.Module, a.View}].totalNS, views[viewKey{b.Module, b.View}].totalNS
		if an != bn {
			return an > bn
		}
		if a.View != b.View {
			return a.View < b.View
		}
		return a.Module < b.Module
	})

	sourceNS := map[string]int64{}
	for label, s := range sources {
		if len(s.bodies) == 0 {
			continue
		}
		var ns int64
		for b := range s.bodies {
			ns += bodyNS[b]
		}
		sourceNS[label] = ns
		byName := map[string]int{}
		for view, n := range s.views {
			byName[display[view]] += n
		}
		src := SwiftUISource{Source: label, Changes: len(s.changes), BodyUpdates: len(s.bodies), BodyMS: round2(float64(ns) / 1e6), Views: topKeys(byName, 5)}
		if src.Changes > 0 {
			fanOut := round1(float64(len(s.knownBodies)) / float64(src.Changes))
			src.FanOut = &fanOut
			if windowSec > 0 {
				perSec := round2(float64(src.Changes) / windowSec)
				src.PerSec = &perSec
			}
		}
		rep.Sources = append(rep.Sources, src)
	}
	sort.Slice(rep.Sources, func(i, j int) bool {
		a, b := rep.Sources[i], rep.Sources[j]
		if sourceNS[a.Source] != sourceNS[b.Source] {
			return sourceNS[a.Source] > sourceNS[b.Source]
		}
		return a.Source < b.Source
	})
	rep.ViewsTotal, rep.SourcesTotal = len(rep.Views), len(rep.Sources)
	if topN > 0 && len(rep.Views) > topN {
		rep.Views = rep.Views[:topN]
	}
	if topN > 0 && len(rep.Sources) > topN {
		rep.Sources = rep.Sources[:topN]
	}
	return rep
}

// attributeUpdates fills Hot and HotSamples for the reported views. Each CPU
// sample of the target that falls inside an app view's body update on that
// update's thread belongs to the innermost such update; within the view it is
// credited to its leaf-most app frame. Short updates count as much as long
// ones: the sampler's timing is independent of them, so a view that updates
// often but cheaply is attributed as fairly as an expensive one. user names
// the app's binaries; a frame with no binary is never credited.
func attributeUpdates(rep *SwiftUIReport, t *swiftUITables, samples []Sample, w swiftUIWindow, user map[string]bool, topN int) {
	type span struct {
		start, end int64
		view       viewKey
	}
	// One lane per thread that ran app updates: its spans by start (longer
	// first at equal starts, so the inner span is pushed last) and its samples
	// by time. A sweep with a stack of open spans gives each sample the
	// innermost update containing it, in O((spans + samples) log n) however the
	// updates nest.
	type lane struct {
		spans   []span
		samples []int
	}
	lanes := map[[2]int64]*lane{} // {pid, tid}
	for _, u := range t.Updates {
		if u.App && w.keeps(u.PID, u.StartNS) {
			k := [2]int64{int64(u.PID), u.TID}
			if lanes[k] == nil {
				lanes[k] = &lane{}
			}
			lanes[k].spans = append(lanes[k].spans, span{u.StartNS, u.StartNS + u.DurationNS, viewKey{u.Module, u.View}})
		}
	}
	for i, s := range samples {
		if w.pid > 0 && s.PID != w.pid {
			continue
		}
		if l := lanes[[2]int64{int64(s.PID), s.TID}]; l != nil {
			l.samples = append(l.samples, i)
		} else if l := lanes[[2]int64{int64(s.PID), 0}]; l != nil && s.IsMainThread {
			l.samples = append(l.samples, i) // updates without a thread id ran on the main thread
		}
	}
	type acc struct {
		samples, framework int
		weights            map[string]int // samples credited, by frame
		frames             map[string]Frame
	}
	accs := map[viewKey]*acc{}
	for _, l := range lanes {
		sort.Slice(l.spans, func(a, b int) bool {
			if l.spans[a].start != l.spans[b].start {
				return l.spans[a].start < l.spans[b].start
			}
			return l.spans[a].end > l.spans[b].end
		})
		sort.SliceStable(l.samples, func(a, b int) bool { return samples[l.samples[a]].TimeNS < samples[l.samples[b]].TimeNS })
		var open []span
		next := 0
		for _, si := range l.samples {
			s := samples[si]
			for next < len(l.spans) && l.spans[next].start <= s.TimeNS {
				open = append(open, l.spans[next])
				next++
			}
			for len(open) > 0 && open[len(open)-1].end < s.TimeNS {
				open = open[:len(open)-1]
			}
			if len(open) == 0 {
				continue
			}
			view := open[len(open)-1].view
			a := accs[view]
			if a == nil {
				a = &acc{weights: map[string]int{}, frames: map[string]Frame{}}
				accs[view] = a
			}
			a.samples++
			if f, ok := creditedFrame(s.Frames, user); ok {
				k := frameKey(f)
				a.weights[k]++
				a.frames[k] = f
			} else {
				a.framework++
			}
		}
	}
	for i := range rep.Views {
		v := &rep.Views[i]
		a := accs[viewKey{v.Module, v.View}]
		if a == nil {
			continue
		}
		v.HotSamples = a.samples
		v.FrameworkPct = round2(100 * float64(a.framework) / float64(a.samples))
		keys := make([]string, 0, len(a.weights))
		for k := range a.weights {
			keys = append(keys, k)
		}
		sort.Slice(keys, func(x, y int) bool {
			if a.weights[keys[x]] != a.weights[keys[y]] {
				return a.weights[keys[x]] > a.weights[keys[y]]
			}
			return keys[x] < keys[y]
		})
		for _, k := range keys[:min(topN, len(keys))] {
			v.Hot = append(v.Hot, SwiftUIHotFrame{Function: a.frames[k].Name, Binary: a.frames[k].BinaryName, Pct: round2(100 * float64(a.weights[k]) / float64(a.samples))})
		}
	}
}

// creditedFrame returns the leaf-most app frame of a stack, skipping the
// app's entry point: every main-thread stack descends from it, so crediting it
// would only restate "time in framework code". The entry point is named main or
// X.$main(), or, unsymbolicated, is the app frame dyld calls.
func creditedFrame(frames []Frame, user map[string]bool) (Frame, bool) {
	for i, f := range frames {
		if f.BinaryName == "" || !isUserFrame(f, user) {
			continue
		}
		entry := f.Name == "main" || strings.HasSuffix(f.Name, ".$main()") ||
			(i+1 < len(frames) && frames[i+1].BinaryName == "dyld")
		if entry {
			return Frame{}, false
		}
		return f, true
	}
	return Frame{}, false
}

// appModules returns the binary images of the target's app views.
func appModules(t *swiftUITables, w swiftUIWindow) map[string]bool {
	out := map[string]bool{}
	for _, u := range t.Updates {
		if u.App && u.Module != "" && (w.pid <= 0 || u.PID == w.pid) {
			out[u.Module] = true
		}
	}
	return out
}

// viewNames gives each view its bare name, or Module.View when two binary
// images define a view of that name.
func viewNames(views map[viewKey]*viewAgg) map[viewKey]string {
	modules := map[string]int{}
	for key := range views {
		modules[key.view]++
	}
	out := make(map[viewKey]string, len(views))
	for key := range views {
		out[key] = key.view
		if modules[key.view] > 1 {
			out[key] = key.module + "." + key.view
		}
	}
	return out
}

// topKeys returns up to n keys, highest count first, ties by name.
func topKeys(counts map[string]int, n int) []string {
	if len(counts) == 0 {
		return nil
	}
	keys := make([]string, 0, len(counts))
	for k := range counts {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		if counts[keys[i]] != counts[keys[j]] {
			return counts[keys[i]] > counts[keys[j]]
		}
		return keys[i] < keys[j]
	})
	return keys[:min(n, len(keys))]
}

// swiftUIInput is what analyzeTrace hands buildReport: the records, or why
// there are none. A nil *swiftUIInput means the trace has no SwiftUI table.
type swiftUIInput struct {
	tables  *swiftUITables // nil when the updates were not read
	skipped bool           // present, deliberately not read (compare)
	err     error          // an export failed; the rest of the analysis stands
}

const swiftUIPreexistingNote = "no app view update was attributed: %d of the target's %d SwiftUI updates came from views created before recording started (an app attached to with its screen already built), which SwiftUI can't attribute to a view; start the recording, then open the slow screen, or launch the app with the recording"

const swiftUISkippedNote = "not read: compare doesn't diff SwiftUI yet; run analyze on each trace and compare views and sources"

// evaluate reports the swiftui family's status, the section (nil when there is
// nothing to rank) and any notes.
func (in *swiftUIInput) evaluate(w swiftUIWindow, windowSec float64, topN int) (FamilyStatus, *SwiftUIReport, []string) {
	status := FamilyStatus{Family: "swiftui", Status: statusPartial}
	var notes []string
	t := in.tables
	switch {
	case in.skipped:
		status.Note = swiftUISkippedNote
		return status, nil, nil
	case t == nil:
		status.Note = fmt.Sprintf("export failed, so SwiftUI is not reported (the other families stand): %v", in.err)
		if IsTimeoutError(in.err) {
			status.Note += "; raise --deadline, set XCPROF_EXEC_TIMEOUT (seconds) above the SwiftUI default of 30 s per recorded second (at least 600 s), or under MCP raise AXIOM_XCPROF_TIMEOUT; or record a shorter interaction"
		}
		return status, nil, nil
	case t.Rows == 0:
		status.Note = swiftUIEmptyNote
		return status, nil, nil
	case w.pid > 0 && t.RowsByPID[w.pid] == 0:
		status.Note = fmt.Sprintf("no SwiftUI rows for the target process (pid %d); the table has rows for pid %s", w.pid, pidList(t.RowsByPID))
		return status, nil, nil
	}
	pre, rows, appBodies := 0, t.Rows, 0
	if w.pid > 0 {
		rows = t.RowsByPID[w.pid]
	}
	for pid, n := range t.PreexistingByPID {
		if w.pid <= 0 || pid == w.pid {
			pre += n
		}
	}
	for _, u := range t.Updates {
		if u.App && (w.pid <= 0 || u.PID == w.pid) {
			appBodies++
		}
	}
	if pre > 0 && appBodies == 0 {
		status.Note = fmt.Sprintf(swiftUIPreexistingNote, pre, rows)
		return status, nil, nil
	}
	if pre > 0 {
		notes = append(notes, fmt.Sprintf("%d SwiftUI update(s) of the target came from views created before recording started, which SwiftUI can't attribute to a view, so they are left out; to include a screen, open it after the recording starts", pre))
	}
	if t.Unresolved > 0 {
		notes = append(notes, fmt.Sprintf("%d SwiftUI cell(s) referred to values xcprof does not keep and read as unknown, so their rows may be left out or counted as neither output nor no-output", t.Unresolved))
	}
	switch {
	case in.err != nil:
		status.Note = fmt.Sprintf("swiftui-causes export failed, so sources and causes are not reported: %v", in.err)
	case !t.HasCauses:
		status.Note = "the trace has no swiftui-causes table, so sources and causes are not reported"
	default:
		status = FamilyStatus{Family: "swiftui", Status: statusAvailable}
	}
	rep := summarizeSwiftUI(t, w, windowSec, topN)
	return status, &rep, notes
}

func pidList(rows map[int]int) string {
	pids := make([]int, 0, len(rows))
	for pid := range rows {
		pids = append(pids, pid)
	}
	sort.Ints(pids)
	parts := make([]string, len(pids))
	for i, p := range pids {
		parts[i] = fmt.Sprint(p)
	}
	return strings.Join(parts, ", ")
}
