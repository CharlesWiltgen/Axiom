package main

// Frame is a resolved backtrace frame (leaf-first within a Sample).
// UUID/Arch/LoadAddr come from the frame's <binary> and feed --dsym
// symbolication (matching the dSYM by UUID, then atos with the load address).
type Frame struct {
	Name       string `json:"name"`
	Addr       string `json:"addr,omitempty"`
	BinaryName string `json:"binary,omitempty"`
	BinaryPath string `json:"path,omitempty"`
	UUID       string `json:"uuid,omitempty"`
	Arch       string `json:"arch,omitempty"`
	LoadAddr   string `json:"load_addr,omitempty"`
}

// Sample is one CPU sample: a cpu-profile or time-profile row.
type Sample struct {
	TimeNS       int64   `json:"t_ns"`
	Weight       int64   `json:"weight"`
	ThreadName   string  `json:"thread,omitempty"`
	IsMainThread bool    `json:"main,omitempty"`
	PID          int     `json:"pid,omitempty"`
	TID          int64   `json:"tid,omitempty"`
	Frames       []Frame `json:"frames,omitempty"`
}
