
# xcsym Reference (iOS/macOS Crash Symbolication)

xcsym symbolicates `.ips` (v1/v2), MetricKit (`MXCrashDiagnostic`), Apple's legacy `.crash` text reports, and Xcode Organizer `.xccrashpoint` bundles end-to-end and emits LLM-friendly JSON. It auto-detects format, discovers dSYMs from Archives/DerivedData/downloads, symbolicates frames via `atos`, categorizes the crash into a `pattern_tag`, and reports UUID/arch mismatches per image. Single binary, no dependencies beyond Xcode CLT.

`.crash` text is the format Xcode Organizer exposes when a user chooses "Show in Finder" on a TestFlight crash. `.xccrashpoint` bundles nest `.crash` files under `Filters/Filter_<id>/Logs/` (with optional `LocallySymbolicated/` siblings). Point xcsym at either the bundle path or the inner `.crash` directly — bundle inputs are walked automatically: the Filter dir with the most recent modification time wins, and the raw `.crash` is preferred over `LocallySymbolicated/`.

## Invocation

xcsym has two front-ends over the same engine — the CLI and MCP tools; use whichever your harness provides:

- **Claude Code** — `xcsym` is on PATH as a bare command (Axiom's session hook adds the plugin's `tools/` folder). Run `xcsym <subcommand>`; the examples below use this syntax. If `command -v xcsym` finds nothing (hooks off or `--bare`), substitute `<plugin-root>/tools/xcsym` in the examples, where `<plugin-root>` is two levels above the `Base directory for this skill:` path Claude Code printed when it loaded an Axiom skill. Report xcsym unavailable only if that file is missing.
- **Codex** — run `<plugin-root>/tools/xcsym`, where `<plugin-root>` is the directory containing `.codex-plugin/plugin.json` (also in Axiom's startup context), unless `command -v xcsym` confirms PATH availability; substitute that path in the examples. Check it is executable and run `--help` first. Codex also loads the MCP tools: prefer the binary, use them only if that check fails, and report the capability unavailable if neither works.
- **Pi** — the binaries ship in the Axiom clone but are not on PATH unless the user linked them; Axiom's Pi session context lists any that are. If `command -v xcsym` finds nothing, tell the user and point to the one-time setup at charleswiltgen.github.io/Axiom/start/pi-install#command-line-helpers rather than changing their PATH yourself.
- **MCP clients** — the seven `axiom_xcsym_*` tools below; your client may list them with a server prefix, such as `mcp__axiom__axiom_xcsym_crash`. Map each example's subcommand and flags to the tool's inputs instead of running a bare `xcsym`.

| CLI subcommand | MCP tool | Required input | Flags → params |
|---|---|---|---|
| `xcsym crash <file>` | `axiom_xcsym_crash` | `file` | `--format`→`format`, `--dsym`→`dsym`, `--dsym-paths`→`dsymPaths`, `--filter`→`filter`, `--no-symbolicate`→`noSymbolicate`, `--prefer-locally-symbolicated`→`preferLocallySymbolicated`, `--from-metrickit`→`fromMetrickit`, `--no-cache`→`noCache`, `--no-spotlight`→`noSpotlight`, `--no-defaults`→`noDefaults` |
| `xcsym verify <file>` | `axiom_xcsym_verify` | `file` | `--dsym`→`dsym`, `--dsym-paths`→`dsymPaths`, `--no-cache`→`noCache`, `--no-spotlight`→`noSpotlight`, `--no-defaults`→`noDefaults` |
| `xcsym find-dsym <uuid>` | `axiom_xcsym_find_dsym` | `uuid` | `--arch`→`arch`, `--dsym-paths`→`dsymPaths`, `--no-cache`→`noCache`, `--no-spotlight`→`noSpotlight`, `--no-defaults`→`noDefaults` |
| `xcsym list-dsyms` | `axiom_xcsym_list_dsyms` | — | `--source`→`source`, `--dsym-paths`→`dsymPaths` |
| `xcsym resolve --dsym <path> --load-addr <hex> <addr>...` | `axiom_xcsym_resolve` | `dsym`, `loadAddr`, `addresses` (array) | `--arch`→`arch` |
| `xcsym triage <corpus.jsonl>` | `axiom_xcsym_triage` | `file` | `--latest-version`→`latestVersion`, `--os-floor`→`osFloor`, `--min-users`→`minUsers` |
| `xcsym anonymize <file>` | `axiom_xcsym_anonymize` | `file` | `--output`→`output` |

Over MCP, crash and corpus inputs are file paths: there is no stdin (`-`), so save pasted crash text to a file first (or ask the user to). Pass absolute paths: relative ones resolve against the MCP server's working directory, which is also the only place the Frameworks dSYM scan looks, so pass the folders that hold the project's dSYMs (such as `Carthage/Build`; a repo root is walked in full, without that scan's 500ms limit) as `dsymPaths` to `crash`, `verify`, `find-dsym` or `list-dsyms`, never through the `XCSYM_DSYM_PATHS` environment variable. The server stops any call at 120s; if `crash`, `verify` or `find-dsym` time out, retry with `noDefaults` plus `dsymPaths`; `crash` and `verify` also take `dsym`. `crash` has no `output`; its report comes back in the response. Reports are always JSON (no `--human`). When the CLI exits non-zero after writing a report, the response is the report followed by a `(xcsym exit N: …)` line; route on N as the exit-code tables below describe; with no report, the response is `xcsym failed (exit N): …` text.

## When to Use

- **Triaging a new `.ips`** — full pipeline in one call, structured JSON out
- **TestFlight crashes** — paired with `xcsym verify` to diagnose UUID mismatches
- **MetricKit crashes** — write `MXCrashDiagnostic.jsonRepresentation()` to disk and run `crash`
- **Explaining why a crash is unsymbolicated** — `verify` tells you per-image UUID/arch mismatch
- **Inventorying local dSYMs** — `list-dsyms` enumerates archives + DerivedData
- **Scrubbing a user's crash for a fixture** — `anonymize` preserves dSYM UUIDs (correlation keys) while scrubbing PII

**Building an in-app crash reporter?** That's the CrashReportExtension framework, not xcsym — see `axiom-performance (skills/metrickit-ref.md Part 10)`.

**Do not use `xcsym crash` for hangs.** `crash` rejects `.ips` files with `bug_type=298` (exit 1, `"error":"hang_report"` on stdout). Use `xcsym triage` with `kind: "hang"` in the NormalizedReport for hang classification, or see `axiom-performance (skills/hang-diagnostics.md)` for single-hang investigation.

## Critical Best Practices

**Start with `crash`.** It runs the full pipeline (parse → discover dSYMs → symbolicate → categorize → emit JSON). Only reach for `resolve`, `find-dsym`, or `verify` when `crash` surfaces a specific problem.

**Read `pattern_tag` first.** It's the most compact signal about what kind of crash you're looking at. Map it to the agent's fix-guidance table before reading frames.

**Trust exit codes.** Non-zero codes say *why* symbolication was incomplete — don't assume a crashed call means the tool failed.

**Anonymize before committing a fixture.** The `anonymize` subcommand is format-aware (handles `.ips` v1/v2, MetricKit, and legacy `.crash` text) and intentionally preserves dSYM UUIDs so anonymized fixtures still symbolicate against your dSYMs.

## Subcommands

### crash — Full Pipeline

```bash
xcsym crash --format=summary <file>             # small tier (~2KB target, warns past 4KB)
xcsym crash --format=standard <file>            # default (~12KB target, warns past 50KB)
xcsym crash --format=full <file>                # all threads (warns past 100KB)
xcsym crash --from-metrickit <file>             # force MetricKit (skip auto-detect)
xcsym crash --dsym <path> <file>                # explicit dSYM (applies to every image)
xcsym crash --dsym-paths <a>:<b> <file>         # extra dSYM search roots
xcsym crash --no-symbolicate <file>             # skip atos; keep raw frames
xcsym crash --no-cache <file>                   # bypass UUID cache
xcsym crash --no-spotlight <file>               # skip mdfind lookups
xcsym crash --no-defaults <file>                # skip Archives/DerivedData/Downloads/Toolchain/Frameworks(cwd) walks (fast triage)
xcsym crash --output <path> <file>              # write JSON to a file
xcsym crash --human <file>                       # terse prose summary instead of JSON (for a person)
xcsym crash - < crash.ips                       # read from stdin (for pasted content)
xcsym crash crash.crash                         # legacy Apple text format (Organizer export)
xcsym crash Foo.xccrashpoint                    # Xcode Organizer bundle (auto-walks to inner .crash)
xcsym crash --filter 0.8.60-Any Foo.xccrashpoint  # bundle with multiple Filter_* dirs: pick the one whose name contains this substring (use a dash-bounded fragment to avoid matching "1.0" against "11.0.0")
xcsym crash --prefer-locally-symbolicated Foo.xccrashpoint  # use Logs/LocallySymbolicated/*.crash instead of raw
```

Accepted inputs: `.ips` (v1 and v2 JSON), MetricKit `MXCrashDiagnostic` JSON, Apple's legacy `.crash` text format, and `.xccrashpoint` directory bundles. The file extension doesn't matter for non-bundle inputs — format is auto-detected from content. The `.xccrashpoint` suffix is matched case-insensitively (APFS/HFS+ are case-insensitive by default). For `.xccrashpoint` bundles, xcsym walks `Filters/Filter_*/Logs/` and picks one `.crash` file: the Filter dir with the most recent modification time (override with `--filter <substring>` — substring, not segment-anchored, so prefer dash-bounded fragments like `0.8.60-Any`), raw copy preferred over `LocallySymbolicated/` (override with `--prefer-locally-symbolicated` to keep Xcode's atos output instead of re-symbolicating). The original bundle path is surfaced in `input.bundle` so consumers can tell where the resolved `.crash` came from.

**Unsupported input returns exit 2** with a structured JSON reject on stdout (`{"error":"unsupported_format", …}`) so agents can route on the error field instead of scraping stderr. See the Exit Codes section below.

**Output is compact JSON by default** (single-line, token-lean for LLM consumers); every report subcommand (`crash`, `resolve`, `find-dsym`, `list-dsyms`, `verify`) takes `--human` for a terse prose rendering, and `… | jq .` gives indented JSON. `anonymize` is the exception — its output is a crash document in the `.ips` wire format (compact header line + pretty payload), not a report, so it has no `--human`.

**Flags can precede or follow the file path.** Both `xcsym crash --format=summary <file>` and `xcsym crash <file> --format=summary` are accepted.

### verify — dSYM Match Diagnostics

```bash
xcsym verify <file>
xcsym verify <file> --dsym <path>
xcsym verify <file> --dsym-paths <a>:<b>
xcsym verify <file> --no-cache
xcsym verify <file> --no-spotlight
```

Reports which images are matched, mismatched (UUID or arch), and missing. Use when `crash` exits non-zero to pinpoint *which* dSYM is wrong. Takes the same inputs as `crash`, `.xccrashpoint` bundles included: it makes the default `.crash` pick (verify takes neither `--filter` nor `--prefer-locally-symbolicated`) and reports the bundle in `input.bundle`.

### resolve — Single-Address Resolution

```bash
xcsym resolve --dsym <path> --load-addr <hex> <addr>...
xcsym resolve --dsym /bin/ls --load-addr 0x100000000 0x10000aabb 0x10000bbcc
xcsym resolve --dsym <path> --load-addr <hex> --arch arm64 <addr>...
```

Hands raw addresses to `atos` against a specific dSYM. Useful for one-off address resolution outside a crash context.

### find-dsym — Locate dSYM by UUID

```bash
xcsym find-dsym <uuid>
xcsym find-dsym <uuid> --arch arm64
xcsym find-dsym <uuid> --dsym-paths <a>:<b>
xcsym find-dsym <uuid> --no-cache
xcsym find-dsym <uuid> --no-spotlight
```

Walks the same discovery chain as `crash` minus step 1 (`find-dsym` takes no `--dsym`) — see "dSYM Discovery Order" below for the authoritative order.

### list-dsyms — Inventory

```bash
xcsym list-dsyms
xcsym list-dsyms --source=archives      # only Archives
xcsym list-dsyms --source=deriveddata   # only DerivedData
xcsym list-dsyms --source=downloads
xcsym list-dsyms --source=toolchain
xcsym list-dsyms --source=frameworks
xcsym list-dsyms --source=env
xcsym list-dsyms --source=all           # default
xcsym list-dsyms --dsym-paths <a>:<b>
```

### triage — Corpus Classification

```bash
xcsym triage < corpus.jsonl                                    # read NormalizedReport JSONL from stdin
xcsym triage corpus.jsonl                                      # or from a file
xcsym triage --latest-version 2.1.1 < corpus.jsonl            # flag issues older than this version
xcsym triage --os-floor 26.0 < corpus.jsonl                   # flag issues below this OS floor
xcsym triage --min-users 5 < corpus.jsonl                     # flag issues with fewer affected users
xcsym triage --latest-version 2.1.1 --os-floor 26.0 --min-users 5 < corpus.jsonl  # all thresholds
```

Input: one NormalizedReport JSON object per line (JSONL). Each report describes one grouped issue from Sentry or App Store Connect — `provider`, `issue_id`, `kind` (`crash` or `hang`), `impact`, `threads[]` with `frames[]` where each frame carries `in_app`. See `axiom-shipping (skills/production-triage.md)` for the full schema and provider fetch workflow.

Output: a single TriageResult JSON object to stdout with:
- `summary` — total/crashes/hangs/skipped/clusters/flagged_noise/candidate_families
- `issues[]` — per-issue `pattern_tag`, `pattern_confidence`, `pattern_rule_id`, `cluster_key`, `cluster_confidence`, `noise_flags[]` (each `{class, rule_id, deprioritize_safety, reason}` — `deprioritize_safety` rates how safe acting on the flag is, NOT match strength), `top_frames`
- `clusters[]` — mechanical groupings by signature with `cluster_key`, `cluster_confidence`, `dominant_pattern_tag`, `issue_ids[]`, `total_users`, `total_events`
- `errors[]` — malformed or unclassifiable reports (run still exits 0)

**Network-free.** No symbolication, no dSYM discovery, no `atos`, no environment capture. Provider-symbolicated frames arrive via the NormalizedReport.

**Accepts hangs.** Unlike `xcsym crash`, `triage` accepts `kind: "hang"` and classifies them with `anr_idle_runloop` / `anr_main_thread_block` tags. The `noise.anr_suspension.v1` rule automatically flags idle-runloop hangs as likely background suspension false-positives.

**Exit codes:** 0 = success (including "some reports skipped" — see `errors[]`); 1 = usage error / unreadable stream / invalid flags; 8 = output write error. Never non-zero for "found noise."

### anonymize — Scrub PII for Fixtures

```bash
xcsym anonymize <file>                   # anonymized content to stdout (.ips, MetricKit, or .crash)
xcsym anonymize --output <path> <file>   # write to file
xcsym anonymize - < crash.ips            # read from stdin
```

**Scrubs:**
- Bundle IDs across every spelling (`bundle_id`, `bundleID`, `bundleIdentifier`, `CFBundleIdentifier`, `codeSigningID`, `coalitionName`)
- Process and app names (`procName`, `app_name`)
- User paths (`/Users/<name>/` → `/Users/REDACTED/`)
- `.app` names (word-boundary regex, so `com.apple.*` identifiers aren't mangled) and `.framework` names (anchored to end-of-string or `/`, so `com.framework.*` reverse-DNS segments aren't mangled)
- IPv4 and IPv6 addresses
- Device names and account IDs (`crashReporterKey`, `sessionID`, `incident_id`, `incident`, `deviceIdentifier`, `deviceUDID`, `userID`)
- Binary names inside `usedImages[].name` and MetricKit `binaryName`
- Foreign UUIDs in freeform strings (incident IDs, paths)
- `.crash` header keys that always carry PII: `Process`, `Identifier`, `Parent Process`, `Coalition`, `Terminating Process`, `Hardware Model`, `AppVariant` — rewritten to deterministic placeholders while preserving column padding so a human can sanity-check the result

**Preserves:**
- dSYM UUIDs — `slice_uuid`, `usedImages[].uuid`, MetricKit `binaryUUID` — so anonymized output still symbolicates against matching dSYMs
- Thread names (`threads[].name`, e.g. `com.apple.main-thread`) — Apple infrastructure labels, not PII; keeping them preserves debug context
- Library identifiers inside nested library structures (same rationale as thread names)
- Structural fields categorize and symbolicate rules depend on (exception type, codes, subtype, thread state, frame offsets)

## Output Schema

Top-level JSON emitted by `crash`:

```json
{
  "tool": "xcsym",
  "version": "0.1.0-dev",
  "format": "standard",
  "environment": {
    "atos_version": "...",
    "clt_version": "...",
    "xcode_path": "/Applications/Xcode.app"
  },
  "input": {
    "path": "testdata/crashes/ips_v2/swift_forced_unwrap.ips",
    "format": "ips_json_v2",  // one of: ips_json_v1 | ips_json_v2 | metrickit_json | apple_crash_text
    "bundle": "/path/to/Foo.xccrashpoint"  // omitted unless input was a .xccrashpoint bundle
  },
  "crash": {
    "app": { "name": "...", "version": "...", "bundle_id": "..." },
    "os": { "platform": "iOS", "version": "17.5", "is_simulator": false },
    "arch": "arm64",
    "exception": { "type": "EXC_BREAKPOINT", "codes": "0x1", "subtype": "...", "signal": "SIGTRAP" },
    "termination": { "namespace": "SIGNAL", "code": "0x5" },
    "pattern_tag": "swift_forced_unwrap",
    "pattern_confidence": "high",
    "pattern_rule_id": "R-swift-unwrap-01",
    "pattern_reason": "exception.subtype matched '...unexpectedly found nil...'",
    "crashed_thread": { "index": 0, "triggered": true, "frames": [...] },
    "other_threads_top_frames": [...],
    "all_threads": [...]
  },
  "images": { "matched": [...], "mismatched": [...], "missing": [...] },
  "images_summary": { "matched_count": 1, "mismatched_count": 0, "missing_count": 0 },
  "warnings": [],
  "size_warning": "report size 54321 bytes exceeds 51200 bytes; consider --format=summary for triage"
}
```

### Tiers

| Tier | Design target | Warns past | Contains |
|---|---|---|---|
| `summary` | ~2 KB | 4 KB | App, OS, exception, pattern_tag, crashed-thread top 5 frames, `images_summary` |
| `standard` | ~12 KB | 50 KB | + full crashed thread, other threads' top frames, `images` |
| `full` | n/a | 100 KB | + `all_threads` (every thread, every frame) |

Design targets are aspirational — small/typical crashes hit them. Real production crashes from framework-heavy apps regularly exceed them without indicating anything pathological (the `images` array dominates standard size: ~150–300 bytes per image × 45–150 images is typical). The warn threshold is what xcsym actually flags via `size_warning` in output.

## Exit Codes

Exit codes are subcommand-specific. Usage errors, tool errors, timeouts, and output errors are shared across all subcommands. Symbolication-specific codes (2/3/4/7) vary in meaning between `crash` and `verify`.

**Shared across all subcommands:**

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | Usage error (bad flags, missing required args) |
| 5 | Tool/discovery error (dwarfdump/atos failed, Spotlight failed, etc.) |
| 6 | Command timeout |
| 8 | Output write error (e.g., `--output` path unwritable) |

**`crash` — main-image-centric:**

| Code | Meaning | First thing to do |
|---|---|---|
| 0 | All images matched | — |
| 2 | Input not found / unreadable / unsupported format OR no dSYM found for the main image. The main image is the first used image: for `.ips` and `.crash` that's the crashed process's own executable (Apple's for `xctest`, a UI-test runner or `swiftpm-testing-helper`, so exit 2 is expected there; a Debug build's default `DEBUG_INFORMATION_FORMAT=dwarf` makes no dSYM either, yet its frames carried symbol, file and line because the build's intermediate files were on disk when the app crashed, measured); for MetricKit it's the first image met walking the first call stack from its leaf | Check the path exists. Expected for Apple executables and `dwarf` builds: check your own frames instead (`--format=standard` lists the whole crashed thread). For your own binary, fetch its dSYM or pass its folder in `--dsym-paths`, or rebuild with `DEBUG_INFORMATION_FORMAT=dwarf-with-dsym` (a `dwarf` build has none); then rerun with `--no-cache`, since the miss is cached for an hour |
| 3 | Main app UUID mismatch; only with an explicit `--dsym`, since discovery matches by UUID | `xcsym find-dsym <uuid>` against the exact UUID from the crash |
| 4 | Main app arch mismatch, including a discovered dSYM with the right UUID but the wrong slice | User is on a different slice (arm64e vs arm64); use `find-dsym --arch` |
| 7 | Main matched and other images missing/mismatched | Partial success — frames in images whose dSYMs matched symbolicate, the rest won't |

**`verify` — per-image-centric (note the 7 vs crash difference):**

| Code | Meaning |
|---|---|
| 2 | Input not found / unreadable / unsupported format, or an empty `.xccrashpoint` bundle (message on stderr) |
| 3 | Any image has a UUID mismatch with an explicitly-overridden dSYM |
| 4 | Any image has an arch-slice mismatch with its dSYM |
| 7 | Any missing images (with or without matches — NOT "main matched + others missing") |

**`find-dsym` — lookup-centric:**

| Code | Meaning |
|---|---|
| 0 | Match — dSYM located |
| 2 | Miss — nothing found across every discovery source |

**`resolve`:** 2 = the `--dsym` path does not exist; otherwise success/failure only (0/1/5/6/8).

**`anonymize`:** 2 = input not found or unreadable; otherwise 0/1/5/8.

**`list-dsyms`:** success/failure only (0/1/5/8); no symbolication-specific codes.

On hang input (`bug_type=298`), `crash` exits 1 after writing a JSON reject to stdout of shape `{"tool":"xcsym","error":"hang_report","message":"...","input":"...","routing":"..."}`. Route the user to hang-diagnostics when you see `"error":"hang_report"`. An EXC_RESOURCE report whose subtype says `NON-FATAL` or `WARNING` gets the same exit 1 with `"error":"non_fatal_resource"` (unless the SwiftUI update-loop rule fires, which lets it through as a crash): route it to `axiom-performance`.

On unsupported input (anything that isn't `.ips`, MetricKit, Apple `.crash` text, or a `.xccrashpoint` bundle), `crash` exits 2 after writing `{"tool":"xcsym","error":"unsupported_format","message":"...","input":"...","routing":"..."}` to stdout. The routing field names the accepted formats.

A `.xccrashpoint` directory that exists but doesn't contain `Filters/Filter_*/Logs/*.crash` is a **distinct** error — `crash` exits 2 with `{"error":"empty_bundle","routing":"..."}`. Agents should route the two cases separately: `unsupported_format` means the user gave xcsym the wrong file type; `empty_bundle` means the bundle is right but corrupt or stripped (re-export from Xcode Organizer).

If the resolver hits a real I/O error walking the bundle (permission denied, stale NFS handle, etc.), `crash` and `verify` exit 5 (tool error) rather than mislabeling the bundle as empty.

## Pattern Tag Catalog

Every `pattern_tag` xcsym can emit, with the rule that fires it:

| pattern_tag | Rule ID | Confidence | Signal |
|---|---|---|---|
| `swift_forced_unwrap` | R-swift-unwrap-01 | high | Subtype contains "unexpectedly found nil..." |
| `swift_concurrency_violation` | R-swift-conc-01 | high | `_swift_task_isCurrentExecutor` in subtype |
| `swift_fatal_error` | R-swift-fatal-01 | high | Swift runtime failure + `_fatalError` / `_preconditionFailure` / `_assertionFailure` sentinel frame |
| `zombie_or_heap_corruption` | R-zombie-01 | heuristic | `libgmalloc` / `NSZombie` image in the crashed thread |
| `stack_overflow` | R-stack-overflow-01 | heuristic | `KERN_PROTECTION_FAILURE` with fault within 1 page of SP |
| `bad_memory_access` | R-bad-access-01 | high | `EXC_BAD_ACCESS` with `KERN_INVALID_ADDRESS` |
| `illegal_instruction` | R-illegal-inst-01 | high | `EXC_BAD_INSTRUCTION` |
| `exc_guard` | R-exc-guard-01 | high | `EXC_GUARD` |
| `objc_exception` | R-objc-exc-01 | high | `EXC_CRASH`/SIGABRT with `objc_exception_throw` frame |
| `main_thread_checker_violation` | R-mtc-01 | high | `main_thread_checker.dylib` in crashed frames |
| `abort` | R-abort-01 | high | SIGABRT with `abort`/`__abort_with_payload` frame |
| `watchdog_termination` | R-watchdog-01 | high | Termination namespace FRONTBOARD/SPRINGBOARD/ASSERTIOND + code 0x8BADF00D |
| `user_force_quit` | R-user-quit-01 | high | FRONTBOARD + 0xDEADFA11 |
| `background_task_expired` | R-bg-expired-01 | high | code 0xBAADCA11 (any namespace) |
| `data_protection_violation` | R-data-prot-01 | high | code 0xdead10cc (any namespace) |
| `code_signing_killed` | R-code-sign-01 | high | code matches `0xc51bad0[0-9a-f]` (case-insensitive, any namespace) |
| `jetsam_oom` | R-jetsam-01 | high | `EXC_RESOURCE` with `MEMORY` subtype OR `termination.reason` contains `per-process-limit` / `vm-pageshortage` |
| `cpu_resource_fatal` | R-cpu-fatal-01 | high | `EXC_RESOURCE` CPU/WAKEUPS FATAL (excludes NON-FATAL) |
| `swiftui_update_loop` | R-swiftui-loop-01 | low | ≥100 consecutive `AG::Graph::update_*` frames from the top |
| `unclassified` | — | low | No rule matched — raw fields are in `pattern_reason` |

## dSYM Discovery Order

Source: `tools/xcsym/dsym.go`. Sources are tried first-hit-wins in this exact order:

1. **Explicit path** — `--dsym`; applies to every image, so with it the other images report a UUID mismatch instead of being searched
2. **UUID cache** — `~/Library/Caches/xcsym/uuid-index.json` (skip with `--no-cache`). A miss is remembered for an hour (`negative.json`); during that hour only `--dsym-paths` (or `XCSYM_DSYM_PATHS`) is searched for that UUID. A rebuild can keep the UUID (a `dwarf` → `dwarf-with-dsym` rebuild did, measured), so after rebuilding pass `--no-cache`, or the dSYM's folder in `--dsym-paths`
3. **Spotlight** — `mdfind 'com_apple_xcode_dsym_uuids == "<UUID>"'` (skip with `--no-spotlight`)
4. **Archives** — `~/Library/Developer/Xcode/Archives/**`
5. **DerivedData** — `~/Library/Developer/Xcode/DerivedData/**`
6. **Frameworks (cwd scan)** — walks the current working directory (no flag adds roots to this scan) for `*.xcframework`, `Carthage/Build`, and Pods layouts. Bounded by `XCSYM_FRAMEWORK_SCAN_TIMEOUT` (Go duration or integer seconds; default `500ms`) so an unrelated monorepo checkout can't stall discovery. An exhausted budget is swallowed as "no match" and the chain continues.
7. **Downloads** — `~/Downloads/**` (for drag-and-dropped `App.dSYM.zip` files)
8. **Toolchain** — current Xcode toolchain (system Swift dylibs bundled with Xcode.app)
9. **Extra roots** (source `env`) — `--dsym-paths` (colon-separated), searched last; without the flag, `XCSYM_DSYM_PATHS` instead. The flag replaces the variable rather than adding to it

Within a run, each root is walked once and each dSYM's UUIDs are read once, then reused for every later image. A framework scan its budget cut short is reused as far as it got, so later images don't search further in it; a read that was killed or never started is retried. `find-dsym` follows the same chain minus step 1 (it takes no `--dsym`). `list-dsyms --source=<name>` restricts scanning to a single root by name.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Exit 2, "main dSYM missing" | No archive for that UUID on this machine, or a miss from the last hour is cached | Download the archive from App Store Connect and rerun with `--no-cache` (the failed run cached the miss for an hour); or pass its location in `--dsym-paths`, which is searched even then (`XCSYM_DSYM_PATHS` applies only without that flag) |
| Exit 3, main UUID mismatch | Crash came from a different build than the archive on disk | `xcsym find-dsym <uuid>` against the exact UUID from the crash |
| Exit 4, main arch mismatch | arm64 vs arm64e slice mismatch | Pass `--arch` to `find-dsym`; verify the archive contains the slice |
| Exit 7, "main matched, others missing" | Third-party frameworks shipped without dSYMs | Expected for stripped dependencies; main app frames symbolicate |
| Exit 2 with `empty_bundle` on `.xccrashpoint` | Bundle has no `Filters/Filter_*/Logs/*.crash` (corrupt or stripped) | Pull a fresh export from Xcode Organizer; or point xcsym at a specific `.crash` inside the bundle |
| Exit 5 on `.xccrashpoint` (tool error) | Permission denied / stale mount walking `Filters/` | Check mount health and `ls -la Foo.xccrashpoint/Filters` |
| `.xccrashpoint` with multiple builds returns the wrong one | Default picks the Filter dir with the most recent modification time | Use `--filter <substring>` to select a specific build by version/platform — prefer dash-bounded fragments like `0.8.60-Any` |
| `pattern_tag="unclassified"` | No rule matched | Read `pattern_reason` for inspected fields; file a gap report |
| `size_warning` in output | Tier exceeded its warn threshold (4 KB summary / 50 KB standard / 100 KB full) | Switch to the next smaller tier — the warning text names it |
| `{"error":"hang_report"}` on stdout, exit 1 | `.ips` is a hang (`bug_type=298`), not a crash | Use hang-diagnostics skill; `crash` rejects hangs by design |
| `{"error":"non_fatal_resource"}` on stdout, exit 1 | `.ips` is an `EXC_RESOURCE` whose subtype says `NON-FATAL` or `WARNING` | Route to `axiom-performance`; not a crash |
| `crash`/`verify` takes tens of seconds on a long-lived dev machine | The first run reads every dSYM under the default roots (`~/Library/Developer/Xcode/DerivedData/**` above all) once: 401 dSYMs and a 71-image simulator crash took 19 s, measured. For an hour, later runs hit the cache for misses | Add `--no-defaults` to bypass all default search roots (Archives/DerivedData/Downloads/Toolchain/Frameworks(cwd)) — symbolicates from `--dsym`, the UUID cache, Spotlight and `--dsym-paths` (or `XCSYM_DSYM_PATHS` without it) only; add `--no-cache`/`--no-spotlight` to narrow further. Images found nowhere report Missing |

## Resources

**Skills**: axiom-tools (skills/xclog-ref.md), axiom-build (skills/lldb.md, skills/lldb-ref.md, skills/xcode-debugging.md), axiom-performance (skills/memory-debugging.md, skills/metrickit-ref.md, skills/hang-diagnostics.md), axiom-shipping (skills/testflight-triage.md, skills/production-triage.md, skills/app-store-diag.md, skills/app-store-submission.md)

**Agents**: crash-analyzer (single crash file: xcsym crash + pattern_tag → fix guidance), triage-analyzer (corpus triage: fetch Sentry/ASC → xcsym triage → ranked report), simulator-tester (auto-runs xcsym on crashes during test runs), test-failure-analyzer + test-debugger (symbolicate test-generated `.ips` artifacts), memory-auditor (correlates jetsam/heap-corruption tags with leak patterns), concurrency-auditor (correlates `swift_concurrency_violation` with @MainActor gaps), energy-auditor (correlates CPU/watchdog/background terminations with energy anti-patterns)

**Commands**: `axiom-analyze-crash` (single crash), `axiom-analyze-triage` (corpus triage)
