---
name: synchronization
description: Thread-safe primitives for performance-critical code — Mutex, OSAllocatedUnfairLock, Atomic types, lock vs actor decisions
---

# Mutex & Synchronization — Thread-Safe Primitives

**Purpose**: Low-level synchronization primitives for when actors are too slow or heavyweight
**Swift Version**: Swift 6 for Mutex, Swift 5+ for OSAllocatedUnfairLock

## When to Use

✅ **Use this skill when**:
- Microsecond operations where actor hop is too slow
- Protecting single property access
- Shared state across modules (Mutex is Sendable)
- High-frequency counters (use Atomic)

❌ **Do NOT use this skill for**:
- Complex async workflows (use actors)
- Need suspension points (use actors)
- Simple cases where actor is sufficient

## Example Prompts

Questions you can ask your assistant that will draw from this skill:

- "Should I protect this cache with a `Mutex` or an actor?"
- "How do I build a thread-safe counter without an actor hop?"
- "Why won't `await` compile inside `mutex.withLock`?"
- "Is it safe to call `DispatchSemaphore.wait()` inside a `Task`?"
- "How do I run async cleanup from `applicationWillTerminate`?"
- "Which memory ordering should my `Atomic` use?"

## When to Use Mutex vs Actor

| Need | Use | Reason |
|------|-----|--------|
| Microsecond operations | Mutex | No async hop overhead |
| Protect single property | Mutex | Simpler, faster |
| Complex async workflows | Actor | Proper suspension handling |
| Suspension points needed | Actor | Mutex can't suspend |
| High-frequency counters | Atomic | Lock-free performance |

## Key APIs

### Mutex (Swift 6)

```swift
import Synchronization

let mutex = Mutex<Int>(0)

// Read
let value = mutex.withLock { $0 }

// Write
mutex.withLock { $0 += 1 }
```

### OSAllocatedUnfairLock

```swift
import os

let lock = OSAllocatedUnfairLock(initialState: 0)

lock.withLock { state in
    state += 1
}
```

## Critical Warning: Never Hold Locks Across Await

```swift
// ❌ Won't compile: withLock takes a synchronous closure, so it cannot suspend
mutex.withLock {
    await someAsyncWork()
}

// ✅ SAFE: Release before await
let value = mutex.withLock { $0 }
let result = await process(value)
mutex.withLock { $0 = result }
```

## Documentation Scope

This page documents the `synchronization` skill (in the `axiom-concurrency` suite), which your assistant draws on when you choose between `Mutex`, `OSAllocatedUnfairLock`, `Atomic`, and actors.

- For the performance cost of actor hops and other Swift overheads, see [swift-performance](./swift-performance)

## Related

- [Swift Concurrency](./swift-concurrency) – Actor-based concurrency
- [Concurrency Profiling](./concurrency-profiling) – Diagnose contention issues

## Resources

- **Swift Evolution**: [SE-0433: Mutex](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0433-mutex.md)
- **Docs**: [Synchronization Framework](https://developer.apple.com/documentation/synchronization)
