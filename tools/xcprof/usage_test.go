package main

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// Every flag a subcommand registers must appear in the usage text, so `xcprof --help`
// never hides a flag the parser accepts.
func TestUsageListsEveryRegisteredFlag(t *testing.T) {
	re := regexp.MustCompile(`fs\.(?:StringVar|BoolVar|IntVar|Int64Var|DurationVar|String|Bool|Int64|Int|Uint|Float64|Duration|Var)\((?:&\w+, )?"([a-z][a-z0-9-]*)"`)
	var missing []string
	for _, file := range []string{"cmd_record.go", "cmd_analyze.go", "cmd_compare.go", "cmd_doctor.go"} {
		src, err := os.ReadFile(file)
		if err != nil {
			t.Fatalf("read %s: %v", file, err)
		}
		for _, m := range re.FindAllStringSubmatch(string(src), -1) {
			if !regexp.MustCompile(`--` + regexp.QuoteMeta(m[1]) + `\b`).MatchString(usage) {
				missing = append(missing, file+": --"+m[1])
			}
		}
	}
	if len(missing) > 0 {
		t.Errorf("usage omits registered flags: %s", strings.Join(missing, ", "))
	}
}
