---
name: hang-diagnostics
description: Systematic diagnosis and resolution of app hangs, watchdog terminations, and main thread blocking
---

# Hang Diagnostics

Systematic diagnosis and resolution of app hangs — when the main thread is busy or blocked long enough that the app stops responding to user input. Most of Apple's tools report a hang once the main run loop is unresponsive for more than 250 ms.

## When to Use

Use this skill when:
- App freezes briefly during use
- UI doesn't respond to touches
- System shows "App not responding" dialog
- Xcode Organizer reports hang diagnostics
- MetricKit delivers MXHangDiagnostic payloads
- App is killed by the watchdog during launch or transitions
- A user can reproduce a freeze you can't, and you need their device to capture evidence

**Not a hang?** If animations stutter but the app stays responsive, that's a hitch — see [swiftui-performance](/skills/ui-design/swiftui-performance). If the app feels slow but responds to touches, that's lag — see [performance-profiling](/skills/debugging/performance-profiling).

## Example Prompts

- "My app freezes for a few seconds when loading data."
- "Users are seeing 'app not responding' dialogs."
- "Xcode Organizer shows hang reports — how do I read them?"
- "My app gets killed on launch with a watchdog termination."
- "How do I find what's blocking my main thread?"
- "What can end users run on iOS to capture per-thread stacks during a hang?"
- "Why doesn't our crash reporter show anything for this freeze?"

## What This Skill Provides

### Hang Classification

Every hang has one of two root causes:

| Root Cause | Main Thread Is... | Diagnosed With |
|------------|-------------------|----------------|
| **Busy** | Doing work (CPU high) | Time Profiler |
| **Blocked** | Waiting on something (CPU low) | System Trace |

The skill provides a decision tree to determine which type you have and which Instruments tool to use.

### Common Hang Patterns

Eight before/after code patterns covering the most frequent causes:
- Synchronous file I/O on main thread
- Unfiltered notification observers
- Expensive formatter creation in loops
- `DispatchQueue.main.sync` from background (deadlock risk)
- Semaphore blocking for async results
- Lock contention between threads
- Too much work at app launch (watchdog kills)
- Image processing on main thread

### Watchdog Termination Reference

Time limits for key app transitions (launch ~20s, background ~5s, foreground ~10s) and how to identify watchdog kills in crash logs.

### Field Diagnostics

How to use Xcode Organizer hang reports and MetricKit hang diagnostics (the typed `DiagnosticReport` stream on the 27 platforms, MXHangDiagnostic earlier) to diagnose hangs that only occur in production. Covers the Xcode 27 Organizer's hang-fix recommendations and calibrated hang-rate Metric Goals.

### End-User Capture

How to get hang evidence from users' devices without developer tools — triggering a sysdiagnose during the hang (its stackshot records per-thread backtraces of every process), sharing `.ips` reports from Settings > Analytics Data, and why crash SDKs stay silent on hangs (a hang raises no exception).

### Prevention Checklist

A pre-ship verification checklist covering file I/O, dispatch patterns, formatters, notification observers, launch work, image processing, and database queries.

## Related

- [performance-profiling](/skills/debugging/performance-profiling) – Instruments workflows for CPU, memory, and general performance
- [swift-concurrency](/skills/concurrency/swift-concurrency) – Async/await patterns to replace blocking code
- [energy](/skills/debugging/energy) – Battery drain diagnosis (hangs and energy issues share root causes)

## Resources

**WWDC**: 2021-10258, 2022-10082, 2026-268

**Docs**: /xcode/analyzing-responsiveness-issues-in-your-shipping-app, /metrickit/mxhangdiagnostic
