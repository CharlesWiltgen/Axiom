## Cursor MCP Tool Boundary

The `xclog`, `axsym`, and `xcprof` examples below are reference syntax, not executable commands for Cursor. Map each subcommand to the same-named MCP tool—for example, `xclog launch` to `axiom_xclog_launch`, `axsym crash` to `axiom_axsym_crash`, and `xcprof record` to `axiom_xcprof_record`—and preserve its arguments as structured fields. Do not run a bare helper binary. If a required MCP tool is unavailable, stop and report that the Axiom MCP integration is missing; do not fall back to a same-named executable.


# Xcode Debugging

## Overview

Check build environment BEFORE debugging code. **Core principle** Many "mysterious" Xcode issues are environment problems (stale Derived Data, stuck simulators, zombie processes), not code bugs.

## Example Prompts

These are real questions developers ask that this skill is designed to answer:

#### 1. "My build is failing with 'BUILD FAILED' but no error details. I haven't changed anything. What's going on?"
→ The skill shows environment-first diagnostics: check Derived Data, simulator states, and zombie processes before investigating code

#### 2. "Tests passed yesterday with no code changes, but now they're failing. This is frustrating. How do I fix this?"
→ The skill explains stale Derived Data and intermittent failures, shows the fix (clean Derived Data)

#### 3. "My app builds fine but it's running the old code from before my changes. I restarted Xcode but it still happens."
→ The skill demonstrates that Derived Data caches old builds, shows how deletion forces a clean rebuild

#### 4. "The simulator says 'Unable to boot simulator' and I can't run tests. How do I recover?"
→ The skill covers simulator state diagnosis with simctl and safe recovery patterns (erase/shutdown/reboot)

#### 5. "I'm getting `no such module 'SomePackage'` errors after updating SPM dependencies. How do I fix this?"
→ The skill checks that the target lists the package's product, then uses the clean Derived Data workflow for "phantom" module errors

---

## Red Flags — Check Environment First

If you see ANY of these, suspect environment not code:
- "It works on my machine but not CI"
- "Tests passed yesterday, failing today with no code changes"
- "Build succeeds but old code executes"
- "Build sometimes succeeds, sometimes fails" (intermittent failures)
- "Simulator stuck at splash screen" or "Unable to install app"
- xcodebuild processes left over from builds that should have finished (rule of thumb: running for over 30 minutes with no build you can account for)

## Mandatory First Steps

**ALWAYS run these commands FIRST** (before reading code):

```bash
# 1. Check processes (exit 1 = none, 0 = listed, 2/3 = inventory failed).
#    -x matches exact names, so the `xcodebuildmcp` MCP server and CoreSimulator services are skipped
pgrep -lx xcodebuild; echo "pgrep exit=$?"
pgrep -lx DeviceHub; echo "pgrep exit=$?"

# 2. Check Derived Data size (size alone does not prove it is stale)
du -sh ~/Library/Developer/Xcode/DerivedData

# 3. Check simulator states (stuck Booting?)
xcrun simctl list devices | grep -E "Booted|Booting|Shutting Down"
```

#### What these tell you
- **0 processes + small Derived Data + no booted sims** → Environment clean, investigate code
- **Unaccounted-for xcodebuild processes OR simulators stuck** → Environment problem; investigate, then clean only what is confirmed
- **Stale code executing OR intermittent failures** → Clean this project's Derived Data regardless of size

#### Why environment first
- The checks are quick, and they rule out a whole class of causes
- No code change fixes an environment problem, so debugging code first is wasted time

## Quick Fix Workflow

### Finding Your Scheme Name

If you don't know your scheme name:
```bash
# List available schemes
xcodebuild -list
```

### For Stale Builds / "No such module" Errors
For a module error, first check that the failing target lists the package's product (target → General → Frameworks, Libraries, and Embedded Content). Cleaning can't fix a product that was never added.
```bash
# Clean this project
xcodebuild clean -scheme YourScheme
# Remove only THIS project's DerivedData folder; other projects and running builds use the rest
DD_SETTINGS=$(mktemp "${TMPDIR:-/tmp}/build-settings.XXXXXX")
# Pass the same -workspace or -project as the build (a CocoaPods folder has both)
xcodebuild -showBuildSettings -workspace YourApp.xcworkspace -scheme YourScheme > "$DD_SETTINGS"
PROJECT_DD=$(sed -n 's/^ *BUILD_DIR = \(.*\)\/Build\/Products$/\1/p' "$DD_SETTINGS" | head -1)
case "$PROJECT_DD" in
  "$HOME/Library/Developer/Xcode/DerivedData/"?*) rm -rf "$PROJECT_DD" ;;
  *) echo "Not under the default DerivedData: '$PROJECT_DD'; inspect before deleting" ;;
esac
rm -rf .build/ build/

# Rebuild, captured with axbuild (see axiom-build "Capture Build and Test Diagnostics")
"$AXBUILD" xcodebuild build -workspace YourApp.xcworkspace -scheme YourScheme \
  -destination "<ACTUAL_DESTINATION>"
```

### For Simulator Issues
```bash
# Shut down only the affected simulator; other sessions may be using the rest
xcrun simctl shutdown <device-uuid>

# If simctl command fails, retry and check its state
xcrun simctl shutdown <device-uuid>
xcrun simctl list devices

# If still stuck, erase specific simulator
xcrun simctl erase <device-uuid>

# Nuclear option, only when no other session or person is using simulators on this Mac:
# force-quit the simulator GUI (Device Hub).
killall -9 DeviceHub

# Verify against the PROCESS, not $?.
pgrep -lx DeviceHub    # exact name; must print nothing (exit 1)
```

### For Suspected Zombie Processes
```bash
# Inventory first: exit 1 = none, 0 = listed, 2/3 = inventory failed
pgrep -lx xcodebuild; echo "pgrep exit=$?"

# Inspect each PID: owner, parent, state, start time and CPU time. Age alone proves nothing.
ps -ww -o pid,ppid,user,stat,lstart,etime,time,command -p <PID>

# Stop only a confirmed abandoned build this task started; TERM first, then verify
kill -TERM <PID>
pgrep -lx xcodebuild
```
Never `killall xcodebuild`: other sessions, CI jobs and archives on the same Mac are killed with it.

### For Test Failures
```bash
# Isolate failing test
"$AXBUILD" xcodebuild test -workspace YourApp.xcworkspace -scheme YourScheme \
  -destination "<ACTUAL_DESTINATION>" \
  -only-testing:YourTests/SpecificTestClass
```

## Simulator Verification (Optional)

After applying fixes, verify in simulator with visual confirmation.

### Quick Screenshot Verification

```bash
# 1. Boot simulator (if not already)
xcrun simctl boot "iPhone 18 Pro"    # any device `xcrun simctl list devices available` lists
# $UDID: the UDID of the device you just booted, from `xcrun simctl list devices booted`. Not `booted`: with several up, it silently targets one of them

# 2. Build for that device, then install (`xcodebuild build` does not install)
"$AXBUILD" xcodebuild build -workspace YourApp.xcworkspace -scheme YourScheme \
  -destination "platform=iOS Simulator,id=$UDID" -derivedDataPath build
xcrun simctl install $UDID build/Build/Products/Debug-iphonesimulator/YourApp.app

# 3. Launch app
xcrun simctl launch $UDID com.your.bundleid

# 4. Wait for UI to stabilize
sleep 2

# 5. Capture screenshot
xcrun simctl io $UDID screenshot /tmp/verify-build-$(date +%s).png
```

### Using Axiom Tools

**Quick screenshot**:
```bash
/axiom-screenshot
```

**Full simulator testing** (with navigation, state setup):
```bash
/axiom-test-simulator
```

### When to Use Simulator Verification

Use when:
- **Visual fixes** — Layout changes, UI updates, styling tweaks
- **State-dependent bugs** — "Only happens in this specific screen"
- **Intermittent failures** — Need to reproduce specific conditions
- **Before shipping** — Final verification that fix actually works

**Pro tip**: If you have debug deep links (see `axiom-swift (skills/deep-link-debugging.md)` skill), you can navigate directly to the screen that was broken:
```bash
xcrun simctl openurl $UDID "debug://problem-screen"
sleep 1
xcrun simctl io $UDID screenshot /tmp/fix-verification.png
```

## Decision Tree

```
Test/build failing?
├─ BUILD FAILED with no details?
│  └─ Delete this project's Derived Data → rebuild
├─ Build intermittent (sometimes succeeds/fails)?
│  └─ Delete this project's Derived Data → rebuild
├─ Build succeeds but old code executes?
│  └─ Delete this project's Derived Data → rebuild
├─ "Unable to boot simulator"?
│  └─ xcrun simctl shutdown <device-uuid> → erase that simulator
├─ "No such module PackageName"?
│  └─ Check the target lists the package's product; if it does, clean + delete this project's Derived Data → rebuild
├─ Tests hang indefinitely?
│  └─ Check simctl list → reboot simulator
├─ Tests crash?
│  └─ Check ~/Library/Logs/DiagnosticReports/*.ips
└─ Code logic bug?
   └─ Use systematic-debugging skill instead
```

## Common Error Patterns

| Error | Fix |
|-------|-----|
| `BUILD FAILED` (no details) | Delete this project's Derived Data |
| `Unable to boot simulator` | `xcrun simctl shutdown <uuid>`, then `xcrun simctl erase <uuid>` |
| `no such module` | Check the target lists the package's product, then clean + delete this project's Derived Data |
| Tests hang | Check simctl list, reboot simulator |
| Stale code executing | Delete this project's Derived Data |

**Predicted vs. built issues (OS27)**: Xcode 27 surfaces *predicted* issues inline **before** you build, rendered with a subtle, theme-blended style. They firm up into full-color warnings/errors when you build — or vanish if already resolved. A predicted issue is not yet a confirmed build failure: build (or check the build log) before treating an inline marker as real, so environment-first triage stays honest.

## Useful CLI Tools

```bash
# Show build settings
xcodebuild -showBuildSettings -scheme YourScheme

# List schemes/targets
xcodebuild -list

# Verbose output
xcodebuild -verbose build -scheme YourScheme

# Build the app and tests once, then run the tests as often as needed without rebuilding
xcodebuild build-for-testing -scheme YourScheme -destination "<ACTUAL_DESTINATION>"
xcodebuild test-without-building -scheme YourScheme -destination "<ACTUAL_DESTINATION>"

# Version and build number management (agvtool)
xcrun agvtool what-marketing-version          # Current version (e.g., 2.0)
xcrun agvtool what-version                    # Current build number
xcrun agvtool next-version -all               # Bump build number
xcrun agvtool new-version -all 42             # Set specific build number
xcrun agvtool new-marketing-version 2.1       # Set marketing version

# Validate asset catalogs by compiling them (no bare "lint" subcommand). Read the output:
# warnings such as a missing image file still exit 0, and print only with --warnings
mkdir -p /tmp/actool-out    # actool fails if the output directory doesn't exist
xcrun actool Assets.xcassets --compile /tmp/actool-out \
  --warnings --errors --notices \
  --platform iphoneos --minimum-deployment-target 26.0 \
  --app-icon AppIcon --output-partial-info-plist /tmp/partial.plist
```

- `axsym crash <file>` — Structured crash symbolication with LLM-friendly JSON output. Use for any `.ips`, MetricKit, or legacy `.crash` text file. See `axiom-tools (skills/axsym-ref.md)`.

## Device Management (devicectl)

`devicectl` is the Core Device CLI (replaces legacy `idevice*` tools) for installing, launching, and inspecting devices from the command line. Reach for it when an issue doesn't reproduce in Simulator:

```bash
xcrun devicectl device install app --device <udid> MyApp.app
xcrun devicectl device process launch --device <udid> com.your.bundleid
xcrun devicectl device info apps --device <udid>
xcrun devicectl device info processes --device <udid>
```

`xcrun devicectl list devices` inventories physical devices *and* simulators together (a `Reality` column distinguishes them). For the full tool map, the verified simulator-capable subcommand matrix, `--json-output` parsing keys, and the devicectl-vs-simctl division of labor, see `axiom-tools (skills/device-control-ref.md)`.

## Device Hub (OS27)

Xcode 27 unifies simulators and physical devices in **Device Hub** — a standalone app that auto-launches when you build and run to a simulator (you don't need to open Xcode). Its canvas, the five-panel inspector, and the full GUI reference live in `axiom-tools (skills/device-control-ref.md)`. The canonical *debugging* use is reproducing a device-only bug on a simulator:

1. **Capture from the device** — *Pair Nearby Device* (wireless), install any needed configuration profile (e.g. a CoreLocation logging profile; reboot for privacy), reproduce the bug, then screenshot it, run a *sysdiagnose* for system-level diagnostics, and download the app's **data container**.
2. **Match on the simulator** — select the matching model, replace your data container with the device's (Apps panel), then mirror the triggering config: rotation, simulated location, Dynamic Type size.

Device-only bugs often need a *confluence* of conditions (e.g. landscape + a specific location + max text size, all at once); the inspector lets you reproduce every one of them in a single place. `simctl` and `devicectl` remain the scriptable path for CI and headless verification — Device Hub is a GUI over the same operations.

## Crash Log Analysis

```bash
# Recent crashes
ls -lt ~/Library/Logs/DiagnosticReports | grep '\.ips$' | head -5

# Triage a report: pattern + symbolicated crashed thread (Axiom's axsym)
axsym crash --format=summary MyCrash.ips

# Symbolicate every thread at once (LLDB Python script). Without these flags, crashlog opens an interactive
# session and symbolicates only the crashed thread
xcrun crashlog --mode batch --no-crashed-only MyCrash.ips

# Symbolicate one frame. -o is the .dSYM's DWARF file (DEBUG_INFORMATION_FORMAT=dwarf-with-dsym; Debug's default
# dwarf makes none) or, while the build's intermediate files exist, the built binary itself. Its UUID
# (xcrun dwarfdump --uuid) must match the report's: a rebuilt binary named the wrong function (measured).
# With ENABLE_DEBUG_DYLIB on (Debug), the code is in YourApp.debug.dylib; otherwise in YourApp.
# The .ips gives that image's "base" (usedImages) and each frame's "imageOffset", both in decimal:
# -l is the base and the address is base + imageOffset, minus 1 for a caller frame (any below the top
# of its thread), or atos names the wrong line.
xcrun atos -o YourApp.app.dSYM/Contents/Resources/DWARF/YourApp.debug.dylib \
  -arch arm64 -l "$(printf '0x%x' <base>)" "$(printf '0x%x' $((<base> + <imageOffset> - 1)))"
```

## Common Mistakes

❌ **Debugging code before checking environment** — Always run mandatory steps first

❌ **Ignoring simulator states** — A simulator stuck in "Booting" blocks every test run; shut it down and boot it again

❌ **Assuming git changes caused the problem** — Derived Data caches old builds despite code changes

❌ **Running full test suite when one test fails** — Use `-only-testing` to isolate

## Real-World Impact

**Before** Debugging code that isn't the code that's running
**After** Environment check → clean Derived Data → problem solved

**Key insight** Check environment first, debug code second.
