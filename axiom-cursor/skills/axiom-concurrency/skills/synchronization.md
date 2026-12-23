
# Mutex & Synchronization — Thread-Safe Primitives

Low-level synchronization primitives for when actors are too slow or heavyweight.

## When to Use Mutex vs Actor

| Need | Use | Reason |
|------|-----|--------|
| Microsecond operations | Mutex | No async hop overhead |
| Protect single property | Mutex | Simpler, faster |
| Complex async workflows | Actor | Proper suspension handling |
| Suspension points needed | Actor | Mutex can't suspend |
| Shared across modules | Mutex | Sendable, no await needed |
| High-frequency counters | Atomic | Lock-free performance |

## API Reference

### Mutex (Swift 6)

```swift
import Synchronization

let mutex = Mutex<Int>(0)

// Read
let value = mutex.withLock { $0 }

// Write
mutex.withLock { $0 += 1 }

// Non-blocking attempt
if let value = mutex.withLockIfAvailable({ $0 }) {
    // Got the lock
}
```

**Properties**:
- Generic over protected value
- `Sendable` — safe to share across concurrency boundaries
- Closure-based access only (no lock/unlock methods)

### OSAllocatedUnfairLock

```swift
import os

let lock = OSAllocatedUnfairLock(initialState: 0)

// Closure-based (recommended)
lock.withLock { state in
    state += 1
}
```

**Traditional lock/unlock — no-state form only.** `lock()` and `unlock()` are declared in
`extension OSAllocatedUnfairLock where State == ()`, so they exist only on a lock that
carries no state. Calling them on `OSAllocatedUnfairLock(initialState: 0)` is a compile
error: *referencing instance method 'lock()' on 'OSAllocatedUnfairLock' requires the types
'Int' and '()' be equivalent*. Reach for them on a bare gate:

```swift
let gate = OSAllocatedUnfairLock()

gate.lock()
// guarded work
gate.unlock()
```

Both are also unavailable from `async` functions ("Use withLock for scoped locking"), so use
them only in synchronous code.

**Properties**:
- Heap-allocated, stable memory address
- Non-recursive (can't re-lock from same thread)
- `Sendable`

### Atomic Types

```swift
import Synchronization

let counter = Atomic<Int>(0)

// Atomic increment
counter.wrappingAdd(1, ordering: .relaxed)

// Compare-and-swap
let (exchanged, original) = counter.compareExchange(
    expected: 0,
    desired: 42,
    ordering: .acquiringAndReleasing
)
```

## Patterns

### Pattern 1: Thread-Safe Counter

```swift
final class Counter: Sendable {
    private let mutex = Mutex<Int>(0)

    var value: Int { mutex.withLock { $0 } }
    func increment() { mutex.withLock { $0 += 1 } }
}
```

### Pattern 2: Sendable Wrapper

```swift
final class ThreadSafeValue<T: Sendable>: Sendable {   // Mutex is Sendable, so no @unchecked
    private let mutex: Mutex<T>

    init(_ value: T) { mutex = Mutex(value) }

    var value: T { mutex.withLock { $0 } }

    // One lock for the whole read-modify-write. With a get/set pair,
    // `box.value += 1` unlocks in between and loses updates.
    func withLock<R: Sendable>(_ body: (inout T) -> R) -> R {
        mutex.withLock { body(&$0) }
    }
}
```

### Pattern 3: Fast Sync Access in Actor

```swift
actor ImageCache {
    // Mutex for fast sync reads without actor hop
    private let mutex = Mutex<[URL: Data]>([:])

    nonisolated func cachedSync(_ url: URL) -> Data? {
        mutex.withLock { $0[url] }
    }

    func cacheAsync(_ url: URL, data: Data) {
        mutex.withLock { $0[url] = data }
    }
}
```

### Pattern 4: Lock-Free Counter with Atomic

```swift
final class FastCounter: Sendable {
    private let _value = Atomic<Int>(0)

    var value: Int { _value.load(ordering: .relaxed) }

    func increment() {
        _value.wrappingAdd(1, ordering: .relaxed)
    }
}
```

## Danger: Mixing with Swift Concurrency

### Never Hold Locks Across Await

```swift
// ❌ Won't compile: withLock takes a synchronous closure, so it cannot suspend.
// This is not a deadlock you can hit and debug — the compiler rejects it outright.
mutex.withLock {
    await someAsyncWork()
}

// ✅ SAFE: Release before await
let value = mutex.withLock { $0 }
let result = await process(value)
mutex.withLock { $0 = result }
```

### Why Semaphores/RWLocks Are Unsafe

Swift's cooperative thread pool has **limited threads**. Blocking primitives exhaust the pool:

```swift
// ❌ DANGEROUS: Blocks cooperative thread
let semaphore = DispatchSemaphore(value: 0)
func waitForSignal() { semaphore.wait() }  // Thread blocked, can't run other tasks!
Task {
    waitForSignal()   // Compiles. Calling semaphore.wait() right here is a Swift 6 error:
}                     // "instance method 'wait' is unavailable from asynchronous contexts"

// ✅ Use async continuation instead
await withCheckedContinuation { continuation in
    // Non-blocking callback
    callback { continuation.resume() }
}
```

### Sync Lifecycle Callbacks with Async Cleanup

**First: are you in the right callback?** `applicationWillTerminate` is rarely the right place to flush async work, because **it's not called for the common termination paths**:
- User swiping the app away from the app switcher → not called
- System jetsam under memory pressure → not called
- Backgrounded app silently killed → not called

Apple documents `applicationWillTerminate` as generally not called when the user quits an app that supports background execution. It may be called when the system terminates the app while it is running in the background and not suspended. If you're using it as your "wrap up before termination" hook, you've already lost most terminations. **Clean up when the scene leaves the foreground, in `sceneDidEnterBackground(_:)`, and hold a `UIApplication.beginBackgroundTask(expirationHandler:)` assertion for work that needs longer.** The time it buys is finite and not a fixed number: read `backgroundTimeRemaining`. Begin the assertion before you start the work, preferably before the app is in the background, because one requested at the very end of the callback may come too late. (`applicationDidEnterBackground` and `applicationWillResignActive` are deprecated in iOS 26 and are not called once an app adopts scenes.)

If you genuinely need to bridge an async cleanup from a synchronous OS callback — even if you've picked the right one — read on. The pattern below applies to any sync lifecycle callback that hands you a deadline.

OS lifecycle callbacks like `applicationWillTerminate`, `sceneWillResignActive`, and `sceneDidEnterBackground` are **synchronous** — they expect cleanup to complete before they return. If your cleanup logic is async, you cannot bridge with a `DispatchSemaphore`: the callback is `@MainActor`, so a `Task` created in it inherits the main actor and cannot start until the callback returns, and the callback is waiting for the `Task`.

```swift
// ❌ DEADLOCK — sync callback waiting on async work via semaphore
func applicationWillTerminate(_ application: UIApplication) {
    let semaphore = DispatchSemaphore(value: 0)
    Task {                        // Inherits @MainActor from the delegate method
        await persistAllChanges()
        semaphore.signal()
    }
    semaphore.wait()  // ❌ Blocks the main thread the Task needs in order to start
}
```

**What to do instead:**

1. **Refactor cleanup to be synchronous where possible.** Most teardown work (writing to disk, in-memory cleanup, Core Data `save()`) has synchronous APIs. Extract a sync code path for the lifecycle callback.

2. **Use background tasks for work that must finish later.** For network flushes or other genuinely async work, schedule a `BGTaskScheduler` task. The system launches or resumes your app in the background to run it, at a time the system chooses.

3. **Design for graceful partial completion.** Mark state as "unclean" at the start of a session and run recovery logic on next launch. This is more reliable than racing the OS's termination window — and the window is so short (about five seconds) that even successful async cleanup is risky.

```swift
// ✅ Sync path for what can be sync, defer the rest
func applicationWillTerminate(_ application: UIApplication) {
    saveUnsavedDocumentsSynchronously()       // Sync
    markSessionAsUnclean()                    // Sync flag for recovery
    scheduleBackgroundFlush()                 // BGTaskScheduler for async work
}
```

The hard truth: **the OS does not guarantee you enough time to complete async work in lifecycle callbacks.** Design for cleanup failure being possible rather than trying to force completion.

### os_unfair_lock Danger

**Never use `os_unfair_lock` directly in Swift** — it can be moved in memory:

```swift
// ❌ UNDEFINED BEHAVIOR: Lock may move
var lock = os_unfair_lock()
os_unfair_lock_lock(&lock)  // Address may be invalid

// ✅ Use OSAllocatedUnfairLock (heap-allocated, stable address)
let lock = OSAllocatedUnfairLock()
```

## Decision Tree

```
Need synchronization?
├─ Lock-free operation needed?
│  └─ Simple counter/flag? → Atomic
│  └─ Complex state? → Mutex
├─ Need lock/unlock rather than a closure?
│  └─ Yes → OSAllocatedUnfairLock (no-state form)
│  └─ No → Mutex
├─ Need suspension points?
│  └─ Yes → Actor (not lock)
├─ Cross-await access?
│  └─ Yes → Actor (not lock)
└─ Performance-critical hot path?
   └─ Yes → Mutex/Atomic (not actor)
```

## Common Mistakes

### Mistake 1: Using Lock for Async Coordination

```swift
// ❌ The flag itself is race-free, but a lock can't wait for the work,
// so the reader has to poll or guess
let done = Mutex<Bool>(false)
Task {
    await someWork()
    done.withLock { $0 = true }
}
if done.withLock({ $0 }) { /* almost always too early */ }

// ✅ Await the work itself
let work = Task { await someWork() }
await work.value
```

### Mistake 2: Recursive Locking Attempt

```swift
// ❌ Crashes — OSAllocatedUnfairLock is non-recursive
lock.withLock { _ in
    doWork()  // If doWork() also calls withLock → crash ("Trying to recursively lock an os_unfair_lock")
}

// ✅ Refactor to avoid nested locking
let data = lock.withLock { $0.copy() }
doWork(with: data)
```

### Mistake 3: Mixing Lock Styles

```swift
// Both styles only exist on the no-state form: lock()/unlock() are declared
// `where State == ()`, and a state-carrying lock is reached through withLock.
let gate = OSAllocatedUnfairLock()

// ❌ Don't mix them
gate.lock()
gate.withLock { /* ... */ }  // Crashes at once: "Trying to recursively lock an os_unfair_lock"
gate.unlock()

// ✅ Pick one style
gate.withLock { /* all work here */ }
```

## Memory Ordering Quick Reference

| Ordering | Read | Write | Use Case |
|----------|------|-------|----------|
| `.relaxed` | Yes | Yes | Counters, no dependencies |
| `.acquiring` | Yes | - | Load before dependent ops |
| `.releasing` | - | Yes | Store after dependent ops |
| `.acquiringAndReleasing` | Yes | Yes | Read-modify-write |
| `.sequentiallyConsistent` | Yes | Yes | Strongest guarantee |

**Default choice**: `.relaxed` for counters, `.acquiringAndReleasing` for read-modify-write.

## Resources

**Docs**: /synchronization, /synchronization/mutex, /os/osallocatedunfairlock

**Swift Evolution**: SE-0433

**Skills**: See `skills/swift-concurrency.md`, axiom-performance (skills/swift-performance.md)
