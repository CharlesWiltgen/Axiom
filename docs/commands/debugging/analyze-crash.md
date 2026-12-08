# /axiom:analyze-crash

Parse and analyze iOS/macOS crash logs to identify root cause (launches the `crash-analyzer` agent).

## Command

```bash
/axiom:analyze-crash
```

## What It Does

1. **Parse crash report** – JSON .ips, MetricKit JSON, .xccrashpoint bundles or text .crash format
2. **Extract key fields** – Exception type, codes, crashed thread, frames
3. **Check symbolication** – Symbolicates with xcsym and reports missing or mismatched dSYMs
4. **Categorize crash pattern** – Force unwrap, bad memory access, concurrency violation, watchdog, jetsam, etc.
5. **Generate analysis** – Actionable diagnostics with specific next steps

## When to Use

- You have a crash log from TestFlight or production
- You need to understand a .ips or .crash file
- You want to identify the crash pattern without manually reading the report

## Related

- [crash-analyzer](/agents/crash-analyzer) – The agent behind this command
- [testflight-triage](/skills/debugging/testflight-triage) – Crash investigation using Xcode Organizer
- [/axiom:triage](/commands/debugging/triage) – Use this instead when you have many grouped crashes from Sentry or App Store Connect, not one file
