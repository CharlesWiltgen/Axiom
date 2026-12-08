---
name: storage-management-ref
description: Purge priorities, disk space APIs, backup exclusion — complete storage management reference
---

# Storage Management Reference

A reference for how iOS reclaims storage, how to check free space correctly, and how to keep re-downloadable files out of backups. It answers the question developers usually start with: "Does iOS let me mark a file as 'purge as last resort'?"

## When to Use This Reference

Use this reference when:
- You want to control which files the system deletes first under storage pressure
- You need to check free space before a download or a large write
- Your app's backup is too large and you need to exclude re-downloadable files
- You're handling a full disk when saving user content
- You're building cache cleanup that runs when storage gets low

## Example Prompts

Questions you can ask your assistant that will draw from this reference:

- "Can I mark a file so iOS purges it last?"
- "What's the difference between `volumeAvailableCapacityForImportantUsage` and `volumeAvailableCapacityForOpportunisticUsage`?"
- "Should I check free space before saving a user's document?"
- "How do I exclude downloaded media from iCloud backup?"
- "How do I detect a full disk when a write fails?"
- "How do I calculate how much space my cache folder uses?"

## What's Covered

### Purge Priority
- iOS has no per-file purge-priority flag; priority comes from the directory a file lives in
- `tmp/` is purged when your app isn't running, `Library/Caches/` under storage pressure, and `Documents/` and `Application Support/` not while the app is installed
- tvOS is different: every directory there is purgeable

### Disk Space APIs
- `volumeAvailableCapacityForImportantUsageKey` for content the user asked to keep locally that can still be re-fetched
- `volumeAvailableCapacityForOpportunisticUsageKey` for caches, thumbnails and prefetching
- Neither key is a reservation: never gate an irreplaceable write on a capacity check — attempt it and handle failure
- Recognizing a full disk: `CocoaError.fileWriteOutOfSpace` (640), with `ENOSPC` (28) underneath

### Backup Exclusion
- `isExcludedFromBackup` for re-downloadable files outside `Caches/`
- What to exclude and what must always be backed up

### Storage Pressure and Cleanup
- Detecting low storage and cleaning caches proactively
- Running cleanup in a `BGProcessingTask`
- Measuring file and directory sizes with `totalFileAllocatedSizeKey`

### File Protection Quick Reference
- The `FileProtectionType` levels and when each is readable

## Documentation Scope

This page documents the `storage-management-ref` skill (in the `axiom-data` suite). It covers the storage APIs themselves; choosing a directory or a persistence framework is a separate decision.

- For deciding where a file belongs, see [storage](/skills/persistence/storage)
- For full file encryption guidance, see [file-protection-ref](/reference/file-protection-ref)

## Related

- [storage-diag](/diagnostic/storage-diag) – Diagnose files that disappeared, oversized backups and file access errors
- [storage-auditor](/agents/storage-auditor) – Scans your code for files in the wrong directory, missing backup exclusions and file protection gaps
