---
name: audit
description: Unified audit command with smart project analysis or direct audit area selection
---

# /axiom:audit

Unified audit command with two modes: **Smart mode** analyzes your project and suggests audits; **Direct mode** runs a specific audit immediately.

## Usage

```bash
# Smart mode — analyze project and suggest audits
/axiom:audit

# Direct mode — run specific audit
/axiom:audit [area]
```

## Smart Mode

When run without arguments, analyzes your project and recommends relevant audits based on:
- Project type (SwiftUI vs UIKit)
- Data models (Core Data, SwiftData)
- Framework imports (CloudKit, Network.framework)
- Deployment target
- Code patterns (async/await, Timer usage)

## Available Audit Areas

Grouped to mirror the sidebar exactly — same group names, same group order, same items in the same order within each group.

<!-- AXIOM_AUDIT_DOCS_BEGIN — generated from scripts/audit-areas.json -->
### Build
| Area | What It Checks |
|------|----------------|
| `build` | Build time optimization opportunities |

### Debugging
| Area | What It Checks |
|------|----------------|
| `codable` | Manual JSON building, error swallowing, Sendable violations |
| `core-data` | Thread safety, schema migrations, N+1 queries |
| `energy` | Timer abuse, polling patterns, continuous location, animation leaks |
| `memory` | Retain cycles, Timer/observer leaks, closure captures |
| `modernization` | ObservableObject→@Observable, @StateObject→@State, deprecated APIs |
| `swift-performance` | ARC issues, allocation patterns, generic specialization |
| `swift-simplify` | Behavior-preserving Swift clarity — guard/optional cleanups, if/switch expressions, collection idioms, boilerplate |

### Testing
| Area | What It Checks |
|------|----------------|
| `test-failures` | Why a specific test fails or flakes — missing `await confirmation`, `@MainActor` gaps, shared suite state |
| `testing` | Flaky tests, slow tests, Swift Testing migration |

### Concurrency
| Area | What It Checks |
|------|----------------|
| `concurrency` | Swift 6 data races, unsafe Task captures, actor isolation |

### UI & Design
| Area | What It Checks |
|------|----------------|
| `liquid-glass` | iOS 26 adoption opportunities, toolbar improvements |
| `resize` | Scene-lifecycle gaps, UIScreen.main, fixed-canvas rendering, iPhone Mirroring input, iPhone Duo readiness |
| `swiftui-architecture` | Logic in views, property wrapper misuse, god view models, testability boundaries |
| `swiftui-layout` | GeometryReader misuse, deprecated screen APIs, hardcoded breakpoints |
| `swiftui-nav` | NavigationStack issues, path management, deep linking |
| `swiftui-performance` | Expensive body, formatters, missing lazy containers |
| `textkit` | TextKit 1 fallback triggers, glyph-counted APIs, NSRange misuse, Writing Tools configuration |
| `touch` | Touch readiness on touch-display Macs and Sidecar: tracking loops, mouseDown overrides, hover-only actions |
| `ux-flow` | Dead-end views, dismiss traps, missing empty/loading/error states |

### Integration
| Area | What It Checks |
|------|----------------|
| `camera` | Deprecated camera APIs, missing interruption handlers |
| `foundation-models` | Availability checks, concurrent requests, guardrail handling |
| `iap` | Missing `transaction.finish()`, unchecked transaction verification, missing restore, subscription tracking |
| `networking` | Deprecated APIs (SCNetworkReachability), anti-patterns |
| `siri-ai` | Siri AI readiness: tools, entities, dependencies, results, App Skills |

### Storage
| Area | What It Checks |
|------|----------------|
| `database-schema` | Unsafe ALTER TABLE, DROP operations, FK integrity |
| `grdb-performance` | SQL string interpolation, missing FK indexes, `PRAGMA optimize`, app-group WAL and suspension defense, silent observation staleness |
| `icloud` | iCloud entitlements, file coordination, CloudKit errors |
| `storage` | File protection, backup exclusions, storage strategies |
| `swiftdata` | VersionedSchema, relationship defaults, migration timing |

### Accessibility
| Area | What It Checks |
|------|----------------|
| `accessibility` | VoiceOver, Dynamic Type, WCAG compliance |

### Games
| Area | What It Checks |
|------|----------------|
| `spritekit` | Physics bitmask issues, draw call waste, action leaks |

### Shipping
| Area | What It Checks |
|------|----------------|
| `screenshots` | Placeholder text, wrong dimensions, debug indicators |
| `security` | API keys in code, insecure storage, Privacy Manifests, ATS violations |
<!-- AXIOM_AUDIT_DOCS_END -->
## Priority Levels

<!-- AXIOM_AUDIT_DOCS_PRIORITY_BEGIN — generated from scripts/audit-areas.json -->
1. **CRITICAL** – `core-data`, `database-schema`, `grdb-performance`, `icloud`, `storage`, `swiftdata` (data corruption/loss risk)
2. **HIGH** – `concurrency`, `energy`, `iap`, `memory`, `networking`, `security`, `siri-ai`, `testing` (production crashes, App Store rejection)
3. **MEDIUM** – `foundation-models`, `resize`, `spritekit`, `swift-performance`, `swiftui-architecture`, `swiftui-layout`, `swiftui-nav`, `swiftui-performance`, `textkit`, `touch`, `ux-flow` (architecture, performance, UX)
4. **LOW** – `accessibility`, `build`, `camera`, `codable`, `liquid-glass`, `modernization`, `screenshots`, `swift-simplify`, `test-failures` (enhancement opportunities, on-demand diagnostics)
<!-- AXIOM_AUDIT_DOCS_PRIORITY_END -->

## Batch Patterns

```bash
# Pre-release audit (CRITICAL + HIGH)
/axiom:audit core-data
/axiom:audit concurrency
/axiom:audit memory
/axiom:audit security

# Architecture review
/axiom:audit swiftui-architecture
/axiom:audit swiftui-nav
/axiom:audit swiftui-layout
/axiom:audit swiftui-performance

# Data layer review
/axiom:audit swiftdata
/axiom:audit database-schema
/axiom:audit core-data
/axiom:audit grdb-performance
/axiom:audit storage

# Battery optimization
/axiom:audit energy
/axiom:audit memory
/axiom:audit networking
```

## Related

- [/axiom:status](/commands/utility/status) – Project environment health
- [/axiom:ask](/commands/utility/ask) – Natural language entry point
