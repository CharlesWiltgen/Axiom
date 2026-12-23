# GRDB Across App Groups

## Overview

Sharing a GRDB (SQLite) database across the main app and its widgets, extensions, or Live Activities is one of the most dangerous patterns in iOS. GRDB's own docs are blunt about this:

> "Preventing errors that may happen due to database sharing is difficult. It is extremely difficult on iOS. And it is almost impossible to test."

And:

> "Always consider sharing plain files, or any other inter-process communication technique, before sharing an SQLite database."

The default failure modes are nasty: the OS terminates apps for holding SQLite locks during suspension (`0xDEAD10CC` in the crash log), widgets can't open the database while the device is locked unless Data Protection is exactly right, and `ValueObservation` silently never sees writes from other processes so widgets show stale data forever.

**Core principle** First, prefer not to. If you must share, follow every step in this skill — there are no optional ones. Skipping even one produces crashes that work fine in development and fail only in production.

## When to Use

Use this skill when you see any of these prompts or symptoms:

- "My widget shows stale data from the app's database"
- "My Live Activity can't open the database while the device is locked"
- "App keeps getting killed with `0xDEAD10CC` in crash logs"
- "I'm building a widget that reads from the app's GRDB store — how do I set it up safely?"
- "Why does my widget see different data than the app?"
- "App works in dev but crashes after TestFlight upload"
- "SQLite error 10 (`SQLITE_IOERR`) only on locked devices"
- "Two processes hit `SQLITE_BUSY` and never recover"

This skill is a different symptom class from `grdb-performance.md`. Performance fires on "query slow"; this one fires on "process boundary violated."

## 1 — First, prefer not to

GRDB's authors are emphatic: sharing a live SQLite database across processes on iOS is the hard path. There are easier patterns that solve the same user-visible problem.

#### Snapshot file pattern
The app owns the live database. When data changes, the app writes a derived snapshot to the App Group container — `.json`, `.plist`, or a separate read-only `.sqlite` file containing only what the widget needs. The widget reads the snapshot. No locking, no Data Protection edge cases, no `0xDEAD10CC`.

```swift
// In the app, after a relevant write
let snapshot = WidgetSnapshot(items: top10Items)
let url = appGroupURL.appending(path: "widget-snapshot.json")
try JSONEncoder().encode(snapshot).write(to: url, options: .atomic)
WidgetCenter.shared.reloadTimelines(ofKind: "TopItems")
```

#### WidgetCenter timeline reloads
For widgets, the only thing that matters is the timeline. The app can compute the next N entries on its own connection and hand them to WidgetKit. The widget extension doesn't need the database at all.

#### `UserDefaults(suiteName:)` or `NSUbiquitousKeyValueStore`
For small datasets (a few dozen items), shared `UserDefaults` keyed by the App Group identifier is dramatically simpler. No PRAGMAs, no Data Protection, no suspension defense. Keep it small on principle — Apple documents a 1 MB total for `NSUbiquitousKeyValueStore`, and while app-group `UserDefaults` has no such published cap, a store of that shape is not what either API is for.

#### Darwin notifications + re-fetch on app side
If the widget needs to *cause* a refresh in the app, post a Darwin notification from the widget and let the app respond when it's next active. The widget itself never opens the database.

If none of these alternatives fits — the widget genuinely needs ad-hoc queries against the live data, or a Live Activity must update from background fetch — continue. The rest of this skill assumes you've ruled out the snapshot pattern and decided you must share.

## 2 — Mandatory setup

#### App Groups entitlement

Every target that touches the database — main app, every extension, every widget, every Live Activity — must have the App Groups entitlement, and they must all list the *same* group identifier.

In `*.entitlements` for each target:

```xml
<key>com.apple.security.application-groups</key>
<array>
    <string>group.com.example.app</string>
</array>
```

Missing this on any iOS target produces `nil` from the container URL lookup. (On macOS the lookup returns a URL even for an invalid group.) Code that then falls back to the target's own sandbox opens a different (empty) database file. This is the most common cause of "widget shows different data."

#### Container URL resolution

```swift
let groupID = "group.com.example.app"

guard let containerURL = FileManager.default
    .containerURL(forSecurityApplicationGroupIdentifier: groupID)
else {
    fatalError("App Group container missing — entitlement not configured")
}
```

#### Dedicated subdirectory

Do not place the database at the root of the container. SQLite's `-wal` and `-shm` sidecar files live next to the main `.db` file, and the container root often contains other shared resources. Create a subdirectory.

```swift
let dbDirectory = containerURL.appending(path: "Database", directoryHint: .isDirectory)
try FileManager.default.createDirectory(at: dbDirectory, withIntermediateDirectories: true)
let dbURL = dbDirectory.appending(path: "shared.sqlite")
```

This also makes it easier to apply Data Protection to all three files in one place (see §4).

**If your shared DB contains an FTS5 index:** sync triggers (`sqlite-fts-ref.md` §5) are schema objects, so they fire for every SQL writer in every process. The hazard is ordering: a process that writes the source table before the app's migration has created the FTS table and its triggers mirrors nothing into the index, and it drifts from that point on. Run the same versioned migration in every process before it writes (see `database-migration.md`).

## 3 — Mandatory PRAGMAs and configuration

#### Use `DatabasePool`, not `DatabaseQueue`

`DatabasePool` is GRDB's recommended choice for multi-process sharing. It enables WAL automatically and supports concurrent reads while a writer holds the write transaction. A `DatabaseQueue` with `config.journalMode = .wal` also works, but serializes every operation in the current process. A `DatabaseQueue` on an app-group container without WAL is a defect: a write in one process locks out reads in every other. Use `DatabasePool`.

#### Persistent WAL is non-negotiable

A read-only connection can fail with `SQLITE_CANTOPEN` when the `-wal` and `-shm` files are missing, and SQLite may delete them when the last connection closes. The fix is to tell SQLite to keep the WAL file around persistently using `SQLITE_FCNTL_PERSIST_WAL`.

```swift
import GRDB
import SQLite3

var config = Configuration()

// Wait up to 5s on lock contention before surfacing SQLITE_BUSY to the caller.
// This is GRDB's typed wrapper — prefer it over `PRAGMA busy_timeout`.
config.busyMode = .timeout(5)

config.prepareDatabase { db in
    // Keep -wal and -shm files on disk so read-only processes can attach.
    // The block also runs on DatabasePool's read-only readers; skip those.
    if !db.configuration.readonly {
        var flag: CInt = 1
        let code = withUnsafeMutablePointer(to: &flag) { ptr -> CInt in
            sqlite3_file_control(db.sqliteConnection, nil, SQLITE_FCNTL_PERSIST_WAL, ptr)
        }
        guard code == SQLITE_OK else {
            throw DatabaseError(resultCode: ResultCode(rawValue: code))
        }
    }

    // NORMAL — not EXCLUSIVE. EXCLUSIVE would lock out every other process.
    try db.execute(sql: "PRAGMA locking_mode = NORMAL")
}
```

#### `locking_mode = NORMAL` (never `EXCLUSIVE`)

`EXCLUSIVE` is a performance optimization for single-process apps that hold the database open for their entire lifetime. It claims the lock and never releases it. Every statement in a second process then fails with `SQLITE_BUSY`, and a busy timeout only delays the error. GRDB's own open fails too, because it reads the schema. For shared databases this PRAGMA is forbidden.

#### `busyMode = .timeout(5)`

Without a busy timeout, the moment two processes contend on a write, the loser gets `SQLITE_BUSY` immediately. With a timeout, SQLite quietly retries inside the C library for up to N seconds before surfacing the error. `Configuration.busyMode = .timeout(5)` is GRDB's typed wrapper — prefer it over `PRAGMA busy_timeout = 5000` because it integrates with GRDB's connection lifecycle. You still need application-level retry (see §8) for cases where the timeout expires.

#### Enable suspension notifications

```swift
config.observesSuspensionNotifications = true
```

This is the GRDB hook that integrates with the suspension-defense pattern in §5. Set it now and finish the wiring in §5.

#### Apply `PRAGMA optimize` from `grdb-performance.md` §4

Shared DBs especially benefit from `PRAGMA optimize` discipline: widget and extension readers can't refresh the planner's statistics (they have no write opportunity to trigger auto-analyze). The writer process must maintain stats on behalf of all readers. Apply the on-open `PRAGMA optimize` hookup from `grdb-performance.md` §4 in your writer process, and run periodic `PRAGMA optimize` on background transitions.

## 4 — Data Protection

iOS encrypts files in the App Group container according to a per-file Data Protection class. SQLite uses three files — `.db`, `.db-wal`, and `.db-shm` — and **all three must have the same protection class**, because a reader needs all of them. If any is inaccessible while the device is locked, GRDB documents `SQLITE_IOERR` (10) or `SQLITE_AUTH` (23).

#### Four protection classes

| Class | Accessible when |
|--------|----------|
| `.complete` | Device is unlocked |
| `.completeUnlessOpen` | After unlock; open files stay open through lock |
| `.completeUntilFirstUserAuthentication` | After first unlock since boot (the platform default) |
| `.none` | Always |

#### An explicit `.complete` breaks widgets

The platform default is `.completeUntilFirstUserAuthentication`, so a widget reads the shared database while the device is locked, and works out of the box. `.complete` is an opt-in — per-file attributes or the Data Protection entitlement — and then the widget works only until the user auto-locks the device. From then on queries fail with `SQLITE_IOERR` or `SQLITE_AUTH`, the widget shows a blank state, and the user thinks the app is broken.

#### Use `.completeUntilFirstUserAuthentication` for shared databases

This is the right balance: encrypted at rest before the user has ever entered their passcode (e.g., right after reboot), accessible the moment the user unlocks once. Background fetch, widgets, and Live Activities all work as expected after the user unlocks the device.

```swift
let protection: FileProtectionType = .completeUntilFirstUserAuthentication

for suffix in ["", "-wal", "-shm"] {
    let url = URL(filePath: dbURL.path() + suffix)
    guard FileManager.default.fileExists(atPath: url.path()) else { continue }
    try FileManager.default.setAttributes(
        [.protectionKey: protection],
        ofItemAtPath: url.path()
    )
}
```

A fifth class, `.completeWhenUserInactive` (not macOS), is declared in the SDK, but Apple documents no access rule for it. For app-group sharing with widgets, `.completeUntilFirstUserAuthentication` remains the right choice.

Apply this **at first open, and again after anything that recreates the files** (e.g., a `VACUUM INTO` migration): the attribute belongs to the file, not the path. GRDB also suggests protecting the dedicated directory, to cover all database files in one shot.

#### `.complete` is correct for sensitive data — but then no widget access

If your data classification genuinely requires `.complete` (health records, financial credentials), do not share that database with a widget. Use the snapshot pattern from §1 to expose only the safe-to-show-on-lock-screen subset.

## 5 — Suspension defense (`0xDEAD10CC`) [load-bearing]

#### What is `0xDEAD10CC`?

If the app is still holding a SQLite file lock when iOS suspends it, iOS terminates the process. The crash log records `Termination Reason: Namespace RUNNINGBOARD, Code 0xdead10cc` ("dead lock"; some reports print the decimal `3735883980`) — the code lives in that field, not in `Exception Type`, which reads `EXC_CRASH (SIGKILL)`.

This is invisible in development because the debugger prevents suspension. It manifests in TestFlight, App Review, and production — exactly when you can't debug it.

#### The fix has three parts, all mandatory

##### Part 1: Configure GRDB to observe suspension notifications

(Already done in §3.)

```swift
var config = Configuration()
config.observesSuspensionNotifications = true
```

##### Part 2: Post the lifecycle notifications

GRDB doesn't know when your app is about to be suspended — UIKit does. Forward the lifecycle events to the notifications GRDB listens for.

**Critical**: post `suspendNotification` from the **background** transition, not from `resignActive`. `resignActive` fires for transient interruptions (Control Center pull-down, app switcher peek, incoming call) when the app is NOT actually being suspended. Posting `suspendNotification` there aborts in-flight writes every time the user pulls down Notification Center, producing spurious `SQLITE_INTERRUPT` errors.

```swift
// SceneDelegate
import UIKit
import GRDB

func sceneDidEnterBackground(_ scene: UIScene) {
    NotificationCenter.default.post(name: Database.suspendNotification, object: nil)
}

func sceneWillEnterForeground(_ scene: UIScene) {
    NotificationCenter.default.post(name: Database.resumeNotification, object: nil)
}
```

For AppDelegate-based apps without scenes, use `applicationDidEnterBackground` and `applicationWillEnterForeground`. For SwiftUI lifecycle, use `.onChange(of: scenePhase)` — and `.inactive` must be a no-op, not a suspend trigger:

```swift
@Environment(\.scenePhase) private var scenePhase

var body: some Scene {
    WindowGroup { ContentView() }
        .onChange(of: scenePhase) { _, newPhase in
            switch newPhase {
            case .active:
                NotificationCenter.default.post(name: Database.resumeNotification, object: nil)
            case .background:
                NotificationCenter.default.post(name: Database.suspendNotification, object: nil)
            case .inactive:
                break   // Transient — do NOT post suspendNotification here
            @unknown default:
                break
            }
        }
}
```

When GRDB receives `suspendNotification`, it aborts in-flight write transactions and refuses new ones, so the process is not sitting on a write lock when the OS suspends it. When it receives `resumeNotification`, it un-suspends and lets writes proceed again.

If the app uses background modes, post `resumeNotification` from every background callback that uses the database, and `suspendNotification` again before the app is suspended. Otherwise background writes fail with "Database is suspended".

##### Part 3: Catch the interrupt at call sites

While suspended, GRDB refuses new write transactions: `DatabaseError` with `resultCode == .SQLITE_ABORT` (4) and the message "Database is suspended", or `.SQLITE_INTERRUPT` (9) when a statement that was already running gets aborted. Reads keep being served in WAL mode (which §3 mandates); in delete-journal mode suspension blocks them too. Neither error is a failure — they mean "try again when the app is active."

```swift
do {
    try await dbPool.write { db in
        try item.save(db)
    }
} catch let error as DatabaseError
    where error.resultCode == .SQLITE_INTERRUPT
        || error.resultCode == .SQLITE_ABORT
{
    // App was being suspended. Defer the write until resume.
    pendingSave = item
}
```

The catch belongs on the write path first: a read issued while suspended in WAL mode succeeds rather than throwing, so a retry around it never fires.

For `ValueObservation`, suspension itself doesn't cancel an active observation: it notifies again on the first commit after the resume. An observation that reports an error has stopped, though, and nothing restarts it — start it again.

#### Anti-rationalization

"The app works fine in dev. We can ship it and watch the crash reports." No. An app attached to the debugger is never suspended. `0xDEAD10CC` only appears without one: TestFlight, App Review, and production. By the time you see crash reports, real users are affected.

This step is not negotiable. There is no "we'll add it in v1.1" — the v1.0 ship is the v1.0 crash.

## 6 — File coordination on open

When two processes open the database simultaneously — for example, the app launches at the same moment a widget timeline refresh fires — they race on database creation and migration. Possible outcomes: `SQLITE_BUSY` during setup, or both processes attempting the same migration, where the second one throws (e.g., "table already exists").

#### Wrap opens in `NSFileCoordinator`

```swift
import Foundation
import GRDB

func openSharedDatabase(
    at url: URL,
    config: Configuration,
    migrator: DatabaseMigrator
) throws -> DatabasePool {
    let coordinator = NSFileCoordinator(filePresenter: nil)
    var coordinatorError: NSError?
    var dbPool: DatabasePool?
    var dbError: Error?

    coordinator.coordinate(
        writingItemAt: url,
        options: .forMerging,
        error: &coordinatorError
    ) { coordinatedURL in
        do {
            let pool = try DatabasePool(path: coordinatedURL.path, configuration: config)
            try migrator.migrate(pool)   // Inside the coordination, or migrations still race
            dbPool = pool
        } catch {
            dbError = error
        }
    }

    if let error = coordinatorError { throw error }
    if let error = dbError { throw error }
    guard let dbPool else { throw DatabaseError(resultCode: .SQLITE_INTERNAL) }
    return dbPool
}
```

#### Read-only opens use `readingItemAt:` and `.withoutChanges`

A widget that only reads should not request a writing-coordinated open — that blocks the app from writing while the widget is initializing.

```swift
coordinator.coordinate(
    readingItemAt: url,
    options: .withoutChanges,
    error: &coordinatorError
) { coordinatedURL in
    // open DatabasePool with config.readonly = true, then check
    // migrator.hasCompletedMigrations before reading
}
```

This is *in addition to* the PRAGMAs in §3, not a replacement. PRAGMAs handle in-flight contention; `NSFileCoordinator` handles open-time races.

## 7 — Cross-process change notification

`ValueObservation` only sees writes that pass through *its own* `DatabasePool` connection. A widget observing the database will never automatically refresh when the main app writes — the widget's connection has no idea the file changed.

The workaround: writers broadcast a Darwin notification; readers listen and trigger a re-fetch. Darwin notifications cross process boundaries, coalesce automatically, and don't carry payloads (the reader must re-query).

#### Writer side

For `ValueObservation` and `DatabaseRegionObservation` basics, see `grdb-performance.md` §10. Use `DatabaseRegionObservation` (not `ValueObservation`) here to detect any commit and post a notification — values aren't useful across a process boundary, but the *fact* of a commit is.

```swift
import GRDB

let regionObservation = DatabaseRegionObservation(tracking: .fullDatabase)

let cancellable = regionObservation.start(in: dbPool) { error in
    // Surface region-observation errors to your logging pipeline.
} onChange: { db in
    // Fires after every committed write on this connection.
    // deliverImmediately is ignored on the Darwin center; pass false
    // per Apple's CFNotificationCenter header for forward compatibility.
    CFNotificationCenterPostNotification(
        CFNotificationCenterGetDarwinNotifyCenter(),
        CFNotificationName("com.example.app.db.changed" as CFString),
        nil,
        nil,
        false
    )
}
```

You can scope the tracked region (e.g., specific tables) to avoid posting on every write — useful if writes are frequent and only some affect the widget.

#### Reader side

Subscribe via `CFNotificationCenterAddObserver` and re-fetch. This works in a process that is running. A widget extension isn't continually active, so don't rely on it to receive notifications: when the app is the writer, call `WidgetCenter.shared.reloadTimelines(ofKind:)` from the app.

```swift
let center = CFNotificationCenterGetDarwinNotifyCenter()
let name = "com.example.app.db.changed" as CFString

CFNotificationCenterAddObserver(
    center,
    Unmanaged.passUnretained(self).toOpaque(),
    { _, _, _, _, _ in
        // Triggered on cross-process notification. Re-fetch and update UI.
        Task { WidgetCenter.shared.reloadAllTimelines() }
    },
    name,
    nil,
    CFNotificationSuspensionBehavior.deliverImmediately   // ignored by the Darwin center
)
```

#### Why Darwin notifications, not `NSNotificationCenter`

`NSNotificationCenter` is in-process only. `CFNotificationCenterGetDistributedCenter` exists but is macOS-only. `CFNotificationCenterGetDarwinNotifyCenter` is the iOS-supported cross-process channel.

#### Coalescing and rate limiting

Darwin notifications coalesce: if the writer posts 100 times in a second, the reader may receive between 1 and 100 notifications. Because they carry no payload, the reader must always re-fetch — there's no shortcut. For widgets, this is fine; `WidgetCenter.shared.reloadAllTimelines()` is itself rate-limited by WidgetKit.

## 8 — `SQLITE_BUSY` retry

Even with `busy_timeout = 5000` from §3, under contention you'll still see `SQLITE_BUSY` (error code 5) when the timeout expires. This is *expected* with multi-process sharing — do not log it as a fatal error.

#### Exponential backoff retry

The `Sendable` constraints are load-bearing, not decoration: without them, in Swift 6 mode, the compiler picks GRDB's *synchronous* `write`, the `await` performs no suspension (`#UnnecessaryEffectMarker`), and GRDB's asynchronous write path is never entered — the retry loop simply occupies its thread from start to finish.

```swift
import GRDB

func writeWithRetry<T: Sendable>(
    in dbPool: DatabasePool,
    maxAttempts: Int = 3,
    work: @escaping @Sendable (Database) throws -> T
) async throws -> T {
    let delays: [UInt64] = [50_000_000, 200_000_000, 500_000_000]  // ns: 50, 200, 500 ms

    for attempt in 0..<maxAttempts {
        do {
            return try await dbPool.write(work)
        } catch let error as DatabaseError where error.resultCode == .SQLITE_BUSY {
            if attempt == maxAttempts - 1 { throw error }
            try await Task.sleep(nanoseconds: delays[min(attempt, delays.count - 1)])
        }
    }

    throw DatabaseError(resultCode: .SQLITE_BUSY)
}
```

#### After max attempts, surface to UI

After three attempts, give up gracefully: with the 5 s busy timeout from §3, that is already about 15 s of waiting. Surface a "data sync busy — try again" state to the user rather than spinning indefinitely. A widget should fall back to its last cached snapshot; the app should show a transient banner.

#### Do not retry inside the write block

Calling `dbPool.write` again inside a `dbPool.write { }` closure crashes with the fatal error "Database methods are not reentrant". The retry must wrap the entire `write(_:)` call.

## 9 — Anti-patterns

| Anti-pattern | Symptom | Fix | Section |
|---|---|---|---|
| Sharing `.db` without persistent WAL | Widget process can't open the database; `SQLITE_CANTOPEN` | Set `SQLITE_FCNTL_PERSIST_WAL` in `prepareDatabase` | §3 |
| `FileProtectionType.complete` on shared DB | Widget reads fail with `SQLITE_IOERR` (10) or `SQLITE_AUTH` (23) after device auto-locks | Use `.completeUntilFirstUserAuthentication` | §4 |
| Missing `observesSuspensionNotifications` | App killed in TestFlight/production with `0xDEAD10CC` in crash logs | Configure GRDB + wire scene lifecycle notifications | §5 |
| `ValueObservation` for cross-process updates | Widget shows stale data forever; never refreshes when app writes | Add `DatabaseRegionObservation` + Darwin notifications | §7 |
| `PRAGMA locking_mode = EXCLUSIVE` | Every statement in a second process, including GRDB's open, fails `SQLITE_BUSY` | Use `locking_mode = NORMAL` | §3 |
| Skipping `NSFileCoordinator` on open | Migration races on first multi-process launch | Wrap opens and migrations in coordinator | §6 |
| `DatabaseQueue` without WAL | Widget reads hit `SQLITE_BUSY` during app writes, and all operations in each process serialize | Use `DatabasePool` | §3 |
| App Group entitlement on app only, not widget | Widget reads its own empty sandbox database | Add entitlement to every target | §2 |
| Database at App Group container root | `-wal`/`-shm` sidecars mix with other shared files; protection attributes inconsistent | Use a dedicated subdirectory | §2 |
| Treating `SQLITE_BUSY` as fatal | One-time contention crashes the widget | Exponential backoff retry | §8 |
| Treating `SQLITE_INTERRUPT` as failure | Spurious errors during app suspension | Recognize interrupt as "retry on resume" | §5 |
| "It works in dev, ship it" | Production crashes invisible in development | Test on a real device with the debugger detached | §5 |
| Snapshot pattern dismissed without consideration | Months spent fighting suspension and Data Protection bugs | Re-read §1 — most widget use cases don't need a live shared DB | §1 |
| FTS5 index in shared DB, a process writes before the triggers exist | Widget search returns drift-stale results from that point on | Sync triggers fire for every SQL writer — run the same migrator in every process before it writes | §2, see `sqlite-fts-ref.md` §5 |

## Resources

**Docs**: github.com/groue/GRDB.swift GRDB/Documentation.docc/DatabaseSharing.md, sosumi.ai/documentation/xcode/configuring-app-groups, sosumi.ai/documentation/foundation/fileprotectiontype, sosumi.ai/documentation/foundation/nsfilecoordinator

**Skills**: grdb, grdb-performance, sqlite-fts-ref, storage, icloud-drive-ref
