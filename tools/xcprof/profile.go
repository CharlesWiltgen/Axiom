package main

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"strings"
)

// CPU samples come from one of two tables with the same columns (time, thread,
// weight, stack): cpu-profile (CPU Profiler; weight is cycles) or time-profile
// (Time Profiler, which the SwiftUI template records; weight is the sampling
// interval in ns). Verified on Xcode 27.3 beta 2: Time Profiler recorded only
// Running samples, 100 µs each. Apple says the interval depends on the system
// profiled, so it is read from the data, never assumed.

const timeProfileSchema = "time-profile"

// cpuSchemas lists the CPU tables in order of preference.
var cpuSchemas = []string{cpuProfileSchema, timeProfileSchema}

// cpuRead is what one CPU table export holds. waiting counts samples left out
// because their thread was not running (Time Profiler's Record Waiting
// Threads); intervalNS is the per-sample weight when every sample has the same
// one, else 0.
type cpuRead struct {
	samples    []Sample
	waiting    int
	unresolved int
	intervalNS int64
}

// cpuInput is what analyzeTrace hands buildReport for the cpu family.
type cpuInput struct {
	source string // cpu-profile, time-profile, or "" when the trace has neither
	read   cpuRead
	err    error // the export failed; the other families stand
}

// readCPU streams a cpu-profile or time-profile export. Equal stacks share one
// Frame slice. Output with no bytes at all is an empty table, not an error.
func readCPU(r io.Reader) (cpuRead, error) {
	br := bufio.NewReader(r)
	if _, err := br.Peek(1); errors.Is(err, io.EOF) {
		return cpuRead{}, nil
	}
	d := newRowDecoder(br)
	stacks := map[*xnode][]Frame{}
	var out cpuRead
	uniform := true
	var at map[string]int
	schema := -1
	cell := func(cells []*xnode, col string) *xnode {
		if i, ok := at[col]; ok && i < len(cells) {
			return cells[i]
		}
		return nil
	}
	for n := 1; ; n++ {
		cells, err := d.next()
		if errors.Is(err, io.EOF) {
			out.unresolved = d.unresolved
			if !uniform || len(out.samples) == 0 {
				out.intervalNS = 0
			}
			return out, nil
		}
		if err != nil {
			return cpuRead{}, fmt.Errorf("parse CPU samples row %d: %w", n, err)
		}
		if schema != d.schemas {
			schema = d.schemas
			at = map[string]int{}
			for i, c := range d.cols {
				at[c] = i
			}
			var missing []string
			for _, c := range []string{"time", "thread", "weight", "stack"} {
				if _, ok := at[c]; !ok {
					missing = append(missing, c)
				}
			}
			if len(missing) > 0 {
				return cpuRead{}, fmt.Errorf("parse CPU samples: the table has no %s column", strings.Join(missing, ", "))
			}
		}
		if st := cell(cells, "thread-state"); st != nil && st != unresolvedNode && strings.TrimSpace(st.text) != "Running" {
			out.waiting++
			continue
		}
		thread := cell(cells, "thread")
		threadName := cellFmt(thread)
		pid := cellPID(cell(cells, "process"))
		if pid == 0 {
			pid = cellPID(childNamed(thread, "process"))
		}
		s := Sample{
			TimeNS:       cellInt(cell(cells, "time")),
			Weight:       cellInt(cell(cells, "weight")),
			ThreadName:   threadName,
			IsMainThread: strings.Contains(threadName, "Main Thread"),
			PID:          pid,
			TID:          cellInt(childNamed(thread, "tid")),
		}
		if stack := cell(cells, "stack"); stack != nil && stack != unresolvedNode {
			frames, ok := stacks[stack]
			if !ok {
				frames = stackFrames(stack)
				stacks[stack] = frames
			}
			s.Frames = frames
		}
		switch {
		case len(out.samples) == 0:
			out.intervalNS = s.Weight
		case s.Weight != out.intervalNS:
			uniform = false
		}
		out.samples = append(out.samples, s)
	}
}

// stackFrames reads a tagged-backtrace, leaf first. Frames sit directly under
// it or under a nested <backtrace>.
func stackFrames(stack *xnode) []Frame {
	kids := stack.kids
	if bt := childNamed(stack, "backtrace"); bt != nil {
		kids = bt.kids
	}
	frames := make([]Frame, 0, len(kids))
	for _, k := range kids {
		if k == nil || k == unresolvedNode || k.name != "frame" {
			continue
		}
		f := Frame{Name: k.attr("name"), Addr: k.attr("addr")}
		if b := childNamed(k, "binary"); b != nil {
			f.BinaryName, f.BinaryPath = b.attr("name"), b.attr("path")
			f.UUID, f.Arch, f.LoadAddr = b.attr("UUID"), b.attr("arch"), b.attr("load-addr")
		}
		frames = append(frames, f)
	}
	return frames
}

func childNamed(n *xnode, name string) *xnode {
	if n == nil {
		return nil
	}
	for _, k := range n.kids {
		if k != nil && k.name == name {
			return k
		}
	}
	return nil
}

// timeProfileNote states what Time Profiler figures mean, with the sampling
// interval when the samples share one.
func timeProfileNote(intervalNS int64) string {
	interval := "a sampling interval that varies"
	if intervalNS > 0 {
		interval = fmt.Sprintf("one sample per %s of a running thread", formatInterval(intervalNS))
	}
	return "CPU data is Time Profiler's (" + interval + "); frame % is the share of sampled time and ms is sampled time (samples × interval)"
}

func formatInterval(ns int64) string {
	switch {
	case ns%1_000_000 == 0:
		return fmt.Sprintf("%d ms", ns/1_000_000)
	case ns%1_000 == 0:
		return fmt.Sprintf("%d µs", ns/1_000)
	}
	return fmt.Sprintf("%d ns", ns)
}
