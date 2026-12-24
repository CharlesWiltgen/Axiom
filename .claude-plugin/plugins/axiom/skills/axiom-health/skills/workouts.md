# HealthKit Workouts

## When to Use This Skill

Use when:
- Building a workout tracking app on watchOS, iOS, or iPadOS
- Deciding between a live workout session (`HKWorkoutSession`) and just logging a finished `HKWorkout`
- Implementing workout pause/resume, multi-activity (triathlon-style), or mirroring between watch and iPhone
- Handling workout recovery after an app or process termination
- Originating workout sessions from iPhone
- Implementing Always On support for workout views
- Querying or reading historical `HKWorkout` and `HKWorkoutActivity` data
- Reading or tracking **workout zones** — heart-rate / cycling-power effort bands — live or retrospectively (`OS27`)

#### Related Skills

- Use `fundamentals.md` for the HKObjectType hierarchy and `HKHealthStore` setup
- Use `authorization-and-privacy.md` before adding workout write access (workouts require write authorization)
- Use `workoutkit.md` for planned/scheduled custom workouts — distinct from live sessions
- For watch-specific presentation: Always On → `axiom-watchos (skills/design-for-watchos.md)`; Smart Stack → `axiom-watchos (skills/smart-stack-and-complications.md)`; app structure and delegates → `axiom-watchos (skills/platform-basics.md)`
- Use `axiom-concurrency` for actor isolation around session delegates

## Two Distinct Workouts APIs

| API | Purpose | Notes |
|---|---|---|
| `HKWorkoutSession` + `HKLiveWorkoutBuilder` | Live in-progress workout — collects data from sensors, persists an `HKWorkout` at the end | Covered here |
| `HKWorkoutBuilder` (non-live) + `finishWorkout` | Logging a historical workout (e.g., from a server or manual entry) | The `HKWorkout.init(...)` convenience initializers are **deprecated (iOS 17 / watchOS 10)** — build retrospective workouts with a non-live `HKWorkoutBuilder` (`beginCollection(at:)` → `addSamples(_:)` → `endCollection(at:)` → `finishWorkout()`), not the old initializer + `save` |
| WorkoutKit | Planned or scheduled custom workouts that the Workout app executes | Covered in `workoutkit.md` |

This skill covers the first path — live sessions with sensor collection.

## Platform Availability — Read Carefully

| Class | Platform |
|---|---|
| `HKWorkoutSession` | iOS, iPadOS, watchOS |
| `HKLiveWorkoutBuilder`, `HKLiveWorkoutDataSource`, `HKLiveWorkoutBuilderDelegate` | iOS, iPadOS, watchOS |
| `HKWorkoutSession.startMirroringToCompanionDevice` | **watchOS only** |
| `HKHealthStore.recoverActiveWorkoutSession` | iOS, iPadOS, watchOS (unavailable on Mac Catalyst, macOS, visionOS) |
| Workout zones — stored (`HKWorkoutZoneGroup`, `HKWorkout.zoneGroupsByType`) | **all platforms 27** (`anyAppleOS 27`) |
| Workout zones — live (`HKLiveWorkoutZoneUpdate`, `didUpdateWorkoutZone`) | `iOS27`/`watchOS27` (not macOS/visionOS) |

iPhone can **originate** a session and drive a local `HKLiveWorkoutBuilder`, not only receive one mirrored from the watch — live iPhone tracking does not need retrospective `HKWorkout(init:)` logging.

## The Session State Machine

```dot
digraph workout_state {
    notStarted [shape=ellipse];
    prepared [shape=ellipse];
    running [shape=ellipse];
    paused [shape=ellipse];
    stopped [shape=ellipse];
    ended [shape=doublecircle];

    notStarted -> prepared [label="prepare()"];
    prepared -> running [label="startActivity(with:)"];
    running -> paused [label="pause()"];
    paused -> running [label="resume()"];
    running -> stopped [label="stopActivity(with:)"];
    paused -> stopped [label="stopActivity(with:)"];
    stopped -> ended [label="end()"];
}
```

**The six states** (`HKWorkoutSessionState`):

| State | Meaning |
|---|---|
| `.notStarted` | Session created, not yet prepared |
| `.prepared` | Readied for fast start (sensors warm) |
| `.running` | Activity tracking live |
| `.paused` | Paused, ready to resume |
| `.stopped` | Activity halted but session not yet ended — **builder still needs to finish** |
| `.ended` | Terminal; session is fully closed |

**`.stopped` is not `.ended`.** `stopActivity(with:)` transitions to `.stopped` — the workout sample has NOT been saved yet. If a finished workout is missing, check this first. Run the end sequence below: finish the builder, then call `session.end()`.

## The End Sequence (Do This Exactly)

```swift
// 1. In the UI event that finishes the workout:
session.stopActivity(with: .now)

// 2. In the session delegate (the @MainActor controller below):
nonisolated func workoutSession(
    _ session: HKWorkoutSession,
    didChangeTo toState: HKWorkoutSessionState,
    from fromState: HKWorkoutSessionState,
    date: Date
) {
    guard toState == .stopped else { return }

    Task { @MainActor in
        guard let builder = self.builder else { return }
        do {
            try await builder.endCollection(at: date)
            // Saves the HKWorkout. nil means it saved, but the device is locked and it can't be read yet.
            let finishedWorkout = try await builder.finishWorkout()
            print("Saved workout:", finishedWorkout?.uuid.uuidString ?? "not readable while locked")
        } catch {
            // The workout was NOT saved. Tell the user.
        }
        session.end()
    }
}
```

**`finishWorkout()` is what saves the workout; `session.end()` saves nothing.** Some Apple code (WWDC 2021-10009, the "Dividing a HealthKit workout into activities" article) calls `end()` first and finishes the builder afterward, which also saves. Prefer the order above, which Apple's current documentation uses: stopping first lets the builder collect the final metrics before you finish it.

## Canonical Session Setup

```swift
import HealthKit

@MainActor
final class WorkoutController: NSObject {
    let store = HKHealthStore()
    var session: HKWorkoutSession?
    var builder: HKLiveWorkoutBuilder?

    func startRun() throws {
        let config = HKWorkoutConfiguration()
        config.activityType = .running
        config.locationType = .outdoor

        let session = try HKWorkoutSession(healthStore: store, configuration: config)
        let builder = session.associatedWorkoutBuilder()

        builder.dataSource = HKLiveWorkoutDataSource(
            healthStore: store,
            workoutConfiguration: config
        )

        session.delegate = self
        builder.delegate = self

        let start = Date()
        session.startActivity(with: start)
        Task {
            do {
                try await builder.beginCollection(at: start)
            } catch {
                // Collection never started, so nothing will be saved. Tell the user.
            }
        }

        self.session = session
        self.builder = builder
    }
}

extension WorkoutController: HKWorkoutSessionDelegate {
    nonisolated func workoutSession(
        _ session: HKWorkoutSession,
        didFailWithError error: Error
    ) {
        // Log and degrade — HKError.errorAnotherWorkoutSessionStarted is a common one.
    }

    nonisolated func workoutSession(
        _ session: HKWorkoutSession,
        didChangeTo toState: HKWorkoutSessionState,
        from fromState: HKWorkoutSessionState,
        date: Date
    ) {
        // Handle .stopped transition here for end sequence.
    }
}

extension WorkoutController: HKLiveWorkoutBuilderDelegate {
    nonisolated func workoutBuilder(
        _ builder: HKLiveWorkoutBuilder,
        didCollectDataOf types: Set<HKSampleType>
    ) {
        // For each type in `types`, call builder.statistics(for: type) to update UI.
    }

    nonisolated func workoutBuilderDidCollectEvent(_ builder: HKLiveWorkoutBuilder) {
        // Fires when a pause/resume/lap event is appended.
    }
}
```

**Delegate method isolation.** HealthKit calls these on its own queue — mark them `nonisolated` and hop to `@MainActor` inside before updating UI or touching the controller's own properties, including `builder`. See `axiom-concurrency` for the full pattern.

## `HKLiveWorkoutDataSource` — What Data Is Collected

Data sources tell the builder which quantity types to auto-collect from sensors. Default collection depends on the activity type in the configuration (running gets heart rate + distance + energy; swimming adds swimming distance and stroke count). Read `typesToCollect` to see the set. It lists what the source *observes*, not what the device can measure: on iPhone and iPad it includes heart rate, which arrives only if a heart rate monitor is paired.

```swift
let source = HKLiveWorkoutDataSource(
    healthStore: store,
    workoutConfiguration: config
)

// Add a type the default set doesn't include:
source.enableCollection(for: HKQuantityType(.runningPower), predicate: nil)

// Remove a default if you don't need it:
source.disableCollection(for: HKQuantityType(.basalEnergyBurned))
```

`typesToCollect` is read-only; change it only through `enableCollection(for:predicate:)` and `disableCollection(for:)`. In a multi-activity workout HealthKit switches the set for you when each activity begins, but only if you have never called either method. Once you have, it leaves the set alone, and you must enable and disable types yourself at every switch.

## Workout Zones `OS27`

HealthKit models **workout zones** natively — the effort bands (heart-rate zones, cycling-power zones) that classify intensity during a workout. Before 27 you computed and stored time-in-zone yourself; now HealthKit tracks it live and attaches a retrospective breakdown to every finished `HKWorkout`.

A breakdown is built from four `Sendable` value types. Stored zone data reads on every platform (`anyAppleOS 27`); only *live* tracking is `iOS27`/`watchOS27` (not macOS/visionOS):

| Type | What it holds |
|------|----------------|
| `HKWorkoutZone` | One zone: `index` + optional `minimum`/`maximum` `HKQuantity` (the first zone is unbounded below, the last unbounded above, so one bound is nil) |
| `HKWorkoutZoneConfiguration` | The zone set for one quantity type: `zones` (contiguous, non-overlapping, **3–9 zones**), `quantityType`, `source` (`.system`/`.user`/`.app`) |
| `HKWorkoutZoneDuration` | Time in one zone: `zone` + `duration` |
| `HKWorkoutZoneGroup` | A workout's full breakdown for one type: `configuration` + `zoneDurations` |

### Retrospective zones on a finished workout

`HKWorkout` and `HKWorkoutActivity` expose zone groups keyed by quantity type:

```swift
@available(anyAppleOS 27, *)
func heartRateZones(_ workout: HKWorkout) {
    guard let group = workout.zoneGroupsByType?[HKQuantityType(.heartRate)] else { return }
    let zoneCount = group.configuration.zones.count
    let durations = group.zoneDurations.map(\.duration)   // ordered by threshold
    // ... drive a post-workout chart
}
```

Use `HKWorkoutActivity.zoneGroup(for:)` for per-leg zones in a multi-activity (triathlon) workout.

### Live zone changes

Implement the new optional `HKLiveWorkoutBuilderDelegate` method. It fires **only when the current zone changes**, not on every sample:

```swift
@available(iOS 27, watchOS 27, *)
nonisolated func workoutBuilder(
    _ builder: HKLiveWorkoutBuilder,
    didUpdateWorkoutZone zoneUpdate: HKLiveWorkoutZoneUpdate
) {
    guard let group = zoneUpdate.zoneGroup else { return }
    let currentIndex = zoneUpdate.currentZoneDuration?.zone.index
    // zoneUpdate.previousZoneDuration and .lastSampleProcessedDate are also available
}
```

### Preferred vs. custom zones

Zones come from the user's Health settings (auto-calculated from age/resting HR or manually set, synced across devices). Read the resolved configuration first; only supply your own if none exists:

```swift
@available(iOS 27, watchOS 27, *)
func configureZones(_ builder: HKLiveWorkoutBuilder) async throws {
    let heartRate = HKQuantityType(.heartRate)

    if try await builder.zoneConfiguration(for: heartRate) == nil {
        let bpm = HKUnit.count().unitDivided(by: .minute())
        let boundaries = defaultHeartRateZoneThresholds.map {
            HKQuantity(unit: bpm, doubleValue: $0)
        }
        let config = try HKWorkoutZoneConfiguration(
            quantityType: heartRate,
            zoneBoundaries: boundaries
        )
        // MUST be set before beginCollection:
        try await builder.setCustomZoneConfiguration(config, for: heartRate)
    }

    try await builder.beginCollection(at: Date())
}
```

To read the user's preferred zones outside a builder (e.g. to preview them), use `HKHealthStore.preferredWorkoutZoneConfiguration(for:)`.

**Custom-zone gotchas:**

- **Set before `beginCollection`.** Calling `setCustomZoneConfiguration` after collection starts is too late for that workout.
- **HealthKit does not persist custom zones.** They are scoped to a single workout — to reuse them, your app saves and re-applies them itself.
- Supported quantity types are **heart rate** and **cycling power** (functional-threshold-power based; defaults to 6 zones).
- **Time-in-zone isn't comparable across configurations.** A 5-zone and an 8-zone workout bucket effort differently — re-bucket raw samples if you need to compare across workouts.

## Recovery — Different Entry Points Per Platform

A workout session survives a crash of the app that owns it. The system relaunches the app, and `recoverActiveWorkoutSession()` returns the session with its builder in their previous state. The data source and delegates are not restored: set up all three again.

### watchOS recovery

```swift
import HealthKit
import WatchKit

final class AppDelegate: NSObject, WKApplicationDelegate {
    let store = HKHealthStore()

    func handleActiveWorkoutRecovery() {
        Task {
            do {
                guard let session = try await store.recoverActiveWorkoutSession() else {
                    return // No active session to recover.
                }
                let builder = session.associatedWorkoutBuilder()
                builder.dataSource = HKLiveWorkoutDataSource(
                    healthStore: store,
                    workoutConfiguration: session.workoutConfiguration
                )
                // Hand both to your workout controller, which sets the session and builder delegates.
            } catch {
                // Recovery failed. Log it.
            }
        }
    }
}
```

Attach the delegate with `@WKApplicationDelegateAdaptor` in a SwiftUI app.

### iOS recovery

```swift
import HealthKitUI // Adds shouldHandleActiveWorkoutRecovery to UIScene.ConnectionOptions
import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        if options.shouldHandleActiveWorkoutRecovery {
            // Call recoverActiveWorkoutSession() and pass the session to your workout controller.
        }
        return UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
    }
}
```

In a SwiftUI app, drop `@main` and attach the class with `@UIApplicationDelegateAdaptor`.

On both platforms, `recoverActiveWorkoutSession()` returns `nil` when no session is active and throws only when recovery fails. Handle both.

## Multi-Device Mirroring

A watch-originated session can mirror to the paired iPhone so that a companion app on iPhone shows live metrics.

```swift
// On watchOS (the primary):
try await session.startMirroringToCompanionDevice()

// On iOS (receives):
// Register HKWorkoutSessionMirroringStartHandler on the HKHealthStore.
store.workoutSessionMirroringStartHandler = { session in
    // A watch workout just started mirroring. Attach UI.
}
```

**Constraints:**

- Handler fires on a background queue; hop to `@MainActor` for UI.
- The handler may fire multiple times during a single workout — if the watch and iPhone lose their connection, the watch reconnects, and each call brings a new `HKWorkoutSession` instance. Replace the old reference instead of keeping both.
- **10-second launch budget:** if the iPhone app isn't running, iOS launches it in the background and gives it 10 seconds to start a Live Activity and receive the mirrored session. Register `workoutSessionMirroringStartHandler` in `application(_:didFinishLaunchingWithOptions:)`, not later.
- Use `session.sendToRemoteWorkoutSession(data:)` for custom cross-device messaging during the workout (e.g., chat, coach signals).

## Multi-Activity Workouts (Triathlons)

For workouts where activity type changes (swim → bike → run), use multi-activity mode.

```swift
// Initial configuration sets the container:
let container = HKWorkoutConfiguration()
container.activityType = .swimBikeRun

let session = try HKWorkoutSession(healthStore: store, configuration: container)
session.startActivity(with: .now)

// Begin each sub-activity:
let swim = HKWorkoutConfiguration()
swim.activityType = .swimming
swim.swimmingLocationType = .openWater
session.beginNewActivity(configuration: swim, date: .now, metadata: nil)

// Later, transition:
session.beginNewActivity(configuration: cycleConfig, date: .now, metadata: nil)
// HealthKit ends the previous activity automatically.
```

Activities cannot overlap in time and need not be contiguous — insert an activity of type `.transition` between the sports to capture transition metrics.

Per-activity statistics are available via `HKWorkoutActivity.statistics(for:)` on the saved workout.

## Always On Considerations (watchOS)

When the user lowers their wrist mid-workout, the workout view stays visible in the Always On state. There, an app with an active workout session can update **at most once per second** (WWDC 2021-10009).

```swift
import SwiftUI

struct WorkoutView: View {
    let startDate: Date

    var body: some View {
        TimelineView(.periodic(from: startDate, by: 1)) { context in
            Text(Duration.seconds(context.date.timeIntervalSince(startDate)), format: .time(pattern: .hourMinuteSecond))
        }
    }
}
```

For a paused workout use `builder.elapsedTime(at: context.date)`, which excludes paused time.

To simplify the view in Always On, branch on `context.cadence` inside the `TimelineView` (hide subseconds unless it is `.live`) or on `@Environment(\.isLuminanceReduced)` elsewhere. The `.lowFrequency` mode is a different thing: a custom `TimelineSchedule` receives it in `entries(from:mode:)` and uses it to return fewer dates. Avoid animation in Always On.

## Info.plist and Entitlements

**Session-capable apps require:**

- Xcode capability: **HealthKit** (adds `com.apple.developer.healthkit`)
- `NSHealthShareUsageDescription` and `NSHealthUpdateUsageDescription` in Info.plist
- For watchOS: add `WKBackgroundModes` with `workout-processing` to `Info.plist`
- For iPhone session origination: Apple's "Building a workout app for iPhone and iPad" sample declares `UIBackgroundModes` with `processing`. `workout-processing` is documented for watchOS only.

**Mirroring:** the iPhone app must be the watch app's companion. The watch target's `WKCompanionAppBundleIdentifier` names the iPhone app's bundle ID.

## Querying Workouts After the Fact

Workouts are just `HKSample` subtypes — read them with a sample query:

```swift
let predicate = HKSamplePredicate<HKWorkout>.workout(
    NSCompoundPredicate(andPredicateWithSubpredicates: [
        HKQuery.predicateForWorkouts(with: .running),
        HKQuery.predicateForSamples(withStart: thirtyDaysAgo, end: nil)
    ])
)

let descriptor = HKSampleQueryDescriptor(
    predicates: [predicate],
    sortDescriptors: [SortDescriptor(\.startDate, order: .reverse)],
    limit: 50
)

let runs: [HKWorkout] = try await descriptor.result(for: store)
```

For per-activity statistics, iterate `workout.workoutActivities` — each `HKWorkoutActivity` carries its own type + duration + stats.

## Common Mistakes

| Mistake | Fix |
|---|---|
| Calling `session.end()` and never running `endCollection` + `finishWorkout` | The workout is not saved. Prefer: `stopActivity` → wait for `.stopped` → `endCollection` → `finishWorkout` → `end`. |
| Treating `.stopped` as the terminal state | It's not. `.ended` is terminal. `.stopped` means "activity halted but builder still needs to finish." |
| Not implementing recovery | After a crash the system relaunches your app and offers the session back. Without `recoverActiveWorkoutSession`, the app shows no workout while the session is still active, and the user's workout never gets finished. |
| Registering `workoutSessionMirroringStartHandler` in a view's `onAppear` | A background launch may never show that view, and the app has only 10 seconds to receive the mirrored session. Register in app-launch code. |
| Using `@MainActor` delegate callbacks directly | HealthKit calls these on its own queue. Mark methods `nonisolated` and hop to `@MainActor` internally. |
| Collecting all quantity types "just in case" with `HKLiveWorkoutDataSource` | Only enable types you actually display or save. Extra types waste battery. |
| Full-screen animation during Always On | The once-per-second cap means your animation won't render smoothly anyway. Show a simplified view when `isLuminanceReduced` is true. |
| Assuming your session can't be interrupted | Apple Watch runs one workout session at a time. If a second starts, even in another app, your delegate gets `HKError.errorAnotherWorkoutSessionStarted` and your session ends. Finish the builder there to keep the data. |
| Missing `workout-processing` background mode on watch | Workout sessions need it to keep your app running in the background. Add `WKBackgroundModes` → `workout-processing`. |
| Hand-building an `HKWorkout(activityType:start:end:)` to "save" a live session | Those convenience initializers are deprecated (iOS 17 / watchOS 10) and hold only the values you pass in — none of the samples, statistics or route your session collected. Only the live builder's `endCollection` + `finishWorkout` persists collected data; for retrospective non-sensor logging use a non-live `HKWorkoutBuilder`. |
| Writing retrospective workouts and also running live sessions for the same activity | You get duplicates. Choose one path per activity. |
| Calling `setCustomZoneConfiguration` after `beginCollection` (`OS27`) | Too late — it won't apply to that workout. Set custom zones *before* `beginCollection(at:)`. |
| Expecting HealthKit to remember your custom zones (`OS27`) | It doesn't persist app-set zones; they live for one workout. Save and re-apply them yourself. |
| Comparing raw time-in-zone across workouts with different zone counts (`OS27`) | A 5-zone vs 8-zone configuration buckets effort differently. Re-bucket raw samples before comparing. |

## Resources

**WWDC**: 2021-10009, 2022-10005, 2023-10023, 2025-322, 2026-207

**Docs**: /healthkit/workouts-and-activity-rings, /healthkit/running-workout-sessions, /healthkit/hkworkoutsession, /healthkit/hkliveworkoutbuilder, /healthkit/hkliveworkoutbuilderdelegate, /healthkit/hkliveworkoutdatasource, /healthkit/hkworkoutconfiguration, /healthkit/hkworkout, /healthkit/hkworkoutactivity, /healthkit/hkhealthstore/recoveractiveworkoutsession(completion:), /healthkit/build-a-workout-app-for-apple-watch, /healthkit/building-a-workout-app-for-iphone-and-ipad, /healthkit/accessing-workout-zone-data, /healthkit/hkworkoutzonegroup, /healthkit/hkworkoutzoneconfiguration

**Skills**: axiom-health (fundamentals, authorization-and-privacy, queries, workoutkit), axiom-watchos, axiom-concurrency
