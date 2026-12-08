# /axiom:triage

Pull, classify, and rank production crash issues from Sentry or App Store Connect (launches the `triage-analyzer` agent).

## Command

```bash
/axiom:triage sentry
/axiom:triage asc
```

## What It Does

1. **Fetch grouped issues** – Pulls unresolved crash and hang groups from Sentry or App Store Connect
2. **Classify crash families** – Maps each group to a `pattern_tag` (force unwrap, bad memory access, watchdog, etc.)
3. **Flag likely noise** – Marks likely suspension hangs (idle run loop), crashes with no app frames, and issues that look fixed in a newer build, for review rather than dismissal
4. **Cluster related groups** – Merges issues that share the same root cause across different stack variants
5. **Rank by impact** – Orders real-bug families by affected-user count
6. **Generate triage report** – Ranked list with pattern, cluster, and suggested next step, plus a review-before-closing table of noise-flagged issues

## When to Use

- You have a backlog of Sentry or App Store Connect crash groups and need to prioritize
- A release just shipped and you want its top crash families ranked by users affected
- You suspect suspension/idle-runloop noise is inflating your hang count
- You need a team-readable report of the top crash families before a sprint

## Related

- [triage-analyzer](/agents/triage-analyzer) – The agent behind this command
- [production-triage](/skills/debugging/production-triage) – Skill with Sentry/ASC fetch patterns, clustering, and the suspension noise classifier
- [/axiom:analyze-crash](/commands/debugging/analyze-crash) – Use this instead when you have a single crash log to investigate
- [testflight-triage](/skills/debugging/testflight-triage) – Use this instead for the local Xcode Organizer corpus of `.xccrashpoint` bundles
