
# Core Data

## Overview

**Core principle**: Core Data is a mature object graph and persistence framework. Use it when needing features SwiftData doesn't support.

**When to use Core Data vs SwiftData**:
- **SwiftData** — New apps, simpler API, Swift-native
- **Core Data** — Features SwiftData lacks (public CloudKit database, mapping models), existing codebases

## Quick Decision Tree

```
Which persistence framework?

├─ Simple data model? → SwiftData (recommended)
├─ Need public CloudKit database? → Core Data (SwiftData is private-only)
├─ Need custom migration logic? → Either (SwiftData `MigrationStage.custom`, Core Data staged migration)
├─ Need mapping models or entity migration policies? → Core Data
├─ Existing Core Data app? → Keep Core Data or migrate gradually
└─ Need both? → Use Core Data with SwiftData wrapper (advanced)
```

## Red Flags

If ANY of these appear, STOP:

- ❌ "Access managed objects on any thread" — Thread-confinement violation
- ❌ "Skip the upgrade test" — A migration runs only when the app opens a store the old version wrote. A fresh install never runs it, on Simulator or device
- ❌ "Use a singleton context everywhere" — Leads to concurrency crashes
- ❌ "Force lightweight migration always" — Complex changes need staged migration or a mapping model
- ❌ "Fetch in view body" — Use @FetchRequest or observe in view model

## Core Data Stack Setup

### Modern Stack

```swift
import CoreData

final class CoreDataStack: Sendable {
    static let shared = CoreDataStack()

    let persistentContainer: NSPersistentContainer

    // Non-nil when the store didn't open. Check it at launch: report it and show a
    // recovery screen instead of UI that fetches or saves. A fatalError here would
    // crash every launch for as long as the store fails to load.
    let loadError: (any Error)?

    private init() {
        let container = NSPersistentContainer(name: "Model")

        // For CloudKit sync, use NSPersistentCloudKitContainer instead (below)

        // By default stores load synchronously, so the handler runs before this call returns
        var loadError: (any Error)?
        container.loadPersistentStores { _, error in
            if let error { loadError = error }
        }

        // Enable automatic merging
        container.viewContext.automaticallyMergesChangesFromParent = true
        container.viewContext.mergePolicy = NSMergePolicy.mergeByPropertyObjectTrump

        persistentContainer = container
        self.loadError = loadError
    }

    var viewContext: NSManagedObjectContext {
        persistentContainer.viewContext
    }

    func newBackgroundContext() -> NSManagedObjectContext {
        persistentContainer.newBackgroundContext()
    }
}
```

### CloudKit Integration

```swift
import CoreData

class CloudKitStack {
    let container: NSPersistentCloudKitContainer
    let loadError: (any Error)?  // Check at launch, as in CoreDataStack above

    init() {
        let container = NSPersistentCloudKitContainer(name: "Model")

        guard let description = container.persistentStoreDescriptions.first else {
            fatalError("No store description")
        }

        // Enable CloudKit sync
        description.cloudKitContainerOptions = NSPersistentCloudKitContainerOptions(
            containerIdentifier: "iCloud.com.yourapp"
        )

        // Enable history tracking for sync
        description.setOption(true as NSNumber,
                             forKey: NSPersistentHistoryTrackingKey)
        description.setOption(true as NSNumber,
                             forKey: NSPersistentStoreRemoteChangeNotificationPostOptionKey)

        var loadError: (any Error)?
        container.loadPersistentStores { _, error in
            if let error { loadError = error }
        }

        container.viewContext.automaticallyMergesChangesFromParent = true

        self.container = container
        self.loadError = loadError
    }
}
```

## Concurrency Patterns

> **Threading errors.** A trap in `_PFAssertSafeMultiThreadedAccess_` means a managed object was touched off its context's queue. `Illegal attempt to establish a relationship 'posts' between objects in different contexts` (your relationship's name in the quotes) means two objects from different contexts were related; pass the `objectID` and re-fetch with `context.object(with:)` in the context doing the write. Core Data's own trap: `perform` closures are `@Sendable`, so they never inherit `@MainActor` — touching main-actor state inside one runs off the main actor, and even Swift 6 mode only warns (`#ActorIsolatedCall` on a synchronous call). Hop with `Task { @MainActor in }`, or use the context's own queue.

### The Golden Rule

**NEVER pass NSManagedObject across threads.** Pass objectID instead.

```swift
// ❌ WRONG: Passing object across threads
let user = try viewContext.fetch(User.fetchRequest()).first!  // Main thread
let userID = user.objectID

Task.detached {
    print(user.name)  // Silent by default — a race, not a crash
}

// ✅ CORRECT: Pass objectID, fetch on the target context inside its `perform`,
// which runs the closure on that context's private queue. Using a background
// context from `Task.detached` without `perform` is the same violation.
let bgContext = CoreDataStack.shared.newBackgroundContext()
bgContext.perform {
    let user = bgContext.object(with: userID) as! User
    print(user.name)  // Safe
}
```

Off-queue access is not self-policing: it compiles, and it usually returns the right value. Launch with `-com.apple.CoreData.ConcurrencyDebug 1` to turn it into an immediate trap in `_PFAssertSafeMultiThreadedAccess_` instead of a silent race.

### Background Processing

```swift
// ✅ CORRECT: Background context for heavy work
func importData(_ items: [ImportItem]) async throws {
    let context = CoreDataStack.shared.newBackgroundContext()

    try await context.perform {
        for item in items {
            let entity = Entity(context: context)
            entity.configure(from: item)
        }

        try context.save()
    }
}

// Changes automatically merge to viewContext if configured
```

### Async/Await

```swift
// Modern async context operations
func fetchUsers() async throws -> [User] {
    let context = CoreDataStack.shared.viewContext

    return try await context.perform {
        let request = User.fetchRequest()
        request.sortDescriptors = [NSSortDescriptor(key: "name", ascending: true)]
        return try context.fetch(request)
    }
}
```

## Relationship Modeling

### One-to-Many

```swift
// In User entity
@NSManaged var posts: NSSet?

// Convenience accessors
extension User {
    var postsArray: [Post] {
        (posts?.allObjects as? [Post]) ?? []
    }

    func addPost(_ post: Post) {
        mutableSetValue(forKey: "posts").add(post)
    }
}
```

### Many-to-Many

```swift
// Both sides have NSSet
// User.tags <-> Tag.users

extension User {
    func addTag(_ tag: Tag) {
        mutableSetValue(forKey: "tags").add(tag)
        // Core Data automatically adds to tag.users
    }
}
```

### Delete Rules

| Rule | Behavior | Use Case |
|------|----------|----------|
| **Nullify** | Set relationship to nil | Optional relationships |
| **Cascade** | Delete related objects | Owned children (User → Posts) |
| **Deny** | Prevent deletion if related objects exist | Protect referenced data |
| **No Action** | Do nothing (manual cleanup required) | Rarely appropriate |

## Fetching Patterns

### SwiftUI Integration

```swift
struct UserList: View {
    @FetchRequest(
        sortDescriptors: [NSSortDescriptor(keyPath: \User.name, ascending: true)],
        predicate: NSPredicate(format: "isActive == YES"),
        animation: .default
    )
    private var users: FetchedResults<User>

    var body: some View {
        List(users) { user in
            Text(user.name ?? "Unknown")
        }
    }
}

// Dynamic predicates
struct FilteredList: View {
    @FetchRequest var items: FetchedResults<Item>

    init(category: String) {
        _items = FetchRequest(
            sortDescriptors: [NSSortDescriptor(keyPath: \Item.date, ascending: false)],
            predicate: NSPredicate(format: "category == %@", category)
        )
    }

    var body: some View {
        List(items) { item in
            Text(item.category ?? "Uncategorized")
        }
    }
}
```

### Batch Fetching (Avoid N+1)

```swift
// ❌ WRONG: N+1 queries
let users = try context.fetch(User.fetchRequest())
for user in users {
    print(user.posts?.count ?? 0)  // Fault fired for each user
}

// ✅ CORRECT: Prefetch relationships
let request = User.fetchRequest()
request.relationshipKeyPathsForPrefetching = ["posts"]
let users = try context.fetch(request)
for user in users {
    print(user.posts?.count ?? 0)  // Already loaded
}
```

### Batch Size for Large Datasets

```swift
let request = User.fetchRequest()
request.fetchBatchSize = 20  // Load 20 at a time as needed
request.returnsObjectsAsFaults = true  // Default, memory efficient
```

## Schema Migration

### Lightweight Migration (Automatic)

Handled automatically for:
- Adding attributes that are optional or have a default value
- Removing attributes
- Renaming entities, attributes, or relationships (with renaming identifier)
- Adding or removing relationships, or changing to-one to to-many

```swift
let description = NSPersistentStoreDescription()
description.shouldMigrateStoreAutomatically = true
description.shouldInferMappingModelAutomatically = true
```

### When Lightweight Migration Isn't Enough

- Changing attribute types
- Splitting/merging entities
- Complex relationship changes
- Data transformation during migration

Try `NSStagedMigrationManager` first: it breaks the change into lightweight stages, with your code running before and after each one (`skills/core-data-diag.md` has a worked example). Use a mapping model only for changes staged migration can't express. In Xcode, create a new Mapping Model file and select the source and destination models.

### Migration Testing Checklist

**MANDATORY before shipping**:

1. ✓ Use a copy of production data, and finish on a REAL DEVICE (steps 2–3 run the migration on a simulator too, but a reset simulator starts from an empty store, so the upgrade path never runs)
2. ✓ Install old version, create data
3. ✓ Install new version over it
4. ✓ Verify all data accessible
5. ✓ Check migration performance (large datasets)

## Anti-Patterns

### 1. Singleton Context for Everything

```swift
// ❌ WRONG: One context for all operations
class DataManager {
    let context = CoreDataStack.shared.viewContext

    func importInBackground() {
        // Main context used off the main queue — not a crash, a silent race
        for item in largeDataset {
            let entity = Entity(context: context)
        }
    }
}

// ✅ CORRECT: Context per operation type
func importInBackground() {
    let bgContext = CoreDataStack.shared.newBackgroundContext()
    bgContext.perform {
        // Safe background work
    }
}
```

### 2. Fetching in View Body

```swift
// ❌ WRONG: Fetch on every render
var body: some View {
    let users = try? context.fetch(User.fetchRequest())  // Called repeatedly!
    List(users ?? []) { ... }
}

// ✅ CORRECT: Use @FetchRequest
@FetchRequest(sortDescriptors: [])
var users: FetchedResults<User>

var body: some View {
    List(users) { ... }  // Automatic updates
}
```

### 3. Ignoring Merge Policy

```swift
// ❌ WRONG: Leaving the default NSErrorMergePolicy — a conflict fails the save
// and hands you back the object IDs to reconcile yourself
let context = container.viewContext

// ✅ CORRECT: Choose a resolution instead of surfacing the error
context.mergePolicy = NSMergePolicy.mergeByPropertyObjectTrump
context.automaticallyMergesChangesFromParent = true
```

## Performance Tips

1. **Use fetchBatchSize** for large result sets
2. **Prefetch relationships** that will be accessed
3. **Use background contexts** for imports/exports
4. **Batch save** — don't save after each insert
5. **Use fetchLimit** when only first N results are needed
6. **Profile with SQL debug**: `-com.apple.CoreData.SQLDebug 1`

## Pressure Scenarios

### Scenario 1: "SwiftData is simpler, let's migrate now"

**Situation**: SwiftData looks simpler, temptation to migrate mid-project.

**Risk**: Migration is complex. Mixed Core Data + SwiftData has sharp edges.

**Response**: "Complete current milestone first. Migration needs dedicated time and testing."

### Scenario 2: "Skip migration testing, simulator works"

**Situation**: Schema change tested only in simulator.

**Risk**: A reset simulator starts from an empty store, so the old→new migration never runs. Real devices keep the existing store, and it fails to load on a mismatch the migration can't bridge.

**Response**: "MANDATORY: Install the old version, add data, install the new version over it, then repeat on a real device with a copy of real data. An empty store never runs the migration, so it can't show us this crash."

## tvOS

**A local-only Core Data store loses data on tvOS.** No tvOS directory is dependable once your app is not running — the system can delete Application Support, Caches and tmp alike. With `NSPersistentCloudKitContainer`, records already uploaded survive in iCloud and a deleted store re-syncs in full on the next launch, so show a loading state and don't treat an empty store as a new user. Changes not yet uploaded, or saved with no iCloud account signed in, are lost with the store. Sync metadata (the `ANSCKRECORDMETADATA` table) can also make the store many times larger: one developer reported 4.5 MB growing to 67 MB for 15,000 records.

**Recommendation**: For a new tvOS app, use SQLiteData with CloudKit SyncEngine. An app already on Core Data can stay there with CloudKit sync on. See axiom-swift (skills/tvos.md) for full tvOS storage constraints.

## Related Skills

- `skills/core-data-diag.md` — Debugging migrations, thread errors, N+1 queries
- `skills/swiftdata.md` — Modern alternative
- `skills/database-migration.md` — Safe schema evolution patterns
- `axiom-concurrency` — Async/await patterns for Core Data
