package main

import (
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"io"
	"reflect"
	"strings"
	"testing"
	"time"
)

// shape is a comparable projection of a resolved cell: its element name, fmt,
// extra attributes, chardata and children, so tests compare whole structures in
// one assertion.
type shape struct {
	Name, Fmt, Text string
	Attrs           map[string]string
	Kids            []shape
}

func shapeOf(n *xnode) shape {
	if n == nil {
		return shape{}
	}
	s := shape{Name: n.name, Fmt: n.fmt, Text: n.text}
	for _, a := range n.attrs {
		if s.Attrs == nil {
			s.Attrs = map[string]string{}
		}
		s.Attrs[a.Name.Local] = a.Value
	}
	for _, k := range n.kids {
		s.Kids = append(s.Kids, shapeOf(k))
	}
	return s
}

type decoded struct {
	Cols       []string
	Rows       [][]shape
	Unresolved int
}

func decodeAll(doc string, skip ...string) (decoded, error) {
	d := newRowDecoder(strings.NewReader(doc), skip...)
	var out decoded
	for {
		cells, err := d.next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return out, err
		}
		row := make([]shape, len(cells))
		for i, c := range cells {
			row[i] = shapeOf(c)
		}
		out.Rows = append(out.Rows, row)
	}
	out.Cols, out.Unresolved = d.columns(), d.unresolved
	return out, nil
}

const refDoc = `<?xml version="1.0"?>
<trace-query-result><node xpath='x'><schema name="t"><col><mnemonic>a</mnemonic></col><col><mnemonic>b</mnemonic></col><col><mnemonic>c</mnemonic></col></schema>
<row><string id="1" fmt="one">one</string><typed-array id="2" fmt="V.body, blue"><string id="3" fmt="V.body">V.body</string><string id="4" fmt="blue">blue</string></typed-array><cause-set id="5" fmt="2 events"><uint64 id="6" fmt="7">7</uint64><uint64 id="7" fmt="8">8</uint64></cause-set></row>
<row><string ref="1"/><typed-array id="8" fmt="W.body, blue"><string id="9" fmt="W.body">W.body</string><string ref="4"/></typed-array><sentinel/></row>
<row><string ref="3"/><typed-array ref="2"/><cause-set ref="5"/></row>
</node></trace-query-result>`

func TestRowDecoderResolvesRefsAndSkipsListedElements(t *testing.T) {
	vBody := shape{Name: "typed-array", Fmt: "V.body, blue", Kids: []shape{
		{Name: "string", Fmt: "V.body", Text: "V.body"}, {Name: "string", Fmt: "blue", Text: "blue"}}}
	events := shape{Name: "cause-set", Fmt: "2 events"}
	want := decoded{
		Cols: []string{"a", "b", "c"},
		Rows: [][]shape{
			{{Name: "string", Fmt: "one", Text: "one"}, vBody, events},
			{{Name: "string", Fmt: "one", Text: "one"}, {Name: "typed-array", Fmt: "W.body, blue", Kids: []shape{
				{Name: "string", Fmt: "W.body", Text: "W.body"}, {Name: "string", Fmt: "blue", Text: "blue"}}}, {}},
			{{Name: "string", Fmt: "V.body", Text: "V.body"}, vBody, events},
		},
	}
	got, err := decodeAll(refDoc, "cause-set")
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("decoded %+v, %v\nwant    %+v", got, err, want)
	}
}

// A ref into a skipped element's children reads as the unresolved marker, never
// as the missing value a <sentinel/> means.
func TestRowDecoderMarksRefsIntoSkippedElements(t *testing.T) {
	doc := strings.Replace(refDoc, `<string ref="3"/>`, `<string ref="6"/>`, 1)
	got, err := decodeAll(doc, "cause-set")
	if err != nil {
		t.Fatal(err)
	}
	if res := []any{got.Rows[2][0], got.Rows[1][2], got.Unresolved}; !reflect.DeepEqual(res, []any{shape{Name: "unresolved"}, shape{}, 1}) {
		t.Errorf("unresolved ref, sentinel, count = %v; want the marker, an empty cell, 1", res)
	}
}

func TestRowDecoderKeepsChildrenAndAttributesUnlessSkipped(t *testing.T) {
	doc := `<trace-query-result><node><schema><col><mnemonic>bt</mnemonic></col></schema>
<row><backtrace id="1"><frame id="2" name="f()" addr="0x10"><binary id="3" name="App" UUID="U-1" load-addr="0x0"/></frame></backtrace></row>
</node></trace-query-result>`
	frame := shape{Name: "frame", Attrs: map[string]string{"name": "f()", "addr": "0x10"}, Kids: []shape{
		{Name: "binary", Attrs: map[string]string{"name": "App", "UUID": "U-1", "load-addr": "0x0"}}}}
	kept, err := decodeAll(doc)
	if err != nil {
		t.Fatal(err)
	}
	skipped, err := decodeAll(doc, "backtrace")
	if err != nil {
		t.Fatal(err)
	}
	got := [][]shape{kept.Rows[0], skipped.Rows[0]}
	want := [][]shape{{{Name: "backtrace", Kids: []shape{frame}}}, {{Name: "backtrace"}}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("kept, skipped = %+v\nwant           %+v", got, want)
	}
}

// Each <schema> starts a new column list, so a second table never inherits the
// first table's columns.
func TestRowDecoderResetsColumnsPerSchema(t *testing.T) {
	doc := `<trace-query-result><node><schema><col><mnemonic>a</mnemonic></col><col><mnemonic>b</mnemonic></col></schema><row><string fmt="1"/><string fmt="2"/></row></node>
<node><schema><col><mnemonic>x</mnemonic></col></schema><row><string fmt="3"/></row></node></trace-query-result>`
	got, err := decodeAll(doc)
	if err != nil {
		t.Fatal(err)
	}
	if res := []any{got.Cols, len(got.Rows)}; !reflect.DeepEqual(res, []any{[]string{"x"}, 2}) {
		t.Errorf("columns, rows = %v, want [x], 2", res)
	}
}

func TestRowDecoderRejectsMalformedOrTruncatedXML(t *testing.T) {
	cases := map[string]string{
		"mismatched tag":           `<trace-query-result><node><row><string id="1">x</row></node></trace-query-result>`,
		"mismatch in skipped list": `<trace-query-result><node><row><cause-set><a>1</b></cause-set></row></node></trace-query-result>`,
		"cut after a complete row": `<trace-query-result><node><schema><col><mnemonic>a</mnemonic></col></schema><row><string fmt="1"/></row>`,
		"empty output":             ``,
		"cut inside a row":         `<trace-query-result><node><row><string fmt="1"/>`,
	}
	for name, doc := range cases {
		if _, err := decodeAll(doc, "cause-set"); err == nil {
			t.Errorf("%s: decoded without error", name)
		}
	}
	for _, name := range []string{"cut after a complete row", "empty output", "cut inside a row"} {
		if _, err := decodeAll(cases[name], "cause-set"); !errors.Is(err, io.ErrUnexpectedEOF) {
			t.Errorf("%s: error %v, want io.ErrUnexpectedEOF", name, err)
		}
	}
}

// The streaming decoder must agree with resolveRows, the buffered resolver the
// hangs and network parsers use, on a real export.
func TestRowDecoderMatchesResolveRowsOnHangsExport(t *testing.T) {
	data := loadFixture(t, "potential-hangs.xml")
	var raw hangsResult
	if err := xml.Unmarshal(data, &raw); err != nil {
		t.Fatal(err)
	}
	rows := make([][]xmlCell, len(raw.Rows))
	for i, r := range raw.Rows {
		rows[i] = r.Cells
	}
	var want []map[string]string
	for _, rec := range resolveRows(raw.Cols, rows) {
		m := map[string]string{}
		for k, v := range rec {
			m[k] = v.fmt + "|" + v.value
		}
		want = append(want, m)
	}
	d := newRowDecoder(bytes.NewReader(data))
	var got []map[string]string
	for {
		cells, err := d.next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		m := map[string]string{}
		for i, c := range cells {
			if c != nil {
				m[d.columns()[i]] = c.fmt + "|" + strings.TrimSpace(c.text)
			}
		}
		got = append(got, m)
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("streaming rows %v\nbuffered rows  %v", got, want)
	}
}

func readAll(r io.Reader) error {
	_, err := io.ReadAll(r)
	return err
}

func decodeRows(r io.Reader) error {
	d := newRowDecoder(r)
	for {
		if _, err := d.next(); err != nil {
			if errors.Is(err, io.EOF) {
				return nil
			}
			return err
		}
	}
}

func TestExecStreamDeliversStdout(t *testing.T) {
	var got []byte
	err := execStream(context.Background(), 10*time.Second, func(r io.Reader) error {
		var rerr error
		got, rerr = io.ReadAll(r)
		return rerr
	}, "/bin/echo", "streamed")
	if err != nil || string(got) != "streamed\n" {
		t.Errorf("execStream = %q, %v; want \"streamed\\n\", nil", got, err)
	}
}

// A consumer that stops early must end the command, including a child holding
// the pipe, rather than leave it writing into a pipe nobody reads.
func TestExecStreamStopsCommandWhenConsumerStops(t *testing.T) {
	stop := errors.New("consumer done")
	for _, argv := range [][]string{{"/usr/bin/yes"}, {"/bin/sh", "-c", "/usr/bin/yes & wait"}} {
		done := make(chan error, 1)
		go func() {
			done <- execStream(context.Background(), 30*time.Second, func(r io.Reader) error {
				_, _ = r.Read(make([]byte, 16))
				return stop
			}, argv[0], argv[1:]...)
		}()
		select {
		case err := <-done:
			if !errors.Is(err, stop) {
				t.Errorf("%v: execStream = %v, want the consumer's error", argv, err)
			}
		case <-time.After(10 * time.Second):
			t.Errorf("%v: execStream still running after 10s", argv)
		}
	}
}

func TestExecStreamReportsCommandFailures(t *testing.T) {
	cases := []struct {
		name    string
		consume func(io.Reader) error
		argv    []string
		want    string
	}{
		{"exit with stderr", readAll, []string{"/bin/sh", "-c", "echo boom >&2; exit 3"}, "boom"},
		{"killed mid-table, no stderr", decodeRows, []string{"/bin/sh", "-c", `printf '<trace-query-result><node><row>'; kill -9 $$`}, "signal: killed"},
		// Output that ends mid-table is not killed: the command's own exit and
		// stderr, written after it closed stdout, are what explain it.
		{"stdout closed mid-table, then a failure", decodeRows,
			[]string{"/bin/sh", "-c", `printf '<trace-query-result><node>'; exec 1>&-; sleep 0.3; echo crashed >&2; exit 4`}, "exit status 4: crashed"},
	}
	for _, c := range cases {
		err := execStream(context.Background(), 10*time.Second, c.consume, c.argv[0], c.argv[1:]...)
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: execStream = %v, want an error containing %q", c.name, err, c.want)
		}
	}
}

func TestExecStreamTimeoutAndCancellation(t *testing.T) {
	err := execStream(context.Background(), 200*time.Millisecond, decodeRows, "/bin/sleep", "5")
	if !IsTimeoutError(err) {
		t.Errorf("timeout: execStream = %v, want a TimeoutError", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(200*time.Millisecond, cancel)
	err = execStream(ctx, 10*time.Second, decodeRows, "/bin/sh", "-c", `printf '<trace-query-result><node>'; sleep 5`)
	if err == nil || !errors.Is(err, context.Canceled) {
		t.Errorf("cancel: execStream = %v, want context.Canceled", err)
	}
}
