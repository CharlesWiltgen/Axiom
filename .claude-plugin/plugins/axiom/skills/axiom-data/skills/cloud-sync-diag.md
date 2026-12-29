
# iCloud Sync Diagnostics

## Overview

**Core principle** Look for the cause of a sync problem in account/entitlement setup, network connectivity, and sync-timing expectations before you suspect iCloud itself.

## Red Flags — Suspect Cloud Sync Issue

If you see ANY of these:
- **Nothing EVER syncs, no errors, console silent** → check `cloudKitContainerOptions` FIRST on any store description you construct yourself (custom URL, named configuration, extra store). Without it that description silently behaves like a plain `NSPersistentContainer` and mirrors nothing. The container's own default description needs nothing — it is matched to the first CloudKit container in your entitlements automatically. Diagnose it before anything else.
- **An app and its widget or other extension share the store** → only one process may mirror it, normally the app. If both load it with CloudKit options, setup can fail with "there is another instance of this persistent store actively syncing with CloudKit in this process", even though they are separate processes (Apple TN3164). In the extension, set `cloudKitContainerOptions = nil` (the default description gets them automatically) and keep `NSPersistentHistoryTrackingKey` and `NSPersistentStoreRemoteChangeNotificationPostOptionKey` on; each side observes `.NSPersistentStoreRemoteChange` and reads the persistent history to stay current.
- **Works in dev, fails in TestFlight/App Store** → CloudKit schema not deployed to Production. Production rejects record types and fields the deployed schema doesn't have — `CKError.invalidArguments` when saving an undeployed type or field ("… in production schema") or querying a field that isn't marked queryable, and `CKError.unknownItem` when querying an undeployed type. Not a storage problem. Named signature — recognize it instantly, do not chase it as a quota or network bug.
- Files/data not appearing on other devices
- "iCloud account not available" errors
- Persistent sync conflicts
- CloudKit quota exceeded
- Upload/download stuck at 0%
- Works on simulator but not device
- Works on WiFi but not cellular

❌ **FORBIDDEN** "iCloud is broken, we should build our own sync"
- Building reliable sync is incredibly complex
- Your own sync still needs the account, network, and conflict handling you're debugging now

---

## Mandatory First Steps

**ALWAYS check these FIRST** (before changing code):

#### 0. Confirm the container is actually CloudKit-backed (Core Data)

For `NSPersistentCloudKitContainer`, mirroring is OFF on every store description you build yourself until it carries `cloudKitContainerOptions`. Omit it and that store loads fine, saves locally, raises no error, and syncs nothing. The container's own default description is matched to the first CloudKit container in your entitlements for you. This is the first thing to verify when "it never synced once."

```swift
let container = NSPersistentCloudKitContainer(name: "Model")
let description = container.persistentStoreDescriptions.first!

// ❌ MISSING THIS LINE on a description you constructed = silent no-op. It looks
// like a plain NSPersistentContainer. (Redundant but harmless on the default one.)
description.cloudKitContainerOptions = NSPersistentCloudKitContainerOptions(
    containerIdentifier: "iCloud.com.example.app"
)

// Required for mirroring:
description.setOption(true as NSNumber, forKey: NSPersistentHistoryTrackingKey)

// Required only if you consume remote changes in the UI:
description.setOption(true as NSNumber, forKey: NSPersistentStoreRemoteChangeNotificationPostOptionKey)

// Verify after loadPersistentStores — nil on a description you constructed
// yourself means this store mirrors nothing:
assert(description.cloudKitContainerOptions != nil, "Store is not CloudKit-backed")
```

```swift
// 1. Check iCloud account status
func checkICloudStatus() async {
    // iCloud Drive only: nil also means document syncing is off, and Apple says
    // not to use this token to check sign-in for CloudKit
    if FileManager.default.ubiquityIdentityToken == nil {
        print("⚠️ iCloud Drive unavailable to this app")
    }

    // CloudKit: only accountStatus() answers "signed in?"
    let container = CKContainer.default()
    do {
        let status = try await container.accountStatus()
        switch status {
        case .available:
            print("✅ CloudKit available")
        case .noAccount:
            print("❌ No iCloud account")
        case .restricted:
            print("❌ iCloud restricted (parental controls?)")
        case .couldNotDetermine:
            print("⚠️ Could not determine status")
        case .temporarilyUnavailable:
            print("⚠️ Signed in, but not ready for CloudKit: keep cached data, wait for .CKAccountChanged")
        @unknown default:
            print("⚠️ Unknown status")
        }
    } catch {
        print("Error checking CloudKit: \(error)")
    }
}

// 2. Check entitlements (iCloud Drive; a CloudKit-only app has no ubiquity container)
@concurrent func checkEntitlements() async {  // The first url(…) call can block: stay off the main thread
    // Verify the iCloud Documents container exists
    if let containerURL = FileManager.default.url(
        forUbiquityContainerIdentifier: nil
    ) {
        print("✅ iCloud Drive container: \(containerURL)")
    } else {
        print("❌ No iCloud Drive container, or iCloud is unavailable")
        print("Check Xcode → Signing & Capabilities → iCloud → iCloud Documents")
    }
}

// 3. Check network connectivity
func checkConnectivity() {
    // Use NWPathMonitor or similar
    print("Network: Check if device has internet")
    print("Try on different networks (WiFi, cellular)")
}

// 4. Check device storage
func checkStorage() {
    let homeURL = URL(fileURLWithPath: NSHomeDirectory())
    if let values = try? homeURL.resourceValues(forKeys: [
        .volumeAvailableCapacityKey
    ]) {
        let available = values.volumeAvailableCapacity ?? 0
        print("Available space: \(available / 1_000_000) MB")

        if available < 100_000_000 {  // <100 MB, a rule of thumb
            print("⚠️ Low storage may prevent sync")
        }
    }
}
```

---

## Decision Tree

### CloudKit Sync Issues

```
CloudKit data not syncing?

├─ Account unavailable?
│   ├─ Check: try await container.accountStatus()
│   ├─ .noAccount → User not signed into iCloud
│   ├─ .restricted → Parental controls or corporate restrictions
│   └─ .temporarilyUnavailable → Signed in, but the account isn't ready for CloudKit; wait for .CKAccountChanged
│
├─ CKError.quotaExceeded?
│   └─ CloudKit storage quota — whose depends on the database
│       ├─ Private → the user's iCloud: prompt them to free or buy storage
│       ├─ Shared → the zone owner's iCloud: only the owner can free space
│       └─ Public → your container's: users can't fix it; you do
│
├─ Worked from Xcode, fails in TestFlight or the App Store?
│   └─ NOT quotaExceeded — Production schema was never deployed
│       1. Save of an undeployed type or field → CKError.invalidArguments ("… in production schema")
│       2. Query on an undeployed record type → CKError.unknownItem
│       3. Query on a field that isn't marked queryable → CKError.invalidArguments
│       → Compare schemas in CloudKit Console. Have the release owner review and approve any deployment.
│
├─ CKError.networkUnavailable?
│   └─ No internet connection
│       → Check WiFi/cellular
│       → Test on different network
│
├─ CKError.serverRecordChanged (conflict)?
│   └─ Concurrent modifications
│       → Implement conflict resolution
│       → Use savePolicy correctly
│
└─ SwiftData not syncing?
    ├─ Check ModelConfiguration CloudKit setup
    ├─ Verify private database only (no public/shared)
    └─ Check for @Attribute(.unique) (not supported with CloudKit)
```

### iCloud Drive Sync Issues

```
iCloud Drive files not syncing?

├─ File not uploading?
│   ├─ Check: url.resourceValues(.ubiquitousItemIsUploadingKey)
│   ├─ Check: url.resourceValues(.ubiquitousItemUploadingErrorKey)
│   └─ Error details will indicate issue
│
├─ File not downloading?
│   ├─ Not requested? → startDownloadingUbiquitousItem(at:)
│   ├─ Check: url.resourceValues(.ubiquitousItemDownloadingErrorKey)
│   └─ May need manual download trigger
│
├─ File has conflicts?
│   ├─ Check: url.resourceValues(.ubiquitousItemHasUnresolvedConflictsKey)
│   └─ Resolve with NSFileVersion
│
└─ Files not appearing on other device?
    ├─ Check iCloud account on both devices (same account?)
    ├─ Check entitlements match on both
    ├─ Wait (sync not instant, can take minutes)
    ├─ Check Settings → [Name] → iCloud → Drive → Sync this iPhone is on
    └─ Check Settings → [Name] → iCloud → See All (next to Saved to iCloud) → [App] is on
```

---

## Common CloudKit Errors

### CKError.accountTemporarilyUnavailable

**Cause**: The iCloud account is signed in but isn't ready to support CloudKit operations (CloudKit SDK). A signed-out user's account status is `.noAccount` (operations fail with `.notAuthenticated`), and an outage is `serviceUnavailable`.

**Fix**: keep cached data, stop enqueuing operations, and retry once `.CKAccountChanged` reports `.available`:
```swift
if error.code == .accountTemporarilyUnavailable {
    // Keep cached data and enqueue nothing until the account is ready again
    let accountChanges = NotificationCenter.default.notifications(named: .CKAccountChanged)
    if try await container.accountStatus() != .available {
        for await _ in accountChanges {
            if try await container.accountStatus() == .available { break }
        }
    }
    try await retryOperation()
}
```

### CKError.quotaExceeded

**Cause**: Out of CloudKit storage: the user's iCloud (private database), the zone owner's (shared database), or your container's (public database). Apple documents this code as a storage error only.

**Diagnosis** — check the underlying error before alerting, and rule out the undeployed-schema failure first (it is a different error, see below):

```swift
// The underlying error, when present, can say more:
if let info = error.userInfo[NSUnderlyingErrorKey] as? NSError {
    print("Underlying reason:", info.localizedDescription)
}

// Alert only for the private database: a participant can't free the zone owner's
// storage, and nobody but you can fix the public database's
if error.code == .quotaExceeded, database.databaseScope == .private {
    showAlert(
        title: "iCloud Storage Full",
        message: "Please free up space in Settings → [Name] → iCloud → Storage"
    )
}
```

**Do not confuse this with an undeployed schema.** When a released build fails against a Production schema that was never deployed, the server rejects the record type or the field — `CKError.invalidArguments` when saving an undeployed type or field ("Cannot create or modify field 'X' in record 'Y' in production schema") or querying a field that isn't marked queryable, `CKError.unknownItem` when querying an undeployed type. Apple documents the code only for the field save (TN3164); treat the others as the codes seen in practice rather than a guarantee. `CKModifyRecordsOperation`'s overall result and Core Data mirroring report save errors as `CKError.partialFailure`: read `partialErrorsByItemID` for the real code. The Production Crisis Scenario below covers the dev-vs-prod path.

### CKError.serverRecordChanged

**Cause**: Record modified on server since your last fetch, or saved without fetching it at all.

**Diagnosis — check the simple fix FIRST**:
```swift
// ❌ WRONG: Saving without fetching the existing record
// The new CKRecord has no change tag, so the server rejects EVERY such save
let record = CKRecord(recordType: "Note", recordID: existingID)
record["title"] = "Updated"
_ = try await database.save(record)  // Throws serverRecordChanged; the server keeps its version

// ✅ FIX: Fetch-then-modify-then-save
let latest = try await database.record(for: existingID)  // Get latest
latest["title"] = "Updated"  // Modify the fetched record
_ = try await database.save(latest)  // Save with correct changeTag
```

**If fetch-then-save doesn't fix it** (true concurrent edits from multiple devices):
```swift
if error.code == .serverRecordChanged,
   let serverRecord = error.serverRecord,
   let clientRecord = error.clientRecord {
    // Merge into serverRecord: it has the current change tag, so saving any other
    // copy conflicts again. Only needed for real multi-device conflicts
    let merged = mergeRecords(server: serverRecord, client: clientRecord)
    _ = try await database.save(merged)
}
```

### CKError.networkUnavailable

**Cause**: No internet connection

**Fix**:
```swift
if error.code == .networkUnavailable {
    // Queue for retry when online
    queueOperation(for: .whenOnline)

    // Or show offline indicator
    showOfflineIndicator()
}
```

### Silent Data Loss in Batch Operations

**Symptom**: Sync appears to work but records silently disappear or fail to save.

**Common causes**:

| Cause | Symptom | Fix |
|-------|---------|-----|
| Record size > 1 MB (assets don't count) | That record's save fails; lost if you don't read its error | Split large data into CKAsset |
| Batch partial failure | Some records save, others fail unnoticed | Check `perRecordSaveBlock` for per-record errors |
| `.allKeys` or `.changedKeys` save policy | Overwrites newer server values with no conflict error | Save with `.ifServerRecordUnchanged` and merge conflicts |
| Asset field left out of `desiredKeys` | Record syncs but CKAsset content missing | Include the asset field in `desiredKeys`, or leave it `nil` to fetch every field |

**Diagnosis**:
```swift
// ❌ WRONG: Batch save with no per-record error handling
let operation = CKModifyRecordsOperation(recordsToSave: records)
operation.modifyRecordsResultBlock = { result in
    // Record failures reach here only as one .partialFailure; checking for
    // success alone hides which records failed (error.partialErrorsByItemID)
}

// ✅ CORRECT: Check each record individually
let operation = CKModifyRecordsOperation(recordsToSave: records)
operation.perRecordSaveBlock = { recordID, result in
    switch result {
    case .success:
        print("✅ Saved: \(recordID)")
    case .failure(let error):
        print("❌ Failed: \(recordID) — \(error)")
        // Log for retry — this record was silently lost otherwise
    }
}
```

---

### CKSyncEngine batch cap — CKError.limitExceeded

**Symptom**: A CKSyncEngine send fails with `CKError.limitExceeded` during heavy initial or bulk sync.

**Cause**: A single change batch exceeded the server's **250-record cap (saves + deletes combined)**.

**Fix**: Never hand-assemble a batch. In `nextRecordZoneChangeBatch(_:syncEngine:)` use `CKSyncEngine.RecordZoneChangeBatch(pendingChanges:recordProvider:)` — its failable async init stops at the cap and leaves the remainder in `pendingRecordZoneChanges`. Applies on every OS version; the cap was undocumented before 27. See `cloud-sync` → "CKSyncEngine change-batch cap".

### Server-side asset import errors `OS27`

Errors specific to `CKAsset(importing:)` (Photos → CloudKit server copy). See `cloudkit-ref` → "Server-side asset copy".

| Error | Code | Meaning | Fix |
|-------|------|---------|-----|
| `CKError.unknownItem` | 11 | Source asset no longer on the server | Re-export from Photos; do not reuse a stale `ExportedAssetID` |
| `CKError.assetNotAvailable` | 35 | `ExportedAssetID` invalid or expired (valid days only, device-bound) | Re-export just before save; never persist or transmit the ID |
| `PHPhotosError.requestNotSupportedForAsset` | 3306 | Photo library is local-only (not cloud-enabled) | Require iCloud Photos; fall back to a local file-URL CKAsset |
| `PHPhotosError.missingResource` | 3303 | The resource has no CloudKit asset (for example a thumbnail derivative) | Export the original resource instead |

---

## Common iCloud Drive Errors

### Upload Errors

```swift
// ✅ Check upload error
func checkUploadError(url: URL) {
    let values = try? url.resourceValues(forKeys: [
        .ubiquitousItemUploadingErrorKey
    ])

    if let error = values?.ubiquitousItemUploadingError {
        print("Upload error: \(error.localizedDescription)")

        if (error as? CocoaError)?.code == .ubiquitousFileNotUploadedDueToQuota {
            print("iCloud storage full")
        }
    }
}
```

### Download Errors

```swift
// ✅ Check download error
func checkDownloadError(url: URL) {
    let values = try? url.resourceValues(forKeys: [
        .ubiquitousItemDownloadingErrorKey
    ])

    if let error = values?.ubiquitousItemDownloadingError {
        print("Download error: \(error.localizedDescription)")

        // Common errors:
        // - Network unavailable
        // - Account unavailable
        // - File deleted on server
    }
}
```

---

## Debugging Patterns

### Pattern 1: CloudKit Operation Not Completing

**Symptom**: Save/fetch never completes, no error

**Diagnosis**:
```swift
// Add timeout
Task {
    do {
        _ = try await withTimeout(seconds: 30) {
            try await database.save(record)
        }
    } catch {
        print("Save failed or timed out: \(error)")
    }
}

// Log operation lifecycle
operation.database = database
operation.completionBlock = {
    print("Operation completed")
}
operation.qualityOfService = .userInitiated

// Check if operation was cancelled
if operation.isCancelled {
    print("Operation was cancelled")
}
```

**Common causes**:
- No network connectivity
- Account issues
- Operation cancelled prematurely

### Pattern 2: SwiftData CloudKit Not Syncing

**Symptom**: SwiftData saves locally but doesn't sync

**Diagnosis**:
```swift
// 1. Verify CloudKit configuration
let config = ModelConfiguration(
    cloudKitDatabase: .private("iCloud.com.example.app")
)

// 2. Check for incompatible attributes
// ❌ @Attribute(.unique) not supported with CloudKit
@Model
class Task {
    @Attribute(.unique) var id: UUID  // ← Remove this
    var title: String

    init(id: UUID, title: String) {
        self.id = id
        self.title = title
    }
}
```

Removing `.unique` means duplicates CAN appear. Replace enforcement with convergent dedup-on-import — see Pattern 3.

```swift
// 3. Check all properties have defaults or are optional
@Model
class Task {
    var title: String = ""  // ✅ Has default
    var dueDate: Date?      // ✅ Optional

    init(title: String = "", dueDate: Date? = nil) {
        self.title = title
        self.dueDate = dueDate
    }
}
```

### Pattern 3: Deterministic Dedup-on-Import (no unique constraints)

**Symptom**: Same logical record appears more than once across devices. CloudKit cannot enforce uniqueness, so concurrent first-launch imports each create their own copy.

**Why a naive "delete duplicates" pass fails**: each device picks a different winner (e.g. "keep the newest" — clocks differ; "keep the first I saw" — order differs), so devices delete each other's survivors and the duplicates resurrect on the next sync. The fix is a **convergent dedup**: every device must independently compute the SAME winner from the data alone.

```swift
// Run on remote-change notification, after merging incoming changes.
// 1. Group by a stable BUSINESS key (not the CloudKit recordID — those differ).
let groups = Dictionary(grouping: allRecords, by: \.businessKey)

for (_, dupes) in groups where dupes.count > 1 {
    // 2. Elect a winner deterministically — same input → same winner on EVERY device.
    //    Use a stable tiebreaker (UUID string), never a clock or local insertion order.
    let winner = dupes.min { $0.stableID.uuidString < $1.stableID.uuidString }!

    // 3. Merge field values from losers into the winner (don't lose user edits).
    for loser in dupes where loser.stableID != winner.stableID {
        winner.merge(from: loser)
        context.delete(loser)
    }
}
try context.save()  // Deletions propagate; every device converged on the same winner.
```

**Rules that make it converge**: (1) group by business key, (2) elect with a deterministic tiebreaker derived from record data (not `Date` or local order), (3) merge losers' fields into the winner before deleting. Idempotent — running it twice changes nothing.

### Pattern 4: File Coordinator Deadlock

**Symptom**: File operations hang

**Diagnosis**:
```swift
// ❌ WRONG: Nested coordination with a second coordinator — hangs
coordinator.coordinate(writingItemAt: url, options: [], error: nil) { newURL in
    // A different coordinator instance has a different purpose identifier, so it
    // waits for this outer write to finish — which cannot happen until this block
    // returns. (The *same* instance never blocks itself.)
    let anotherCoordinator = NSFileCoordinator()
    var innerError: NSError?
    anotherCoordinator.coordinate(writingItemAt: newURL, options: [], error: &innerError) { innerURL in
        try? data.write(to: innerURL)  // ← never reached
    }
}

// ✅ CORRECT: One coordinator per operation
var coordinationError: NSError?
var writeError: Error?
coordinator.coordinate(writingItemAt: url, options: [], error: &coordinationError) { newURL in
    // Direct file operations only. The accessor can't throw, so carry the error out
    do { try data.write(to: newURL) } catch { writeError = error }
}
if let coordinationError { throw coordinationError }
if let writeError { throw writeError }
```

### Pattern 5: Conflicts Not Resolving

**Symptom**: Conflicts persist even after resolution

**Diagnosis**:
```swift
// ❌ WRONG: Not marking as resolved
let conflicts = NSFileVersion.unresolvedConflictVersionsOfItem(at: url)
for conflict in conflicts ?? [] {
    // Missing: conflict.isResolved = true
}

// ✅ CORRECT: Once the current file holds the content to keep, mark resolved and
// remove the other versions, inside a coordinated write (Apple: always coordinate removal)
var coordinationError: NSError?
var removeError: Error?
NSFileCoordinator().coordinate(writingItemAt: url, options: [], error: &coordinationError) { newURL in
    for conflict in conflicts ?? [] {
        conflict.isResolved = true
    }
    do { try NSFileVersion.removeOtherVersionsOfItem(at: newURL) } catch { removeError = error }
}
if let coordinationError { throw coordinationError }
if let removeError { throw removeError }
```

---

## Production Crisis Scenario

**SYMPTOM**: Users report data not syncing after app update

**DIAGNOSIS STEPS** (run in order):

1. **Check account status**:
   ```swift
   // On affected device — CloudKit
   let status = try await CKContainer.default().accountStatus()
   // .noAccount? → Not signed in

   // iCloud Drive
   let token = FileManager.default.ubiquityIdentityToken
   // nil? → Not signed in, or iCloud Drive is off
   ```

2. **Verify entitlements unchanged**:
   - Compare old vs new build entitlements
   - Verify container IDs match

3. **Check for breaking changes**:
   - Did CloudKit schema change?
   - Did ubiquitous container ID change?
   - Are old and new versions compatible?

4. **Test on clean device**:
   - Use a dedicated test device with no app data. Keep the affected device intact.
   - Sign into iCloud with a test account
   - Install app
   - Does sync work on fresh install?

**COMMON ROOT CAUSES**:
- Entitlements changed/corrupted in build
- CloudKit container ID mismatch
- Breaking schema changes
- Account restrictions (new parental controls, etc.)

**FIX**:
- Verify entitlements in build
- Test migration path from old version
- Add better error handling and user messaging

---

## Monitoring

### CloudKit Console (recommended - WWDC 2024)

**Access**: https://icloud.developer.apple.com/dashboard

**Monitor**:
- Error rates, grouped by platform or operation
- Latency
- Usage: storage by records and assets, active users, devices
- Request volume

**Set alerts for** (the alert metrics are Requests, Errors, and Error Rate):
- A high error rate, filtered to the platform or operation you care about
- A jump in the number of errors after a release
- A jump in requests, which can mean a sync loop

### Client-Side Logging

```swift
// ✅ Log all CloudKit operations
extension CKDatabase {
    func saveWithLogging(_ record: CKRecord) async throws {
        print("Saving record: \(record.recordID)")
        let start = Date()

        do {
            _ = try await self.save(record)
            let duration = Date().timeIntervalSince(start)
            print("✅ Saved in \(duration)s")
        } catch let error as CKError {
            print("❌ Save failed: \(error.code), \(error.localizedDescription)")
            throw error
        }
    }
}
```

---

## Quick Diagnostic Checklist

```swift
func diagnoseCloudSyncIssue() async {
    print("=== Cloud Sync Diagnosis ===")

    // 1. Account
    await checkICloudStatus()

    // 2. Entitlements
    await checkEntitlements()

    // 3. Network
    checkConnectivity()

    // 4. Storage
    checkStorage()

    // 5. For CloudKit
    let container = CKContainer.default()
    do {
        let status = try await container.accountStatus()
        print("CloudKit status: \(status)")
    } catch {
        print("CloudKit error: \(error)")
    }

    // 6. For iCloud Drive. The lookup can block, so resolve it off the main thread
    // (nonisolated getICloudContainerURL() is in icloud-drive-ref.md)
    if let url = await Task.detached(operation: { getICloudContainerURL() }).value {
        let values = try? url.resourceValues(forKeys: [
            .ubiquitousItemDownloadingErrorKey,
            .ubiquitousItemUploadingErrorKey
        ])
        print("Download error: \(values?.ubiquitousItemDownloadingError?.localizedDescription ?? "none")")
        print("Upload error: \(values?.ubiquitousItemUploadingError?.localizedDescription ?? "none")")
    }

    print("=== End Diagnosis ===")
}
```

---

## Related Skills

- `skills/cloudkit-ref.md` — CloudKit implementation details
- `skills/icloud-drive-ref.md` — iCloud Drive implementation details
- `skills/storage.md` — Choose sync approach
