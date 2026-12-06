package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestPresetInstruments(t *testing.T) {
	cases := []struct {
		preset string
		want   []string
		ok     bool
	}{
		{"cpu", []string{"CPU Profiler", "Hangs"}, true},
		{"network", []string{"CPU Profiler", "Hangs", "Network Connections"}, true},
		{"memory", []string{"Allocations", "Leaks"}, true},
		{"energy", []string{"Power Profiler"}, true},
		{"full", []string{"CPU Profiler", "Hangs", "Allocations", "Leaks", "Network Connections"}, true},
		{"full-ios", []string{"CPU Profiler", "Hangs", "Allocations", "Leaks", "Network Connections", "Power Profiler"}, true},
		{"bogus", nil, false},
	}
	for _, c := range cases {
		got, ok := presetInstruments(c.preset)
		if ok != c.ok {
			t.Errorf("presetInstruments(%q) ok = %v, want %v", c.preset, ok, c.ok)
			continue
		}
		if ok && !equalStrings(got, c.want) {
			t.Errorf("presetInstruments(%q) = %v, want %v", c.preset, got, c.want)
		}
	}
}

// TestPresetFamiliesMatchAnalyzer pins the preset → analyze-family contract:
// every preset declares the families it should produce, and every declared
// family is a real one in analyze.go. Guards against drift when Phase 2d wires
// up memory/network/energy parsing.
func TestPresetFamiliesMatchAnalyzer(t *testing.T) {
	known := make(map[string]bool, len(families))
	for _, f := range families {
		known[f.name] = true
	}
	for _, p := range presetNames {
		fams, ok := presetFamilies[p]
		if !ok || len(fams) == 0 {
			t.Errorf("preset %q has no declared families in presetFamilies", p)
			continue
		}
		for _, fam := range fams {
			if !known[fam] {
				t.Errorf("preset %q declares family %q, which is not in analyze.go families", p, fam)
			}
		}
	}
	// Every preset that exists must be declared, so a newly-added preset can't
	// silently skip the contract.
	for name := range presets {
		if _, ok := presetFamilies[name]; !ok {
			t.Errorf("preset %q exists but is missing from presetFamilies", name)
		}
	}
}

// effectiveTimeLimit is the S-3 ceiling: every recording is bounded, and a
// requested limit may never exceed --max-duration.
func TestEffectiveTimeLimit(t *testing.T) {
	cases := []struct {
		name      string
		timeLimit string
		maxDur    string
		want      string
		wantErr   bool
	}{
		{"defaults to the 60s ceiling when unbounded", "", "", "60s", false},
		{"unset request adopts an explicit ceiling", "", "30s", "30s", false},
		{"request under the ceiling is kept", "10s", "60s", "10s", false},
		{"request equal to the ceiling is kept", "60s", "60s", "60s", false},
		{"request over the ceiling is refused", "90s", "60s", "", true},
		{"compound request normalizes to whole seconds", "1m30s", "5m", "90s", false},
		{"sub-second request keeps millisecond unit", "1500ms", "2s", "1500ms", false},
		{"zero request is refused", "0s", "60s", "", true},
		{"unparseable request is refused", "soon", "60s", "", true},
		{"unparseable ceiling is refused", "5s", "lots", "", true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, err := effectiveTimeLimit(c.timeLimit, c.maxDur)
			if (err != nil) != c.wantErr {
				t.Fatalf("effectiveTimeLimit(%q,%q) err = %v, wantErr %v", c.timeLimit, c.maxDur, err, c.wantErr)
			}
			if !c.wantErr && got != c.want {
				t.Errorf("effectiveTimeLimit(%q,%q) = %q, want %q", c.timeLimit, c.maxDur, got, c.want)
			}
		})
	}
}

func TestPathWithin(t *testing.T) {
	cases := []struct {
		root, target string
		want         bool
	}{
		{"/a/b", "/a/b/c.trace", true},
		{"/a/b", "/a/b", true},
		{"/a/b", "/a/c.trace", false},
		{"/a/b", "/a/bc/d.trace", false}, // sibling-prefix trap, not containment
		{"/a/b", "/a/b/../x.trace", false},
	}
	for _, c := range cases {
		if got := pathWithin(c.root, filepath.Clean(c.target)); got != c.want {
			t.Errorf("pathWithin(%q,%q) = %v, want %v", c.root, c.target, got, c.want)
		}
	}
}

// resolveTraceOutput enforces the XCPROF_TRACE_ROOT sandbox and produces a
// concrete, reportable .trace path.
func TestResolveTraceOutput(t *testing.T) {
	const root = "/sandbox"
	const cwd = "/sandbox/work"
	const now = 1700000000

	t.Run("empty output lands a generated name in the root", func(t *testing.T) {
		got, err := resolveTraceOutput("", cwd, root, "cpu", now, false)
		if err != nil {
			t.Fatal(err)
		}
		want := "/sandbox/xcprof-cpu-1700000000.trace"
		if got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	})

	t.Run("non-.trace path is treated as a directory", func(t *testing.T) {
		got, err := resolveTraceOutput("/sandbox/out", cwd, root, "cpu", now, false)
		if err != nil {
			t.Fatal(err)
		}
		want := "/sandbox/out/xcprof-cpu-1700000000.trace"
		if got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	})

	t.Run("explicit .trace file inside the sandbox is honored", func(t *testing.T) {
		got, err := resolveTraceOutput("run.trace", cwd, root, "cpu", now, false)
		if err != nil {
			t.Fatal(err)
		}
		if got != "/sandbox/work/run.trace" {
			t.Errorf("got %q, want /sandbox/work/run.trace", got)
		}
	})

	t.Run("path outside the sandbox is refused without the gate", func(t *testing.T) {
		if _, err := resolveTraceOutput("/tmp/evil.trace", cwd, root, "cpu", now, false); err == nil {
			t.Error("expected refusal for an out-of-sandbox output path")
		}
	})

	t.Run("the external gate permits an outside path", func(t *testing.T) {
		got, err := resolveTraceOutput("/tmp/ok.trace", cwd, root, "cpu", now, true)
		if err != nil || got != "/tmp/ok.trace" {
			t.Errorf("gate should allow external path: got %q err %v", got, err)
		}
	})

	// A symlink planted inside the sandbox must not smuggle the output out:
	// containment is checked against symlink-resolved paths, not just text.
	t.Run("a symlink escaping the sandbox is refused", func(t *testing.T) {
		realRoot := t.TempDir()
		outside := t.TempDir()
		link := filepath.Join(realRoot, "escape")
		if err := os.Symlink(outside, link); err != nil {
			t.Skipf("symlink unsupported: %v", err)
		}
		if _, err := resolveTraceOutput(filepath.Join(link, "evil.trace"), realRoot, realRoot, "cpu", now, false); err == nil {
			t.Error("output through an escaping symlink should be refused")
		}
		// The same path is allowed once the external gate is set.
		if _, err := resolveTraceOutput(filepath.Join(link, "evil.trace"), realRoot, realRoot, "cpu", now, true); err != nil {
			t.Errorf("external gate should permit the escaping path: %v", err)
		}
	})
}

func TestResolveInstrumentationPrecedence(t *testing.T) {
	t.Run("default is the cpu preset", func(t *testing.T) {
		tmpl, insts, used, err := resolveInstrumentation(recordOpts{})
		if err != nil || tmpl != "" || used != "cpu" || !equalStrings(insts, []string{"CPU Profiler", "Hangs"}) {
			t.Errorf("got tmpl=%q insts=%v used=%q err=%v", tmpl, insts, used, err)
		}
	})
	t.Run("explicit template wins and reports no preset", func(t *testing.T) {
		tmpl, insts, used, err := resolveInstrumentation(recordOpts{template: "System Trace"})
		if err != nil || tmpl != "System Trace" || used != "" || len(insts) != 0 {
			t.Errorf("got tmpl=%q insts=%v used=%q err=%v", tmpl, insts, used, err)
		}
	})
	t.Run("explicit instruments win and report no preset", func(t *testing.T) {
		tmpl, insts, used, err := resolveInstrumentation(recordOpts{instruments: []string{"Leaks"}})
		if err != nil || tmpl != "" || used != "" || !equalStrings(insts, []string{"Leaks"}) {
			t.Errorf("got tmpl=%q insts=%v used=%q err=%v", tmpl, insts, used, err)
		}
	})
	t.Run("combining sources is a conflict", func(t *testing.T) {
		if _, _, _, err := resolveInstrumentation(recordOpts{preset: "cpu", template: "Leaks"}); err == nil {
			t.Error("expected conflict when both --preset and --template are set")
		}
	})
	t.Run("unknown preset is refused", func(t *testing.T) {
		if _, _, _, err := resolveInstrumentation(recordOpts{preset: "bogus"}); err == nil {
			t.Error("expected error for unknown preset")
		}
	})
}

func TestValidateTargets(t *testing.T) {
	cases := []struct {
		name    string
		opts    recordOpts
		wantErr bool
	}{
		{"no target is an error", recordOpts{}, true},
		{"attach alone is fine", recordOpts{attach: "MyApp"}, false},
		{"two targets is an error", recordOpts{attach: "MyApp", allProcesses: true, allowAllProcesses: true}, true},
		{"launch is refused without the gate", recordOpts{launchCmd: []string{"/bin/echo"}}, true},
		{"launch is allowed with the gate", recordOpts{launchCmd: []string{"/bin/echo"}, allowLaunch: true}, false},
		{"all-processes is refused without the gate", recordOpts{allProcesses: true}, true},
		{"all-processes is allowed with the gate", recordOpts{allProcesses: true, allowAllProcesses: true}, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if err := validateTargets(c.opts); (err != nil) != c.wantErr {
				t.Errorf("validateTargets(%+v) err = %v, wantErr %v", c.opts, err, c.wantErr)
			}
		})
	}
}

func TestBuildRecordArgv(t *testing.T) {
	t.Run("instruments, time-limit, output, and launch placed last", func(t *testing.T) {
		argv := buildRecordArgv(recordSpec{
			instruments: []string{"CPU Profiler", "Leaks"},
			output:      "/s/out.trace",
			timeLimit:   "30s",
			launchCmd:   []string{"/usr/bin/python3", "-c", "pass"},
			noPrompt:    true,
		})
		want := []string{
			"xctrace", "record",
			"--instrument", "CPU Profiler",
			"--instrument", "Leaks",
			"--output", "/s/out.trace",
			"--time-limit", "30s",
			"--no-prompt",
			"--launch", "--", "/usr/bin/python3", "-c", "pass",
		}
		if !equalStrings(argv, want) {
			t.Errorf("argv mismatch:\n got %v\nwant %v", argv, want)
		}
	})

	t.Run("template form with attach target", func(t *testing.T) {
		argv := buildRecordArgv(recordSpec{template: "CPU Profiler", timeLimit: "60s", attach: "1234"})
		want := []string{"xctrace", "record", "--template", "CPU Profiler", "--time-limit", "60s", "--attach", "1234"}
		if !equalStrings(argv, want) {
			t.Errorf("argv mismatch:\n got %v\nwant %v", argv, want)
		}
	})

	t.Run("launch must be the final tokens", func(t *testing.T) {
		argv := buildRecordArgv(recordSpec{instruments: []string{"CPU Profiler"}, launchCmd: []string{"app", "--flag"}})
		last := argv[len(argv)-4:]
		if !equalStrings(last, []string{"--launch", "--", "app", "--flag"}) {
			t.Errorf("launch tokens must be last, got tail %v", last)
		}
	})
}

func TestParseRecordArgsLaunchSplit(t *testing.T) {
	opts, code := parseRecordArgs([]string{"--allow-launch", "--time-limit", "5s", "--", "/usr/bin/python3", "-c", "x=1"})
	if code != 0 {
		t.Fatalf("parse code = %d, want 0", code)
	}
	if !opts.allowLaunch || opts.timeLimit != "5s" {
		t.Errorf("flags not parsed: %+v", opts)
	}
	if !equalStrings(opts.launchCmd, []string{"/usr/bin/python3", "-c", "x=1"}) {
		t.Errorf("launchCmd = %v", opts.launchCmd)
	}
}

func TestParseRecordArgsRepeatedInstrument(t *testing.T) {
	opts, code := parseRecordArgs([]string{"--instrument", "Allocations", "--instrument", "Leaks", "--attach", "MyApp"})
	if code != 0 {
		t.Fatalf("parse code = %d", code)
	}
	if !equalStrings(opts.instruments, []string{"Allocations", "Leaks"}) {
		t.Errorf("instruments = %v", opts.instruments)
	}
}

func TestParseRecordArgsStrayPositional(t *testing.T) {
	// A bare positional (no `--`) is ambiguous with a launch target; reject it
	// so the user is forced to use `-- <cmd>` for launches.
	if _, code := parseRecordArgs([]string{"--attach", "MyApp", "junk"}); code != 2 {
		t.Errorf("expected usage error (2) for a stray positional, got %d", code)
	}
}

// A dry run must describe the exact command without spawning xctrace.
func TestRunRecordDryRun(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp", "--dry-run", "--json"})
	if code != 0 {
		t.Fatalf("dry-run exit = %d, want 0; output: %s", code, buf.String())
	}
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatalf("dry-run output is not valid JSON: %v\n%s", err, buf.String())
	}
	if !rep.DryRun || !rep.OK {
		t.Errorf("dry-run flags wrong: %+v", rep)
	}
	if rep.Preset != "cpu" || rep.Target != "attach:MyApp" || rep.TargetMode != "attach" || rep.TimeLimit != "60s" {
		t.Errorf("report fields wrong: %+v", rep)
	}
	if len(rep.Command) == 0 || rep.Command[0] != "xcrun" {
		t.Errorf("command should be reported and start with xcrun: %v", rep.Command)
	}
}

func TestRunRecordRefusesLaunchWithoutGate(t *testing.T) {
	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--dry-run", "--", "/usr/bin/python3"})
	if code != 2 {
		t.Errorf("launch without --allow-launch should fail (2), got %d", code)
	}
}

// outputPathFromArgv pulls the --output value out of a built xctrace argv so a
// fake recorder can create the trace bundle the real xctrace would.
func outputPathFromArgv(argv []string) string {
	for i, a := range argv {
		if a == "--output" && i+1 < len(argv) {
			return argv[i+1]
		}
	}
	return ""
}

// A launched recording terminated at the time limit makes xctrace exit non-zero
// while still saving the trace. runRecord must treat the saved bundle as
// success, not the exit code.
func TestRunRecordTraceSavedDespiteNonZeroExit(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	orig := runRecordCmd
	t.Cleanup(func() { runRecordCmd = orig })
	runRecordCmd = func(_ context.Context, _ time.Duration, argv []string) (ExecResult, error) {
		out := outputPathFromArgv(argv)
		if out == "" {
			t.Fatalf("no --output in argv: %v", argv)
		}
		if err := os.MkdirAll(out, 0o755); err != nil { // simulate the saved .trace bundle
			t.Fatal(err)
		}
		return ExecResult{}, fmt.Errorf("xcrun: exit status 54: ") // xctrace's killed-child status
	}
	stubExportableTOC(t) // the saved bundle is finalized; the post-record probe finds tables

	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--allow-launch", "--time-limit", "1s", "--", "/usr/bin/true"})
	if code != 0 {
		t.Fatalf("exit = %d, want 0 (trace was saved despite non-zero xctrace exit); output: %s", code, buf.String())
	}
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatalf("invalid JSON: %v\n%s", err, buf.String())
	}
	if !rep.OK {
		t.Errorf("ok should be true when the trace bundle exists: %+v", rep)
	}
	if len(rep.Notes) == 0 {
		t.Errorf("a saved-despite-non-zero-exit note should be attached: %+v", rep)
	}
}

// A timeout-killed recording that still left a (possibly partial) bundle is
// reported as ok, but with an explicit "may be incomplete" note — not silently
// passed off as a clean capture.
func TestRunRecordTimeoutFlagsIncompleteTrace(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	orig := runRecordCmd
	t.Cleanup(func() { runRecordCmd = orig })
	runRecordCmd = func(_ context.Context, timeout time.Duration, argv []string) (ExecResult, error) {
		out := outputPathFromArgv(argv)
		if err := os.MkdirAll(out, 0o755); err != nil {
			t.Fatal(err)
		}
		return ExecResult{}, &TimeoutError{Cmd: "xcrun", Timeout: timeout}
	}
	stubExportableTOC(t)

	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp"})
	if code != 0 {
		t.Fatalf("exit = %d, want 0 (bundle exists); output: %s", code, buf.String())
	}
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatalf("invalid JSON: %v\n%s", err, buf.String())
	}
	if !rep.OK {
		t.Errorf("ok should be true when a bundle exists: %+v", rep)
	}
	joined := strings.Join(rep.Notes, " ")
	if !strings.Contains(joined, "incomplete") {
		t.Errorf("a timeout should attach an incomplete-trace note, got notes %v", rep.Notes)
	}
}

// When xctrace fails AND writes no trace, that is a real failure.
func TestRunRecordNoTraceIsFailure(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	orig := runRecordCmd
	t.Cleanup(func() { runRecordCmd = orig })
	runRecordCmd = func(_ context.Context, _ time.Duration, _ []string) (ExecResult, error) {
		return ExecResult{Stderr: []byte("device not found")}, fmt.Errorf("xcrun: exit status 1")
	}

	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "Ghost"})
	if code != 2 {
		t.Fatalf("exit = %d, want 2 (no trace produced)", code)
	}
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatalf("invalid JSON: %v\n%s", err, buf.String())
	}
	if rep.OK || len(rep.Problems) == 0 {
		t.Errorf("a no-trace run must report failure with problems: %+v", rep)
	}
}

// Recording onto an existing trace is refused up front, so a stale bundle can
// never be mistaken for a fresh success.
func TestRunRecordRefusesExistingTrace(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XCPROF_TRACE_ROOT", root)
	existing := filepath.Join(root, "taken.trace")
	if err := os.MkdirAll(existing, 0o755); err != nil {
		t.Fatal(err)
	}
	orig := runRecordCmd
	t.Cleanup(func() { runRecordCmd = orig })
	called := false
	runRecordCmd = func(context.Context, time.Duration, []string) (ExecResult, error) {
		called = true
		return ExecResult{}, nil
	}

	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp", "--output", "taken.trace"})
	if code != 2 {
		t.Errorf("recording onto an existing trace should fail (2), got %d", code)
	}
	if called {
		t.Error("xctrace must not be invoked when the output trace already exists")
	}
}

// stubExportableTOC makes the post-record export-toc probe succeed, so a test
// that only exercises the recording path doesn't shell out to real xcrun.
func stubExportableTOC(t *testing.T) {
	t.Helper()
	orig := exportTOC
	t.Cleanup(func() { exportTOC = orig })
	exportTOC = func(context.Context, string) ([]byte, error) {
		return []byte("<trace-toc></trace-toc>"), nil
	}
}

// A bundle that saved but can't be exported (interrupted/unfinalized, or
// memory/energy-only) stays ok:true — it opens in Instruments — but record must
// flag it so a bare ok:true never implies a trace `xcprof analyze` can read.
func TestRunRecordFlagsUnfinalizedTrace(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	origCmd := runRecordCmd
	t.Cleanup(func() { runRecordCmd = origCmd })
	runRecordCmd = func(_ context.Context, _ time.Duration, argv []string) (ExecResult, error) {
		if err := os.MkdirAll(outputPathFromArgv(argv), 0o755); err != nil { // bundle exists...
			t.Fatal(err)
		}
		return ExecResult{}, nil // ...and xctrace exited cleanly
	}
	origTOC := exportTOC
	t.Cleanup(func() { exportTOC = origTOC })
	exportTOC = func(context.Context, string) ([]byte, error) {
		return nil, fmt.Errorf("xcrun: exit status 10: Export failed: Document Missing Template Error")
	}

	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp"})
	if code != 0 {
		t.Fatalf("exit = %d, want 0 (the bundle was written); output: %s", code, buf.String())
	}
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatalf("invalid JSON: %v\n%s", err, buf.String())
	}
	if !rep.OK {
		t.Errorf("ok should stay true — the trace was saved and opens in Instruments: %+v", rep)
	}
	if joined := strings.Join(rep.Notes, " "); !strings.Contains(joined, "no xctrace-exportable tables") {
		t.Errorf("an unfinalized trace must be flagged in notes, got notes %v", rep.Notes)
	}
}

// The probe must not cry wolf: a finalized, exportable trace gets no such note.
func TestRunRecordExportableTraceHasNoUnfinalizedNote(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	origCmd := runRecordCmd
	t.Cleanup(func() { runRecordCmd = origCmd })
	runRecordCmd = func(_ context.Context, _ time.Duration, argv []string) (ExecResult, error) {
		if err := os.MkdirAll(outputPathFromArgv(argv), 0o755); err != nil {
			t.Fatal(err)
		}
		return ExecResult{}, nil
	}
	stubExportableTOC(t)

	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp"})
	if code != 0 {
		t.Fatalf("exit = %d, want 0; output: %s", code, buf.String())
	}
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatalf("invalid JSON: %v\n%s", err, buf.String())
	}
	if joined := strings.Join(rep.Notes, " "); strings.Contains(joined, "exportable tables") {
		t.Errorf("a finalized, exportable trace must not be flagged, got notes %v", rep.Notes)
	}
}

func equalStrings(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// kernelTracingStdout is xctrace's output for the iOS-simulator failure seen with
// CPU Profiler + Hangs on Xcode 27.3 beta 2 (27C5035i): it still saves a trace.
const kernelTracingStdout = "Run issues were detected (trace is still ready to be viewed):\n* [Error] This device does not support kernel tracing.\n"

func TestRetryInstrumentsWithoutHangs(t *testing.T) {
	failed := ExecResult{Stdout: []byte(kernelTracingStdout)}
	exit := errors.New("xcrun: exit status 2: ")
	cases := []struct {
		name        string
		preset      string
		instruments []string
		res         ExecResult
		err         error
		want        []string
		wantRetry   bool
	}{
		{"preset with Hangs hits the kernel-tracing error", "cpu", []string{"CPU Profiler", "Hangs"}, failed, exit, []string{"CPU Profiler"}, true},
		{"error text on stderr counts too", "network", []string{"CPU Profiler", "Hangs", "Network Connections"},
			ExecResult{Stderr: failed.Stdout}, exit, []string{"CPU Profiler", "Network Connections"}, true},
		{"explicit --instrument is honored", "", []string{"CPU Profiler", "Hangs"}, failed, exit, nil, false},
		{"preset without Hangs", "memory", []string{"Allocations", "Leaks"}, failed, exit, nil, false},
		{"other failure", "cpu", []string{"CPU Profiler", "Hangs"}, ExecResult{Stdout: []byte("Recording failed")}, exit, nil, false},
		{"a successful recording is kept", "cpu", []string{"CPU Profiler", "Hangs"}, failed, nil, nil, false},
	}
	for _, c := range cases {
		got, retry := retryInstrumentsWithoutHangs(c.preset, c.instruments, c.res, c.err)
		if retry != c.wantRetry || !equalStrings(got, c.want) {
			t.Errorf("%s: = %v, %v; want %v, %v", c.name, got, retry, c.want, c.wantRetry)
		}
	}
}

// When the preset's CPU Profiler + Hangs recording fails with the kernel-tracing
// error and left a trace xctrace can't read, record re-records once without Hangs.
func TestRunRecordRetriesWithoutHangs(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	orig := runRecordCmd
	t.Cleanup(func() { runRecordCmd = orig })
	var calls [][]string
	runRecordCmd = func(_ context.Context, _ time.Duration, argv []string) (ExecResult, error) {
		calls = append(calls, argv)
		out := outputPathFromArgv(argv)
		if err := os.MkdirAll(out, 0o755); err != nil {
			t.Fatal(err)
		}
		if strings.Contains(strings.Join(argv, " "), "--instrument Hangs") {
			return ExecResult{Stdout: []byte(kernelTracingStdout)}, fmt.Errorf("xcrun: exit status 2: ")
		}
		return ExecResult{}, nil
	}
	stubExportableTOC(t)
	exportable := exportTOC
	exportTOC = func(ctx context.Context, trace string) ([]byte, error) {
		if strings.Contains(trace, ".first-") {
			return nil, errors.New(xctraceMissingTemplate)
		}
		return exportable(ctx, trace)
	}

	var buf bytes.Buffer
	if code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp", "--time-limit", "1s"}); code != 0 {
		t.Fatalf("exit = %d, want 0; output: %s", code, buf.String())
	}
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatalf("invalid JSON: %v\n%s", err, buf.String())
	}
	if len(calls) != 2 {
		t.Fatalf("xctrace ran %d times, want 2: %v", len(calls), calls)
	}
	want := RecordReport{OK: true, Instruments: []string{"CPU Profiler"}, Notes: []string{retriedWithoutHangsNote(false, "")}}
	got := RecordReport{OK: rep.OK, Instruments: rep.Instruments, Notes: rep.Notes}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("report = %+v, want %+v", got, want)
	}
	if strings.Join(rep.Command, " ") != "xcrun "+strings.Join(calls[1], " ") {
		t.Errorf("reported command %v is not the retried argv %v", rep.Command, calls[1])
	}
}

// stubRetryRecording drives runRecord's preset recording: the first run writes a bundle
// and fails with the kernel-tracing error, the second is up to the caller. A bundle
// exports only if it holds a file named "…-ok".
func stubRetryRecording(t *testing.T, first string, second func(ctx context.Context, out string) (ExecResult, error)) *int {
	t.Helper()
	orig, origTOC := runRecordCmd, exportTOC
	t.Cleanup(func() { runRecordCmd, exportTOC = orig, origTOC })
	exportTOC = func(_ context.Context, trace string) ([]byte, error) {
		if ok, _ := filepath.Glob(filepath.Join(trace, "*-ok")); len(ok) > 0 {
			return []byte("<trace-toc></trace-toc>"), nil
		}
		return nil, errors.New(xctraceMissingTemplate)
	}
	calls := 0
	runRecordCmd = func(ctx context.Context, _ time.Duration, argv []string) (ExecResult, error) {
		calls++
		out := outputPathFromArgv(argv)
		if calls == 2 {
			return second(ctx, out)
		}
		if first != "" {
			writeBundle(t, out, first)
		}
		return ExecResult{Stdout: []byte(kernelTracingStdout)}, errors.New("xcrun: exit status 2: ")
	}
	return &calls
}

func writeBundle(t *testing.T, out, file string) {
	t.Helper()
	if err := os.MkdirAll(out, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(out, file), nil, 0o644); err != nil {
		t.Fatal(err)
	}
}

func interruptSelf(t *testing.T, ctx context.Context) error {
	t.Helper()
	if err := syscall.Kill(os.Getpid(), syscall.SIGTERM); err != nil {
		t.Fatal(err)
	}
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(5 * time.Second):
		t.Fatal("SIGTERM did not cancel the recording")
		return nil
	}
}

func traceEntries(t *testing.T, root string) map[string][]string {
	t.Helper()
	found := map[string][]string{}
	err := filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			bundle := filepath.Base(filepath.Dir(path))
			found[bundle] = append(found[bundle], d.Name())
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return found
}

func TestRunRecordRetryReplacesOnlyOnSuccess(t *testing.T) {
	const (
		kept     = "so the first one was kept"
		aside    = "The first trace may still hold usable data and is kept at "
		expected = "this is expected"
	)
	withoutHangs, withHangs := []string{"CPU Profiler"}, []string{"CPU Profiler", "Hangs"}
	both := func(first, second string) map[string][]string {
		return map[string][]string{"run.trace": {second}, "run.first.trace": {first}}
	}
	cases := []struct {
		name, first string
		second      func(ctx context.Context, out string) (ExecResult, error)
		code        int
		instruments []string
		want        map[string][]string
		say, forbid []string
	}{
		{"retry records", "first", func(_ context.Context, out string) (ExecResult, error) {
			writeBundle(t, out, "second-ok")
			return ExecResult{}, nil
		}, 0, withoutHangs, map[string][]string{"run.trace": {"second-ok"}}, []string{"re-recorded without"}, []string{aside}},
		{"the first run wrote no trace", "", func(_ context.Context, out string) (ExecResult, error) {
			writeBundle(t, out, "second-ok")
			return ExecResult{}, nil
		}, 0, withoutHangs, map[string][]string{"run.trace": {"second-ok"}}, []string{"re-recorded without"}, []string{aside}},
		{"a retry with a non-zero exit still records", "first", func(_ context.Context, out string) (ExecResult, error) {
			writeBundle(t, out, "second-ok")
			return ExecResult{}, errors.New("xcrun: exit status 54: ")
		}, 0, withoutHangs, map[string][]string{"run.trace": {"second-ok"}}, []string{"exit status 54"}, []string{aside, expected}},
		{"a readable first trace is never deleted", "first-ok", func(_ context.Context, out string) (ExecResult, error) {
			writeBundle(t, out, "second-ok")
			return ExecResult{}, nil
		}, 0, withoutHangs, both("first-ok", "second-ok"), []string{aside}, []string{kept}},
		{"retry writes nothing", "first", func(context.Context, string) (ExecResult, error) {
			return ExecResult{}, errors.New("Cannot find process MyApp")
		}, 0, withHangs, map[string][]string{"run.trace": {"first"}}, []string{kept, "Cannot find process MyApp"}, []string{expected, "exit status 2"}},
		{"neither run writes a trace", "", func(context.Context, string) (ExecResult, error) {
			return ExecResult{}, errors.New("Cannot find process MyApp")
		}, 2, withHangs, map[string][]string{}, []string{"exit status 2", "Cannot find process MyApp", kernelTracingUnsupported}, []string{kept}},
		{"retry leaves an unreadable bundle", "first", func(_ context.Context, out string) (ExecResult, error) {
			writeBundle(t, out, "second")
			return ExecResult{}, errors.New("xcrun: exit status 1: ")
		}, 0, withoutHangs, both("first", "second"), []string{aside}, []string{kept}},
		{"retry fails the same way", "first", func(_ context.Context, out string) (ExecResult, error) {
			writeBundle(t, out, "second-ok")
			return ExecResult{Stdout: []byte(kernelTracingStdout)}, errors.New("xcrun: exit status 2: ")
		}, 0, withoutHangs, both("first", "second-ok"), []string{aside}, []string{kept}},
		{"retry times out", "first", func(_ context.Context, out string) (ExecResult, error) {
			writeBundle(t, out, "second-ok")
			return ExecResult{}, &TimeoutError{}
		}, 0, withoutHangs, both("first", "second-ok"), []string{aside}, []string{kept}},
		{"retry is interrupted", "first", func(ctx context.Context, out string) (ExecResult, error) {
			writeBundle(t, out, "second-ok")
			return ExecResult{}, interruptSelf(t, ctx)
		}, 0, withoutHangs, both("first", "second-ok"), []string{aside, "recording interrupted"}, []string{kept}},
		{"the retry's own error is on stderr", "first", func(_ context.Context, out string) (ExecResult, error) {
			writeBundle(t, out, "second-ok")
			return ExecResult{Stderr: []byte(kernelTracingStdout)}, errors.New("xcrun: exit status 2: ")
		}, 0, withoutHangs, both("first", "second-ok"), []string{aside}, []string{kept}},
		{"retry is interrupted before it writes", "first", func(ctx context.Context, _ string) (ExecResult, error) {
			return ExecResult{}, interruptSelf(t, ctx)
		}, 0, withHangs, map[string][]string{"run.trace": {"first"}}, []string{kept, "context canceled"}, []string{expected, "recording interrupted"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			root := t.TempDir()
			t.Setenv("XCPROF_TRACE_ROOT", root)
			calls := stubRetryRecording(t, c.first, c.second)
			var buf bytes.Buffer
			code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp", "--time-limit", "1s", "--output", filepath.Join(root, "run.trace")})
			if code != c.code || *calls != 2 {
				t.Fatalf("exit = %d after %d recordings, want %d after 2; output: %s", code, *calls, c.code, buf.String())
			}
			got := map[string][]string{}
			for bundle, files := range traceEntries(t, root) {
				got[regexp.MustCompile(`\.first-\d+`).ReplaceAllString(bundle, ".first")] = files
			}
			if !reflect.DeepEqual(got, c.want) {
				t.Errorf("traces on disk = %v, want %v", got, c.want)
			}
			var rep RecordReport
			if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(rep.Instruments, c.instruments) {
				t.Errorf("instruments = %v, want %v", rep.Instruments, c.instruments)
			}
			said := strings.Join(append(rep.Notes, rep.Problems...), "\n")
			for bundle := range traceEntries(t, root) {
				if strings.Contains(bundle, ".first-") && !strings.Contains(said, filepath.Join(root, bundle)) {
					t.Errorf("report must give the kept first trace's path %s: %s", bundle, said)
				}
			}
			for _, s := range c.say {
				if !strings.Contains(said, s) {
					t.Errorf("report must say %q: %s", s, said)
				}
			}
			for _, s := range c.forbid {
				if strings.Contains(said, s) {
					t.Errorf("report must not say %q: %s", s, said)
				}
			}
		})
	}
}

func TestRunRecordDoesNotRetryAfterAnInterrupt(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XCPROF_TRACE_ROOT", root)
	stubExportableTOC(t)
	orig := runRecordCmd
	t.Cleanup(func() { runRecordCmd = orig })
	calls := 0
	runRecordCmd = func(ctx context.Context, _ time.Duration, argv []string) (ExecResult, error) {
		calls++
		writeBundle(t, outputPathFromArgv(argv), "first-ok")
		return ExecResult{Stdout: []byte(kernelTracingStdout)}, interruptSelf(t, ctx)
	}
	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp", "--time-limit", "1s", "--output", filepath.Join(root, "run.trace")})
	if code != 0 || calls != 1 {
		t.Errorf("exit %d after %d recordings, want 0 after 1; output: %s", code, calls, buf.String())
	}
}

// Both attempts of a --launch recording leave a copy to stop, and the note says so.
func TestRunRecordRetryCleansUpBothLaunches(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XCPROF_TRACE_ROOT", root)
	stubRetryRecording(t, "first", func(_ context.Context, out string) (ExecResult, error) {
		writeBundle(t, out, "second-ok")
		return ExecResult{}, nil
	})
	origList := listProcesses
	t.Cleanup(func() { listProcesses = origList })
	lists := 0
	listProcesses = func(context.Context) ([]procInfo, error) {
		lists++
		return nil, fmt.Errorf("list %d", lists)
	}
	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--allow-launch", "--time-limit", "1s", "--output", filepath.Join(root, "run.trace"), "--", "/usr/bin/true"})
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatal(err)
	}
	if code != 0 || rep.LaunchCleanup == nil || len(rep.LaunchCleanup.Errors) != 2 ||
		!strings.Contains(strings.Join(rep.Notes, "\n"), "The --launch target ran twice") {
		t.Errorf("exit %d, cleanup %+v, notes %q; want both launches cleaned up and reported", code, rep.LaunchCleanup, rep.Notes)
	}
}

// A crash during an earlier retry leaves its first trace behind; a later run must
// neither restore nor delete it.
func TestRunRecordRetryIgnoresAnEarlierLeftover(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XCPROF_TRACE_ROOT", root)
	for _, leftover := range []string{"run.trace.without-retry", "run.first-1.trace"} {
		if err := os.MkdirAll(filepath.Join(root, leftover), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(root, leftover, "old"), nil, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	calls := stubRetryRecording(t, "first", func(context.Context, string) (ExecResult, error) {
		return ExecResult{}, errors.New("xcrun: exit status 2: ")
	})
	record := func() (string, int) {
		var buf bytes.Buffer
		code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp", "--time-limit", "1s", "--output", filepath.Join(root, "run.trace")})
		return buf.String(), code
	}
	want := map[string][]string{"run.trace.without-retry": {"old"}, "run.first-1.trace": {"old"}, "run.trace": {"first"}}
	if out, code := record(); code != 0 || *calls != 2 || !reflect.DeepEqual(traceEntries(t, root), want) {
		t.Errorf("exit %d after %d recordings with %v, want 0 after 2 with %v; output: %s", code, *calls, traceEntries(t, root), want, out)
	}

	if err := os.RemoveAll(filepath.Join(root, "run.trace")); err != nil {
		t.Fatal(err)
	}
	delete(want, "run.trace")
	runRecordCmd = func(context.Context, time.Duration, []string) (ExecResult, error) {
		return ExecResult{Stdout: []byte(kernelTracingStdout)}, errors.New("xcrun: exit status 2: ")
	}
	if out, code := record(); code != 2 || strings.Contains(out, "the first trace is at") || !reflect.DeepEqual(traceEntries(t, root), want) {
		t.Errorf("exit %d with %v, want 2 with %v; output: %s", code, traceEntries(t, root), want, out)
	}
}

// A trace that can't be set aside is reported, not dropped along with its report.
func TestRunRecordReportsWhenTheFirstTraceCannotBeSetAside(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XCPROF_TRACE_ROOT", root)
	calls := stubRetryRecording(t, "first", func(context.Context, string) (ExecResult, error) { return ExecResult{}, nil })
	record := runRecordCmd
	runRecordCmd = func(ctx context.Context, d time.Duration, argv []string) (ExecResult, error) {
		res, err := record(ctx, d, argv)
		if e := os.Chmod(root, 0o555); e != nil {
			t.Fatal(e)
		}
		return res, err
	}
	t.Cleanup(func() { _ = os.Chmod(root, 0o755) })
	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp", "--time-limit", "1s", "--output", filepath.Join(root, "run.trace")})
	if code != 0 || *calls != 1 || !strings.Contains(buf.String(), "was not retried without Hangs") {
		t.Errorf("exit %d after %d recordings; output: %s", code, *calls, buf.String())
	}
}

func TestRetriedWithoutHangsNoteNamesLaunchOnlyForLaunches(t *testing.T) {
	if strings.Contains(retriedWithoutHangsNote(false, ""), "--launch") || !strings.Contains(retriedWithoutHangsNote(true, ""), "--launch target ran twice") {
		t.Errorf("notes = %q, %q", retriedWithoutHangsNote(false, ""), retriedWithoutHangsNote(true, ""))
	}
}

// Only xctrace's own "nothing to export" lets the first trace go: a timeout while
// asking, or an interrupt during the checks, keeps it.
func TestRunRecordKeepsTheFirstTraceUnlessXctraceDisownsIt(t *testing.T) {
	for _, c := range []struct {
		name    string
		export  func(t *testing.T, ctx context.Context, trace string) error
		removed bool
	}{
		{"xctrace finds nothing to export", func(*testing.T, context.Context, string) error { return errors.New(xctraceMissingTemplate) }, true},
		{"the export times out", func(*testing.T, context.Context, string) error { return &TimeoutError{} }, false},
		{"an interrupt arrives during the checks", func(t *testing.T, ctx context.Context, _ string) error {
			interruptSelf(t, ctx)
			return errors.New(xctraceMissingTemplate)
		}, false},
		{"an interrupt arrives while checking the retry", func(*testing.T, context.Context, string) error { return errors.New(xctraceMissingTemplate) }, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			root := t.TempDir()
			t.Setenv("XCPROF_TRACE_ROOT", root)
			stubRetryRecording(t, "first", func(_ context.Context, out string) (ExecResult, error) {
				writeBundle(t, out, "second-ok")
				return ExecResult{}, nil
			})
			interrupted := false
			exportable := exportTOC
			exportTOC = func(ctx context.Context, trace string) ([]byte, error) {
				if strings.Contains(trace, ".first-") {
					return nil, c.export(t, ctx, trace)
				}
				if c.name == "an interrupt arrives while checking the retry" && !interrupted {
					interrupted = true
					_ = interruptSelf(t, ctx)
				}
				return exportable(ctx, trace)
			}
			var buf bytes.Buffer
			if code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp", "--time-limit", "1s", "--output", filepath.Join(root, "run.trace")}); code != 0 {
				t.Fatalf("exit %d: %s", code, buf.String())
			}
			if kept := len(traceEntries(t, root)) == 2; kept == c.removed {
				t.Errorf("first trace kept = %v, want %v; output: %s", kept, !c.removed, buf.String())
			}
		})
	}
}

func TestRunRecordReportsAFirstTraceItCannotMoveBack(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XCPROF_TRACE_ROOT", root)
	stubRetryRecording(t, "first", func(context.Context, string) (ExecResult, error) {
		if err := os.Chmod(root, 0o555); err != nil {
			t.Fatal(err)
		}
		return ExecResult{}, errors.New("Cannot find process MyApp")
	})
	t.Cleanup(func() { _ = os.Chmod(root, 0o755) })
	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp", "--time-limit", "1s", "--output", filepath.Join(root, "run.trace")})
	var aside string
	for bundle := range traceEntries(t, root) {
		aside = filepath.Join(root, bundle)
	}
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(aside, ".first-") || code != 0 || !rep.OK || rep.Trace != aside ||
		!strings.Contains(buf.String(), "the first trace is at "+aside) {
		t.Errorf("exit %d, ok %v, trace %q; want the first trace %q reported as the output: %s", code, rep.OK, rep.Trace, aside, buf.String())
	}
}

func TestSavedLaunchExitIsExplainedOnlyForLaunches(t *testing.T) {
	for _, c := range []struct {
		args   []string
		launch bool
	}{
		{[]string{"--preset", "memory", "--attach", "MyApp", "--time-limit", "1s"}, false},
		{[]string{"--preset", "memory", "--allow-launch", "--time-limit", "1s", "--", "/usr/bin/true"}, true},
	} {
		t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
		orig := runRecordCmd
		runRecordCmd = func(_ context.Context, _ time.Duration, argv []string) (ExecResult, error) {
			writeBundle(t, outputPathFromArgv(argv), "trace")
			return ExecResult{}, errors.New("xcrun: exit status 54: ")
		}
		stubExportableTOC(t)
		var buf bytes.Buffer
		runRecord(&buf, c.args)
		runRecordCmd = orig
		if got := strings.Contains(buf.String(), "this is expected when a launched target"); got != c.launch {
			t.Errorf("launch=%v: explained=%v; output: %s", c.launch, got, buf.String())
		}
	}
}

// A first trace that should go but can't be deleted is still named in the report.
func TestRunRecordNamesAFirstTraceItCannotDelete(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XCPROF_TRACE_ROOT", root)
	stubRetryRecording(t, "first", func(_ context.Context, out string) (ExecResult, error) {
		writeBundle(t, out, "second-ok")
		return ExecResult{}, nil
	})
	exportable := exportTOC
	exportTOC = func(ctx context.Context, trace string) ([]byte, error) {
		if !strings.Contains(trace, ".first-") {
			if err := os.Chmod(root, 0o555); err != nil {
				t.Fatal(err)
			}
		}
		return exportable(ctx, trace)
	}
	t.Cleanup(func() { _ = os.Chmod(root, 0o755) })
	var buf bytes.Buffer
	runRecord(&buf, []string{"--preset", "cpu", "--attach", "MyApp", "--time-limit", "1s", "--output", filepath.Join(root, "run.trace")})
	// RemoveAll empties the bundle before failing on the bundle itself, so list
	// directories, not files.
	entries, err := os.ReadDir(root)
	if err != nil {
		t.Fatal(err)
	}
	left := 0
	for _, e := range entries {
		if strings.Contains(e.Name(), ".first-") {
			left++
			if !strings.Contains(buf.String(), "could not be fully deleted: "+filepath.Join(root, e.Name())) ||
				strings.Contains(buf.String(), "may still hold usable data") {
				t.Errorf("undeleted first trace %s misreported: %s", e.Name(), buf.String())
			}
		}
	}
	if left != 1 {
		t.Fatalf("%d first traces left, want 1 (the fixture didn't block deletion)", left)
	}
}

// A --launch retry that writes nothing still ran the target twice, and says so.
func TestRunRecordKeptFirstLaunchSaysItRanTwice(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XCPROF_TRACE_ROOT", root)
	stubRetryRecording(t, "first", func(context.Context, string) (ExecResult, error) {
		return ExecResult{}, errors.New("xcrun: exit status 2: ")
	})
	origList := listProcesses
	t.Cleanup(func() { listProcesses = origList })
	listProcesses = func(context.Context) ([]procInfo, error) { return nil, nil }
	var buf bytes.Buffer
	runRecord(&buf, []string{"--preset", "cpu", "--allow-launch", "--time-limit", "1s", "--output", filepath.Join(root, "run.trace"), "--", "/usr/bin/true"})
	if !strings.Contains(buf.String(), "so the first one was kept. The --launch target ran twice") {
		t.Errorf("output: %s", buf.String())
	}
}

// A --launch recording whose retry also writes nothing still ran the target twice.
func TestRunRecordFailedLaunchRetrySaysItRanTwice(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XCPROF_TRACE_ROOT", root)
	stubRetryRecording(t, "", func(context.Context, string) (ExecResult, error) {
		return ExecResult{}, errors.New("xcrun: exit status 2: ")
	})
	origList := listProcesses
	t.Cleanup(func() { listProcesses = origList })
	listProcesses = func(context.Context) ([]procInfo, error) { return nil, nil }
	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--preset", "cpu", "--allow-launch", "--time-limit", "1s", "--output", filepath.Join(root, "run.trace"), "--", "/usr/bin/true"})
	if code != 2 || !strings.Contains(buf.String(), "was retried without Hangs. The --launch target ran twice") {
		t.Errorf("exit %d; output: %s", code, buf.String())
	}
}

const testDeviceList = `== Devices ==
Test Mac (2) (00000000-0000-0000-0000-00000000000A)
Test iPad (27.3) (00000000-000000000000000B)
Twin (27.3) (00000000-000000000000000C)
Twin (27.2) (00000000-000000000000000D)
Pat’s Watch (S9) (26.5) (00000000-0000000000000010)
Solo (27.3.1) (00000000-0000000000000011)

== Devices Offline ==
Away iPhone (27.3) (00000000-000000000000000E)

== Simulators ==
iPad (A16) Simulator (26.5) (00000000-0000-0000-0000-00000000000F)
Solo Simulator (27.3) (00000000-0000-0000-0000-000000000012)
Spare iPhone Simulator (26.5) (26.5) (00000000-0000-0000-0000-000000000013)
`

func TestParseXctraceDevices(t *testing.T) {
	got := parseXctraceDevices([]byte(testDeviceList))
	want := []xctraceDevice{
		{Name: "Test Mac (2)", UDID: "00000000-0000-0000-0000-00000000000A"},
		{Name: "Test iPad", OS: "27.3", UDID: "00000000-000000000000000B"},
		{Name: "Twin", OS: "27.3", UDID: "00000000-000000000000000C"},
		{Name: "Twin", OS: "27.2", UDID: "00000000-000000000000000D"},
		{Name: "Pat’s Watch (S9)", OS: "26.5", UDID: "00000000-0000000000000010"},
		{Name: "Solo", OS: "27.3.1", UDID: "00000000-0000000000000011"},
		{Name: "Away iPhone", OS: "27.3", UDID: "00000000-000000000000000E", Offline: true},
		{Name: "iPad (A16)", OS: "26.5", UDID: "00000000-0000-0000-0000-00000000000F", Simulator: true},
		{Name: "Solo", OS: "27.3", UDID: "00000000-0000-0000-0000-000000000012", Simulator: true},
		{Name: "Spare iPhone", OS: "26.5", UDID: "00000000-0000-0000-0000-000000000013", Simulator: true},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("parseXctraceDevices = %+v\nwant %+v", got, want)
	}
}

// Over Wi-Fi (iPadOS 27.3, Xcode 27.3) `--device <UDID> --attach` fails with
// "Cannot find process" while the device's name attaches, and an idle device is
// listed offline until a devicectl call wakes it. Only physical devices are touched.
func TestResolveRecordDevice(t *testing.T) {
	devices := parseXctraceDevices([]byte(testDeviceList))
	cases := []struct {
		name, device             string
		attach                   bool
		arg, wake, noteSubstring string
	}{
		{"attach by UDID uses the name", "00000000-000000000000000B", true, "Test iPad", "00000000-000000000000000B", ""},
		{"attach by name keeps it", "Test iPad", true, "Test iPad", "00000000-000000000000000B", ""},
		{"launch by UDID keeps it", "00000000-000000000000000B", false, "00000000-000000000000000B", "00000000-000000000000000B", ""},
		{"shared name keeps the UDID", "00000000-000000000000000C", true, "00000000-000000000000000C", "00000000-000000000000000C", "more than one listed device is named Twin"},
		{"a simulator's name counts as shared", "00000000-0000000000000011", true, "00000000-0000000000000011", "00000000-0000000000000011", "more than one listed device is named Solo"},
		{"a Mac named with (2) is not woken", "00000000-0000-0000-0000-00000000000A", true, "00000000-0000-0000-0000-00000000000A", "", ""},
		{"offline device is woken and named", "00000000-000000000000000E", true, "Away iPhone", "00000000-000000000000000E", ""},
		{"simulator passes through", "00000000-0000-0000-0000-00000000000F", true, "00000000-0000-0000-0000-00000000000F", "", ""},
		{"unlisted device passes through", "Nowhere", true, "Nowhere", "", ""},
	}
	for _, c := range cases {
		arg, wake, note := resolveRecordDevice(c.device, c.attach, devices)
		noteOK := (c.noteSubstring == "" && note == "") || (c.noteSubstring != "" && strings.Contains(note, c.noteSubstring))
		if arg != c.arg || wake != c.wake || !noteOK {
			t.Errorf("%s: arg, wake, note = %q, %q, %q; want %q, %q, note containing %q", c.name, arg, wake, note, c.arg, c.wake, c.noteSubstring)
		}
	}
}

func stubDeviceHooks(t *testing.T, list string, calls *[]string) {
	t.Helper()
	origList, origWake, origRun := listXctraceDevices, wakeDevice, runRecordCmd
	t.Cleanup(func() { listXctraceDevices, wakeDevice, runRecordCmd = origList, origWake, origRun })
	listXctraceDevices = func(context.Context) ([]byte, error) { return []byte(list), nil }
	wakeDevice = func(_ context.Context, udid string) error {
		*calls = append(*calls, "wake "+udid)
		return nil
	}
}

func TestRunRecordWakesTheDeviceAndAttachesByName(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XCPROF_TRACE_ROOT", root)
	var calls []string
	stubDeviceHooks(t, testDeviceList, &calls)
	runRecordCmd = func(_ context.Context, _ time.Duration, argv []string) (ExecResult, error) {
		calls = append(calls, "record "+strings.Join(argv, " "))
		out := argv[slices.Index(argv, "--output")+1]
		return ExecResult{}, os.MkdirAll(out, 0o755)
	}
	var buf bytes.Buffer
	code := runRecord(&buf, []string{"--template", "SwiftUI", "--device", "00000000-000000000000000B", "--attach", "MyApp", "--output", filepath.Join(root, "t.trace")})
	if code != 0 {
		t.Fatalf("exit = %d; output: %s", code, buf.String())
	}
	want := []string{"wake 00000000-000000000000000B", "record " + strings.Join(buildRecordArgv(recordSpec{template: "SwiftUI", device: "Test iPad", attach: "MyApp", output: filepath.Join(root, "t.trace"), timeLimit: "60s"}), " ")}
	if !reflect.DeepEqual(calls, want) {
		t.Errorf("calls = %q\nwant %q", calls, want)
	}
}

func TestRunRecordDryRunNamesTheDeviceWithoutWakingIt(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	var calls []string
	stubDeviceHooks(t, testDeviceList, &calls)
	var buf bytes.Buffer
	if code := runRecord(&buf, []string{"--template", "SwiftUI", "--device", "00000000-000000000000000B", "--attach", "MyApp", "--dry-run"}); code != 0 {
		t.Fatalf("exit = %d; output: %s", code, buf.String())
	}
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatal(err)
	}
	got := []any{calls, slices.Contains(rep.Command, "Test iPad")}
	if want := []any{[]string(nil), true}; !reflect.DeepEqual(got, want) {
		t.Errorf("wake calls, command names the device = %v, want %v", got, want)
	}
}

func TestRunRecordExplainsADeviceBootTimeout(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	var calls []string
	stubDeviceHooks(t, testDeviceList, &calls)
	runRecordCmd = func(context.Context, time.Duration, []string) (ExecResult, error) {
		return ExecResult{Stderr: []byte("Timed out waiting for device to boot: Test iPad (27.3)\n")}, fmt.Errorf("xcrun: exit status 13")
	}
	var buf bytes.Buffer
	if code := runRecord(&buf, []string{"--preset", "cpu", "--device", "Test iPad", "--attach", "MyApp"}); code != 2 {
		t.Fatalf("exit = %d, want 2", code)
	}
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(rep.Problems, deviceBootTimeoutHint) {
		t.Errorf("problems lack the boot-timeout explanation: %q", rep.Problems)
	}
}

func recordFailingWithBootTimeout() func(context.Context, time.Duration, []string) (ExecResult, error) {
	return func(context.Context, time.Duration, []string) (ExecResult, error) {
		return ExecResult{Stderr: []byte("Timed out waiting for device to boot: Test iPad (27.3)\n")}, fmt.Errorf("xcrun: exit status 13")
	}
}

func runRecordReport(t *testing.T, args ...string) RecordReport {
	t.Helper()
	var buf bytes.Buffer
	runRecord(&buf, args)
	var rep RecordReport
	if err := json.Unmarshal(buf.Bytes(), &rep); err != nil {
		t.Fatalf("invalid JSON: %v\n%s", err, buf.String())
	}
	return rep
}

// A failed wake means the device itself is unreachable, so "retry" is the wrong advice.
func TestRunRecordExplainsAnUnreachableDevice(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	var calls []string
	stubDeviceHooks(t, testDeviceList, &calls)
	wakeDevice = func(context.Context, string) error { return errors.New("devicectl: device not found") }
	runRecordCmd = recordFailingWithBootTimeout()
	rep := runRecordReport(t, "--preset", "cpu", "--device", "Test iPad", "--attach", "MyApp")
	got := []bool{slices.Contains(rep.Problems, deviceUnreachableHint), slices.Contains(rep.Problems, deviceBootTimeoutHint), slices.ContainsFunc(rep.Notes, func(n string) bool { return strings.Contains(n, "devicectl: device not found") })}
	if want := []bool{true, false, true}; !reflect.DeepEqual(got, want) {
		t.Errorf("unreachable hint, boot hint, wake error noted = %v, want %v\nproblems %q\nnotes %q", got, want, rep.Problems, rep.Notes)
	}
}

// The hint concerns a device xcprof woke; a simulator's or unlisted device's
// failure keeps xctrace's own message.
func TestRunRecordAddsNoDeviceHintWithoutAWake(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	var calls []string
	stubDeviceHooks(t, testDeviceList, &calls)
	runRecordCmd = recordFailingWithBootTimeout()
	rep := runRecordReport(t, "--preset", "cpu", "--device", "00000000-0000-0000-0000-00000000000F", "--attach", "MyApp")
	if slices.Contains(rep.Problems, deviceBootTimeoutHint) || slices.Contains(rep.Problems, deviceUnreachableHint) || len(calls) != 0 {
		t.Errorf("simulator recording got a device hint or a wake: problems %q, calls %q", rep.Problems, calls)
	}
}

func TestRunRecordNotesAFailedDeviceLookup(t *testing.T) {
	t.Setenv("XCPROF_TRACE_ROOT", t.TempDir())
	var calls []string
	stubDeviceHooks(t, testDeviceList, &calls)
	listXctraceDevices = func(context.Context) ([]byte, error) { return nil, errors.New("xctrace: list failed") }
	rep := runRecordReport(t, "--preset", "cpu", "--device", "00000000-000000000000000B", "--attach", "MyApp", "--dry-run")
	got := []any{slices.Contains(rep.Command, "00000000-000000000000000B"), slices.ContainsFunc(rep.Notes, func(n string) bool { return strings.Contains(n, "xctrace: list failed") })}
	if want := []any{true, true}; !reflect.DeepEqual(got, want) {
		t.Errorf("UDID passed unchanged, failure noted = %v, want %v (notes %q)", got, want, rep.Notes)
	}
}
