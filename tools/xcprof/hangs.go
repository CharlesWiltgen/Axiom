package main

import (
	"encoding/xml"
	"fmt"
	"slices"
	"sort"
	"strings"
)

// The potential-hangs table is the Hangs instrument's own record: one row per
// event with its start, duration, type, thread and process. Verified on Xcode
// 27.2 (27B52) and 27.3 beta 2 (27C5035i), which export byte-identical XML for
// the same trace.

// Hang is one event from the Hangs instrument. StartMS and DurationMS are whole
// milliseconds from the start of the run, truncated for display; window
// filtering uses the exact nanoseconds.
type Hang struct {
	StartMS    int64  `json:"start_ms"`
	DurationMS int64  `json:"duration_ms"`
	Type       string `json:"type"`
	Thread     string `json:"thread,omitempty"`
	Process    string `json:"process,omitempty"`
	PID        int    `json:"pid,omitempty"`
	startNS    int64
	durationNS int64
}

// HangsReport summarizes the hangs inside the analyzed window. Count and the
// totals cover every hang in the window; TopByDuration is capped at topN.
// ShorterEvents counts the window's sub-hang events (microhangs and briefer),
// which a template with a lower reporting threshold records.
type HangsReport struct {
	Count         int    `json:"count"`
	Severe        int    `json:"severe"`
	TotalMS       int64  `json:"total_ms"`
	LongestMS     int64  `json:"longest_ms"`
	TopByDuration []Hang `json:"top_by_duration"`
	ShorterEvents int    `json:"shorter_events,omitempty"`
}

const potentialHangsSchema = "potential-hangs"

// hangTypes classifies the values of Xcode's hang-type engineering type
// (DVTInstrumentsUtilities engineering_types.etypesdef). That file says older
// versions had other values; those are classified by duration instead.
// Apple calls everything above 500 ms a proper hang (WWDC 2023-10248) and gives
// no floor for a severe one, so an unknown type never counts as severe.
var hangTypes = map[string]hangKind{
	"Potential Interaction Delay": {},
	"Brief Unresponsiveness":      {},
	"Microhang":                   {},
	"Hang":                        {hang: true},
	"Severe Hang":                 {hang: true, severe: true},
	"Critical Hang":               {hang: true, severe: true},
}

type hangKind struct{ hang, severe bool }

const properHangNS = 500 * 1_000_000

func (h Hang) kind() hangKind {
	if kind, known := hangTypes[h.Type]; known {
		return kind
	}
	return hangKind{hang: h.durationNS > properHangNS}
}

type hangsResult struct {
	XMLName xml.Name  `xml:"trace-query-result"`
	Cols    []string  `xml:"node>schema>col>mnemonic"`
	Rows    []hangRow `xml:"node>row"`
}

type hangRow struct {
	Cells []xmlCell `xml:",any"`
}

// parseHangs resolves the potential-hangs export into events in table order. A
// schema-only export (the instrument ran and saw nothing) yields an empty slice.
func parseHangs(data []byte) ([]Hang, error) {
	var raw hangsResult
	if err := xml.Unmarshal(data, &raw); err != nil {
		return nil, fmt.Errorf("parse potential-hangs: %w", err)
	}
	for _, column := range []string{"start", "duration", "hang-type"} {
		if !slices.Contains(raw.Cols, column) {
			return nil, fmt.Errorf("parse potential-hangs: the table has no %s column", column)
		}
	}
	rows := make([][]xmlCell, len(raw.Rows))
	for i, r := range raw.Rows {
		rows[i] = r.Cells
	}
	hangs := make([]Hang, 0, len(rows))
	for _, rec := range resolveRows(raw.Cols, rows) {
		startNS, durationNS := atoi64(rec["start"].value), atoi64(rec["duration"].value)
		proc := rec["process"]
		hangs = append(hangs, Hang{
			StartMS:    startNS / 1_000_000,
			DurationMS: durationNS / 1_000_000,
			Type:       rec["hang-type"].value,
			Thread:     threadLabel(rec["thread"].fmt),
			Process:    splitProcessName(proc.fmt),
			PID:        proc.pid,
			startNS:    startNS,
			durationNS: durationNS,
		})
	}
	return hangs, nil
}

// threadLabel drops the process suffix xctrace appends to a thread's display
// name ("Main Thread (0x447d670) (hangapp, pid: 6272)"); the process has its
// own fields.
func threadLabel(fmtStr string) string {
	if i := strings.LastIndex(fmtStr, " ("); i >= 0 && strings.Contains(fmtStr[i:], "pid:") {
		return fmtStr[:i]
	}
	return fmtStr
}

// summarizeHangs keeps the events that overlap the window and reports the hangs
// among them longest first. The window is inclusive at whole-millisecond
// granularity, matching scopeByTime: endMS 0 runs to the end of the trace.
func summarizeHangs(events []Hang, startMS, endMS int64, topN int) HangsReport {
	var hangs []Hang
	rep := HangsReport{}
	for _, h := range events {
		// Divide rather than scale the bounds, which overflows for a huge window.
		if (h.startNS+h.durationNS)/1_000_000 < startMS || (endMS > 0 && h.startNS/1_000_000 > endMS) {
			continue
		}
		kind := h.kind()
		if !kind.hang {
			rep.ShorterEvents++
			continue
		}
		hangs = append(hangs, h)
		rep.TotalMS += h.DurationMS
		if kind.severe {
			rep.Severe++
		}
	}
	sort.SliceStable(hangs, func(i, j int) bool { return hangs[i].durationNS > hangs[j].durationNS })
	rep.Count = len(hangs)
	if len(hangs) > 0 {
		rep.LongestMS = hangs[0].DurationMS
	}
	if topN > 0 && len(hangs) > topN {
		hangs = hangs[:topN]
	}
	rep.TopByDuration = append([]Hang{}, hangs...)
	return rep
}
