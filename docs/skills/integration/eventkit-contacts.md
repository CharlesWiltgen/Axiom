---
name: eventkit-contacts
description: Calendar events, reminders, and contacts skill suite
skill_type: suite
version: 1.0
apple_platforms: not tvOS
---

# EventKit & Contacts

Four skills covering calendar events, reminders, and contact access for iOS. Built around the EventKit access levels and the Contacts limited-access model.

## Skills in This Suite

| Skill | Type | What It Covers |
|-------|------|----------------|
| **axiom-eventkit** | Discipline | Access tier decision tree, permission model, EventKitUI patterns, reminder patterns, store lifecycle, migration, pressure scenarios |
| **axiom-eventkit-ref** | Reference | EKEventStore, EKEvent, EKReminder, EKAlarm, EKRecurrenceRule, EventKitUI controllers, Siri Event Suggestions, virtual conference extensions, error codes |
| **axiom-contacts** | Discipline | Access level decision tree, Contact Access Button, picker vs store decisions, key fetching discipline, ContactProvider, pressure scenarios |
| **axiom-contacts-ref** | Reference | CNContactStore, CNMutableContact, CNSaveRequest, CNContactFormatter, ContactsUI, ContactProvider, change history sync, error codes |

## When to Use

**EventKit skills** when you're:
- Adding events to the user's calendar
- Creating or managing reminders
- Choosing between EventKitUI, write-only, or full access
- Migrating from deprecated permission APIs
- Implementing Siri Event Suggestions or virtual conference extensions

**Contacts skills** when you're:
- Reading or writing contacts
- Choosing between picker, Contact Access Button, or full store access
- Implementing contact search or selection UIs
- Handling limited contact access
- Building a Contact Provider extension

## Example Prompts

- "How do I add an event to the user's calendar?"
- "What's the difference between write-only and full Calendar access?"
- "How do I create reminders programmatically?"
- "How do I let users pick a contact in SwiftUI?"
- "What's the Contact Access Button and when should I use it?"
- "How do I implement Siri Event Suggestions for restaurant reservations?"
- "How do I handle limited contact access?"
- "How do I detect contact changes for sync?"

## Key Concepts

### EventKit: Three Access Tiers

Most apps only need **Tier 1** — zero permission prompts.

| Tier | Method | Use Case |
|------|--------|----------|
| No access | `EKEventEditViewController` | Add single events via out-of-process system UI |
| No access | Siri Event Suggestions | Reservation-style events (restaurant, flight, hotel) |
| Write-only | `requestWriteOnlyAccessToEvents()` | Custom UI, batch saves, silent creation |
| Full access | `requestFullAccessToEvents()` | Read, modify, delete existing events |
| Full access | `requestFullAccessToReminders()` | All reminder operations (no write-only tier) |

### Contacts: Four Authorization Levels

Most apps should use **Contact Access Button** or **CNContactPickerViewController** — no authorization needed.

| Level | Behavior |
|-------|----------|
| Not Determined | ContactAccessButton works — auto-triggers simplified prompt on tap |
| Limited | App sees only user-selected contacts. Same API surface, different visibility. |
| Full | Read/write all contacts. Reserve for apps where contacts are the core feature. |
| Denied | No access to contact data. |

### Key Pattern: Adding a Calendar Event (Zero Permissions)

```swift
let store = EKEventStore()
let event = EKEvent(eventStore: store)
event.title = "Team Standup"
event.startDate = startDate
event.endDate = Calendar.current.date(byAdding: .hour, value: 1, to: startDate) ?? startDate

let editVC = EKEventEditViewController()
editVC.event = event
editVC.eventStore = store
editVC.editViewDelegate = self
present(editVC, animated: true)  // No permission prompt needed
```

### Key Pattern: Contact Access Button

```swift
ContactAccessButton(queryString: searchText) { identifiers in
    // The approval closure is synchronous, so async work goes in a Task
    Task {
        let contacts = await fetchContacts(withIdentifiers: identifiers)
        // Use the newly accessible contacts
    }
}
```

## Common Mistakes

| Mistake | Cost | Fix |
|---------|------|-----|
| Requesting full Calendar access for "add to calendar" | More people deny the prompt | Use EventKitUI or write-only access |
| Calling deprecated `requestAccess(to:)` | Throws error, no prompt | Use `requestFullAccessToEvents()` |
| Missing the access-level usage-description key | With no key, the request is denied without a prompt. With only an older key, Apple's docs disagree on whether it falls back or is denied | Add `NSCalendarsFullAccessUsageDescription` (or the key matching the level you request) |
| Accessing unfetched key on CNContact | Crash | Always specify `keysToFetch` |
| Using CNContactStore for one-time picking | Unnecessary permission prompt | Use CNContactPickerViewController |
| Ignoring `.limited` contact status | "Missing contacts" bug | Show ContactAccessButton |

## Related

- [extensions-widgets](/skills/integration/extensions-widgets) – If combining calendar data with widgets
- [privacy-ux](/skills/integration/privacy-ux) – General iOS privacy and permission UX patterns
- [background-processing](/skills/integration/background-processing) – If scheduling background calendar sync

## Resources

**WWDC**: 2023-10052, 2024-10121, 2020-10197

**Docs**: /eventkit, /eventkitui, /contacts, /contactsui, /contactprovider, /technotes/tn3152-migrating-to-the-latest-calendar-access-levels, /technotes/tn3153-adopting-api-changes-for-eventkit-in-ios-macos-and-watchos, /technotes/tn3149-fetching-change-history-events
