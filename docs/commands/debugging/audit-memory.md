---
name: audit-memory
description: Scan your Swift code for memory leaks — timer, observer, closure-capture, delegate, view-callback, and PhotoKit patterns, plus missing cleanup — with file:line references and severity ratings
allowed-tools: Glob(*.swift), Grep(*)
---

# /axiom:audit memory

Scans your Swift code for the patterns behind most memory leaks and reports each finding with its file, line, and severity. The command launches the memory-auditor agent, which only reads and searches your code; it never changes it.

## When to Use

Run this command when:
- App memory grows steadily during use
- Instruments shows several instances of a view controller that should have been released
- The app is terminated for exceeding its memory limit
- You've added timers, observers, or closure-based callbacks
- You're preparing a release

## What It Checks

### Six Known Leak Patterns

| Pattern | Severity | What it looks for |
|---------|----------|-------------------|
| Timer leaks | Critical | Repeating timers with no matching `invalidate()` |
| Observer leaks | High | Block-based `addObserver` calls whose token is never removed, and stored Combine subscriptions that capture `self` strongly |
| Closure capture leaks | High | Closures stored in arrays or collections that capture `self` strongly, including a `[weak self]` closure nested inside an escaping closure that already holds `self` strongly |
| Delegate cycles | Medium | Delegate properties not declared `weak` |
| View callback leaks | Medium | View callbacks that are stored or run asynchronously and capture a class instance |
| PhotoKit accumulation | Low | `PHImageManager` requests that are never cancelled with `cancelImageRequest` |

The agent reads the surrounding code for every match before reporting it, so a `weak` delegate, a one-shot timer, or a singleton's intentionally long-lived timer isn't flagged.

### Missing Cleanup

Beyond the known patterns, the agent maps which classes own timers, observers, tasks, and subscriptions, then looks for what's missing:
- Stored tasks that are never cancelled
- `for await` loops with no way to cancel them
- Classes that clean up some of their resources but not all
- Collections and caches that only grow
- Findings that combine into a more severe problem, such as a timer that's never invalidated in a class with no `deinit`

## Usage

```
/axiom:audit memory
```

In Cursor and Pi the command is `/axiom-audit memory`. In Codex, ask for the `axiom-audit-memory` skill. You can also just ask your assistant to check your code for memory leaks.

The report includes:
- A resource ownership map: which classes own long-lived resources, and where they clean up
- Issue counts by severity
- A memory health score of **CLEAN**, **NEEDS ATTENTION**, or **LEAKING**
- Counts of timers created against timers invalidated, and observers added against observers removed
- Each issue with its `file:line`, impact, and a code fix

When a category has more than 50 issues, the report shows the top 10 and the total.

## Example Output

An excerpt, in the agent's report format:

```markdown
## Memory Health Score

| Metric | Value |
|--------|-------|
| Timer lifecycle | 3 repeating timers, 1 invalidate call (match: no) |
| **Health** | **LEAKING** |

## Issues by Severity

### [CRITICAL/HIGH] Timer Leaks: Repeating timer never invalidated
**File**: VideoPlayerViewController.swift:67
**Phase**: 2: Detection
**Issue**: A repeating `Timer` is scheduled in `viewDidLoad`, and nothing calls `invalidate()`
**Impact**: The running timer keeps its view controller alive, so every visit to the screen leaves another copy in memory
**Fix**: Call `timer?.invalidate()` in `viewDidDisappear`. `deinit` is too late: it never runs while the timer holds the view controller

### [HIGH/MEDIUM] Observer Leaks: Observer added in init, never removed
**File**: UserProfileViewController.swift:34
**Phase**: 4: Compound
**Issue**: A block-based `addObserver` in `init`, and its token is never passed to `removeObserver`
**Impact**: Multiple instances accumulate, listening redundantly
**Fix**: Store the token, use `[weak self]` in the block, and remove the token in `deinit`
```

## Related

- [memory-auditor](/agents/memory-auditor) – The agent this command runs
- [memory-debugging](/skills/debugging/memory-debugging) – Confirming a leak in Instruments and fixing each pattern, once the audit has found candidates
- [/axiom:audit energy](/commands/debugging/audit-energy) – Timers and polling also drain the battery; this audit covers that side
- [health-check](/agents/health-check) – Runs this audit together with every other relevant auditor
