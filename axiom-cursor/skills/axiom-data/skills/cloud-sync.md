
# Cloud Sync

## Overview

**Core principle**: Choose the right sync technology for the data shape, then implement offline-first patterns that handle network failures gracefully.

Two fundamentally different sync approaches:
- **CloudKit** — Structured data (records with fields and relationships)
- **iCloud Drive** — File-based data (documents, images, any file format)

## Quick Decision Tree

```
What needs syncing?

├─ Structured data (records, relationships)?
│  ├─ Using SwiftData? → SwiftData + CloudKit (easiest)
│  ├─ Using Core Data? → NSPersistentCloudKitContainer (private by default; set `databaseScope` for public or shared)
│  ├─ Need the shared database? → CKSyncEngine or raw CloudKit
│  ├─ Need the public database? → raw CloudKit (CKSyncEngine doesn't support it)
│  └─ Custom persistence (GRDB, SQLite)? → CKSyncEngine
│
├─ Documents/files users expect in Files app?
│  └─ iCloud Drive (UIDocument or FileManager)
│
├─ Large binary blobs (images, videos)?
│  ├─ Associated with structured data? → CKAsset in CloudKit
│  └─ Standalone files? → iCloud Drive
│
└─ App settings/preferences?
   └─ NSUbiquitousKeyValueStore (simple key-value, 1MB limit)
```

## CloudKit vs iCloud Drive

| Aspect | CloudKit | iCloud Drive |
|--------|----------|--------------|
| **Data shape** | Structured records | Files/documents |
| **Query support** | `CKQuery` on indexed fields (a subset of `NSPredicate`) | File metadata (`NSMetadataQuery`) |
| **Relationships** | Native support | None (manual) |
| **Conflict resolution** | Record-level | File-level |
| **User visibility** | Hidden from user | Visible in Files app |
| **Sharing** | Record hierarchy or whole zone | File sharing |
| **Offline** | Local cache required | Downloaded files only (`startDownloadingUbiquitousItem(at:)`) |

## Red Flags

If ANY of these appear, STOP and reconsider:

- ❌ "Store JSON files in CloudKit" — Wrong tool. Use iCloud Drive for files
- ❌ "Build relationships manually in iCloud Drive" — Wrong tool. Use CloudKit
- ❌ "Assume sync is instant" — Network fails. Design offline-first
- ❌ "Skip conflict handling" — Conflicts WILL happen on multiple devices
- ❌ "Use CloudKit for user documents" — Users can't see them. Use iCloud Drive
- ❌ "Sync on app launch only" — Users expect continuous sync

## Offline-First Pattern

**MANDATORY**: All sync code must work offline first.

```swift
// ✅ CORRECT: Offline-first architecture
class OfflineFirstSync {
    private let localStore: LocalDatabase  // GRDB, SwiftData, Core Data
    private let syncEngine: CKSyncEngine

    // Write to LOCAL first, sync to cloud in background
    func save(_ item: Item) async throws {
        // 1. Save locally (instant)
        try await localStore.save(item)

        // 2. Queue for sync (non-blocking)
        syncEngine.state.add(pendingRecordZoneChanges: [
            .saveRecord(item.recordID)
        ])
    }

    // Read from LOCAL (instant)
    func fetch() async throws -> [Item] {
        return try await localStore.fetchAll()
    }
}

// ❌ WRONG: Cloud-first (blocks on network)
func save(_ item: Item) async throws {
    // Fails when offline, slow on bad network
    try await cloudKit.save(item)
    try await localStore.save(item)
}
```

## Conflict Resolution Strategies

Conflicts occur when two devices edit the same data before syncing.

Whatever the strategy, build the record you save from the **server** record. Its change tag is the current one; saving the local or ancestor copy fails with `serverRecordChanged` again.

### Strategy 1: Server Wins (Simplest)

```swift
// Whichever device reached the server first keeps its change; the local edit is dropped
func resolveConflict(local: CKRecord, server: CKRecord) -> CKRecord {
    return server  // Accept server version
}
```

**Use when**: Data is non-critical, user won't notice overwrites

### Strategy 2: Merge (Most Common)

```swift
// Combine changes from both versions
func resolveConflict(local: CKRecord, server: CKRecord) -> CKRecord {
    let merged = server.copy() as! CKRecord

    // For each field, apply custom merge logic
    merged["notes"] = mergeText(
        local["notes"] as? String,
        server["notes"] as? String
    )
    merged["tags"] = mergeSets(
        local["tags"] as? [String] ?? [],
        server["tags"] as? [String] ?? []
    )

    return merged
}
```

**Use when**: Both versions contain valuable changes

### Strategy 3: User Choice

```swift
// Present conflict to user
func resolveConflict(local: CKRecord, server: CKRecord) async -> CKRecord {
    let choice = await presentConflictUI(local: local, server: server)
    if choice == .keepLocal {
        // Copy the values, not the record: saving `local` itself conflicts again.
        // allKeys() omits a field you cleared locally, so set that one to nil yourself
        for key in local.allKeys() {
            server[key] = local[key]
        }
    }
    return server
}
```

**Use when**: Data is critical, user must decide

## Common Patterns

### Pattern 1: SwiftData + CloudKit (Recommended for New Apps)

```swift
import Foundation
import SwiftData

// CloudKit needs every attribute to be optional or have a default value
@Model
class Note {
    var title: String = ""
    var content: String = ""
    var createdAt: Date = Date()

    init(title: String, content: String) {
        self.title = title
        self.content = content
    }
}

// Syncs automatically, using the first CloudKit container in the entitlements
let container = try ModelContainer(for: Note.self)
```

**Required capabilities**: iCloud (with CloudKit checked) and Background Modes (Remote notifications).

**Limitations**:
- Attributes without a default must be optional, and every relationship must be optional; the container fails to load otherwise
- Private database only (no public/shared)
- Automatic sync (less control over timing)
- No custom conflict resolution
- `@Attribute(.unique)` not supported with CloudKit sync — remove if using CloudKit

### Pattern 2: CKSyncEngine (Custom Persistence)

```swift
// For GRDB, SQLite, or custom databases
final class MySyncManager: CKSyncEngineDelegate {
    private let database: GRDBDatabase

    init(database: GRDBDatabase) {
        self.database = database
    }

    func handleEvent(_ event: CKSyncEngine.Event, syncEngine: CKSyncEngine) async {
        switch event {
        case .stateUpdate(let update):
            // Persist sync state
            await saveSyncState(update.stateSerialization)

        case .accountChange(let change):
            // The engine has cleared its pending changes; local data is yours to
            // re-queue (sign-in) or remove (sign-out, switched account)
            await handleAccountChange(change.changeType)

        case .fetchedDatabaseChanges(let changes):
            // Zones created or deleted on another device
            for modification in changes.modifications {
                await handleZoneChange(modification.zoneID)
            }
            for deletion in changes.deletions {
                await deleteLocalZone(deletion.zoneID)
            }

        case .fetchedRecordZoneChanges(let changes):
            // Records changed on another device — ignore this and nothing syncs down
            for modification in changes.modifications {
                await applyToLocalStore(modification.record)
            }
            for deletion in changes.deletions {
                await deleteLocally(deletion.recordID)
            }

        case .sentRecordZoneChanges(let sent):
            for saved in sent.savedRecords {
                await markSynced(saved)
            }
            // The engine retries transient errors; conflicts and the rest are yours
            for failure in sent.failedRecordSaves {
                await handleFailedSave(failure.record, error: failure.error)
            }
            for (recordID, error) in sent.failedRecordDeletes {
                await handleFailedDelete(recordID, error: error)
            }

        case .sentDatabaseChanges(let sent):
            for failure in sent.failedZoneSaves {
                await handleFailedZoneSave(failure.zone, error: failure.error)
            }
            for (zoneID, error) in sent.failedZoneDeletes {
                await handleFailedZoneDelete(zoneID, error: error)
            }

        case .willFetchChanges, .willFetchRecordZoneChanges, .didFetchRecordZoneChanges,
             .didFetchChanges, .willSendChanges, .didSendChanges:
            break

        @unknown default:
            break
        }
    }

    func nextRecordZoneChangeBatch(
        _ context: CKSyncEngine.SendChangesContext,
        syncEngine: CKSyncEngine
    ) async -> CKSyncEngine.RecordZoneChangeBatch? {
        let changes = syncEngine.state.pendingRecordZoneChanges
            .filter { context.options.scope.contains($0) }
        return await CKSyncEngine.RecordZoneChangeBatch(pendingChanges: changes) { recordID in
            await self.record(for: recordID)   // CKRecord to save, or nil to skip
        }
    }
}
```

See `skills/cloudkit-ref.md` for complete CKSyncEngine setup.

### Pattern 3: iCloud Drive Documents

```swift
import UIKit

class MyDocument: UIDocument {
    var content: Data?

    override func contents(forType typeName: String) throws -> Any {
        return content ?? Data()
    }

    override func load(fromContents contents: Any, ofType typeName: String?) throws {
        content = contents as? Data
    }
}

// Save to iCloud Drive. The Files app shows the container's Documents folder only when
// Info.plist's NSUbiquitousContainers entry sets NSUbiquitousContainerIsDocumentScopePublic.
// Get the container URL off the main thread: the first call can block.
let url = FileManager.default.url(forUbiquityContainerIdentifier: nil)?
    .appendingPathComponent("Documents")
    .appendingPathComponent("MyFile.txt")

let doc = MyDocument(fileURL: url!)
doc.content = "Hello".data(using: .utf8)
doc.save(to: url!, for: .forCreating)
```

See `skills/icloud-drive-ref.md` for NSFileCoordinator and conflict handling.

## Anti-Patterns

### 1. Ignoring Sync State

```swift
// ❌ WRONG: No awareness of pending changes
var items: [Item] = []  // Are these synced? Pending? Conflicted?

// ✅ CORRECT: Track sync state
struct SyncableItem {
    let item: Item
    let syncState: SyncState  // .synced, .pending, .conflict
}
```

### 2. Blocking UI on Sync

```swift
// ❌ WRONG: UI blocks until sync completes
func loadItems() async throws {
    items = try await cloudKit.fetchAll()  // Spinner forever on airplane
    tableView.reloadData()
}

// ✅ CORRECT: Show local data immediately
func viewDidLoad() {
    items = localStore.fetchAll()  // Instant
    tableView.reloadData()

    Task {
        try? await syncEngine.fetchChanges()  // Background update
    }
}
```

### 3. CloudKit Schema Not Deployed to Production

CloudKit has **separate schemas for Development and Production**, and the production schema is never created for you. Your app in the App Store can only access the Production environment, so anything you added in Development but never deployed fails there:

- Querying an undeployed **record type** → `CKError.unknownItem` ("did not find record type")
- Saving an undeployed **record type** → `CKError.invalidArguments` ("Cannot create new type X in production schema")
- Saving an undeployed **field** → `CKError.invalidArguments` ("Cannot create or modify field 'X' in record 'Y' in production schema")
- Querying a field the schema doesn't have, or one with no queryable index → `CKError.invalidArguments` ("Unknown field 'X'", "Field 'X' is not marked queryable")
- A **subscription** created directly in Production → error at creation

Apple documents the code only for the field save (TN3164), so treat the others as the codes seen in practice rather than a guarantee. `CKModifyRecordsOperation`'s overall result and Core Data mirroring report save errors as `CKError.partialFailure`: read `partialErrorsByItemID` for the real code.

```
❌ Works from Xcode (Development) → hard errors in TestFlight and the App Store (Production)
   Queries and saves fail against a schema the server does not have.

✅ Before every App Store submission:
   1. CloudKit Console → Select container
   2. "Deploy Schema Changes" → Review changes → Deploy
   3. Verify on a TestFlight build, which runs against Production
```

**Cost of skipping**: The app works from Xcode, and everything that uses the undeployed types and fields fails for every TestFlight and App Store user until you deploy the schema.

### 4. No Retry Logic

```swift
// ❌ WRONG: Single attempt
try await cloudKit.save(record)

// ✅ CORRECT: Exponential backoff
func saveWithRetry(_ record: CKRecord, attempts: Int = 3) async throws {
    // Only these are worth retrying — a conflict or a schema error never is.
    // .accountTemporarilyUnavailable isn't either: the account is signed in but not
    // ready, so stop enqueuing and wait for .CKAccountChanged (cloud-sync-diag.md)
    let retryable: Set<CKError.Code> = [
        .networkUnavailable, .networkFailure, .serviceUnavailable,
        .requestRateLimited, .zoneBusy
    ]

    for attempt in 0..<attempts {
        do {
            try await cloudKit.save(record)
            return
        } catch let error as CKError where retryable.contains(error.code) {
            // Server-supplied wait when it sent one, exponential backoff otherwise
            let delay = error.retryAfterSeconds ?? pow(2.0, Double(attempt))
            try await Task.sleep(for: .seconds(delay))
        }
    }
    throw SyncError.maxRetriesExceeded
}
```

## Sync State Indicators

Always show users the sync state:

```swift
enum SyncState {
    case synced       // ✓ (checkmark)
    case pending      // ↻ (arrows)
    case conflict     // ⚠ (warning)
    case offline      // ☁ with X
}

// In SwiftUI
HStack {
    Text(item.title)
    Spacer()
    SyncIndicator(state: item.syncState)
}
```

## Entitlement Checklist

Before sync will work:

1. **Xcode → Signing & Capabilities**
   - ✓ iCloud capability added
   - ✓ CloudKit checked (for CloudKit)
   - ✓ iCloud Documents checked (for iCloud Drive)
   - ✓ Container selected/created

2. **Apple Developer Portal**
   - ✓ App ID has iCloud capability
   - ✓ CloudKit container exists (for CloudKit)

3. **CloudKit Console (before App Store submission)**
   - ✓ Schema deployed to Production (record types, fields, indexes)
   - ✓ Verify queries on a TestFlight build, which runs against Production

4. **Device**
   - ✓ Signed into iCloud
   - ✓ iCloud Drive enabled (Settings → [Name] → iCloud)

## Large Dataset Sync

When syncing 10,000+ records, naive approaches cause timeouts and launch slowdowns.

### Initial Sync Strategy

```swift
// ❌ WRONG: Fetch everything at once
let allRecords = try await database.fetchAll()
syncEngine.state.add(pendingRecordZoneChanges: allRecords.map { .saveRecord($0.recordID) })

// ✅ CORRECT: Batch initial sync
func performInitialSync(batchSize: Int = 200) async throws {
    var page = try await database.records(
        matching: query, desiredKeys: nil, resultsLimit: batchSize
    )

    while true {
        // Process batch
        try await localStore.saveBatch(page.matchResults.compactMap { try? $0.1.get() })

        guard let cursor = page.queryCursor else { break }
        page = try await database.records(
            continuingMatchFrom: cursor, desiredKeys: nil, resultsLimit: batchSize
        )
    }
}
```

### Incremental Sync (After Initial)

CKSyncEngine handles incremental sync automatically — it fetches only changes since the last sync token. Ensure you persist `stateSerialization` so the engine doesn't re-fetch everything on next launch.

### CKSyncEngine change-batch cap (250 records)

Each request the engine sends is bounded by a **server limit of 250 records — saves plus deletes combined**. A hand-assembled batch that exceeds it fails the whole request with `CKError.limitExceeded`. In `nextRecordZoneChangeBatch(_:syncEngine:)`, build the batch with the failable initializer that stops at the limit instead of assembling one yourself — the remainder stays in `pendingRecordZoneChanges` and the engine requests it in the next batch.

```swift
func nextRecordZoneChangeBatch(
    _ context: CKSyncEngine.SendChangesContext,
    syncEngine: CKSyncEngine
) async -> CKSyncEngine.RecordZoneChangeBatch? {
    let changes = syncEngine.state.pendingRecordZoneChanges
        .filter { context.options.scope.contains($0) }
    // Failable async init — stops when the 250-record cap is reached.
    return await CKSyncEngine.RecordZoneChangeBatch(pendingChanges: changes) { recordID in
        self.record(for: recordID)   // CKRecord to save, or nil to skip
    }
}
```

This cap is a server-side limit (applies on every OS version), not new-in-27 API — it was merely undocumented before. The 200-record `resultsLimit` in the initial-sync **query** above is a fetch limit on a different axis; it sits under 250 by coincidence, not because one bound implies the other.

### Performance Guidelines

The sizes are rules of thumb, not CloudKit limits. Time the initial sync on a device with a realistic dataset, and move down a row if it's too slow.

| Dataset Size | Strategy | Notes |
|-------------|----------|-------|
| < 1,000 records | Default CKSyncEngine | Works out of the box |
| 1,000–10,000 | Batch initial sync | 200-record batches, show progress UI |
| 10,000+ | Pagination + background | Use BGProcessingTask for initial sync |
| 100,000+ | Server-side filtering | Only sync what user needs, lazy-load rest |

**Key insight**: Initial sync is the bottleneck. After initial sync, CKSyncEngine's incremental approach handles large datasets efficiently because it only fetches deltas.

## Pressure Scenarios

### Scenario 1: "Just skip conflict handling for v1"

**Situation**: Deadline pressure to ship without conflict resolution.

**Risk**: Users WILL edit on multiple devices. Data WILL be lost silently.

**Response**: "Conflict handling has to be in v1. Without it, edits from a second device are overwritten silently, and nobody can recover them afterward."

### Scenario 2: "Sync on app launch is enough"

**Situation**: Avoiding continuous sync complexity.

**Risk**: Users expect changes to appear within seconds, not on next launch.

**Response**: Use CKSyncEngine or SwiftData which handle continuous sync automatically.

## Related Skills

- `skills/cloudkit-ref.md` — Complete CloudKit API reference
- `skills/icloud-drive-ref.md` — File-based sync with NSFileCoordinator
- `skills/cloud-sync-diag.md` — Debugging sync failures
- `skills/storage.md` — Choosing where to store data locally
