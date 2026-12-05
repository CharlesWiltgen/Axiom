package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"reflect"
	"strings"
	"testing"
	"time"
)

// The SwiftUI fixtures are cut from a real SwiftUI-template recording (Xcode 27.3
// beta 2, 27C5035i) on an iPad running iOS 27.3. The probe app drives
// @Observable Ticker.tick from a timer; 40 Row views and a 33 ms ExpensiveCard
// read it, and LegacyCard observes an ObservableObject whose only changing
// @Published property it never reads. The cut keeps 5000–5090 ms plus the first
// Creation row of each app view, trims per-update event lists to two entries,
// and re-deduplicates ids. Expected values were computed from the fixtures by an
// independent Python reader, not by this package.
const fixturePID = 39033

func ptr(f float64) *float64 { return &f }

func fixtureTables(t *testing.T) *swiftUITables {
	t.Helper()
	tb := newSwiftUITables()
	if err := tb.readUpdates(bytes.NewReader(loadFixture(t, "swiftui-updates.xml"))); err != nil {
		t.Fatalf("readUpdates: %v", err)
	}
	if err := tb.readCauses(bytes.NewReader(loadFixture(t, "swiftui-causes.xml"))); err != nil {
		t.Fatalf("readCauses: %v", err)
	}
	return tb
}

var (
	wholeFixtureReport = SwiftUIReport{
		BodyUpdates: 49, AppBodyUpdates: 49, AppBodyMS: 98.32, ViewsTotal: 4, SourcesTotal: 3,
		Views: []SwiftUIView{
			{View: "ExpensiveCard", Module: "D5nfProbe", Updates: 3, TotalMS: 97.63, AvgUS: 32542.49, MaxUS: 33583.42, Long: 3, Causes: []string{"@Observable Ticker.tick"}},
			{View: "ContentView", Module: "D5nfProbe", Updates: 3, TotalMS: 0.36, AvgUS: 120.43, MaxUS: 344.96, Causes: []string{"@StateObject ContentView.legacy"}},
			{View: "Row", Module: "D5nfProbe", Updates: 41, TotalMS: 0.24, AvgUS: 5.94, MaxUS: 20.42, Causes: []string{"@Observable Ticker.tick"}},
			{View: "LegacyCard", Module: "D5nfProbe", Updates: 2, TotalMS: 0.08, AvgUS: 42, MaxUS: 77.25, NoOutput: 1, Causes: []string{"@ObservedObject LegacyCard.model"}},
		},
		Sources: fixtureSources,
	}
	fixtureSources = []SwiftUISource{
		{Source: "@Observable Ticker.tick", Changes: 2, PerSec: ptr(22.22), BodyUpdates: 42, BodyMS: 67.17, FanOut: ptr(21), Views: []string{"Row", "ExpensiveCard"}},
		{Source: "@StateObject ContentView.legacy", Changes: 2, PerSec: ptr(22.22), BodyUpdates: 2, BodyMS: 0.02, FanOut: ptr(1), Views: []string{"ContentView"}},
		{Source: "@ObservedObject LegacyCard.model", Changes: 1, PerSec: ptr(11.11), BodyUpdates: 1, BodyMS: 0.01, FanOut: ptr(1), Views: []string{"LegacyCard"}},
	}
	windowedFixtureReport = SwiftUIReport{
		BodyUpdates: 45, AppBodyUpdates: 45, AppBodyMS: 67.19, ViewsTotal: 4, SourcesTotal: 3,
		Views: []SwiftUIView{
			{View: "ExpensiveCard", Module: "D5nfProbe", Updates: 2, TotalMS: 66.95, AvgUS: 33474.08, MaxUS: 33583.42, Long: 2, Causes: []string{"@Observable Ticker.tick"}},
			{View: "Row", Module: "D5nfProbe", Updates: 40, TotalMS: 0.22, AvgUS: 5.58, MaxUS: 8.33, Causes: []string{"@Observable Ticker.tick"}},
			{View: "ContentView", Module: "D5nfProbe", Updates: 2, TotalMS: 0.02, AvgUS: 8.17, MaxUS: 8.42, Causes: []string{"@StateObject ContentView.legacy"}},
			{View: "LegacyCard", Module: "D5nfProbe", Updates: 1, TotalMS: 0.01, AvgUS: 6.75, MaxUS: 6.75, NoOutput: 1, Causes: []string{"@ObservedObject LegacyCard.model"}},
		},
		Sources: fixtureSources,
	}
)

func TestSummarizeSwiftUIFixture(t *testing.T) {
	tb := fixtureTables(t)
	cases := []struct {
		name string
		w    swiftUIWindow
		want SwiftUIReport
	}{
		{"whole", swiftUIWindow{pid: fixturePID}, wholeFixtureReport},
		{"5000–5090 ms", swiftUIWindow{startMS: 5000, endMS: 5090, pid: fixturePID}, windowedFixtureReport},
		{"other process", swiftUIWindow{pid: fixturePID + 1}, SwiftUIReport{Views: []SwiftUIView{}}},
	}
	for _, c := range cases {
		if got := summarizeSwiftUI(tb, c.w, 0.09, 15); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s:\n got %+v\nwant %+v", c.name, got, c.want)
		}
	}
}

func TestReadSwiftUITablesFixtureCounts(t *testing.T) {
	tb := fixtureTables(t)
	got := []any{tb.Rows, tb.RowsByPID, len(tb.Updates), tb.HasCauses, tb.Unresolved}
	if want := []any{54, map[int]int{fixturePID: 54}, 49, true, 0}; !reflect.DeepEqual(got, want) {
		t.Errorf("rows, by pid, body updates, has causes, unresolved = %v, want %v", got, want)
	}
}

func TestSummarizeSwiftUICapsViewsAndSources(t *testing.T) {
	got := summarizeSwiftUI(fixtureTables(t), swiftUIWindow{pid: fixturePID}, 0.09, 1)
	res := []any{len(got.Views), got.ViewsTotal, got.Views[0].View, len(got.Sources), got.SourcesTotal, got.Sources[0].Source}
	if want := []any{1, 4, "ExpensiveCard", 1, 3, "@Observable Ticker.tick"}; !reflect.DeepEqual(res, want) {
		t.Errorf("topN=1: %v, want %v", res, want)
	}
}

// synthetic builds a one-table export from rows of column→cell XML.
func synthetic(cols []string, rows ...map[string]string) string {
	var b strings.Builder
	b.WriteString(`<?xml version="1.0"?><trace-query-result><node><schema name="s">`)
	for _, c := range cols {
		b.WriteString("<col><mnemonic>" + c + "</mnemonic></col>")
	}
	b.WriteString("</schema>")
	for _, r := range rows {
		b.WriteString("<row>")
		for _, c := range cols {
			if v, ok := r[c]; ok {
				b.WriteString(v)
			} else {
				b.WriteString("<sentinel/>")
			}
		}
		b.WriteString("</row>")
	}
	b.WriteString("</node></trace-query-result>")
	return b.String()
}

func graphCell(label, color string) string {
	return `<typed-array fmt="` + label + `, ` + color + `"><string fmt="` + label + `">` + label + `</string><string fmt="` + color + `">` + color + `</string></typed-array>`
}

var updateCols = []string{"start", "duration", "id", "update-type", "category", "module", "view-name", "cause-graph-node", "downstream-events"}

func syntheticUpdate(module, view, id, durationNS string) map[string]string {
	return map[string]string{
		"start": `<start-time>1000000</start-time>`, "duration": `<duration>` + durationNS + `</duration>`, "id": `<uint32>` + id + `</uint32>`,
		"update-type": `<swiftui-update fmt="View Body Updates"/>`, "category": `<string fmt="Update"/>`, "module": `<string fmt="` + module + `"/>`,
		"view-name": `<string fmt="` + view + `"/>`, "cause-graph-node": graphCell(view+".body", "blue"), "downstream-events": `<cause-set fmt="1 events"/>`,
	}
}

var causeCols = []string{"timestamp", "source-node-event-id", "source-node", "destination-node-event-id", "destination-node"}

func syntheticEdge(source, sourceEvent, dest, destColor, destEvent string) map[string]string {
	return map[string]string{
		"timestamp": `<event-time>1000000</event-time>`, "source-node-event-id": `<uint32>` + sourceEvent + `</uint32>`,
		"source-node": graphCell(source, "blue"), "destination-node-event-id": `<uint32>` + destEvent + `</uint32>`,
		"destination-node": graphCell(dest, destColor),
	}
}

func syntheticTables(t *testing.T, updates, causes string) *swiftUITables {
	t.Helper()
	tb := newSwiftUITables()
	if err := tb.readUpdates(strings.NewReader(updates)); err != nil {
		t.Fatal(err)
	}
	if err := tb.readCauses(strings.NewReader(causes)); err != nil {
		t.Fatal(err)
	}
	return tb
}

// Boundaries the probe recording never hits: updates either side of Apple's
// 500 µs threshold; one body update reached over three identical edges while W
// gets three distinct ones (distinct updates rank W first); an edge whose
// source event xctrace did not record (4294967295), which fan-out ignores; and a
// change that reaches no body, which still counts as a change.
func TestSummarizeSwiftUIBoundaries(t *testing.T) {
	updates := synthetic(updateCols, syntheticUpdate("App", "V", "1", "499999"), syntheticUpdate("App", "V", "2", "500000"), syntheticUpdate("App", "V", "3", "999999"),
		syntheticUpdate("App", "W", "4", "1000"), syntheticUpdate("App", "W", "5", "1000"), syntheticUpdate("App", "W", "6", "1000"))
	causes := synthetic(causeCols,
		syntheticEdge("@State V.s", "10", "V.body", "blue", "1"), syntheticEdge("@State V.s", "10", "V.body", "blue", "1"), syntheticEdge("@State V.s", "10", "V.body", "blue", "1"),
		syntheticEdge("@State V.s", "4294967295", "V.body", "blue", "2"),
		syntheticEdge("@State V.s", "11", "W.body", "blue", "4"), syntheticEdge("@State V.s", "11", "W.body", "blue", "5"), syntheticEdge("@State V.s", "11", "W.body", "blue", "6"),
		syntheticEdge("@State V.s", "12", "Transaction Seed", "gray", "99"))
	want := SwiftUIReport{
		BodyUpdates: 6, AppBodyUpdates: 6, AppBodyMS: 2, ViewsTotal: 2, SourcesTotal: 1,
		Views: []SwiftUIView{
			{View: "V", Module: "App", Updates: 3, TotalMS: 2, AvgUS: 666.67, MaxUS: 1000, Long: 2, Causes: []string{"@State V.s"}},
			{View: "W", Module: "App", Updates: 3, TotalMS: 0, AvgUS: 1, MaxUS: 1, Causes: []string{"@State V.s"}},
		},
		Sources: []SwiftUISource{{Source: "@State V.s", Changes: 3, PerSec: ptr(3), BodyUpdates: 5, BodyMS: 1, FanOut: ptr(1.3), Views: []string{"W", "V"}}},
	}
	if got := summarizeSwiftUI(syntheticTables(t, updates, causes), swiftUIWindow{}, 1, 15); !reflect.DeepEqual(got, want) {
		t.Errorf("boundaries:\n got %+v\nwant %+v", got, want)
	}
}

// A source that changed often but rarely reached a body keeps a fan-out that
// rounds to 0.0 instead of dropping the field.
func TestSummarizeSwiftUIKeepsNearZeroFanOut(t *testing.T) {
	updates := synthetic(updateCols, syntheticUpdate("App", "V", "1", "1000"))
	edges := []map[string]string{syntheticEdge("@State s", "1", "V.body", "blue", "1")}
	for ev := 2; ev <= 30; ev++ {
		edges = append(edges, syntheticEdge("@State s", fmt.Sprint(ev), "Transaction Seed", "gray", "99"))
	}
	got := summarizeSwiftUI(syntheticTables(t, updates, synthetic(causeCols, edges...)), swiftUIWindow{}, 1, 15).Sources
	want := []SwiftUISource{{Source: "@State s", Changes: 30, PerSec: ptr(30), BodyUpdates: 1, BodyMS: 0, FanOut: ptr(0), Views: []string{"V"}}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("sources = %+v, want %+v", got, want)
	}
}

// Two binary images each define a view named V: views stay separate, and the
// source's view list qualifies them. A source whose every event went unrecorded
// reports no rate or fan-out rather than zero.
func TestSummarizeSwiftUINameCollisionAndUnrecordedChanges(t *testing.T) {
	updates := synthetic(updateCols, syntheticUpdate("A", "V", "1", "2000"), syntheticUpdate("B", "V", "2", "1000"))
	causes := synthetic(causeCols, syntheticEdge("@State s", "4294967295", "V.body", "blue", "1"), syntheticEdge("@State s", "4294967295", "V.body", "blue", "2"))
	got := summarizeSwiftUI(syntheticTables(t, updates, causes), swiftUIWindow{}, 1, 15)
	res := []any{len(got.Views), got.Sources}
	want := []any{2, []SwiftUISource{{Source: "@State s", BodyUpdates: 2, BodyMS: 0, Views: []string{"A.V", "B.V"}}}}
	if !reflect.DeepEqual(res, want) {
		t.Errorf("views, sources = %+v, want %+v", res, want)
	}
}

// A downstream-events ref the decoder could not resolve is unknown, so the
// update counts as neither output nor no-output.
func TestReadUpdatesUnresolvedDownstreamIsUnknown(t *testing.T) {
	u := syntheticUpdate("App", "V", "1", "1000")
	u["downstream-events"] = `<cause-set ref="999"/>`
	none := syntheticUpdate("App", "V", "2", "1000")
	none["downstream-events"] = `<sentinel/>`
	tb := syntheticTables(t, synthetic(updateCols, u, none), synthetic(causeCols))
	got := []any{tb.Unresolved, summarizeSwiftUI(tb, swiftUIWindow{}, 1, 15).Views[0].NoOutput}
	if want := []any{1, 1}; !reflect.DeepEqual(got, want) {
		t.Errorf("unresolved, no-output = %v, want %v", got, want)
	}
}

// Attaching to an app whose screen is already built records its updates as
// Other Updates from "[unknown view: created before tracing started?]"
// (measured on a Mac, Xcode 27.3): every such row is counted, whatever its type.
func TestReadUpdatesCountsPreexistingViews(t *testing.T) {
	other := syntheticUpdate("&lt;unknown&gt;", preexistingViewMarker, "1", "1000")
	other["update-type"] = `<swiftui-update fmt="Other Updates"/>`
	body := syntheticUpdate("&lt;unknown&gt;", preexistingViewMarker, "2", "1000")
	tb := syntheticTables(t, synthetic(updateCols, other, body, syntheticUpdate("App", "V", "3", "1000")), synthetic(causeCols))
	if got, want := tb.PreexistingByPID, map[int]int{0: 2}; !reflect.DeepEqual(got, want) {
		t.Errorf("PreexistingByPID = %v, want %v", got, want)
	}
}

func TestSwiftUIEvaluate(t *testing.T) {
	timeout := &TimeoutError{Cmd: "xcrun", Timeout: time.Minute}
	noCauses := fixtureTables(t)
	noCauses.Edges, noCauses.HasCauses = nil, false
	unresolved := fixtureTables(t)
	unresolved.Unresolved = 2
	allPreexisting := newSwiftUITables()
	allPreexisting.Rows, allPreexisting.RowsByPID[fixturePID], allPreexisting.PreexistingByPID[fixturePID] = 3, 3, 3
	somePreexisting := fixtureTables(t)
	somePreexisting.PreexistingByPID[fixturePID], somePreexisting.PreexistingByPID[7] = 5, 4
	otherBodies := newSwiftUITables()
	otherBodies.Rows, otherBodies.RowsByPID[fixturePID], otherBodies.RowsByPID[7] = 4, 3, 1
	otherBodies.PreexistingByPID[fixturePID] = 3
	otherBodies.Updates = []swiftUIUpdate{{PID: 7, App: true}}
	systemOnly := newSwiftUITables()
	systemOnly.Rows, systemOnly.RowsByPID[fixturePID], systemOnly.PreexistingByPID[fixturePID] = 5, 5, 4
	systemOnly.Updates = []swiftUIUpdate{{PID: fixturePID}}
	w := swiftUIWindow{pid: fixturePID}
	partial := func(note string) FamilyStatus {
		return FamilyStatus{Family: "swiftui", Status: statusPartial, Note: note}
	}
	cases := []struct {
		name       string
		in         swiftUIInput
		w          swiftUIWindow
		status     FamilyStatus
		hasSection bool
		notes      []string
	}{
		{"available", swiftUIInput{tables: fixtureTables(t)}, w, FamilyStatus{Family: "swiftui", Status: statusAvailable}, true, nil},
		{"empty table", swiftUIInput{tables: newSwiftUITables()}, w, partial(swiftUIEmptyNote), false, nil},
		{"skipped by compare", swiftUIInput{skipped: true}, w, partial(swiftUISkippedNote), false, nil},
		{"updates export timed out", swiftUIInput{err: timeout}, w,
			partial("export failed, so SwiftUI is not reported (the other families stand): " + timeout.Error() + "; raise --deadline, set XCPROF_EXEC_TIMEOUT (seconds) above the SwiftUI default of 30 s per recorded second (at least 600 s), or under MCP raise AXIOM_XCPROF_TIMEOUT; or record a shorter interaction"), false, nil},
		{"causes export failed", swiftUIInput{tables: noCauses, err: errors.New("boom")}, w,
			partial("swiftui-causes export failed, so sources and causes are not reported: boom"), true, nil},
		{"no causes table", swiftUIInput{tables: noCauses}, w, partial("the trace has no swiftui-causes table, so sources and causes are not reported"), true, nil},
		{"other target process", swiftUIInput{tables: fixtureTables(t)}, swiftUIWindow{pid: 7},
			partial("no SwiftUI rows for the target process (pid 7); the table has rows for pid 39033"), false, nil},
		{"only views created before recording", swiftUIInput{tables: allPreexisting}, w,
			partial(fmt.Sprintf(swiftUIPreexistingNote, 3, 3)), false, nil},
		{"views created before recording, app bodies only in another process", swiftUIInput{tables: otherBodies}, w,
			partial(fmt.Sprintf(swiftUIPreexistingNote, 3, 3)), false, nil},
		{"views created before recording, only system bodies attributed", swiftUIInput{tables: systemOnly}, w,
			partial(fmt.Sprintf(swiftUIPreexistingNote, 4, 5)), false, nil},
		{"unknown target pid, only views created before recording", swiftUIInput{tables: allPreexisting}, swiftUIWindow{},
			partial(fmt.Sprintf(swiftUIPreexistingNote, 3, 3)), false, nil},
		{"unknown target pid counts every process", swiftUIInput{tables: somePreexisting}, swiftUIWindow{}, FamilyStatus{Family: "swiftui", Status: statusAvailable}, true,
			[]string{"9 SwiftUI update(s) of the target came from views created before recording started, which SwiftUI can't attribute to a view, so they are left out; to include a screen, open it after the recording starts"}},
		{"some views created before recording", swiftUIInput{tables: somePreexisting}, w, FamilyStatus{Family: "swiftui", Status: statusAvailable}, true,
			[]string{"5 SwiftUI update(s) of the target came from views created before recording started, which SwiftUI can't attribute to a view, so they are left out; to include a screen, open it after the recording starts"}},
		{"unresolved refs", swiftUIInput{tables: unresolved}, w, FamilyStatus{Family: "swiftui", Status: statusAvailable}, true,
			[]string{"2 SwiftUI cell(s) referred to values xcprof does not keep and read as unknown, so their rows may be left out or counted as neither output nor no-output"}},
	}
	for _, c := range cases {
		status, section, notes := c.in.evaluate(c.w, 0.09, 15)
		if got := []any{status, section != nil, notes}; !reflect.DeepEqual(got, []any{c.status, c.hasSection, c.notes}) {
			t.Errorf("%s: status, section, notes = %+v\nwant %+v", c.name, got, []any{c.status, c.hasSection, c.notes})
		}
	}
}

func TestRenderMarkdownSwiftUISection(t *testing.T) {
	rep := AnalyzeReport{SwiftUI: &SwiftUIReport{
		BodyUpdates: 49, AppBodyMS: 98.32, ViewsTotal: 4, SourcesTotal: 2,
		Views:   wholeFixtureReport.Views[:2],
		Sources: []SwiftUISource{fixtureSources[0], {Source: "@State s", BodyUpdates: 2, BodyMS: 0.5, Views: []string{"A.V"}}},
	}}
	got := markdownSection(renderMarkdown(rep), "## SwiftUI")
	for _, want := range []string{
		"## SwiftUI (49 view body updates; app views 98.32ms)",
		"- top 2 of 4 app views",
		"| ExpensiveCard | D5nfProbe | 3 | 97.63 | 32542.49 | 33583.42 | 3 | 0 | @Observable Ticker.tick |",
		"| @Observable Ticker.tick | 2 | 22.22 | 42 | 67.17 | 21.0 | Row, ExpensiveCard |",
		"| @State s | 0 | — | 2 | 0.50 | — | A.V |",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("SwiftUI section lacks %q:\n%s", want, got)
		}
	}
}

// stubSwiftUIExports serves the fixture tables to analyzeTrace from a TOC that
// declares both SwiftUI tables for target pid tocPID, recording each export.
func stubSwiftUIExports(t *testing.T, tocPID string, fail map[string]error) *[]string {
	t.Helper()
	origTOC, origTable, origStream := exportTOC, exportTable, streamTable
	t.Cleanup(func() { exportTOC, exportTable, streamTable = origTOC, origTable, origStream })
	toc := strings.Replace(string(loadFixture(t, "toc.xml")), "</data>",
		`<table schema="swiftui-updates"/><table schema="swiftui-causes"/></data>`, 1)
	toc = strings.ReplaceAll(toc, `pid="37476"`, `pid="`+tocPID+`"`)
	toc = strings.Replace(toc, `<duration>3.450364</duration>`, `<duration>10.000000</duration>`, 1) // the iPad run
	exportTOC = func(context.Context, string) ([]byte, error) { return []byte(toc), nil }
	exportTable = func(context.Context, string, string) ([]byte, error) { return nil, nil }
	var streamed []string
	streamTable = func(_ context.Context, _, schema string, _ time.Duration, consume func(io.Reader) error) error {
		streamed = append(streamed, schema)
		if err := consume(bytes.NewReader(loadFixture(t, schema+".xml"))); err != nil {
			return err
		}
		return fail[schema]
	}
	return &streamed
}

// analyzeTrace streams both SwiftUI tables and scopes them to the trace's
// target process and the --start-ms/--end-ms window. per_s divides by the
// 90 ms window.
func TestAnalyzeTraceSwiftUIScopesToTargetAndWindow(t *testing.T) {
	streamed := stubSwiftUIExports(t, "39033", nil)
	rep, err := analyzeTrace(context.Background(), "s.trace", analyzeOpts{startMS: 5000, endMS: 5090, swiftui: true})
	if err != nil {
		t.Fatal(err)
	}
	got := []any{*streamed, rep.SwiftUI}
	if want := []any{[]string{cpuProfileSchema, swiftUIUpdatesSchema, swiftUICausesSchema}, &windowedFixtureReport}; !reflect.DeepEqual(got, want) {
		t.Errorf("streamed, section = %+v\nwant %+v", got, want)
	}
}

func TestAnalyzeTraceSwiftUIFailuresKeepTheRest(t *testing.T) {
	cases := []struct {
		name     string
		tocPID   string
		fail     map[string]error
		opts     analyzeOpts
		streamed []string
	}{
		{"target is another process", "7", nil, analyzeOpts{swiftui: true}, []string{cpuProfileSchema, swiftUIUpdatesSchema, swiftUICausesSchema}},
		{"updates export fails", "39033", map[string]error{swiftUIUpdatesSchema: errors.New("boom")}, analyzeOpts{swiftui: true}, []string{cpuProfileSchema, swiftUIUpdatesSchema}},
		{"compare skips SwiftUI", "39033", nil, analyzeOpts{}, []string{cpuProfileSchema}},
	}
	// A causes export that fails after delivering rows keeps none of them: the
	// views are reported, sources and causes are not.
	streamedCauses := stubSwiftUIExports(t, "39033", map[string]error{swiftUICausesSchema: errors.New("boom")})
	rep, err := analyzeTrace(context.Background(), "s.trace", analyzeOpts{swiftui: true})
	if err != nil {
		t.Fatal(err)
	}
	noCauses := []SwiftUIView{}
	for _, v := range wholeFixtureReport.Views {
		v.Causes = nil
		noCauses = append(noCauses, v)
	}
	got := []any{*streamedCauses, supportOf(rep, "swiftui").Status, rep.SwiftUI.Views, rep.SwiftUI.Sources}
	if want := []any{[]string{cpuProfileSchema, swiftUIUpdatesSchema, swiftUICausesSchema}, statusPartial, noCauses, []SwiftUISource(nil)}; !reflect.DeepEqual(got, want) {
		t.Errorf("failed causes export: %+v\nwant %+v", got, want)
	}
	for _, c := range cases {
		streamed := stubSwiftUIExports(t, c.tocPID, c.fail)
		rep, err := analyzeTrace(context.Background(), "s.trace", c.opts)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		got := []any{*streamed, supportOf(rep, "swiftui").Status, rep.SwiftUI, supportOf(rep, "cpu").Status}
		if want := []any{c.streamed, statusPartial, (*SwiftUIReport)(nil), statusAvailable}; !reflect.DeepEqual(got, want) {
			t.Errorf("%s: streamed, swiftui, section, cpu = %+v, want %+v", c.name, got, want)
		}
	}
}

func TestBuildReportWithoutSwiftUITableIsNotPresent(t *testing.T) {
	toc, err := parseTOC(loadFixture(t, "toc.xml"))
	if err != nil {
		t.Fatal(err)
	}
	rep, err := buildReport(buildOpts{trace: "c.trace", toc: toc})
	if err != nil {
		t.Fatal(err)
	}
	if got := []any{supportOf(rep, "swiftui"), rep.SwiftUI}; !reflect.DeepEqual(got, []any{FamilyStatus{Family: "swiftui", Status: statusNotPresent}, (*SwiftUIReport)(nil)}) {
		t.Errorf("no SwiftUI table: %v, want not_present and no section", got)
	}
}

func TestCompareNotesSkippedSwiftUI(t *testing.T) {
	skipped := AnalyzeReport{Support: []FamilyStatus{{Family: "swiftui", Status: statusPartial, Note: swiftUISkippedNote}}}
	rep := diffReports(skipped, skipped, 5)
	want := "SwiftUI tables were not read; compare doesn't diff SwiftUI yet, so run analyze on each trace and compare views and sources"
	if !strings.Contains(strings.Join(rep.Notes, "\n"), want) {
		t.Errorf("compare notes %v lack %q", rep.Notes, want)
	}
}

func TestExportTimeout(t *testing.T) {
	cases := []struct {
		env         string
		recordedSec float64
		want        time.Duration
	}{
		{"", 10, 10 * time.Minute},
		{"", 60, 30 * time.Minute},
		{"90", 60, 90 * time.Second},
		{"abc", 60, 30 * time.Minute},
	}
	for _, c := range cases {
		t.Setenv("XCPROF_EXEC_TIMEOUT", c.env)
		if got := exportTimeout(c.recordedSec); got != c.want {
			t.Errorf("XCPROF_EXEC_TIMEOUT=%q, %vs recorded: %v, want %v", c.env, c.recordedSec, got, c.want)
		}
	}
}

// Under --deadline the SwiftUI exports get what is left minus a margin, so a
// slow export ends as a partial SwiftUI row before an outer caller (the MCP
// server) kills the whole run; with too little left they are not started.
func TestReadSwiftUIFitsTheDeadline(t *testing.T) {
	cases := []struct {
		name     string
		left     time.Duration
		streamed int
		maxWait  time.Duration
		skipped  bool
	}{
		{"room for both exports", time.Minute, 2, time.Minute - exportDeadlineMargin, false},
		{"no room", exportDeadlineMargin - time.Second, 0, 0, true},
	}
	for _, c := range cases {
		streamed := stubSwiftUIExports(t, "39033", nil)
		var waits []time.Duration
		inner := streamTable
		streamTable = func(ctx context.Context, trace, schema string, timeout time.Duration, consume func(io.Reader) error) error {
			waits = append(waits, timeout)
			return inner(ctx, trace, schema, timeout, consume)
		}
		ctx, cancel := context.WithTimeout(context.Background(), c.left)
		toc, err := parseTOC([]byte(strings.Replace(string(loadFixture(t, "toc.xml")), "</data>",
			`<table schema="swiftui-updates"/><table schema="swiftui-causes"/></data>`, 1)))
		if err != nil {
			t.Fatal(err)
		}
		in := readSwiftUI(ctx, "s.trace", toc, true)
		cancel()
		ok := len(*streamed) == c.streamed && errors.Is(in.err, errNoTimeLeft) == c.skipped
		for _, w := range waits {
			ok = ok && w > 0 && w <= c.maxWait
		}
		if !ok {
			t.Errorf("%s: streamed %v with timeouts %v, err %v; want %d exports each ≤ %v, skipped %v", c.name, *streamed, waits, in.err, c.streamed, c.maxWait, c.skipped)
		}
	}
}

// When the updates export uses up the budget, the causes export is skipped and
// the views are still reported.
func TestReadSwiftUISkipsCausesWhenTheDeadlineRunsOut(t *testing.T) {
	stubSwiftUIExports(t, "39033", nil)
	inner := streamTable
	streamTable = func(ctx context.Context, trace, schema string, timeout time.Duration, consume func(io.Reader) error) error {
		err := inner(ctx, trace, schema, timeout, consume)
		time.Sleep(timeout + 100*time.Millisecond)
		return err
	}
	toc, err := parseTOC([]byte(strings.Replace(string(loadFixture(t, "toc.xml")), "</data>",
		`<table schema="swiftui-updates"/><table schema="swiftui-causes"/></data>`, 1)))
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), exportDeadlineMargin+500*time.Millisecond)
	defer cancel()
	in := readSwiftUI(ctx, "s.trace", toc, true)
	if got := []any{in.tables != nil && len(in.tables.Updates) == 49, errors.Is(in.err, errNoTimeLeft), in.tables != nil && in.tables.HasCauses}; !reflect.DeepEqual(got, []any{true, true, false}) {
		t.Errorf("updates kept, causes skipped for time, has causes = %v, want [true true false]", got)
	}
}

func TestParseAnalyzeArgsRejectsNegativeDeadline(t *testing.T) {
	if _, _, code := parseAnalyzeArgs([]string{"--deadline", "-5s", "s.trace"}); code != 2 {
		t.Errorf("negative --deadline: exit %d, want 2", code)
	}
}

func TestParseAnalyzeArgsDeadline(t *testing.T) {
	_, opts, code := parseAnalyzeArgs([]string{"--deadline", "280s", "s.trace"})
	if got := []any{code, opts.deadline, opts.swiftui}; !reflect.DeepEqual(got, []any{0, 280 * time.Second, true}) {
		t.Errorf("code, deadline, swiftui = %v, want 0, 280s, true", got)
	}
}

// Each sample on an update's own thread, inside it, is credited to the
// innermost update's view and, within it, to the sample's leaf-most app frame.
// All updates count, not only long ones: Row's 5 µs updates catch 4 samples.
// The device leaves app frames as raw addresses until symbolicated.
func TestAttributeUpdates(t *testing.T) {
	tb := fixtureTables(t)
	samples := timeProfileSamples(t)
	w := swiftUIWindow{pid: fixturePID}
	rep := summarizeSwiftUI(tb, w, 0.09, 15)
	attributeUpdates(&rep, tb, samples, w, map[string]bool{"D5nfProbe": true}, 3)
	got := map[string][]any{}
	for _, v := range rep.Views {
		got[v.View] = []any{v.HotSamples, v.Hot}
	}
	want := map[string][]any{
		"ExpensiveCard": {333, []SwiftUIHotFrame{
			{Function: "0x1043086a3", Binary: "D5nfProbe", Pct: 77.18},
			{Function: "0x1043086b7", Binary: "D5nfProbe", Pct: 10.81},
			{Function: "0x10430867b", Binary: "D5nfProbe", Pct: 2.1},
		}},
		"Row": {4, []SwiftUIHotFrame{
			{Function: "0x1043083c7", Binary: "D5nfProbe", Pct: 25},
			{Function: "0x10430840b", Binary: "D5nfProbe", Pct: 25},
		}},
		"ContentView": {0, []SwiftUIHotFrame(nil)}, "LegacyCard": {0, []SwiftUIHotFrame(nil)},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("attribution:\n got %+v\nwant %+v", got, want)
	}
}

// Only the target's samples on the update's thread, inside it, count; each is
// credited to its leaf-most app frame alone; a sample with no app frame counts
// toward the total, and toward framework_pct, but credits nothing; the app's
// entry point (main, X.$main(), or, unsymbolicated, the app frame dyld calls)
// is never credited, since every stack descends from it. A sample inside a nested update is the
// inner view's, never both; a sample at an update's first or last nanosecond
// is inside it; pct counts samples, whatever their weight, so 900 and 100
// split 50/50 and a zero-weight sample still counts.
func TestAttributeUpdatesBoundaries(t *testing.T) {
	tb := &swiftUITables{Updates: []swiftUIUpdate{
		{PID: 1, TID: 7, ID: 1, StartNS: 0, DurationNS: 10_000_000, Module: "App", View: "V", App: true},
		{PID: 1, TID: 7, ID: 2, StartNS: 20_000_000, DurationNS: 10_000_000, Module: "App", View: "Outer", App: true},
		{PID: 1, TID: 7, ID: 3, StartNS: 22_000_000, DurationNS: 1_000_000, Module: "App", View: "Inner", App: true},
		{PID: 1, TID: 7, ID: 4, StartNS: 40_000_000, DurationNS: 1_000_000, Module: "App", View: "Zero", App: true},
		{PID: 1, TID: 7, ID: 5, StartNS: 50_000_000, DurationNS: 1_000_000, Module: "App", View: "SameStartInner", App: true},
		{PID: 1, TID: 7, ID: 6, StartNS: 50_000_000, DurationNS: 10_000_000, Module: "App", View: "SameStartOuter", App: true},
	}}
	sys := Frame{Name: "malloc", BinaryName: "libsystem_malloc.dylib", BinaryPath: "/usr/lib/system/libsystem_malloc.dylib"}
	leaf := Frame{Name: "V.body.getter", BinaryName: "App", BinaryPath: "/app/App"}
	caller := Frame{Name: "V.helper", BinaryName: "App", BinaryPath: "/app/App"}
	samples := []Sample{
		{TimeNS: 5_000_000, Weight: 900, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{sys, leaf, caller}},
		{TimeNS: 5_000_000, Weight: 100, IsMainThread: false, PID: 1, TID: 8, Frames: []Frame{caller}},
		{TimeNS: 5_000_000, Weight: 100, IsMainThread: true, PID: 2, TID: 7, Frames: []Frame{caller}},
		{TimeNS: 6_000_000, Weight: 100, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{sys}},
		{TimeNS: 11_000_000, Weight: 100, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{caller}},
		{TimeNS: 22_500_000, Weight: 100, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{caller}},
		{TimeNS: 20_000_000, Weight: 100, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{leaf}},
		{TimeNS: 30_000_000, Weight: 100, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{caller}},
		{TimeNS: 40_500_000, Weight: 0, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{leaf}},
		{TimeNS: 50_500_000, Weight: 100, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{leaf}},
		{TimeNS: 55_000_000, Weight: 100, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{sys, {Name: "main", BinaryName: "App", BinaryPath: "/app/App"}}},
		{TimeNS: 56_000_000, Weight: 100, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{sys, {Name: "static App.$main()", BinaryName: "App", BinaryPath: "/app/App"}}},
		{TimeNS: 57_000_000, Weight: 100, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{caller, {Name: "main", BinaryName: "App", BinaryPath: "/app/App"}}},
		{TimeNS: 58_000_000, Weight: 100, IsMainThread: true, PID: 1, TID: 7, Frames: []Frame{sys, {Name: "0x104300010", BinaryName: "App", BinaryPath: "/app/App"}, {Name: "0x18f18c523", BinaryName: "dyld", BinaryPath: "/usr/lib/dyld"}}},
	}
	w := swiftUIWindow{pid: 1}
	rep := summarizeSwiftUI(tb, w, 1, 15)
	attributeUpdates(&rep, tb, samples, w, map[string]bool{"App": true}, 3)
	got := map[string][]any{}
	for _, v := range rep.Views {
		got[v.View] = []any{v.HotSamples, v.FrameworkPct, v.Hot}
	}
	want := map[string][]any{
		"V":              {2, 50.0, []SwiftUIHotFrame{{Function: "V.body.getter", Binary: "App", Pct: 50}}},
		"Outer":          {2, 0.0, []SwiftUIHotFrame{{Function: "V.body.getter", Binary: "App", Pct: 50}, {Function: "V.helper", Binary: "App", Pct: 50}}},
		"Inner":          {1, 0.0, []SwiftUIHotFrame{{Function: "V.helper", Binary: "App", Pct: 100}}},
		"Zero":           {1, 0.0, []SwiftUIHotFrame{{Function: "V.body.getter", Binary: "App", Pct: 100}}},
		"SameStartInner": {1, 0.0, []SwiftUIHotFrame{{Function: "V.body.getter", Binary: "App", Pct: 100}}},
		"SameStartOuter": {4, 75.0, []SwiftUIHotFrame{{Function: "V.helper", Binary: "App", Pct: 25}}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("hot samples, hot = %+v\nwant %+v", got, want)
	}
}

// One 2 s update with 60K short updates nested inside it, on one thread, and
// 400K samples over 4 s on two threads: the reviewer's worst case (a walk back
// over open spans took 12 s at this size). Expected counts come from plain
// arithmetic on the grid, not from the algorithm under test.
func TestAttributeUpdatesScalesWithNestedUpdates(t *testing.T) {
	const shortEvery, shortLen, sampleEvery, longLen = 33_000, 5_000, 10_000, 2_000_000_000
	tb := &swiftUITables{Updates: []swiftUIUpdate{{PID: 1, TID: 7, ID: 0, StartNS: 0, DurationNS: longLen, Module: "App", View: "Hang", App: true}}}
	for k := 1; k <= 60_000; k++ {
		tb.Updates = append(tb.Updates, swiftUIUpdate{PID: 1, TID: 7, ID: int64(k), StartNS: int64(k) * shortEvery, DurationNS: shortLen, Module: "App", View: "Row", App: true})
	}
	frame := []Frame{{Name: "f", BinaryName: "App", BinaryPath: "/app/App"}}
	samples := make([]Sample, 0, 400_000)
	wantRow, wantHang := 0, 0
	for i := 0; i < 400_000; i++ {
		ts, tid := int64(i)*sampleEvery, int64(7)
		if i%10 == 0 {
			tid = 8
		}
		samples = append(samples, Sample{TimeNS: ts, Weight: 1, PID: 1, TID: tid, IsMainThread: tid == 7, Frames: frame})
		if tid != 7 || ts > longLen {
			continue
		}
		if k := ts / shortEvery; k >= 1 && k <= 60_000 && ts-k*shortEvery <= shortLen {
			wantRow++
		} else {
			wantHang++
		}
	}
	rep := summarizeSwiftUI(tb, swiftUIWindow{pid: 1}, 4, 15)
	start := time.Now()
	attributeUpdates(&rep, tb, samples, swiftUIWindow{pid: 1}, map[string]bool{"App": true}, 3)
	elapsed := time.Since(start)
	got := map[string]int{}
	for _, v := range rep.Views {
		got[v.View] = v.HotSamples
	}
	if got["Hang"] != wantHang || got["Row"] != wantRow || elapsed > time.Second {
		t.Errorf("hang %d (want %d), row %d (want %d), took %s (want < 1s)", got["Hang"], wantHang, got["Row"], wantRow, elapsed)
	}
}

// Updates recorded without a thread id ran on the main thread: main-thread
// samples match them, a background thread's do not.
func TestAttributeUpdatesWithoutThreadIDs(t *testing.T) {
	tb := &swiftUITables{Updates: []swiftUIUpdate{{PID: 1, ID: 1, StartNS: 0, DurationNS: 10, Module: "App", View: "V", App: true}}}
	leaf := []Frame{{Name: "V.body.getter", BinaryName: "App", BinaryPath: "/app/App"}}
	samples := []Sample{
		{TimeNS: 5, Weight: 1, PID: 1, TID: 9, IsMainThread: true, Frames: leaf},
		{TimeNS: 5, Weight: 1, PID: 1, TID: 10, IsMainThread: false, Frames: leaf},
	}
	rep := summarizeSwiftUI(tb, swiftUIWindow{pid: 1}, 1, 15)
	attributeUpdates(&rep, tb, samples, swiftUIWindow{pid: 1}, map[string]bool{"App": true}, 3)
	if got := rep.Views[0].HotSamples; got != 1 {
		t.Errorf("hot samples %d, want 1 (the main thread's only)", got)
	}
}
