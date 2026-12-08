---
name: audit-database-schema
description: Scan database migration code for unsafe ALTER TABLE, DROP operations, missing idempotency, FK misuse
---

# /axiom:audit database-schema

Scan database migration and schema-evolution code for patterns that risk data loss or migration crashes.

## What This Command Does

Launches the **database-schema-auditor** agent to flag dangerous SQL patterns in migration files — destructive operations, schema code outside the migrator that cannot run twice, and foreign-key misuse that silently deletes child rows or lets orphans in.

## What It Checks

1. **Unsafe ALTER TABLE** – `ADD COLUMN … NOT NULL` without a `DEFAULT`, which fails on a table with existing rows, and `RENAME COLUMN` while raw SQL still uses the old name
2. **DROP operations** – `DROP TABLE` on user data, and `DROP COLUMN` on a column the app still reads or that SQLite refuses to drop
3. **Missing idempotency** – DDL outside the migrator that fails when it runs again
4. **Foreign-key misuse** – `INSERT OR REPLACE` on tables whose children cascade-delete, a foreign key added to an existing table without an orphan check, and enforcement switched off (`PRAGMA foreign_keys = OFF`, `foreignKeysEnabled = false`)
5. **Batch inserts outside a transaction** – insert loops that run outside `db.write { }` or `db.inTransaction { }` and pay one disk sync per row (code inside `registerMigration` already runs in a transaction, so it needs no `BEGIN`)
6. **Merged migrations** – GRDB `merging:` registrations that skip schema steps for partly upgraded databases, rely on GRDB 7.8.0, or call `hasBeenSuperseded` before `migrate()`, which locks out every upgrading user

## Usage

```
/axiom:audit database-schema
```

In Cursor and Pi the command is `/axiom-audit database-schema`. In Codex, ask for the `axiom-audit-database-schema` skill. You can also just ask your assistant to check your database migrations.

## Related

- [database-schema-auditor](/agents/database-schema-auditor) – The agent that powers this command
