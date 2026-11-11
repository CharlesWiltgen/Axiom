---
name: audit-database-schema
description: Scan database migration code for unsafe ALTER TABLE, DROP operations, missing idempotency, FK misuse
---

# audit-database-schema

Scan database migration and schema-evolution code for patterns that risk data loss or migration crashes.

## What This Command Does

Launches the **database-schema-auditor** agent to flag dangerous SQL patterns in migration files — destructive operations, schema code outside the migrator that cannot run twice, and foreign-key misuse that breaks under concurrent access.

## What It Checks

1. **Unsafe ALTER TABLE** – column adds without defaults, type changes that lose data, NOT NULL added to populated columns
2. **DROP operations** – `DROP TABLE`/`DROP COLUMN` without an explicit migration-roll-forward path
3. **Missing idempotency** – DDL outside the migrator that fails when it runs again
4. **Foreign-key misuse** – `REFERENCES` without `ON DELETE` policy, or cascade rules that delete more than intended
5. **Transaction safety** – multi-statement migrations not wrapped in `BEGIN`/`COMMIT`
6. **Merged migrations** – GRDB `merging:` registrations that skip schema steps for partly upgraded databases, rely on GRDB 7.8.0, or check migration state before migrating

## Related Agent

- [database-schema-auditor](/agents/database-schema-auditor) – The agent that powers this command
