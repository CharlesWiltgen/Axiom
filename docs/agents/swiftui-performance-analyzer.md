# swiftui-performance-analyzer

Scans SwiftUI code for performance issues — from known anti-patterns like formatters in view bodies to context-dependent problems like expensive operations amplified inside scrolling cells.

## What It Does

- Detects 11 known anti-patterns (file I/O in view body, expensive formatters, image processing, whole-collection dependencies, missing lazy loading, and more)
- Identifies context-dependent performance issues (same code is fine in a settings screen but devastating in a List cell), such as a shadow on every view in a row or a SwiftData query sorted in the view body
- Flags conditional-modifier helpers such as `.if` that silently reset view state
- Correlates findings that compound into higher severity
- Produces a Performance Health Score (SMOOTH / JANKY / BROKEN)

## How to Use

**Natural language:**
- "My SwiftUI app has janky scrolling"
- "Check my code for performance issues"
- "My views are updating too often"
- "App feels slow during scrolling"

**Explicit command:**
```bash
/axiom:audit swiftui-performance
```

## Related

- [swiftui-performance](/skills/ui-design/swiftui-performance) – Profile and fix the issues this auditor finds, including Instruments workflows
- [swiftui-debugging](/skills/ui-design/swiftui-debugging) – Systematic diagnosis when a view doesn't update or lays out unexpectedly, such as content under the safe area
- [memory-auditor](/agents/memory-auditor) – Overlaps on timer and observer leaks in views
