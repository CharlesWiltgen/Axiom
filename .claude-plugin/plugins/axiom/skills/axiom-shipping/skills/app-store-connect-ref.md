
# App Store Connect Reference

## Overview

App Store Connect (ASC) holds TestFlight tester feedback (screenshots and crash submissions), aggregate crash counts per app version in App Analytics (no stack traces), and the App Store Connect API's diagnostics endpoints. Crash reports for App Store and TestFlight builds, and power/performance metrics from your app's users, are viewed in the **Xcode Organizer**, which reads them from your developer account. This reference covers where each lives and how to export it for analysis.

#### ASC vs Xcode Organizer

| Task | Where |
|------|-------|
| App Store / TestFlight crash reports grouped by signature | Xcode Organizer → Crashes |
| TestFlight crash and screenshot feedback from testers | App Store Connect → TestFlight → Feedback |
| Crash counts by app version (no stack traces; opted-in users only) | App Store Connect → App Analytics (Crashes metric) |
| Hang rate, launch time, memory, disk writes, battery, scrolling, terminations | Xcode Organizer (metrics panes); API: `perfPowerMetrics` |
| Hang / launch / disk-write diagnostic signatures | Xcode Organizer; API: `diagnosticSignatures` |
| Engagement, conversion, and monetization | App Store Connect → App Analytics |

---

## Navigating to Crash Data

### App Store and TestFlight crash reports

Xcode → Window → Organizer → Crashes. TestFlight and the App Store collect crash reports for every submitted version; the Crashes organizer shows reports from customers who share diagnostic and usage data, while TestFlight testers share crash reports regardless of that setting. Reports arrive symbolicated if the build was uploaded with symbol information.

The Crashes organizer does **not** include watchdog events, invalid code-signature crashes, thermal events, or jetsam events — get those from the device.

### TestFlight crash feedback in App Store Connect

```
App Store Connect
└── Apps
    └── [Your App]
        └── TestFlight
            └── Feedback
                └── Crashes
```

Filter by platform, app version, build group, build, OS version, or device. Open an entry for the tester's comments and device details; the download icon saves a `.zip` with the crash report and comments (crash reports stay downloadable for 120 days). **Open in Xcode** jumps to the report in Organizer.

Use `crash-analyzer` agent to parse a downloaded report: `/axiom:analyze-crash`

---

## TestFlight Feedback

### Path to Feedback

```
App Store Connect
└── Apps
    └── [Your App]
        └── TestFlight
            └── Feedback
                └── Screenshots
```

### Feedback Entry Contents

Each feedback submission includes:

| Field | Description |
|-------|-------------|
| **Screenshot** | What the tester saw (often most valuable) |
| **Comment** | Tester's description of the issue |
| **App Version** | Exact TestFlight build number |
| **Device Model** | iPhone 15 Pro Max, iPad Air, etc. |
| **OS Version** | iOS 26.2.1, etc. |
| **Battery Level** | Low battery can affect behavior |
| **Available Disk** | Low disk can cause write failures |
| **Connection Type** | Wi-Fi, cellular, or none, plus mobile network type |
| **Time Zone** | The device's time zone setting |
| **App Uptime** | How long the app had been running when feedback was sent |

### Feedback Filtering

Screenshot feedback and crash feedback are separate sidebar entries (Feedback → Screenshots, Feedback → Crashes). Both filter by platform, app version, build group, build, OS version, and device.

### Limitation: No Reply

TestFlight feedback is **one-way**. You cannot respond to testers through ASC. For follow-up:

- Email testers you invited by email; their address appears with the feedback (public-link testers can stay anonymous)
- Add in-app feedback mechanism
- Include your email in TestFlight notes

---

## Power and Performance Metrics

### Path to Metrics

These live in Xcode, not the App Store Connect website: Xcode → Window → Organizer → select the app → a metric pane (Organizer opens to the Insights overview the first time). The same data is available from the App Store Connect API (`perfPowerMetrics`).

### Available Metrics Categories

| Category | What It Shows |
|----------|---------------|
| **Hang Rate** | Main thread hangs > 250ms |
| **Disk Writes** | Excessive disk I/O patterns |
| **Launch Time** | App startup performance |
| **Memory** | Peak memory usage, terminations |
| **Battery** | Energy usage during foreground/background |
| **Scrolling** | Scroll hitch rate |

### Terminations

The Organizer's Terminations pane groups terminations by the reasons Apple lists below, crashes included. Aborts, Bad Access and Illegal Instruction are crashes; read their stack traces in the Crashes organizer.

| Termination Type | Cause |
|------------------|-------|
| **Aborts** | `abort()`/SIGABRT, usually an uncaught exception or failed C `assert()` (a crash) |
| **Memory Limit** | Foreground app used more memory than the system can provide |
| **Bad Access** | Invalid memory access, such as a null dereference (a crash) |
| **Illegal Instruction** | An instruction the system cannot interpret (a crash) |
| **App Watchdog** | App took too long to launch (no launch limit on macOS) |
| **Memory Pressure** | System reclaimed memory, usually from a backgrounded app; lower memory at suspension |
| **Task Timeout** (background) | Background task did not finish in its allotted time |
| **File Lock** (background) | App held a lock on a shared App Group file when backgrounded |

### Comparing Versions

Each bar in an Organizer metric graph is one app version; click a version's bar to see:

- Did the metric improve or regress?
- Which version introduced a spike?
- Performance trends over releases

---

## Exporting Data

### Manual Export

1. TestFlight feedback: open the entry and click the download icon (`.zip` with crash report or screenshot plus comments)
2. App Store crash reports: export individual reports from the Xcode Organizer's Crashes pane

### App Store Connect API

For automated export, use the [App Store Connect API](https://developer.apple.com/documentation/appstoreconnectapi):

```bash
# Get power and performance metrics (no crash reports)
GET /v1/apps/{id}/perfPowerMetrics

# Authentication requires API key from ASC
# Users and Access → Integrations → App Store Connect API
```

**API capabilities:**

| Endpoint | Data |
|----------|------|
| `perfPowerMetrics` | Performance and power metrics |
| `diagnosticSignatures` | Hang, launch, disk-write signatures (App Store builds; not crashes) |
| `diagnosticLogs` | Call stacks for one signature |
| `betaTesters` | TestFlight tester info |
| `betaFeedbackCrashSubmissions`, `betaFeedbackScreenshotSubmissions` | TestFlight crash + screenshot feedback |

### MCP-Powered Access

If **asc-mcp** is configured, you can access ASC data programmatically from Claude Code:

| Manual ASC Action | asc-mcp Tool |
|-------------------|-------------|
| TestFlight crash reports + logs | `beta_feedback_list_crashes`, `beta_feedback_get_crash_log` |
| App Store hang / launch / disk-write diagnostics (App Store builds only; not crashes) | `metrics_build_diagnostics`, `metrics_get_diagnostic_logs` |
| List TestFlight testers | `builds_get_beta_testers` |
| View app reviews | `reviews_list`, `reviews_stats` |
| Respond to reviews | `reviews_create_response` |
| Check build status | `builds_get_processing_state` |
| Export sales data | `analytics_sales_report` (requires vendor_number) |

**Setup and workflows**: See axiom-shipping (skills/asc-mcp.md)

---

## Best Practices

### Daily Monitoring

1. Check crash counts for the new version (App Analytics Crashes metric, or the Organizer)
2. Review any new crash signatures
3. Monitor for version-to-version regressions

### Crash Triage Priority

The percentages are a rule of thumb, not App Store Connect thresholds. Set yours from your own baseline crash rate.

| Priority | Criteria |
|----------|----------|
| **P0 - Critical** | >1% of users affected, data loss risk |
| **P1 - High** | >0.5% affected, user-facing impact |
| **P2 - Medium** | <0.5% affected, workaround exists |
| **P3 - Low** | Rare, edge case, no impact |

### Correlating with Releases

After each release:

1. Give crash data time to arrive: Apple says TestFlight crashes reach the Xcode Organizer within minutes, and other reports can lag by up to a day when you first distribute the app
2. Compare crashes per session (App Analytics Crashes ÷ Sessions, filtered by app version) with the previous version over a date range of the same length
3. Investigate any new top crash signatures
4. Check TestFlight feedback for user reports

---

## Common Questions

### Why don't I see crashes in the Organizer?

| Cause | Fix |
|-------|-----|
| Too recent | Wait up to a day after you first distribute the app; TestFlight crashes arrive within minutes |
| No users yet | Need active installs to report |
| User opted out | App Store customers must share diagnostics; TestFlight testers always share |
| Build not distributed | Must be TestFlight or App Store |
| Watchdog, code-signature, thermal, or jetsam termination | Not in the Crashes organizer — collect from the device |

### Why are crashes unsymbolicated?

Organizer crash reports arrive symbolicated if the build was uploaded with symbol information (dSYMs). **dSYM files** contain the debug symbols that map memory addresses back to function names and line numbers.

**Verify dSYMs were uploaded:**
1. Xcode → Window → Organizer → Archives → select build
2. Right-click → "Show in Finder" → right-click `.xcarchive` → "Show Package Contents"
3. Check `dSYMs/` folder contains `.dSYM` bundles

**Manual symbolication workflow:**
```bash
# 1. Export the report from Xcode Organizer → Crashes, or download a TestFlight
#    crash .zip from ASC (TestFlight → Feedback → Crashes)

# 2. Find the binary UUID and load address
# .crash (text): the Binary Images section
grep --after-context=2 "Binary Images" crash.crash
# Look for: 0x100000000 - 0x100ffffff MyApp arm64 <UUID>
# .ips (JSON): line 1 is a header; images are in usedImages (base is decimal)
tail -n +2 crash.ips | jq '.usedImages[] | {name, uuid: (.uuid | ascii_upcase), base}'

# 3. Locate matching dSYM on your machine. mdfind matches the UUID case-sensitively,
#    uppercase 8-4-4-4-12; convert a .crash UUID (32 hex, no hyphens, printed in <>) first:
echo "<UUID>" | tr -d '<>' | tr a-f A-F | sed -E 's/^(.{8})(.{4})(.{4})(.{4})(.{12})$/\1-\2-\3-\4-\5/'
mdfind "com_apple_xcode_dsym_uuids == <UUID>"

# 4. Symbolicate an address
atos -arch arm64 -o MyApp.app.dSYM/Contents/Resources/DWARF/MyApp \
     -l 0x100000000 0x100045abc
# Output: -[UserManager currentUser] (in MyApp) (UserManager.m:42)
```

**Common symbolication failures:**

| Symptom | Cause | Fix |
|---------|-------|-----|
| All addresses unsymbolicated | dSYMs not uploaded | Re-upload from Xcode Organizer |
| Only your code unsymbolicated | dSYM UUID mismatch | Rebuild from same commit |
| System frameworks unsymbolicated | Normal for device-specific | Use `atos` with device support files |

See `crash-analyzer` agent for automated parsing: `/axiom:analyze-crash`

### ASC vs Organizer: Which stack trace is better?

They are different sources:
- **Organizer** — App Store and TestFlight crash reports grouped by signature, integrated with your Xcode project (click to jump to code)
- **ASC** — the crash feedback a TestFlight tester chose to submit, with their comments; **Open in Xcode** takes you to the Organizer report

---

## Field Diagnostics with MetricKit

For device-level crash diagnostics, hang call stacks, and custom telemetry beyond the Organizer's aggregated metrics, see `axiom-performance (skills/metrickit-ref.md)`.

**Key difference**: the Organizer shows aggregated trends for team visibility. MetricKit provides per-device diagnostics you can correlate with your own telemetry.

---

## Related

**Skills**: axiom-shipping (skills/testflight-triage.md) (Xcode Organizer workflows), axiom-shipping (skills/asc-mcp.md) (programmatic ASC access via MCP)

**Agents**: crash-analyzer (automated crash log parsing)

**Commands**: `/axiom:analyze-crash`

---

## Resources

**WWDC:** 2020-10076, 2020-10078, 2021-10203, 2021-10258

**Docs:** /app-store-connect/api, /xcode/diagnosing-issues-using-crash-reports-and-device-logs
