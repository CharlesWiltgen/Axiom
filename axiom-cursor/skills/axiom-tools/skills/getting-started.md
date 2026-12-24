# Getting Started with Axiom

Welcome! This skill helps new users discover the most relevant Axiom skills for their situation.

Before running a build or test, read `axiom-build` for axbuild capture and the saved-log fallback.

## How This Skill Works

1. Ask the user 2-3 targeted questions about their project
2. Provide personalized skill recommendations (3-5 skills max)
3. Show example prompts they can try immediately
4. Include a complete skill reference for browsing

## Step 1: Ask Questions

Ask with your harness's question tool if it has one; otherwise ask in plain text, one question at a time:

### Question 1: Current Focus

```
Question: "What brings you to Axiom today?"
Header: "Focus"
Options:
- "Debugging an issue" → Prioritize diagnostic skills
- "Optimizing performance" → Prioritize profiling skills
- "Adding new features" → Prioritize reference skills
- "Code review / quality check" → Prioritize audit commands
- "Just exploring" → Show overview
```

### Question 2: Tech Stack

```
Question: "What's your primary tech stack?"
Header: "Stack"
Options:
- "SwiftUI" → SwiftUI-focused skills
- "UIKit" → UIKit-focused skills
- "Mixed SwiftUI + UIKit" → Both
- "Starting new project" → Best practices skills
```

### Question 3: Pain Points (Optional, Multi-Select)

Only ask if "Debugging an issue" was selected:

```
Question: "Which areas are you struggling with?"
Header: "Pain Points"
Multi-select: true
Options:
- "Xcode/build issues"
- "Memory leaks"
- "UI/animation problems"
- "Database/persistence"
- "Networking"
- "Concurrency/async"
- "Accessibility"
```

## Step 2: Provide Personalized Recommendations

Based on answers, recommend 3-5 skills using this matrix:

### If "Debugging an issue"

**Always recommend**: axiom-build (skills/xcode-debugging.md) (universal starting point)

**Then add based on pain points**:
- Xcode/build → axiom-build (skills/xcode-debugging.md), axiom-build (skills/build-debugging.md)
- Memory leaks → axiom-performance (skills/memory-debugging.md), axiom-performance (skills/objc-block-retain-cycles.md)
- UI/animation (SwiftUI) → axiom-swiftui (debugging, performance references)
- UI/animation (UIKit) → axiom-uikit (skills/uikit-animation-debugging.md), axiom-uikit (skills/auto-layout-debugging.md)
- Database → axiom-data (skills/database-migration.md), axiom-data (skills/sqlitedata-migration.md) (decision guide)
- Networking → axiom-networking
- Concurrency → axiom-concurrency (skills/swift-concurrency.md)
- Accessibility → axiom-accessibility (skills/accessibility-diag.md)

### If "Optimizing performance"

**SwiftUI stack**:
1. axiom-performance (skills/performance-profiling.md) (decision trees for tools)
2. axiom-swiftui (performance reference — SwiftUI Instrument)
3. axiom-swiftui (debugging reference — view update issues)

**UIKit/Mixed**:
1. axiom-performance (skills/performance-profiling.md) (Instruments guide)
2. axiom-performance (skills/memory-debugging.md) (leak detection)
3. axiom-uikit (skills/uikit-animation-debugging.md) (CAAnimation issues)

### If "Adding new features"

**Design decisions**:
- axiom-design (skills/hig.md) (quick design decisions, checklists)
- axiom-design (skills/hig-ref.md) (comprehensive HIG reference)

**Platform features**:
- axiom-design (skills/liquid-glass.md) (material design system)
- axiom-ai (skills/foundation-models.md) (on-device AI)
- axiom-swiftui (SwiftUI feature reference)

**Navigation patterns**:
- axiom-swiftui (navigation reference — Tab/Sidebar, deep linking)

**Integrations**:
- axiom-integration (skills/app-intents-ref.md) (Siri, Shortcuts, Spotlight)
- axiom-networking (skills/networking-discipline.md) (Network.framework modern patterns)

**Data persistence**:
- Ask: "Which persistence framework?" → axiom-data (skills/swiftdata.md), axiom-data (skills/sqlitedata.md), or axiom-data (skills/grdb.md)
- Migration: axiom-data (skills/sqlitedata-migration.md), axiom-data (skills/realm-migration-ref.md)

### If "Code review / quality check"

**Start with audit commands** (quick wins):
1. `/axiom-audit` accessibility — WCAG compliance
2. `/axiom-audit` concurrency — Swift 6 violations
3. `/axiom-audit` memory — Leak patterns
4. `/axiom-audit` core-data — Migration safety
5. `/axiom-audit` networking — Deprecated APIs

**Then suggest**:
- Review skills based on what audits find

### If "Just exploring"

Show the complete skill index (see below) and explain categories.

## Step 3: Output Format

After gathering answers, output:

```markdown
## Your Recommended Skills

Based on your answers, here are the skills most relevant to you right now:

### [Icon] [Category Name]
**axiom-[suite]** (skills/[file].md) — [One-line description]
> Try: "[Example prompt they can use immediately]"

[Repeat for 3-5 skills]

### Quick Wins
Run these audit commands to find issues automatically:
- `/axiom-audit` [name] — [What it finds]

## What's Next

1. **Try the example prompts above** — Copy/paste to see how skills work
2. **Run an audit command** — Get immediate actionable insights
3. **Describe your problem** — I'll suggest the right skill
4. **Browse the complete index below** — Explore the full skill catalog

---

[Include the Complete Skill Reference below]
```

## Complete Skill Reference

Include this reference section in every response for browsing:

### Debugging & Troubleshooting

**Environment & Build Issues**
- **axiom-build** (skills/xcode-debugging.md) — BUILD FAILED, simulator hangs, zombie processes, environment-first diagnostics
- **axiom-build** (skills/build-debugging.md) — Dependency conflicts, CocoaPods/SPM failures, Multiple commands produce

**Memory & Performance**
- **axiom-performance** (skills/memory-debugging.md) — Memory growth, retain cycles, leak diagnosis with Instruments
- **axiom-performance** (skills/performance-profiling.md) — Decision trees for Instruments (Time Profiler, Allocations, Core Data, Energy)
- **axiom-performance** (skills/objc-block-retain-cycles.md) — Objective-C block memory leaks, weak-strong pattern

**UI Debugging**
- **axiom-swiftui** (debugging reference) — View update issues, struct mutation, binding identity, view recreation
- **axiom-swiftui** (performance reference) — SwiftUI Instrument, long view bodies, Cause & Effect Graph
- **axiom-uikit** (skills/uikit-animation-debugging.md) — CAAnimation completion, spring physics, gesture+animation jank
- **axiom-uikit** (skills/auto-layout-debugging.md) — Auto Layout conflicts, constraint debugging

### Concurrency & Async
- **axiom-concurrency** (skills/swift-concurrency.md) — Swift 6 strict concurrency, @concurrent, actor isolation, Sendable, data races

### UI & Design

**Liquid Glass (Material Design)**
- **axiom-design** (skills/liquid-glass.md) — Implementation, Regular vs Clear variants, design review defense
- **axiom-design** (skills/liquid-glass-ref.md) — Complete app-wide adoption guide (icons, controls, navigation, windows)

**Layout & Navigation**
- **axiom-swiftui** (layout reference) — ViewThatFits vs AnyLayout vs onGeometryChange, decision trees, free-form windows
- **axiom-swiftui** (navigation reference) — NavigationStack vs NavigationSplitView, deep links, coordinator patterns, Tab/Sidebar
- **axiom-swiftui** (navigation diagnostics) — Navigation not responding, unexpected pops, deep link failures, state loss

### Testing
- **axiom-testing** (skills/ui-testing.md) — Recording UI Automation, condition-based waiting, accessibility-first patterns

### Persistence

**Frameworks**
- **axiom-data** (skills/swiftdata.md) — @Model, @Query, @Relationship, CloudKit, Swift 6 concurrency
- **axiom-data** (skills/sqlitedata.md) — Point-Free SQLiteData, @Table, FTS5, CTEs, JSON aggregation, CloudKit sync
- **axiom-data** (skills/grdb.md) — Raw SQL, complex joins, ValueObservation, DatabaseMigrator, performance
- **axiom-data** (skills/database-migration.md) — Safe schema evolution for SQLite/GRDB, additive migrations, prevents data loss

**Migration Guides**
- **axiom-data** (skills/sqlitedata-migration.md) — Decision guide, pattern equivalents, CloudKit sharing, moving user data
- **axiom-data** (skills/realm-migration-ref.md) — Realm → SwiftData migration (Realm Device Sync sunset Sept 2025)

### Networking
- **axiom-networking** (skills/networking-discipline.md) — Network.framework, NetworkConnection, structured concurrency
- **axiom-networking** (skills/networking-diag.md) — Connection timeouts, TLS failures, data not arriving, performance issues
- **axiom-networking** (skills/network-framework-ref.md) — Complete API reference, TLV framing, Coder protocol, Wi-Fi Aware

### Apple Intelligence
- **axiom-ai** (skills/foundation-models.md) — On-device AI, LanguageModelSession, @Generable, streaming, tool calling
- **axiom-ai** (skills/foundation-models-diag.md) — Context exceeded, guardrails, slow generation, availability issues
- **axiom-ai** (skills/foundation-models-ref.md) — Complete API reference, WWDC 2025 and 2026 code examples

### Design & UI Guidelines
- **axiom-design** (skills/hig.md) — Quick design decisions, color/background/typography choices, HIG compliance checklists
- **axiom-design** (skills/hig-ref.md) — Comprehensive Human Interface Guidelines reference with code examples

### Integrations
- **axiom-integration** (skills/app-intents-ref.md) — Siri, Apple Intelligence, Shortcuts, Spotlight
- **axiom-swiftui** (feature reference) — SwiftUI features, @Animatable, 3D layout, WebView, AttributedString
- **axiom-media** (skills/avfoundation-ref.md) — Audio APIs, bit-perfect DAC, spatial audio, ASAF/APAC

### Diagnostics (Systematic Troubleshooting)
- **axiom-accessibility** (skills/accessibility-diag.md) — VoiceOver, Dynamic Type, color contrast, WCAG compliance, App Store defense
- **axiom-data** (skills/core-data-diag.md) — Schema migration crashes, thread-confinement, N+1 queries

### Audit Commands (Quick Scans)
- `/axiom-audit` accessibility — VoiceOver labels, Dynamic Type, contrast, touch targets
- `/axiom-audit` concurrency — Swift 6 violations, unsafe tasks, missing @MainActor
- `/axiom-audit` memory — Timer leaks, observer leaks, closure captures, delegate cycles
- `/axiom-audit` core-data — Migration risks, thread violations, N+1 queries
- `/axiom-audit` networking — Deprecated APIs (SCNetworkReachability, CFSocket), anti-patterns
- `/axiom-audit` liquid-glass — Glass adoption opportunities, toolbar improvements, blur migration

## Skill Categories Explained

- **Discipline skills** (no suffix) — Step-by-step workflows with pressure scenarios, TDD-tested
- **Diagnostic skills** (-diag suffix) — Systematic troubleshooting with production crisis defense
- **Reference skills** (-ref suffix) — Comprehensive API guides with WWDC examples

## Quick Decision Trees

**"My build is failing"**
→ Start: axiom-build (skills/xcode-debugging.md)
→ If dependency issue: axiom-build (skills/build-debugging.md)

**"App is slow"**
→ Start: axiom-performance (skills/performance-profiling.md) (decision trees)
→ If SwiftUI: axiom-swiftui (performance reference)
→ If memory grows: axiom-performance (skills/memory-debugging.md)

**"Memory leak"**
→ Start: axiom-performance (skills/memory-debugging.md)
→ If Objective-C blocks: axiom-performance (skills/objc-block-retain-cycles.md)

**"SwiftUI view issues"**
→ Start: axiom-swiftui (debugging reference)
→ If performance: axiom-swiftui (performance reference)

**"Navigation problems"**
→ Start: axiom-swiftui (navigation diagnostics)
→ For patterns: axiom-swiftui (navigation reference)

**"Which database?"**
→ Decision guide: axiom-data (skills/sqlitedata-migration.md)
→ Then: axiom-data (skills/swiftdata.md), axiom-data (skills/sqlitedata.md), or axiom-data (skills/grdb.md)

**"iOS 26 design"**
→ Start: axiom-design (skills/liquid-glass.md)
→ Complete guide: axiom-design (skills/liquid-glass-ref.md)

**"Code quality check"**
→ Run: `/axiom-audit` accessibility, `/axiom-audit` concurrency, `/axiom-audit` memory
→ Fix issues with relevant skills

## How Skills Work

Axiom skills load automatically — you don't need to memorize names or commands.

**Automatic triggering**: Just describe your problem naturally. Claude detects which skill applies and loads it.
- "My SwiftData CloudKit sync isn't working" → loads `axiom-data (skills/cloud-sync-diag.md)`
- "I'm getting Sendable errors in Swift 6" → loads `axiom-concurrency (skills/swift-concurrency.md)`

**Explicit invocation**: Only the suite names (`axiom-concurrency`, `axiom-data`, …) are skills. Everything else here is a file inside a suite, written `axiom-data (skills/grdb.md)`: name the suite or describe the topic, and the assistant opens that file.

**Audit commands**: Run automated scans with slash commands:
- `/axiom-audit` memory — scans for memory leak patterns
- `/axiom-audit` concurrency — scans for Swift 6 violations

**Key insight**: You don't need to know skill names. Describe what you're working on and Axiom routes to the right skill automatically.

## Tips

- **Describe your problem** — Claude will suggest the right skill
- **Run audits first** — Quick wins with automated scans
- **Start with diagnostic skills** — When troubleshooting specific issues
- **Use reference skills** — When implementing new features
- **All skills are searchable** — Just describe what you need
