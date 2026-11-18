package main

import (
	"encoding/xml"
	"strings"
)

// Generic-cell tables (network-connection-stat, potential-hangs) deduplicate
// values with xctrace's id/ref scheme: the first occurrence of a value carries
// id="N" plus its content, and later cells point back with ref="N". Their cells
// are named by engineering type, not by column, so they are mapped to the
// schema's <col> mnemonics by position.

// xmlCell is one value cell. Children captures nested elements (a <process>'s
// <pid>, a <formatted-label>'s parts) so id registration can recurse and never
// miss a definition that a later ref points at.
type xmlCell struct {
	XMLName  xml.Name
	ID       string    `xml:"id,attr"`
	Ref      string    `xml:"ref,attr"`
	Fmt      string    `xml:"fmt,attr"`
	Value    string    `xml:",chardata"`
	Children []xmlCell `xml:",any"`
}

// rcell is a resolved cell: fmt for display fields (protocol, addresses), value
// (raw chardata) for exact counters, pid lifted from a nested <pid>.
type rcell struct {
	fmt   string
	value string
	pid   int
}

func toRcell(c xmlCell) rcell {
	r := rcell{fmt: c.Fmt, value: strings.TrimSpace(c.Value)}
	for _, ch := range c.Children {
		if ch.XMLName.Local == "pid" {
			r.pid = atoiSafe(strings.TrimSpace(ch.Value))
			if r.pid == 0 {
				r.pid = atoiSafe(ch.Fmt)
			}
		}
	}
	return r
}

// resolveRows resolves every row's cells through the id/ref table and keys
// them by the schema's column mnemonics. Every id is registered (recursively)
// before any ref is resolved: xctrace declares an id before referring to it,
// but the full pre-pass makes that ordering a non-assumption.
func resolveRows(cols []string, rows [][]xmlCell) []map[string]rcell {
	idtab := map[string]rcell{}
	var register func(c xmlCell)
	register = func(c xmlCell) {
		if c.ID != "" {
			idtab[c.ID] = toRcell(c)
		}
		for _, ch := range c.Children {
			register(ch)
		}
	}
	for _, cells := range rows {
		for _, c := range cells {
			register(c)
		}
	}
	records := make([]map[string]rcell, 0, len(rows))
	for _, cells := range rows {
		rec := make(map[string]rcell, len(cols))
		for i, c := range cells {
			if i >= len(cols) {
				break
			}
			if c.Ref != "" {
				rec[cols[i]] = idtab[c.Ref]
			} else {
				rec[cols[i]] = toRcell(c)
			}
		}
		records = append(records, rec)
	}
	return records
}
