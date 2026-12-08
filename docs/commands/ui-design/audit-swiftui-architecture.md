# /axiom:audit swiftui-architecture

Scan SwiftUI code for architectural anti-patterns (launches `swiftui-architecture-auditor` agent).

## Usage

```bash
/axiom:audit swiftui-architecture
```

## What It Checks

### Correctness
- **Async Boundaries** – Detects `Task {}` and `.task` bodies in views that run multi-step business logic, such as `URLSession` or `FileManager` calls, instead of delegating to a model
- **Property Wrapper Misuse** – Detects non-private `@State var` declarations — a copy of a passed-in model that stops receiving its updates, or view-owned state that should be `private`

### Testability & Separation
- **Logic in Views** – Non-trivial work inside `body` (formatters, filtering, sorting)
- **Coupling** – Models/services importing `SwiftUI`
- **Cohesion** – Suspiciously large ViewModels ("God ViewModel" heuristic)

## When to Use
- You want views that are UI-only and fully testable logic in models
- You are refactoring a large SwiftUI view
- You suspect state bugs from incorrect property wrappers

## Related
- [/axiom:audit swiftui-performance](./audit-swiftui-performance.md) – Performance anti-patterns
- [/axiom:audit swiftui-nav](./audit-swiftui-nav.md) – Navigation correctness and architecture
- [swiftui-architecture](../../skills/ui-design/swiftui-architecture.md) – Refactoring workflows and decision trees
