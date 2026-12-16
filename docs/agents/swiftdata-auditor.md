# swiftdata-auditor

Scans SwiftData code for safety violations and architectural gaps — from known anti-patterns like missing VersionedSchema registration, array relationships without defaults, and unsaved background-context writes to architectural issues like CloudKit conformance gaps, unmapped property renames, and missing recovery paths for failed migrations.

## What It Does

- Detects 9 known anti-patterns (missing schema registration, array relationships without defaults, fetch in didMigrate, @Environment context in detached tasks, missing save() on contexts you create yourself, both-sides bidirectional updates, N+1 in relationship loops, over-indexing, batch inserts without chunking)
- Identifies architectural gaps (orphan @Model classes not registered, migration plan gaps to oldest supported version, CloudKit conformance failures, renamed properties without `@Attribute(originalName:)`, external-storage cleanup leaks, `ModelContainer.erase()` or a store-file delete reachable from production code, unsorted `FetchDescriptor`s where order matters, App Group disk-location mismatches)
- Correlates findings that compound into higher severity (schema misregistration + production users, detached-task context + an unsaved background context, array relationship without default + CloudKit sync, over-indexing + insert-heavy loops)
- Produces a SwiftData Health Score (SAFE / FRAGILE / DANGEROUS)

## How to Use

**Natural language:**
- "Can you check my SwiftData code for issues?"
- "Review my @Model definitions for correctness"
- "I'm about to ship with SwiftData, can you audit it?"
- "My SwiftData relationships keep crashing"

**Explicit command:**
```bash
/axiom:audit swiftdata
```

## Related

- [swiftdata](/skills/persistence/swiftdata) – use to fix issues this auditor finds, including @Model patterns, @Query usage, and CloudKit integration
- [swiftdata-migration](/skills/persistence/swiftdata-migration) – schema migration strategies, VersionedSchema design, and stage planning
- [swiftdata-migration-diag](/diagnostic/swiftdata-migration-diag) – migration crash troubleshooting
- [database-schema-auditor](/agents/database-schema-auditor) – overlaps on the SQLite layer underneath SwiftData
- [core-data-auditor](/agents/core-data-auditor) – overlaps when projects mix Core Data and SwiftData
- [icloud-auditor](/agents/icloud-auditor) – overlaps on CloudKit-synced @Model classes
- [swiftui-performance-analyzer](/agents/swiftui-performance-analyzer) – overlaps on @Query in heavy views
- [health-check](/agents/health-check) – includes swiftdata-auditor in project-wide scans
