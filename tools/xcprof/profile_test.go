package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

// testdata/time-profile.xml is cut from the same iPad recording as the SwiftUI
// fixtures (Xcode 27.3 beta 2): every Time Profiler sample from 5000–5050 ms,
// each stack cut to its 8 leaf-most frames. Expected values come from an
// independent Python reader. On a device, xctrace leaves app and system frames
// as raw addresses; symbolication fills them in later.
func TestReadSamplesTimeProfile(t *testing.T) {
	samples := timeProfileSamples(t)
	var weight int64
	main := 0
	pids := map[int]bool{}
	for _, s := range samples {
		weight += s.Weight
		if s.IsMainThread {
			main++
		}
		pids[s.PID] = true
	}
	first := samples[0]
	got := []any{len(samples), weight, main, pids, first.TimeNS, first.ThreadName, first.PID, first.TID, first.Frames[:3]}
	want := []any{383, int64(38_300_000), 383, map[int]bool{39033: true}, int64(5007843916), "Main Thread (0x2d36ca) (D5nfProbe, pid: 39033)", 39033, int64(0x2d36ca), []Frame{
		{Name: "0x18f24d33d", Addr: "0x18f24d33d", BinaryName: "libsystem_malloc.dylib", BinaryPath: "/usr/lib/system/libsystem_malloc.dylib",
			UUID: "8DFD7C14-80B8-369E-B036-0EFFC3BA1081", Arch: "arm64e", LoadAddr: "0x18f24c000"},
		{Name: "0x190999aaf", Addr: "0x190999aaf", BinaryName: "libswiftCore.dylib", BinaryPath: "/usr/lib/swift/libswiftCore.dylib",
			UUID: "13BB79FE-5837-390F-AFD2-5F10020CC0DA", Arch: "arm64e", LoadAddr: "0x190992000"},
		{Name: "0x1be14b0eb", Addr: "0x1be14b0eb", BinaryName: "libswiftObservation.dylib", BinaryPath: "/usr/lib/swift/libswiftObservation.dylib",
			UUID: "FC86011D-5F6D-3AFF-AA9F-79826C51D0D4", Arch: "arm64e", LoadAddr: "0x1be147000"},
	}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("time-profile samples:\n got %+v\nwant %+v", got, want)
	}
}

// Every frame of the fixture keeps the binary identity --dsym needs.
func TestReadSamplesTimeProfileKeepsBinaryIdentity(t *testing.T) {
	samples := timeProfileSamples(t)
	missing := 0
	for _, s := range samples {
		for _, f := range s.Frames {
			if f.BinaryName != "" && (f.UUID == "" || f.LoadAddr == "") {
				missing++
			}
		}
	}
	if missing != 0 {
		t.Errorf("%d frames with a binary lack its UUID or load address", missing)
	}
}

func timeProfileSamples(t *testing.T) []Sample {
	t.Helper()
	read, err := readCPU(bytes.NewReader(loadFixture(t, "time-profile.xml")))
	if err != nil {
		t.Fatal(err)
	}
	return read.samples
}

func timeProfileTOC(t *testing.T) *TOC {
	t.Helper()
	toc, err := parseTOC([]byte(strings.Replace(string(loadFixture(t, "toc.xml")), `schema="cpu-profile"`, `schema="time-profile"`, 1)))
	if err != nil {
		t.Fatal(err)
	}
	return toc
}

// Time Profiler weights are sampled nanoseconds, so a frame's ms is exact, and
// the report says which table the CPU section came from.
func TestBuildReportFromTimeProfile(t *testing.T) {
	samples := timeProfileSamples(t)
	rep, err := buildReport(buildOpts{trace: "s.trace", toc: timeProfileTOC(t), cpu: cpuInput{source: timeProfileSchema, read: cpuRead{samples: samples, intervalNS: 100_000}}, hangMS: 250})
	if err != nil {
		t.Fatal(err)
	}
	inexact := 0
	for _, f := range append(rep.HotFrames, rep.UserFrames...) {
		if f.InclusiveMS != round1(float64(f.Inclusive)/1e6) || f.SelfMS != round1(float64(f.Self)/1e6) {
			inexact++
		}
	}
	got := []any{rep.CPUSource, supportOf(rep, "cpu").Status, rep.CPUSamples, len(rep.HotFrames) > 0, inexact, slices.Contains(rep.Notes, timeProfileNote(100_000))}
	if want := []any{timeProfileSchema, statusAvailable, 383, true, 0, true}; !reflect.DeepEqual(got, want) {
		t.Errorf("source, cpu status, samples, has frames, inexact ms, note = %v, want %v", got, want)
	}
}

// analyzeTrace streams the CPU Profiler's table when the trace has both, and
// Time Profiler's otherwise.
func TestAnalyzeTraceStreamsThePreferredCPUTable(t *testing.T) {
	both := strings.Replace(string(loadFixture(t, "toc.xml")), "</data>", `<table schema="time-profile"/></data>`, 1)
	timeOnly := strings.Replace(string(loadFixture(t, "toc.xml")), `schema="cpu-profile"`, `schema="time-profile"`, 1)
	for _, c := range []struct {
		name, toc, want string
	}{{"both tables", both, cpuProfileSchema}, {"Time Profiler only", timeOnly, timeProfileSchema}} {
		origTOC, origTable, origStream := exportTOC, exportTable, streamTable
		var streamed []string
		exportTOC = func(context.Context, string) ([]byte, error) { return []byte(c.toc), nil }
		exportTable = func(context.Context, string, string) ([]byte, error) { return nil, nil }
		streamTable = func(_ context.Context, _, schema string, _ time.Duration, consume func(io.Reader) error) error {
			streamed = append(streamed, schema)
			return consume(bytes.NewReader(loadFixture(t, schema+".xml")))
		}
		rep, err := analyzeTrace(context.Background(), "t.trace", analyzeOpts{})
		exportTOC, exportTable, streamTable = origTOC, origTable, origStream
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if got := []any{streamed, rep.CPUSource}; !reflect.DeepEqual(got, []any{[]string{c.want}, c.want}) {
			t.Errorf("%s: streamed, source = %v, want [%s], %s", c.name, got, c.want, c.want)
		}
	}
}

// Cycle shares and sampled-time shares are different quantities, so compare
// refuses to diff frames across the two CPU tables.
func TestCompareRefusesMixedCPUSources(t *testing.T) {
	cycles := AnalyzeReport{CPUSource: cpuProfileSchema, CPUSamples: 10, HotFrames: []HotFrame{{Name: "f", Binary: "App", Inclusive: 10}}}
	sampled := cycles
	sampled.CPUSource = timeProfileSchema
	rep := diffReports(cycles, sampled, 5)
	want := "the traces' CPU data comes from different instruments (cpu-profile and time-profile), whose shares measure different things; record both with the same template or preset"
	if got := []any{slices.Contains(rep.NotComparable, "cpu"), slices.Contains(rep.Notes, want)}; !reflect.DeepEqual(got, []any{true, true}) {
		t.Errorf("cpu not comparable, note = %v, want true, true (not comparable %v, notes %q)", got, rep.NotComparable, rep.Notes)
	}
}

// The binary images that define the app's SwiftUI views are app code, so top
// user-code frames include them even when the process is named differently
// (toc.xml's target is "yes"; the fixture's app binary is D5nfProbe).
func TestUserFramesIncludeSwiftUIViewBinaries(t *testing.T) {
	samples := timeProfileSamples(t)
	toc := timeProfileTOC(t)
	toc.Target.PID = fixturePID
	rep, err := buildReport(buildOpts{trace: "s.trace", toc: toc, cpu: cpuInput{source: timeProfileSchema, read: cpuRead{samples: samples, intervalNS: 100_000}}, hangMS: 250,
		swiftui: &swiftUIInput{tables: fixtureTables(t)}})
	if err != nil {
		t.Fatal(err)
	}
	binaries := map[string]bool{}
	for _, f := range rep.UserFrames {
		binaries[f.Binary] = true
	}
	if want := map[string]bool{"D5nfProbe": true}; !reflect.DeepEqual(binaries, want) {
		t.Errorf("user frame binaries = %v, want %v", binaries, want)
	}
}

func cpuDoc(cols []string, rows ...string) string {
	var b strings.Builder
	b.WriteString(`<trace-query-result><node><schema>`)
	for _, c := range cols {
		b.WriteString("<col><mnemonic>" + c + "</mnemonic></col>")
	}
	b.WriteString("</schema>")
	for _, r := range rows {
		b.WriteString("<row>" + r + "</row>")
	}
	b.WriteString("</node></trace-query-result>")
	return b.String()
}

func TestReadCPUEdgeCases(t *testing.T) {
	cols := []string{"time", "thread", "process", "thread-state", "weight", "stack"}
	thread := `<thread id="1" fmt="Main Thread (0x7) (App, pid: 5)"><tid id="2">7</tid></thread>`
	frame := `<tagged-backtrace id="3"><frame id="4" name="f" addr="0x1"><binary id="5" name="App" path="/app/App"/></frame></tagged-backtrace>`
	running := `<thread-state id="6" fmt="Running">Running</thread-state>`
	process := `<process id="8"><pid id="9">5</pid></process>`
	cases := []struct {
		name string
		doc  string
		want cpuRead
		err  string
	}{
		{"empty output", "", cpuRead{}, ""},
		{"no rows", `<trace-query-result></trace-query-result>`, cpuRead{}, ""},
		{"columns missing", cpuDoc([]string{"time", "thread"}, `<sample-time>1</sample-time>`+thread), cpuRead{}, "the table has no weight, stack column"},
		{"waiting thread left out; pid from the process column", cpuDoc(cols,
			`<sample-time>1</sample-time>`+thread+process+running+`<weight id="10">100</weight>`+frame,
			`<sample-time>2</sample-time><thread ref="1"/><process ref="8"/><thread-state fmt="Blocked">Blocked</thread-state><weight ref="10"/><tagged-backtrace ref="3"/>`),
			cpuRead{samples: []Sample{{TimeNS: 1, Weight: 100, ThreadName: "Main Thread (0x7) (App, pid: 5)", IsMainThread: true, PID: 5, TID: 7,
				Frames: []Frame{{Name: "f", Addr: "0x1", BinaryName: "App", BinaryPath: "/app/App"}}}}, waiting: 1, intervalNS: 100}, ""},
		{"thread state read from its raw value, not its localized name", cpuDoc([]string{"time", "thread", "thread-state", "weight", "stack"},
			`<sample-time>1</sample-time><thread fmt="Main Thread (0x7) (App, pid: 6)"><tid>7</tid><process><pid>6</pid></process></thread><thread-state fmt="En cours d’exécution">Running</thread-state><weight>100</weight><sentinel/>`),
			cpuRead{samples: []Sample{{TimeNS: 1, Weight: 100, ThreadName: "Main Thread (0x7) (App, pid: 6)", IsMainThread: true, PID: 6, TID: 7}}, intervalNS: 100}, ""},
		{"columns follow each schema", `<trace-query-result><node><schema><col><mnemonic>time</mnemonic></col><col><mnemonic>thread</mnemonic></col><col><mnemonic>weight</mnemonic></col><col><mnemonic>stack</mnemonic></col></schema><row><sample-time>1</sample-time><thread fmt="T"/><weight>100</weight><sentinel/></row></node><node><schema><col><mnemonic>weight</mnemonic></col><col><mnemonic>time</mnemonic></col><col><mnemonic>thread</mnemonic></col><col><mnemonic>stack</mnemonic></col></schema><row><weight>100</weight><sample-time>3</sample-time><thread fmt="T"/><sentinel/></row></node></trace-query-result>`,
			cpuRead{samples: []Sample{{TimeNS: 1, Weight: 100, ThreadName: "T"}, {TimeNS: 3, Weight: 100, ThreadName: "T"}}, intervalNS: 100}, ""},
		{"pid from the thread when the row has no process column", cpuDoc([]string{"time", "thread", "weight", "stack"},
			`<sample-time>1</sample-time><thread fmt="Main Thread (0x7) (App, pid: 6)"><tid>7</tid><process><pid>6</pid></process></thread><weight>100</weight><sentinel/>`),
			cpuRead{samples: []Sample{{TimeNS: 1, Weight: 100, ThreadName: "Main Thread (0x7) (App, pid: 6)", IsMainThread: true, PID: 6, TID: 7}}, intervalNS: 100}, ""},
		{"unresolved stack; uneven weights", cpuDoc(cols,
			`<sample-time>1</sample-time>`+thread+process+running+`<weight>100</weight><tagged-backtrace ref="99"/>`,
			`<sample-time>2</sample-time><thread ref="1"/><process ref="8"/><thread-state ref="6"/><weight>50</weight><sentinel/>`),
			cpuRead{samples: []Sample{
				{TimeNS: 1, Weight: 100, ThreadName: "Main Thread (0x7) (App, pid: 5)", IsMainThread: true, PID: 5, TID: 7},
				{TimeNS: 2, Weight: 50, ThreadName: "Main Thread (0x7) (App, pid: 5)", IsMainThread: true, PID: 5, TID: 7},
			}, unresolved: 1}, ""},
	}
	for _, c := range cases {
		got, err := readCPU(strings.NewReader(c.doc))
		if c.err != "" {
			if err == nil || !strings.Contains(err.Error(), c.err) {
				t.Errorf("%s: err = %v, want one containing %q", c.name, err, c.err)
			}
			continue
		}
		if err != nil || !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: readCPU = %+v, %v\nwant %+v", c.name, got, err, c.want)
		}
	}
}

// A CPU export that fails, or that the --deadline leaves no time for, costs
// only the cpu family: it reads partial with the reason, and hangs still report.
func TestCPUExportFailureIsPartial(t *testing.T) {
	toc := strings.Replace(string(loadFixture(t, "toc.xml")), "</data>", `<table schema="potential-hangs"/></data>`, 1)
	for _, c := range []struct {
		name     string
		left     time.Duration
		fail     error
		streamed []string
		note     string
	}{
		{"export fails", time.Hour, errors.New("boom"), []string{cpuProfileSchema}, "export failed, so CPU is not reported (the other families stand): export cpu-profile: boom"},
		{"no time left", exportDeadlineMargin - time.Second, nil, nil, "export failed, so CPU is not reported (the other families stand): export cpu-profile: " + errNoTimeLeft.Error()},
	} {
		origTOC, origTable, origStream := exportTOC, exportTable, streamTable
		var streamed []string
		exportTOC = func(context.Context, string) ([]byte, error) { return []byte(toc), nil }
		exportTable = func(context.Context, string, string) ([]byte, error) {
			return loadFixture(t, "potential-hangs.xml"), nil
		}
		streamTable = func(_ context.Context, _, schema string, _ time.Duration, _ func(io.Reader) error) error {
			streamed = append(streamed, schema)
			return c.fail
		}
		ctx, cancel := context.WithTimeout(context.Background(), c.left)
		rep, err := analyzeTrace(ctx, "t.trace", analyzeOpts{})
		cancel()
		exportTOC, exportTable, streamTable = origTOC, origTable, origStream
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		got := []any{streamed, supportOf(rep, "cpu"), supportOf(rep, "hangs").Status}
		want := []any{c.streamed, FamilyStatus{Family: "cpu", Status: statusPartial, Note: c.note}, statusAvailable}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %+v\nwant %+v", c.name, got, want)
		}
	}
}

func TestCPUNotes(t *testing.T) {
	cases := []struct {
		name string
		read cpuRead
		want []string
	}{
		{"uniform interval", cpuRead{samples: timeProfileSamples(t), intervalNS: 100_000}, []string{timeProfileNote(100_000)}},
		{"varying interval, waiting and unresolved", cpuRead{samples: timeProfileSamples(t), waiting: 3, unresolved: 2}, []string{
			timeProfileNote(0),
			"3 waiting-thread sample(s) left out (recorded with Record Waiting Threads); CPU figures cover running threads",
			"2 CPU cell(s) referred to values xcprof does not keep; their stacks read as empty",
		}},
	}
	for _, c := range cases {
		rep, err := buildReport(buildOpts{trace: "t.trace", toc: timeProfileTOC(t), cpu: cpuInput{source: timeProfileSchema, read: c.read}, hangMS: 250})
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, n := range rep.Notes {
			if strings.Contains(n, "Time Profiler") || strings.Contains(n, "waiting-thread") || strings.Contains(n, "CPU cell") {
				got = append(got, n)
			}
		}
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: notes %q, want %q", c.name, got, c.want)
		}
	}
	if want := "CPU data is Time Profiler's (one sample per 100 µs of a running thread); frame % is the share of sampled time and ms is sampled time (samples × interval)"; timeProfileNote(100_000) != want {
		t.Errorf("timeProfileNote(100 µs) = %q, want %q", timeProfileNote(100_000), want)
	}
}

// Two Time Profiler traces compare as shares of sampled time, not cycles.
func TestCompareNotesNameTheCPUSource(t *testing.T) {
	frame := func(pct float64) []HotFrame {
		return []HotFrame{{Name: "f", Binary: "App", Inclusive: 10, InclusivePct: pct}}
	}
	base := AnalyzeReport{CPUSource: timeProfileSchema, CPUSamples: 10, HotFrames: frame(10)}
	cur := AnalyzeReport{CPUSource: timeProfileSchema, CPUSamples: 10, HotFrames: frame(30)}
	rep := diffReports(base, cur, 5)
	notes := strings.Join(rep.Notes, "\n")
	if !strings.Contains(notes, "percentage-points of sampled-time share") || strings.Contains(notes, "CPU-cycle share") {
		t.Errorf("notes %q should describe sampled-time share, not cycles", rep.Notes)
	}
}

func TestRenderMarkdownTimeProfileAndHot(t *testing.T) {
	rep := AnalyzeReport{
		CPUSamples: 383, CPUSource: timeProfileSchema,
		HotFrames: []HotFrame{{Name: "f", Binary: "App", InclusivePct: 50, InclusiveMS: 19.2, SelfPct: 1, SelfMS: 0.3, Samples: 192}},
		SwiftUI: &SwiftUIReport{BodyUpdates: 1, ViewsTotal: 2, Views: []SwiftUIView{
			{View: "V", Module: "App", Updates: 1, HotSamples: 333, FrameworkPct: 2.91,
				Hot: []SwiftUIHotFrame{{Function: "V.body.getter", Binary: "App", Pct: 88.91}, {Function: "main", Binary: "App", Pct: 8.18}}},
			{View: "W", Module: "App", Updates: 1, HotSamples: 4, FrameworkPct: 100},
		}},
	}
	md := renderMarkdown(rep)
	for _, want := range []string{
		"## CPU (383 samples, time-profile)",
		"| f | App | 50.0% (19.2ms) | 1.0% (0.3ms) | 192 |",
		"- V spent its updates in: V.body.getter (App) 88.91%, main (App) 8.18%; framework code 2.91% (333 samples)",
		"- W spent its updates in framework code only (4 samples)",
	} {
		if !strings.Contains(md, want) {
			t.Errorf("markdown lacks %q:\n%s", want, md)
		}
	}
}

// The small tables export before the CPU table, so a CPU export that uses up
// the --deadline cannot starve them.
func TestBufferedTablesExportBeforeCPU(t *testing.T) {
	toc := strings.Replace(string(loadFixture(t, "toc.xml")), "</data>", `<table schema="potential-hangs"/></data>`, 1)
	origTOC, origTable, origStream := exportTOC, exportTable, streamTable
	t.Cleanup(func() { exportTOC, exportTable, streamTable = origTOC, origTable, origStream })
	var order []string
	exportTOC = func(context.Context, string) ([]byte, error) { return []byte(toc), nil }
	exportTable = func(_ context.Context, _, schema string) ([]byte, error) {
		order = append(order, schema)
		return loadFixture(t, "potential-hangs.xml"), nil
	}
	streamTable = func(_ context.Context, _, schema string, _ time.Duration, consume func(io.Reader) error) error {
		order = append(order, schema)
		return consume(bytes.NewReader(loadFixture(t, schema+".xml")))
	}
	if _, err := analyzeTrace(context.Background(), "t.trace", analyzeOpts{}); err != nil {
		t.Fatal(err)
	}
	if want := []string{potentialHangsSchema, cpuProfileSchema}; !reflect.DeepEqual(order, want) {
		t.Errorf("export order %v, want %v", order, want)
	}
}

// A failed CPU export is not "no CPU recorded": compare marks CPU not
// comparable, names the failure, and the gate exits 4.
func TestCompareTreatsFailedCPUExportAsNotComparable(t *testing.T) {
	failed := AnalyzeReport{Support: []FamilyStatus{{Family: "cpu", Status: statusPartial, Note: "export failed, so CPU is not reported (the other families stand): export cpu-profile: command timed out"}}}
	busy := AnalyzeReport{CPUSource: cpuProfileSchema, CPUSamples: 10, HotFrames: []HotFrame{{Name: "f", Binary: "App", Inclusive: 10}},
		Support: []FamilyStatus{{Family: "cpu", Status: statusAvailable}}}
	for _, c := range []struct {
		name      string
		base, cur AnalyzeReport
		note      string
	}{
		{"both failed", failed, failed, "the baseline and current traces' CPU export failed (export cpu-profile: command timed out)"},
		{"baseline failed", failed, busy, "the baseline trace's CPU export failed (export cpu-profile: command timed out)"},
	} {
		rep := diffReports(c.base, c.cur, 5)
		got := []any{slices.Contains(rep.NotComparable, "cpu"), slices.ContainsFunc(rep.Notes, func(n string) bool { return strings.HasPrefix(n, c.note) }), compareExitCode(rep, true)}
		if !reflect.DeepEqual(got, []any{true, true, 4}) {
			t.Errorf("%s: cpu not comparable, note, exit = %v, want true, true, 4 (notes %q)", c.name, got, rep.Notes)
		}
	}
}

// An expired --deadline is not a cancellation: the run still reports. Here the
// CPU export finishes as the deadline passes, so symbolication is skipped with
// its own note and the report keeps the raw frames.
func TestExpiredDeadlineStillReports(t *testing.T) {
	timeOnly := strings.Replace(string(loadFixture(t, "toc.xml")), `schema="cpu-profile"`, `schema="time-profile"`, 1)
	origTOC, origTable, origStream := exportTOC, exportTable, streamTable
	t.Cleanup(func() { exportTOC, exportTable, streamTable = origTOC, origTable, origStream })
	exportTOC = func(context.Context, string) ([]byte, error) { return []byte(timeOnly), nil }
	exportTable = func(context.Context, string, string) ([]byte, error) { return nil, nil }
	streamTable = func(ctx context.Context, _, schema string, _ time.Duration, consume func(io.Reader) error) error {
		err := consume(bytes.NewReader(loadFixture(t, schema+".xml")))
		<-ctx.Done()
		return err
	}
	origMargin := exportDeadlineMargin
	exportDeadlineMargin = 100 * time.Millisecond
	t.Cleanup(func() { exportDeadlineMargin = origMargin })
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	rep, err := analyzeTrace(ctx, "t.trace", analyzeOpts{})
	if err != nil {
		t.Fatalf("expired deadline: %v", err)
	}
	want := "symbolication skipped: the --deadline was reached; frames stay raw addresses"
	if got := []any{rep.CPUSamples, slices.Contains(rep.Notes, want)}; !reflect.DeepEqual(got, []any{383, true}) {
		t.Errorf("samples, skip note = %v, want 383, true (notes %q)", got, rep.Notes)
	}
}

func TestSymbolicationSkippedAtTheDeadline(t *testing.T) {
	rep, err := buildReport(buildOpts{trace: "t.trace", toc: mustTOC(t, "toc.xml"), cpu: cpuInput{source: cpuProfileSchema, read: cpuRead{samples: cpuSamples(t)}}, hangMS: 250,
		symbolize: func([]Sample) symbolizeResult { return symbolizeResult{Skipped: true} }})
	if err != nil {
		t.Fatal(err)
	}
	want := "symbolication skipped: the --deadline was reached; frames stay raw addresses"
	if !slices.Contains(rep.Notes, want) {
		t.Errorf("notes %q lack %q", rep.Notes, want)
	}
}

// A compare of two Time Profiler traces carries its CPU source, and the
// markdown prints sampled-time ms deltas without the approximation mark.
func TestCompareMarkdownNamesSampledTime(t *testing.T) {
	frame := func(pct, ms float64) []HotFrame {
		return []HotFrame{{Name: "f", Binary: "App", Inclusive: 10, InclusivePct: pct, InclusiveMS: ms}}
	}
	rep := diffReports(
		AnalyzeReport{CPUSource: timeProfileSchema, CPUSamples: 10, HotFrames: frame(10, 5)},
		AnalyzeReport{CPUSource: timeProfileSchema, CPUSamples: 10, HotFrames: frame(30, 25.5)}, 5)
	md := renderCompareMarkdown(rep)
	got := []any{rep.CPUSource, strings.Contains(md, "| self Δpp | ms Δ |"), strings.Contains(md, "| +20.5 |"), strings.Contains(md, "~ms Δ")}
	if want := []any{timeProfileSchema, true, true, false}; !reflect.DeepEqual(got, want) {
		t.Errorf("source, sampled header, row, approx header = %v, want %v\n%s", got, want, md)
	}
}
