
# SwiftData Custom Schema Migrations

## Overview

SwiftData schema migrations move your data safely when models change. **Core principle** SwiftData's `willMigrate` sees only OLD models, `didMigrate` sees only NEW models—you can never access both simultaneously. This limitation shapes all migration strategies.

## When Custom Migrations Are Required

### Lightweight Migrations (Automatic)

SwiftData can migrate automatically for:
- ✅ Adding new optional properties
- ✅ Adding new required properties with default values
- ✅ Removing properties
- ✅ Renaming properties (with `@Attribute(originalName:)`)
- ✅ Changing relationship delete rules
- ✅ Adding new models

### Custom Migrations (This Skill)

You need custom migrations for:
- ❌ Changing property types (`String` → `AttributedString`, `Int` → `String`)
- ❌ Making optional properties required without a declared default (must populate existing nulls)
- ❌ Complex relationship restructuring
- ❌ Data transformations (splitting/merging fields)
- ❌ Deduplication when adding unique constraints

## Example Prompts

These are real questions developers ask that this skill is designed to answer:

#### 1. "I need to change a property from String to AttributedString. How do I migrate existing data with relationships intact?"
→ The skill shows the two-stage migration pattern that works around the willMigrate/didMigrate limitation

#### 2. "My model has a one-to-many relationship with cascade delete. How do I preserve this during a type change migration?"
→ The skill explains relationship prefetching and maintaining inverse relationships across schema versions

#### 3. "I have a many-to-many relationship between Tags and Notes. The migration is failing with 'Expected only Arrays for Relationships'. What's wrong?"
→ Usually not the relationship itself: look for a property the new version added without a declared default, or a new-version model created in `willMigrate` (see Common Error Messages)

#### 4. "I need to rename a model but keep all its relationships intact."
→ `originalName:` exists only on `@Attribute` and `@Relationship`, so it renames properties, not the model. Keep the old class beside the new one in an intermediate version, then copy its rows and relationships across in `willMigrate` (the two-stage pattern)

#### 5. "My migration works in the simulator but crashes on a real device with existing data."
→ The skill emphasizes real-device testing and explains why simulator success doesn't guarantee production safety

#### 6. "Why do I have to copy ALL my models into each VersionedSchema, even ones that haven't changed?"
→ The skill explains SwiftData's design: each VersionedSchema is a complete snapshot, not a diff

#### 7. "I'm getting 'The model used to open the store is incompatible with the one used to create the store' error."
→ The skill provides debugging steps for schema version mismatches

#### 8. "How do I test my SwiftData migration before releasing to production?"
→ The skill covers migration testing workflow, real device testing requirements, and validation strategies

---

## The willMigrate/didMigrate Limitation

**CRITICAL** This is the architectural constraint that shapes all SwiftData migration patterns.

### What You Can Access

```swift
static let migrateV1toV2 = MigrationStage.custom(
    fromVersion: SchemaV1.self,
    toVersion: SchemaV2.self,
    willMigrate: { context in
        // ✅ CAN access: SchemaV1 models (old)
        let v1Notes = try context.fetch(FetchDescriptor<SchemaV1.Note>())

        // ❌ CANNOT access: SchemaV2 models
        // SchemaV2.Note doesn't exist yet
    },
    didMigrate: { context in
        // ✅ CAN access: SchemaV2 models (new)
        let v2Notes = try context.fetch(FetchDescriptor<SchemaV2.Note>())

        // ❌ CANNOT access: SchemaV1 models
        // iOS 26 crashes on the fetch. iOS 27 returns rows, but a property V2 dropped
        // reads nil (or crashes if it isn't optional), so its data is already lost
    }
)
```

### Why This Matters

You cannot directly transform data from old type to new type in a single migration stage. Example:

```swift
// ❌ IMPOSSIBLE - you can't do this in one stage
willMigrate: { context in
    let oldNotes = try context.fetch(FetchDescriptor<SchemaV1.Note>())
    for oldNote in oldNotes {
        let newNote = SchemaV2.Note()  // ❌ Doesn't exist yet!
        newNote.content = oldNote.contentAsAttributedString()
    }
}
```

**Solution** Use two-stage migration pattern (covered below).

---

## Core Patterns

### Pattern 1: Basic VersionedSchema Setup

Every distinct schema version must be defined as a `VersionedSchema`.

```swift
import SwiftData

enum NotesSchemaV1: VersionedSchema {
    static let versionIdentifier = Schema.Version(1, 0, 0)

    static var models: [any PersistentModel.Type] {
        [Note.self, Folder.self, Tag.self]  // ALL models, even if unchanged
    }

    @Model
    final class Note {
        @Attribute(.unique) var id: String
        var title: String
        var content: String  // Original type
        var createdAt: Date

        @Relationship(deleteRule: .nullify, inverse: \Folder.notes)
        var folder: Folder?

        @Relationship(deleteRule: .nullify, inverse: \Tag.notes)
        var tags: [Tag] = []

        init(id: String, title: String, content: String, createdAt: Date) {
            self.id = id
            self.title = title
            self.content = content
            self.createdAt = createdAt
        }
    }

    @Model
    final class Folder {
        @Attribute(.unique) var id: String
        var name: String

        @Relationship(deleteRule: .cascade)
        var notes: [Note] = []

        init(id: String, name: String) {
            self.id = id
            self.name = name
        }
    }

    @Model
    final class Tag {
        @Attribute(.unique) var id: String
        var name: String

        @Relationship(deleteRule: .nullify)
        var notes: [Note] = []

        init(id: String, name: String) {
            self.id = id
            self.name = name
        }
    }
}
```

#### Key patterns
- **Complete snapshot** All models included, even unchanged ones
- **Semantic versioning** Use Schema.Version(major, minor, patch)
- **Explicit init** SwiftData doesn't synthesize initializers
- **Inverse relationships** Specify `inverse:` on one side only; on both sides the build fails with "circular reference resolving attached macro 'Relationship'"

---

### Pattern 2: Two-Stage Migration for Type Changes

**Use when** Changing property type (String → AttributedString, Int → String, etc.)

#### Problem

We want to change `Note.content` from `String` to `AttributedString`, but we can't access both old and new types simultaneously.

**Before storing `AttributedString` directly**, read the format-stability caveat under Common Mistakes — its `Codable` shape varies with the content and the loaded attribute scopes. The two-stage *mechanics* below are identical whether the final column is `AttributedString` or a stable `Data` form.

#### Solution

Use an intermediate schema version (V1.1) that has BOTH properties.

```swift
// Stage 1: V1 → V1.1 (Add new property alongside old)
enum NotesSchemaV1_1: VersionedSchema {
    static let versionIdentifier = Schema.Version(1, 1, 0)

    static var models: [any PersistentModel.Type] {
        [Note.self, Folder.self, Tag.self]
    }

    @Model
    final class Note {
        @Attribute(.unique) var id: String
        var title: String

        // OLD property (to be deprecated)
        @Attribute(originalName: "content")
        var contentOld: String = ""

        // NEW property (target type)
        var contentNew: AttributedString?

        var createdAt: Date

        @Relationship(deleteRule: .nullify, inverse: \Folder.notes)
        var folder: Folder?

        @Relationship(deleteRule: .nullify, inverse: \Tag.notes)
        var tags: [Tag] = []

        init(id: String, title: String, contentOld: String, createdAt: Date) {
            self.id = id
            self.title = title
            self.contentOld = contentOld
            self.createdAt = createdAt
        }
    }

    // Folder and Tag unchanged (copy from V1)
    @Model final class Folder { /* same as V1 */ }
    @Model final class Tag { /* same as V1 */ }
}

// Stage 2: V1.1 → V2 (Transform data, remove old property)
enum NotesSchemaV2: VersionedSchema {
    static let versionIdentifier = Schema.Version(2, 0, 0)

    static var models: [any PersistentModel.Type] {
        [Note.self, Folder.self, Tag.self]
    }

    @Model
    final class Note {
        @Attribute(.unique) var id: String
        var title: String

        // Renamed from contentNew
        @Attribute(originalName: "contentNew")
        var content: AttributedString?

        var createdAt: Date

        @Relationship(deleteRule: .nullify, inverse: \Folder.notes)
        var folder: Folder?

        @Relationship(deleteRule: .nullify, inverse: \Tag.notes)
        var tags: [Tag] = []

        init(id: String, title: String, content: AttributedString?, createdAt: Date) {
            self.id = id
            self.title = title
            self.content = content
            self.createdAt = createdAt
        }
    }

    @Model final class Folder { /* same as V1 */ }
    @Model final class Tag { /* same as V1 */ }
}
```

#### Migration Plan

```swift
enum NotesMigrationPlan: SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] {
        [NotesSchemaV1.self, NotesSchemaV1_1.self, NotesSchemaV2.self]
    }

    static var stages: [MigrationStage] {
        [migrateV1toV1_1, migrateV1_1toV2]
    }

    // Stage 1: Lightweight migration (adds contentNew)
    static let migrateV1toV1_1 = MigrationStage.lightweight(
        fromVersion: NotesSchemaV1.self,
        toVersion: NotesSchemaV1_1.self
    )

    // Stage 2: Custom migration (transform String → AttributedString)
    static let migrateV1_1toV2 = MigrationStage.custom(
        fromVersion: NotesSchemaV1_1.self,
        toVersion: NotesSchemaV2.self,
        willMigrate: { context in
            // Transform data while we still have access to V1.1 models
            // Relationships carry over by themselves
            let notes = try context.fetch(FetchDescriptor<NotesSchemaV1_1.Note>())

            for note in notes {
                // Faithful plain-text preservation. Do NOT use AttributedString(markdown:)
                // unless bodies were authored as markdown — it reinterprets *, _, # as
                // formatting, and the try? would silently write nil over real content on a
                // parse failure. The plain initializer round-trips existing text verbatim.
                note.contentNew = AttributedString(note.contentOld)
            }

            try context.save()
        },
        didMigrate: nil
    )
}
```

#### Apply Migration Plan

```swift
@main
struct NotesApp: App {
    // Keep the error: a fatalError here crashes on every launch for any user
    // whose store fails to migrate, with no way out
    let container = Result {
        try ModelContainer(
            for: Schema(versionedSchema: NotesSchemaV2.self),
            migrationPlan: NotesMigrationPlan.self
        )
    }

    var body: some Scene {
        WindowGroup {
            switch container {
            case .success(let container):
                ContentView()
                    .modelContainer(container)
            case .failure(let error):
                // Report the error and offer retry or support; don't delete the store
                ContentUnavailableView(
                    "Can't Open Your Notes",
                    systemImage: "exclamationmark.triangle",
                    description: Text(error.localizedDescription)
                )
            }
        }
    }
}
```

---

### Pattern 3: Many-to-Many Relationship Migration

**Use when** You have many-to-many relationships (Tags ↔ Notes)

#### Critical Requirements

1. **At most one explicit inverse** SwiftData discovers most inverses itself; when you state one, put `inverse:` on a single side
2. **Arrays on both sides** `[Tag]`, or `[Tag]?` with CloudKit sync, which requires optional relationships

```swift
enum SchemaV1: VersionedSchema {
    static let versionIdentifier = Schema.Version(1, 0, 0)
    static var models: [any PersistentModel.Type] {
        [Note.self, Tag.self]
    }

    @Model
    final class Note {
        @Attribute(.unique) var id: String
        var title: String

        // Many-to-many: inverse stated on this side only
        @Relationship(deleteRule: .nullify, inverse: \Tag.notes)
        var tags: [Tag] = []  // ✅ Array with default value

        init(id: String, title: String) {
            self.id = id
            self.title = title
        }
    }

    @Model
    final class Tag {
        @Attribute(.unique) var id: String
        var name: String

        var notes: [Note] = []  // ✅ Array with default value, no inverse:

        init(id: String, name: String) {
            self.id = id
            self.name = name
        }
    }
}
```

#### Adding Junction Table Metadata

If you need additional fields on the relationship (e.g., "when was this tag added?"), use an explicit junction model:

```swift
@Model
final class NoteTag {
    @Attribute(.unique) var id: String
    var addedAt: Date  // Metadata on relationship

    // No cascade on the junction's own sides: removing one tag from one note
    // would delete that note and that tag, and their cascades would take the rest
    @Relationship(inverse: \Note.noteTags)
    var note: Note?

    @Relationship(inverse: \Tag.noteTags)
    var tag: Tag?

    init(id: String, note: Note, tag: Tag, addedAt: Date) {
        self.id = id
        self.note = note
        self.tag = tag
        self.addedAt = addedAt
    }
}

@Model
final class Note {
    @Attribute(.unique) var id: String
    var title: String

    @Relationship(deleteRule: .cascade)
    var noteTags: [NoteTag] = []  // One-to-many to junction

    var tags: [Tag] {
        noteTags.compactMap { $0.tag }
    }

    init(id: String, title: String) {
        self.id = id
        self.title = title
    }
}

@Model
final class Tag {
    @Attribute(.unique) var id: String
    var name: String

    @Relationship(deleteRule: .cascade)
    var noteTags: [NoteTag] = []  // One-to-many to junction

    var notes: [Note] {
        noteTags.compactMap { $0.note }
    }

    init(id: String, name: String) {
        self.id = id
        self.name = name
    }
}
```

---

### Pattern 4: Relationship Prefetching During Migration

**Use when** The stage reads relationships for every row. Relationships migrate without it, so don't prefetch ones the stage never reads

```swift
static let migrateV1toV2 = MigrationStage.custom(
    fromVersion: SchemaV1.self,
    toVersion: SchemaV2.self,
    willMigrate: { context in
        var fetchDesc = FetchDescriptor<SchemaV1.Note>()

        // Prefetch relationships
        fetchDesc.relationshipKeyPathsForPrefetching = [\.folder, \.tags]

        // Only fetch properties you need
        fetchDesc.propertiesToFetch = [\.title, \.content]

        let notes = try context.fetch(fetchDesc)

        for note in notes {
            let folderName = note.folder?.name  // In memory on iOS 27; still a query on 26
            let tagCount = note.tags.count
        }

        try context.save()
    },
    didMigrate: nil
)
```

#### Performance Impact

On iOS 27.3, prefetching both takes 7 SELECTs however many notes there are; without it, 4N + 2 when each note has its own folder and tags.

On iOS 26.5 it can cost more than it saves:
- To-one (`\.folder`): don't prefetch. It only adds queries (50 notes with their own folders: 151 without, 202 with)
- One-to-many (an album's tracks): prefetching helps (100 albums in an ordinary fetch: 201 without, 102 with)
- Many-to-many (`\.tags`): prefetch only when many rows share the same objects (40 notes sharing 4 tags: 41 without, 7 with; 50 notes with 2 tags each of their own: 51 without, 103 with)

---

### Pattern 5: Renaming Properties

**Use when** You want to rename a property without data loss

```swift
enum SchemaV1: VersionedSchema {
    static let versionIdentifier = Schema.Version(1, 0, 0)
    static var models: [any PersistentModel.Type] {
        [Note.self]
    }

    @Model
    final class Note {
        @Attribute(.unique) var id: String
        var title: String  // Original name

        init(id: String, title: String) {
            self.id = id
            self.title = title
        }
    }
}

enum SchemaV2: VersionedSchema {
    static let versionIdentifier = Schema.Version(2, 0, 0)
    static var models: [any PersistentModel.Type] {
        [Note.self]
    }

    @Model
    final class Note {
        @Attribute(.unique) var id: String

        // Renamed from "title" to "heading"
        @Attribute(originalName: "title")
        var heading: String

        init(id: String, heading: String) {
            self.id = id
            self.heading = heading
        }
    }
}

// Migration plan (lightweight migration)
enum MigrationPlan: SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] {
        [SchemaV1.self, SchemaV2.self]
    }

    static var stages: [MigrationStage] {
        [migrateV1toV2]
    }

    static let migrateV1toV2 = MigrationStage.lightweight(
        fromVersion: SchemaV1.self,
        toVersion: SchemaV2.self
    )
}
```

**Why this works** SwiftData sees `originalName` and preserves data during lightweight migration.

---

### Pattern 6: Deduplication for Unique Constraints

**Use when** Adding `@Attribute(.unique)` to a field that has duplicates

```swift
enum SchemaV1: VersionedSchema {
    static let versionIdentifier = Schema.Version(1, 0, 0)
    static var models: [any PersistentModel.Type] {
        [Trip.self]
    }

    @Model
    final class Trip {
        @Attribute(.unique) var id: String
        var name: String  // ❌ Not unique, has duplicates

        init(id: String, name: String) {
            self.id = id
            self.name = name
        }
    }
}

enum SchemaV2: VersionedSchema {
    static let versionIdentifier = Schema.Version(2, 0, 0)
    static var models: [any PersistentModel.Type] {
        [Trip.self]
    }

    @Model
    final class Trip {
        @Attribute(.unique) var id: String
        @Attribute(.unique) var name: String  // ✅ Now unique

        init(id: String, name: String) {
            self.id = id
            self.name = name
        }
    }
}

enum TripMigrationPlan: SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] {
        [SchemaV1.self, SchemaV2.self]
    }

    static var stages: [MigrationStage] {
        [migrateV1toV2]
    }

    static let migrateV1toV2 = MigrationStage.custom(
        fromVersion: SchemaV1.self,
        toVersion: SchemaV2.self,
        willMigrate: { context in
            // Deduplicate before adding unique constraint
            let trips = try context.fetch(FetchDescriptor<SchemaV1.Trip>())

            var seenNames = Set<String>()
            for trip in trips {
                if seenNames.contains(trip.name) {
                    // Duplicate - delete or rename
                    context.delete(trip)
                } else {
                    seenNames.insert(trip.name)
                }
            }

            try context.save()
        },
        didMigrate: nil
    )
}
```

---

## Testing Migrations

### Mandatory Testing Checklist

- [ ] Test fresh install (creates the latest schema directly; no migration runs)
- [ ] Test upgrade from each previous version (this is what runs the migration stages)
- [ ] Test on REAL device (not just simulator)
- [ ] Verify relationship integrity after migration
- [ ] Check for data loss (count records before/after)
- [ ] Test with production-sized dataset

### Why a Clean Install Is Insufficient

A migration runs only when the app opens a store written by an older schema. Rebuilding and reinstalling over the app keeps that store, on Simulator and device alike. Deleting the app, erasing the simulator or using an in-memory store removes it, so the new build creates a fresh store.

```swift
// ❌ WRONG - delete the app (or erase the simulator), then run v2
// Fresh store → migration code never runs!

// ✅ CORRECT - upgrade over an existing install, last of all on a real device
// 1. Install v1 build on device
// 2. Create sample data
// 3. Install v2 build (with migration)
// 4. Verify data preserved
```

### Testing Workflow

**Before deploying any migration to production:**

#### 1. Create Test Data Sets

Prepare test data representing pre-migration state:
- **Minimal dataset** - 10-20 records with all relationship types
- **Realistic dataset** - 1,000+ records matching production scale
- **Edge cases** - Empty relationships, max relationship counts, optional fields

#### 2. Test in Simulator

Write the test data with the V1 schema, release that container, then open the same store file with V2 and the plan, as in Migration Test Pattern below.

Verify:
- All relationships preserved
- No data loss (count records before/after)
- New fields populated correctly
- Performance acceptable with realistic dataset size

#### 3. Test on Real Device

**CRITICAL** - Simulator success does not guarantee production safety.

```bash
# Workflow:
1. Install v1 build on real device
2. Create 100+ records with relationships
3. Verify data exists
4. Install v2 build (over existing app, don't delete)
5. Launch app
6. Verify:
   - App launches without crash
   - All 100+ records still exist
   - Relationships intact
   - New fields populated
```

#### 4. Validate with Production Data (If Possible)

If you have access to production data:
- Copy production database to development environment
- Run migration against copy
- Verify no data corruption
- Check performance with production-sized dataset

See `skills/swiftdata-migration-diag.md` for debugging tools if migration fails.

### Migration Test Pattern

Both containers must use the same file on disk. An in-memory store is empty when V2 opens it, so nothing migrates.

```swift
import Foundation
import SwiftData
import Testing

@MainActor
@Test func testMigrationFromV1ToV2() throws {
    let directory = URL.temporaryDirectory.appending(path: UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let storeURL = directory.appending(path: "Migration.store")

    // 1. Create V1 data
    do {
        let v1Schema = Schema(versionedSchema: SchemaV1.self)
        let v1Container = try ModelContainer(
            for: v1Schema,
            configurations: ModelConfiguration(schema: v1Schema, url: storeURL)
        )
        v1Container.mainContext.insert(SchemaV1.Note(id: "1", title: "Test", content: "Original"))
        try v1Container.mainContext.save()
    }

    // 2. Run migration to V2
    let v2Schema = Schema(versionedSchema: SchemaV2.self)
    let v2Container = try ModelContainer(
        for: v2Schema,
        migrationPlan: MigrationPlan.self,
        configurations: ModelConfiguration(schema: v2Schema, url: storeURL)
    )

    // 3. Verify data migrated
    let v2Context = v2Container.mainContext
    let notes = try v2Context.fetch(FetchDescriptor<SchemaV2.Note>())

    #expect(notes.count == 1)
    #expect(notes.first?.content != nil)  // String → AttributedString
}
```

---

## Decision Tree: Lightweight vs Custom Migration

```
What change are you making?
├─ Adding optional property → Lightweight ✓
├─ Adding required property with default → Lightweight ✓
├─ Renaming property (with originalName) → Lightweight ✓
├─ Removing property → Lightweight ✓
├─ Changing relationship delete rule → Lightweight ✓
├─ Adding new model → Lightweight ✓
├─ Changing property type → Custom (two-stage) ✗
├─ Making optional → required, no declared default → Custom (populate nulls first) ✗
├─ Adding unique constraint (duplicates exist) → Custom (deduplicate first) ✗
└─ Complex relationship restructure → Custom ✗
```

---

## Common Mistakes

### ❌ Forgetting to include ALL models in VersionedSchema

```swift
enum SchemaV1: VersionedSchema {
    static let versionIdentifier = Schema.Version(1, 0, 0)
    static var models: [any PersistentModel.Type] {
        [Note.self]  // ❌ WRONG: Missing Folder and Tag
    }
}

// ✅ CORRECT: Include ALL models
enum SchemaV1: VersionedSchema {
    static let versionIdentifier = Schema.Version(1, 0, 0)
    static var models: [any PersistentModel.Type] {
        [Note.self, Folder.self, Tag.self]  // ✅ Even if unchanged
    }
}
```

**Why** Each VersionedSchema is a complete snapshot of the data model, not a diff. Leave a model out of the new version and, unless a listed model has a relationship to it, migration drops its table and every row in it. Nothing is thrown; the only sign is a console line, "Persistent History … has to be truncated due to the following entities being removed".

---

### ❌ Trying to access old models in didMigrate

```swift
static let migrate = MigrationStage.custom(
    fromVersion: SchemaV1.self,
    toVersion: SchemaV2.self,
    willMigrate: nil,
    didMigrate: { context in
        // ❌ Crashes on iOS 26. iOS 27 returns rows without the data V2 dropped
        let oldNotes = try context.fetch(FetchDescriptor<SchemaV1.Note>())
    }
)

// ✅ CORRECT: Use willMigrate for old models
static let migrate = MigrationStage.custom(
    fromVersion: SchemaV1.self,
    toVersion: SchemaV2.self,
    willMigrate: { context in
        // ✅ SchemaV1.Note exists here
        let oldNotes = try context.fetch(FetchDescriptor<SchemaV1.Note>())
    },
    didMigrate: nil
)
```

---

### ❌ Not testing on real device with real data

```swift
// ❌ WRONG: Testing v2 only on a clean install
// No v1 store to open → migration never actually runs!

// ✅ CORRECT: Test migration path
// 1. Install v1 on real device
// 2. Create data (100+ records)
// 3. Install v2 with migration
// 4. Verify data preserved
```

---

### ❌ Stating the inverse on both sides

```swift
// ❌ WRONG: circular reference resolving attached macro 'Relationship'
// Note: @Relationship(inverse: \Tag.notes) var tags: [Tag] = []
// Tag:  @Relationship(inverse: \Note.tags) var notes: [Note] = []

// ✅ CORRECT: Inverse on one side
@Model
final class Note {
    @Relationship(deleteRule: .nullify, inverse: \Tag.notes)
    var tags: [Tag] = []

    init() {}
}

@Model
final class Tag {
    var notes: [Note] = []

    init() {}
}
```

---

### ❌ Assuming simulator success = production success

A simulator store holds the small, tidy data you made. Users' stores hold thousands of records, nils and duplicates, written by every version you shipped.

**Impact** Migration failures that only real data triggers, found after users update.

**Fix** ALWAYS upgrade a realistic store on a real device before shipping.

---

### ❌ Fetching ALL records in `willMigrate` on a large store

```swift
// ❌ WRONG: loads every record into memory at once
willMigrate: { context in
    let notes = try context.fetch(FetchDescriptor<SchemaV1_1.Note>())  // 100k rows → OOM
    for note in notes { note.contentNew = AttributedString(note.contentOld) }
    try context.save()
}
```

A custom stage runs at app launch on the user's device. An unbounded `fetch` of a production-sized store can exhaust memory and crash *mid-migration*. The next launch attempts the same migration, so the app can crash on every launch.

Changes `willMigrate` saved before failing are kept, so its code must be safe to run twice. A failure in `didMigrate` is **not** retried: the store is already at the new version, and the next launch opens it without running `didMigrate` again. Do essential work in `willMigrate`, or check for unfinished rows after the container opens.

```swift
// ✅ CORRECT: page through in batches, save per batch
willMigrate: { context in
    let total = try context.fetchCount(FetchDescriptor<SchemaV1_1.Note>())
    let batchSize = 500
    var offset = 0
    while offset < total {
        // Offsets need a fixed order, on a property the loop doesn't change
        var desc = FetchDescriptor<SchemaV1_1.Note>(sortBy: [SortDescriptor(\.id)])
        desc.fetchLimit = batchSize
        desc.fetchOffset = offset
        let batch = try context.fetch(desc)
        for note in batch { note.contentNew = AttributedString(note.contentOld) }
        try context.save()           // flush this page before fetching the next
        offset += batchSize
    }
}
```

**Why** Users who already updated can't roll back to the previous version, so a migration that fails in production locks them out of their data until you ship a fix.

---

### ❌ Persisting `AttributedString` directly without a format-stability plan

SwiftData *can* store an `AttributedString` (it's `Codable`), but you don't control its encoding. The shape varies with the content: a plain string when there are no attributes, an array of runs, or a keyed table of attributes once there are more than ten runs. Attributes outside the scopes the process has loaded are dropped silently, both encoding and decoding, and one known attribute whose value fails to decode fails the **entire** value.

**Lower-risk alternative** Persist a format you control as `Data` (archived `NSAttributedString`, or RTF/RTFD) and expose `AttributedString` through a `@Transient` computed property:

```swift
@Model final class Note {
    var bodyData: Data = Data()          // stable, self-controlled format
    @Transient var body: AttributedString {
        get { Self.decode(bodyData) }    // decode/encode: your own static functions
        set { bodyData = Self.encode(newValue) }
    }

    init(body: AttributedString) { bodyData = Self.encode(body) }
}
```

If you do store `AttributedString` directly, at minimum ship a **round-trip unit test and a fixture-decode test** so a future OS change can't silently break decoding of existing user content.

---

## Debugging Failed Migrations

### Enable Core Data SQL Debug

```bash
# In Xcode scheme, add argument:
-com.apple.CoreData.SQLDebug 1
```

**Output** SwiftData stores through Core Data, so this logs the SQL run during migration, for example

```
CoreData: sql: ALTER TABLE ZNOTE ADD COLUMN ZCONTENT VARCHAR
```

### Common Error Messages

| Error | Likely Cause | Fix |
|-------|--------------|-----|
| 134110 "missing attribute values on mandatory destination attribute" | New non-optional property whose default is only in `init`, or an optional made required while rows hold `nil` | Declare the default on the property, or make it optional |
| "Failed to cast model" | `willMigrate` saves a new-version model, or on iOS 26 a fetch of the wrong version's type | Create new-version models only in `didMigrate`; if they need old data, use two stages (Pattern 2) |
| "Expected only Arrays for Relationships - `<type>`" | Reported on the Apple Developer Forums for both causes above; neither gave this text on iOS 26.5 or 27.3 | Check both |
| `SwiftDataError.unknownSchema`, or 134504 "unknown … model version" | A version missing from `schemas`, or a missing stage | List every shipped version, with a stage for each step |
| "The model used to open the store is incompatible" | Schema version mismatch | Verify migration plan schemas array |
| "CoreData could not fulfill a fault for ..." | A held object's row was deleted | Drop references to deleted objects and re-fetch |
| A model's rows are all gone, no error | Model missing from the new version's `models` | Include ALL models |

---

## Quick Reference

### Basic Migration Setup

```swift
// 1. Define versioned schemas
enum SchemaV1: VersionedSchema { /* models */ }
enum SchemaV2: VersionedSchema { /* models */ }

// 2. Create migration plan
enum MigrationPlan: SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] {
        [SchemaV1.self, SchemaV2.self]
    }

    static var stages: [MigrationStage] {
        [migrateV1toV2]
    }

    static let migrateV1toV2 = MigrationStage.lightweight(
        fromVersion: SchemaV1.self,
        toVersion: SchemaV2.self
    )
}

// 3. Apply to container
let schema = Schema(versionedSchema: SchemaV2.self)
let container = try ModelContainer(
    for: schema,
    migrationPlan: MigrationPlan.self
)
```

---

## Resources

**WWDC**: 2025-291, 2023-10195

**Docs**: /swiftdata

**Skills**: axiom-data (skills/swiftdata.md), axiom-data (skills/swiftdata-migration-diag.md), axiom-data (skills/database-migration.md)

---

**Framework** SwiftData (Apple)
**Swift** 5.9+
