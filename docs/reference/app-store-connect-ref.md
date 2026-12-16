---
name: app-store-connect-ref
description: Use when navigating App Store Connect to find crash data, read TestFlight feedback, interpret metrics dashboards, or export diagnostic logs
---

# App Store Connect Reference

A guide to finding crash reports, TestFlight feedback, and performance metrics across App Store Connect (ASC) and the Xcode Organizer, and exporting them for analysis. It's for developers triaging crashes and regressions in TestFlight and App Store builds.

## When to Use This Reference

Use this reference when:
- Triaging crash reports from TestFlight and the App Store
- Reviewing TestFlight feedback from beta testers
- Monitoring performance metrics across app versions
- Exporting crash logs or metrics through the App Store Connect API
- Deciding between App Store Connect and Xcode Organizer for crash analysis

## Example Prompts

Questions you can ask your assistant that will draw from this reference:

- "How do I find crash reports in App Store Connect?"
- "Where do I see TestFlight feedback screenshots?"
- "How do I compare crash rates between app versions?"
- "Why don't I see crashes in App Store Connect?"
- "Why are my App Store Connect crash logs unsymbolicated?"
- "How do I export crash data from the App Store Connect API?"
- "What's the difference between ASC and Xcode Organizer for crash triage?"

## What's Covered

### Crashes
- Where crash data lives: App Store and TestFlight crash reports in the Xcode Organizer's Crashes pane, tester crash feedback in App Store Connect (TestFlight → Feedback → Crashes), and crash counts per app version in App Store Connect's App Analytics
- What the Crashes organizer leaves out: watchdog, code-signature, thermal, and jetsam terminations
- Downloading TestFlight crash feedback (`.zip` with the crash report and comments)

### TestFlight Feedback
- Feedback entry contents: screenshot, comment, device, OS, battery, disk, connection type, time zone, app uptime
- Filtering by platform, app version, build group, build, OS version, and device
- The one-way limitation, and how to follow up with testers

### Metrics
- Power and performance metrics in the Xcode Organizer: hang rate, disk writes, launch time, memory, battery, scrolling
- Termination reasons in the Organizer's Terminations pane, crashes included: aborts, memory limit, bad access, illegal instruction, app watchdog, memory pressure, and the background-only task timeout and file lock
- Comparing versions

### Exporting Data
- Manual export
- App Store Connect API: `perfPowerMetrics`, `diagnosticSignatures`, `diagnosticLogs`, `betaTesters`, `betaFeedbackCrashSubmissions`, `betaFeedbackScreenshotSubmissions`
- asc-mcp tool equivalents for manual ASC actions

### Best Practices and Common Questions
- Daily monitoring, crash triage priority (P0–P3), correlating crashes with releases
- Missing crashes, dSYM checks and manual symbolication with `atos`, ASC vs. Organizer

## Documentation Scope

This page documents the `app-store-connect-ref` skill (in the `axiom-shipping` suite), the guide your assistant uses to find crash and performance data in App Store Connect and the Xcode Organizer. To parse crash logs you've downloaded, use the [analyze-crash](/commands/debugging/analyze-crash) command.

## Related

- [testflight-triage](/skills/debugging/testflight-triage) – The same crashes and feedback through Xcode Organizer, which links stack frames to your code
- [asc-mcp](/skills/shipping/asc-mcp) – Reach this ASC data from your assistant through asc-mcp's MCP tools
- [metrickit-ref](/reference/metrickit-ref) – Per-device diagnostics, hang call stacks, and custom telemetry beyond the Organizer's aggregated metrics
- [xctrace-ref](/reference/xctrace-ref) – Profile locally from the command line once Metrics shows a launch-time or hang regression

## Resources

**WWDC**: 2020-10076, 2020-10078, 2021-10203, 2021-10258

**Docs**: /app-store-connect/api, /xcode/diagnosing-issues-using-crash-reports-and-device-logs
