---
name: database-migration
description: Use when adding/modifying database columns, encountering "FOREIGN KEY constraint failed", "no such column", or "Cannot add a NOT NULL column" errors, or creating schema migrations for SQLite/GRDB/SQLiteData — prevents data loss with safe migration patterns and testing workflows for iOS/macOS apps
---

# Database Migration

This skill helps your assistant change a production database schema without losing user data: additive migrations, run through a migrator and tested on both the upgrade and fresh-install paths.

## When to Use

Use this skill when you're:
- Adding new columns to existing tables
- Modifying column types or constraints
- Getting `FOREIGN KEY constraint failed` errors
- Getting `no such column` errors
- Getting `Cannot add a NOT NULL column with default value NULL` errors
- Adding relationships between tables
- Planning schema migrations before release

**Core principle:** Migrations are immutable once shipped. Make them additive, and make any schema code that runs outside the migrator idempotent.

## Example Prompts

Questions you can ask your assistant that will draw from this skill:

- "I need to add a new column but the app is live with user data. How do I do this safely?"
- "I'm getting 'Cannot add a NOT NULL column with default value NULL'. What's wrong?"
- "I need to change a column from text to integer. Can I just ALTER the column type?"
- "How do I add a foreign key without breaking existing data?"
- "Users are reporting crashes after the update. I changed a migration that had already shipped. What do I do?"
- "How do I test migrations before shipping?"
- "What's the safe pattern for renaming a column?"
- "We have 200 GRDB migrations. Can we squash the old ones into one?"

## What This Skill Provides

### Critical Rules (Data Loss Prevention)

Never do these with user data:
- ❌ Use `DROP TABLE`
- ❌ Modify a shipped migration (create a new one instead; GRDB's `merging:` is the one sanctioned rewrite)
- ❌ Drop a table before copying its rows (a rebuild goes create new → copy → drop old → rename)
- ❌ Add a `NOT NULL` column without a `DEFAULT`
- ❌ Delete columns before retiring them in code

### Safe Patterns
- Adding nullable columns, with an existence check only when the DDL runs outside the migrator and can run twice
- Adding columns with defaults
- Changing a column's type (new column → migrate data → deprecate the old one)
- Renaming a column the same way
- Foreign keys: `ADD COLUMN … REFERENCES` for a new column; an indexed column the app enforces, and why its orphans go unseen; or a copy-first table rebuild for a declared constraint
- Splitting a complex refactor across several migrations, including index creation
- `STRICT` tables for new tables where type integrity matters

### Testing Workflows
- Two tests against the migrator you ship: the upgrade path (data preservation) and a fresh install
- Manual testing before TestFlight
- Why tvOS migrations must also work against a fresh database

### Framework-Specific
- GRDB `DatabaseMigrator` setup and checking which migrations have run
- Merging old GRDB migrations into one (GRDB 7.9+): which names are safe, which APIs misreport until `migrate()` runs, and a test that proves the merge matches the old chain
- SwiftData `VersionedSchema` and `SchemaMigrationPlan`

### Error Fixes
- `FOREIGN KEY constraint failed`, and why `PRAGMA foreign_keys` does nothing inside a transaction
- `no such column`, `table already exists`, and `duplicate column name`

## Key Pattern

### Adding a Column Safely

```swift
// ✅ SAFE: Add nullable column (works with existing rows)
migrator.registerMigration("v2_add_preferences") { db in
    try db.execute(sql: """
        ALTER TABLE users ADD COLUMN preferences TEXT
    """)
}

// ✅ SAFE: Add column with default (works with existing rows)
migrator.registerMigration("v3_add_created_at") { db in
    try db.execute(sql: """
        ALTER TABLE users ADD COLUMN created_at TEXT DEFAULT ''
    """)
}

// ❌ UNSAFE: NOT NULL without default (fails on existing rows)
try db.execute(sql: """
    ALTER TABLE users ADD COLUMN required_field TEXT NOT NULL
    -- Error: Cannot add a NOT NULL column with default value NULL
""")
```

### Changing Column Type Safely

```swift
// ✅ SAFE: Add new → migrate → keep old (never delete)
migrator.registerMigration("v4_migrate_age_to_int") { db in
    // 1. Add new column
    try db.execute(sql: "ALTER TABLE users ADD COLUMN age_int INTEGER")

    // 2. Migrate data
    try db.execute(sql: "UPDATE users SET age_int = CAST(age AS INTEGER)")

    // 3. Keep old column (for backwards compatibility)
    // NEVER: DROP COLUMN age
}
```

## Documentation Scope

This page documents the `database-migration` skill (in the `axiom-data` suite), which your assistant uses when you plan and run schema migrations. The skill covers SQLite, GRDB, and SwiftData.

## Related

- [swiftdata-migration](/skills/persistence/swiftdata-migration) – Custom SwiftData schema migrations with `VersionedSchema` and `SchemaMigrationPlan`
- [grdb](/skills/persistence/grdb) – GRDB queries, `ValueObservation`, and `DatabaseMigrator` patterns
- [sqlitedata](/skills/persistence/sqlitedata) – SQLiteData `@Table` models and registering their schema migrations
- [database-schema-auditor](/agents/database-schema-auditor) – Scans your migrations for the risks this skill teaches you to avoid, such as unenforced foreign keys
- [tvos](/skills/integration/tvos) – The tvOS storage limits that can hand your migrator an empty database
- [xcode-debugging](/skills/debugging/xcode-debugging) – Environment checks for when a failing migration may be a build or simulator problem rather than a schema one

## Resources

**WWDC**: 2023-10195

**Docs**: /swiftdata/versionedschema, /swiftdata/schemamigrationplan
