# Commands

Quick automated scans and workflows for your codebase. Run one by typing its name: `/axiom:audit` in Claude Code, or `/axiom-audit` in Cursor and Pi. In Codex, ask for the matching skill, such as `axiom-audit-memory`.

## Start Here

**Not sure which command to use?** Start with `/axiom:ask`:

```bash
/axiom:ask "My build is failing"
/axiom:ask "How do I optimize SwiftUI performance?"
/axiom:ask "Check my code for memory leaks"
```

This routes your question to the right Axiom skill or agent automatically.

---

## Available Commands

| Command | What It Checks | Output |
|---------|----------------|--------|
| [**`/axiom:ask`**](./utility/ask) | Natural language entry point to all Axiom skills | Triggers the right skill or agent |
| [**`/axiom:audit`**](./utility/audit) | Unified audit command — smart selector or direct area targeting | Suggestions or specific audit execution |
| [**`/axiom:analyze-crash`**](./debugging/analyze-crash) | Parse and analyze crash logs (.ips, MetricKit, .xccrashpoint, .crash) to identify root cause | Crash pattern categorization and actionable diagnostics |
| [**`/axiom:compare-traces`**](./debugging/compare-traces) | Two Instruments `.trace` recordings, diffed with `xcprof compare` | Function-level CPU-share deltas, with an exit code for CI gating |
| [**`/axiom:console`**](./debugging/console) | Simulator console output — print(), os_log(), Logger — as structured JSON | Guided capture with bounded defaults |
| [**`/axiom:fix-build`**](./build/fix-build) | Xcode build failures, environment issues, zombie processes, Derived Data, SPM cache, simulator state | Automatic diagnostics and fixes with verification |
| [**`/axiom:health-check`**](./health-check) | Auto-detect relevant auditors, run in parallel, deduplicate findings | Prioritized report with executive summary + per-domain details |
| [**`/axiom:modernize`**](./debugging/modernize) | Legacy iOS patterns: `ObservableObject`, `@StateObject`, deprecated SwiftUI APIs | A migration path for each finding |
| [**`/axiom:optimize-build`**](./build/optimize-build) | Build performance bottlenecks, compilation settings, build phase scripts, type checking issues | Optimization recommendations with time savings estimates |
| [**`/axiom:profile`**](./debugging/profile) | Automated performance profiling via the `xcprof` CLI (CPU, hangs, SwiftUI; memory traces open in Instruments) | Top app-code frames, hangs, and a support matrix of what was measured |
| [**`/axiom:resolve-deps`**](./build/resolve-deps) | Swift Package Manager resolution failures, version conflicts, and the link errors they cause | An explanation of the conflict and how to resolve it |
| [**`/axiom:run-tests`**](./testing/run-tests) | Run XCUITests and parse .xcresult bundles for structured results | Test results with failure analysis and attachment export |
| [**`/axiom:screenshot`**](./testing/screenshot) | Quick screenshot capture from booted iOS Simulator | Screenshot file path + visual analysis |
| [**`/axiom:siri`**](./integration/siri) | Siri AI readiness: source audit, build, `sirimetadataanalyzer`, App Skills | Findings mapped to fixes, then SiriEvaluations next steps |
| [**`/axiom:status`**](./utility/status) | Environment health, zombie processes, Derived Data size, simulator status, project stats | Dashboard with quick health metrics |
| [**`/axiom:test-simulator`**](./testing/test-simulator) | Automated simulator testing with visual verification (screenshots, location, push, permissions, logs) | Test results with evidence (screenshots, logs) |
| [**`/axiom:triage`**](./debugging/triage) | Production crashes and hangs from Sentry or App Store Connect | Crash families ranked by impact, with false positives flagged |
| [**`/axiom:ui`**](./testing/ui) | Inspect and exercise scoped UI with `axui` | A report distinguishing dispatch, verification, and cleanup |

## Usage

```bash
# Utility commands
/axiom:ask "My build is failing"
/axiom:audit                    # Smart mode - analyze and suggest audits
/axiom:health-check             # Run all relevant auditors in parallel
/axiom:status                   # Check health

# Audit commands (unified syntax)
/axiom:audit accessibility      # VoiceOver, Dynamic Type, WCAG
/axiom:audit concurrency        # Swift 6 data races, actor isolation
/axiom:audit memory             # Retain cycles, leaks
/axiom:audit swiftui-performance # Expensive body, missing lazy
/axiom:audit swiftui-architecture # Logic in view, testability
/axiom:audit swiftui-nav        # Navigation architecture
/axiom:audit swift-performance  # ARC issues, allocation
/axiom:audit core-data          # Thread safety, migrations
/axiom:audit networking         # Deprecated APIs
/axiom:audit codable            # JSON serialization
/axiom:audit icloud             # iCloud sync reliability
/axiom:audit storage            # File storage safety
/axiom:audit liquid-glass       # iOS 26 adoption
/axiom:audit textkit            # TextKit modernization

# Build commands
/axiom:fix-build                # Diagnose and fix build failures
/axiom:optimize-build           # Optimize build performance

# Testing commands
/axiom:screenshot               # Quick screenshot
/axiom:test-simulator           # Full simulator testing
```

Commands output results with `file:line` references and link to relevant skills for deeper analysis.

## Command Categories

### Utility
- `/axiom:ask` – Natural language helper
- `/axiom:audit` – Unified audit command (smart selector or direct area targeting)
- `/axiom:health-check` – Run all relevant auditors in parallel with unified report
- `/axiom:status` – Project health dashboard

### Build & Environment
- `/axiom:fix-build` – Automatic build failure diagnosis and fixes
- `/axiom:optimize-build` – Build performance optimization
- `/axiom:resolve-deps` – Swift Package Manager conflicts and link errors

### Debugging
- `/axiom:analyze-crash` – Parse and analyze crash logs
- `/axiom:compare-traces` – Diff two performance traces for regressions
- `/axiom:console` – Capture simulator console output (print + os_log) as structured JSON
- `/axiom:modernize` – Migrate legacy iOS patterns to modern equivalents
- `/axiom:profile` – Automated performance profiling via the `xcprof` CLI
- `/axiom:triage` – Rank production crashes and hangs from Sentry or App Store Connect

### Integration
- `/axiom:siri` – Siri AI readiness loop: audit, build, analyze metadata, check App Skills

### Testing
- `/axiom:run-tests` – Run XCUITests and parse results
- `/axiom:screenshot` – Quick simulator screenshot
- `/axiom:test-simulator` – Full simulator testing capabilities
- `/axiom:ui` – Drive and validate the simulator UI and accessibility

## Audit Areas

The `/axiom:audit` command supports these areas:

### Build
- `build` – Build time optimization opportunities

### UI & Design
- `accessibility` – VoiceOver, Dynamic Type, WCAG compliance
- `liquid-glass` – Liquid Glass adoption opportunities
- `resize` – Scene-lifecycle gaps, `UIScreen.main`, fixed-canvas rendering, iPhone Mirroring input
- `swiftui-architecture` – SwiftUI architecture and testability
- `swiftui-layout` – GeometryReader misuse, deprecated screen APIs, hardcoded breakpoints
- `swiftui-nav` – Navigation architecture
- `swiftui-performance` – SwiftUI performance anti-patterns
- `textkit` – TextKit 1 vs 2 modernization
- `touch` – Touch readiness on touch-display Macs and Sidecar
- `ux-flow` – Dead ends, dismiss traps, missing states

### Code Quality
- `codable` – JSON serialization anti-patterns
- `concurrency` – Swift 6 strict concurrency
- `energy` – Battery drain, timer abuse, polling
- `memory` – Memory leak detection
- `modernization` – Legacy pattern migration (ObservableObject → @Observable)
- `swift-performance` – ARC and allocation issues
- `swift-simplify` – Behavior-preserving Swift clarity cleanups
- `test-failures` – Why a specific test fails or flakes
- `testing` – Flaky tests, missing assertions, Swift Testing migration

### Persistence & Storage
- `core-data` – Core Data safety and migrations
- `database-schema` – Unsafe ALTER TABLE, DROP operations, migration safety
- `grdb-performance` – GRDB query performance, app-group WAL setup, stale observations
- `icloud` – iCloud sync reliability
- `storage` – File storage safety
- `swiftdata` – SwiftData models, relationships, N+1 patterns

### Integration
- `camera` – Camera capture issues, deprecated APIs
- `foundation-models` – Foundation Models availability, session lifecycle
- `iap` – Missing `transaction.finish()`, unchecked transaction verification, missing restore, subscription tracking
- `networking` – Deprecated networking APIs
- `siri-ai` – Siri AI readiness: tools, entities, dependencies, results, App Skills

### Games
- `spritekit` – Physics bitmask issues, draw call waste

### Shipping
- `screenshots` – App Store screenshot validation
- `security` – Hardcoded credentials, Privacy Manifests, ATS

### Project-Wide
- `all` – Run all relevant auditors via `/axiom:health-check`
