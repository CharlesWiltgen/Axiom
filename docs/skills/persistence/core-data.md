# core-data

Core Data stack setup, concurrency patterns, relationship modeling, and migration strategies for existing codebases or apps needing features SwiftData lacks.

## When to Use

- Need public CloudKit database (SwiftData is private-only)
- Need mapping models or entity migration policies
- Maintaining existing Core Data codebase
- Need advanced features not in SwiftData

## Key Features

### Core Data vs SwiftData Decision
- **SwiftData** – New apps, simpler API, Swift-native
- **Core Data** – Features SwiftData lacks (public CloudKit database, mapping models), existing codebases

### The Golden Rule
**NEVER pass NSManagedObject across threads.** Pass objectID instead.

### Modern Stack Setup
- NSPersistentContainer
- Automatic merge from parent context
- Background context factory

### Concurrency Patterns
- `context.perform {}` for all context operations
- `newBackgroundContext()` for heavy work
- Async/await support

## Quick Reference

```swift
// Setup
let container = NSPersistentContainer(name: "Model")
container.viewContext.automaticallyMergesChangesFromParent = true

// Background work (CORRECT)
let bgContext = container.newBackgroundContext()
try await bgContext.perform {
    for item in items {
        let entity = Entity(context: bgContext)
        entity.configure(from: item)
    }
    try bgContext.save()
}

// Pass objectID across threads, not the object
let userID = user.objectID
await bgContext.perform {
    let user = bgContext.object(with: userID)
}
```

## Common Anti-Patterns

| Anti-Pattern | Problem | Fix |
|-------------|---------|-----|
| Singleton context | Concurrency crashes | Context per operation |
| Passing objects across threads | Thread-confinement violation | Pass objectID |
| Fetching in view body | Repeated fetches | Use @FetchRequest |
| No merge policy | A conflict makes the save fail | Set mergePolicy |
| Testing only on a fresh install | The migration never runs | Install the new version over the old one |

## Migration Checklist

**MANDATORY before shipping schema changes**:

1. ✓ Use a copy of production data, and finish on a real device
2. ✓ Install old version, create data
3. ✓ Install new version over it
4. ✓ Verify all data accessible
5. ✓ Check migration performance

## Related

- **core-data-diag** – Debugging migrations, thread errors, N+1 queries
- **swiftdata** – Modern alternative for new apps
- **database-migration** – Safe schema evolution patterns
- **swift-concurrency** – Async/await patterns

## Resources

- [Core Data Programming Guide](https://developer.apple.com/library/archive/documentation/Cocoa/Conceptual/CoreData/)
- [WWDC 2019: Making Apps with Core Data](https://developer.apple.com/videos/play/wwdc2019/230/)
