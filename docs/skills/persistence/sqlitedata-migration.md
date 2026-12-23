---
name: sqlitedata-migration
description: Migration guide from SwiftData to SQLiteData — decision guide, pattern equivalents, CloudKit sharing, performance
---

# SQLiteData Migration

Complete migration guide from Apple's SwiftData to Point-Free's SQLiteData, covering when to migrate, pattern equivalents, and gradual migration strategies.

## Overview

Guide for migrating from SwiftData to SQLiteData, including decision framework, code pattern conversions, CloudKit sharing (SwiftData can't), and performance considerations.

## When to Migrate

### Migrate to SQLiteData When
- ✅ Need CloudKit record sharing (SwiftData only syncs, no sharing)
- ✅ Have a large dataset, and profiling shows SwiftData is the bottleneck
- ✅ Want value types (structs) over reference types (classes)
- ✅ Need more control over SQL queries
- ✅ Prefer explicit over magic behavior

### Stay with SwiftData When
- Simple CRUD with native Apple integration
- Already working well with @Model classes
- Don't need CloudKit record sharing
- Team prefers Apple-native solutions

## Pattern Equivalents

### Model Definition

**SwiftData**
```swift
@Model
class Task {
    var id: UUID
    var title: String
    var isComplete: Bool

    init(title: String) {
        self.id = UUID()
        self.title = title
        self.isComplete = false
    }
}
```

**SQLiteData**
```swift
@Table
struct Task: Identifiable, Sendable {
    var id: UUID
    var title: String
    var isComplete: Bool
}
```

### Queries

**SwiftData**
```swift
@Query(filter: #Predicate { !$0.isComplete })
var incompleteTasks: [Task]
```

**SQLiteData**
```swift
@FetchAll(Task.where { !$0.isComplete })
var incompleteTasks: [Task]
```

### Relationships

**SwiftData**
```swift
@Model
class Task {
    @Relationship(deleteRule: .cascade)
    var subtasks: [Subtask]
}
```

**SQLiteData**
```swift
@Table
struct Task: Identifiable, Sendable {
    var id: UUID
    // Relationships via foreign keys
}

@Table
struct Subtask: Identifiable, Sendable {
    var id: UUID
    var taskId: UUID  // Foreign key
}
```

## Migration Strategy

### Gradual Migration
1. Add SQLiteData alongside SwiftData
2. Migrate one model at a time
3. Keep both running during transition
4. Remove SwiftData when complete

### Data Migration
```swift
func migrateToSQLiteData() async throws {
    // Fetch from SwiftData
    let tasks = try modelContext.fetch(FetchDescriptor<Task>())

    // Write to SQLiteData
    try await database.write { db in
        for task in tasks {
            try SQLiteTask.insert {
                SQLiteTask(
                    id: task.id,
                    title: task.title,
                    isComplete: task.isComplete
                )
            }.execute(db)
        }
    }
}
```

## CloudKit Sharing

**SwiftData limitation**: Can only sync, cannot share records

**SQLiteData**: shares a record with `syncEngine.share(record:configure:)` and presents the system sharing sheet with `CloudSharingView`. Core Data can also share (`NSPersistentCloudKitContainer.share(_:to:)`); otherwise you drive `CKSyncEngine` and `CKShare` yourself.

## Performance Comparison

SwiftData runs its queries through Core Data, while SQLiteData runs SQL directly and decodes rows into structs. The SQLiteData README benchmarks its fetches close to SQLite's C API, but it doesn't measure SwiftData. Time your own inserts and queries in both before you migrate for speed.

## Related Resources

- [sqlitedata](/skills/persistence/sqlitedata) – SQLiteData patterns
- [swiftdata](/skills/persistence/swiftdata) – SwiftData patterns
- [database-migration](/skills/persistence/database-migration) – Safe schema evolution
