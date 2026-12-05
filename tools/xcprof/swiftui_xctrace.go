package main

import (
	"errors"
	"fmt"
	"io"
	"strings"
)

// The xctrace side of the SwiftUI lane: the only code that knows the export's
// XML. It turns swiftui-updates and swiftui-causes rows into records, so the
// analysis in swiftui.go never sees a cell. Verified on Xcode 27.3 beta 2
// (27C5035i) against macOS and iPad recordings.
//
// Instruments colors a cause-graph node blue when the app's own code defines it
// and gray for the system. Views and @Observable state from a separately
// compiled, statically linked module are blue too (probe, 2026-12-05); the
// module column names the binary image, not the Swift module.

const (
	swiftUIUpdatesSchema = "swiftui-updates"
	swiftUICausesSchema  = "swiftui-causes"
)

// unknownEventID is the source-node-event-id of an edge whose source event
// xctrace did not record.
const unknownEventID = 4294967295

type outputState uint8

const (
	outputUnknown outputState = iota // downstream-events unresolved
	outputNone                       // the update changed nothing downstream
	outputSome
)

// swiftUIUpdate is one view body update.
type swiftUIUpdate struct {
	PID                 int
	TID                 int64
	ID                  int64
	StartNS, DurationNS int64
	Module, View        string
	App, Creation       bool
	Output              outputState
}

// swiftUIEdge is one cause-graph edge from an app-defined node.
type swiftUIEdge struct {
	PID                    int
	TimeNS                 int64
	SourceEvent, DestEvent int64
	Source, Dest           string
	SourceApp, DestApp     bool
}

// swiftUITables holds what the two tables say. Rows and RowsByPID count every
// swiftui-updates row, so an empty recording, a narrow window and the wrong
// process stay distinguishable.
type swiftUITables struct {
	Rows       int
	RowsByPID  map[int]int
	Updates    []swiftUIUpdate
	Edges      []swiftUIEdge
	HasCauses  bool
	Unresolved int
	// PreexistingByPID counts rows from views that existed before recording
	// started, which SwiftUI can't attribute to a view.
	PreexistingByPID map[int]int
}

// preexistingViewMarker is the view-name SwiftUI records for a view created
// before tracing started, such as a screen already built when xctrace attaches.
const preexistingViewMarker = "[unknown view: created before tracing started?]"

func newSwiftUITables() *swiftUITables {
	return &swiftUITables{RowsByPID: map[int]int{}, PreexistingByPID: map[int]int{}}
}

func (t *swiftUITables) readUpdates(r io.Reader) error {
	return t.eachRow(r, swiftUIUpdatesSchema, func(row map[string]*xnode) {
		pid := cellPID(row["process"])
		tid := cellInt(childNamed(row["thread"], "tid"))
		t.Rows++
		t.RowsByPID[pid]++
		if cellFmt(row["view-name"]) == preexistingViewMarker {
			t.PreexistingByPID[pid]++
		}
		if cellFmt(row["update-type"]) != "View Body Updates" {
			return
		}
		_, color := graphNode(row["cause-graph-node"])
		u := swiftUIUpdate{
			PID: pid, TID: tid, ID: cellInt(row["id"]), StartNS: cellInt(row["start"]), DurationNS: cellInt(row["duration"]),
			Module: cellFmt(row["module"]), View: cellFmt(row["view-name"]),
			App: color == "blue", Creation: cellFmt(row["category"]) == "Creation",
		}
		switch ds := row["downstream-events"]; {
		case ds == unresolvedNode:
			u.Output = outputUnknown
		case ds == nil:
			u.Output = outputNone
		default:
			u.Output = outputSome
		}
		t.Updates = append(t.Updates, u)
	})
}

func (t *swiftUITables) readCauses(r io.Reader) error {
	err := t.eachRow(r, swiftUICausesSchema, func(row map[string]*xnode) {
		src, srcColor := graphNode(row["source-node"])
		dest, destColor := graphNode(row["destination-node"])
		e := swiftUIEdge{
			PID: cellPID(row["process"]), TimeNS: cellInt(row["timestamp"]),
			SourceEvent: cellInt(row["source-node-event-id"]), DestEvent: cellInt(row["destination-node-event-id"]),
			Source: src, Dest: dest, SourceApp: srcColor == "blue", DestApp: destColor == "blue",
		}
		if e.SourceApp {
			t.Edges = append(t.Edges, e)
		}
	})
	t.HasCauses = err == nil
	return err
}

// eachRow decodes one table, skipping the per-update event lists and the
// backtraces the SwiftUI lane does not read, and calls fn with each row's cells
// keyed by column.
func (t *swiftUITables) eachRow(r io.Reader, schema string, fn func(row map[string]*xnode)) error {
	d := newRowDecoder(r, "cause-set", "backtrace")
	for n := 1; ; n++ {
		cells, err := d.next()
		if errors.Is(err, io.EOF) {
			t.Unresolved += d.unresolved
			return nil
		}
		if err != nil {
			return fmt.Errorf("parse %s row %d: %w", schema, n, err)
		}
		row := make(map[string]*xnode, len(cells))
		for i, c := range cells {
			if i < len(d.cols) {
				row[d.cols[i]] = c
			}
		}
		fn(row)
	}
}

func cellFmt(n *xnode) string {
	if n == nil {
		return ""
	}
	return n.fmt
}

func cellInt(n *xnode) int64 {
	if n == nil {
		return 0
	}
	return atoi64(strings.TrimSpace(n.text))
}

// cellPID reads a <process> cell's nested <pid>.
func cellPID(n *xnode) int {
	if n == nil {
		return 0
	}
	for _, k := range n.kids {
		if k != nil && k.name == "pid" {
			return int(cellInt(k))
		}
	}
	return 0
}

// graphNode reads a cause-graph node: a typed-array whose first two fields are
// its label and color. The label comes from the field, not fmt, because generic
// type names contain the ", " that joins fmt's fields.
func graphNode(n *xnode) (label, color string) {
	if n == nil || len(n.kids) < 2 || n.kids[0] == nil || n.kids[1] == nil {
		return "", ""
	}
	return n.kids[0].fmt, n.kids[1].fmt
}
