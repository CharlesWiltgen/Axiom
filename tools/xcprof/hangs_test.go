package main

import (
	"bytes"
	"context"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// The potential-hangs fixtures are real exports from Xcode 27.3 beta 2 (27C5035i);
// Xcode 27.2 (27B52) exports byte-identical XML for the same trace. The target is
// a throwaway AppKit app that busy-waits its main thread for 2.0 s, then 0.6 s.
var (
	fixtureSevere = Hang{StartMS: 1805, DurationMS: 2000, Type: "Severe Hang", Thread: "Main Thread (0x447d670)", Process: "hangapp", PID: 6272,
		startNS: 1805290541, durationNS: 2000043292}
	fixturePlain = Hang{StartMS: 4955, DurationMS: 600, Type: "Hang", Thread: "Main Thread (0x447d670)", Process: "hangapp", PID: 6272,
		startNS: 4955323583, durationNS: 600020417}
	fixtureHangs = []Hang{fixtureSevere, fixturePlain}
)

// syntheticHang builds a hang of the given type, starting and lasting whole ms.
func syntheticHang(typ string, startMS, durationMS int64) Hang {
	return Hang{StartMS: startMS, DurationMS: durationMS, Type: typ, startNS: startMS * 1_000_000, durationNS: durationMS * 1_000_000}
}

// tocWithHangs is the anonymized toc.xml fixture plus a declared potential-hangs
// table, which is all buildReport reads from a TOC to decide the hangs family.
func tocWithHangs(t *testing.T) *TOC {
	t.Helper()
	raw := strings.Replace(string(loadFixture(t, "toc.xml")), "</data>", `<table schema="potential-hangs"/></data>`, 1)
	toc, err := parseTOC([]byte(raw))
	if err != nil {
		t.Fatalf("parseTOC: %v", err)
	}
	return toc
}

func supportOf(rep AnalyzeReport, family string) FamilyStatus {
	for _, f := range rep.Support {
		if f.Family == family {
			return f
		}
	}
	return FamilyStatus{}
}

// markdownSection returns one "## " section of a rendered report, heading included.
func markdownSection(md, heading string) string {
	i := strings.Index(md, heading)
	if i < 0 {
		return ""
	}
	rest := md[i:]
	if j := strings.Index(rest[1:], "\n## "); j >= 0 {
		return rest[:j+1]
	}
	return rest
}

func TestParseHangs(t *testing.T) {
	cases := []struct {
		fixture string
		want    []Hang
	}{
		{"potential-hangs.xml", fixtureHangs},
		{"potential-hangs-empty.xml", []Hang{}},
	}
	for _, c := range cases {
		got, err := parseHangs(loadFixture(t, c.fixture))
		if err != nil {
			t.Fatalf("parseHangs(%s): %v", c.fixture, err)
		}
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("parseHangs(%s) = %+v, want %+v", c.fixture, got, c.want)
		}
	}
}

func TestSummarizeHangsWindow(t *testing.T) {
	// The severe hang spans 1805.29–3805.33 ms and the plain one 4955.32–5555.34 ms.
	// The window is inclusive at whole-ms granularity, like scopeByTime's samples.
	cases := []struct {
		name           string
		startMS, endMS int64
		topN           int
		want           HangsReport
	}{
		{"whole trace, longest first", 0, 0, 10,
			HangsReport{Count: 2, Severe: 1, TotalMS: 2600, LongestMS: 2000, TopByDuration: []Hang{fixtureSevere, fixturePlain}}},
		{"topN caps the list, not the counts", 0, 0, 1,
			HangsReport{Count: 2, Severe: 1, TotalMS: 2600, LongestMS: 2000, TopByDuration: []Hang{fixtureSevere}}},
		{"window starting in the severe hang's last millisecond keeps it", 3805, 4000, 10,
			HangsReport{Count: 1, Severe: 1, TotalMS: 2000, LongestMS: 2000, TopByDuration: []Hang{fixtureSevere}}},
		{"window ending in the plain hang's first millisecond keeps it", 4000, 4955, 10,
			HangsReport{Count: 1, TotalMS: 600, LongestMS: 600, TopByDuration: []Hang{fixturePlain}}},
		{"window between the hangs", 3806, 4954, 10,
			HangsReport{TopByDuration: []Hang{}}},
		{"open-ended window from the second hang", 5000, 0, 10,
			HangsReport{Count: 1, TotalMS: 600, LongestMS: 600, TopByDuration: []Hang{fixturePlain}}},
	}
	for _, c := range cases {
		got := summarizeHangs([]Hang{fixturePlain, fixtureSevere}, c.startMS, c.endMS, c.topN)
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: summarizeHangs = %+v, want %+v", c.name, got, c.want)
		}
	}
}

func TestSummarizeHangsTypes(t *testing.T) {
	// Xcode's hang-type engineering type: Potential Interaction Delay, Brief
	// Unresponsiveness and Microhang are below the hang threshold; Hang, Severe
	// Hang and Critical Hang are hangs, the last two severe.
	critical := syntheticHang("Critical Hang", 100, 3000)
	severe := syntheticHang("Severe Hang", 5000, 1500)
	hang := syntheticHang("Hang", 8000, 400)
	in := []Hang{
		hang, critical, severe,
		syntheticHang("Microhang", 9000, 1150),
		syntheticHang("Brief Unresponsiveness", 11500, 1120),
		syntheticHang("Potential Interaction Delay", 13800, 1080),
	}
	want := HangsReport{Count: 3, Severe: 2, TotalMS: 4900, LongestMS: 3000, TopByDuration: []Hang{critical, severe, hang}, ShorterEvents: 3}
	if got := summarizeHangs(in, 0, 0, 10); !reflect.DeepEqual(got, want) {
		t.Errorf("summarizeHangs = %+v, want %+v", got, want)
	}
}

func TestBuildReportHangs(t *testing.T) {
	cases := []struct {
		name    string
		fixture string
		want    HangsReport
	}{
		{"hangs recorded", "potential-hangs.xml",
			HangsReport{Count: 2, Severe: 1, TotalMS: 2600, LongestMS: 2000, TopByDuration: fixtureHangs}},
		{"Hangs instrument ran, found none", "potential-hangs-empty.xml",
			HangsReport{TopByDuration: []Hang{}}},
	}
	for _, c := range cases {
		rep, err := buildReport(buildOpts{trace: "cpu.trace", toc: tocWithHangs(t), families: map[string][]byte{
			cpuProfileSchema:     loadFixture(t, "cpu-profile.xml"),
			potentialHangsSchema: loadFixture(t, c.fixture),
		}, hangMS: 250})
		if err != nil {
			t.Fatalf("%s: buildReport: %v", c.name, err)
		}
		if rep.Hangs == nil || !reflect.DeepEqual(*rep.Hangs, c.want) {
			t.Errorf("%s: rep.Hangs = %+v, want %+v", c.name, rep.Hangs, c.want)
		}
		if got := supportOf(rep, "hangs"); got != (FamilyStatus{Family: "hangs", Status: statusAvailable}) {
			t.Errorf("%s: hangs support = %+v, want available", c.name, got)
		}
	}
}

func TestBuildReportHangsTableNotExported(t *testing.T) {
	// The TOC declares potential-hangs but its export came back empty: the
	// analysis still succeeds, and hangs reads partial rather than measured.
	rep, err := buildReport(buildOpts{trace: "cpu.trace", toc: tocWithHangs(t), families: cpuFamily(t), hangMS: 250})
	if err != nil {
		t.Fatalf("buildReport: %v", err)
	}
	if rep.Hangs != nil {
		t.Errorf("rep.Hangs = %+v, want nil when the table wasn't exported", rep.Hangs)
	}
	want := FamilyStatus{Family: "hangs", Status: statusPartial, Note: "potential-hangs table present but its export was empty"}
	if got := supportOf(rep, "hangs"); got != want {
		t.Errorf("hangs support = %+v, want %+v", got, want)
	}
}

func TestBuildReportWithoutHangsTable(t *testing.T) {
	rep, err := buildReport(buildOpts{trace: "cpu.trace", toc: mustTOC(t, "toc.xml"), families: cpuFamily(t), hangMS: 250})
	if err != nil {
		t.Fatalf("buildReport: %v", err)
	}
	if rep.Hangs != nil {
		t.Errorf("rep.Hangs = %+v, want nil when the trace has no potential-hangs table", rep.Hangs)
	}
	if got := supportOf(rep, "hangs").Status; got != statusNotPresent {
		t.Errorf("hangs support = %q, want not_present", got)
	}
}

func TestHangNotes(t *testing.T) {
	cases := []struct {
		name     string
		toc      func(*testing.T) *TOC
		families func(*testing.T) map[string][]byte
		want     []string
	}{
		{"hangs and cpu", tocWithHangs, func(t *testing.T) map[string][]byte {
			return map[string][]byte{cpuProfileSchema: loadFixture(t, "cpu-profile.xml"), potentialHangsSchema: loadFixture(t, "potential-hangs.xml")}
		}, []string{noteHangsMeasured}},
		{"hangs only", tocWithHangs, func(t *testing.T) map[string][]byte {
			return map[string][]byte{potentialHangsSchema: loadFixture(t, "potential-hangs.xml")}
		}, nil},
		{"cpu only", func(t *testing.T) *TOC { return mustTOC(t, "toc.xml") }, cpuFamily, []string{noteStallsApproximate}},
	}
	for _, c := range cases {
		rep, err := buildReport(buildOpts{trace: "t.trace", toc: c.toc(t), families: c.families(t), hangMS: 250})
		if err != nil {
			t.Fatalf("%s: buildReport: %v", c.name, err)
		}
		var got []string
		for _, n := range rep.Notes {
			if n == noteHangsMeasured || n == noteStallsApproximate {
				got = append(got, n)
			}
		}
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: hang notes = %q, want %q", c.name, got, c.want)
		}
	}
}

func TestRenderMarkdownShorterEvents(t *testing.T) {
	rep := AnalyzeReport{Hangs: &HangsReport{TopByDuration: []Hang{}, ShorterEvents: 3}}
	want := "## Hangs (0, 0 severe)\n- none recorded by the Hangs instrument\n- plus 3 shorter event(s) (microhangs or briefer), not counted above\n"
	if got := markdownSection(renderMarkdown(rep), "## Hangs"); got != want {
		t.Errorf("Hangs section =\n%s\nwant\n%s", got, want)
	}
}

func TestRenderMarkdownHangsSection(t *testing.T) {
	cases := []struct {
		name           string
		fixture        string
		startMS, endMS int64
		want           string
	}{
		{"hangs", "potential-hangs.xml", 0, 0, "## Hangs (2, 1 severe)\n" +
			"- total: 2600ms · longest: 2000ms\n" +
			"| start | duration | type | process | thread |\n|---|---|---|---|---|\n" +
			"| 1805ms | 2000ms | Severe Hang | hangapp (6272) | Main Thread (0x447d670) |\n" +
			"| 4955ms | 600ms | Hang | hangapp (6272) | Main Thread (0x447d670) |\n"},
		{"none recorded", "potential-hangs-empty.xml", 0, 0, "## Hangs (0, 0 severe)\n- none recorded by the Hangs instrument\n"},
		{"none in a scoped window", "potential-hangs.xml", 3806, 4954, "## Hangs (0, 0 severe)\n- none in the analyzed window\n"},
	}
	for _, c := range cases {
		rep, err := buildReport(buildOpts{trace: "cpu.trace", toc: tocWithHangs(t), families: map[string][]byte{
			cpuProfileSchema:     loadFixture(t, "cpu-profile.xml"),
			potentialHangsSchema: loadFixture(t, c.fixture),
		}, startMS: c.startMS, endMS: c.endMS, hangMS: 250})
		if err != nil {
			t.Fatalf("%s: buildReport: %v", c.name, err)
		}
		md := renderMarkdown(rep)
		if got := markdownSection(md, "## Hangs"); got != c.want {
			t.Errorf("%s: Hangs section =\n%s\nwant\n%s", c.name, got, c.want)
		}
		hangsAt, mainAt := strings.Index(md, "## Hangs"), strings.Index(md, "## Main thread")
		if mainAt >= 0 && hangsAt > mainAt {
			t.Errorf("%s: Hangs section should precede the approximate Main thread section", c.name)
		}
	}
}

// Older Xcodes used hang-type values the current list does not have.
func TestSummarizeHangsClassifiesUnknownTypesByDuration(t *testing.T) {
	long, hang := syntheticHang("Legacy", 0, 3000), syntheticHang("Legacy", 5000, 501)
	atFloor := syntheticHang("Legacy", 9000, 500)
	atFloor.durationNS += 400_000 // 500.4 ms rounds to 500 but is above the floor
	in := []Hang{long, hang, syntheticHang("Legacy", 9000, 500)}
	want := HangsReport{Count: 2, TotalMS: 3501, LongestMS: 3000, TopByDuration: []Hang{long, hang}, ShorterEvents: 1}
	if got := summarizeHangs(in, 0, 0, 10); !reflect.DeepEqual(got, want) {
		t.Errorf("summarizeHangs = %+v, want %+v", got, want)
	}
	if got := summarizeHangs([]Hang{atFloor}, 0, 0, 10); got.Count != 1 {
		t.Errorf("a 500.4 ms unknown hang: count %d, want 1", got.Count)
	}
}

func TestSummarizeHangsHugeWindow(t *testing.T) {
	got := summarizeHangs([]Hang{fixturePlain, fixtureSevere}, 1000, math.MaxInt64, 10)
	if got.Count != 2 {
		t.Errorf("Count = %d, want 2", got.Count)
	}
	if got := summarizeHangs([]Hang{fixturePlain, fixtureSevere}, math.MaxInt64, 0, 10); got.Count != 0 {
		t.Errorf("Count = %d for a window after the trace, want 0", got.Count)
	}
}

func TestParseHangsRequiresItsColumns(t *testing.T) {
	data := mustReadTestdata(t, "potential-hangs.xml")
	for _, column := range []string{"start", "duration", "hang-type"} {
		renamed := bytes.Replace(data, []byte("<mnemonic>"+column+"</mnemonic>"), []byte("<mnemonic>renamed</mnemonic>"), 1)
		if _, err := parseHangs(renamed); err == nil || !strings.Contains(err.Error(), column) {
			t.Errorf("without %s: err = %v, want one naming the column", column, err)
		}
	}
}

func mustReadTestdata(t *testing.T, name string) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestAnalyzeTraceExportsHangs(t *testing.T) {
	origTOC, origTable := exportTOC, exportTable
	t.Cleanup(func() { exportTOC, exportTable = origTOC, origTable })
	toc := bytes.Replace(mustReadTestdata(t, "toc.xml"), []byte(`schema="cpu-profile"`), []byte(`schema="potential-hangs"`), 1)
	exportTOC = func(context.Context, string) ([]byte, error) { return toc, nil }
	var paths []string
	exportTable = func(_ context.Context, _ string, xpath string) ([]byte, error) {
		paths = append(paths, xpath)
		return mustReadTestdata(t, "potential-hangs.xml"), nil
	}
	rep, err := analyzeTrace(context.Background(), "app.trace", analyzeOpts{})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{`/trace-toc/run[@number="1"]/data/table[@schema="potential-hangs"]`}
	if !reflect.DeepEqual(paths, want) || rep.Hangs == nil || rep.Hangs.Count != 2 {
		t.Errorf("exported %v with hangs %+v, want %v and 2 hangs", paths, rep.Hangs, want)
	}
}
