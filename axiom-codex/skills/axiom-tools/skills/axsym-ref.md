
# axsym Reference (iOS/macOS Crash Symbolication)

axsym symbolicates `.ips` (v1/v2), MetricKit (`MXCrashDiagnostic`), Apple's legacy `.crash` text reports, and Xcode Organizer `.xccrashpoint` bundles end-to-end and emits LLM-friendly JSON. It auto-detects format, discovers dSYMs from Archives/DerivedData/downloads, symbolicates frames via `atos`, categorizes the crash into a `pattern_tag`, and reports UUID/arch mismatches per image. Single binary, no dependencies beyond Xcode CLT.

`.crash` text is the format Xcode Organizer exposes when a user chooses "Show in Finder" on a TestFlight crash. `.xccrashpoint` bundles nest `.crash` files under `Filters/Filter_<id>/Logs/` (with optional `LocallySymbolicated/` siblings). Point axsym at either the bundle path or the inner `.crash` directly — bundle inputs are walked automatically: the Filter dir with the most recent modification time wins, and the raw `.crash` is preferred over `LocallySymbolicated/`.

axsym replaced xcsym with the same subcommands and flags: the `xcsym` command is now `axsym`, and each MCP tool kept its name with the new prefix (`axiom_xcsym_crash` is now `axiom_axsym_crash`).

## Invocation

axsym has two front-ends over the same engine — the CLI and MCP tools; use whichever your harness provides:

- **Claude Code** — `axsym` is on PATH as a bare command (Axiom's session hook adds the plugin's `tools/` folder). Run `axsym <subcommand>`; the examples below use this syntax. If `command -v axsym` finds nothing (hooks off or `--bare`), substitute `<plugin-root>/tools/axsym` in the examples, where `<plugin-root>` is two levels above the `Base directory for this skill:` path Claude Code printed when it loaded an Axiom skill. Report axsym unavailable only if that file is missing.
- **Codex** — run `<plugin-root>/tools/axsym`, where `<plugin-root>` is the directory containing `.codex-plugin/plugin.json` (also in Axiom's startup context), unless `command -v axsym` confirms PATH availability; substitute that path in the examples. Check it is executable and run `--help` first. Codex also loads the MCP tools: prefer the binary, use them only if that check fails, and report the capability unavailable if neither works.
- **Pi** — the binaries ship in the Axiom clone but are not on PATH unless the user linked them; Axiom's Pi session context lists any that are. If `command -v axsym` finds nothing, tell the user and point to the one-time setup at charleswiltgen.github.io/Axiom/start/pi-install#command-line-helpers rather than changing their PATH yourself.
- **MCP clients** — the seven `axiom_axsym_*` tools below; your client may list them with a server prefix, such as `mcp__axiom__axiom_axsym_crash`. Map each example's subcommand and flags to the tool's inputs instead of running a bare `axsym`.

| CLI subcommand | MCP tool | Required input | Flags → params |
|---|---|---|---|
| `axsym crash <file>` | `axiom_axsym_crash` | `file` | `--format`→`format`, `--dsym`→`dsym`, `--dsym-paths`→`dsymPaths`, `--filter`→`filter`, `--no-symbolicate`→`noSymbolicate`, `--prefer-locally-symbolicated`→`preferLocallySymbolicated`, `--from-metrickit`→`fromMetrickit`, `--no-cache`→`noCache`, `--no-spotlight`→`noSpotlight`, `--no-defaults`→`noDefaults` |
| `axsym verify <file>` | `axiom_axsym_verify` | `file` | `--dsym`→`dsym`, `--dsym-paths`→`dsymPaths`, `--no-cache`→`noCache`, `--no-spotlight`→`noSpotlight`, `--no-defaults`→`noDefaults` |
| `axsym find-dsym <uuid>` | `axiom_axsym_find_dsym` | `uuid` | `--arch`→`arch`, `--dsym-paths`→`dsymPaths`, `--no-cache`→`noCache`, `--no-spotlight`→`noSpotlight`, `--no-defaults`→`noDefaults` |
| `axsym list-dsyms` | `axiom_axsym_list_dsyms` | — | `--source`→`source`, `--dsym-paths`→`dsymPaths` |
| `axsym resolve --dsym <path> --load-addr <hex> <addr>...` | `axiom_axsym_resolve` | `dsym`, `loadAddr`, `addresses` (array) | `--arch`→`arch` |
| `axsym triage <corpus.jsonl>` | `axiom_axsym_triage` | `file` | `--latest-version`→`latestVersion`, `--os-floor`→`osFloor`, `--min-users`→`minUsers` |
| `axsym anonymize <file>` | `axiom_axsym_anonymize` | `file` | `--output`→`output` |

Over MCP, crash and corpus inputs are file paths: there is no stdin (`-`), so save pasted crash text to a file first (or ask the user to). Pass absolute paths: relative ones resolve against the MCP server's working directory, which is also the only place the Frameworks dSYM scan looks, so pass the folders that hold the project's dSYMs (such as `Carthage/Build`; a repo root is walked in full, without that scan's 500ms limit) as `dsymPaths` to `crash`, `verify`, `find-dsym` or `list-dsyms`, never through the `AXSYM_DSYM_PATHS` environment variable. The server stops any call at 120s (`AXIOM_AXSYM_TIMEOUT`, in seconds, raises it); if `crash`, `verify` or `find-dsym` time out, retry with `noDefaults` plus `dsymPaths`; `crash` and `verify` also take `dsym`. `crash` has no `output`; its report comes back in the response. Reports are always JSON (no `--human`). When the CLI exits non-zero after writing a report, the response is the report followed by a `(axsym exit N: …)` line; route on N as the exit-code tables below describe; with no report, the response is `axsym failed (exit N): …` text.

## When to Use

- **Triaging a new `.ips`** — full pipeline in one call, structured JSON out
- **TestFlight crashes** — paired with `axsym verify` to diagnose UUID mismatches
- **MetricKit crashes** — write `MXCrashDiagnostic.jsonRepresentation()` to disk and run `crash`
- **Explaining why a crash is unsymbolicated** — `verify` tells you per-image UUID/arch mismatch
- **Inventorying local dSYMs** — `list-dsyms` enumerates archives + DerivedData
- **Scrubbing a user's crash for a fixture** — `anonymize` preserves dSYM UUIDs (correlation keys) while scrubbing PII

**Building an in-app crash reporter?** That's the CrashReportExtension framework, not axsym — see `axiom-performance (skills/metrickit-ref.md Part 10)`.

**Do not use `axsym crash` for hangs.** It analyzes crashes and doesn't recognize hang reports. (`bug_type` 298 isn't a hang: it's Apple's JetsamEvent report, a memory kill.) Use `axsym triage` with `kind: "hang"` in the NormalizedReport for hang classification, or see `axiom-performance (skills/hang-diagnostics.md)` for single-hang investigation.

## Critical Best Practices

**Start with `crash`.** It runs the full pipeline (parse → discover dSYMs → symbolicate → categorize → emit JSON). Only reach for `resolve`, `find-dsym`, or `verify` when `crash` surfaces a specific problem.

**Read `pattern_tag` first.** It's the most compact signal about what kind of crash you're looking at. Map it to the agent's fix-guidance table before reading frames.

**Trust exit codes.** Non-zero codes say *why* symbolication was incomplete — don't assume a crashed call means the tool failed.

**Anonymize before committing a fixture.** The `anonymize` subcommand is format-aware (handles `.ips` v1/v2, MetricKit, and legacy `.crash` text) and intentionally preserves dSYM UUIDs so anonymized fixtures still symbolicate against your dSYMs.

## Subcommands

### crash — Full Pipeline

```bash
axsym crash --format=summary <file>             # small tier (~2KB target, warns past 4KB)
axsym crash --format=standard <file>            # default (~12KB target, warns past 50KB)
axsym crash --format=full <file>                # all threads (warns past 100KB)
axsym crash --from-metrickit <file>             # force MetricKit (skip auto-detect)
axsym crash --dsym <path> <file>                # explicit dSYM (applies to every image)
axsym crash --dsym-paths <a>:<b> <file>         # extra dSYM search roots
axsym crash --no-symbolicate <file>             # skip atos; keep raw frames
axsym crash --no-cache <file>                   # bypass UUID cache
axsym crash --no-spotlight <file>               # skip mdfind lookups
axsym crash --no-defaults <file>                # skip Archives/DerivedData/Downloads/Toolchain/Frameworks(cwd) walks (fast triage)
axsym crash --output <path> <file>              # write JSON to a file
axsym crash --human <file>                       # terse prose summary instead of JSON (for a person)
axsym crash - < crash.ips                       # read from stdin (for pasted content)
axsym crash crash.crash                         # legacy Apple text format (Organizer export)
axsym crash Foo.xccrashpoint                    # Xcode Organizer bundle (auto-walks to inner .crash)
axsym crash --filter 0.8.60-Any Foo.xccrashpoint  # bundle with multiple Filter_* dirs: pick the one whose name contains this substring (use a dash-bounded fragment to avoid matching "1.0" against "11.0.0")
axsym crash --prefer-locally-symbolicated Foo.xccrashpoint  # use Logs/LocallySymbolicated/*.crash instead of raw
```

Accepted inputs: `.ips` (v1 and v2 JSON), MetricKit `MXCrashDiagnostic` JSON, Apple's legacy `.crash` text format, and `.xccrashpoint` directory bundles. The file extension doesn't matter for non-bundle inputs — format is auto-detected from content. The `.xccrashpoint` suffix is matched case-insensitively (APFS/HFS+ are case-insensitive by default). For `.xccrashpoint` bundles, axsym walks `Filters/Filter_*/Logs/` and picks one `.crash` file: the Filter dir with the most recent modification time (override with `--filter <substring>` — substring, not segment-anchored, so prefer dash-bounded fragments like `0.8.60-Any`), raw copy preferred over `LocallySymbolicated/` (override with `--prefer-locally-symbolicated` to keep Xcode's atos output instead of re-symbolicating). The original bundle path is surfaced in `input.bundle` so consumers can tell where the resolved `.crash` came from.

**Unsupported input returns exit 2** with a structured JSON reject on stdout (`{"error":"unsupported_format", …}`) so agents can route on the error field instead of scraping stderr. See the Exit Codes section below.

**Output is compact JSON by default** (single-line, token-lean for LLM consumers); every report subcommand (`crash`, `resolve`, `find-dsym`, `list-dsyms`, `verify`) takes `--human` for a terse prose rendering, and `… | jq .` gives indented JSON. `anonymize` is the exception — its output is a crash document in the `.ips` wire format (compact header line + pretty payload), not a report, so it has no `--human`.

**Flags can precede or follow the file path.** Both `axsym crash --format=summary <file>` and `axsym crash <file> --format=summary` are accepted.

### verify — dSYM Match Diagnostics

```bash
axsym verify <file>
axsym verify <file> --dsym <path>
axsym verify <file> --dsym-paths <a>:<b>
axsym verify <file> --no-cache
axsym verify <file> --no-spotlight
```

Reports which images are matched, mismatched (UUID or arch), and missing. Use when `crash` exits non-zero to pinpoint *which* dSYM is wrong. Takes the same inputs as `crash`, `.xccrashpoint` bundles included: it makes the default `.crash` pick (verify takes neither `--filter` nor `--prefer-locally-symbolicated`) and reports the bundle in `input.bundle`.

### resolve — Single-Address Resolution

```bash
axsym resolve --dsym <path> --load-addr <hex> <addr>...
axsym resolve --dsym /bin/ls --load-addr 0x100000000 0x10000aabb 0x10000bbcc
axsym resolve --dsym <path> --load-addr <hex> --arch arm64 <addr>...
```

Hands raw addresses to `atos` against a specific dSYM. Useful for one-off address resolution outside a crash context.

### find-dsym — Locate dSYM by UUID

```bash
axsym find-dsym <uuid>
axsym find-dsym <uuid> --arch arm64
axsym find-dsym <uuid> --dsym-paths <a>:<b>
axsym find-dsym <uuid> --no-cache
axsym find-dsym <uuid> --no-spotlight
```

Walks the same discovery chain as `crash` minus step 1 (`find-dsym` takes no `--dsym`) — see "dSYM Discovery Order" below for the authoritative order.

### list-dsyms — Inventory

```bash
axsym list-dsyms
axsym list-dsyms --source=archives      # only Archives
axsym list-dsyms --source=deriveddata   # only DerivedData
axsym list-dsyms --source=downloads
axsym list-dsyms --source=toolchain
axsym list-dsyms --source=frameworks
axsym list-dsyms --source=env
axsym list-dsyms --source=all           # default
axsym list-dsyms --dsym-paths <a>:<b>
```

### triage — Corpus Classification

```bash
axsym triage < corpus.jsonl                                    # read NormalizedReport JSONL from stdin
axsym triage corpus.jsonl                                      # or from a file
axsym triage --latest-version 2.1.1 < corpus.jsonl            # flag issues older than this version
axsym triage --os-floor 26.0 < corpus.jsonl                   # flag issues below this OS floor
axsym triage --min-users 5 < corpus.jsonl                     # flag issues with fewer affected users
axsym triage --latest-version 2.1.1 --os-floor 26.0 --min-users 5 < corpus.jsonl  # all thresholds
```

Input: one NormalizedReport JSON object per line (JSONL). Each report describes one grouped issue from Sentry or App Store Connect — `provider`, `issue_id`, `kind` (`crash` or `hang`), `impact`, `threads[]` with `frames[]` where each frame carries `in_app`. See `axiom-shipping (skills/production-triage.md)` for the full schema and provider fetch workflow.

Output: a single TriageResult JSON object to stdout with:
- `summary` — total/crashes/hangs/skipped/clusters/flagged_noise/candidate_families
- `issues[]` — per-issue `pattern_tag`, `pattern_confidence`, `pattern_rule_id`, `cluster_key`, `cluster_confidence`, `noise_flags[]` (each `{class, rule_id, deprioritize_safety, reason}` — `deprioritize_safety` rates how safe acting on the flag is, NOT match strength), `top_frames`
- `clusters[]` — mechanical groupings by signature with `cluster_key`, `cluster_confidence`, `dominant_pattern_tag`, `issue_ids[]`, `total_users`, `total_events`
- `errors[]` — malformed or unclassifiable reports (run still exits 0)

**Network-free.** No symbolication, no dSYM discovery, no `atos`, no environment capture. Provider-symbolicated frames arrive via the NormalizedReport.

**Accepts hangs.** Unlike `axsym crash`, `triage` accepts `kind: "hang"` and classifies them with `anr_idle_runloop` / `anr_main_thread_block` tags. The `noise.anr_suspension.v1` rule automatically flags idle-runloop hangs as likely background suspension false-positives.

**Exit codes:** 0 = success (including "some reports skipped" — see `errors[]`); 1 = usage error / unreadable stream / invalid flags; 8 = output write error. Never non-zero for "found noise."

### anonymize — Scrub PII for Fixtures

```bash
axsym anonymize <file>                   # anonymized content to stdout (.ips, MetricKit, or .crash)
axsym anonymize --output <path> <file>   # write to file
axsym anonymize - < crash.ips            # read from stdin
```

**Scrubs:**
- Bundle IDs (`bundle_id`, `bundleID`, `bundleIdentifier`, `CFBundleIdentifier`, `codeSigningID`, `coalitionName`) → `com.example.redacted`
- Process names: `procName`, `app_name`, `responsibleProc` → `MyApp`; `parentProc` → `launchd`; `termination.byProc` → `MyApp` when it names the process itself (a self-kill), and kept as written when anything else ended it
- The root `name` (in an `.ips` header, the process name) and binary names (`usedImages[].name`, MetricKit `binaryName`) → `App`, except `dyld`, `dyld_sim`, `libsystem_pthread.dylib`, `libdispatch.dylib` and empty names, which are kept because MetricKit finds its main image through them, so anonymized output finds the same one
- Account and device IDs: `crashReporterKey`, `sessionID`, `incident_id`, `incident`, `deviceIdentifier`, `deviceUDID` → zero UUID; `userID` → `501`, string or number; `codeSigningTeamID` → `0000000000`
- In every string and every `.crash` line:
  - UUIDs other than dSYM UUIDs → zero UUID
  - every home folder, `/Users/<name>` → `/Users/REDACTED`
  - app bundle paths: a path component ending in `.app` or `.appex` → `App.app` / `App.appex`, and the next path component after it, up to a dot (usually the executable, but also `Frameworks`, `Contents` or `Info` of `Info.plist`), or the executable after `Contents/MacOS/` → `App`; a bundle name with a space or punctuation is taken only when a `/` follows it and it is followed by `Contents/` or inside `Applications`, `PlugIns`, `Extensions`, `Payload`, `Wrapper` (an iOS app on a Mac), `Watch`, `AppClips`, a UUID-named container or an Xcode products folder (`Debug-iphoneos`); a bare `Name.app` or `Name.appex` word → `App.app` / `App.appex`
  - `.framework` names at the end of a string or before `/` (so `com.framework.*` reverse-DNS segments aren't mangled) → `Framework.framework`
  - IPv4 addresses, and IPv6 addresses written in full (seven or more groups); shortened forms with `::` (`fe80::1`, `2001:db8::1`) are kept
- `.crash` header keys that always carry PII: `Process`, `Identifier`, `Parent Process`, `Coalition`, `Terminating Process`, `Hardware Model`, `AppVariant` — rewritten to deterministic placeholders while preserving column padding so a human can sanity-check the result
- `.crash` process name (everything before `[pid]` on the `Process:` line, spaces and punctuation included) → `App` wherever it appears

**Not scrubbed:** the app's name or bundle ID outside the keys and paths above: in symbol names (a Swift symbol keeps its module name, often the app's), thread and queue names, or a termination reason's prose; a bundle or executable name holding a space outside the folders listed above (`/A/Notes.app/Secret Notes Pro` keeps ` Notes Pro`, `/A/Secret App.app` keeps `Secret`), since there it can't be told from prose; a spaced bundle name with nothing after it (`/Applications/Secret App.app` is kept whole); a framework's executable after `Name.framework/`; in `.crash`, image names other than the process's on frame and Binary Images lines; and `.ips` `os_fault.process` and `modelCode`.

**Preserves:**
- dSYM UUIDs — `slice_uuid`, `usedImages[].uuid`, MetricKit `binaryUUID` — so anonymized output still symbolicates against matching dSYMs
- Thread names (`threads[].name`, e.g. `com.apple.main-thread`) — Apple infrastructure labels, not PII; keeping them preserves debug context
- Library identifiers inside nested library structures (same rationale as thread names)
- Structural fields categorize and symbolicate rules depend on (exception type, codes, subtype, thread state, frame offsets)

## Output Schema

Top-level JSON emitted by `crash`:

```json
{
  "tool": "axsym",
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
  "images_summary": { "matched_count": 1, "mismatched_count": 0, "missing_count": 0 },  // summary tier only, in place of "images"
  "warnings": [],
  "size_warning": "report size 54321 bytes exceeds 51200 bytes; consider --format=summary for triage"
}
```

### Frames

```json
{ "index": 0, "address": "0x1028f5210", "image": "MyApp", "image_offset": 21008,
  "symbol": "specialized ItemsModel.crash()", "file": "MyAppApp.swift", "line": 49,
  "symbolicated": true, "inlined": true }
```

`image_offset`, `symbol`, `file`, `line` and `inlined` are omitted when empty, zero or false. With a matched dSYM, `crash` runs `atos -i`, so a call the compiler inlined appears as extra frames at its physical frame's `index` and `address`, innermost first: those carry `"inlined": true`, and the physical frame is the last of them, without the key. The topmost frame of the crashed thread is where it crashed, which for a Swift trap is often a `Swift runtime failure: …` frame. This is the form Apple's Organizer `.crash` logs use, and a report's own inlined frames are replaced, not repeated: an `.ips` marks them (`"inline": "true"`), and in `.crash` text, which has no mark, consecutive frames at one address that differ are read as inlined while identical ones are recursion. Caller frames are resolved at their return address less one, as Apple symbolicates them; `address` and `image_offset` stay as the report gave them. `index` names the frame's line in the source report, so it repeats across an inlined group and can skip numbers: read the order of `frames`, not `index`, as stack depth.

### Tiers

| Tier | Design target | Warns past | Contains |
|---|---|---|---|
| `summary` | ~2 KB | 4 KB | App, OS, exception, pattern_tag, crashed-thread top 5 frames (inlined frames count), `images_summary` |
| `standard` | ~12 KB | 50 KB | Full crashed thread, up to 20 frames in all from other threads, from your app's image or one with a matched dSYM (inlined frames count), `images` in place of `images_summary` |
| `full` | n/a | 100 KB | Full crashed thread, `all_threads` (every thread, every frame), `images`; no other-threads top frames |

Design targets are aspirational — small/typical crashes hit them. Real production crashes from framework-heavy apps regularly exceed them without indicating anything pathological (the `images` array dominates standard size, with one entry of a few hundred bytes for each loaded image). The warn threshold is what axsym actually flags via `size_warning` in output.

## Exit Codes

Exit codes are subcommand-specific. Usage errors, tool errors, timeouts, and output errors are shared across all subcommands. Symbolication-specific codes (2/3/4/7) vary in meaning between `crash` and `verify`.

**Shared across all subcommands:**

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | Usage error (bad flags, missing required args) |
| 5 | Tool error: the toolchain is broken (`xcrun --find atos` fails, checked just before the first atos call, so `--no-symbolicate` works without Xcode), `verify`'s explicit `--dsym` can't be read (`crash` keeps its report and lists that image Missing with the cause), an I/O error walking a bundle, or another subprocess or input failure such as `resolve`'s atos failing, `anonymize` given an unrecognized format, or `list-dsyms --source=toolchain` when `xcode-select` fails; read stderr |
| 6 | Command timeout |
| 8 | Output write error (e.g., `--output` path unwritable) |
| 129+ | axsym was killed by a signal (128 + its number). A trap (132 SIGILL, 133 SIGTRAP, 134 SIGABRT, 136 SIGFPE, 138 SIGBUS, 139 SIGSEGV) is axsym's own crash, not a verdict on the input: rerun once, then report it as a bug. 137 (SIGKILL) is usually the system killing an unsigned or quarantined binary |

**`crash` — main-image-centric:**

| Code | Meaning | First thing to do |
|---|---|---|
| 0 | All images matched | — |
| 2 | Input not found / unreadable / unsupported format OR no dSYM found for the main image. The main image is the first used image: for `.ips` and `.crash` that's the crashed process's own executable (Apple's for `xctest`, a UI-test runner or `swiftpm-testing-helper`, so exit 2 is expected there; a Debug build's default `DEBUG_INFORMATION_FORMAT=dwarf` makes no dSYM either, yet its frames carried symbol, file and line because the build's intermediate files were on disk when the app crashed, measured); for MetricKit, which lists no images, it's the image of the frame dyld's `start` calls (your app's `main`), found on the crashed thread or else another thread; when no thread reaches dyld (a truncated stack, a secondary thread alone), a guess from the crashed thread: its outermost named frame outside dyld, libsystem_pthread and libdispatch, else its outermost named frame, else its outermost frame; the guess can name a system library | Check the path exists. Expected for Apple executables and `dwarf` builds: check your own frames instead (`--format=standard` lists the whole crashed thread). For your own binary, fetch its dSYM or pass its folder in `--dsym-paths`, or rebuild with `DEBUG_INFORMATION_FORMAT=dwarf-with-dsym` (a `dwarf` build has none); then rerun with `--no-cache`, since the miss is cached for an hour |
| 3 | Main app UUID mismatch; only with an explicit `--dsym`, since discovery matches by UUID | `axsym find-dsym <uuid>` against the exact UUID from the crash |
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

**`list-dsyms`:** success/failure only (0/1/5/6/8; 6 when `--source=toolchain`'s `xcode-select` times out); no symbolication-specific codes.

On a JetsamEvent report (a memory kill, `bug_type=298`), `crash` exits 1 after writing a JSON reject to stdout (or the `--output` path) of shape `{"tool":"axsym","version":"...","error":"jetsam_report","message":"...","input":"...","jetsam":{"os_version":"...","largest_process":"...","killed":[{"name":"...","reason":"per-process-limit","states":["frontmost"],"memory_bytes":1520467968,"peak_memory_bytes":1520467968}]},"routing":"..."}`. `killed` lists the processes the system ended; an extension appears under its own name. If the app or an extension is there, report its `reason`: `per-process-limit` (its own memory limit) and `vm-pageshortage` (system memory pressure) go to `axiom-performance (skills/memory-debugging.md)`; `vnode-limit` (open files) and `fc-thrashing` (memory-mapped file access) are system-wide and may not be the app's doing; `highwater` is a system process over its expected memory; `jettisoned` gives no specific reason. If it isn't there, this event didn't end the app, so look for its crash report. A missing `killed` means the process list couldn't be read, not that nothing was ended: get the whole file. Either memory figure is left out when the report lacks it. `verify` exits 2 on these files, since they list no images, and `anonymize` refuses them (exit 5). An EXC_RESOURCE report whose subtype says `NON-FATAL` or `WARNING` gets the same exit 1 with `"error":"non_fatal_resource"` (unless the SwiftUI update-loop rule fires, which lets it through as a crash): route it to `axiom-performance`.

On unsupported input (anything that isn't `.ips`, MetricKit, Apple `.crash` text, or a `.xccrashpoint` bundle), `crash` exits 2 after writing `{"tool":"axsym","version":"...","error":"unsupported_format","message":"...","input":"...","routing":"..."}` to stdout (or the `--output` path). The routing field names the accepted formats.

A `.xccrashpoint` directory that exists but doesn't contain `Filters/Filter_*/Logs/*.crash` is a **distinct** error — `crash` exits 2 with `{"tool":"axsym","version":"...","error":"empty_bundle","message":"...","input":"...","routing":"..."}`. Agents should route the two cases separately: `unsupported_format` means the user gave axsym the wrong file type; `empty_bundle` means the bundle is right but corrupt or stripped (re-export from Xcode Organizer).

If the resolver hits a real I/O error walking the bundle (permission denied, stale NFS handle, etc.), `crash` and `verify` exit 5 (tool error) rather than mislabeling the bundle as empty.

## Pattern Tag Catalog

Every `pattern_tag` `crash` can emit, with the rule that fires it (`triage` adds `anr_idle_runloop` and `anr_main_thread_block` for hangs):

| pattern_tag | Rule ID | Confidence | Signal |
|---|---|---|---|
| `swift_forced_unwrap` | R-swift-unwrap-01 | high | Subtype contains "unexpectedly found nil..." |
| `swift_concurrency_violation` | R-swift-conc-01 | high | `_swift_task_isCurrentExecutor` in subtype |
| `swift_fatal_error` | R-swift-fatal-01 | high | Swift runtime failure + `_fatalError` / `_preconditionFailure` / `_assertionFailure` sentinel frame |
| `zombie_or_heap_corruption` | R-zombie-01 | heuristic | `libgmalloc` / `NSZombie` image in the crashed thread |
| `stack_overflow` | R-stack-overflow-01 | heuristic | `KERN_PROTECTION_FAILURE` with fault within 4096 bytes of a thread's SP |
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

Sources are tried first-hit-wins in this exact order:

1. **Explicit path** — `--dsym`; applies to every image, so with it the other images report a UUID mismatch instead of being searched
2. **UUID cache** — `~/Library/Caches/axsym/uuid-index.json` (skip with `--no-cache`). A miss is remembered for an hour (`negative.json`) and means only that Archives, DerivedData and Downloads were searched to completion: for that hour those three are skipped for that UUID, and every other source is searched again. A hit in `--dsym-paths` clears the miss. No miss is cached under `--no-defaults`, or when one of those three searches was incomplete (an unreadable folder, a dSYM still being written). A rebuild can keep the UUID (a `dwarf` → `dwarf-with-dsym` rebuild did, measured), so after rebuilding pass `--no-cache`, or the dSYM's folder in `--dsym-paths`
3. **Spotlight** — one OR-ed `mdfind` query on `com_apple_xcode_dsym_uuids` per 64 unresolved UUIDs (skip with `--no-spotlight`); a Spotlight timeout warns and the folders still answer
4. **Archives** — `~/Library/Developer/Xcode/Archives/**`
5. **DerivedData** — `~/Library/Developer/Xcode/DerivedData/**`
6. **Frameworks (cwd scan)** — walks the current working directory (no flag adds roots to this scan) for `*.xcframework`, `Carthage/Build`, and Pods layouts. Bounded by `AXSYM_FRAMEWORK_SCAN_TIMEOUT` (a duration such as `500ms` or `30s`, or integer seconds; default `500ms`) so an unrelated monorepo checkout can't stall discovery. An exhausted budget ends the scan as incomplete and the chain continues; a cached miss never covers this scan.
7. **Downloads** — `~/Downloads/**` (for drag-and-dropped `App.dSYM.zip` files)
8. **Toolchain** — current Xcode toolchain (system Swift dylibs bundled with Xcode.app)
9. **Extra roots** (source `env`) — `--dsym-paths` (colon-separated), searched last; without the flag, `AXSYM_DSYM_PATHS` instead. The flag replaces the variable rather than adding to it

Within a run, each root is walked at most once: a walk stops at a match and resumes for the next image. Each DWARF file's UUIDs are read once, in process. Symlinked roots and bundles are followed. A framework scan its budget cut short is reused as far as it got. `find-dsym` follows the same chain minus step 1 (it takes no `--dsym`). `list-dsyms --source=<name>` restricts scanning to a single root by name. A Missing image's `reason` names what was searched, what a cached miss skipped and what was left incomplete, for example `not found in cache, frameworks, toolchain; skipped Spotlight (--no-spotlight), Archives, DerivedData, Downloads (cached miss)`.

The retired `XCSYM_*` variables still work, with a warning on stderr (and in `crash`'s `warnings[]`); rename them `AXSYM_*`. When both are set, the `AXSYM_*` one wins.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Exit 2, "main dSYM missing" | No archive for that UUID on this machine, or a miss cached in the last hour skipped Archives, DerivedData and Downloads (the Missing `reason` says so) | Download the archive from App Store Connect and rerun with `--no-cache` (the failed run cached the miss for an hour); or pass its location in `--dsym-paths`, which is searched even then (`AXSYM_DSYM_PATHS` applies only without that flag) |
| Exit 3, main UUID mismatch | Crash came from a different build than the archive on disk | `axsym find-dsym <uuid>` against the exact UUID from the crash |
| Exit 4, main arch mismatch | arm64 vs arm64e slice mismatch | Pass `--arch` to `find-dsym`; verify the archive contains the slice |
| Exit 7, "main matched, others missing" | Third-party frameworks shipped without dSYMs | Expected for stripped dependencies; main app frames symbolicate |
| Exit 2 with `empty_bundle` on `.xccrashpoint` | Bundle has no `Filters/Filter_*/Logs/*.crash` (corrupt or stripped) | Pull a fresh export from Xcode Organizer; or point axsym at a specific `.crash` inside the bundle |
| Exit 5 on `.xccrashpoint` (tool error) | Permission denied / stale mount walking `Filters/` | Check mount health and `ls -la Foo.xccrashpoint/Filters` |
| `.xccrashpoint` with multiple builds returns the wrong one | Default picks the Filter dir with the most recent modification time | Use `--filter <substring>` to select a specific build by version/platform — prefer dash-bounded fragments like `0.8.60-Any` |
| `pattern_tag="unclassified"` | No rule matched | Read `pattern_reason` for inspected fields; file a gap report |
| `size_warning` in output | Tier exceeded its warn threshold (4 KB summary / 50 KB standard / 100 KB full) | Switch to the next smaller tier — the warning text names it |
| `{"error":"jetsam_report"}` on stdout, exit 1 | A JetsamEvent report: the system ended a process to free memory or another resource | Follow the answer's `routing`: what to do depends on whether the app is in `jetsam.killed`, and why |
| `{"error":"non_fatal_resource"}` on stdout, exit 1 | `.ips` is an `EXC_RESOURCE` whose subtype says `NON-FATAL` or `WARNING` | Route to `axiom-performance`; not a crash |
| `crash`/`verify` takes several seconds on a long-lived dev machine | The first run reads every dSYM's UUIDs under the default roots (`~/Library/Developer/Xcode/DerivedData/**` above all): a 71-image simulator crash against 525 DWARF files took about 5.5 s, measured. For an hour, later runs skip Archives, DerivedData and Downloads for cached misses (under a second) | Add `--no-defaults` to bypass all default search roots (Archives/DerivedData/Downloads/Toolchain/Frameworks(cwd)) — symbolicates from `--dsym`, the UUID cache, Spotlight and `--dsym-paths` (or `AXSYM_DSYM_PATHS` without it) only; add `--no-cache`/`--no-spotlight` to narrow further. Images found nowhere report Missing |

## Resources

**Skills**: axiom-tools (skills/xclog-ref.md), axiom-build (skills/lldb.md, skills/lldb-ref.md, skills/xcode-debugging.md), axiom-performance (skills/memory-debugging.md, skills/metrickit-ref.md, skills/hang-diagnostics.md), axiom-shipping (skills/testflight-triage.md, skills/production-triage.md, skills/app-store-diag.md, skills/app-store-submission.md)

**Agents**: crash-analyzer (single crash file: axsym crash + pattern_tag → fix guidance), triage-analyzer (corpus triage: fetch Sentry/ASC → axsym triage → ranked report), simulator-tester (auto-runs axsym on crashes during test runs), test-failure-analyzer + test-debugger (symbolicate test-generated `.ips` artifacts), memory-auditor (correlates jetsam/heap-corruption tags with leak patterns), concurrency-auditor (correlates `swift_concurrency_violation` with @MainActor gaps), energy-auditor (correlates CPU/watchdog/background terminations with energy anti-patterns)

**Commands**: `axiom-analyze-crash` (single crash), `axiom-analyze-triage` (corpus triage)
