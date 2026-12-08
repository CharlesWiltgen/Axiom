---
name: ownership-conventions
description: Parameter ownership modifiers for performance optimization — borrowing, consuming, inout, ~Copyable types, ARC traffic reduction
---

# borrowing & consuming — Parameter Ownership

**Purpose**: Explicit ownership modifiers for performance optimization and noncopyable type support
**Swift Version**: Swift 5.9+

## When to Use

✅ **Use this skill when**:
- Large value types being passed read-only (make copies inside the function explicit)
- Working with noncopyable types (`~Copyable`)
- Reducing ARC traffic when a function stores or forwards a reference it receives (`consuming`)
- Factory methods that consume builder objects
- Performance-critical code where copies show in profiling
- Iterating a `Span`, `InlineArray`, or `UniqueArray` without copying it (iOS 27 `Iterable`)

❌ **Do NOT use this skill for**:
- Simple types (Int, Bool, small structs)
- Compiler optimization is sufficient (most cases)
- You're not certain about the performance impact

## Example Prompts

- "Should this large struct parameter be `borrowing` or `consuming`?"
- "How do I make a noncopyable file handle type with `~Copyable`?"
- "How do I loop over a `Span` or `UniqueArray` without copying it?"
- "Can I use `Dictionary.mapKeyedValues` or the stdlib `FilePath` in Xcode 27?"

## Quick Reference

| Modifier | Ownership | Copies | Use Case |
|----------|-----------|--------|----------|
| (default) | Compiler chooses | Implicit | Most cases |
| `borrowing` | Caller keeps | Explicit `copy` only | Read-only, large types |
| `consuming` | Caller transfers | None needed | Final use, factories |
| `inout` | Caller keeps, mutable | None | Modify in place |

## Key Patterns

### Read-Only Large Struct

```swift
// ✅ Explicit borrow — documents intent; copies inside must be written `copy buffer`
func process(_ buffer: borrowing LargeBuffer) -> Int {
    buffer.data.count
}
```

### Consuming Factory

```swift
struct Builder {
    consuming func build() -> Product {
        Product(config: config)
    }
}

let product = builder.build()
// builder is now invalid
```

### Noncopyable Type

```swift
struct FileHandle: ~Copyable {
    borrowing func read(count: Int) -> Data { /* ... */ }
    consuming func close() { /* ... */ }
}
```

## What This Skill Provides

- `borrowing` and `consuming` parameter ownership modifiers
- `~Copyable` (noncopyable) types
- `inout` mutation patterns
- InlineArray (fixed-size, stack-allocated arrays)
- Span / MutableSpan (safe zero-copy memory access)
- Value generics
- Swift 6.4 (iOS 27): `borrow`/`mutate` accessors, `~Copyable` `Equatable`/`Comparable`/`Hashable`, the `[N of T]` InlineArray literal, `Ref`/`MutableRef`/`UniqueBox`/`UniqueArray` ownership containers

## Related Skills

- [Swift Performance](/skills/concurrency/swift-performance) – Value type optimization
- [Swift Concurrency](./swift-concurrency) – Sendable types

## Resources

- **Swift Evolution**: [SE-0377: borrowing and consuming](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0377-parameter-ownership-modifiers.md)
- **WWDC**: [Consume noncopyable types in Swift (10170)](https://developer.apple.com/videos/play/wwdc2024/10170/)
