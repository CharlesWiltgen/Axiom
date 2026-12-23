# Background Processing

Systematic background task implementation and debugging.

## Overview

Background execution is a privilege, not a right. iOS actively limits background work to protect battery life. This skill provides systematic patterns for implementing BGTaskScheduler correctly and debugging "task never runs" issues.

**Energy optimization**: For reducing battery impact of background tasks, see the [Energy](/skills/debugging/energy) skill. This skill focuses on task **mechanics** — making tasks run correctly.

## Key Features

- **7 Common Patterns** – BGAppRefreshTask, BGProcessingTask, BGContinuedProcessingTask, Background URLSession, beginBackgroundTask, Silent Push, SwiftUI backgroundTask modifier
- **Debugging Decision Trees** – "Task never runs", "Task terminates early", "Works in dev not prod"
- **The 7 Scheduling Factors** – Why iOS may not run your task, and which factors gate which background mode
- **Swift 6 Cancellation Integration** – withTaskCancellationHandler for expiration
- **LLDB Testing Commands** – Force task execution during development

## When to Use

- Implementing BGTaskScheduler for the first time
- Debugging why background tasks never run
- Understanding BGAppRefreshTask vs BGProcessingTask
- Testing background execution on a device (Simulator can't run background tasks)
- Integrating Swift Concurrency with task expiration
- Understanding why background work stops when users haven't opened the app for a while

## Example Prompts

- "My background task never runs. I register it, schedule it, but nothing happens."
- "How do I test background tasks? They don't seem to trigger in the simulator."
- "My task gets terminated before it completes. How do I extend the time?"
- "Should I use BGAppRefreshTask or BGProcessingTask?"
- "How do I integrate Swift 6 concurrency with background task expiration?"
- "My background task works in development but not in production."
- "Background sync stops after users haven't opened the app for a week or two."

## Task Types

| Type | Runtime | Use Case |
|------|---------|----------|
| BGAppRefreshTask | ~30s | Keep content fresh |
| BGProcessingTask | Minutes | Maintenance while the device is idle (typically overnight, charging) |
| BGContinuedProcessingTask | Extended | User-initiated work |
| beginBackgroundTask | ~30s | Finish work on background |
| Background URLSession | As needed | Large downloads/uploads |

## Quick Reference

### LLDB Debugging Commands

These work only on a device. Pause the app after a successful `submit`, run a command, then resume.

```text
// Trigger task launch
e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"IDENTIFIER"]

// Trigger expiration
e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateExpirationForTaskWithIdentifier:@"IDENTIFIER"]
```

### Console Log Filter

```
subsystem:com.apple.BackgroundTasks
```

## Common Issues

1. **Task never runs** – Check Info.plist identifier matches exactly (case-sensitive)
2. **Registration fails** – Must register in didFinishLaunchingWithOptions before return
3. **Works in dev, not prod** – Check Low Power Mode, Background App Refresh setting, app not swiped away
4. **Missing setTaskCompleted** – Must call in ALL code paths including errors
5. **Task keeps getting postponed** – Each submit replaces the pending request, so resubmitting from silent-push or other task handlers delays the start

## Related

- [Background Processing Diagnostics](/diagnostic/background-processing-diag) – Symptom-based troubleshooting
- [Background Processing Reference](/reference/background-processing-ref) – Complete API reference
- [Energy](/skills/debugging/energy) – Battery optimization patterns

## Resources

**WWDC**: 2019-707, 2020-10063, 2022-10142, 2023-10170, 2025-227

**Docs**: /backgroundtasks/bgtaskscheduler
