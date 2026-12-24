---
name: swiftdata-migration-diag
description: Systematic diagnostics for SwiftData migration crashes, data loss, and relationship errors
skill_type: diagnostic
version: 0.9
---

# SwiftData Migration Diagnostics

Systematic troubleshooting for SwiftData migration failures: schema version mismatches, relationship errors, data loss, and migrations that pass in the Simulator but crash on a device. Common causes are a model missing from a `VersionedSchema`, a new property without a declared default, and an untested upgrade path.

## Symptoms This Diagnoses

Use when you're experiencing:
- App crashes on launch after a schema change
- "Expected only Arrays for Relationships" error
- "The model used to open the store is incompatible"
- "CoreData could not fulfill a fault for ..."
- Migration works in the Simulator but crashes on a device
- Data exists before migration and is gone after
- Relationships broken after migration (`nil` where they shouldn't be)

## Example Prompts

- "App crashes after I added a new property to my @Model"
- "'Expected only Arrays for Relationships' — what does this mean?"
- "Migration works in simulator but crashes on real device"
- "Data disappeared after migration"
- "How do I fix 'incompatible model' errors?"
- "Relationships are nil after running migration"

## Diagnostic Workflow

Your assistant guides you through three steps.

### Step 1: Identify Error Type

| Error Message | Root Cause |
|---------------|------------|
| 134110, "missing attribute values on mandatory destination attribute" | New non-optional property has no declared default |
| "Failed to cast model" | `willMigrate` saves a new-version model, or on iOS 26 a stage fetches the wrong version's type |
| "Expected only Arrays for Relationships" | Reported for both causes above |
| `SwiftDataError.unknownSchema`, or 134504 | A version or stage is missing from the migration plan |
| "incompatible model" | Schema version mismatch |
| "could not fulfill a fault" | A held object's row was deleted |
| Simulator works, device crashes | Untested migration path |
| Data gone after migration | Transformation in `didMigrate` instead of `willMigrate` |

### Step 2: Check Common Issues

Before changing code:
1. Verify that every model, even an unchanged one, is listed in `VersionedSchema.models`
2. Check that the migration plan lists every schema version in order, with a stage for each transition
3. Check that the container uses the latest schema and registers the migration plan
4. Check that new non-optional properties declare a default, and that each relationship states `inverse:` on at most one side
5. Enable SQL logging with the `-com.apple.CoreData.SQLDebug 1` launch argument, and read the SQL in the console

### Step 3: Apply Targeted Fix

Your assistant applies the matching pattern:
- **Pattern 1** – Declared defaults and one-sided inverses
- **Pattern 2** – Schema version mismatch
- **Pattern 3** – Data loss from `willMigrate` and `didMigrate` misuse
- **Pattern 4** – Real device testing of the upgrade path
- **Pattern 5** – Relationship prefetching for slow migrations

## Key Diagnostic Patterns

### New Properties

```swift
// ❌ Default exists only in init, so existing rows have no value
var summary: String

// ✅ Default is part of the schema
var summary: String = ""
```

### Many-to-Many Relationships

SwiftData discovers most inverses itself. If you state one, put it on a single side: `inverse:` on both sides doesn't compile.

```swift
// In Note:
@Relationship(deleteRule: .nullify, inverse: \Tag.notes)
var tags: [Tag] = []

// In Tag:
var notes: [Note] = []
```

### Schema Version Checklist

```swift
enum MigrationPlan: SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] {
        [SchemaV1.self, SchemaV2.self, SchemaV3.self]  // All versions!
    }
}
```

### Clean Install vs Upgrade

A migration runs only when the app opens a store that an older version wrote. Deleting the app or erasing the Simulator removes that store, so the new build starts fresh and the migration never runs. **Always test the upgrade on a real device with realistic data before shipping**: install the old version, create data, then install the new version over it.

## Quick Reference

| Error | Fix | Time |
|-------|-----|------|
| 134110, "missing attribute values" | Declare a default on the new property | 2 min |
| "Failed to cast model" | Use old-version models only in `willMigrate`, new-version ones only in `didMigrate` | 5 min |
| `SwiftDataError.unknownSchema`, or 134504 | List every version in `schemas`, with a stage for each step | 2 min |
| "incompatible model" | Add the missing version to `schemas` | 2 min |
| One model's rows all gone, no error | Include every model in `models` | 2 min |
| "could not fulfill a fault" | Stop using the object after its delete is saved, then refetch | 5 min |
| Relationships `nil` after migration | Add `originalName:` if renamed, or fix the `inverse:` key path | 3 min |
| Data lost after migration | Move the logic from `didMigrate` to `willMigrate` | 5 min |
| Device crash only | Test on a real device | 15 min |

## Documentation Scope

This page documents the `swiftdata-migration-diag` diagnostic skill (in the `axiom-data` suite) — systematic troubleshooting your assistant uses when SwiftData migrations fail.

## Related

- [swiftdata-migration](/skills/persistence/swiftdata-migration) – Custom migration patterns, including two-stage migrations for complex type changes
- [swiftdata](/skills/persistence/swiftdata) – SwiftData fundamentals
- [database-migration](/skills/persistence/database-migration) – General migration safety
- [swiftdata-auditor](/agents/swiftdata-auditor) – Scans your models for migration risks before you ship

## Resources

**WWDC**: 2025-291 (SwiftData Migration), 2023-10195 (Schema modeling)

**Docs**: /swiftdata, /swiftdata/schemamigrationplan
