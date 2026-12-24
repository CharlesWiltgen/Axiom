
# EventKit API Reference

## Overview

EventKit provides programmatic access to the Calendar and Reminders databases. EventKitUI provides system view controllers for calendar UI. This reference covers the complete API surface for both frameworks.

For access tier decision tree and best practices, see the **eventkit** discipline skill.

**Platform**: not tvOS; read-only on watchOS, where every `save`, `remove`, `saveCalendar`, `removeCalendar` and `commit` is unavailable (compile error)

---

# Part 1: EKEventStore

The central hub for all calendar and reminder operations. Create one per app and reuse it.

## Initialization

```swift
let store = EKEventStore()           // Standard
let store = EKEventStore(sources: [source])  // Scoped to specific sources
```

## Authorization

```swift
// Events
try await store.requestWriteOnlyAccessToEvents()  // Returns Bool
try await store.requestFullAccessToEvents()         // Returns Bool

// Reminders (full access only)
try await store.requestFullAccessToReminders()      // Returns Bool

// Check status
let status = EKEventStore.authorizationStatus(for: .event)  // Static method
// Returns: .notDetermined, .restricted, .denied, .fullAccess, .writeOnly
// Deprecated: .authorized (maps to .fullAccess conceptually)
```

## Info.plist Keys

| Key | When Required |
|-----|---------------|
| `NSCalendarsWriteOnlyAccessUsageDescription` | Write-only access |
| `NSCalendarsFullAccessUsageDescription` | Full event access |
| `NSRemindersFullAccessUsageDescription` | Reminder access |

**Always add the key for the access level you request.** With no usage description key at all, the system denies the request without prompting. Apple's docs disagree on what happens when only the older `NSCalendarsUsageDescription` / `NSRemindersUsageDescription` is present: TN3153 says EventKit uses it as a fallback, while "Accessing the event store" says a request backed only by the older calendar key is denied. The older keys and EventKitUI's `NSContactsUsageDescription` served OS versions below the current floor; TN3152 says to remove them.

## Calendar & Source Access

```swift
store.calendars(for: .event)              // [EKCalendar] — all event calendars
store.calendars(for: .reminder)           // [EKCalendar] — all reminder calendars
store.calendar(withIdentifier: id)        // EKCalendar?
store.defaultCalendarForNewEvents         // EKCalendar? — user's default
store.defaultCalendarForNewReminders()    // EKCalendar?
store.sources                             // [EKSource] — all accounts
store.delegateSources                     // [EKSource] — delegate accounts
```

## Calendar Management

```swift
try store.saveCalendar(calendar, commit: true)
try store.removeCalendar(calendar, commit: true)
```

## Event Operations

```swift
// Fetch by identifier
store.event(withIdentifier: id)           // EKEvent? — first occurrence for recurring
store.calendarItem(withIdentifier: id)    // EKCalendarItem? — event or reminder
store.calendarItems(withExternalIdentifier: extId)  // [EKCalendarItem]

// Save and remove
try store.save(event, span: .thisEvent, commit: true)
try store.remove(event, span: .thisEvent, commit: true)
// span: .thisEvent | .futureEvents (controls recurring event behavior)
```

## Event Fetching (Synchronous — run on background thread)

```swift
let predicate = store.predicateForEvents(
    withStart: startDate, end: endDate, calendars: nil  // nil = all calendars
)
let events = store.events(matching: predicate)
// Results are NOT sorted — sort manually:
let sorted = events.sorted { $0.compareStartDate(with: $1) == .orderedAscending }
```

**Only Apple-provided predicates work.** A predicate not created by `predicateForEvents(withStart:end:calendars:)` raises an exception. That predicate matches at most a four-year span; a longer range is shortened to its first four years.

## Reminder Fetching (Asynchronous)

```swift
// Predicates
store.predicateForReminders(in: calendars)  // nil = all
store.predicateForIncompleteReminders(
    withDueDateStarting: start, ending: end, calendars: nil
)
store.predicateForCompletedReminders(
    withCompletionDateStarting: start, ending: end, calendars: nil
)

// Fetch (async callback)
let fetchId = store.fetchReminders(matching: predicate) { reminders in
    // reminders: [EKReminder]?
}
store.cancelFetchRequest(fetchId)  // Cancel if needed
```

## Batch Operations

```swift
try store.save(event1, span: .thisEvent, commit: false)
try store.save(event2, span: .thisEvent, commit: false)
try store.commit()    // Atomic commit
store.reset()         // Rollback on failure
```

## Change Notifications

```swift
NotificationCenter.default.addObserver(
    self, selector: #selector(storeChanged),
    name: .EKEventStoreChanged, object: store
)
// Posted when another process, another event store, or your own save/remove changes the
// database, and when the user changes the app's calendar or reminder access.
// Refetch ranges; call event.refresh() only on an event you must keep — false means deleted or invalid
```

---

# Part 2: EKEvent

Represents a calendar event. Inherits from `EKCalendarItem`.

## Creation

```swift
let event = EKEvent(eventStore: store)
```

## Key Properties

| Property | Type | Notes |
|----------|------|-------|
| `title` | `String` | Required for save |
| `startDate` | `Date` | Required for save |
| `endDate` | `Date` | Required for save |
| `calendar` | `EKCalendar` | Required for direct save (not EventKitUI) |
| `isAllDay` | `Bool` | |
| `timeZone` | `TimeZone?` | Defaults to system time zone |
| `location` | `String?` | Full address enables Maps features |
| `structuredLocation` | `EKStructuredLocation?` | Geo-precise location |
| `notes` | `String?` | |
| `url` | `URL?` | |
| `eventIdentifier` | `String` | May be nil until saved; likely changes when the event moves to another calendar, and can change on sync |
| `status` | `EKEventStatus` | Read-only: `.none`, `.confirmed`, `.tentative`, `.canceled`. Apple calls only `.canceled` reliable |
| `availability` | `EKEventAvailability` | `.busy`, `.free`, `.tentative`, `.unavailable`; `.notSupported` when the event's calendar has no availability setting |
| `occurrenceDate` | `Date` | For recurring event instances |
| `isDetached` | `Bool` | True if modified from recurring series |
| `organizer` | `EKParticipant?` | Read-only |
| `birthdayContactIdentifier` | `String?` | For birthday calendar events |

## Inherited from EKCalendarItem

| Property | Type | Notes |
|----------|------|-------|
| `calendarItemIdentifier` | `String` | Unique identifier; lost on a full sync, so keep a fallback lookup |
| `calendarItemExternalIdentifier` | `String` | External (sync) identifier |
| `creationDate` | `Date?` | |
| `lastModifiedDate` | `Date?` | |
| `alarms` | `[EKAlarm]?` | |
| `recurrenceRules` | `[EKRecurrenceRule]?` | |
| `hasAlarms` | `Bool` | |
| `hasRecurrenceRules` | `Bool` | |
| `attendees` | `[EKParticipant]?` | Read-only |

## Methods

```swift
event.compareStartDate(with: otherEvent)  // ComparisonResult
event.refresh()                            // Bool — false if deleted
```

---

# Part 3: EKReminder

Represents a reminder. Inherits from `EKCalendarItem`.

## Creation

```swift
let reminder = EKReminder(eventStore: store)
reminder.title = "Review PR"
reminder.calendar = store.defaultCalendarForNewReminders()  // Required
```

## Key Properties

| Property | Type | Notes |
|----------|------|-------|
| `startDateComponents` | `DateComponents?` | Task start |
| `dueDateComponents` | `DateComponents?` | Due date — use `DateComponents`, NOT `Date`. Any `calendar` set on the components must be Gregorian or an exception is raised (same for `startDateComponents`) |
| `isCompleted` | `Bool` | Setting true auto-populates `completionDate` |
| `completionDate` | `Date?` | Auto-set when `isCompleted = true` |
| `priority` | `Int` | Use `EKReminderPriority` raw values |

## EKReminderPriority

| Case | Raw Value |
|------|-----------|
| `.none` | 0 |
| `.high` | 1 |
| `.medium` | 5 |
| `.low` | 9 |

## Save/Remove

```swift
try store.save(reminder, commit: true)
try store.remove(reminder, commit: true)
// No span parameter — only the first incomplete reminder of a recurring set is obtainable
```

---

# Part 4: EKAlarm

Notification alarm for events or reminders.

```swift
// Time-based
let absoluteAlarm = EKAlarm(absoluteDate: date)       // Specific date/time
let relativeAlarm = EKAlarm(relativeOffset: -3600)    // 1 hour before (seconds)

// Location-based
let location = EKStructuredLocation(title: "Office")
location.geoLocation = CLLocation(latitude: 37.33, longitude: -122.03)
location.radius = 500  // meters

let locationAlarm = EKAlarm()
locationAlarm.structuredLocation = location
locationAlarm.proximity = .enter  // .enter or .leave

reminder.addAlarm(locationAlarm)
```

---

# Part 5: EKRecurrenceRule

```swift
let rule = EKRecurrenceRule(
    recurrenceWith: .weekly,                    // .daily, .weekly, .monthly, .yearly
    interval: 1,                                 // Every 1 week
    daysOfTheWeek: [EKRecurrenceDayOfWeek(.monday), EKRecurrenceDayOfWeek(.wednesday)],
    daysOfTheMonth: nil,
    monthsOfTheYear: nil,
    weeksOfTheYear: nil,
    daysOfTheYear: nil,
    setPositions: nil,
    end: EKRecurrenceEnd(occurrenceCount: 10)   // or EKRecurrenceEnd(end: Date)
)
event.addRecurrenceRule(rule)
```

---

# Part 6: EKCalendar and EKSource

## EKCalendar Properties

| Property | Type | Notes |
|----------|------|-------|
| `title` | `String` | |
| `cgColor` | `CGColor` | macOS additionally exposes `color: NSColor` |
| `type` | `EKCalendarType` | `.local`, `.calDAV`, `.exchange`, `.subscription`, `.birthday` |
| `allowsContentModifications` | `Bool` | Can write to this calendar? |
| `isImmutable` | `Bool` | The calendar itself can't be edited or deleted; you may still be able to add items to it |
| `source` | `EKSource` | Parent account |

## EKSource Properties

| Property | Type |
|----------|------|
| `title` | `String` |
| `sourceType` | `EKSourceType` — `.local`, `.exchange`, `.calDAV`, `.mobileMe`, `.subscribed`, `.birthdays` |
| `sourceIdentifier` | `String` |

---

# Part 7: EventKitUI View Controllers

**Swift 6 note**: `UIViewController` is `@MainActor`, but EventKitUI's delegate protocols carry no actor annotation, so a plain conformance does not compile — `error: conformance of 'MyViewController' to protocol 'EKEventEditViewDelegate' crosses into main actor-isolated code and can cause data races`. Declare every EventKitUI delegate conformance `@preconcurrency`, as the delegate sections below do.

## EKEventEditViewController

Create/edit events. **No permission required** (renders out-of-process).

**Inherits from**: `UINavigationController` (NOT `UIViewController`)

```swift
let editVC = EKEventEditViewController()
editVC.event = event          // nil = new event
editVC.eventStore = store     // Required
editVC.editViewDelegate = self   // self: @preconcurrency EKEventEditViewDelegate
present(editVC, animated: true)
```

### EKEventEditViewDelegate

```swift
extension MyViewController: @preconcurrency EKEventEditViewDelegate {
    func eventEditViewController(
        _ controller: EKEventEditViewController,
        didCompleteWith action: EKEventEditViewAction
    ) {
        // action: .canceled, .saved, .deleted
        dismiss(animated: true)
    }

    func eventEditViewControllerDefaultCalendar(
        forNewEvents controller: EKEventEditViewController
    ) -> EKCalendar {
        return store.defaultCalendarForNewEvents!
    }
}
```

## EKEventViewController

Display event details. **Requires full access**.

**Inherits from**: `UIViewController` (can push onto nav stack)

```swift
let viewVC = EKEventViewController()
viewVC.event = event               // Required
viewVC.allowsEditing = true
viewVC.allowsCalendarPreview = true
viewVC.delegate = self             // self: @preconcurrency EKEventViewDelegate
navigationController?.pushViewController(viewVC, animated: true)
```

### EKEventViewDelegate

```swift
extension MyViewController: @preconcurrency EKEventViewDelegate {
    func eventViewController(
        _ controller: EKEventViewController,
        didCompleteWith action: EKEventViewAction
    ) {
        // action: .done, .responded, .deleted
    }
}
```

**Note**: `EKEventViewController` automatically handles `EKEventStoreChanged` notifications — no manual refresh needed.

## EKCalendarChooser

Calendar selection UI. **Requires write-only or full access**.

```swift
let chooser = EKCalendarChooser(
    selectionStyle: .single,        // .single or .multiple
    displayStyle: .writableCalendarsOnly,  // .allCalendars or .writableCalendarsOnly
    entityType: .event,              // .event or .reminder
    eventStore: store
)
chooser.selectedCalendars = [store.defaultCalendarForNewEvents!]
chooser.showsDoneButton = true
chooser.delegate = self          // self: @preconcurrency EKCalendarChooserDelegate
present(UINavigationController(rootViewController: chooser), animated: true)
```

**Gotcha**: Under write-only access, `displayStyle` is ignored — always shows writable only.

---

# Part 8: Virtual Conference Extension

For apps supporting voice/video calls — integrates directly into Calendar's location picker.

## Extension Setup

1. Add a Virtual Conference Provider Extension target in Xcode
2. Extension point: `com.apple.calendar.virtualconference`
3. Template generates `EKVirtualConferenceProvider` subclass

## EKVirtualConferenceProvider

```swift
@preconcurrency import EventKit

class MyConferenceProvider: EKVirtualConferenceProvider {
    override func fetchAvailableRoomTypes() async throws
        -> [EKVirtualConferenceRoomTypeDescriptor] {
        return [
            EKVirtualConferenceRoomTypeDescriptor(
                title: "Personal Room",
                identifier: "personal_room"
            )
        ]
    }

    override func fetchVirtualConference(
        identifier: EKVirtualConferenceRoomTypeIdentifier
    ) async throws -> EKVirtualConferenceDescriptor {
        let url = EKVirtualConferenceURLDescriptor(
            title: nil,  // Optional — useful when multiple join URLs
            url: URL(string: "https://myapp.com/join/\(identifier)")!
        )
        return EKVirtualConferenceDescriptor(
            title: nil,  // Optional — distinguishes multiple room types
            urlDescriptors: [url],
            conferenceDetails: "Enter code 12345 to join"
        )
    }
}
```

**`@preconcurrency import EventKit` is required here.** The overrides return `EKVirtualConferenceRoomTypeDescriptor` / `EKVirtualConferenceDescriptor`, which are not `Sendable`, from `@concurrent` overrides of a superclass method — under the Swift 6 language mode that is an error (`non-Sendable type 'EKVirtualConferenceDescriptor' cannot be returned from @concurrent override to caller of superclass instance method 'fetchVirtualConference(identifier:)'`). Apple's own Xcode template for this extension point has the same shape and fails identically; `@preconcurrency` downgrades it to a warning.

**Use Universal Links** for join URLs so your app opens directly.

**Syncing**: Events with virtual conference info may sync to devices where your app isn't installed.

---

# Part 9: Siri Event Suggestions

Add reservation-style events to Calendar without requesting any permission. Events appear in the Calendar inbox like invitations.

**Supported types**: restaurant, hotel, flight, train, bus, boat, rental car, ticketed events

```swift
// 1. Create reservation reference
let reference = INSpeakableString(
    vocabularyIdentifier: "booking-\(reservationId)",
    spokenPhrase: "Dinner at Caffè Macs",
    pronunciationHint: nil
)

// 2. Create reservation
let duration = INDateComponentsRange(start: startComponents, end: endComponents)
let location = CLPlacemark(location: clLocation, name: "Caffè Macs", postalAddress: address)  // MKPlacemark is deprecated in 26

let reservation = INRestaurantReservation(
    itemReference: reference,
    reservationStatus: .confirmed,
    reservationHolderName: "Jane Appleseed",
    reservationDuration: duration,
    restaurantLocation: location
)

// 3. Create intent + response
let intent = INGetReservationDetailsIntent(
    reservationContainerReference: reference,
    reservationItemReferences: nil
)
let response = INGetReservationDetailsIntentResponse(code: .success, userActivity: nil)
response.reservations = [reservation]

// 4. Donate interaction
let interaction = INInteraction(intent: intent, response: response)
interaction.donate { error in
    if let error { print("Reservation donation failed: \(error)") }
}
```

### Reservation Types

| Type | Class |
|------|-------|
| Restaurant | `INRestaurantReservation` |
| Hotel | `INLodgingReservation` |
| Flight | `INFlightReservation` |
| Train | `INTrainReservation` |
| Bus | `INBusReservation` |
| Boat | `INBoatReservation` |
| Rental Car | `INRentalCarReservation` |
| Ticketed Event | `INTicketedEventReservation` |

### Update/Cancel

Use the same `itemReference` and container reference (same `vocabularyIdentifier`) across donations. `INReservation` properties are read-only, so build a new reservation each time:
- **Update**: Donate a new reservation with the updated details
- **Cancel**: Donate a new reservation created with `reservationStatus: .canceled`

### Web Markup

Embed schema.org JSON-LD or Microdata in HTML for Safari and Mail:
```html
<script type="application/ld+json">
{
  "@context": "http://schema.org",
  "@type": "FoodEstablishmentReservation",
  "reservationId": "abc123",
  "reservationStatus": "http://schema.org/ReservationConfirmed",
  "startTime": "2024-06-15T19:30:00-07:00",
  "underName": { "@type": "Person", "name": "Jane" },
  "reservationFor": {
    "@type": "FoodEstablishment",
    "name": "Caffè Macs",
    "address": {
      "@type": "PostalAddress",
      "streetAddress": "1 Apple Park Way",
      "addressLocality": "Cupertino",
      "addressRegion": "CA",
      "postalCode": "95014",
      "addressCountry": "US"
    }
  }
}
</script>
```

Apple's markup reference lists only the `http://schema.org` spellings for `@context` and `reservationStatus`, and types `address` as a `PostalAddress` object, not a string. The cancelled status is `http://schema.org/ReservationCancelled`.

**Requires**: Domain registration with Apple, HTTPS, valid DKIM for emails.

### Show in App / Show in Safari

- When app is installed: Calendar shows "Show in App" button — launches app with `INGetReservationDetailsIntent`
- When app is not installed: If the reservation was created with a `url:`, Calendar shows "Show in Safari"

---

# Part 10: Location-Based Reminders

**Required permission**: Full Reminders Access. The alerts arrive only when the user has Location Services turned on. Your app needs `NSLocationWhenInUseUsageDescription` and location authorization only if it reads the current location itself, for example to center a map.

```swift
// Create location-triggered reminder
let reminder = EKReminder(eventStore: store)
reminder.title = "Pick up dry cleaning"
reminder.calendar = store.defaultCalendarForNewReminders()

let location = EKStructuredLocation(title: "Dry Cleaners")
location.geoLocation = CLLocation(latitude: 37.33, longitude: -122.03)
location.radius = 200  // meters

let alarm = EKAlarm()
alarm.structuredLocation = location
alarm.proximity = .enter  // .enter or .leave
reminder.addAlarm(alarm)

try store.save(reminder, commit: true)
```

### Fetching Location Reminders

Reminder fetches are completion-based: `fetchReminders(matching:completion:)` returns an opaque fetch identifier (for `cancelFetchRequest(_:)`), so the results arrive in the callback and there is no `async` form.

```swift
let predicate = store.predicateForReminders(in: nil)
store.fetchReminders(matching: predicate) { reminders in
    let locationReminders = (reminders ?? []).filter { reminder in
        reminder.alarms?.contains { alarm in
            alarm.structuredLocation != nil && alarm.proximity != .none
        } ?? false
    }
    // locationReminders: [EKReminder] — the ones with a location alarm
}
```

---

# Part 11: Error Reference

## EKErrorDomain Codes

| Code | Name | Meaning |
|------|------|---------|
| 0 | `eventNotMutable` | Event is read-only |
| 1 | `noCalendar` | Calendar property not set |
| 2 | `noStartDate` | Missing start date |
| 3 | `noEndDate` | Missing end date |
| 4 | `datesInverted` | End date before start date |
| 6 | `calendarReadOnly` | Calendar doesn't allow modifications |
| 11 | `objectBelongsToDifferentStore` | Cross-store object usage |
| 12 | `invitesCannotBeMoved` | Can't move events with attendees |
| 13 | `invalidSpan` | Invalid span value |
| 16 | `calendarIsImmutable` | System calendar (birthday, etc.) |
| 17 | `sourceDoesNotAllowCalendarAddDelete` | Can't create/delete calendars on this source |
| 18 | `recurringReminderRequiresDueDate` | Recurring reminders need due date |
| 19 | `structuredLocationsNotSupported` | Location alarms not supported |
| 21 | `alarmProximityNotSupported` | Proximity alarms not supported |
| 29 | `eventStoreNotAuthorized` | No permission |

The ordinals come from `EKError.h`, which declares `EKErrorCode` with no explicit values — each name's number is its position in the declaration.

---

# Part 12: Platform Availability Matrix

| API | iOS | macOS | watchOS | visionOS |
|-----|-----|-------|---------|----------|
| EKEventStore | ✓ | ✓ | ✓ | ✓ |
| Access requests (write-only, full) | ✓ | ✓ | ✓ | ✓ |
| Save, remove, `commit()` | ✓ | ✓ | — | ✓ |
| EKEventEditViewController | ✓ | Catalyst only | — | ✓ |
| EKEventViewController | ✓ | Catalyst only | — | ✓ |
| EKCalendarChooser | ✓ | Catalyst only | — | ✓ |
| EKVirtualConferenceProvider | ✓ | ✓ | ✓ | ✓ |
| Creating location alarms (`EKAlarm.proximity`) | ✓ | ✓ | — (can't save) | ✓ |
| Reservation classes' Swift initializers | ✓ | Catalyst only | ✓ | ✓ |
| Schema.org markup (read by Mail and Safari) | ✓ | ✓ | not documented | not documented |

---

## Resources

**WWDC**: 2023-10052, 2020-10197

**Docs**: /eventkit, /eventkitui, /eventkit/ekeventstore, /eventkit/ekevent, /eventkit/ekreminder, /eventkit/ekvirtualconferenceprovider, /technotes/tn3152-migrating-to-the-latest-calendar-access-levels, /technotes/tn3153-adopting-api-changes-for-eventkit-in-ios-macos-and-watchos

**Skills**: eventkit, contacts-ref, extensions-widgets-ref
