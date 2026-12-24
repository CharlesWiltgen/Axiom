
# Core Data Diagnostics & Migration

## Overview

Core Data issues manifest as production crashes from schema mismatches, mysterious concurrency errors, performance degradation under load, and data corruption from unsafe migrations. **Core principle** Check thread-confinement, schema migration requirements, and relationship query patterns before you suspect a Core Data defect.

## Red Flags — Suspect Core Data Issue

If you see ANY of these, suspect a Core Data misunderstanding, not framework breakage:
- 🚩 **First cause to check** Edited the existing `.xcdatamodel` in place instead of adding a new model version. Any field added/renamed/retyped this way silently rewrites v1 of the model, so the on-disk store no longer matches any version the app ships. With automatic migration off, existing devices fail with `NSCocoaErrorDomain 134100`, "The managed object model version used to open the persistent store is incompatible with the one that was used to create the persistent store." With it on (`NSPersistentContainer`'s default), an inferable change can still load, but a type change fails `134140` ("missing mapping model") and a required attribute without a model default fails `134110`. Check first: is there more than one `.xcdatamodel` inside the `.xcdatamodeld` bundle?
- Crash on production launch: `NSCocoaErrorDomain 134100`, `134110` or `134140` after a schema change
- Crash message: `localizedDescription` reads "The managed object model version used to open the persistent store is incompatible with the one that was used to create the persistent store", while the `CoreData: error:` log line for the same failure ends with "The model used to open the store is incompatible with the one used to create the store"
- Thread-confinement violation: off-queue object access — silent unless the process is launched with `-com.apple.CoreData.ConcurrencyDebug 1`, which traps in `_PFAssertSafeMultiThreadedAccess_`
- App suddenly slow after adding a User→Posts relationship
- SwiftData app needs complex features; considering mixing Core Data alongside
- Schema migration works in simulator but crashes on production
- ❌ **FORBIDDEN** "Core Data is broken, we need a different database"
  - Schema mismatches and thread errors come from app code
  - Do not rationalize away the issue—diagnose it

**Critical distinction** A simulator you reset (app deleted, device erased) starts from an empty store, so the old→new migration never runs. Real devices keep the existing store and crash immediately on schema mismatch. **MANDATORY: Test migrations on real device with real data before shipping.**

#### First fix to try — enable automatic lightweight migration

`NSPersistentContainer` migrates and infers mapping models by default (both store-description flags default to `true`); a raw coordinator does neither unless you pass the options, and fails with `134100` instead. Before authoring any custom migration, confirm nothing turned these off:

```swift
// NSPersistentContainer (preferred) — both default to true; confirm nothing set them false
let description = container.persistentStoreDescriptions.first!
description.shouldMigrateStoreAutomatically = true
description.shouldInferMappingModelAutomatically = true

// Raw NSPersistentStoreCoordinator
try coordinator.addPersistentStore(
    ofType: NSSQLiteStoreType, configurationName: nil, at: storeURL,
    options: [
        NSMigratePersistentStoresAutomaticallyOption: true,
        NSInferMappingModelAutomaticallyOption: true
    ]
)
```

This only works when the change is inferable (such as add optional, add required-with-default, make optional required with a default, remove, rename-with-renaming-identifier). It can NEVER infer an attribute type change, which fails with `134140`.

## Mandatory First Steps

**ALWAYS run these FIRST** (before changing code):

```swift
// 1. Identify the crash/issue type
// Screenshot the crash message and note:
//   - NSCocoaErrorDomain 134100 = schema mismatch, automatic migration off
//   - 134140 = no mapping model (change can't be inferred, e.g. a type change)
//   - 134110 = migration failed (e.g. new required attribute with no model default)
//   - off-queue object access = thread-confinement (traps only under
//     -com.apple.CoreData.ConcurrencyDebug 1)
//   - Slow performance = N+1 queries or fetch size issues
//   - Data corruption = unsafe migration
// Record: "Crash type: [exact message]"

// 2. Check if it's schema mismatch
// Compare the store's entity hashes with the app's current model. (Version
// identifiers can't tell you: they're empty unless set in the model inspector.)
let model = persistentStoreCoordinator.managedObjectModel

do {
    let metadata = try NSPersistentStoreCoordinator.metadataForPersistentStore(
        ofType: NSSQLiteStoreType,
        at: storeURL,
        options: nil
    )
    let matches = model.isConfiguration(withName: nil, compatibleWithStoreMetadata: metadata)
    print("Store matches current model: \(matches)")  // false = schema mismatch
} catch {
    print("Schema check error: \(error)")
}
// Record: "Store vs. app model: match or mismatch?"

// 3. Check thread-confinement for concurrency errors
// For any NSManagedObject access:
print("Main thread? \(Thread.isMainThread)")
print("Context concurrency type: \(context.concurrencyType.rawValue)")
print("Accessing from: \(Thread.current)")
// Record: "Thread mismatch? Yes/no"

// 4. Profile relationship access for N+1 problems
// In Xcode, run with arguments:
// -com.apple.CoreData.SQLDebug 1 -com.apple.CoreData.ConcurrencyDebug 1
// Check Console for SQL queries (tables are Z-prefixed, columns named explicitly):
//   CoreData: sql: SELECT 0, t0.Z_PK, t0.Z_OPT, t0.ZNAME FROM ZUSER t0  (1 query)
//   CoreData: sql: SELECT 0, t0.Z_PK FROM ZPOST t0 WHERE t0.ZAUTHOR = ?  (1 per user = N+1!)
// Record: "N+1 found? Yes/no, how many extra queries"

// 5. Check SwiftData and Core Data sharing one store
// Supported, but both stacks must use the same URL, persistent history tracking must be
// on in the Core Data stack (SwiftData turns it on itself; without it the store opens
// read-only), and the two schemas must match exactly
print("Same store in both? History tracking on? Schemas identical?")
// Record: "Mixing SwiftData + Core Data? Yes/no, and which rule is broken"
```

#### What this tells you
- **Schema mismatch** → Proceed to Pattern 1 (lightweight migration decision)
- **Thread-confinement error** → Proceed to Pattern 2 (async/await concurrency)
- **N+1 queries** → Proceed to Pattern 3 (relationship prefetching)
- **SwiftData + Core Data conflict** → Proceed to Pattern 4 (bridging)
- **Slow after migration** → Proceed to Pattern 5 (testing safety)

#### MANDATORY INTERPRETATION

Before changing ANY code, identify ONE of these:

1. If the error is `NSCocoaErrorDomain 134100`, `134110` or `134140` AND the store doesn't match the current model → Schema mismatch (not user error)
2. If objects are touched off their context's queue (trap it with `-com.apple.CoreData.ConcurrencyDebug 1`) → Thread-confinement (not thread-safe design)
3. If performance degrades with relationship access → N+1 queries (check SQL log)
4. If SwiftData and Core Data share a store and saves fail or the store migrates unexpectedly → Coexistence rule broken (history tracking off, or schemas diverged; Pattern 4a)
5. If migration test passes but production fails → Edge case in real data (testing gap)

#### If diagnostics are contradictory or unclear
- STOP. Do NOT proceed to patterns yet
- Add print statements to every NSManagedObject access (thread check)
- Add `-com.apple.CoreData.SQLDebug 1` and count SQL queries; add `-com.apple.CoreData.ConcurrencyDebug 1` to trap off-queue object access
- Establish baseline: what's actually happening vs. what you assumed

## Decision Tree

```
Core Data problem suspected?
├─ Crash: NSCocoaErrorDomain 134100 / 134110 / 134140 at store load?
│  └─ YES → Schema mismatch (store ≠ app model)
│     ├─ Edited the .xcdatamodel in place? → Add a NEW model version first
│     ├─ Add new required field / remove / rename? → Pattern 1a (lightweight migration)
│     ├─ Change an attribute type? → Pattern 1b (rename → add → backfill recipe)
│     └─ Don't know how to fix? → See "When You're Stuck After 30 Minutes"
│
├─ Crash: object accessed off its context's queue?
│  └─ YES → Thread-confinement violated
│     ├─ Using DispatchQueue for background work? → Pattern 2a (async context)
│     └─ Mixing Core Data with async/await? → Pattern 2b (structured concurrency)
│
├─ Performance: App became slow?
│  └─ YES → Likely N+1 queries
│     ├─ Accessing user.posts in loop? → Pattern 3a (prefetching)
│     └─ Large result set? → Pattern 3b (batch sizing)
│
├─ Using both SwiftData and Core Data?
│  └─ YES → Check the coexistence rules (Pattern 4a), then decide
│     ├─ Need Core Data features SwiftData lacks? → Pattern 4a (add a Core Data stack)
│     ├─ Already committed to SwiftData? → Pattern 4b (stay in SwiftData)
│     └─ Unsure which to use? → Pattern 4b (decision framework)
│
└─ Migration works locally but crashes in production?
   └─ YES → Testing gap
      ├─ Didn't test with real data? → Pattern 5a (production testing)
      ├─ Schema change affects large dataset? → Pattern 5a (test on a production-size copy)
      └─ Need verification before shipping? → Pattern 5b (pre-deployment checklist)
```

## Common Patterns

### Pattern Selection Rules (MANDATORY)

#### Apply ONE pattern at a time, starting with diagnostics

1. **Always start with Mandatory First Steps** — Identify the actual problem
2. **Run decision tree** — Narrow to specific pattern
3. **Apply ONE pattern** — Don't combine patterns
4. **Test on real device** — Simulator hides issues
5. **Verify with migration test** — Before deploying

#### FORBIDDEN
- ❌ Changing code without diagnostics
- ❌ Skipping real device testing
- ❌ Using simulator success as proof of migration safety
- ❌ Mixing multiple migration patterns
- ❌ Deploying migrations without pre-deployment verification

---

### Pattern 1a: Lightweight Migration (Simple Schema Changes)

**PRINCIPLE** Core Data can automatically migrate simple schemas (additive changes) without data loss if done correctly.

#### ✅ SAFE Lightweight Migrations
- Adding new optional field: `@NSManaged var nickname: String?`
- Adding new required field WITH default: Create attribute with default value
- Renaming entity or attribute: set the renaming identifier in the new model version (still lightweight)
- Removing unused field: Delete it in the new model version. Migration discards its data, so copy out anything you still need first

#### ❌ WRONG (Crashes production)
```swift
// BAD: Adding required field without migration
@NSManaged var userID: String  // Required, no default

// BAD: Assuming simulator = production
// Works in simulator (fresh store, nothing to migrate), fails on real device

// BAD: Modifying field type
@NSManaged var createdAt: Date  // Was String, now Date
// Core Data can't automatically convert
```

#### ✅ CORRECT (Safe lightweight migration)
```swift
// 1. In Xcode: Editor → Add Model Version
// Creates new .xcdatamodel version file

// 2. In the new version, add the required attribute and set its Default Value
//    in the data-model inspector (the model supplies it, not Swift):
@NSManaged var userID: String

// 3. Mark as current model version:
// File Inspector → Versioned Core Data Model
// Check "Current Model Version"

// 4. Test:
// Simulate old version: delete app, copy old database, run with new code
// Real app loads → migration succeeded

// 5. Deploy when confident
```

An `@NSManaged` property cannot carry an initial value — the model backs it, not Swift storage. What makes an added required attribute inferable is its Default Value in the data-model inspector, and that has to be a single constant, so a per-instance `UUID()` cannot be one; generate per-row values in a backfill instead (Pattern 1b). With no model default the migration fails with `NSCocoaErrorDomain 134110`, "Validation error missing attribute values on mandatory destination attribute".

#### When this works
- Adding optional fields (always safe)
- Adding required fields WITH default values
- Making an optional field required, when the new version sets a default value
- Removing fields
- Renaming entities/attributes with a renaming identifier

#### When this FAILS (don't try lightweight)
- Changing field type (String → Int)
- Making optional field required with no default value (Core Data can't fill the existing nulls)
- Complex relationship changes
- Custom data transformations needed

**Time cost** 5-10 minutes for lightweight migration setup

---

### Pattern 1b: Custom Migration (Complex Schema Changes)

**PRINCIPLE** When lightweight migration can't infer the change, use staged migration for custom transformation logic.

#### Use when
- Changing field types (String → Date) — NEVER inferable, always custom
- Making optional required when one constant default won't do (existing nulls need per-row values)
- Complex relationship restructuring
- Custom data transformations (e.g., split "firstName lastName" into separate fields)

#### Staged migration — NSStagedMigrationManager

`NSStagedMigrationManager` covers most cases that once needed a hand-authored mapping model. Express each hop between model versions as a stage: `NSLightweightMigrationStage` for inferable changes, `NSCustomMigrationStage` for code-driven transforms. The manager runs the stages in order, across as many versions as the store is behind.

```swift
// Take each checksum from the compiled model, unmodified. Reading it logs "unstable
// version checksum" because a freshly loaded model still counts as editable; the
// value still matches the one `momc` prints
let momd = Bundle.main.url(forResource: "Model", withExtension: "momd")!
let modelV1 = NSManagedObjectModel(contentsOf: momd.appendingPathComponent("Model.mom"))!
let modelV2 = NSManagedObjectModel(contentsOf: momd.appendingPathComponent("Model 2.mom"))!

let v1 = NSManagedObjectModelReference(model: modelV1, versionChecksum: modelV1.versionChecksum)
let v2 = NSManagedObjectModelReference(model: modelV2, versionChecksum: modelV2.versionChecksum)

let stage = NSCustomMigrationStage(migratingFrom: v1, to: v2)
stage.didMigrateHandler = { migrationManager, _ in
    // The handler receives the migration manager, not a context — the migrating
    // store is reached through its container
    guard let container = migrationManager.container else { return }
    let context = container.newBackgroundContext()
    try context.performAndWait {
        // Backfill the new typed attribute from the renamed legacy one (see recipe below)
        let users = try context.fetch(NSFetchRequest<NSManagedObject>(entityName: "User"))
        let parser = ISO8601DateFormatter()
        for user in users {
            let legacy = user.value(forKey: "createdAt_str") as? String
            user.setValue(legacy.flatMap(parser.date(from:)) ?? Date(), forKey: "createdAt")
        }
        try context.save()
    }
}

let manager = NSStagedMigrationManager([stage])
let description = container.persistentStoreDescriptions.first!
description.setOption(manager, forKey: NSPersistentStoreStagedMigrationManagerOptionKey)
```

#### Recipe: attribute type change (rename → add → backfill)

An attribute type change can NEVER be inferred and NEVER edited in place — Core Data has no way to reinterpret existing bytes (e.g. a `String` column as a `Date`). Always do this three-step recipe in a NEW model version:

1. **Rename** the old attribute (e.g. `createdAt` → `createdAt_str`, keep its original `String` type). Use a renaming identifier so Core Data maps the column, not drops it.
2. **Add** the new attribute with the target type (`createdAt: Date`), optional or with a default.
3. **Backfill** in code — in a `NSCustomMigrationStage.didMigrateHandler` or a guarded one-shot on first launch:

```swift
// Guarded one-shot fallback
func backfillCreatedAtOnce(_ context: NSManagedObjectContext) throws {
    let key = "didBackfillCreatedAt_v2"
    guard !UserDefaults.standard.bool(forKey: key) else { return }
    let parser = ISO8601DateFormatter()
    let users = try context.fetch(NSFetchRequest<NSManagedObject>(entityName: "User"))
    for user in users where user.value(forKey: "createdAt") == nil {
        let legacy = user.value(forKey: "createdAt_str") as? String
        user.setValue(legacy.flatMap(parser.date(from:)) ?? Date(), forKey: "createdAt")
    }
    try context.save()
    UserDefaults.standard.set(true, forKey: key)
}
```

The `UserDefaults` guard makes the backfill idempotent — without it, a relaunch re-runs the loop over already-migrated rows. Drop `createdAt_str` only in a LATER release, once every user has run the backfill.

#### Critical safety rules
- ALWAYS backup database before testing migration
- Test migration on COPY of production data
- Verify data integrity after migration (spot checks)
- Create rollback plan if migration fails

**Time cost** 30-60 minutes per migration + testing

---

### Pattern 2a: Async Context for Background Fetching

**PRINCIPLE** Core Data objects are thread-confined. Fetch on background thread, convert to lightweight representations for main thread.

#### ❌ WRONG (Thread-confinement violation)
```swift
let context = container.viewContext  // Main-queue context
DispatchQueue.global().async {
    let results = try! context.fetch(request)  // ❌ Off-queue access: no exception, no log

    DispatchQueue.main.async {
        self.objects = results
    }
}
```

This is silent by default — it compiles under Swift 5 and usually returns a row rather than crashing. Swift 6 rejects only the object-send part, because `DispatchQueue.main.async` closures are main-actor inferred; the off-queue context access itself stays unguarded. Add `-com.apple.CoreData.ConcurrencyDebug 1` to the scheme's launch arguments and that access traps immediately in `_PFAssertSafeMultiThreadedAccess_`.

#### ✅ CORRECT (Use private queue context for background work)
```swift
// Private-queue context, from the container
let backgroundContext = container.newBackgroundContext()

backgroundContext.perform {
    do {
        // Fetch on the context's own queue; only object IDs leave it
        let userIDs = try backgroundContext.fetch(userRequest).map(\.objectID)

        Task { @MainActor in
            // Re-materialize each object in the main-queue context
            self.objects = userIDs.map { self.viewContext.object(with: $0) }
        }
    } catch {
        print("Fetch error: \(error)")
    }
}
```

#### Why this works
- Background context fetches on its own private queue (safe)
- `NSManagedObjectID` is `Sendable`, so it can cross between contexts; a managed object can't
- The main-queue context turns each ID back into an object on the main thread (safe)
- No thread-confined objects crossing thread boundaries

**Time cost** 10 minutes to restructure

---

### Pattern 2b: Structured Concurrency (async/await with Core Data)

**PRINCIPLE** Use NSPersistentContainer or NSManagedObjectContext async methods for Swift Concurrency compatibility.

#### ✅ CORRECT (async APIs)
```swift
// The value-returning overload of `perform` is the async one
let users = try await viewContext.perform {
    try viewContext.fetch(userRequest)
}
// Executes fetch on correct thread, returns to caller

// On the main actor you are already on the view context's queue, so the
// synchronous fetch is safe here — there is no async `fetch` to await
let directUsers = try container.viewContext.fetch(userRequest)

// For background work: only object IDs leave the private queue
let backgroundIDs = try await backgroundContext.perform {
    try backgroundContext.fetch(userRequest).map(\.objectID)
}
// Re-materialize on the caller's context with viewContext.object(with:)
```

#### ❌ WRONG (Mixing Swift Concurrency with DispatchQueue)
```swift
Task {
    DispatchQueue.global().async {
        _ = try? context.fetch(request)  // ❌ Not the context's queue!
    }
}
```

**Time cost** 5 minutes to convert from DispatchQueue to async/await

---

### Pattern 3a: Relationship Prefetching (Prevent N+1)

**PRINCIPLE** Tell Core Data to fetch relationships eagerly instead of lazy-loading on access.

#### ❌ WRONG (N+1 query pattern)
```swift
let users = try context.fetch(userRequest)

for user in users {
    let postCount = user.posts?.count  // ❌ Triggers fetch for EACH user!
    // 1 fetch for users + N fetches for relationships = N+1 total
}
```

#### ✅ CORRECT (Prefetch relationships)
```swift
let request = NSFetchRequest<User>(entityName: "User")

// Tell Core Data to fetch the relationship eagerly (list each one the loop reads)
request.relationshipKeyPathsForPrefetching = ["posts"]
// Now the relationship is fetched in one query, not one per user

let users = try context.fetch(request)

for user in users {
    let postCount = user.posts?.count  // ✅ INSTANT: Already fetched
    // Total: 1 fetch for users + 1 fetch for all posts = 2 queries
}
```

#### Other optimization patterns
```swift
// Batch size: fetch in chunks for large result sets
request.fetchBatchSize = 100

// Faulting: default true returns faults (cheapest); false pre-populates every
// property up front — only worth it when the loop touches every field
request.returnsObjectsAsFaults = false
```

**Time cost** 2-5 minutes to add prefetching

---

### Pattern 3b: Fetch Batch Sizing

**PRINCIPLE** For large result sets, fetch in batches to manage memory.

#### Example: Scrolling through 100,000 users

```swift
let request = NSFetchRequest<User>(entityName: "User")
request.fetchBatchSize = 100  // Fetch 100 at a time

// Set sort descriptor for stable pagination
request.sortDescriptors = [NSSortDescriptor(key: "id", ascending: true)]

let results = try context.fetch(request)
// Memory footprint: ~100 users at a time, not all 100,000

for user in results {
    // Accessing user 0-99: in memory
    // Accessing user 100: batch refetch (user 100-199)
    // Auto-pagination, minimal memory usage
}
```

**Time cost** 3 minutes to tune batch size

---

### Pattern 4a: Core Data Features SwiftData Doesn't Have

**Scenario** You chose SwiftData, but need features it lacks.

#### SwiftData lacks
- Custom validation before save (`validateForInsert()`, `validateForUpdate()`)
- Batch insert and batch update (`NSBatchInsertRequest`, `NSBatchUpdateRequest`); it does have batch delete, `delete(model:where:)`
- Grouped and aggregate fetches (`propertiesToGroupBy`, `NSExpressionDescription`)
- Faulting control (`returnsObjectsAsFaults`)
- The public and shared CloudKit databases

SwiftData does have custom migration stages (`MigrationStage.custom`), prefetching (`relationshipKeyPathsForPrefetching`), delete rules, many-to-many relationships and `#Unique`. Neither framework runs raw SQL; for that, use GRDB or SQLiteData.

#### ✅ CORRECT (Hybrid approach when necessary)
```swift
// Keep SwiftData for simple entities
@Model final class Note {
    var id: String
    var title: String

    init(id: String, title: String) {
        self.id = id
        self.title = title
    }
}

// Drop to Core Data for complex operations
let backgroundContext = container.newBackgroundContext()

// Copy plain values out inside the block: managed objects can't leave their queue
let titles = try backgroundContext.performAndWait {
    let request = NSFetchRequest<NSManagedObject>(entityName: "Report")
    return try backgroundContext.fetch(request).compactMap { $0.value(forKey: "title") as? String }
}
```

**CRITICAL** Both stacks may open the same store, and the same entities, only if all of these hold:
- Both use the same store URL
- The Core Data description sets `NSPersistentHistoryTrackingKey` to `true`. SwiftData enables history itself; if Core Data doesn't, the store opens read-only
- Entity names, properties and relationships are identical in both schemas. A mismatch changes the version hashes, which can trigger a migration that deletes data
- The Swift class names differ (for example `CDTrip` for the `NSManagedObject` subclass and `Trip` for the `@Model`)

**Time cost** 30-60 minutes to create bridging layer

---

### Pattern 4b: Stay in SwiftData (Recommended for New Projects)

**Scenario** You're in SwiftData and wondering if you need Core Data.

#### SwiftData covers most of what a modern app needs
- Type-safe models (@Model)
- Reactive queries (@Query)
- CloudKit sync with the private database (built-in)
- Automatic migrations for simple changes, custom stages for the rest
- Background work through `@ModelActor`

#### When SwiftData is sufficient
- You don't need anything on Pattern 4a's "SwiftData lacks" list
- Private-database CloudKit sync, or none
- No legacy Core Data code to maintain

#### Decision: Drop to Core Data if
- ❌ You need something on Pattern 4a's "SwiftData lacks" list
- ❌ You already have a Core Data codebase and no reason to move it

**Time cost** 0 minutes (decision only)

---

### Pattern 5a: Safe Production Testing Before Migration

**PRINCIPLE** Never deploy a migration without testing against real data.

#### MANDATORY Pre-Deployment Checklist

```swift
// Step 1: Copy the production store
// Download the app's data container (Xcode 27: Device Hub → device → Apps panel)
// and keep its Library/Application Support directory: [Model].sqlite plus -wal and -shm

// Step 2: Create migration test
@MainActor @Test func productionDataMigrates() throws {
    // Copy the whole store directory, so the -wal/-shm siblings come along
    let testDir = tempDirectory.appendingPathComponent("store")
    try FileManager.default.copyItem(at: prodStoreDirectory, to: testDir)
    let testDB = testDir.appendingPathComponent("Model.sqlite")

    // Attempt migration: load it with the app's current model, as the app would
    let container = NSPersistentContainer(name: "Model")
    container.persistentStoreDescriptions = [NSPersistentStoreDescription(url: testDB)]
    var loadError: Error?
    container.loadPersistentStores { _, error in loadError = error }
    if let loadError { throw loadError }

    // Spot checks: verify specific records migrated correctly
    let request = NSFetchRequest<User>(entityName: "User")
    request.predicate = NSPredicate(format: "id == %@", "test-id-1")
    let user1 = try #require(try container.viewContext.fetch(request).first)

    // Check derived data is correct
    #expect(user1.name == "Expected Name")
    #expect(user1.createdAt != nil)

    // Check relationships
    #expect(user1.posts?.count == expectedPostCount)
}

// Step 3: Run test against real production data
// Pass ✓ before shipping
```

#### Safety rules
- ❌ NEVER test migrations with a simulator that starts from an empty store (the upgrade path never runs)
- ✅ ALWAYS test with copy of real production data
- ✅ ALWAYS verify spot checks (specific records)
- ✅ ALWAYS check relationships loaded correctly
- ✅ ALWAYS have rollback plan documented

**Time cost** 15-30 minutes to create migration test

---

### Pattern 5b: Pre-Deployment Verification Checklist

#### MANDATORY before shipping ANY Core Data change

- [ ] Did you create a new .xcdatamodel version? (Not just editing the existing one)
- [ ] Does the new version have a mapping model if needed?
- [ ] Did you test migration with real production data? (Not simulator)
- [ ] Did you verify 5+ specific records migrated correctly?
- [ ] Did you check relationships loaded?
- [ ] Did you test on real device (oldest supported)?
- [ ] Does app launch without crashing? (Fresh install)
- [ ] Does app launch with old data? (Migration path)
- [ ] Is rollback plan documented? (In case production fails)

#### If you answer NO to any item
- ❌ DO NOT SHIP
- Go back, fix the issue, re-test
- One "NO" = data loss risk

**Time cost** 5 minutes checklist

---

## Quick Reference Table

| Issue | Check | Fix |
|-------|-------|-----|
| "Incompatible store" crash | Is there >1 `.xcdatamodel` in the bundle? | Add a NEW model version; never edit the existing one in place |
| `NSCocoaErrorDomain 134100` | Is automatic migration off? | Turn on both automatic-migration options; add a model version |
| `134140` or `134110` at load | Is the change inferable, and does every new required attribute have a model default? | Add the model default, or migrate in stages (Pattern 1b) |
| Changed an attribute's type | Can it be inferred? (No — never) | Rename old → add new typed attribute → in-code backfill |
| Off-queue object access (silent unless `-com.apple.CoreData.ConcurrencyDebug 1`) | Is the fetch happening on the context's queue? | Use private queue context for background work |
| App became slow | Are relationships being prefetched? | Add relationshipKeyPathsForPrefetching |
| N+1 query performance | Check `-com.apple.CoreData.SQLDebug 1` logs | Add prefetching or convert to lightweight representation |
| Custom migration needed | Can the change be inferred? | Use NSStagedMigrationManager with an NSCustomMigrationStage |
| Migration test works, production fails | Did you test with real data? | Create migration test with production database copy |

---

## When You're Stuck After 30 Minutes

If you've spent >30 minutes and the Core Data issue persists:

#### STOP. You either
1. Skipped mandatory diagnostics (most common)
2. Misidentified the actual problem
3. Applied wrong pattern for your symptom
4. Haven't tested on real device/real data
5. Have edge case requiring a custom migration stage

#### MANDATORY checklist before claiming "skill didn't work"

- [ ] I ran all Mandatory First Steps diagnostics
- [ ] I identified the problem type (schema, concurrency, performance, bridging, testing)
- [ ] I checked Core Data SQL debug logs (`-com.apple.CoreData.SQLDebug 1`), and enabled `-com.apple.CoreData.ConcurrencyDebug 1` before blaming threads
- [ ] I tested on real device with real data (not simulator)
- [ ] I applied the FIRST matching pattern from Decision Tree
- [ ] I created a migration test if schema changed
- [ ] I verified at least 3 specific records migrated correctly
- [ ] I have a rollback plan documented

#### If ALL boxes are checked and still broken
- You need a custom migration stage (`NSCustomMigrationStage`), not covered by basic patterns
- Time cost: 60-90 minutes for complex migration
- Ask: "What data transformation is actually needed?" and implement it in the stage's handlers

#### Time cost transparency
- Pattern 1 (lightweight migration): 5-10 minutes
- Pattern 1 (heavy migration with custom policy): 60-90 minutes
- Pattern 2 (concurrency): 5-10 minutes
- Pattern 3 (prefetching): 2-5 minutes
- Pattern 4 (bridging): 30-60 minutes
- Pattern 5 (testing): 15-30 minutes

---

## Common Mistakes

❌ **Testing migration in simulator only**
- A reset simulator starts from an empty store, hiding schema mismatches
- Fix: ALWAYS test on real device or with production database copy

❌ **Assuming default values protect against data loss**
- A model default fills existing rows during migration, but with one constant for every row — it can't derive a per-row value
- Fix: Backfill per-row values via a staged migration or one-shot — see Pattern 1b

❌ **Accessing Core Data objects across threads without conversion**
- Objects are thread-confined, can't cross thread boundaries
- Fix: Convert to lightweight representations before passing to other threads

❌ **Not realizing relationship access = database query**
- `user.posts` triggers a fetch for EACH user (N+1)
- Fix: Use relationshipKeyPathsForPrefetching or extract IDs first

❌ **Sharing a store between SwiftData and Core Data without the coexistence rules**
- Apple supports two stacks on one store, but missing history tracking makes it read-only, and diverging schemas can trigger a migration that deletes data
- Fix: Follow the four rules in Pattern 4a, or keep separate stores

❌ **Deploying migrations without pre-deployment testing**
- Edge cases in production data cause crashes
- Fix: MANDATORY migration test with real production data

❌ **Rationalizing: "I'll just delete the data"**
- ❌ FORBIDDEN: Users won't appreciate losing their data
- Users uninstall and leave bad reviews
- Fix: Invest in safe migration testing

---

## Production Crisis Pressure: Defending Safe Migration Patterns

### The Problem

Under production crisis pressure, you'll face requests to:
- "Users are crashing - just delete the database and start fresh"
- "Migration is taking too long - skip the testing and ship it"
- "We can't wait 2 days for proper migration - hack it together"
- "Schema mismatch? Just force-create a new store"

These sound like pragmatic crisis responses. **But they cause data loss and permanent user trust damage.** Your job: defend using data safety principles and customer impact, not fear of pressure.

### Red Flags — PM/Manager Requests That Cause Data Loss

If you hear ANY of these during a production crisis, **STOP and reference this skill**:

- ❌ **"Delete the persistent store and start fresh"** – Users lose ALL their data permanently
- ❌ **"Force lightweight migration without testing"** – High risk of data corruption in production
- ❌ **"Skip migration and create new store"** – Abandons existing user data
- ❌ **"We'll fix data issues after launch"** – Impossible to recover lost/corrupted data
- ❌ **"Just ship it, we can handle support tickets"** – Data loss creates permanent user churn
- ❌ **"Test on simulator is enough"** – A simulator that was never given the old store starts empty, so the migration never runs

### How to Push Back Professionally

#### Step 1: Quantify the Customer Impact

```
"I want to resolve this crash ASAP, but let me show you what deleting the store means:

Current situation:
- 10,000 active users with data
- Average 50 items per user (500,000 total records)
- Users have 1 week to 2 years of accumulated data

If we delete the store:
- 10,000 users lose ALL their data on next app launch
- Uninstalls: Expect many of them to leave
- App Store reviews: Expect 1-star reviews citing data loss
- Recovery: Impossible - data is gone permanently

Safe alternative:
- Test migration on real device with production data copy (2-4 hours)
- Deploy migration that preserves user data"
```

#### Step 2: Demonstrate the Risk

Show the PM/manager what happens:
1. Copy production database from device backup
2. Run proposed "quick fix" (delete store)
3. Show: All user data gone permanently
4. Show alternative: Safe migration preserving data
5. Time comparison: 30 min hack vs. 2-4 hour safe migration

#### Reference
- A migration test against a copy of production data shows the crash before users see it
- A schema mismatch fails for every user whose store predates the change, on every launch

#### Step 3: Offer Compromise

```
"I can get us through this crisis while protecting user data:

#### Fast track (4 hours total)
1. Copy production database from TestFlight user (30 min)
2. Write and test migration on real device copy (2 hours)
3. Submit build with tested migration (30 min)
4. Monitor first 100 updates for crashes (1 hour)

#### Fallback if migration fails
- Have "delete store" build ready as Plan B
- Only deploy if migration shows 100% failure rate
- Communicate data loss to users proactively

This approach:
- Tries safe path first (protects user data)
- Has emergency fallback (if migration impossible)
- Honest timeline (4 hours vs. "just delete it" 30 min)"
```

#### Step 4: Document the Decision

If overruled (PM insists on deleting store):

```
Slack message to PM + team:

"Production crisis: Schema mismatch causing crashes for existing users.

PM decision: Delete persistent store to resolve immediately.

Impact assessment:
- 10,000 users lose ALL data permanently on next app launch
- App Store review damage: High risk of 1-star reviews
- Customer support: Expect high volume of data loss complaints
- Recovery: Impossible - deleted data cannot be recovered

Alternative proposed (4-hour safe migration) was declined due to urgency.

I'm flagging this decision proactively so we can:
1. Prepare support team for data loss complaints
2. Draft App Store response to expected negative reviews
3. Consider user communication about data loss before launch"
```

#### Why this works
- You're not questioning their judgment under pressure
- You're quantifying user impact (business consequences)
- You're offering a solution with honest timeline
- You're providing fallback option (not blocking progress)
- You're documenting the decision (protects you post-launch)

### Real-World Example: Production Crash (500K Active Users)

#### Scenario
- Production app crashing for 100% of users after update
- Error: `NSCocoaErrorDomain 134100` ("The managed object model version used to open the persistent store is incompatible with the one that was used to create the persistent store.")
- CTO says: "Delete the database and ship hotfix in 2 hours"
- 500,000 active users with average 6 months of data each

#### What to do

```swift
// ❌ WRONG - Deletes all user data (CTO's request)
let coordinator = NSPersistentStoreCoordinator(managedObjectModel: model)
let storeURL = URL(fileURLWithPath: "/path/to/App.sqlite")  // your store URL
// destroyPersistentStore leaves a usable empty store; deleting just the .sqlite
// file leaves the -wal/-shm behind and the next add fails (I/O error 522)
try? coordinator.destroyPersistentStore(at: storeURL, type: .sqlite, options: nil)
try! coordinator.addPersistentStore(ofType: NSSQLiteStoreType,
                                    configurationName: nil,
                                    at: storeURL,
                                    options: nil)

// ✅ CORRECT - Safe lightweight migration (4-hour timeline)
let options = [
    NSMigratePersistentStoresAutomaticallyOption: true,
    NSInferMappingModelAutomaticallyOption: true
]

do {
    try coordinator.addPersistentStore(ofType: NSSQLiteStoreType,
                                       configurationName: nil,
                                       at: storeURL,
                                       options: options)
    // Migration succeeded - user data preserved
} catch {
    // Migration failed — NOW consider deleting with user communication
    print("Migration error: \(error)")
}
```

#### In the meeting, show
1. Schema version mismatch causing crash
2. Lightweight migration can fix automatically
3. Testing on production database copy (2 hours)
4. Time comparison: 2 hours (safe) vs. immediate (data loss)

**Time estimate** 4 hours total (2 hours migration testing, 2 hours build/deploy)

#### Result
- Honest timeline manages expectations
- Safe migration preserves 500K users' data
- App Store reviews: No data loss complaints

#### Alternative if migration truly impossible
- Document why migration failed
- Communicate data loss to users proactively
- Provide export feature in next version

### When to Accept Data Loss (Even If You Disagree)

Sometimes data loss is the only option. Accept if:

- [ ] Migration is genuinely impossible (tried on production data copy)
- [ ] PM/CTO understand every affected user loses their data, and many may uninstall
- [ ] Team commits to user communication about data loss
- [ ] You've documented technical reasons migration failed

#### Document in Slack

```
"Production crisis: Migration failed on production data copy after 4-hour testing.

Technical details:
- Attempted lightweight migration: Failed with [error]
- Attempted heavy migration with mapping model: Failed with [error]
- Root cause: [specific schema incompatibility]

Data loss decision:
- No safe migration path exists
- PM approved delete persistent store approach
- Expected impact: 500K users lose their data; expect uninstalls and 1-star reviews

Mitigation plan:
- Add data export feature before next schema change
- Communicate data loss to users via in-app message
- Prepare support team for complaints
- Monitor uninstall rates post-launch"
```

This protects you and shows you exhausted safe options first.

---

## Real-World Impact

**Before** Core Data debugging 3-8 hours per issue
- Crashes in production (schema mismatch)
- Performance gradually degrades (N+1 queries)
- Thread errors in background operations
- Data corruption from unsafe migrations
- Customer trust damaged

**After** 30 minutes to 2 hours with systematic diagnosis
- Identify problem type with diagnostics (5 min)
- Apply correct pattern (5-10 min)
- Test on real device (varies)
- Deploy with confidence

**Key insight** Core Data has well-established patterns for every common issue. The problem is developers don't know which pattern applies to their symptom.

---

**Framework**: Core Data
**Complements**: SwiftData skill (understanding relationship to Core Data)
