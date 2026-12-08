---
name: audit-swift-performance
description: Scan for Swift-language performance anti-patterns — ARC overhead, allocation hotspots, missing generic specialization
---

# /axiom:audit swift-performance

Scan for performance anti-patterns at the Swift language level — overhead from ARC, unnecessary allocations, and code that prevents the optimizer from specializing generics.

## What This Command Does

Launches the **swift-performance-analyzer** agent to surface Swift-language performance issues that show up in Time Profiler and Allocations traces.

## What It Checks

1. **ARC issues** – `weak` where `unowned` would do, `[weak self]` that is immediately unwrapped, and closures that capture all of `self` for one property
2. **Allocation patterns** – `append` in loops without `reserveCapacity`, `Array` where `ContiguousArray` would do, and expensive `hash(into:)` implementations
3. **Generic specialization** – hot-path generics called with only one or two concrete types and no `@_specialize` hint
4. **Existential overhead** – `any Protocol` parameters where `some Protocol` would specialize
5. **Copies and COW pitfalls** – large struct parameters that a function stores or mutates without `consuming` or `inout`, and custom copy-on-write types that mutate without checking `isKnownUniquelyReferenced`

## Usage

```
/axiom:audit swift-performance
```

In Cursor and Pi the command is `/axiom-audit swift-performance`. In Codex, ask for the `axiom-analyze-swift-performance` skill. You can also just ask your assistant to check your Swift code for performance problems.

## Related

- [swift-performance-analyzer](/agents/swift-performance-analyzer) – The agent that powers this command
