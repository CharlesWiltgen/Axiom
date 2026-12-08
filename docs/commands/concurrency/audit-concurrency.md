---
name: audit-concurrency
description: Scan Swift code for concurrency issues and violations before running the swift-concurrency skill — detects unsafe tasks, missing @MainActor, Sendable violations, and actor isolation problems with file:line references
allowed-tools: Glob(*.swift), Grep(*)
---

# /axiom:audit concurrency

Scan your Swift codebase for common Swift 6 concurrency anti-patterns and violations that cause data races, crashes, and memory leaks.

## What This Command Checks

1. **Missing @MainActor on UI Classes** – ObservableObjects and other UI-state classes without @MainActor (view controllers and views inherit it from UIKit)
2. **Unsafe Task Self Capture** – Tasks capturing self strongly without [weak self]
3. **Unsafe Delegate Callbacks** – `nonisolated` delegate methods that capture self in a Task
4. **Sendable Violations** – Non-Sendable types crossing actor boundaries
5. **Improper Actor Isolation** – Actor properties accessed without `await`
6. **Missing Weak Self in Stored Tasks** – Stored Task properties that leak memory
7. **Missing @concurrent on CPU Work** – Heavy computation that stays on the caller's actor, freezing the UI when called from UI code
8. **Thread Confinement Violations** – MainActor property access from background contexts

## When to Use

Run this command when:
- Migrating to Swift 6 strict concurrency
- Seeing "data race" warnings or actor isolation errors
- Experiencing crashes with multithreaded access
- Before enabling strict concurrency checking
- After adding async/await or actors to your codebase

## Concurrency Issues

### 🔴 Critical (Crashes)

#### Missing @MainActor on UI Classes
```swift
// ❌ DATA RACE: Can be accessed from any thread
class ProfileViewModel: ObservableObject {
    @Published var name: String = ""
}

// ✅ SAFE: MainActor ensures thread safety
@MainActor
class ProfileViewModel: ObservableObject {
    @Published var name: String = ""
}
```

### 🟡 High Priority (Data Races and Leaks)

#### Unsafe Task Self Capture
```swift
// ❌ LEAKS: Task captures self strongly
var loadTask: Task<Void, Never>?
loadTask = Task {
    self.data = await fetchData()  // Retain cycle!
}

// ✅ SAFE: Use weak self
loadTask = Task { [weak self] in
    guard let self = self else { return }
    self.data = await fetchData()
}
```

#### Sendable Violations
```swift
// ❌ DATA RACE: Non-Sendable type crossing actor boundary
class UserData {
    var name: String
}

Task { @MainActor in
    await actor.process(userData)  // Error in Swift 6: sending 'userData' risks causing data races
}

// ✅ SAFE: Make Sendable or use value types
struct UserData: Sendable {
    let name: String
}
```

#### Thread Confinement Violations
```swift
// ❌ DATA RACE: MainActor property accessed in detached task
Task.detached {
    print(self.mainActorProperty)  // Error in Swift 6
}

// ✅ SAFE: Capture value before detaching
let value = mainActorProperty
Task.detached {
    print(value)  // Safe - captured before detaching
}
```

### 🟢 Medium Priority (Compiler Errors)

#### Improper Actor Isolation
```swift
// ❌ ERROR: Actor-isolated property read without await
let count = cache.count

// ✅ SAFE: Cross the isolation boundary with await
let count = await cache.count
```

## Running the Audit

```bash
/axiom:audit concurrency
```

The command will:
1. Find all Swift files in your project
2. Scan for the 8 concurrency patterns above
3. Report findings with `file:line` references
4. Prioritize by severity (Critical → Medium)
5. Suggest fixes from swift-concurrency skill

## Example Output

```
🔴 CRITICAL: Missing @MainActor (2 issues)
  - ProfileViewModel.swift:12 - ObservableObject without @MainActor
  - SettingsStore.swift:23 - ObservableObject without @MainActor
  Impact: Potential data race crashes

🟡 HIGH: Unsafe Task Self Capture (2 issues)
  - NetworkManager.swift:45 - Task captures self without [weak self]
  - ImageLoader.swift:67 - Task captures self without [weak self]
  Impact: Memory leaks, retain cycles

🟡 HIGH: Sendable Violations (2 issues)
  - DataManager.swift:89 - Non-Sendable class crossing actor boundary
  - UserSession.swift:34 - Mutable reference type in @Sendable closure
  Impact: Data race warnings, potential crashes

🟡 HIGH: Thread Confinement (1 issue)
  - BackgroundSync.swift:56 - MainActor property in detached task
  Impact: Crashes or data corruption
```

## Next Steps

After running the audit:

1. **Fix Critical issues immediately** – These cause crashes
2. **Address High priority issues** – Enable strict concurrency checking
3. **Resolve Medium priority issues** – Actor-isolation errors, stored tasks that leak, and CPU work that blocks the caller's actor

For detailed fix patterns, ask your assistant:

```
"How do I fix these Swift concurrency issues?"
```

The swift-concurrency skill provides copy-paste templates for:
- Pattern 1: Sendable enums and structs
- Pattern 2: Delegate value capture
- Pattern 3: Weak self in tasks
- Pattern 4: Background work with `@concurrent`
- Patterns 5–12: isolated conformances, `#isolation` capture, task timeouts, MainActor UI code, and four data-persistence patterns (SwiftData, Core Data, GRDB)

## Real-World Impact

#### Before audit
- 2–4 hours debugging mysterious crashes
- Data races discovered in production
- Actor isolation errors blocking Swift 6 migration

#### After audit
- 5–10 minutes to find the common concurrency issues
- Fix most issues with ~5 lines of code
- Smooth Swift 6 strict concurrency migration

Run this command periodically to catch concurrency regressions early.

## Related

- [concurrency-auditor](/agents/concurrency-auditor) – The agent that powers this command
- [swift-concurrency](/skills/concurrency/swift-concurrency) – Fix patterns for each finding this audit reports
