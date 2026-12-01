# Axiom CLI Tools

Axiom's standalone command-line tools run on Apple Silicon Macs. The console, crash, and profiling tools are separate, **zero-dependency** Go modules. `axui` is a launcher plus adjacent archive parts that contain its signed runtime. The Swift tool `xcproject` pins Apple's `XcodeProjectFormat` library for structured JSON5 reads.

| Tool        | Purpose                                                                         |
| ----------- | ------------------------------------------------------------------------------- |
| `axbuild`   | Run a build or test; summarize errors and failed tests, keeping the full log    |
| `xclog`     | Capture simulator/device console output as structured JSON                      |
| `xcsym`     | Symbolicate and triage `.ips`, MetricKit, `.crash`, and `.xccrashpoint` crashes |
| `axui`      | Run scoped UI journeys, native simulator audits, and VoiceOver checks           |
| `xcprof`    | Record and analyze xctrace/Instruments CPU profiles                             |
| `xcproject` | Inspect either Xcode project format and verify captured effective settings      |

See [xcproject](xcproject/README.md) for its Swift build, license and inspection contract. The computed traversal renderer is built as part of axui and included in its signed runtime.

## Contributor requirements

### Argument-order independence (axiom-v9in)

Every subcommand of the Go tools **must** accept flags and positional arguments in any order. Both of these must behave identically:

```
xcsym crash --format=standard <file>
xcsym crash <file> --format=standard
```

Go's stdlib `flag` package stops parsing at the first positional, so flags placed after a positional are silently dropped. This is an arbitrary papercut for both human and LLM callers, so we remove it everywhere.

**How:** each module carries a copy of `parseInterspersed` in `args.go`. Replace the usual `fs.Parse(args)` + `fs.Arg(n)` pattern with it:

```go
positionals, err := parseInterspersed(fs, args)
if err != nil {
    return usageExitCode
}
// positionals holds the non-flag args in order; flags are set on fs regardless of position
```

`parseInterspersed` honors the `--` terminator (tokens after a literal `--` stay positionals), so launch-style commands that forward an argument list keep working.

The helper is **duplicated** per module rather than shared, because each tool is its own zero-dependency module — a shared package would mean a cross-module dependency. Keep the copies byte-for-byte identical; verify with:

```sh
cd tools && for t in xcsym xcprof; do diff -q xclog/args.go $t/args.go; done
```

This is enforced automatically: `pre-deploy.ts` §12g (run by `npm test` / CI) fails if the copies diverge.

**Test** – Each Go tool has at least one subcommand-level test proving `<cmd> <positional> --flag` and `<cmd> --flag <positional>` produce identical results. Add one when you add a subcommand.

### Token-lean output

These tools are consumed mostly by LLMs. Emit compact JSON / JSONL / terse markdown by default, never pretty-printed, without sacrificing quality.
