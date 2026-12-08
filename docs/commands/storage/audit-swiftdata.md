---
name: audit-swiftdata
description: Scan for SwiftData bugs — missing VersionedSchema models, relationship defaults, migration timing, unsaved background writes, N+1 queries
---

# /axiom:audit swiftdata

Scan SwiftData code for migration safety, context misuse, and query patterns that cause silent data loss or runtime crashes.

## What This Command Does

Launches the **swiftdata-auditor** agent to catch the most common SwiftData mistakes — models left out of a schema version, migrations that lose data, contexts that never save, and relationship loops that fan out to N+1 fetches.

## What It Checks

1. **Missing VersionedSchema models** – an `@Model` class left out of a schema's `models` array, so migration drops its data
2. **Relationship defaults** – an array relationship without `= []`, which crashes when SwiftData reads nil
3. **Migration timing** – fetching old-shape data in `didMigrate` instead of `willMigrate`
4. **Context misuse** – the `@Environment` model context captured by a detached task, and contexts you create yourself that never call `save()`
5. **Relationship and query patterns** – updating both sides of an inverse relationship, N+1 fetches in relationship loops, over-indexing, and batch inserts without chunking

## Usage

```
/axiom:audit swiftdata
```

In Cursor and Pi the command is `/axiom-audit swiftdata`. In Codex, ask for the `axiom-audit-swiftdata` skill. You can also just ask your assistant to check your SwiftData code.

## Related

- [swiftdata-auditor](/agents/swiftdata-auditor) – The agent that powers this command
