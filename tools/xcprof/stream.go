package main

import (
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strconv"
	"syscall"
	"time"
)

// Large tables are read as a stream, one row at a time, with xctrace's id/ref
// deduplication resolved as definitions arrive: 10 s of a busy SwiftUI view
// exported 235K swiftui-updates rows as 933 MB of XML.

// xnode is one resolved value: an element's name, fmt, other attributes,
// chardata and children. A ref resolves to the node that defined the id, so
// equal values share one node.
type xnode struct {
	name, fmt, text string
	attrs           []xml.Attr
	kids            []*xnode
}

func (n *xnode) attr(name string) string {
	for _, a := range n.attrs {
		if a.Name.Local == name {
			return a.Value
		}
	}
	return ""
}

// unresolvedNode stands for a ref whose definition sits inside a skipped
// element, so a reader can tell "unknown" from the "no value" of <sentinel/>.
var unresolvedNode = &xnode{name: "unresolved"}

// rowDecoder yields an export's rows in order. The children of elements named
// in skip are not kept and their ids never registered: per-update event lists
// hold 8.4M of the 9.5M ids in that 933 MB export, and only other event lists
// refer to them.
type rowDecoder struct {
	dec        *xml.Decoder
	ids        map[uint32]*xnode
	skip       map[string]bool
	cols       []string
	schemas    int // schemas seen; a change means cols changed
	closed     bool
	unresolved int
}

func newRowDecoder(r io.Reader, skip ...string) *rowDecoder {
	d := &rowDecoder{dec: xml.NewDecoder(r), ids: map[uint32]*xnode{}, skip: map[string]bool{}}
	for _, s := range skip {
		d.skip[s] = true
	}
	return d
}

// columns returns the current schema's column mnemonics.
func (d *rowDecoder) columns() []string { return d.cols }

// next returns the next row's cells by column position (nil for <sentinel/>,
// unresolvedNode for an unresolved ref), io.EOF after a complete document, and
// io.ErrUnexpectedEOF when the output stops before </trace-query-result>.
func (d *rowDecoder) next() ([]*xnode, error) {
	for {
		tok, err := d.dec.RawToken()
		if errors.Is(err, io.EOF) && d.closed {
			return nil, io.EOF
		}
		if err != nil {
			return nil, unexpectedEOF(err)
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "schema":
				d.cols = nil
				d.schemas++
			case "mnemonic":
				n, err := d.node(t)
				if err != nil {
					return nil, err
				}
				d.cols = append(d.cols, n.text)
			case "row":
				return d.row()
			}
		case xml.EndElement:
			if t.Name.Local == "trace-query-result" {
				d.closed = true
			}
		}
	}
}

func (d *rowDecoder) row() ([]*xnode, error) {
	var cells []*xnode
	for {
		tok, err := d.dec.RawToken()
		if err != nil {
			return nil, unexpectedEOF(err)
		}
		switch t := tok.(type) {
		case xml.StartElement:
			n, err := d.node(t)
			if err != nil {
				return nil, err
			}
			cells = append(cells, n)
		case xml.EndElement:
			if t.Name.Local != "row" {
				return nil, fmt.Errorf("export XML: </%s> closes <row>", t.Name.Local)
			}
			return cells, nil
		}
	}
}

// node reads the element opened by se, registering every id it defines.
func (d *rowDecoder) node(se xml.StartElement) (*xnode, error) {
	var id, ref string
	n := &xnode{name: se.Name.Local}
	for _, a := range se.Attr {
		switch a.Name.Local {
		case "id":
			id = a.Value
		case "ref":
			ref = a.Value
		case "fmt":
			n.fmt = a.Value
		default:
			n.attrs = append(n.attrs, a)
		}
	}
	skip := d.skip[n.name] || ref != ""
	var open []string // element names inside a skipped element
	var text []byte
	for {
		tok, err := d.dec.RawToken()
		if err != nil {
			return nil, unexpectedEOF(err)
		}
		switch t := tok.(type) {
		case xml.StartElement:
			if skip {
				open = append(open, t.Name.Local)
				continue
			}
			kid, err := d.node(t)
			if err != nil {
				return nil, err
			}
			n.kids = append(n.kids, kid)
		case xml.CharData:
			if !skip {
				text = append(text, t...)
			}
		case xml.EndElement:
			if len(open) > 0 {
				if top := open[len(open)-1]; t.Name.Local != top {
					return nil, fmt.Errorf("export XML: </%s> closes <%s>", t.Name.Local, top)
				}
				open = open[:len(open)-1]
				continue
			}
			if t.Name.Local != n.name {
				return nil, fmt.Errorf("export XML: </%s> closes <%s>", t.Name.Local, n.name)
			}
			switch {
			case ref != "":
				def, ok := d.ids[parseID(ref)]
				if !ok {
					d.unresolved++
					return unresolvedNode, nil
				}
				return def, nil
			case n.name == "sentinel":
				return nil, nil
			}
			// Most leaf values print their fmt as their text; share one string.
			if string(text) == n.fmt {
				n.text = n.fmt
			} else {
				n.text = string(text)
			}
			if id != "" {
				d.ids[parseID(id)] = n
			}
			return n, nil
		}
	}
}

// parseID keys the id table by number: xctrace ids are decimal and stay well
// under 2^32 (9.5M in a 933 MB export). A malformed id maps to 0, which xctrace
// never assigns.
func parseID(s string) uint32 {
	n, err := strconv.ParseUint(s, 10, 32)
	if err != nil {
		return 0
	}
	return uint32(n)
}

// unexpectedEOF reports output that stopped mid-document as io.ErrUnexpectedEOF,
// whichever way the XML decoder phrased it.
func unexpectedEOF(err error) error {
	var syn *xml.SyntaxError
	if errors.Is(err, io.EOF) || (errors.As(err, &syn) && syn.Msg == "unexpected EOF") {
		return fmt.Errorf("export XML ended mid-table: %w", io.ErrUnexpectedEOF)
	}
	return err
}

// exportTimeout bounds one SwiftUI table export: XCPROF_EXEC_TIMEOUT (seconds)
// when set, else 30 s per recorded second with a 10 min floor. Measured: 41–81 s
// to export the updates of a 10 s recording.
func exportTimeout(recordedSec float64) time.Duration {
	return scaledTimeout(recordedSec, 30*time.Second, 10*time.Minute)
}

// cpuExportTimeout bounds one CPU table export: XCPROF_EXEC_TIMEOUT when set,
// else 10 s per recorded second with the buffered exports' 120 s floor.
// Measured: 9.5 s for the Time Profiler table of a 10 s recording.
func cpuExportTimeout(recordedSec float64) time.Duration {
	return scaledTimeout(recordedSec, 10*time.Second, 120*time.Second)
}

func scaledTimeout(recordedSec float64, perSec, floor time.Duration) time.Duration {
	if n, err := strconv.Atoi(os.Getenv("XCPROF_EXEC_TIMEOUT")); err == nil && n > 0 {
		return time.Duration(n) * time.Second
	}
	return max(floor, time.Duration(recordedSec*float64(perSec)))
}

// streamTable exports one table and hands its XML to consume as it arrives.
// Every table export goes through it; indirected so tests can feed fixtures.
var streamTable = func(ctx context.Context, trace, schema string, timeout time.Duration, consume func(io.Reader) error) error {
	return execStream(ctx, timeout, consume, "xcrun", "xctrace", "export", "--input", trace, "--xpath", tableXPath(schema))
}

// tableXPath selects a schema's table in run 1, the run parseTOC reads.
func tableXPath(schema string) string {
	return `/trace-toc/run[@number="1"]/data/table[@schema="` + schema + `"]`
}

// execStream runs a command in its own process group and passes its stdout to
// consume while it runs. Cancellation and timeout are reported as such. When
// consume stops early, the group is killed and consume's error returned; when
// the output ended mid-table, the command's own failure comes first.
func execStream(ctx context.Context, timeout time.Duration, consume func(io.Reader) error, name string, args ...string) error {
	cctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cmd := exec.CommandContext(cctx, name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = 5 * time.Second
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	cerr := consume(stdout)
	switch {
	case cerr == nil:
		_, _ = io.Copy(io.Discard, stdout)
	case !errors.Is(cerr, io.ErrUnexpectedEOF):
		cancel()
	}
	werr := cmd.Wait()
	failed := werr != nil || cerr != nil
	switch {
	case failed && errors.Is(ctx.Err(), context.DeadlineExceeded):
		return fmt.Errorf("%s stopped at the run's --deadline: %w", name, ctx.Err())
	case failed && ctx.Err() != nil:
		return fmt.Errorf("%s cancelled: %w", name, ctx.Err())
	case failed && errors.Is(cctx.Err(), context.DeadlineExceeded):
		return &TimeoutError{Cmd: name, Timeout: timeout}
	case cerr != nil && errors.Is(cerr, io.ErrUnexpectedEOF) && werr != nil:
		return fmt.Errorf("%s: %w: %s (%v)", name, werr, bytes.TrimSpace(stderr.Bytes()), cerr)
	case cerr != nil && stderr.Len() > 0:
		return fmt.Errorf("%w (%s stderr: %s)", cerr, name, bytes.TrimSpace(stderr.Bytes()))
	case cerr != nil:
		return cerr
	case werr != nil:
		return fmt.Errorf("%s: %w: %s", name, werr, bytes.TrimSpace(stderr.Bytes()))
	}
	return nil
}
