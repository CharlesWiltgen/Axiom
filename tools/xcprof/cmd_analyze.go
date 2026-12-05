package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"time"
)

// xctraceMissingTemplate is xctrace's verbatim phrase (Xcode 26) when
// `export --toc` runs against a .trace that has no exportable tables: an
// interrupted/unfinalized recording, or a memory- or energy-only capture whose
// data lives only in the Instruments event store. Matching the substring lets
// both analyze and record replace the opaque "xcrun: exit status 10: Export
// failed: Document Missing Template Error" with an actionable message.
const xctraceMissingTemplate = "Document Missing Template Error"

// noExportableTablesMsg is the actionable replacement analyze returns for that
// opaque error. It names the cause and the only way to inspect such a trace.
const noExportableTablesMsg = "this trace has no xctrace-exportable tables — it is likely an interrupted/unfinalized recording, or a memory- or energy-only capture whose data lives only in the Instruments event store; open it in Instruments.app (`xcprof analyze --open`) to inspect it"

// isMissingExportableTables reports whether err is xctrace's
// missing-exportable-tables failure (see xctraceMissingTemplate).
func isMissingExportableTables(err error) bool {
	return err != nil && strings.Contains(err.Error(), xctraceMissingTemplate)
}

// cpuProfileSchema / netStatSchema are the exportable tables xcprof parses.
// netStatSchema is the socket-statistics table (the "Network Connections"
// instrument). Verified on Xcode 26 — NOT http-traffic, which the Phase 1
// family table guessed.
const cpuProfileSchema = "cpu-profile"
const netStatSchema = "network-connection-stat"

// bufferedSchemas are the small tables analyzeTrace exports whole into
// buildOpts.families, keyed by schema; buildReport parses each. The CPU and
// SwiftUI tables are too large for that and stream instead.
var bufferedSchemas = []string{netStatSchema, potentialHangsSchema}

// exportTOC and exportTable are indirected so tests can drive analysis from
// fixtures without a real .trace.
var exportTOC = func(ctx context.Context, trace string) ([]byte, error) {
	res, err := ExecRun(ctx, 0, "xcrun", "xctrace", "export", "--input", trace, "--toc")
	if err != nil {
		return nil, err
	}
	return res.Stdout, nil
}

var exportTable = func(ctx context.Context, trace, schema string) ([]byte, error) {
	var buf bytes.Buffer
	err := streamTable(ctx, trace, schema, DefaultExecTimeout(), func(r io.Reader) error {
		_, err := io.Copy(&buf, r)
		return err
	})
	return buf.Bytes(), err
}

const noteHangsMeasured = "Hangs lists what the Hangs instrument measured; the Main thread gap figures are an approximate cross-check"
const noteStallsApproximate = "main-thread stall figures are approximate (CPU samples cover running threads only); record with the Hangs instrument (the cpu, network, full and full-ios presets include it) for measured hangs"

// buildOpts bundles the inputs to buildReport. Grouping them behind named
// fields removes the silent-transposition risk of the old positional signature
// (startMS, endMS, and hangMS are all int64 — a swapped pair compiled cleanly)
// and gives Phase 2 family parsing (axiom-o4sg) a place to add
// memory/network/energy byte payloads without growing the argument list.
type buildOpts struct {
	trace     string
	toc       *TOC              // already parsed by the caller (analyzeTrace) — buildReport never re-parses
	families  map[string][]byte // exported table bytes keyed by schema (cpu-profile, network-connection-stat, …)
	startMS   int64
	endMS     int64
	hangMS    int64
	userHints []string
	symbolize func([]Sample) symbolizeResult
	swiftui   *swiftUIInput // nil when the TOC declares no SwiftUI table
	cpu       cpuInput      // streamed CPU samples and the table they came from
}

// buildReport is the pure orchestration: parsed TOC + table bytes -> report.
// Kept separate from runAnalyze so it is unit-testable against fixtures. It
// takes the already-parsed TOC (not raw bytes) so the parse + support-matrix
// decision stay derived from one source, and the TOC is parsed once per trace.
func buildReport(opts buildOpts) (AnalyzeReport, error) {
	toc := opts.toc
	rep := AnalyzeReport{
		Tool:    "xcprof",
		Version: version,
		Summary: Summary{
			Trace:              filepath.Base(opts.trace),
			Target:             toc.Target.Name,
			TargetPID:          toc.Target.PID,
			Device:             toc.Device.Name,
			Platform:           toc.Device.Platform,
			OSVersion:          toc.Device.OSVersion,
			RecordingMode:      toc.RecordingMode,
			DurationSec:        toc.DurationSec,
			EndReason:          toc.EndReason,
			InstrumentsVersion: toc.InstrumentsVersion,
			TimeLimit:          toc.TimeLimit,
			Template:           toc.TemplateName,
		},
	}

	// Parse dispatch is keyed on present families: the caller exported a table
	// only when the TOC declared its schema, so non-empty bytes ARE the presence
	// signal. (The support matrix still reads toc.hasSchema independently, so a
	// present-but-empty table reports `partial`, not silence.)
	samples := opts.cpu.read.samples
	rep.CPUSource = opts.cpu.source

	// Network is independent of the cpu/scope path: it aggregates its own table.
	var netConns int
	if b := opts.families[netStatSchema]; len(b) > 0 {
		net, nerr := parseNetworkStat(b, 15)
		if nerr != nil {
			return AnalyzeReport{}, nerr
		}
		netConns = net.Connections
		if net.Connections > 0 {
			rep.Network = &net
		}
	}
	// Hangs come from the Hangs instrument's own table. A parsed table with no
	// rows means the instrument ran and saw nothing ("measured, none found").
	var hangEvents []Hang
	hangsParsed := false
	if b := opts.families[potentialHangsSchema]; len(b) > 0 {
		h, herr := parseHangs(b)
		if herr != nil {
			return AnalyzeReport{}, herr
		}
		hangEvents, hangsParsed = h, true
		hr := summarizeHangs(h, opts.startMS, opts.endMS, 10)
		rep.Hangs = &hr
	}
	// The support matrix is a trace-level inventory: base it on the full parsed
	// count, not the scoped window, so `--start-ms`/`--end-ms` that excludes all
	// samples doesn't misreport cpu as "partial — no samples parsed".
	fullSampleCount := len(samples)
	if opts.startMS > 0 || opts.endMS > 0 {
		scoped := scopeByTime(samples, opts.startMS, opts.endMS)
		rep.Scope = &ScopeInfo{StartMS: opts.startMS, EndMS: opts.endMS, SamplesInScope: len(scoped)}
		samples = scoped
	}
	rep.CPUSamples = len(samples)
	parsed := map[string]int{"cpu": fullSampleCount}
	if netConns > 0 || opts.families[netStatSchema] != nil {
		parsed["network"] = netConns
	}
	if hangsParsed {
		parsed["hangs"] = len(hangEvents)
	}
	rep.Support = supportMatrix(toc, parsed)
	if opts.cpu.err != nil {
		for i := range rep.Support {
			if rep.Support[i].Family == "cpu" {
				rep.Support[i] = FamilyStatus{Family: "cpu", Status: statusPartial,
					Note: cpuExportFailedPrefix + opts.cpu.err.Error()}
			}
		}
	}
	swW := swiftUIWindow{startMS: opts.startMS, endMS: opts.endMS, pid: toc.Target.PID}
	if in := opts.swiftui; in != nil {
		w := swW
		windowSec := analyzedWindowSec(rep.Summary.DurationSec, opts.startMS, opts.endMS, opts.startMS > 0 || opts.endMS > 0)
		status, section, notes := in.evaluate(w, windowSec, 15)
		rep.SwiftUI = section
		rep.Notes = append(rep.Notes, notes...)
		for i := range rep.Support {
			if rep.Support[i].Family == status.Family {
				rep.Support[i] = status
			}
		}
	}

	// Resolve raw-address frames before aggregation so hot/user frames carry
	// names. No-op (no shell-out) when nothing needs symbolicating.
	var symRes symbolizeResult
	if opts.symbolize != nil && len(samples) > 0 {
		symRes = opts.symbolize(samples)
	}

	// App code: the target, --user-binary hints, and the binary images that
	// define the app's SwiftUI views (Instruments' own app/system split).
	userBinaries := userBinarySet(toc.Target.Name, opts.userHints)
	if opts.swiftui != nil && opts.swiftui.tables != nil {
		for module := range appModules(opts.swiftui.tables, swW) {
			userBinaries[module] = true
		}
		if rep.SwiftUI != nil && len(samples) > 0 {
			attributeUpdates(rep.SwiftUI, opts.swiftui.tables, samples, swW, userBinaries, 3)
		}
	}

	if len(samples) > 0 {
		rep.HotFrames = aggregateHotFrames(samples, 15)
		rep.UserFrames = topUserFrames(samples, userBinaries, 15)
		mt := mainThreadStats(samples, opts.hangMS)

		totalCycles := totalCycleWeight(samples)
		windowSec := analyzedWindowSec(rep.Summary.DurationSec, opts.startMS, opts.endMS, rep.Scope != nil)
		sampledNS := opts.cpu.source == timeProfileSchema
		enrichWeights(rep.HotFrames, totalCycles, len(samples), windowSec, sampledNS)
		enrichWeights(rep.UserFrames, totalCycles, len(samples), windowSec, sampledNS)
		if totalCycles > 0 {
			mt.WeightPct = round2(100 * float64(mt.Weight) / float64(totalCycles))
		}
		rep.MainThread = &mt
	}

	switch {
	case rep.Hangs != nil && rep.MainThread != nil:
		rep.Notes = append(rep.Notes, noteHangsMeasured)
	case rep.MainThread != nil:
		rep.Notes = append(rep.Notes, noteStallsApproximate)
	}
	switch {
	case len(rep.HotFrames) > 0 && opts.cpu.source == timeProfileSchema:
		rep.Notes = append(rep.Notes, timeProfileNote(opts.cpu.read.intervalNS))
	case len(rep.HotFrames) > 0:
		rep.Notes = append(rep.Notes,
			"frame % is share of CPU cycles; ms is approximate (sample-share × window), since cycle-weight is cycles, not time",
		)
	}
	if n := opts.cpu.read.waiting; n > 0 {
		rep.Notes = append(rep.Notes, fmt.Sprintf("%d waiting-thread sample(s) left out (recorded with Record Waiting Threads); CPU figures cover running threads", n))
	}
	if n := opts.cpu.read.unresolved; n > 0 {
		rep.Notes = append(rep.Notes, fmt.Sprintf("%d CPU cell(s) referred to values xcprof does not keep; their stacks read as empty", n))
	}
	switch {
	case symRes.Skipped && symbolNeeded(rep.HotFrames):
		rep.Notes = append(rep.Notes, "symbolication skipped: the --deadline was reached; frames stay raw addresses")
	case symRes.Attempted && symRes.Unresolved > 0 && symRes.Explicit:
		rep.Notes = append(rep.Notes, fmt.Sprintf(
			"%d address frame(s) unresolved by the supplied --dsym (resolved %d); it may not cover every image or the UUID may not match",
			symRes.Unresolved, symRes.Resolved))
	case symRes.Attempted && symRes.Unresolved > 0:
		rep.Notes = append(rep.Notes, fmt.Sprintf(
			"%d address frame(s) unresolved (no matching dSYM found); pass --dsym <path> to symbolicate (resolved %d)",
			symRes.Unresolved, symRes.Resolved))
	case !symRes.Attempted && symbolNeeded(rep.HotFrames):
		rep.Notes = append(rep.Notes, "some frames are raw addresses (stripped binary); pass --dsym for symbol names")
	}
	return rep, nil
}

func symbolNeeded(frames []HotFrame) bool {
	for _, f := range frames {
		if strings.HasPrefix(f.Name, "0x") {
			return true
		}
	}
	return false
}

type analyzeOpts struct {
	asJSON    bool
	both      bool
	open      bool
	startMS   int64
	endMS     int64
	hang      int64
	dsym      string
	userHints []string
	swiftui   bool          // stream the SwiftUI tables; compare leaves it off
	deadline  time.Duration // whole-run budget; 0 for none
}

// parseAnalyzeArgs extracts the single <trace> positional and the flags. Go's
// flag parser stops at the first positional, so a natural `analyze <trace>
// --json` would drop the flag; we parse, take the trace, then parse the
// remaining flags. Flags before or after the trace both work. Returns the
// trace, options, and an exit code (0 = ok, 2 = usage error).
func parseAnalyzeArgs(args []string) (string, analyzeOpts, int) {
	fs := flag.NewFlagSet("analyze", flag.ContinueOnError)
	fs.SetOutput(os.Stderr)
	asJSON := fs.Bool("json", false, "emit compact JSON instead of markdown")
	both := fs.Bool("both", false, "emit markdown then compact JSON")
	startMS := fs.Int64("start-ms", 0, "scope analysis to samples at or after this offset (ms)")
	endMS := fs.Int64("end-ms", 0, "scope analysis to samples at or before this offset (ms)")
	hang := fs.Int64("hang-threshold-ms", 250, "main-thread gap (ms) counted as a candidate stall")
	userBinary := fs.String("user-binary", "", "comma-separated extra binary names to treat as user code, besides the target and the binaries that define the app's SwiftUI views (embedded frameworks)")
	dsym := fs.String("dsym", "", "path to a .dSYM bundle or Mach-O for symbolicating raw-address frames (default: auto-discover by UUID via Spotlight)")
	open := fs.Bool("open", false, "after analysis, open the trace in Instruments.app")
	deadline := fs.Duration("deadline", 0, "finish within this duration, e.g. 280s; the CPU and SwiftUI exports stop early and report partial (0: no limit)")

	positionals, err := parseInterspersed(fs, args)
	if err != nil {
		return "", analyzeOpts{}, 2
	}
	if len(positionals) == 0 {
		fmt.Fprintln(os.Stderr, "analyze: usage: xcprof analyze <trace> [flags]")
		return "", analyzeOpts{}, 2
	}
	if len(positionals) > 1 {
		fmt.Fprintf(os.Stderr, "analyze: unexpected extra argument %q (one trace only)\n", positionals[1])
		return "", analyzeOpts{}, 2
	}
	if *deadline < 0 {
		fmt.Fprintf(os.Stderr, "analyze: --deadline must not be negative (got %s)\n", *deadline)
		return "", analyzeOpts{}, 2
	}
	trace := positionals[0]
	opts := analyzeOpts{asJSON: *asJSON, both: *both, open: *open, startMS: *startMS, endMS: *endMS, hang: *hang, dsym: *dsym, swiftui: true, deadline: *deadline}
	for _, h := range strings.Split(*userBinary, ",") {
		if h = strings.TrimSpace(h); h != "" {
			opts.userHints = append(opts.userHints, h)
		}
	}
	return trace, opts, 0
}

// analyzeTrace turns a single .trace path into an AnalyzeReport: export the
// TOC, export every parseable table the TOC declares (into a schema-keyed
// families map), then buildReport. Extracted from runAnalyze so `compare` can
// produce a report for each of its two traces without duplicating the
// export+symbolize sequence — and so the per-trace symbolize closure (which
// captures this trace's ctx + dsym) is built here, generalizing cleanly to the
// two-trace case.
func analyzeTrace(ctx context.Context, trace string, opts analyzeOpts) (AnalyzeReport, error) {
	tocBytes, err := exportTOC(ctx, trace)
	if err != nil {
		if isMissingExportableTables(err) {
			return AnalyzeReport{}, errors.New(noExportableTablesMsg)
		}
		return AnalyzeReport{}, fmt.Errorf("export toc: %w", err)
	}
	toc, err := parseTOC(tocBytes)
	if err != nil {
		return AnalyzeReport{}, err
	}
	// The small tables first: a CPU export that uses up the --deadline must not
	// starve them.
	families := map[string][]byte{}
	for _, schema := range bufferedSchemas {
		if !toc.hasSchema(schema) {
			continue
		}
		b, terr := exportTable(ctx, trace, schema)
		if terr != nil {
			return AnalyzeReport{}, fmt.Errorf("export %s: %w", schema, terr)
		}
		families[schema] = b
	}
	var cpu cpuInput
	if i := slices.IndexFunc(cpuSchemas, toc.hasSchema); i >= 0 {
		cpu.source = cpuSchemas[i]
		timeout, err := exportBudget(ctx, cpuExportTimeout(toc.DurationSec))
		if err == nil {
			err = streamTable(ctx, trace, cpu.source, timeout, func(r io.Reader) error {
				var rerr error
				cpu.read, rerr = readCPU(r)
				return rerr
			})
		}
		if errors.Is(ctx.Err(), context.Canceled) {
			return AnalyzeReport{}, fmt.Errorf("analyze %s: %w", filepath.Base(trace), ctx.Err())
		}
		if err != nil {
			cpu.read, cpu.err = cpuRead{}, fmt.Errorf("export %s: %w", cpu.source, err)
		}
	}
	var sw *swiftUIInput
	if toc.hasSchema(swiftUIUpdatesSchema) {
		sw = readSwiftUI(ctx, trace, toc, opts.swiftui)
		// A cancellation (Ctrl-C, SIGTERM) ends the run; an expired --deadline
		// does not: what was read still reports.
		if errors.Is(ctx.Err(), context.Canceled) {
			return AnalyzeReport{}, fmt.Errorf("analyze %s: %w", filepath.Base(trace), ctx.Err())
		}
	}
	symbolize := func(samples []Sample) symbolizeResult {
		if ctx.Err() != nil {
			return symbolizeResult{Skipped: true}
		}
		return symbolizeSamples(ctx, samples, opts.dsym)
	}
	return buildReport(buildOpts{
		trace:     trace,
		toc:       toc,
		families:  families,
		startMS:   opts.startMS,
		endMS:     opts.endMS,
		hangMS:    opts.hang,
		userHints: opts.userHints,
		symbolize: symbolize,
		swiftui:   sw,
		cpu:       cpu,
	})
}

// exportDeadlineMargin is the time a --deadline keeps back from the CPU and
// SwiftUI exports, so the report is written before the caller's own limit.
// A variable only so tests can shorten it.
var exportDeadlineMargin = 15 * time.Second

var errNoTimeLeft = errors.New("skipped: --deadline left too little time; raise it or record a shorter interaction")

// exportBudget fits an export's timeout to a context deadline: the time left
// minus exportDeadlineMargin, or errNoTimeLeft when none is.
func exportBudget(ctx context.Context, timeout time.Duration) (time.Duration, error) {
	deadline, ok := ctx.Deadline()
	if !ok {
		return timeout, nil
	}
	left := time.Until(deadline) - exportDeadlineMargin
	if left <= 0 {
		return 0, errNoTimeLeft
	}
	return min(timeout, left), nil
}

// readSwiftUI streams the SwiftUI tables into records. A failed export leaves
// the error for the support matrix instead of failing the analysis; read false
// (compare) skips both exports. Under a context deadline each export gets the
// time left minus exportDeadlineMargin.
func readSwiftUI(ctx context.Context, trace string, toc *TOC, read bool) *swiftUIInput {
	in := &swiftUIInput{skipped: !read}
	if !read {
		return in
	}
	export := func(schema string, consume func(io.Reader) error) error {
		timeout, err := exportBudget(ctx, exportTimeout(toc.DurationSec))
		if err == nil {
			err = streamTable(ctx, trace, schema, timeout, consume)
		}
		if err != nil {
			return fmt.Errorf("export %s: %w", schema, err)
		}
		return nil
	}
	t := newSwiftUITables()
	if in.err = export(swiftUIUpdatesSchema, t.readUpdates); in.err != nil {
		return in
	}
	in.tables = t
	if toc.hasSchema(swiftUICausesSchema) {
		if in.err = export(swiftUICausesSchema, t.readCauses); in.err != nil {
			t.Edges, t.HasCauses = nil, false
		}
	}
	return in
}

func runAnalyze(out io.Writer, args []string) int {
	trace, opts, code := parseAnalyzeArgs(args)
	if code != 0 {
		return code
	}
	if _, err := os.Stat(trace); err != nil {
		fmt.Fprintln(os.Stderr, "analyze:", err)
		return 2
	}

	// Stop the export's process group on Ctrl-C or the MCP server's SIGTERM.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
	defer stop()
	if opts.deadline > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, opts.deadline)
		defer cancel()
	}
	rep, err := analyzeTrace(ctx, trace, opts)
	if err != nil {
		fmt.Fprintln(os.Stderr, "analyze:", err)
		return 2
	}

	code = writeAnalyze(out, rep, opts.asJSON, opts.both)
	if opts.open {
		if _, err := ExecRun(context.Background(), 0, "open", trace); err != nil {
			fmt.Fprintln(os.Stderr, "analyze: open in Instruments:", err)
		}
	}
	return code
}

// writeAnalyze emits compact JSON (LLM-lean) and/or terse markdown. Returns
// the exit code (0 ok, 8 on output-write error — matching the rest of the
// toolkit; analysis succeeded, so the failure is purely I/O).
func writeAnalyze(out io.Writer, rep AnalyzeReport, asJSON, both bool) int {
	emitJSON := func() bool {
		enc := json.NewEncoder(out) // compact: no SetIndent
		if err := enc.Encode(rep); err != nil {
			fmt.Fprintln(os.Stderr, "analyze: write output:", err)
			return false
		}
		return true
	}
	switch {
	case both:
		fmt.Fprint(out, renderMarkdown(rep))
		fmt.Fprintln(out)
		if !emitJSON() {
			return 8
		}
	case asJSON:
		if !emitJSON() {
			return 8
		}
	default:
		fmt.Fprint(out, renderMarkdown(rep))
	}
	return 0
}
