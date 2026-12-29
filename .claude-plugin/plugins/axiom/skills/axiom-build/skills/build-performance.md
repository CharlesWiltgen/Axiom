
# Build Performance Optimization

## Overview

Systematic Xcode build performance analysis and optimization. **Core principle**: Measure before optimizing, then optimize the critical path first.

## When to Use This Skill

- Build times have increased significantly
- Incremental builds taking too long
- Want to analyze Build Timeline
- Need to identify slow-compiling Swift code
- Optimizing CI/CD build times
- Build performance regression investigation
- Enabling compilation caching
- Reducing module variants in explicitly built modules
- Understanding the three-phase build process (scan → modules → compile)

## Quick Win: Run the Agent First

For an automated scan:
```bash
/axiom:optimize-build
```

The build-optimizer agent scans for common issues and recommends fixes, each with a measurement plan; it doesn't edit the project. Use this skill for deep analysis.

## Project selection and effective settings

The `.xcodeproj` container holds `project.pbxproj` or JSON5 `project.xcproj`. Use Glob for both filenames at any depth and exclude dependency/cache folders. Use a trusted local copy of `xcproject`. Check that the executable resolves to the expected installation outside the project. If the plugin bundles it, prefer the verified absolute path from that installation. If unavailable, skip the helper commands and read the files directly as described below. Don't download or install a helper for this check. Substitute the verified absolute path wherever the examples use `xcproject`.

```bash
xcproject discover --root .
xcproject inspect --project "$PROJECT" --target "$TARGET" --configuration "$CONFIGURATION"
```

Set `PROJECT` to one path from discover's `projects` array, then select an actual target, configuration and SDK before comparing settings. `inspect --root .` works only when exactly one project is found; missing targets/configurations fail explicitly. Set variables in the same shell call, or substitute the selected literal paths/names. The inspector validates JSON5 with Apple's pinned typed library and reads OpenStep structurally. Its `declarations` output preserves conditional keys, arrays and references; it does not evaluate them.

For effective values, use a fresh matching `xcodebuild -showBuildSettings -json` capture. Obtain authorization for this query: Xcode may resolve packages or write build-system state even though it does not build or launch the app. File-read-only scope permits structural inspection. In that scope, label values "declared; effective value unverified" and report the selected target/configuration plus all applicable project/target/xcconfig conditions instead of choosing a first match.

```bash
# Check existing processes and investigate active builds before starting a query
# (exit 1 = none, 0 = listed, 2/3 = inventory failed).
pgrep -lx xcodebuild; echo "pgrep exit=$?"
# Set PROJECT, TARGET, CONFIGURATION, SDK and SETTINGS_JSON explicitly.
# SETTINGS_JSON must be a task-owned output file; capture Xcode's exit status.
if xcrun xcodebuild -project "$PROJECT" -target "$TARGET" -configuration "$CONFIGURATION" -sdk "$SDK" -showBuildSettings -json > "$SETTINGS_JSON"; then
  xcproject settings --project "$PROJECT" --input "$SETTINGS_JSON" --target "$TARGET" --configuration "$CONFIGURATION" --sdk "$SDK" --key SWIFT_COMPILATION_MODE
else
  query_status=$?
  echo "Xcode settings query failed for $PROJECT/$TARGET/$CONFIGURATION/$SDK (exit $query_status)" >&2
  exit "$query_status"
fi
```

Use the reader only after a successful query. It verifies capture identity and returns a nonempty requested key; missing data is an error. Regenerate after project, xcconfig, environment or selection changes. Use Xcode for inheritance, include chains, defaults, SDK overrides and variable expansion. `--arch` checks the capture's single `ARCHS` selection; general settings output does not establish architecture-conditioned compiler flags. Inspect those declarations and verify the actual compiler invocation separately.

For structured analysis, Read the entire selected value, never a fixed number of grep context lines:

- JSON5: top-level `packages` and `files`; selected target's `build-settings`, `build-phases`, `build-rules` and `package-product-members`. Phase entries may be strings or objects; scripts may be strings or arrays of lines. A conditionless key applies across configurations, but target and xcconfig overrides still matter.
- OpenStep: follow `rootObject` into `objects`, target configuration/phase/rule/package-product references, and the referenced file/folder/exception objects.
- Membership: follow explicit target/phase membership and synchronized-folder target membership, base/group paths and exception sets. Folder declarations are not an enumerated source list; apply filesystem rules/exclusions before assigning files or findings to a target. Omitted defaults remain omitted.

If `xcproject` is unavailable, Read both-format declarations and included xcconfig files directly. `project.xcproj` is JSON5, and `jq` is not a JSON5 reader; `xcrun xcprojformatter --input "$PROJECT"` can validate/format it when available, but has no query API. Preserve unresolved settings and memberships as unverified rather than inventing effective values.

## The Build Performance Workflow

### Step 1: Measure Baseline (Required)

**Why**: One run is noise. A baseline with its spread is what separates a real gain from a lucky run.

After one warm-up build, time each build type at least 3 times with the same scheme, configuration and destination. Reuse the DerivedData path except for cold builds. Use wall-clock time: axbuild's `command.durationMs`, or `time` with output redirected to a file (never piped).

| Build type | Before each run | What it measures |
|---|---|---|
| Cold clean | Use a fresh DerivedData directory for each run | starts with empty build and compilation caches |
| Clean | `xcodebuild "${ARGS[@]}" clean > "$LOGS/clean-$N.log" 2>&1` (untimed) | with compilation caching on this keeps `$DD/CompilationCache.noindex`, so it is a warm-cache build (Pattern 9) |
| Zero-change | nothing | fixed overhead floor: whatever the zero-change log still runs (script phases without declared outputs always do) |
| Incremental | a different body edit in one representative file each run (e.g. set a literal to the run number); revert after, then rebuild once untimed | the edit loop. With caching on, a repeated edit or a bare `touch` replays from the cache instead of compiling. In a multi-module project, also try a public-declaration edit, which may rebuild dependents |

```bash
# Dedicated DerivedData (the cache lives inside it), packages outside it so a cold clean doesn't time downloads, logs outside the repo.
# Once per benchmark session, in a script:
BENCH=$(mktemp -d "${TMPDIR:-/tmp}/build-bench.XXXXXX") || exit 1
PKGS="$BENCH/packages"
LOGS="$BENCH/logs"
mkdir "$LOGS" || exit 1

# Before each run, set DESTINATION, TYPE (cold, clean, zero or incremental) and N (run number).
DD="$BENCH/derived"
if [ "$TYPE" = cold ]; then
  DD=$(mktemp -d "$BENCH/cold.XXXXXX") || exit 1
fi
ARGS=(-scheme YourScheme -configuration Debug -destination "$DESTINATION" -derivedDataPath "$DD" -clonedSourcePackagesDirPath "$PKGS")
pgrep -lx xcodebuild; echo "pgrep exit=$?"
# Apply the preparation in the table above. Each run appends wall time to times-$TYPE.txt.
{ time xcodebuild "${ARGS[@]}" build -showBuildTimingSummary > "$LOGS/bench-$TYPE-$N.log" 2>&1 ; } 2>> "$LOGS/times-$TYPE.txt"
```

Allow space for each cold build and record the private benchmark directory for cleanup after reviewing the logs. Report each type's median and min–max. Call a change an improvement only when its median falls outside the baseline's min–max; a wide spread (thermal throttling, indexing, another build) means rerun, not conclude. In Xcode: Product → Perform Action → Build With Timing Summary.

**Timing-summary categories are cumulative task time, not wall clock.** Xcode runs tasks in parallel, so `SwiftCompile | 128.4 seconds` can exceed the whole build's duration. A large category shows workload; only the Build Timeline (Step 2) shows whether it is on the critical path. A serial category (script phases, codesign) that is a large share of wall-clock time is the bottleneck even when other categories' totals are larger.

### Step 2: Analyze Build Timeline

**Access**:
1. Build your project (Cmd+B)
2. Open Report Navigator (Cmd+9)
3. Select latest build
4. Show Assistant Editor (Ctrl+Option+Cmd+Return)
5. Build Timeline appears alongside build log

**What to look for**:

#### Critical Path (The Build's Speed Limit)
The **critical path** is the shortest possible build time with unlimited CPU cores. It's defined by the longest chain of dependent tasks.

```
┌─────────────────────────────────────────┐
│  Critical Path: B → D (60s)             │
│                                         │
│  Task A: 30s  ─────────┐               │
│  Task B: 40s           ├─→ D: 20s      │
│  Task C: 30s  ─────────┘               │
│                                         │
│  Even with 100 CPUs, build takes 60s   │
└─────────────────────────────────────────┘
```

**Goal**: Shorten the critical path by breaking dependencies.

#### Timeline Red Flags

**Empty vertical space**: Tasks waiting for inputs
```
Timeline:
████████░░░░░░░░████████  ← Bad: idle cores waiting
████████████████████████  ← Good: continuous work
```

**Long horizontal bars**: Slow individual tasks
```
Task A: ████████████████████ (45 seconds) ← Investigate
Task B: ███ (3 seconds)      ← Fine
```

**Serial target builds**: Targets waiting unnecessarily
```
Framework: ████████░░░░░░░░░░ ← Waiting
App:       ░░░░░░░░░░████████ ← Delayed

Better (parallel):
Framework: ████████
App:       ░░░░████████████
```

### Step 3: Identify Bottlenecks (Decision Tree)

Judge "slow" by the Build Timeline's critical path, not by timing-summary totals (Step 1).

**Is zero-change or incremental time the pain?**
├─ YES → Ask the build why each task ran (task backtraces, below), then script phases and fixed overhead (Pattern 2), Debug compilation mode (Pattern 3)
└─ NO → Is compilation on the critical path?
    ├─ YES → Type checking (Pattern 1), compilation caching (Pattern 9), module variants (Pattern 10)
    └─ NO → Are targets waiting on each other?
        ├─ YES → Dependencies and parallelization (Pattern 6), eager linking (Pattern 8)
        └─ NO → Settings audit (Patterns 3–5)

#### Task backtraces: why did this task run?

With backtraces on, the build records, for every task that ran, the chain of changes that invalidated it. Read them from a zero-change or incremental build; in a clean build every task reports `had never run`. Turn them on, build once untimed, then make the change and build again: switching the environment variable on or off between two builds itself re-runs environment-sensitive tasks (the `signature … changed` row below), so also build once more untimed before returning to Step 1 timings. Measured on Xcode 27.3:

- **Command line, nothing edited**: after the Step 1 `pgrep` check, `EnableBuildBacktraceRecording=YES xcodebuild "${ARGS[@]}" -resultBundlePath "$LOGS/backtrace-$N.xcresult" build > "$LOGS/backtrace-$N.log" 2>&1`. Set it in the environment: passed as a build-setting argument (`xcodebuild … EnableBuildBacktraceRecording=YES`) it is accepted but records nothing. Don't pass `-quiet`, which prints a backtrace only for tasks that emitted a diagnostic. Use a new `$N` for each build: `xcodebuild` refuses an existing `-resultBundlePath`, and the failed run leaves that bundle unreadable.
- **Xcode**: Product > Scheme > Edit Scheme > Build, the Task Backtraces checkbox under Build Debugging. `xcodebuild` also honors `enableTaskBacktraces = "YES"` on the scheme's `<BuildAction>`, the scheme key behind the checkbox. In a shared scheme that is a committed change for everyone, so revert it when done.

Nearly every task that ran is followed in the `xcodebuild` output by a `Build Backtrace:` block (the build log and result bundle below are the complete record). Its first line says why that task ran, and its last line is the root cause:

```
Build Backtrace:
an input of 'Link MyApp (arm64)' changed
the task producing file '…/Objects-normal/arm64/Helper.o' ran
an input of 'Compile MyApp (arm64)' changed
file '/path/to/Sources/Helper.swift' changed
```

To tally the root causes across a log:

```bash
awk '/^Build Backtrace:/{if(bt&&last!="")print last;bt=1;last="";next} bt&&/^([a-z]|\047)/&&!/^(note|warning|error): /{last=$0;next} bt{if(last!="")print last;bt=0} END{if(bt&&last!="")print last}' "$LOGS/backtrace-$N.log" | sort | uniq -c | sort -rn
```

| Root cause (last line) | What it means | Next step |
|---|---|---|
| `'<task>' was configured to run in every incremental build` | The task always runs | A script phase: Pattern 2. `Build stat cache for <SDK>` shows this in every build and is expected |
| `file '<path>' changed` | The file's on-disk signature changed since the last build | If nobody edited it, a script, formatter or generator is rewriting it (Pattern 2 culprits) |
| `signature of '<task>' changed: command line changed [removed '…', inserted '…']` (or `environment changed`, `file contents changed [inserted …]`, or nothing after `changed`), or the bare `arguments, environment, working directory, or another component of the signature of '<task>' changed` | The task's command or environment differs from last time | The bracketed diff names the flag or variable. Find the build setting, xcconfig or environment value that produces it; one that differs on every build (a date or counter in a setting) reruns those tasks every time |
| `'<task>' had never run` | The task is missing from the previous build's records | Expected after a clean build. Swift driver tasks (`Emitting module for X`, `Compiling File.swift`) report it in every incremental build that recompiles them, and `Planning Swift module` does after a build-setting change or a backtrace toggle, so follow the `Compile <module>` entry instead |
| `contents of '<path>' changed` | An upstream task wrote new content to that file | Normal downstream of a recompile (`Copy MyApp.abi.json`). Suspicious only when no task in this build produced the file |
| `outputs of '<task>' were missing or modified` | An output of that task is gone or differs | `Planning Swift module` reports this after an ordinary source edit. For other tasks, look for something deleting or rewriting build products |

A zero-change build of a two-target project with one script phase not based on dependency analysis showed exactly two backtraces: the SDK stat cache and that script. Anything else a zero-change build reports is overhead to explain. After a one-line body edit, the incremental build showed 11, five of them rooted at the edited file.

Xcode keeps the same records per task in the build log: `.xcactivitylog` attachments of type `com.apple.dt.ActivityLogSectionAttachment.TaskBacktrace`. A result bundle carries them too. In `xcrun xcresulttool get log --type build --path "$LOGS/backtrace-$N.xcresult"`, each one is an `attachments` entry with that `uniformTypeIdentifier`, whose `data` is a JSON string of frames, each with a `description` and a `category` (`ruleSignatureChanged`, `ruleHadInvalidValue`, `ruleNeverBuilt`, `ruleInputRebuilt`). `xcresulttool get build-results` leaves them out.

## Optimization Patterns

### Pattern 1: Type Checking Performance (MEDIUM-HIGH IMPACT)

**Symptom**: Swift compilation is on the critical path (Step 2), or a few files dominate compile time.

**Diagnosis**:

Pass the thresholds as a one-off command-line override instead of editing the project; it reaches Swift package targets too. Through axbuild (set up per axiom-build "Capture Build and Test Diagnostics") the warnings come back grouped by file with line numbers, each naming its type-check time (the full set is in `artifacts.report` when the bounded JSON omits some):
```bash
"$AXBUILD" xcodebuild -scheme YourScheme -destination "$DESTINATION" build \
  'OTHER_SWIFT_FLAGS=$(inherited) -Xfrontend -warn-long-function-bodies=100 -Xfrontend -warn-long-expression-type-checking=100'
```

To keep them on, add the same two flags to Debug → Other Swift Flags. The bare `-warn-long-function-bodies 100` fails the build with `unexpected input file: 100`, and `-Xfrontend -debug-time-compilation` no longer exists (`unknown argument`, build fails).

Xcode shows warnings:
```
Sum.swift:2:11: warning: expression took 3305ms to type-check (limit: 100ms)
<file>:<line>:<col>: warning: global function 'total' took <N>ms to type-check (limit: 100ms)
```

**Fix slow type checking**:

```swift
// ❌ SLOW - Apple's example. Swift 6.4.4 gives up: "the compiler is unable to type-check this expression in reasonable time"
func sumNonOptional(i: Int?, j: Int?, k: Int?) -> Int? {
   return [i, j, k].reduce(0) {
      soFar, next in
      soFar != nil && next != nil ? soFar! + next! : (soFar != nil ? soFar! : (next != nil ? next! : nil))
   }
}

// ✅ FAST - Same behavior in simple statements; type-checks in well under a second
func sumNonOptional(i: Int?, j: Int?, k: Int?) -> Int? {
   return [i, j, k].reduce(0) {
      soFar, next in
      if let soFar = soFar {
         if let next = next { return soFar + next }
         return soFar
      } else {
         return next
      }
   }
}
```

A short `filter`/`map`/`reduce` chain on concrete types is not slow on its own; let the warnings, not the code's shape, pick what to rewrite.

**Common slow patterns**:
- Nested ternaries mixing optionals, force-unwraps and overloaded operators in one expression (above)
- Complex chained operations without intermediate types
- Deeply nested closures
- Large literals (dictionaries, arrays)
- Operator overloading in complex expressions

**Apple's other compile-time practices** (/xcode/improving-build-efficiency-with-good-coding-practices):
- Type delegates with a protocol, not `AnyObject?`: calling a method on `AnyObject` makes the compiler search every known type for it.
- Mixed Swift/Objective-C: keep the bridging header to what Swift uses (move the rest to an internal header or category), and mark Swift members `private` when Objective-C doesn't need them, which keeps them out of the generated `-Swift.h`.
- C-family imports: include the framework name (`#import <MyKit/MyKit.h>`) so the compiler can use the module map; custom frameworks need `DEFINES_MODULE = YES`.

**Expected impact**: confined to the files the warnings name; re-measure (Step 1) to see whether it moved wall-clock time.

#### SwiftUI nested containers `OS27`

The SDK builds shared SwiftUI containers (`Group`, `Section`, `ForEach`) around `ContentBuilder` inits — `ContentBuilder` is a typealias for `ViewBuilder`; Group's inits collapse to one unconstrained `init(@ContentBuilder content:)` — plus the parameter-pack type `TupleContent`. Its domain identity (View, ToolbarContent, CustomizableToolbarContent, Commands, AccessibilityRotorContent, SceneAccessoryContent; Charts adds ChartContent) is resolved by conditional conformance after construction, instead of per-domain init overloads at every nesting level. Scene, Tab, and Table are not unified (SceneBuilder, TabContentBuilder, TableRowBuilder remain dedicated).

Measured on Xcode 27.3 (`swiftc -typecheck`; a file that only imports SwiftUI takes ~0.4s):

| Body | iOS 26 target | iOS 27 target |
|---|---|---|
| 11 nested `Group`s of `Text` | ~0.4s | ~0.4s |
| `Section` with a header, around `Group`, around `ForEach`, nested 3 deep | ~2.2s | ~2.0s |
| The same, nested 4 deep | fails after ~15s | fails after ~15s |
| `Chart` with a 7-branch `if`/`else if` | fails after ~11s | ~0.3s |

"Fails" is "the compiler is unable to type-check this expression in reasonable time".

Two mechanisms with different availability:
- The unified container inits are emitted into the client, so their speedup applies at any deployment target (Apple: "whether you're targeting the 2027 releases, or previous releases as well").
- The unconstrained `ViewBuilder.buildBlock` returning `TupleContent` is `@available(iOS 27, *)`, so below a 27 deployment target the builder still returns `TupleView`. Apple reports the branching-`Chart` failure only below 27.

Consequences:
- Don't flatten nested `Group`/`Section`/`ForEach` in advance. When one body does hit the error, move the inner levels into their own `View` struct: moving the inner two took the 4-deep nest above to ~0.7s at both targets, while moving only the innermost `Section` left it at ~2-3s. Pattern 1's explicit-type-annotation advice is unaffected — unification does nothing for chained-expression inference.
- Source breakage is possible because the unified builder doesn't pin a domain. Apple documents the shapes that can break, and their fixes, in TN3211: non-closure `.background(...)`/`.overlay(...)` with modified `ShapeStyle` expressions ("ambiguous use of 'opacity'") → use the closure form; cross-module name collisions → qualify with the module (`SwiftUI.Color.clear`); generic constraints naming `TupleView` at a 27 target → use `TupleContent` (below 27, keep `TupleView`); empty builder blocks with MapKit in scope ("requires that 'EmptyMapContent' conform to 'View'") → explicit `EmptyView()`; deeply branching `Chart` conditionals when back-deploying → extract into `@ChartContentBuilder` functions. TN3211 also covers separate `@State`-macro incompatibilities, out of scope here.

---

### Pattern 2: Build Phase Script Optimization (HIGH IMPACT)

**Symptom**: Long `PhaseScriptExecution` in Debug or zero-change builds, or the build log warns `Run script build phase '…' will be run during every build because it does not specify any outputs`.

By default Xcode runs a script phase on every build, serially with other tasks. Once it declares at least one input and one output file (with "Based on dependency analysis" on), it runs only when an input changed or an output is missing. Declare every file the script reads and writes; an undeclared read won't retrigger it. Apple's workaround for a script with no real inputs or outputs is a never-changing input file and a static output file it writes; use it only when the script truly reads nothing that changes, and otherwise guard by configuration. Long lists go in `.xcfilelist` files.

**Common culprits**:
- dSYM/Crashlytics uploads running in Debug
- Asset processing or code generation with no declared inputs/outputs
- Formatters or linters that rewrite sources during the build: a file rewritten with identical content still gets a new timestamp, and Xcode reruns its compile and module-emit tasks (replayed from the cache when compilation caching is on). Lint without writing in the build; format in a pre-commit hook

**Fix**: Make release-only scripts conditional

```bash
# ❌ BAD - Runs in ALL configurations, including every Debug build (Crashlytics via SPM)
#!/bin/bash
"${BUILD_DIR%/Build/*}/SourcePackages/checkouts/firebase-ios-sdk/Crashlytics/run"

# ✅ GOOD - Skip Debug and Debug-* configurations (a "= Release" test would also skip Beta/Staging configurations you ship)
#!/bin/bash
case "${CONFIGURATION}" in
    Debug*) ;;
    *) "${BUILD_DIR%/Build/*}/SourcePackages/checkouts/firebase-ios-sdk/Crashlytics/run" ;;
esac
```

#### Script Phase Sandboxing

`ENABLE_USER_SCRIPT_SANDBOXING = YES` (the new-project template default; the setting itself defaults to NO, so older projects lack it):

**Why**: The sandbox blocks undeclared file access by scripts, so the declared inputs/outputs that dependency analysis and parallel scripts rely on are complete.

```bash
# Script phase with proper inputs/outputs
Input Files:
  $(SRCROOT)/input.txt
  $(DERIVED_FILE_DIR)/checksum.txt

Output Files:
  $(DERIVED_FILE_DIR)/output.html

# Now Xcode skips the script while inputs are unchanged and outputs exist
```

#### Parallel Script Execution

```
Build Settings → FUSE_BUILD_SCRIPT_PHASES → YES
```

It lets *consecutive* script phases run in parallel when each fully specifies its inputs and outputs. **⚠️ WARNING**: Only enable if ALL scripts have correct inputs/outputs declared. Otherwise scripts can race.

**Expected impact**: whatever the skipped scripts cost. A guarded or dependency-analyzed script drops out of every zero-change and incremental build, so read its `PhaseScriptExecution` time from the baseline.

---

### Pattern 3: Compilation Mode Settings (CRITICAL)

**Symptom**: Incremental builds recompile entire modules.

**Check current settings**:

```bash
# Use the selected fresh Xcode capture from Project selection and effective settings.
xcproject settings --project "$PROJECT" --input "$SETTINGS_JSON" --target "$TARGET" --configuration "$CONFIGURATION" --sdk "$SDK" --key SWIFT_COMPILATION_MODE --value-only
```

**Optimal configuration**:

| Configuration | Setting | Why |
|---|---|---|
| **Debug** | `singlefile` (Incremental) | Only recompiles changed files |
| **Release** | `wholemodule` | Maximum optimization |

```
// ❌ BAD - Whole module in Debug
SWIFT_COMPILATION_MODE = wholemodule; // ALL configs
"SWIFT_COMPILATION_MODE": "wholemodule",  // project.xcproj: no condition = ALL configs

// ✅ GOOD - Incremental for Debug
Debug: SWIFT_COMPILATION_MODE = singlefile;
Release: SWIFT_COMPILATION_MODE = wholemodule;
"SWIFT_COMPILATION_MODE[config=Debug]": "singlefile",    // project.xcproj
"SWIFT_COMPILATION_MODE[config=Release]": "wholemodule",
```

**How to fix**:
1. Project → Build Settings
2. Filter: "Compilation Mode"
3. Set Debug to "Incremental"
4. Set Release to "Whole Module"

**Expected impact**: in `wholemodule`, any edit recompiles the whole module, so the incremental-build gain grows with module size.

---

### Pattern 4: Build Active Architecture Only (HIGH IMPACT)

**Symptom**: Debug builds compile for multiple architectures (x86_64 + arm64).

**Check**:
```bash
xcproject settings --project "$PROJECT" --input "$SETTINGS_JSON" --target "$TARGET" --configuration "$CONFIGURATION" --sdk "$SDK" --key ONLY_ACTIVE_ARCH --value-only
```

Read it from the `-target` capture in Project selection and effective settings. A `-scheme` query with no destination (with or without `-arch`), or with `-destination generic/platform=iOS`, reports `NO` for a Debug configuration that declares `YES` (measured on Xcode 27.3), so it shows a problem that isn't there.

**Fix**:

| Configuration | Setting | Why |
|---|---|---|
| **Debug** | `YES` | Only build for current device (arm64 OR x86_64) |
| **Release** | `NO` | Build universal binary |

**How to fix**:
1. Build Settings → "Build Active Architecture Only"
2. Set Debug to YES
3. Keep Release as NO

**Expected impact**: compile and link work scales with the number of architectures built, so dropping to one removes the rest.

---

### Pattern 5: Debug Information Format (MEDIUM IMPACT)

**Symptom**: Debug builds generating dSYMs unnecessarily.

**Optimal configuration**:

| Configuration | Setting | Why |
|---|---|---|
| **Debug** | `dwarf` | Embedded debug info, faster |
| **Release** | `dwarf-with-dsym` | Separate dSYM for crash reporting |

```bash
# Check current
xcproject settings --project "$PROJECT" --input "$SETTINGS_JSON" --target "$TARGET" --configuration "$CONFIGURATION" --sdk "$SDK" --key DEBUG_INFORMATION_FORMAT --value-only
```

**How to fix**:
1. Build Settings → "Debug Information Format"
2. Set Debug to "DWARF"
3. Set Release to "DWARF with dSYM File"

**Expected impact**: removes dSYM generation from every Debug build that relinks; largest for big binaries and many embedded frameworks.

---

### Pattern 6: Target Parallelization

**Symptom**: Build Timeline shows targets building sequentially when they could be parallel.

**Check scheme configuration**:
1. Product → Scheme → Edit Scheme
2. Build tab
3. Set Build Order to **Dependency Order** (Manual Order builds targets in list order)
4. Make target dependencies accurate: a stale dependency serializes targets that could build in parallel; a missing one builds against an old product

**Dependency graph example**:

```
App ──┬──→ Framework A
      └──→ Framework B

Framework A ──→ Utilities
Framework B ──→ Utilities
```

**Timeline (bad - serial)**:
```
Utilities:   ████████░░░░░░░░░░░░░░
Framework A: ░░░░░░░░████████░░░░░░
Framework B: ░░░░░░░░░░░░░░░░████████
App:         ░░░░░░░░░░░░░░░░░░░░░░████
```

**Timeline (good - parallel)**:
```
Utilities:   ████████
Framework A: ░░░░░░░░████████
Framework B: ░░░░░░░░████████
App:         ░░░░░░░░░░░░░░░░████
```

**Expected impact**: bounded by the critical path; splitting a monolithic target can help when its dependents need just part of it (Apple: refactor targets to improve parallelism, then measure).

---

### Pattern 7: Emit Module Optimization

**What it is**: Swift modules are produced separately from compilation, unblocking downstream targets faster.

**Emit after compile** (the ordering this avoids):
```
Framework: Compile ████████████ → Emit Module █
App:       ░░░░░░░░░░░░░░░░░░░░░░░░░█████████
           ↑
           Waiting for Framework compilation to finish
```

**Emit separately** (what Xcode does):
```
Framework: Compile ████████████
           Emit Module ███
App:       ░░░░░░███████████
           ↑
           Starts as soon as module emitted
```

**Automatic**: No configuration needed.

**Expected impact**: less idle time in multi-target builds; visible in the Build Timeline as dependents starting before their dependency finishes compiling.

---

### Pattern 8: Eager Linking

**What it is**: `EAGER_LINKING = YES` makes Xcode emit a TBD for **Swift-only framework and dynamic library targets**, so targets that link against them can link before the dependency itself finishes linking.

**Not automatic**: the setting defaults to `NO`, and new-project templates don't set it.

**When it helps**: dependency chains of Swift-only frameworks or dylibs where the Build Timeline shows dependents waiting on `Ld`. A single-target app, static libraries and mixed-language frameworks gain nothing.

---

### Pattern 9: Compilation Caching

**What it is**: Opt-in caching of Swift and C-family compilation results, keyed on inputs and compiler options. When the same sources are compiled again it replays the cached outputs. Branch switches and clean builds benefit most.

**Enable**: `COMPILATION_CACHE_ENABLE_CACHING = YES` ("Enable Compilation Caching"). It is off unless set; new-project templates don't set it. Set it in the project, in an xcconfig, or in per-user project settings to try it without committing anything. Local Swift package targets are cached when the setting is only at project level; remote packages are unverified.

**Where the cache lives**: `$DD/CompilationCache.noindex` when `-derivedDataPath $DD` is passed, otherwise in the per-user Developer Tools cache. `xcodebuild clean` keeps it, so after the first build "clean" builds are warm-cache builds. Use a fresh DerivedData path to measure a cold build (Step 1).

**Verify it is working**:
```bash
# Step 1's ARGS. Build 1 fills the cache; the build after clean shows the hit rate.
# Add COMPILATION_CACHE_ENABLE_CACHING=YES to both builds only to try caching before setting it.
xcodebuild "${ARGS[@]}" build COMPILATION_CACHE_ENABLE_DIAGNOSTIC_REMARKS=YES > "$LOGS/cache-1.log" 2>&1
xcodebuild "${ARGS[@]}" clean > "$LOGS/cache-clean.log" 2>&1
xcodebuild "${ARGS[@]}" build COMPILATION_CACHE_ENABLE_DIAGNOSTIC_REMARKS=YES > "$LOGS/cache-2.log" 2>&1
grep 'hits /' "$LOGS/cache-2.log"    # note: 4 hits / 4 cacheable tasks (100%)
```
After a clean, compile tasks always run, so no `hits /` line in `cache-2.log` means caching is off for that build. Per-task `Cache hit` / `Cache miss` lines name the targets. A first build is all misses. If a rebuild after `clean` gets few hits, first check that inputs, build options, DerivedData and package paths match the earlier build. Linking is not a cached task.

**Expected impact**: depends on how much is recompiled unchanged. Compare the clean-build median with caching off and on, the "on" runs after one build that fills the cache (Step 1); report that first build's cost separately.

---

### Pattern 10: Explicitly Built Modules (HIGH IMPACT)

**What it is**: Xcode splits module compilation into explicit build tasks instead of implicit on-demand compilation. **Enabled by default for C, Objective-C and Swift**, except targets that use Swift/C++ interoperability or Swift 4 and earlier.

**The Problem with Implicit Modules**:

When a compiler encounters an import, it builds the module on-demand:
```
Compile A.swift ─── needs UIKit ───→ (builds UIKit.pcm) ───→ continues
Compile B.swift ─── needs UIKit ───→ (waits for A to finish) ───→ uses cached
Compile C.swift ─── needs UIKit ───→ (waits) ───→ uses cached
```

Problems:
- One task blocks others waiting for the same module
- Non-deterministic: whoever gets there first builds it
- Build failures hard to reproduce (depends on task order)

**Explicitly Built Modules Solution**:

Xcode separates compilation into three phases:

```
Phase 1: SCAN          Phase 2: BUILD MODULES    Phase 3: COMPILE
┌──────────────────┐   ┌──────────────────────┐   ┌──────────────────┐
│ Scan A.swift     │   │ Build UIKit.pcm      │   │ Compile A.swift  │
│ Scan B.swift     │ → │ Build Foundation.pcm │ → │ Compile B.swift  │
│ Scan C.swift     │   │ Build SwiftUI.pcm    │   │ Compile C.swift  │
└──────────────────┘   └──────────────────────┘   └──────────────────┘
     (fast)                 (parallel)                (parallel)
```

**Benefits**:
- **More reliable builds**: Precise dependencies, deterministic build graphs
- **More efficient scheduling**: Build system knows exactly what's needed
- **Better debugging**: Debugger reuses built modules (no separate rebuild)
- **Visible module tasks**: See "Compile Clang Module" and "Compile Swift Module" in build log

**Enable/Disable** (if needed):
```
Build Settings → Explicitly Built Modules → YES (the default)
```

**Module Variants** (WWDC 2024-10171)

The same module may be built multiple times with different settings:

```
Build Log:
  Compile Clang module 'UIKit' (hash: abc123)   ← Variant 1
  Compile Clang module 'UIKit' (hash: def456)   ← Variant 2
  Compile Swift module 'UIKit' (hash: ghi789)   ← Variant 3
```

**Common causes of variants**:
- Different preprocessor macros between targets
- Mixed C and Objective-C language modes
- Different C language versions (C11 vs C17)
- Disabling ARC on some targets

**Diagnose variants**:
1. Build with Timing Summary: `Product → Perform Action → Build with Timing Summary`
2. Filter build log: Type "modules report" in filter box
3. View Clang and Swift module reports showing variant counts

**Reduce variants** (unify settings at project/workspace level):
```bash
# Check for macro differences
xcproject settings --project "$PROJECT" --input "$SETTINGS_JSON" --target "$TARGET" --configuration "$CONFIGURATION" --sdk "$SDK" --key GCC_PREPROCESSOR_DEFINITIONS --value-only

# Move target-specific macros to project level where possible
Project → Build Settings → Preprocessor Macros → [unify here]
```

**Example** (from WWDC 2024-10171):
```
Before: 4 UIKit variants (2 Clang + 2 Swift)
Change: moved one preprocessor macro from a target to the project
After:  3 UIKit variants (1 for Objective-C; 1 Clang + 1 Swift for Swift)
```

**Expected impact**: each variant removed is one fewer build of that module; the modules report gives the count before and after.

**Note: Swift Build** is Xcode's build engine, open-sourced by Apple; Xcode needs no configuration to use it. SwiftPM uses it by default too (Swift 6.4), so `swift build` and Xcode share one engine.

---

## Measurement & Verification

### Before and After Comparison

**Required steps**:

1. **Baseline**: the Step 1 runs for the build types the user cares about.

2. **Apply ONE optimization at a time**

3. **Re-measure** with the identical command, DerivedData path, destination and run count.

4. **Compare** medians and ranges per build type. With `time`, read wall-clock (`real` in bash, `total` in zsh, not zsh's leading `user` CPU time). xcodebuild's log ends with `** BUILD SUCCEEDED **` and no duration, so grep it only to confirm every run succeeded:
   ```bash
   grep -c '\*\* BUILD SUCCEEDED \*\*' "$LOGS"/bench-*.log
   ```

Redirect to a file rather than piping xcodebuild into `tee` or `grep`: interrupting a pipeline orphans the build.

Report wall-clock change per build type, plus its range. If timing-summary totals fell but wall clock didn't, say so: the removed work ran in parallel with equally long work. A change can trade one build type for another (caching costs the first build, speeds the rest); present both numbers rather than calling it a regression.

### Build Timeline Visual Verification

**Before optimization**:
- Look for empty vertical space (idle cores)
- Long horizontal bars (slow tasks)
- Serial target builds

**After optimization**:
- Timeline should be more "filled"
- Shorter horizontal bars
- Parallel target builds

**Critical path**: Should be visibly shorter.

---

## Common Pitfalls

### Pitfall 1: Optimizing Without Measuring

**Mistake**: "I think this will help" → make change → no measurement.

**Why bad**: Placebo improvements, wasted time, actual regressions unnoticed.

**Fix**: Always measure before → change one thing → measure after.

---

### Pitfall 2: Optimizing Release Builds for Speed

**Mistake**: Set Release to incremental compilation for "faster builds".

**Why bad**: Release builds should optimize for runtime performance, not build speed. You ship Release builds to users.

**Fix**: Only optimize Debug builds for speed. Keep Release optimized for runtime.

---

### Pitfall 3: Breaking Dependencies for Parallelization

**Mistake**: Remove legitimate dependencies to "make builds parallel".

**Why bad**: Build errors, undefined behavior, race conditions.

**Fix**: Only parallelize truly independent targets. Use Build Timeline to identify safe opportunities.

---

### Pitfall 4: Enabling FUSE_BUILD_SCRIPT_PHASES Without Sandboxing

**Mistake**: Enable parallel scripts but don't declare inputs/outputs.

**Why bad**: Data races, non-deterministic build failures, incorrect builds.

**Fix**: First enable `ENABLE_USER_SCRIPT_SANDBOXING = YES`, fix all errors, THEN enable `FUSE_BUILD_SCRIPT_PHASES`.

---

## Troubleshooting

### Problem: Builds Still Slow After Optimizations

**Check**:
1. Same build type, DerivedData reuse policy and run count as the baseline? (With caching on, `xcodebuild clean` keeps the cache; see Step 1)
2. Are you measuring the right build? (Debug vs Release)
3. Is your machine thermal throttling? (`pmset -g therm` reports recorded thermal warnings)
4. Are other apps using CPU? (Quit Xcode, Docker, VMs during measurement)

---

### Problem: Build Timeline Shows No Parallelization

**Check**:
1. Scheme → Build → Build Order set to Dependency Order?
2. Are targets actually independent? (Check dependency graph)
3. Do targets have unnecessary explicit dependencies?

---

### Problem: Type Checking Warnings Don't Appear

**Check**:
1. Added flags to correct configuration? (Debug, not Release)
2. Syntax correct? `-Xfrontend -warn-long-function-bodies=100` (the bare `-warn-long-function-bodies 100` fails the build)
3. Building the right scheme?
4. Force recompilation: a no-change build compiles nothing, so build after `clean` (with caching on, cache hits replay the warnings recorded at first compile)

---

## Advanced: Analyzing Build Logs

### Extract Compilation Times

```bash
# Find slowest files to compile
# Step 1's ARGS, so the clean doesn't wipe the normal DerivedData
xcodebuild "${ARGS[@]}" clean build COMPILATION_CACHE_ENABLE_CACHING=NO \
  OTHER_SWIFT_FLAGS='$(inherited) -Xfrontend -debug-time-function-bodies' > "$LOGS/timing.log" 2>&1
grep ".[0-9]ms" "$LOGS/timing.log" | sort -nr | head -20
```

**Output** (tab-separated: time, location, declaration):
```
15.46ms	/path/App/Totals.swift:1:6	global function App.(file).total@/path/App/Totals.swift:1:6
```

**Action**: Simplify or annotate the slowest functions (Pattern 1).

---

### Extract Build Phase Times

Build with `-showBuildTimingSummary` (output to a file); the log ends with a summary per task type:
```
Build Timing Summary
SwiftCompile (412 tasks) | 128.4 seconds
Ld (7 tasks) | 12.3 seconds
PhaseScriptExecution (3 tasks) | 6.7 seconds
```

**Action**: Start from the longest category, but the totals are cumulative across parallel tasks; confirm in the Build Timeline that it is on the critical path before optimizing it.

---

## Checklist: Build Performance Audit

Before considering your build optimized:

**Measurement**
- [ ] Baseline of ≥3 runs per build type (cold clean, clean, zero-change, incremental), median and range
- [ ] Improvement is outside the baseline range, in wall-clock time
- [ ] Verified in the Build Timeline

**Compilation Settings**
- [ ] Debug uses incremental compilation
- [ ] Build Active Architecture = YES (Debug only)
- [ ] Debug uses DWARF (not dSYM)
- [ ] Type checking warnings enabled
- [ ] Fixed slow type-checking functions (>100ms)

**Parallelization**
- [ ] Scheme Build Order is Dependency Order
- [ ] Target dependencies accurate (none stale, none missing)
- [ ] Every script phase declares inputs and outputs; release-only scripts skip Debug
- [ ] Script sandboxing on before parallel scripts
- [ ] Eager linking evaluated for Swift-only framework chains

**Caching and modules**
- [ ] Compilation caching enabled and its hit rate checked (`COMPILATION_CACHE_ENABLE_DIAGNOSTIC_REMARKS`)
- [ ] Checked module variants (Modules Report in build log, see Pattern 10)
- [ ] Unified build settings at project level to reduce module variants
- [ ] Explicitly Built Modules not turned off (on by default)

---

## Resources

**WWDC**: 2018-408, 2022-110364, 2024-10171, 2025-247, 2026-269

**Docs**: /xcode/improving-the-speed-of-incremental-builds, /xcode/improving-build-efficiency-with-good-coding-practices, /xcode/building-your-project-with-explicit-module-dependencies, /swiftui/contentbuilder, /technotes/tn3211-resolving-swiftui-source-incompatibilities-for-state-and-contentbuilder

**Tools**: Xcode Build Timeline, Build with Timing Summary (Product → Perform Action), Modules Report, Instruments Time Profiler

