# Wellbeing and Medications

## When to Use This Skill

Use when:
- Reading or writing State of Mind samples (mood and emotion logging)
- Integrating the HealthKit Medications API — concepts, tracked medications, dose events
- Logging symptoms associated with medications
- Understanding the per-object authorization model for medications (only vision prescriptions work the same way)

#### Related Skills

- Use `fundamentals.md` for the HealthKit data model
- Use `authorization-and-privacy.md` for authorization discipline — and read the per-object section in this skill, which differs from the norm
- Use `queries.md` for one-shot sample reads
- Use `sync-and-background.md` for anchored queries, the recommended pattern for State of Mind and medication dose events

## Why Both Live Here

State of Mind (mental wellbeing) and the Medications API are high-salience categories. Both can reveal mental-health, reproductive-health, HIV, or oncology diagnoses, so both demand extra care in authorization, UI, and privacy disclosures.

## State of Mind

`HKStateOfMind` is a sample class capturing a user's emotional state at a point in time. Four orthogonal inputs:

| Field | Type | Values |
|---|---|---|
| `kind` | `HKStateOfMind.Kind` | `.momentaryEmotion` (seconds to minutes) or `.dailyMood` (hours to days) |
| `valence` | `Double` | Continuous `-1.0` (very unpleasant) to `+1.0` (very pleasant) |
| `labels` | `[HKStateOfMind.Label]` | 38 emotion labels (happy, anxious, grateful, etc.) — multiple allowed |
| `associations` | `[HKStateOfMind.Association]` | 18 life-area tags (work, family, fitness, etc.) — multiple allowed |

Every sample also has a derived `valenceClassification: HKStateOfMind.ValenceClassification` (7 cases from `veryUnpleasant` to `veryPleasant`). To classify a value that isn't on a sample yet, use the failable `ValenceClassification(valence:)`.

### Recording a sample

```swift
import HealthKit

let sample = HKStateOfMind(
    date: .now,
    kind: .momentaryEmotion,
    valence: 0.6,
    labels: [.happy, .grateful],
    associations: [.family, .selfCare]
)

try await store.save(sample)
```

### Reading State of Mind

Use `HKSamplePredicate.stateOfMind(_:)` with compound predicates over the wellbeing-specific helpers:

```swift
let dateRange = HKQuery.predicateForSamples(
    withStart: start, end: .now
)
let associationPredicate = HKQuery.predicateForStatesOfMind(with: .work)
let labelPredicate = HKQuery.predicateForStatesOfMind(with: .stressed)

let compound = NSCompoundPredicate(andPredicateWithSubpredicates: [
    dateRange, associationPredicate, labelPredicate
])

let descriptor = HKSampleQueryDescriptor(
    predicates: [HKSamplePredicate.stateOfMind(compound)],
    sortDescriptors: []
)
let results: [HKStateOfMind] = try await descriptor.result(for: store)
```

### Aggregating Valence Correctly

To show an average as a percentage, shift the range from `[-1, 1]` to `[0, 2]` first (WWDC 2024-10109). Return early when `results` is empty, because `Int` of the resulting NaN traps:

```swift
let adjusted = results.map { $0.valence + 1.0 }                 // [0, 2]
let totalAdjusted = adjusted.reduce(0.0, +)
let averageAdjusted = totalAdjusted / Double(adjusted.count)
let percent = Int(100.0 * averageAdjusted / 2.0)                // 0..100
```

**The shift only changes the scale; opposite moods still cancel.** One +0.8 day and one -0.8 day average to 0 before the shift and to 50% after it, and both read as neutral for two emotionally intense days. Show the spread next to any average: the minimum and maximum, or a count per `valenceClassification`.

### SwiftUI Authorization Modifier

HealthKitUI provides a declarative request modifier tied to a trigger:

```swift
import SwiftUI
import HealthKit
import HealthKitUI

struct MoodView: View {
    @State private var triggerAuth = false
    let store = HKHealthStore()

    var body: some View {
        Button("Start mood logging") { triggerAuth = true }
            .healthDataAccessRequest(
                store: store,
                shareTypes: [HKSampleType.stateOfMindType()],
                readTypes: [HKSampleType.stateOfMindType()],
                trigger: triggerAuth
            ) { result in
                // Handle Result<Bool, Error>
            }
    }
}
```

## Medications API

Three types form the model:

| Type | Role | Sample? |
|---|---|---|
| `HKMedicationConcept` | Conceptual medication identity (name, form, clinical codes like RxNorm) | Not a sample |
| `HKUserAnnotatedMedication` | The user's tracked medication — wraps a concept with nickname, schedule, archive state | Not a sample |
| `HKMedicationDoseEvent` | A single logged dose — taken, skipped, snoozed | Yes (HKSample subclass) |

### `HKMedicationConcept`

Identity of a medication, with clinical codings (e.g., RxNorm code `105929` is piroxicam):

- `identifier: HKHealthConceptIdentifier` — unique identifier (a typed identifier, **not** a `String`)
- `displayText: String` — user-facing name
- `generalForm: HKMedicationGeneralForm` — tablet, capsule, cream, injection, inhaler, etc.
- `relatedCodings: Set<HKClinicalCoding>` — FHIR-style codings for interop (a `Set`, not an array)

`HKClinicalCoding` has `system`, `version`, `code` properties. The supported coding systems aren't exhaustively documented; RxNorm is confirmed.

### `HKUserAnnotatedMedication`

A medication the user is tracking. Queried via `HKUserAnnotatedMedicationQueryDescriptor`:

```swift
let descriptor = HKUserAnnotatedMedicationQueryDescriptor(predicate: nil, limit: nil) // limit is Int?; nil = no limit
let meds: [HKUserAnnotatedMedication] = try await descriptor.result(for: store)

for med in meds where !med.isArchived {
    // Active medication; nickname, concept, etc.
}
```

Key properties:
- `medication: HKMedicationConcept` — the tracked concept
- `nickname: String?` — user-set label
- `hasSchedule: Bool` — user configured times in the Health app
- `isArchived: Bool` — user marked as "no longer taking"

Users configure schedules in the Health app. The system handles notifications and dose logging. Third-party apps observe, they don't drive.

### `HKMedicationDoseEvent`

A sample recording a single dose:

```swift
// Dose-event filters are `HKQuery` class methods. The medication filter takes the
// concept's `HKHealthConceptIdentifier` (concept.identifier), and the status filter
// takes an `HKMedicationDoseEvent.LogStatus`.
let predicate = NSCompoundPredicate(andPredicateWithSubpredicates: [
    HKQuery.predicateForSamples(withStart: startOfDay, end: .now),
    HKQuery.predicateForMedicationDoseEvent(medicationConceptIdentifier: concept.identifier),
    HKQuery.predicateForMedicationDoseEvent(status: .taken)
])

// There is no typed `HKSamplePredicate.medicationDoseEvent` factory — use the generic
// `.sample(type:predicate:)` with the dose-event sample type, then cast the results.
let descriptor = HKSampleQueryDescriptor(
    predicates: [.sample(type: HKObjectType.medicationDoseEventType(), predicate: predicate)],
    sortDescriptors: [SortDescriptor(\.startDate, order: .reverse)],
    limit: 1
)
let doses = try await descriptor.result(for: store)
    .compactMap { $0 as? HKMedicationDoseEvent }
```

Key properties:
- `medicationConceptIdentifier: HKHealthConceptIdentifier` (a typed identifier, **not** a `String`)
- `logStatus: HKMedicationDoseEvent.LogStatus` — `.taken`, `.skipped`, `.snoozed`, `.notInteracted`, `.notLogged`, `.notificationNotSent`
- `scheduleType: HKMedicationDoseEvent.ScheduleType` — scheduled vs. "as needed"
- `scheduledDate: Date?` and `scheduledDoseQuantity: Double?`
- `doseQuantity: Double?` — actual amount taken (a `Double` paired with `unit` below, **not** an `HKQuantity`)
- `unit: HKUnit`

## Per-Object Authorization for Medications

**This is the biggest departure from normal HealthKit.** Medications do not use the familiar per-type authorization sheet. Your app asks for the medication *type*, and the system shows a sheet listing the user's medications so they can choose which ones to share.

```swift
import SwiftUI
import HealthKit
import HealthKitUI

struct MedicationsView: View {
    @State private var triggerAuth = false
    let store = HKHealthStore()

    var body: some View {
        Button("Choose medications to share") { triggerAuth = true }
            .healthDataAccessRequest(
                store: store,
                objectType: HKObjectType.userAnnotatedMedicationType(),
                trigger: triggerAuth
            ) { result in
                // Result<Bool, Error>: success means the request ran, not that anything was shared.
            }
    }
}
```

Outside SwiftUI, and on watchOS where that modifier is unavailable, call `try await store.requestPerObjectReadAuthorization(for: HKObjectType.userAnnotatedMedicationType(), predicate: nil)`.

Consequences:

- Don't pass medication types to `requestAuthorization(toShare:read:)`. It fails with `HKError.errorInvalidArgument`.
- The sheet appears every time you request, even if the user has already answered. Query first, and request only when the user wants to change what they share.
- Authorizing a medication also authorizes its dose events. Don't request those separately.
- Once your app has requested access, the Health app offers a switch to share each newly added medication with it. You do nothing; the medication appears in your next query.
- You cannot know which medications the user has but denied access to. From your app's point of view, denied medications simply do not exist.
- Use `HKObjectType.userAnnotatedMedicationType().requiresPerObjectAuthorization()` to branch if needed (`requiresPerObjectAuthorization` is an `HKObjectType` instance method; get the type via the `HKObjectType.userAnnotatedMedicationType()` factory, not a bare `HKUserAnnotatedMedicationType()` init).

This is the same privacy-protective design as HealthKit reads broadly — denials are invisible — but scoped per medication instead of per type.

## Linking Medications to Symptoms (No Built-in API)

There is no framework-level API for "this symptom was caused by that medication." Apple's sample app maintains a client-side dictionary keyed by RxNorm code to map medications to relevant symptoms:

```swift
let symptomMap: [String: [SymptomModel]] = [
    "105929": [                                    // Piroxicam
        SymptomModel(name: "Headache", categoryID: .headache),
        SymptomModel(name: "Nausea", categoryID: .nausea),
        SymptomModel(name: "Diarrhea", categoryID: .diarrhea),
    ],
    // ...
]
```

Symptoms themselves are ordinary `HKCategorySample`. Most take an `HKCategoryValueSeverity`:

```swift
let now = Date()
let sample = HKCategorySample(
    type: HKCategoryType(.headache),
    value: HKCategoryValueSeverity.moderate.rawValue,
    start: now,
    end: now
)
try await store.save(sample)
```

**Don't save your own enum's raw values.** `HKCategoryValueSeverity` runs `.unspecified` = 0, `.notPresent` = 1, `.mild` = 2, `.moderate` = 3, `.severe` = 4. A custom `none = 0, mild, moderate…` scale compiles, but its "moderate" (2) is stored as mild. Map each UI level to an `HKCategoryValueSeverity` case. Some symptoms use another value type (`HKCategoryValuePresence`, for example); the comment beside each identifier in `HKTypeIdentifiers.h` names it.

## Reproductive Health — Menopausal State `OS27`

HealthKit adds a menopausal-state category (`HKCategoryTypeIdentifierMenopausalState`, all platforms 27) for cycle-tracking and reproductive-health apps. Like State of Mind and Medications, this is **sensitive** data — apply the same authorization care described at the top of this file and in `authorization-and-privacy.md`.

```swift
@available(anyAppleOS 27, *)
func logMenopausalState(_ store: HKHealthStore) async throws {
    let date = Date()
    let sample = HKCategorySample(
        type: HKCategoryType(.menopausalState),
        value: HKCategoryValueMenopausalState.perimenopause.rawValue,
        start: date,
        end: date
    )
    try await store.save(sample)
}
```

**Start and end must be the same date**, or the save fails. Passing `.now` twice gives two slightly different dates, so store the date once.

The three values are `.menopause`, `.perimenopause`, and `.none`. `.none` means the person confirmed neither state; it does not mean missing data. `HKCategoryValueMenopausalState` conforms to `HKCategoryValuePredicateProviding`, so you can filter category queries by value directly. (Note: the `HKCategoryValueVaginalBleeding` category is not new in 27 — don't gate it on `OS27`.)

## Info.plist

State of Mind and Medications use the same keys as any HealthKit feature:

- `NSHealthShareUsageDescription` – reading either one
- `NSHealthUpdateUsageDescription` – saving State of Mind or symptom samples (medications are read-only, so they don't need it)

Write purpose strings that honestly describe why the app needs mental-health or medication data. App Review Guideline 5.1.3 calls health, fitness and medical data especially sensitive and adds rules for apps that use it.

## Common Mistakes

| Mistake | Fix |
|---|---|
| Showing only an average across very good and very bad days | They cancel to neutral, on the raw scale and as a percentage. Show the range or a count per `valenceClassification` too. |
| Trying to request medication access via `requestAuthorization` | It fails with `errorInvalidArgument`. Use `healthDataAccessRequest(store:objectType:…)` or `requestPerObjectReadAuthorization(for:predicate:)`. |
| Saving a symptom with a custom enum's raw value | The scale doesn't match `HKCategoryValueSeverity`, so the wrong severity is stored. Save `HKCategoryValueSeverity` raw values. |
| Expecting a framework API linking symptoms to medications | There isn't one. Apple's sample uses an RxNorm → symptom-list dictionary client-side. |
| Assuming one `.dailyMood` sample per day | Nothing in the API documents that limit, and other apps can write too. Handle several samples for the same day. |
| Trying to request access per `Label` or `Association` | Authorization covers `stateOfMindType()` as a whole. Labels and associations are filters for your query, not permissions. |
| Displaying raw valence numbers to users | Users understand emotional language, not `-0.2 to 0.8`. Map to the 7-bucket `ValenceClassification` or emoji. |
| Failing to treat denied medication reads as "no data" | Per privacy design, denials are invisible; empty queries must render as empty states, not errors. |

## Resources

**WWDC**: 2024-10109, 2025-321

**Docs**: /healthkit/hkstateofmind, /healthkit/hkmedicationconcept, /healthkit/hkuserannotatedmedication, /healthkit/hkmedicationdoseevent, /healthkit/hkclinicalcoding, /healthkit/hkuserannotatedmedicationquerydescriptor, /healthkit/logging-symptoms-associated-with-a-medication, /healthkit/visualizing-healthkit-state-of-mind-in-visionos, /healthkit/recording-and-querying-menopausal-state, /swiftui/view/healthdataaccessrequest(store:sharetypes:readtypes:trigger:completion:), /swiftui/view/healthdataaccessrequest(store:objecttype:predicate:trigger:completion:), /healthkit/hkhealthstore/requestperobjectreadauthorization(for:predicate:completion:)

**Skills**: axiom-health (fundamentals, authorization-and-privacy, queries, sync-and-background)
