# database-schema-auditor

Scans database migration and schema code for safety violations and architectural gaps — from known anti-patterns like unsafe `ALTER TABLE`, `DROP` operations, and missing idempotency to architectural issues like missing FK enforcement, unguarded destructive operations, and incomplete upgrade paths.

## What It Does

- Detects 11 known anti-patterns (NOT NULL without DEFAULT, DROP TABLE/COLUMN, ALTER without idempotency outside the migrator, INSERT OR REPLACE on FK-referenced tables, disabled or never-enabled foreign-key enforcement, RENAME COLUMN drift, batch inserts outside transactions, CREATE without IF NOT EXISTS outside the migrator, FK addition without validation, unsafe GRDB merged migrations)
- Identifies architectural gaps (missing upgrade path from oldest supported version, FKs declared but not enforced, batch operations outside transactions, RENAME without raw-SQL grep, missing WAL mode for multi-process access, no post-migration sanity check)
- Correlates findings that compound into higher severity (FK constraints + PRAGMA off, INSERT OR REPLACE + ON DELETE CASCADE, ADD COLUMN NOT NULL + production user base, merged migration + a `hasBeenSuperseded` guard that refuses to open before `migrate()`)
- Produces a Schema Health Score (SAFE / FRAGILE / DANGEROUS)

## How to Use

**Natural language:**
- "Can you check my database migrations for safety?"
- "Review my GRDB schema code for issues"
- "Audit my SQLite migrations before release"
- "Check my database code for data loss risks"

**Explicit command:**
```bash
/axiom:audit database-schema
```

## Related

- [database-migration](/skills/persistence/database-migration) – use to fix migration issues this auditor finds, including retiring a column before dropping it, the copy-first table rebuild, and when DDL needs existence guards
- [grdb](/skills/persistence/grdb) – GRDB DatabaseMigrator patterns, configuration, and FK enforcement setup
- [core-data-auditor](/agents/core-data-auditor) – overlaps when projects mix Core Data and direct SQLite/GRDB
- [swiftdata-auditor](/agents/swiftdata-auditor) – overlaps on SwiftData-backed schemas
- [storage-auditor](/agents/storage-auditor) – overlaps on `.sqlite` file location and backup exclusions
- [icloud-auditor](/agents/icloud-auditor) – overlaps when CloudKit-synced tables undergo schema changes
- [health-check](/agents/health-check) – includes database-schema-auditor in project-wide scans
