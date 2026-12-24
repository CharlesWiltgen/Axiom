
# SwiftData Migration Diagnostics

## Overview

SwiftData migration failures manifest as production crashes, data loss, corrupted relationships, or simulator-only success. **Core principle** Suspect missing models in VersionedSchema, new properties without a declared default, or untested migration paths before suspecting SwiftData.

## Red Flags — Suspect SwiftData Migration Issue

If you see ANY of these, suspect a migration configuration problem:

- App crashes on launch after schema change
- "Expected only Arrays for Relationships" error
- "The model used to open the store is incompatible with the one used to create the store"
- "CoreData could not fulfill a fault for ..."
- Migration works in simulator but crashes on real device
- Data exists before migration, gone after
- Relationships broken after migration (nil where they shouldn't be)
- ❌ **FORBIDDEN** "SwiftData migrations are broken, we should use Core Data"
  - Check configuration first: schema mismatches and relationship errors usually start there
  - Do not rationalize away the issue—diagnose it

**Critical distinction** A migration runs only when the app opens a store written by an older schema. Rebuilding keeps that store, on Simulator and device alike; deleting the app, erasing the simulator or using an in-memory store removes it, so the new build creates a fresh store and the migration never runs. **MANDATORY: Before shipping, install the shipped version, create data, then install the new build over it, on a real device with realistic data.**

## Mandatory First Steps

**ALWAYS run these FIRST** (before changing code):

```swift
// 1. Identify the crash/issue type
// Screenshot the crash message and note:
//   - 134110 "missing attribute values" = new property without a declared default
//   - "Failed to cast model" = a stage used the wrong version's models
//   - "Expected only Arrays" = check both of the above
//   - unknownSchema or 134504 = a version or stage is missing from the plan
//   - "incompatible model" = schema version mismatch
//   - "could not fulfill a fault" = a held object's row was deleted
//   - Simulator works, device crashes = untested migration path
// Record: "Error type: [exact message]"

// 2. Check schema version configuration
// In your migration plan:
enum MigrationPlan: SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] {
        // ✅ VERIFY: All versions in order?
        // ✅ VERIFY: Latest version matches container?
        [SchemaV1.self, SchemaV2.self, SchemaV3.self]
    }

    static var stages: [MigrationStage] {
        // ✅ VERIFY: Migration stages match schema transitions?
        [migrateV1toV2, migrateV2toV3]
    }
}

// In your app:
let schema = Schema(versionedSchema: SchemaV3.self)  // ✅ VERIFY: Matches latest in plan?
let container = try ModelContainer(
    for: schema,
    migrationPlan: MigrationPlan.self  // ✅ VERIFY: Plan is registered?
)
// Record: "Schema version: latest is [version]"

// 3. Check all models included in VersionedSchema
enum SchemaV3: VersionedSchema {
    static var versionIdentifier: Schema.Version { Schema.Version(3, 0, 0) }

    static var models: [any PersistentModel.Type] {
        // ✅ VERIFY: Are ALL models listed? (even unchanged ones)
        [Note.self, Folder.self, Tag.self]
    }
}
// Record: "Missing models? Yes/no"

// 4. Check new properties and relationship inverses
@Model
final class Note {
    var id: String
    var summary: String = ""  // ✅ VERIFY: new non-optional property has a default HERE, not only in init?

    @Relationship(deleteRule: .nullify, inverse: \Folder.notes)  // ✅ VERIFY: inverse on ONE side only?
    var folder: Folder?

    @Relationship(deleteRule: .nullify, inverse: \Tag.notes)
    var tags: [Tag] = []

    init(id: String) { self.id = id }
}
// Record: "Defaults declared? Inverse keypaths point at the right property? Yes/no"

// 5. Enable SQL logging (SwiftData stores through Core Data)
// In Xcode scheme, add argument:
// -com.apple.CoreData.SQLDebug 1
// Run and check Console for SQL queries
// Record: "Debug log shows: [what you see]"
```

#### What this tells you

- **134110 "missing attribute values on mandatory destination attribute"** → Pattern 1a
- **"Failed to cast model"** → Pattern 3a
- **`SwiftDataError.unknownSchema` or 134504** → Pattern 2a
- **"Expected only Arrays for Relationships"** → Proceed to Pattern 3 if `willMigrate` creates new-version models, otherwise Pattern 1 (declared defaults, one-sided inverse)
- **"incompatible model"** → Proceed to Pattern 2 (schema version mismatch)
- **Missing models in VersionedSchema** → List every model in each version's `models` (step 3 above)
- **Simulator works, device crashes** → Proceed to Pattern 4 (migration testing)
- **Data lost after migration** → Proceed to Pattern 3 (willMigrate/didMigrate misuse)

#### MANDATORY INTERPRETATION

Before changing ANY code, identify ONE of these:

1. If the console shows 134110 → Missing declared default on the attribute it names. If "Failed to cast model" → A stage used the wrong version's models. If "Expected only Arrays" → Check both
2. If error mentions "incompatible" AND schema versions don't match → Version mismatch
3. If models are missing from VersionedSchema → Incomplete schema snapshot
4. If simulator succeeds but device fails → Untested migration path
5. If data exists before but not after → willMigrate/didMigrate limitation violated

#### If diagnostics are contradictory or unclear

- STOP. Do NOT proceed to patterns yet
- Add `-com.apple.CoreData.SQLDebug 1` and examine SQL output
- Check file system: does .sqlite file exist? What size?
- Establish baseline: what's actually happening vs. what you assumed

---

## Verifying Migration Completed Successfully

**Use this section when migration appears to complete without errors, but you want to verify data integrity.**

### Quick Verification Checklist

After migration runs without crashing:

```swift
// 1. Verify record count matches pre-migration
let context = container.mainContext
let postMigrationCount = try context.fetch(FetchDescriptor<Note>()).count
print("Post-migration count: \(postMigrationCount)")
// Compare to pre-migration count

// 2. Spot-check specific records
let sampleNote = try context.fetch(
    FetchDescriptor<Note>(predicate: #Predicate { $0.id == "known-test-id" })
).first
print("Sample note title: \(sampleNote?.title ?? "MISSING")")

// 3. Verify relationships intact
if let note = sampleNote {
    print("Folder relationship: \(note.folder != nil ? "✓" : "✗")")
    print("Tags count: \(note.tags.count)")

    // Verify inverse relationships
    if let folder = note.folder {
        let folderHasNote = folder.notes.contains { $0.id == note.id }
        print("Inverse relationship: \(folderHasNote ? "✓" : "✗")")
    }
}

// 4. Check for notes that lost their folder
let folderlessNotes = try context.fetch(
    FetchDescriptor<Note>(predicate: #Predicate { $0.folder == nil })
)
print("Notes without a folder (compare to pre-migration): \(folderlessNotes.count)")
```

### What Successful Migration Looks Like

**Console Output:**
```
Post-migration count: 1523  // Matches pre-migration
Sample note title: Test Note  // Not "MISSING"
Folder relationship: ✓
Tags count: 3
Inverse relationship: ✓
Notes without a folder (compare to pre-migration): 12  // Matches pre-migration
```

**If you see:**
- Record count differs → Data loss (check willMigrate logic)
- "MISSING" records → Schema mismatch or fetch error
- Relationships nil → Renamed relationship without `originalName:`, or wrong inverse key path
- More folderless notes than before → Folders deleted (`.nullify` clears the link) or the relationship was not carried over

See patterns below for specific fixes.

---

## Decision Tree

```
SwiftData migration problem suspected?
├─ Error: 134110, "Failed to cast model" or "Expected only Arrays for Relationships"?
│  └─ YES → SwiftData cannot fill a property, or a stage used the wrong version's models
│     ├─ New-version model created in willMigrate? → Pattern 3a (use new models only in didMigrate)
│     └─ New non-optional property, default only in init? → Pattern 1a (declare its default on the property)
│
├─ Error: "incompatible model" or crash on launch?
│  └─ YES → Schema version mismatch
│     ├─ Latest schema not in plan? → Pattern 2a (add to schemas array)
│     ├─ Migration stage missing? → Pattern 2a (add stage to `stages`)
│     └─ Container using wrong schema? → Debugging Checklist (verify container's latest schema)
│
├─ Migration runs but data missing?
│  └─ YES → Data loss during migration
│     ├─ All rows of one model gone? → Model missing from the new version's `models` (its table was dropped)
│     ├─ `didMigrate` failed once? → It never runs again; repair the rows after the container opens
│     ├─ Used didMigrate to access old models? → Pattern 3a (use willMigrate)
│     ├─ Forgot to save in willMigrate? → Pattern 3a (add context.save() in willMigrate)
│     └─ Custom migration logic wrong? → Pattern 3a (transform in willMigrate)
│
├─ Works in simulator but crashes on device?
│  └─ YES → Untested migration path
│     ├─ Never tested on real device? → Pattern 4a (real device testing)
│     ├─ Never tested upgrade path? → Pattern 4a (test v1 → v2 upgrade over existing install)
│     └─ Production data differs from test? → Pattern 4a (test with realistic data)
│
└─ Relationships nil after migration?
   └─ YES → Relationship integrity broken
      ├─ Relationship renamed? → Add `@Relationship(originalName:)` with the old name
      ├─ Inverse relationship wrong? → Pattern 1b (inverse on one side)
      └─ Related objects deleted? → Verifying Migration Completed Successfully (check 4)
```

---

## Common Patterns

### Pattern 1a: New Property Without a Declared Default

**PRINCIPLE** Migration never calls `init`, so a default that exists only there can't fill existing rows. `ModelContainer` throws `SwiftDataError`, and the old rows stay intact. On iOS 26 the thrown error doesn't say why; read the `CoreData: error:` lines in the console, which name the entity and attribute with 134110, "Validation error missing attribute values on mandatory destination attribute".

Apple Developer Forums posts report "Expected only Arrays for Relationships - String" for this mistake, and for new-version models created in `willMigrate` (Pattern 3a). Neither gave that text on iOS 26.5 or 27.3; if you see it, check both.

#### ❌ WRONG (Existing rows have no value for `summary`)
```swift
@Model
final class Note {
    var id: String
    var summary: String  // ❌ New in this version, default only in init

    init(id: String, summary: String = "") {
        self.id = id
        self.summary = summary
    }
}
```

#### ✅ CORRECT (Default on the declaration)
```swift
@Model
final class Note {
    var id: String
    var summary: String = ""  // ✅ Part of the schema; or make it optional

    init(id: String, summary: String = "") {
        self.id = id
        self.summary = summary
    }
}
```

**Time cost** 2 minutes to add the default

---

### Pattern 1b: Declare a Relationship Inverse on One Side

**PRINCIPLE** SwiftData discovers most inverses itself. When you state one, put `inverse:` on a single side: with it on both, the build fails with "circular reference resolving attached macro 'Relationship'".

```swift
@Model
final class Note {
    @Relationship(deleteRule: .nullify, inverse: \Tag.notes)
    var tags: [Tag] = []  // ✅ Inverse stated here

    init() {}
}

@Model
final class Tag {
    var notes: [Note] = []  // ✅ Plain property, no inverse:

    init() {}
}
```

**Time cost** 2 minutes

---

### Pattern 2a: Schema Version Mismatch

**PRINCIPLE** Migration plan's schemas array must include ALL versions in order.

#### ❌ WRONG (`ModelContainer` throws `SwiftDataError.unknownSchema`)
```swift
enum MigrationPlan: SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] {
        [SchemaV1.self, SchemaV3.self]  // ❌ Missing V2!
    }

    static var stages: [MigrationStage] {
        [migrateV1toV2, migrateV2toV3]  // References V2 but not in schemas
    }
}
```

#### ✅ CORRECT (All versions in order)
```swift
enum MigrationPlan: SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] {
        [SchemaV1.self, SchemaV2.self, SchemaV3.self]  // ✅ All versions
    }

    static var stages: [MigrationStage] {
        [migrateV1toV2, migrateV2toV3]
    }
}
```

**Time cost** 2 minutes to add missing version

---

### Pattern 3a: Data Loss from willMigrate/didMigrate Misuse

**PRINCIPLE** Old models only accessible in willMigrate, new models only in didMigrate.

Inserting and saving a new-version model in `willMigrate`, such as `SchemaV2.Note(...)`, fails, usually by crashing with "Failed to cast model", even when every new property is optional. If building the new value needs old data, use a two-stage migration (`skills/swiftdata-migration.md`).

#### ❌ WRONG (Tries to access old models in didMigrate)
```swift
static let migrate = MigrationStage.custom(
    fromVersion: SchemaV1.self,
    toVersion: SchemaV2.self,
    willMigrate: nil,
    didMigrate: { context in
        // ❌ Crashes on iOS 26 ("Failed to cast model"). iOS 27 returns rows, but a
        // property V2 dropped reads nil, or crashes if it isn't optional
        let oldNotes = try context.fetch(FetchDescriptor<SchemaV1.Note>())

        // Data lost because transformation never ran
    }
)
```

#### ✅ CORRECT (Transform in willMigrate)
```swift
static let migrate = MigrationStage.custom(
    fromVersion: SchemaV1.self,
    toVersion: SchemaV2.self,
    willMigrate: { context in
        // ✅ SchemaV1.Note exists here
        let oldNotes = try context.fetch(FetchDescriptor<SchemaV1.Note>())

        // Transform data while old models still accessible.
        // `transformed` must already exist in SchemaV1. If it is new in V2, use a
        // two-stage migration (skills/swiftdata-migration.md)
        for note in oldNotes {
            note.transformed = transformLogic(note.oldValue)
        }

        try context.save()  // ✅ Save before migration completes
    },
    didMigrate: nil
)
```

**Time cost** 5 minutes to move logic to correct closure

---

### Pattern 4a: Real Device Testing

**PRINCIPLE** Migrate a store the old version wrote. A clean install creates a new store and never runs the migration.

#### Testing Workflow

```bash
# 1. Install v1 on real device
# Build with SchemaV1 as current version
# Run app, create sample data (100+ records)

# 2. Verify data exists
# Check app: should see 100+ records

# 3. Install v2 with migration
# Build with SchemaV2 as current version + migration plan
# Install over existing app (don't delete)

# 4. Verify migration succeeded
# App launches without crash
# Data still exists (100+ records)
# Relationships intact
```

#### Migration Test Code

This writes a V1 store to disk, then opens the same file with V2 and the plan. An in-memory or brand-new store would pass without migrating anything.

```swift
import Foundation
import SwiftData
import Testing

@MainActor
@Test func migratesV1StoreToV2() throws {
    let directory = URL.temporaryDirectory.appending(path: UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let storeURL = directory.appending(path: "Migration.store")

    // 1. Write a store with the old schema
    do {
        let v1 = Schema(versionedSchema: SchemaV1.self)
        let container = try ModelContainer(
            for: v1,
            configurations: ModelConfiguration(schema: v1, url: storeURL)
        )
        let note = SchemaV1.Note(id: "known-test-id")
        container.mainContext.insert(note)
        note.folder = SchemaV1.Folder()
        try container.mainContext.save()
    }

    // 2. Reopen the same file with the new schema and the plan
    let v2 = Schema(versionedSchema: SchemaV2.self)
    let container = try ModelContainer(
        for: v2,
        migrationPlan: MigrationPlan.self,
        configurations: ModelConfiguration(schema: v2, url: storeURL)
    )
    let notes = try container.mainContext.fetch(FetchDescriptor<SchemaV2.Note>())

    #expect(notes.map(\.id) == ["known-test-id"])
    let folder = try #require(notes.first?.folder)
    #expect(folder.notes.map(\.id) == ["known-test-id"])
}
```

**Time cost** 15 minutes to test on real device

---

### Pattern 5a: Relationship Prefetching for Slow Migrations

**PRINCIPLE** Prefetch relationships the stage reads for every object. This is a speed fix, not a repair for `nil` relationships: without it, each access can cost its own query. It works on iOS 27. On iOS 26.5, prefetching a to-one relationship only adds queries, and a many-to-many helps only when many rows share the same objects (`skills/swiftdata-migration.md`, Pattern 4).

#### ❌ SLOW (One fault per note)
```swift
static let migrate = MigrationStage.custom(
    fromVersion: SchemaV1.self,
    toVersion: SchemaV2.self,
    willMigrate: { context in
        let notes = try context.fetch(FetchDescriptor<SchemaV1.Note>())

        for note in notes {
            // ❌ Loads the folder on access, one note at a time
            let folderName = note.folder?.name
        }
    },
    didMigrate: nil
)
```

#### ✅ CORRECT (Prefetch relationships)
```swift
static let migrate = MigrationStage.custom(
    fromVersion: SchemaV1.self,
    toVersion: SchemaV2.self,
    willMigrate: { context in
        var fetchDesc = FetchDescriptor<SchemaV1.Note>()

        // ✅ Prefetch relationships
        fetchDesc.relationshipKeyPathsForPrefetching = [\.folder, \.tags]

        let notes = try context.fetch(fetchDesc)

        for note in notes {
            // ✅ Relationships already loaded
            let folderName = note.folder?.name
            let tagCount = note.tags.count
        }

        try context.save()
    },
    didMigrate: nil
)
```

**Time cost** 3 minutes to add prefetching

---

## Quick Reference: Error → Fix Mapping

| Error Message | Root Cause | Fix | Time |
|--------------|------------|-----|------|
| 134110 "missing attribute values on mandatory destination attribute" | New non-optional property has no declared default, or an optional became required while rows hold `nil` | Declare the default on the property, or make it optional | 2 min |
| "Failed to cast model" | New-version model saved in `willMigrate`, or on iOS 26 a fetch of the wrong version's type | Old models in `willMigrate`, new models in `didMigrate` (Pattern 3a) | 5 min |
| "Expected only Arrays for Relationships - String" (or another type) | Reported for both causes above | Check both | 5 min |
| `SwiftDataError.unknownSchema`, or 134504 | Version or stage missing from the plan | List every version, with a stage for each step (Pattern 2a) | 2 min |
| "circular reference resolving attached macro 'Relationship'" | `inverse:` on both sides | Keep `inverse:` on one side | 2 min |
| "The model used to open the store is incompatible" | Schema version mismatch | Add missing version to `schemas` array | 2 min |
| "CoreData could not fulfill a fault for ..." | A held object's row was deleted | Stop using the object after its delete is saved; refetch | 5 min |
| Migration slow with relationships | One fault per object | Add `relationshipKeyPathsForPrefetching` (on iOS 26, see Pattern 5a first) | 3 min |
| One model's rows all gone, no error | Model missing from the new version's `models` | Include ALL models in `models` array | 2 min |
| Data lost after migration | Transformation in wrong closure | Move logic from didMigrate to willMigrate | 5 min |
| Simulator works, device crashes | Untested migration path | Test on real device with real data | 15 min |
| Relationships nil after migration | Relationship renamed, or inverse key path wrong | Add `originalName:`, or fix the `inverse:` key path | 3 min |

---

## Debugging Checklist

When migration fails, verify ALL of these:

- [ ] All models included in `VersionedSchema.models` array
- [ ] All schema versions included in `SchemaMigrationPlan.schemas` array
- [ ] Migration stages match schema transitions (V1→V2, V2→V3)
- [ ] New non-optional properties have a default on the declaration, not only in `init`
- [ ] Each relationship states `inverse:` on at most one side
- [ ] Container initialized with correct latest schema version
- [ ] Migration plan registered in `ModelContainer` initialization
- [ ] Tested on real device (not just simulator)
- [ ] Tested upgrade path (v1 → v2), not just fresh install
- [ ] SQL logging enabled (`-com.apple.CoreData.SQLDebug 1`)
- [ ] Logic that reads old models in `willMigrate` (not `didMigrate`)
- [ ] New-version models created only in `didMigrate`

---

## When You're Stuck After 30 Minutes

If you've spent >30 minutes and the migration issue persists:

#### STOP. You either
1. Skipped mandatory diagnostics (most common)
2. Misidentified the actual problem
3. Applied wrong pattern for your symptom
4. Haven't tested on real device/real data
5. Have complex edge case requiring two-stage migration

#### MANDATORY checklist before claiming "skill didn't work"

- [ ] I ran all Mandatory First Steps diagnostics
- [ ] I identified the problem type (relationship, schema mismatch, data loss, testing gap)
- [ ] I enabled SQL logging and examined the output
- [ ] I tested on real device with real data (not simulator)
- [ ] I applied the FIRST matching pattern from Decision Tree
- [ ] I verified all models included in VersionedSchema
- [ ] I checked relationship inverse declarations

#### If ALL boxes are checked and still broken
- You need two-stage migration (covered in `skills/swiftdata-migration.md` skill)
- Time cost: 30-60 minutes for complex type change migration
- Ask: "What data transformation is actually needed?" and implement two-stage pattern

---

## Time Cost Transparency

- Pattern 1 (declared default, one-sided inverse): 2-3 minutes
- Pattern 2 (schema version): 2-5 minutes
- Pattern 3 (willMigrate fix): 5-10 minutes
- Pattern 4 (real device testing): 15-30 minutes
- Pattern 5 (relationship prefetching): 3-5 minutes

---

## Real-World Impact

**Before** Guessing at the cause of a SwiftData migration failure
- App crashes on launch in production
- Data loss for existing users
- Relationships broken after migration
- Clean-install success, upgrade failure
- Customer trust damaged

**After** Systematic diagnosis
- Identify problem type with diagnostics (5 min)
- Apply correct pattern (5-10 min)
- Test on real device (15-30 min)
- Deploy with confidence

**Key insight** Match the exact error text to its cause before changing the schema.

---

## Resources

**WWDC**: 2025-291, 2023-10195

**Docs**: /swiftdata

**Skills**: axiom-data (skills/swiftdata-migration.md), axiom-data (skills/swiftdata.md), axiom-data (skills/database-migration.md)

---

**Framework** SwiftData (Apple)
**Swift** 5.9+
