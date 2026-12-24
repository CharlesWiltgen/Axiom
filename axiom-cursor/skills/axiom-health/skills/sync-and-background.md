# HealthKit Sync and Background Delivery

## When to Use This Skill

Use when:
- Reading from HealthKit across app launches without re-reading the entire history every time
- Responding to HealthKit changes in the background (no polling)
- Syncing HealthKit data to a server without creating duplicates
- Handling sample deletions correctly — not just additions
- Adding the `com.apple.developer.healthkit.background-delivery` entitlement
- Deciding between `HKObserverQuery`, `HKAnchoredObjectQuery`, and their descriptor variants

#### Related Skills

- Use `fundamentals.md` for `HKHealthStore` and the sample type system
- Use `authorization-and-privacy.md` before adding any read workflow — background reads fail if the user has not authorized
- Use `queries.md` for one-shot reads and statistics
- Use `axiom-concurrency` for Swift 6 actor isolation around background callbacks

## The One Thing You Must Internalize

**Re-reading the whole HealthKit store on every launch is wrong.** Apple's anchored-object design exists precisely so you never do that:

> "Persisting the anchor allows us to only retrieve the changes in HealthKit since the last query." — WWDC 2020-10184

Three reasons this matters:

1. **Battery** — a daily full re-read of thousands of samples is orders of magnitude more expensive than a delta query with a persisted anchor.
2. **Correctness** — without anchors, you cannot see deletions. A sample the user removed in the Health app will silently stay in your local store forever.
3. **Duplicates** — without sync identifiers, repeated writes create duplicate samples; anchored queries return them all, and your UI double-counts.

Fix all three by adopting the anchor + deletion handling + sync identifier pattern below.

## The Sync Architecture

Three APIs that work together:

```dot
digraph sync {
    user [label="User adds/deletes sample\n(from your app or another)" shape=ellipse];
    observer [label="HKObserverQuery\nwakes app on change"];
    anchored [label="HKAnchoredObjectQuery\nreturns diff since last anchor"];
    app [label="Your app processes delta\n(adds, deletions)" shape=box];
    store [label="Your local store /\nserver backend" shape=box];

    user -> observer [label="change"];
    observer -> anchored [label="run against persisted anchor"];
    anchored -> app [label="(samples, deletions, newAnchor)"];
    app -> store [label="apply delta"];
    app -> anchored [label="persist newAnchor"];
}
```

**Roles:**
- **Observer query** — the signal. Fires when any sample of a type changes. Carries no payload — "you have new data, go look."
- **Anchored query** — the payload. Run after the observer fires. Returns everything added or deleted since the anchor you provide, plus a new anchor to persist.
- **Sync identifiers** — the de-duplicator. Metadata keys that let you re-save a sample idempotently without creating duplicates.

## Anchor Persistence

`HKQueryAnchor` is a point-in-time token. Persist it between launches with `NSKeyedArchiver`:

```swift
import HealthKit

func persist(anchor: HKQueryAnchor) throws {
    let data = try NSKeyedArchiver.archivedData(
        withRootObject: anchor,
        requiringSecureCoding: true
    )
    UserDefaults.standard.set(data, forKey: "healthkit.anchor.stepCount")
}

func loadAnchor() -> HKQueryAnchor? {
    guard let data = UserDefaults.standard.data(forKey: "healthkit.anchor.stepCount") else {
        return nil
    }
    return try? NSKeyedUnarchiver.unarchivedObject(
        ofClass: HKQueryAnchor.self,
        from: data
    )
}
```

Persist one anchor per query. An anchor marks what a query with those types and predicates has already returned, so reuse it only with the same ones. (One descriptor can cover several sample types with a single anchor.) Store anchors wherever survives app termination (UserDefaults, SwiftData, Core Data — size is tiny).

**First launch:** pass `nil`. HealthKit returns all matching samples. Save the returned anchor.

**Subsequent launches:** pass the persisted anchor. HealthKit returns only diffs (adds + deletes). Save the new anchor.

## `HKAnchoredObjectQuery` — Signature and Behavior

### Classic callback form

```swift
class HKAnchoredObjectQuery : HKQuery

init(
    type: HKSampleType,
    predicate: NSPredicate?,
    anchor: HKQueryAnchor?,
    limit: Int,
    resultsHandler: @escaping @Sendable (
        HKAnchoredObjectQuery,
        [HKSample]?,
        [HKDeletedObject]?,
        HKQueryAnchor?,
        (any Error)?
    ) -> Void
)
```

The fourth parameter — `HKQueryAnchor?` — is the new anchor to persist.

**Important:** `resultsHandler` fires exactly once with the initial batch. To get continuous updates without running a new query on every change, set `updateHandler` before executing the query, and pass `HKObjectQueryNoLimit` (a query with a limit can't have an update handler) — it fires for each subsequent change and delivers the same tuple.

### Modern descriptor form

```swift
struct HKAnchoredObjectQueryDescriptor<Sample> where Sample : HKSample

// One-shot delta fetch:
func result(for store: HKHealthStore) async throws -> Result

// Long-running stream of deltas:
func results(for store: HKHealthStore) -> Results  // AsyncSequence
```

The descriptor conforms to both `HKAsyncQuery` (one-shot) and `HKAsyncSequenceQuery` (streaming). Choose deliberately:

- `result(for:)` — use from within an observer query's handler, or at startup, for a one-off delta batch.
- `results(for:)` — use for a persistent foreground reader that streams deltas until cancelled. Cancel via `Task.cancel()`.

### Canonical delta read

```swift
@MainActor
final class StepSync {
    static let shared = StepSync()
    let store = HKHealthStore()

    func fetchDelta() async throws {
        let anchor = loadAnchor()

        let predicate = HKSamplePredicate<HKQuantitySample>.quantitySample(
            type: HKQuantityType(.stepCount),
            predicate: nil
        )

        let descriptor = HKAnchoredObjectQueryDescriptor(
            predicates: [predicate],
            anchor: anchor
        )

        let result = try await descriptor.result(for: store)

        apply(additions: result.addedSamples, deletions: result.deletedObjects)
        try persist(anchor: result.newAnchor)
    }

    private func apply(additions: [HKQuantitySample], deletions: [HKDeletedObject]) {
        // Upsert additions in local store, remove deletions by UUID.
    }
}
```

## `HKDeletedObject` — Do Not Ignore Deletions

```swift
class HKDeletedObject
var uuid: UUID
var metadata: [String : Any]?
```

**Semantics:**

- The `uuid` matches the deleted sample's UUID. Use it to remove the sample from your local mirror.
- `metadata` carries the sync identifier of the original sample (see below) — so if you're syncing to a server, you can delete by sync identifier without needing to keep a UUID↔syncID map.

**Critical warning** (verbatim from Apple):

> "Deleted objects are temporary; the system may remove them from the HealthKit store at any time to free up space."

In practice, this means: if your app doesn't run for weeks, you may miss deletions that happened during that time. Apple's remedy is an `HKObserverQuery` registered for background delivery, whose handler runs the anchored query, so each deletion is read soon after it happens. If strict sync correctness matters, also fall back to a full resync after a long absence.

**Observer queries alone do not deliver deletions.** Only anchored queries include `HKDeletedObject` instances in their results. An observer-only architecture silently accumulates tombstones in your local store.

## `HKObserverQuery` — The Wake-Up Signal

```swift
class HKObserverQuery : HKQuery

init(
    sampleType: HKSampleType,
    predicate: NSPredicate?,
    updateHandler: @escaping @Sendable (
        HKObserverQuery,
        HKObserverQueryCompletionHandler,
        (any Error)?
    ) -> Void
)

typealias HKObserverQueryCompletionHandler = () -> Void
```

An observer query is long-running: it watches the HealthKit store and calls your handler whenever a matching sample is saved or deleted. It carries no payload — the handler fires with only a completion token.

**The handler contract:**

1. The handler receives a `HKObserverQueryCompletionHandler` closure.
2. You **must** call that closure when you have finished processing the change (run your anchored query, persist data, whatever).
3. Calling it tells HealthKit that you received the delivery.

**Three-strikes rule:** if you don't call the completion handler, HealthKit keeps relaunching your app with increasing delays. After three failures to respond, it assumes your app can't receive data and stops sending background updates. Always call completion, even on error paths.

**Simulator limitation:** observer-query background delivery does not work on the Simulator. Test background sync on device.

## Background Delivery

Background delivery lets your app wake and process changes while the user is not actively in the app.

### Entitlement

Add `com.apple.developer.healthkit.background-delivery` (Boolean, true) to your entitlements file. Without this, `enableBackgroundDelivery` fails with `HKError.errorAuthorizationDenied`. It doesn't crash, so the failure is invisible unless you handle the error.

In Xcode: **Signing & Capabilities** → **HealthKit** → check **Background Delivery**.

### API

```swift
func enableBackgroundDelivery(
    for type: HKObjectType,
    frequency: HKUpdateFrequency,
    withCompletion completion: @escaping @Sendable (Bool, (any Error)?) -> Void
)

func enableBackgroundDelivery(
    for type: HKObjectType,
    frequency: HKUpdateFrequency
) async throws

func disableBackgroundDelivery(
    for type: HKObjectType,
    withCompletion completion: @escaping @Sendable (Bool, (any Error)?) -> Void
)

public enum HKUpdateFrequency {
    case immediate
    case hourly
    case daily
    case weekly
}
```

**`HKCorrelationType` is not supported for background delivery** — observe the child types instead (e.g., systolic and diastolic blood pressure separately rather than the correlation).

**The frequency is a maximum, and HealthKit caps some types at hourly without telling you.** On iOS, `stepCount` is one of them. On watchOS most types are hourly at best; `.immediate` works only for the event types `highHeartRateEvent`, `lowHeartRateEvent`, `irregularHeartRhythmEvent`, `environmentalAudioExposureEvent`, `headphoneAudioExposureEvent`, `lowCardioFitnessEvent`, `handwashingEvent` and `toothbrushingEvent`, plus `numberOfTimesFallen` and `vo2Max`. Plain `heartRate` samples are not on that list.

**watchOS budget:** background deliveries share a budget with `WKApplicationRefreshBackgroundTask`: four an hour, and only while your app has a complication on the active watch face.

### Lifecycle

Register observer queries in `application(_:didFinishLaunchingWithOptions:)` (or the SwiftUI `@main` app struct's init). Not in a view's `onAppear`.

```swift
// In App.init or AppDelegate:
func registerBackgroundSync() async {
    let type = HKQuantityType(.stepCount)

    let observer = HKObserverQuery(sampleType: type, predicate: nil) { _, completionHandler, error in
        // The SDK doesn't mark this closure @Sendable, so Swift 6 rejects capturing it in a Task.
        // It is called exactly once, after the work finishes.
        nonisolated(unsafe) let finish = completionHandler
        Task {
            defer { finish() }  // ALWAYS call this, even on error
            guard error == nil else { return }
            try? await StepSync.shared.fetchDelta()
        }
    }

    store.execute(observer)

    do {
        try await store.enableBackgroundDelivery(for: type, frequency: .hourly) // stepCount is capped at hourly
    } catch {
        // Entitlement missing, authorization denied, or correlation type — log and degrade.
    }
}
```

## Sync Identifiers — The De-Duplication Discipline

Metadata keys that make HealthKit itself responsible for de-duplication:

| Key | Type | Purpose |
|---|---|---|
| `HKMetadataKeySyncIdentifier` | `String` | Stable identifier for a logical sample |
| `HKMetadataKeySyncVersion` | `NSNumber` | Monotonically increasing version |

**The conflict rule** (verbatim from Apple):

> "the new object replaces any matching objects (existing objects with a matching HKMetadataKeySyncIdentifier value) with a lower sync version."

So if you save a sample with `syncIdentifier = "user-123-weekly-rollup-2026-W17"` and `syncVersion = 1`, then later save the same identifier with version 2, HealthKit drops version 1 and keeps version 2. No duplicates, no manual reconciliation.

**How to use:**

```swift
func saveIdempotent(sample original: HKQuantitySample, syncID: String, version: Int) async throws {
    var metadata = original.metadata ?? [:]
    metadata[HKMetadataKeySyncIdentifier] = syncID
    metadata[HKMetadataKeySyncVersion] = version as NSNumber

    let sample = HKQuantitySample(
        type: original.quantityType,
        quantity: original.quantity,
        start: original.startDate,
        end: original.endDate,
        metadata: metadata
    )
    try await store.save(sample)
}
```

**Design the identifier** as a stable key derived from your backend's ID — not from the HealthKit UUID, which you won't know in advance. Good pattern: `"<feature>-<userID>-<entityID>"`.

## What Goes Where

A common confusion is where each piece lives. Here is the decision map:

| If you need... | Use |
|---|---|
| One-off read of current data | `HKSampleQueryDescriptor` / `HKStatisticsQueryDescriptor` (see `queries.md`) |
| Persistent foreground stream of changes | `HKAnchoredObjectQueryDescriptor.results(for:)` in a Task |
| Delta fetch on demand or in background wake-up | `HKAnchoredObjectQueryDescriptor.result(for:)` |
| Be notified of changes without running a query yet | `HKObserverQuery` + background delivery |
| De-duplicate server-originated writes | `HKMetadataKeySyncIdentifier` + `HKMetadataKeySyncVersion` |
| See what was deleted | `HKDeletedObject` from an anchored query |

## Common Mistakes

| Mistake | Consequence / Fix |
|---|---|
| Re-reading the entire store on every launch | Battery drain + you never see deletions + duplicates compound. Use anchored queries with persisted `HKQueryAnchor`. |
| Observer query without anchored query | Observer carries no payload. You know something changed but not what. Pair them. |
| Anchored query without a persisted anchor | Same as re-reading the whole store. Persist the returned anchor. |
| Observer query in a view's `onAppear` | When HealthKit launches your app in the background, the view may never appear, so the query isn't there to receive the update. Register in `didFinishLaunchingWithOptions` or app init. |
| Forgetting to call `HKObserverQueryCompletionHandler` | After three misses HealthKit stops sending background updates. Always call completion, even in error paths (use `defer`). |
| Missing `com.apple.developer.healthkit.background-delivery` entitlement | `enableBackgroundDelivery` fails with `errorAuthorizationDenied`; log it, because nothing else tells you. The observer still fires when app is open; background wake-up does not happen. |
| Ignoring `[HKDeletedObject]` | Your local mirror accumulates tombstones. A user who deletes a sample in Health will still see it in your app forever. |
| Re-saving the same logical sample without sync identifiers | Creates duplicates. Add `HKMetadataKeySyncIdentifier` and `HKMetadataKeySyncVersion`. |
| Expecting `.immediate` for every type | HealthKit caps some types at hourly without an error: most types on watchOS, and `stepCount` on iOS. Design for hourly unless the type is on the watchOS `.immediate` list above. |
| Testing background delivery on Simulator | Not supported. Test on device. |
| Background-delivering `HKCorrelationType` | Not supported. Observe the child types instead (systolic + diastolic, not blood-pressure correlation). |

## Pressure Scenario — "Reports say our app's battery usage is too high"

**Example.** A developer ships a HealthKit-reading app with a simple read-all-steps-on-launch design. Users report fast battery drain. Deadline pressure says ship a fix tonight. Tempting "fixes":

- **"Just limit the read to last 24 hours."** Ships. Battery improves. But now you miss deletions older than 24 hours, and every launch still does a full range read. You've masked the problem.
- **"Run the read less often."** Ships. Battery improves. But now your UI shows stale data, and changes from the Health app can lag by hours.
- **"Use background delivery."** Better. But without anchors, every wake still re-reads everything. And without deletion handling, you accumulate tombstones indefinitely.

**Correct fix** (about a day's work, so don't promise it for tonight):

1. Introduce `HKQueryAnchor` persistence for each type you sync.
2. Replace the startup full-read with `HKAnchoredObjectQueryDescriptor.result(for:)` using the persisted anchor.
3. Register an `HKObserverQuery` in app init, enable `background-delivery` with `.hourly` frequency, and re-use the same delta-fetch logic in the handler.
4. Process `[HKDeletedObject]` to remove samples from your local mirror.
5. If you also write data, tag writes with `HKMetadataKeySyncIdentifier` + version for idempotency.

This is the architecture Apple designed. The "quick fix" paths compound tech debt you'll pay for later.

## Resources

**WWDC**: 2020-10184

**Docs**: /healthkit/executing-anchored-object-queries, /healthkit/executing-observer-queries, /healthkit/hkanchoredobjectquery, /healthkit/hkobserverquery, /healthkit/hkdeletedobject, /healthkit/hkanchoredobjectquerydescriptor, /healthkit/hkqueryanchor, /healthkit/hkupdatefrequency, /healthkit/hkmetadatakeysyncidentifier, /healthkit/hkmetadatakeysyncversion, /healthkit/hkhealthstore/enablebackgrounddelivery(for:frequency:withcompletion:), /bundleresources/entitlements/com.apple.developer.healthkit.background-delivery

**Skills**: axiom-health (fundamentals, authorization-and-privacy, queries, workouts), axiom-concurrency, axiom-data
