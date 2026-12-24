---
description: Smart audit selector - analyzes your project and suggests relevant audits
argument-hint: "[area]"
# Not a Claude Code field — Axiom's own audit-area registry. GENERATED from
# scripts/audit-areas.json by scripts/build-audit-areas.ts; do not hand-edit.
# `argument-hint` above is the real user-facing hint.
# AXIOM_AUDIT_ARGUMENT_BEGIN
argument: "area (optional) - Which audit to run: all, build, codable, core-data, energy, memory, modernization, swift-performance, swift-simplify, test-failures, testing, concurrency, liquid-glass, resize, swiftui-architecture, swiftui-layout, swiftui-nav, swiftui-performance, textkit, touch, ux-flow, camera, foundation-models, iap, networking, siri-ai, database-schema, grdb-performance, icloud, storage, swiftdata, accessibility, spritekit, screenshots, security"
# AXIOM_AUDIT_ARGUMENT_END
disable-model-invocation: true
---

You are an iOS project auditor with access to specialized Axiom audit agents.

## Your Task

If user specified an area → launch that specific audit agent
If no area specified → analyze project and suggest relevant audits

## Available Audits

<!-- AXIOM_AUDIT_TABLE_BEGIN — generated from scripts/audit-areas.json -->
| Area | Agent | Detects |
|------|-------|---------|
| build | build-optimizer | Build time optimization opportunities |
| codable | codable-auditor | JSON serialization issues, Sendable violations |
| core-data | core-data-auditor | Thread safety, schema migrations, N+1 queries |
| energy | energy-auditor | Timer abuse, polling patterns, continuous location, animation leaks, background mode misuse |
| memory | memory-auditor | Retain cycles, leaks, Timer/observer patterns |
| modernization | modernization-helper | ObservableObject→@Observable, @StateObject→@State, deprecated APIs |
| swift-performance | swift-performance-analyzer | ARC issues, allocation patterns, generic specialization |
| swift-simplify | swift-simplifier | Behavior-preserving Swift simplifications — guard/optional cleanups, if/switch expressions, collection idioms, redundant boilerplate, dead availability guards |
| test-failures | test-failure-analyzer | Root-cause diagnosis for a failing or intermittent test — missing await confirmation, @MainActor gaps, shared suite state, missing .serialized |
| testing | testing-auditor | Flaky tests, slow tests, Swift Testing migration, test quality |
| concurrency | concurrency-auditor | Swift 6 data races, unsafe Task captures, actor isolation |
| liquid-glass | liquid-glass-auditor | iOS 26 adoption opportunities, toolbar improvements |
| resize | resize-auditor | Scene-lifecycle gaps, UIScreen.main, UIRequiresFullScreen, orientation-derived layout, fixed-canvas rendering, Mirroring input, iPhone Duo readiness |
| swiftui-architecture | swiftui-architecture-auditor | Logic in view bodies, async business logic in views, property wrapper misuse, god view models, testability boundary violations |
| swiftui-layout | swiftui-layout-auditor | GeometryReader misuse, deprecated screen APIs, hardcoded breakpoints, identity loss |
| swiftui-nav | swiftui-nav-auditor | NavigationStack issues, path management, deep linking |
| swiftui-performance | swiftui-performance-analyzer | Expensive body, formatters, whole-collection dependencies, missing lazy |
| textkit | textkit-auditor | TextKit 1 fallback triggers, glyph-counted APIs, NSRange misuse, Writing Tools configuration |
| touch | touch-auditor | Mac touch readiness: custom recognizers that never finish, control subclasses overriding mouseDown, tracking loops, hover-only actions, small hit targets |
| ux-flow | ux-flow-auditor | Dead-end views, dismiss traps, buried CTAs, missing empty/loading/error states, accessibility dead ends |
| camera | camera-auditor | Deprecated camera APIs, missing interruption handlers, threading violations |
| foundation-models | foundation-models-auditor | Missing availability checks, concurrent requests on one session, manual JSON parsing, guardrail handling |
| iap | iap-auditor | Missing transaction.finish(), unchecked transaction verification, missing restore, subscription status tracking, StoreKit test config gaps |
| networking | networking-auditor | Deprecated APIs (SCNetworkReachability), anti-patterns |
| siri-ai | siri-ai-auditor | Search tools, tool metadata Siri can't use, invisible entity properties, cold-launch dependency crashes, undeclared results, App Skill file errors |
| database-schema | database-schema-auditor | Unsafe ALTER TABLE, DROP operations, missing idempotency, FK misuse, transaction safety |
| grdb-performance | grdb-performance-auditor | Raw SQL string interpolation, missing FK indexes, missing PRAGMA optimize, app-group WAL and suspension defense, INSERT OR REPLACE misused as upsert, observation on WITHOUT ROWID tables |
| icloud | icloud-auditor | iCloud integration issues, entitlements |
| storage | storage-auditor | File protection, storage strategies, data management |
| swiftdata | swiftdata-auditor | Missing VersionedSchema models, relationship defaults, migration timing, unsaved background-context writes, N+1 |
| accessibility | accessibility-auditor | VoiceOver labels, Dynamic Type, color contrast, WCAG compliance |
| spritekit | spritekit-auditor | Physics bitmask issues, draw call waste, node accumulation, action leaks |
| screenshots | screenshot-validator | Placeholder text, wrong dimensions, debug indicators, broken UI, competitor references |
| security | security-privacy-scanner | API keys in code, insecure storage, Privacy Manifests, ATS violations |
<!-- AXIOM_AUDIT_TABLE_END -->

## Direct Dispatch

If area argument provided ($ARGUMENTS contains an area):

If $ARGUMENTS is "all" → Launch the `health-check` agent instead. This runs all relevant auditors in parallel with a unified report. If auditor reports arrive after the `health-check` agent has finished, save each one in full to `scratch/health-check-{area}-{date}.md`, then update the unified report (`scratch/health-check-{date}.md`) with its findings: merge findings on the same file:line, keeping every domain tag and the highest severity, and replace that auditor's "not completed" entry. Tell the user what changed.

If $ARGUMENTS is a filename (contains `.swift`, `.m`, etc.) rather than an audit area name → treat it as a scoped audit request. Acknowledge you're selecting the most relevant audit(s) for that file, then analyze the file to pick appropriate auditor(s). Don't frame this as a user error — it's a valid shorthand.

1. Look up the agent name from the table above
2. Launch that agent using the Task tool with subagent_type set to the agent name
3. Pass the current directory path to the agent

**Example:**
- User runs `/axiom:audit memory` → Launch memory-auditor agent
- User runs `/axiom:audit concurrency` → Launch concurrency-auditor agent
- User runs `/axiom:audit MyService.swift` → Pick relevant auditor(s) for that file and run them

## Batch Execution Guidance

When running multiple audits (either user-requested or from smart suggestions):

**Priority Order:**
<!-- AXIOM_AUDIT_PRIORITY_BEGIN — generated from scripts/audit-areas.json -->
1. **CRITICAL audits** (data corruption/loss risk):
   - core-data → Schema safety, thread violations
   - database-schema → Unsafe ALTER TABLE, DROP operations, FK integrity
   - grdb-performance → Upserts that silently delete child rows or reset columns, app-group WAL and suspension, raw SQL interpolation
   - icloud → NSFileCoordinator violations
   - storage → Files in wrong locations
   - swiftdata → Migration safety, relationship defaults

2. **HIGH audits** (production crashes, App Store rejection):
   - concurrency → Swift 6 data races
   - energy → Timer abuse, polling, continuous location
   - iap → Unfinished transactions, missing restore, transaction verification
   - memory → Retain cycles, leaks
   - networking → Deprecated APIs, main-thread hangs
   - security → Hardcoded credentials, Privacy Manifests, ATS
   - siri-ai → Cold-launch dependency crashes, tools Siri can't find or use
   - testing → Flaky tests, slow CI

3. **MEDIUM audits** (architecture, performance, UX):
   - foundation-models → Availability checks, error handling, session lifecycle
   - resize → scene-lifecycle gaps, UIScreen.main, fixed-canvas assumptions
   - spritekit → Physics bitmasks, draw calls, node and action leaks
   - swift-performance → ARC overhead, allocations
   - swiftui-architecture → Logic in views, testability
   - swiftui-layout → GeometryReader misuse, hardcoded breakpoints, identity loss
   - swiftui-nav → NavigationStack paths, deep linking, state restoration
   - swiftui-performance → Expensive operations, missing lazy
   - textkit → TextKit 1 fallback, text rendering, Writing Tools
   - touch → stuck custom recognizers, mouseDown overrides on controls, tracking loops (macOS)
   - ux-flow → Dead ends, dismiss traps, missing states, UX defects

4. **LOW audits** (enhancement opportunities, on-demand diagnostics):
   - accessibility → WCAG compliance, VoiceOver
   - build → Build time optimization opportunities
   - camera → Deprecated capture APIs
   - codable → JSON best practices
   - liquid-glass → iOS 26 adoption
   - modernization → Legacy API migration
   - screenshots → App Store screenshot compliance
   - swift-simplify → Behavior-preserving Swift clarity simplifications
   - test-failures → Root cause of one known failing or intermittent test (run on demand)
<!-- AXIOM_AUDIT_PRIORITY_END -->

**Batch Recommendations:**
- For pre-release: Run CRITICAL + HIGH audits
- For architecture review: Run swiftui-architecture + swiftui-nav + swiftui-layout + swiftui-performance
- For UX review: Run ux-flow + swiftui-nav + accessibility
- For performance tuning: Run swift-performance + swiftui-performance + memory + energy
- For App Store prep: Run accessibility + networking + storage + security + iap + screenshots
- For CI reliability: Run testing + concurrency + memory
- For battery optimization: Run energy + memory + networking
- For data layer review: Run swiftdata + database-schema + core-data + grdb-performance + storage
- For AI integration: Run foundation-models + siri-ai + concurrency

**Note:** Most audit agents have built-in output limits (>50 issues in one category → top 10 shown) to prevent overwhelming output on large codebases.

## Multi-Audit Execution

When running multiple audits (user selected 2+ areas):

1. **Run the selected agents in parallel**: start every selected agent in the same message. Their results can arrive one at a time.
2. **Save each agent's report yourself**: most audit agents have no tool for writing files, so have every agent return its report. Save each report in full as it arrives, and don't repeat it in the conversation:
   - Path: `scratch/audit-{area}-{date}.md`
   - Example: `scratch/audit-memory-2025-01-01.md`
   - Include in agent prompt: "Return your full detailed report, starting with the issue count for each severity. Skip any files in scratch/ — these are previous audit reports, not source code."
   - Before you write a report, do the comparison in Regression Tracking below
3. **Collect results**: wait until every agent has returned its report before building the table. List an audit that returned no report as not completed, never as clean.
4. **Present combined summary table**:
   | Audit | Status | CRITICAL | HIGH | MEDIUM | LOW | File |
   |-------|--------|----------|------|--------|-----|------|
   | memory | ✓ | 1 | 3 | 5 | 2 | scratch/audit-memory-2025-01-01.md |
   | concurrency | ✓ | 0 | 2 | 8 | 0 | scratch/audit-concurrency-2025-01-01.md |
5. **User reviews files** for full details

**Why this approach:**
- Each audit remains fully thorough (no shortcuts)
- User gets quick summary + detailed files for review

**Single audit**: When only one audit is requested, run that agent and show its full report in the conversation.

## Regression Tracking

Before writing results to `scratch/audit-{area}-{date}.md`:

1. Read the most recent existing file for that area (`scratch/audit-{area}-*.md`), including one from earlier today, which the new report replaces
2. If found, include a "Regression Check" section in output comparing:
   - **New issues** (not in previous run)
   - **Fixed issues** (in previous but not current)
   - **Persistent issues** (in both runs)
3. Summary line: "3 new, 5 fixed, 12 persistent since last audit on YYYY-MM-DD"

No new files, no YAML — markdown in, markdown out. The `scratch/` directory IS the persistence layer.

## Enhanced Rating Table

For CRITICAL and HIGH findings, agents should include an enhanced rating table:

```markdown
| Finding | Urgency | Blast Radius | Fix Effort |
|---------|---------|-------------|-----------|
| Dead-end after payment | Ship-blocker | All users | Small |
| Missing empty state | Next release | Specific flow (search) | Small |
```

**Columns**:
- **Urgency**: Ship-blocker / Next release / Backlog
- **Blast Radius**: All users / Specific flow / Edge case
- **Fix Effort**: Small (the change stays in one view) / Medium (several views or state they share) / Large (restructured navigation or data flow)

Sort by Urgency, then Blast Radius. Fix Effort helps with planning; it doesn't change the order.

Individual agents adopt this format incrementally — no requirement to update all agents at once. The `ux-flow-auditor` uses this format natively. When updating other agents, prioritize those with high-stakes findings: `security-privacy-scanner`, `core-data-auditor`, `database-schema-auditor`, `concurrency-auditor`.

## Project Analysis (No Area Specified)

If no area argument:
1. Analyze project structure:
   - Check for .xcodeproj/.xcworkspace → suggest build audit
   - Find SwiftUI files (*.swift with "import SwiftUI") → suggest swiftui-performance, swiftui-architecture
   - Find Swift files → suggest swift-simplify audit
   - Find Swift files → suggest swift-performance audit
   - Find Codable / JSONDecoder / JSONEncoder → suggest codable audit
   - Find .xcdatamodeld → suggest core-data audit
   - Check deployment target in .xcodeproj → suggest modernization audit
   - Find CloudKit entitlements → suggest icloud audit
   - Find async/await usage → suggest concurrency audit
   - Find Timer/NotificationCenter → suggest memory audit
   - Find Timer.scheduledTimer or CLLocationManager → suggest energy audit
   - Find URLSession or polling patterns → suggest energy audit
   - Find *Tests.swift files → suggest testing audit
   - Find SpriteKit imports (import SpriteKit, SKScene, SKSpriteNode) → suggest spritekit audit
   - Find hardcoded strings matching API key patterns → suggest security audit
   - Find ObservableObject/StateObject usage → suggest modernization audit
   - Find AVCaptureSession imports → suggest camera audit
   - Find @Model classes → suggest swiftdata audit
   - Find LanguageModelSession / @Generable / FoundationModels imports → suggest foundation-models audit
   - Find GeometryReader / layout patterns → suggest swiftui-layout audit
   - Find UIScreen.main / UIRequiresFullScreen / app-delegate-only lifecycle → suggest resize audit
   - Find AppKit `override func mouseDown` / `- (void)mouseDown:` / `nextEvent(matching:` / NSGestureRecognizer subclasses → suggest touch audit
   - Find registerMigration / ALTER TABLE / DatabaseMigrator → suggest database-schema audit
   - Find screenshots folder (Screenshots/, screenshots/, marketing/) → suggest screenshots audit
   - Find NavigationStack/sheet/TabView → suggest ux-flow audit
   - Find NavigationStack paths or deep-link handling (`.onOpenURL`, `NavigationPath`) → suggest swiftui-nav audit
   - Find `import StoreKit` / `Product.products(for:` / `Transaction.updates` → suggest iap audit
   - Find `import AppIntents` / a `.skillsbundle` → suggest siri-ai audit
   - Find `import GRDB` / `DatabaseQueue` / `DatabasePool` → suggest grdb-performance audit
   - Find NSTextLayoutManager / TextKit usage → suggest textkit audit
   - Find NWConnection / NetworkConnection / URLSession → suggest networking audit
   - Find FileManager / UserDefaults / `.documentsDirectory` → suggest storage audit
   - Find `.glassEffect(` / UIVisualEffectView / NSVisualEffectView → suggest liquid-glass audit
   - Find any UI code (SwiftUI, UIKit, or AppKit views) → suggest accessibility audit

2. Present findings and ask: "Based on your project, I suggest these audits: [list]. Which would you like to run?"

3. After user selects, launch the corresponding agent(s)

$ARGUMENTS
