# triage-analyzer

Pulls grouped crash and hang issues from Sentry or App Store Connect, classifies and clusters crash families, flags likely noise such as suspension/idle-runloop hangs without hiding it, and produces a ranked impact report.

## How to Use This Agent

**Natural language (automatic triggering):**
- "Triage my Sentry crashes"
- "What are the top crash families in App Store Connect?"
- "Which crashes should I fix first before my next release?"
- "Is my crash count inflated by suspension noise?"
- "Give me a ranked list of production crashes"

**Explicit command:**
```bash
/axiom:triage sentry
/axiom:triage asc
```

## What It Does

1. **Pull grouped issues** – Fetches unresolved crash and hang groups from Sentry (via its API) or App Store Connect (via the ASC MCP server, or an Xcode Organizer export for App Store crashes)
2. **Classify crash families** – Maps each group to a crash pattern (force unwrap, watchdog, bad memory access, out-of-memory, etc.) using xcsym pattern tags where available
3. **Flag likely noise** – Marks idle-runloop hangs that are likely suspension, crashes with no app frames on the crashed thread, and issues that look fixed in a newer build; flags them rather than hiding them so you can make the call
4. **Cluster related groups** – Merges crash groups that share the same root cause but surface under different threads or stack variants
5. **Rank by impact** – Orders the real-bug families by affected-user count
6. **Report** – Lists each real-bug family with its pattern, users, top frames, root-cause hypothesis and next step, then a review-before-closing table of the noise-flagged issues, least safe to deprioritize first

## Related

- [crash-analyzer](/agents/crash-analyzer) – For a single crash report (.ips, MetricKit JSON, .xccrashpoint or .crash); triage-analyzer works on aggregated groups
- [testflight-triage](/skills/debugging/testflight-triage) – For the local Xcode Organizer corpus of .xccrashpoint bundles, which this agent doesn't read
- [production-triage](/skills/debugging/production-triage) – The skill that provides Sentry/ASC fetch patterns, noise classification rules, and clustering heuristics
- [xcsym Reference](/reference/xcsym-ref) – The crash symbolication tool whose `pattern_tag` output the agent uses to classify families
