---
name: production-triage
description: Systematic workflow for triaging production crash groups from Sentry and App Store Connect — fetch, classify, cluster, flag suspension noise, and rank by user impact
---

# Production Crash and Hang Triage

A systematic workflow for triaging grouped production crashes and hangs from Sentry and App Store Connect. Get the whole picture before you dive into any single crash, so you don't fix the wrong thing while your top crash keeps climbing.

## When to Use

Use this skill when:
- A Sentry or App Store Connect dashboard shows many crash groups and you're not sure where to start
- You're preparing a triage report before a sprint or incident review
- You wonder whether a spike in crashes is real or driven by suspension and idle-runloop noise
- You want to know whether a crash family flagged as fixed has really stopped on your latest build
- Several Sentry issues look different but might share a root cause

**Core principle:** Understand the crash landscape before touching code, and rank by affected users, not by how alarming a crash looks.

## Example Prompts

Questions you can ask your assistant that will draw from this skill:

- "Triage my Sentry crashes and tell me what to fix first."
- "What are my top crash families in App Store Connect?"
- "Is my crash rate inflated by suspension or idle-runloop noise?"
- "Are the crashes flagged as fixed in a newer build really gone?"
- "Cluster these Sentry groups and tell me which ones are the same bug."
- "Show me a ranked report of production crashes by affected users."

## What This Skill Provides

### The Pipeline
- Your assistant fetches and normalizes the issues, `axsym triage` classifies and clusters them without network access or dSYMs, and the triage-analyzer agent merges clusters into families and ranks them
- The NormalizedReport format that `axsym triage` reads: JSON Lines, one grouped issue per line

### Fetching from Sentry
- Finding an auth token without ever asking you to paste it, and checking its scope before the full fetch
- Listing unresolved issues with mandatory cursor pagination
- Ranking from the list payload and fetching individual events only where needed
- Getting each issue's release and OS-version spread from its tag values, because a single event carries only one of each

### Fetching from App Store Connect
- Pulling TestFlight crash logs, and App Store hang, launch, and disk-write signatures, with the asc-mcp tools (an App Store Connect MCP server); App Store crash reports aren't in the API, so they come from an Xcode Organizer export
- Building a minimal report from exception codes alone when a TestFlight crash has no log, with reduced confidence noted in the report

### Noise Classification
- Recognizing idle-runloop hangs (`anr_idle_runloop`), which the `noise.anr_suspension.v1` rule flags as likely suspension noise to review, never as a verdict (see [Suspension Noise](#suspension-noise-the-common-false-positive) below)
- Separating those from real main-thread blocks (`anr_main_thread_block`), which are genuine responsiveness failures and never flagged as noise
- Five noise classes, each with a `deprioritize_safety` rating that says how safe it is to act on the flag: likely suspension, possibly fixed in a newer build, third-party or system frames only, OS versions below your floor, and low user impact

### Clustering and Ranking
- Reading the mechanical clusters `axsym triage` produces, and splitting low-confidence clusters that lump unrelated issues under one system frame
- Merging clusters that share a root cause into families
- Checking whether a family involves a vendored Swift package by searching for the package's source filenames, since its name never appears in the frames
- Ranking families by affected users

### Reporting and Follow-Up
- The flag-never-hide rule: every noise-flagged issue appears in the report, so you decide what to dismiss
- Why the count of candidate families is not a count of real bugs
- Resolving a Sentry issue in a specific release, or archiving it when a fix isn't verified, and why closing issues doesn't change the crash-free rate
- The Xcode 27 Organizer's Generate Recommendations as a second opinion on hang families

## Key Pattern

### The Triage Report Structure

A triage report has three sections, and every issue appears in one of them:

| Section | What it contains |
|---------|------------------|
| Top real-bug families | Clusters with no noise flags, ranked by affected users, each with its pattern, a root-cause hypothesis, and a next step |
| Deprioritized as likely noise | Every noise-flagged issue with its noise class, safety rating, reason, and impact, sorted least-safe first, to review before closing |
| Skipped | Reports that were malformed or couldn't be classified |

### Suspension Noise: The Common False Positive

Sentry and App Store Connect both report idle-runloop hangs alongside real crashes. The shape is consistent with the system suspending an idle, backgrounded app rather than a code bug, but review it rather than dismissing it on shape alone: real watchdog-terminated hangs inside system callouts look identical, and MetricKit's hang diagnostics and watchdog-exit counts are what tell them apart. If the issue keeps growing across releases, treat it as real whatever its shape. In one real project, the top issue by user count had this shape, was labelled noise, and turned out to be a real, growing bug, which is why the report never hides one.

## Documentation Scope

This page documents the `production-triage` skill in the `axiom-shipping` suite. Your assistant uses its fetch patterns, report format, noise classification rules, and clustering approach when you ask about Sentry or App Store Connect crash groups. The `axiom-shipping` and `axiom-performance` routers both send corpus triage questions to it.

## Related

- [triage-analyzer](/agents/triage-analyzer) – The agent that runs this pipeline end to end and writes the ranked report
- [/axiom:triage](/commands/debugging/triage) – The command that starts a corpus triage
- [testflight-triage](/skills/debugging/testflight-triage) – For a single crash or TestFlight feedback in Xcode Organizer, rather than a corpus of grouped issues
- [hang-diagnostics](/skills/debugging/hang-diagnostics) – Investigating a single hang once triage points you at one
- [grdb-app-groups](/skills/persistence/grdb-app-groups) – Suspension defense for the `0xdead10cc` crashes that triage flags in GRDB and SQLite code
- [axsym-ref](/reference/axsym-ref) – The `triage` subcommand and the `pattern_tag` values this skill classifies with

## Resources

**Docs**: /xcode/diagnosing-issues-using-crash-reports-and-device-logs, /xcode/understanding-the-exception-types-in-a-crash-report
