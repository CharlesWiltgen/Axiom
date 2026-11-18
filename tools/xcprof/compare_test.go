package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

// hf builds a HotFrame with the cycle-share + approximate-ms fields compare
// reads. Raw cycle counts/samples are irrelevant to the diff (it works on the
// normalized %/ms the analyze pipeline already computed), so they stay zero.
func hf(binary, name string, inclPct, selfPct, inclMS, selfMS float64, system bool) HotFrame {
	return HotFrame{
		Binary: binary, Name: name, System: system,
		InclusivePct: inclPct, SelfPct: selfPct,
		InclusiveMS: inclMS, SelfMS: selfMS,
	}
}

// report wraps a set of hot frames in a minimal AnalyzeReport for diffing.
func report(trace string, frames ...HotFrame) AnalyzeReport {
	return AnalyzeReport{
		Summary:    Summary{Trace: trace, DurationSec: 10},
		CPUSamples: 100,
		HotFrames:  frames,
	}
}

const thresh = 5.0

// findDelta returns the delta for a (binary,name) in a list, or false.
func findDelta(list []FrameDelta, binary, name string) (FrameDelta, bool) {
	for _, d := range list {
		if d.Binary == binary && d.Name == name {
			return d, true
		}
	}
	return FrameDelta{}, false
}

func TestDiffReportsDetectsRegression(t *testing.T) {
	base := report("base.trace", hf("MyApp", "render()", 10, 8, 1000, 800, false))
	cur := report("cur.trace", hf("MyApp", "render()", 30, 25, 3000, 2500, false))
	rep := diffReports(base, cur, thresh)

	if !rep.Regressed {
		t.Fatal("expected regressed=true for a +20pp inclusive shift")
	}
	d, ok := findDelta(rep.Regressions, "MyApp", "render()")
	if !ok {
		t.Fatal("render() missing from regressions")
	}
	if d.InclPctDelta != 20 {
		t.Errorf("incl_pct_delta = %.2f, want 20", d.InclPctDelta)
	}
	if d.Kind != "changed" {
		t.Errorf("kind = %q, want changed", d.Kind)
	}
	if d.BaselineInclPct != 10 || d.CurrentInclPct != 30 {
		t.Errorf("baseline/current incl = %.1f/%.1f, want 10/30", d.BaselineInclPct, d.CurrentInclPct)
	}
	// severity = |20| × max(1000,3000)ms = 60000
	if d.Severity != 60000 {
		t.Errorf("severity = %.1f, want 60000 (|20| × 3000ms)", d.Severity)
	}
}

func TestDiffReportsDetectsImprovement(t *testing.T) {
	base := report("base.trace", hf("MyApp", "decode()", 30, 28, 3000, 2800, false))
	cur := report("cur.trace", hf("MyApp", "decode()", 10, 8, 1000, 800, false))
	rep := diffReports(base, cur, thresh)

	if rep.Regressed {
		t.Error("a pure improvement must not set regressed")
	}
	if len(rep.Regressions) != 0 {
		t.Errorf("expected no regressions, got %d", len(rep.Regressions))
	}
	d, ok := findDelta(rep.Improvements, "MyApp", "decode()")
	if !ok {
		t.Fatal("decode() missing from improvements")
	}
	if d.InclPctDelta != -20 {
		t.Errorf("incl_pct_delta = %.2f, want -20", d.InclPctDelta)
	}
}

func TestDiffReportsBelowThresholdIgnored(t *testing.T) {
	// A +3pp shift is below the 5pp threshold — neither a regression nor an
	// improvement; it falls in the noise band and is dropped from both lists.
	base := report("base.trace", hf("MyApp", "tick()", 10, 9, 1000, 900, false))
	cur := report("cur.trace", hf("MyApp", "tick()", 13, 12, 1300, 1200, false))
	rep := diffReports(base, cur, thresh)

	if rep.Regressed {
		t.Error("3pp < 5pp threshold must not regress")
	}
	if len(rep.Regressions) != 0 || len(rep.Improvements) != 0 {
		t.Errorf("sub-threshold change leaked into a list: reg=%d imp=%d", len(rep.Regressions), len(rep.Improvements))
	}
}

func TestDiffReportsNewAndGoneFrames(t *testing.T) {
	base := report("base.trace", hf("MyApp", "gone()", 12, 12, 1200, 1200, false))
	cur := report("cur.trace", hf("MyApp", "new()", 15, 15, 1500, 1500, false))
	rep := diffReports(base, cur, thresh)

	newD, ok := findDelta(rep.Regressions, "MyApp", "new()")
	if !ok {
		t.Fatal("new() (current only) should be a regression")
	}
	if newD.Kind != "new" || newD.BaselineInclPct != 0 || newD.CurrentInclPct != 15 {
		t.Errorf("new() delta = %+v, want kind=new baseline=0 current=15", newD)
	}
	goneD, ok := findDelta(rep.Improvements, "MyApp", "gone()")
	if !ok {
		t.Fatal("gone() (baseline only) should be an improvement")
	}
	if goneD.Kind != "gone" || goneD.CurrentInclPct != 0 || goneD.InclPctDelta != -12 {
		t.Errorf("gone() delta = %+v, want kind=gone current=0 delta=-12", goneD)
	}
}

func TestDiffReportsSeverityOrdering(t *testing.T) {
	// Two regressions, same +10pp delta but different absolute ms — the one
	// representing more wall-time must rank first (severity = pct × ms).
	base := report("base.trace",
		hf("MyApp", "small()", 5, 5, 50, 50, false),
		hf("MyApp", "big()", 5, 5, 5000, 5000, false),
	)
	cur := report("cur.trace",
		hf("MyApp", "small()", 15, 15, 150, 150, false),
		hf("MyApp", "big()", 15, 15, 15000, 15000, false),
	)
	rep := diffReports(base, cur, thresh)
	if len(rep.Regressions) != 2 {
		t.Fatalf("expected 2 regressions, got %d", len(rep.Regressions))
	}
	if rep.Regressions[0].Name != "big()" {
		t.Errorf("regressions[0] = %q, want big() (higher severity ranks first)", rep.Regressions[0].Name)
	}
}

func TestDiffReportsSkipsRawAddressFrames(t *testing.T) {
	// Raw-address frames (0x…) don't match across builds (ASLR), so matching them
	// is meaningless — they must be excluded from both lists and counted in a note.
	base := report("base.trace", hf("MyApp", "0x1024044f0", 10, 10, 1000, 1000, false))
	cur := report("cur.trace", hf("MyApp", "0x1099bc230", 40, 40, 4000, 4000, false))
	rep := diffReports(base, cur, thresh)

	if len(rep.Regressions) != 0 || len(rep.Improvements) != 0 {
		t.Errorf("raw-address frames must not produce deltas: reg=%d imp=%d", len(rep.Regressions), len(rep.Improvements))
	}
	if rep.Regressed {
		t.Error("raw-address-only diff must not regress")
	}
	joined := strings.Join(rep.Notes, " ")
	if !strings.Contains(joined, "unsymbolicated") {
		t.Errorf("expected a note about excluded unsymbolicated frames, got %v", rep.Notes)
	}
}

func TestDiffReportsTruncationDisclosed(t *testing.T) {
	// More regressions than the display cap: the list truncates to compareTopN
	// but regressed stays true AND a note discloses the full count, so a capped
	// list never reads as "that's all of them."
	var baseFrames, curFrames []HotFrame
	for i := 0; i < compareTopN+5; i++ {
		name := fmt.Sprintf("f%02d", i)
		baseFrames = append(baseFrames, hf("MyApp", name, 1, 1, 100, 100, false))
		curFrames = append(curFrames, hf("MyApp", name, 20, 20, 2000, 2000, false))
	}
	rep := diffReports(report("base.trace", baseFrames...), report("cur.trace", curFrames...), thresh)
	if len(rep.Regressions) != compareTopN {
		t.Errorf("regressions = %d, want %d (capped)", len(rep.Regressions), compareTopN)
	}
	if !rep.Regressed {
		t.Error("regressed must stay true even when the list is capped")
	}
	// The TRUE total is carried structurally, not just buried in a note, so the
	// verdict and JSON consumers never read the capped length as the real count.
	if rep.RegressionCount != compareTopN+5 {
		t.Errorf("regression_count = %d, want %d (the full pre-cap total)", rep.RegressionCount, compareTopN+5)
	}
	// The markdown verdict must report the full count, not the capped array length.
	md := renderCompareMarkdown(rep)
	if !strings.Contains(md, fmt.Sprintf("%d regression(s)", compareTopN+5)) {
		t.Errorf("verdict should report the full count %d; markdown:\n%s", compareTopN+5, md)
	}
	if !strings.Contains(md, "more (showing top") {
		t.Error("truncated table should mark the elided rows")
	}
}

func TestDiffReportsNetworkDelta(t *testing.T) {
	base := report("base.trace")
	base.Network = &NetworkReport{TotalRxBytes: 1000, TotalTxBytes: 200}
	cur := report("cur.trace")
	cur.Network = &NetworkReport{TotalRxBytes: 5000, TotalTxBytes: 200}
	rep := diffReports(base, cur, thresh)

	if rep.Network == nil {
		t.Fatal("expected a network delta")
	}
	if rep.Network.RxBytesDelta != 4000 {
		t.Errorf("rx delta = %d, want 4000", rep.Network.RxBytesDelta)
	}
	if rep.Network.TxBytesDelta != 0 {
		t.Errorf("tx delta = %d, want 0", rep.Network.TxBytesDelta)
	}
}

func TestDiffReportsOneSidedNetworkOmitted(t *testing.T) {
	// Only the current trace recorded the network instrument. A byte delta would
	// conflate "measured nothing" with "didn't measure", so no delta is emitted;
	// a note flags it instead (the honesty contract).
	base := report("base.trace")
	cur := report("cur.trace")
	cur.Network = &NetworkReport{TotalRxBytes: 5000, TotalTxBytes: 200}
	rep := diffReports(base, cur, thresh)

	if rep.Network != nil {
		t.Errorf("expected no network delta when only one trace measured network, got %+v", rep.Network)
	}
	if !strings.Contains(strings.Join(rep.Notes, " "), "only the current trace") {
		t.Errorf("expected a note that network was recorded in only one trace, got %v", rep.Notes)
	}
}

func TestDiffReportsCarriesSides(t *testing.T) {
	base := report("base.trace", hf("MyApp", "f()", 10, 10, 100, 100, false))
	cur := report("cur.trace", hf("MyApp", "f()", 10, 10, 100, 100, false))
	rep := diffReports(base, cur, thresh)
	if rep.Baseline.Trace != "base.trace" || rep.Current.Trace != "cur.trace" {
		t.Errorf("sides = %q/%q, want base.trace/cur.trace", rep.Baseline.Trace, rep.Current.Trace)
	}
	if rep.ThresholdPct != thresh {
		t.Errorf("threshold = %.1f, want %.1f", rep.ThresholdPct, thresh)
	}
}

func TestDiffReportsSystemFrameMarked(t *testing.T) {
	base := report("base.trace", hf("UIKitCore", "layout", 10, 10, 1000, 1000, true))
	cur := report("cur.trace", hf("UIKitCore", "layout", 25, 25, 2500, 2500, true))
	rep := diffReports(base, cur, thresh)
	d, ok := findDelta(rep.Regressions, "UIKitCore", "layout")
	if !ok {
		t.Fatal("system-frame regression should still be reported")
	}
	if !d.System {
		t.Error("system flag must be carried through to the delta")
	}
}

// --- arg parsing ---

func TestParseCompareArgsTwoTraces(t *testing.T) {
	base, cur, opts, code := parseCompareArgs([]string{"a.trace", "b.trace"})
	if code != 0 || base != "a.trace" || cur != "b.trace" {
		t.Fatalf("got base=%q cur=%q code=%d", base, cur, code)
	}
	if opts.thresholdPct != 5.0 {
		t.Errorf("default threshold = %.1f, want 5.0", opts.thresholdPct)
	}
}

func TestParseCompareArgsFlagsAfterTraces(t *testing.T) {
	base, cur, opts, code := parseCompareArgs([]string{"a.trace", "b.trace", "--fail-on-regression", "--threshold-pct", "3"})
	if code != 0 || base != "a.trace" || cur != "b.trace" {
		t.Fatalf("got base=%q cur=%q code=%d", base, cur, code)
	}
	if !opts.failOnRegression {
		t.Error("--fail-on-regression not parsed")
	}
	if opts.thresholdPct != 3 {
		t.Errorf("threshold = %.1f, want 3", opts.thresholdPct)
	}
}

func TestParseCompareArgsFlagsBeforeTraces(t *testing.T) {
	base, cur, opts, code := parseCompareArgs([]string{"--human", "a.trace", "b.trace"})
	if code != 0 || base != "a.trace" || cur != "b.trace" || !opts.human {
		t.Fatalf("got base=%q cur=%q human=%v code=%d", base, cur, opts.human, code)
	}
}

// compare is the only subcommand with two positionals, so it needs its own
// guard for a flag landing *between* them (axiom-v9in) — the hallmark
// interspersed case the generic helper test can't pin to this subcommand.
func TestParseCompareArgsFlagBetweenTraces(t *testing.T) {
	base, cur, opts, code := parseCompareArgs([]string{"a.trace", "--human", "b.trace"})
	if code != 0 || base != "a.trace" || cur != "b.trace" || !opts.human {
		t.Fatalf("got base=%q cur=%q human=%v code=%d", base, cur, opts.human, code)
	}
}

func TestParseCompareArgsMissingTrace(t *testing.T) {
	if _, _, _, code := parseCompareArgs([]string{"a.trace"}); code != 2 {
		t.Errorf("one trace should be a usage error (2), got %d", code)
	}
	if _, _, _, code := parseCompareArgs([]string{}); code != 2 {
		t.Errorf("no traces should be a usage error (2), got %d", code)
	}
}

func TestParseCompareArgsTooManyTraces(t *testing.T) {
	if _, _, _, code := parseCompareArgs([]string{"a.trace", "b.trace", "c.trace"}); code != 2 {
		t.Errorf("three traces should be a usage error (2), got %d", code)
	}
}

func TestParseCompareArgsRejectsNonPositiveThreshold(t *testing.T) {
	// 0 would flag every unchanged frame (delta 0 >= 0) as a regression; a
	// negative value flips improvements into regressions. Both must be rejected.
	for _, v := range []string{"0", "-5"} {
		if _, _, _, code := parseCompareArgs([]string{"a.trace", "b.trace", "--threshold-pct", v}); code != 2 {
			t.Errorf("--threshold-pct %s should be a usage error (2), got %d", v, code)
		}
	}
}

// --- exit-code / rendering glue ---

func TestCompareExitCodeRegressionGate(t *testing.T) {
	reg := CompareReport{Regressed: true}
	clean := CompareReport{Regressed: false}
	if got := compareExitCode(reg, true); got != 3 {
		t.Errorf("regressed + --fail-on-regression → %d, want 3", got)
	}
	if got := compareExitCode(reg, false); got != 0 {
		t.Errorf("regressed without the flag → %d, want 0", got)
	}
	if got := compareExitCode(clean, true); got != 0 {
		t.Errorf("clean + --fail-on-regression → %d, want 0", got)
	}
}

func TestWriteCompareBothEmitsMarkdownThenJSON(t *testing.T) {
	base := report("base.trace", hf("MyApp", "render()", 10, 8, 1000, 800, false))
	cur := report("cur.trace", hf("MyApp", "render()", 30, 25, 3000, 2500, false))
	rep := diffReports(base, cur, thresh)

	var buf bytes.Buffer
	if code := writeCompare(&buf, rep, false, true); code != 0 {
		t.Fatalf("writeCompare(both) returned %d, want 0", code)
	}
	out := buf.String()
	mdIdx := strings.Index(out, "# xcprof compare")
	jsonIdx := strings.Index(out, `{"tool":"xcprof"`)
	if mdIdx < 0 || jsonIdx < 0 {
		t.Fatalf("expected both markdown and JSON, got:\n%s", out)
	}
	if mdIdx > jsonIdx {
		t.Error("--both must emit markdown before JSON")
	}
	// The final line must be a self-contained, parseable JSON object.
	trimmed := strings.TrimSpace(out)
	jsonLine := trimmed[strings.LastIndex(trimmed, "\n")+1:]
	var decoded CompareReport
	if err := json.Unmarshal([]byte(jsonLine), &decoded); err != nil {
		t.Fatalf("final line is not valid JSON: %v\nline=%s", err, jsonLine)
	}
	if !decoded.Regressed {
		t.Error("decoded JSON should carry regressed=true")
	}
}

func TestRenderCompareMarkdownSections(t *testing.T) {
	base := report("base.trace", hf("MyApp", "render()", 10, 8, 1000, 800, false))
	cur := report("cur.trace", hf("MyApp", "render()", 30, 25, 3000, 2500, false))
	md := renderCompareMarkdown(diffReports(base, cur, thresh))
	for _, want := range []string{"# xcprof compare", "## Regressions", "render()"} {
		if !strings.Contains(md, want) {
			t.Errorf("markdown missing %q", want)
		}
	}
}

func TestDiffReportsHangsDelta(t *testing.T) {
	baseHangs := &HangsReport{Count: 1, Severe: 0, TotalMS: 400, LongestMS: 400, TopByDuration: []Hang{}}
	curHangs := &HangsReport{Count: 3, Severe: 1, TotalMS: 2900, LongestMS: 2000, TopByDuration: []Hang{}}
	cases := []struct {
		name      string
		base, cur *HangsReport
		want      *HangsDelta
		wantNote  string
	}{
		{"both measured", baseHangs, curHangs, &HangsDelta{
			BaselineCount: 1, CurrentCount: 3, CountDelta: 2,
			BaselineSevere: 0, CurrentSevere: 1, SevereDelta: 1,
			BaselineTotalMS: 400, CurrentTotalMS: 2900, TotalMSDelta: 2500,
			BaselineLongestMS: 400, CurrentLongestMS: 2000, LongestMSDelta: 1600,
			Regressed: true,
		}, ""},
		{"only current measured", nil, curHangs, nil,
			"hangs were recorded in only the current trace; hang deltas omitted (can't compare measured against unmeasured)"},
		{"only baseline measured", baseHangs, nil, nil,
			"hangs were recorded in only the baseline trace; hang deltas omitted (can't compare measured against unmeasured)"},
		{"neither measured", nil, nil, nil, ""},
	}
	for _, c := range cases {
		base, cur := report("base.trace"), report("cur.trace")
		base.Hangs, cur.Hangs = c.base, c.cur
		rep := diffReports(base, cur, thresh)
		if !reflect.DeepEqual(rep.Hangs, c.want) {
			t.Errorf("%s: Hangs = %+v, want %+v", c.name, rep.Hangs, c.want)
		}
		var hangNotes []string
		for _, n := range rep.Notes {
			if strings.HasPrefix(n, "hangs were recorded") {
				hangNotes = append(hangNotes, n)
			}
		}
		var wantNotes []string
		if c.wantNote != "" {
			wantNotes = []string{c.wantNote}
		}
		if !reflect.DeepEqual(hangNotes, wantNotes) {
			t.Errorf("%s: hang notes = %q, want %q", c.name, hangNotes, wantNotes)
		}
	}
}

func TestRenderCompareMarkdownHangs(t *testing.T) {
	rep := CompareReport{Hangs: &HangsDelta{
		BaselineCount: 1, CurrentCount: 3, CountDelta: 2,
		BaselineSevere: 0, CurrentSevere: 1, SevereDelta: 1,
		BaselineTotalMS: 400, CurrentTotalMS: 2900, TotalMSDelta: 2500,
		BaselineLongestMS: 400, CurrentLongestMS: 2000, LongestMSDelta: 1600,
	}}
	want := "## Hangs\n- hangs: 1 → 3 (+2) · severe: 0 → 1 (+1)\n- total: 400ms → 2900ms (+2500ms) · longest: 400ms → 2000ms (+1600ms)\n"
	if got := markdownSection(renderCompareMarkdown(rep), "## Hangs"); got != want {
		t.Errorf("Hangs section =\n%s\nwant\n%s", got, want)
	}
}

func TestHangsRegressionGatesCompare(t *testing.T) {
	h := func(count, severe int, totalMS, longestMS int64) *HangsReport {
		return &HangsReport{Count: count, Severe: severe, TotalMS: totalMS, LongestMS: longestMS, TopByDuration: []Hang{}}
	}
	cases := []struct {
		name      string
		base, cur *HangsReport
		regressed bool
	}{
		{"a new hang", h(1, 0, 400, 400), h(2, 0, 800, 400), true},
		{"a hang turned severe", h(1, 0, 600, 600), h(1, 1, 1500, 1500), true},
		{"fewer hangs", h(3, 1, 2900, 2000), h(1, 0, 400, 400), false},
		{"same hangs, longer", h(1, 0, 400, 400), h(1, 0, 900, 900), false},
		{"fewer hangs but one more severe", h(3, 0, 1200, 400), h(1, 1, 1500, 1500), true},
		{"only the current trace measured hangs", nil, h(3, 1, 2900, 2000), false},
	}
	for _, c := range cases {
		base, cur := report("base.trace"), report("cur.trace")
		base.Hangs, cur.Hangs = c.base, c.cur
		rep := diffReports(base, cur, thresh)
		if rep.Regressed != c.regressed {
			t.Errorf("%s: Regressed = %v, want %v", c.name, rep.Regressed, c.regressed)
		}
		wantCode := 0
		if c.regressed {
			wantCode = 3
		}
		if got := compareExitCode(rep, true); got != wantCode {
			t.Errorf("%s: exit code with --fail-on-regression = %d, want %d", c.name, got, wantCode)
		}
	}
}

func TestCompareVerdict(t *testing.T) {
	hangsUp := &HangsDelta{BaselineCount: 1, CurrentCount: 3, CountDelta: 2, CurrentSevere: 1, SevereDelta: 1, Regressed: true}
	hangsSame := &HangsDelta{BaselineCount: 1, CurrentCount: 1}
	cases := []struct {
		name string
		rep  CompareReport
		want string
	}{
		{"nothing", CompareReport{ThresholdPct: 5}, "**Verdict:** no regression (threshold 5.0pp inclusive CPU share)\n"},
		{"cpu only", CompareReport{ThresholdPct: 5, Regressed: true, RegressionCount: 2},
			"**Verdict:** 2 regression(s) (threshold 5.0pp inclusive CPU share)\n"},
		{"hangs only", CompareReport{ThresholdPct: 5, Regressed: true, Hangs: hangsUp},
			"**Verdict:** hangs regressed (1 → 3, severe 0 → 1); no CPU regression (threshold 5.0pp inclusive CPU share)\n"},
		{"both", CompareReport{ThresholdPct: 5, Regressed: true, RegressionCount: 2, Hangs: hangsUp},
			"**Verdict:** hangs regressed (1 → 3, severe 0 → 1); 2 CPU regression(s) (threshold 5.0pp inclusive CPU share)\n"},
		{"hangs unchanged", CompareReport{ThresholdPct: 5, Hangs: hangsSame}, "**Verdict:** no regression (threshold 5.0pp inclusive CPU share)\n"},
	}
	for _, c := range cases {
		md := renderCompareMarkdown(c.rep)
		i := strings.Index(md, "**Verdict:**")
		if i < 0 {
			t.Fatalf("%s: no verdict line in\n%s", c.name, md)
		}
		got := md[i : i+strings.Index(md[i:], "\n")+1]
		if got != c.want {
			t.Errorf("%s: verdict = %q, want %q", c.name, got, c.want)
		}
	}
}

func TestRegressedCombinesCPUAndHangs(t *testing.T) {
	more := &HangsReport{Count: 2, Severe: 1, TotalMS: 2600, LongestMS: 2000, TopByDuration: []Hang{}}
	fewer := &HangsReport{TopByDuration: []Hang{}}
	cpuUp := []HotFrame{hf("MyApp", "f()", 10, 10, 100, 100, false)}
	cpuUpCur := []HotFrame{hf("MyApp", "f()", 40, 40, 400, 400, false)}
	cpuDownCur := []HotFrame{hf("MyApp", "f()", 2, 2, 20, 20, false)}
	cases := []struct {
		name                         string
		baseHangs, curHangs          *HangsReport
		curFrames                    []HotFrame
		wantRegressed, wantHangsRegr bool
		wantRegressionCount          int
	}{
		{"CPU regressed, hangs fell", more, fewer, cpuUpCur, true, false, 1},
		{"hangs regressed, CPU improved", fewer, more, cpuDownCur, true, true, 0},
	}
	for _, c := range cases {
		base := report("base.trace", cpuUp...)
		cur := report("cur.trace", c.curFrames...)
		base.Hangs, cur.Hangs = c.baseHangs, c.curHangs
		rep := diffReports(base, cur, thresh)
		got := []any{rep.Regressed, rep.Hangs.Regressed, rep.RegressionCount, compareExitCode(rep, true)}
		want := []any{c.wantRegressed, c.wantHangsRegr, c.wantRegressionCount, 3}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%s: [regressed, hangs.regressed, regression_count, exit] = %v, want %v", c.name, got, want)
		}
	}
}
