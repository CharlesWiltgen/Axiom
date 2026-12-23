
# Contacts API Reference

## Overview

The Contacts framework provides programmatic access to the system contact database. ContactsUI provides system view controllers for contact selection and display. ContactProvider enables apps to expose their own contacts to the system.

**Platform**: not tvOS

---

# Part 1: CNContactStore

The primary gateway for contact data. Because `CNContactStore` fetch methods perform I/O, it's recommended that you avoid using the main thread to execute fetches.

## Authorization

```swift
// Check status (static method)
let status = CNContactStore.authorizationStatus(for: .contacts)
// Returns: .notDetermined, .restricted, .denied, .authorized, .limited

// Request access
let store = CNContactStore()
try await store.requestAccess(for: .contacts)  // Returns Bool
```

**Info.plist required**: `NSContactsUsageDescription` (crash without it).

**Special entitlement**: `com.apple.developer.contacts.notes` — required to read/write `note` field. Requires Apple approval.

## Fetching Contacts

```swift
// Single contact by identifier
let contact = try store.unifiedContact(
    withIdentifier: identifier,
    keysToFetch: keys
)

// Search by predicate
let contacts = try store.unifiedContacts(
    matching: predicate,
    keysToFetch: keys
)

// Memory-efficient enumeration
let request = CNContactFetchRequest(keysToFetch: keys)
request.predicate = predicate  // Optional filter
request.sortOrder = .userDefault  // .none, .givenName, .familyName, .userDefault
try store.enumerateContacts(with: request) { contact, stop in
    // stop.pointee = true to break early
}
```

## Built-in Predicates

```swift
CNContact.predicateForContacts(matchingName: "John")
CNContact.predicateForContacts(matchingEmailAddress: "john@example.com")
CNContact.predicateForContacts(matching: CNPhoneNumber(stringValue: "+1555..."))
CNContact.predicateForContacts(withIdentifiers: [id1, id2])
CNContact.predicateForContactsInGroup(withIdentifier: groupId)
CNContact.predicateForContactsInContainer(withIdentifier: containerId)
```

For `CNContactStore` contact fetches, only these built-in predicates work — generic `NSPredicate` and compound predicates are unsupported. Results are unified contacts (linked contacts merged in memory, on by default) whose `identifier` differs from every linked contact's; refetch with the unified identifier.

## Containers and Groups

```swift
try store.containers(matching: predicate)     // [CNContainer]
try store.groups(matching: predicate)         // [CNGroup]
store.defaultContainerIdentifier()            // String (method, not property)
```

**CNContainer types**: `.local`, `.exchange`, `.cardDAV`, `.unassigned`

A contact lives in exactly one container. iCloud: one container, many groups, no subgroups. Exchange: no groups, possibly several containers (folders).

## Change Tracking

```swift
store.currentHistoryToken  // Data? — the store's token now, not the token of a fetch
```

For incremental sync, save `CNFetchResult.currentHistoryToken` from the fetch itself. The methods that return a `CNFetchResult` are Objective-C only (Part 11).

## Change Notification

```swift
NotificationCenter.default.addObserver(
    forName: .CNContactStoreDidChange, object: nil, queue: .main
) { _ in
    // Refetch visible contacts
}
```

## Save Operations

```swift
let saveRequest = CNSaveRequest()
saveRequest.add(contact, toContainerWithIdentifier: nil)  // nil = default
saveRequest.update(contact)
saveRequest.delete(contact.mutableCopy() as! CNMutableContact)
try store.execute(saveRequest)
```

---

# Part 2: CNContact Key Descriptors

You MUST specify which properties to fetch. Accessing an unfetched property raises the Objective-C exception `CNContactPropertyNotFetchedExceptionName`. Unsure what was fetched? Check `contact.isKeyAvailable(_:)` / `areKeysAvailable(_:)` and refetch by identifier if false.

## Common Key Constants

| Key | Property |
|-----|----------|
| `CNContactIdentifierKey` | `identifier` |
| `CNContactGivenNameKey` | `givenName` |
| `CNContactFamilyNameKey` | `familyName` |
| `CNContactMiddleNameKey` | `middleName` |
| `CNContactNamePrefixKey` | `namePrefix` |
| `CNContactNameSuffixKey` | `nameSuffix` |
| `CNContactNicknameKey` | `nickname` |
| `CNContactOrganizationNameKey` | `organizationName` |
| `CNContactJobTitleKey` | `jobTitle` |
| `CNContactDepartmentNameKey` | `departmentName` |
| `CNContactPhoneNumbersKey` | `phoneNumbers` |
| `CNContactEmailAddressesKey` | `emailAddresses` |
| `CNContactPostalAddressesKey` | `postalAddresses` |
| `CNContactUrlAddressesKey` | `urlAddresses` |
| `CNContactSocialProfilesKey` | `socialProfiles` |
| `CNContactInstantMessageAddressesKey` | `instantMessageAddresses` |
| `CNContactBirthdayKey` | `birthday` |
| `CNContactNonGregorianBirthdayKey` | `nonGregorianBirthday` |
| `CNContactDatesKey` | `dates` |
| `CNContactNoteKey` | `note` (requires entitlement) |
| `CNContactImageDataKey` | `imageData` |
| `CNContactThumbnailImageDataKey` | `thumbnailImageData` |
| `CNContactImageDataAvailableKey` | `imageDataAvailable` |
| `CNContactRelationsKey` | `contactRelations` |
| `CNContactTypeKey` | `contactType` (.person, .organization) |

## Convenience Descriptors

```swift
// All keys needed for name display (locale-aware)
CNContactFormatter.descriptorForRequiredKeys(for: .fullName)
CNContactFormatter.descriptorForRequiredKeys(for: .phoneticFullName)

// All keys needed for vCard export
CNContactVCardSerialization.descriptorForRequiredKeys()
```

**Always prefer formatter descriptors** over manual key lists for name display.

---

# Part 3: CNMutableContact

Mutable subclass of `CNContact`. **Not thread-safe** — use immutable `CNContact` for cross-thread access.

## Creating a Contact

```swift
let contact = CNMutableContact()
contact.givenName = "Jane"
contact.familyName = "Appleseed"
contact.organizationName = "Apple Inc."
contact.jobTitle = "Engineer"

// Phone numbers
contact.phoneNumbers = [
    CNLabeledValue(label: CNLabelPhoneNumberMobile,
                   value: CNPhoneNumber(stringValue: "+15551234567")),
    CNLabeledValue(label: CNLabelWork,
                   value: CNPhoneNumber(stringValue: "+15559876543"))
]

// Email addresses
contact.emailAddresses = [
    CNLabeledValue(label: CNLabelHome, value: "jane@example.com" as NSString),
    CNLabeledValue(label: CNLabelWork, value: "jane@apple.com" as NSString)
]

// Postal addresses
let address = CNMutablePostalAddress()
address.street = "1 Apple Park Way"
address.city = "Cupertino"
address.state = "CA"
address.postalCode = "95014"
address.country = "United States"
contact.postalAddresses = [CNLabeledValue(label: CNLabelWork, value: address)]

// Birthday
contact.birthday = DateComponents(year: 1990, month: 6, day: 15)

// Photo
contact.imageData = imageData
```

## Removing Values

Set strings/arrays to empty, other properties to `nil`.

## Constraint

"You may modify only those properties whose values you fetched from the contacts database."

---

# Part 4: CNSaveRequest

Batch operations for contacts and groups. Don't touch the objects in a request while `execute` runs — they may be modified.

**Platform**: not watchOS

## Contact Operations

```swift
let request = CNSaveRequest()
request.add(contact, toContainerWithIdentifier: containerId)  // nil = default
request.update(contact)
request.delete(contact)
```

## Group Operations

```swift
request.add(group, toContainerWithIdentifier: containerId)
request.update(group)
request.delete(group)
request.addMember(contact, to: group)
request.removeMember(contact, from: group)
```

**Subgroups**: `addSubgroup(_:to:)` and `removeSubgroup(_:from:)` are macOS only — `API_AVAILABLE(macos(10.11)) API_UNAVAILABLE(ios)`. On iOS, group membership goes through `addMember`/`removeMember`.

## Properties

| Property | Type | Notes |
|----------|------|-------|
| `shouldRefetchContacts` | `Bool` | Refetch added/updated contacts post-execution |
| `transactionAuthor` | `String?` | Identifies who made the change (for change history filtering) |

## Execution

```swift
try store.execute(request)
```

**Concurrency**: "Last change wins" for overlapping concurrent changes.

---

# Part 5: CNContactFormatter

Locale-aware name formatting.

```swift
let formatter = CNContactFormatter()

// Format name
let name = formatter.string(from: contact)  // String?
let formatted = CNContactFormatter.string(from: contact, style: .fullName)

// Attributed string variants
let attributed = formatter.attributedString(from: contact)

// Locale information
let order = CNContactFormatter.nameOrder(for: contact)  // .givenNameFirst, .familyNameFirst
let delimiter = CNContactFormatter.delimiter(for: contact)  // Locale-appropriate separator
```

## Styles

| Style | Example |
|-------|---------|
| `.fullName` | "Jane Appleseed" or "Appleseed Jane" (per locale) |
| `.phoneticFullName` | Phonetic representation |

---

# Part 6: CNContactVCardSerialization

```swift
// Export contacts to vCard data
let data = try CNContactVCardSerialization.data(with: contacts)

// Import contacts from vCard data
let imported = try CNContactVCardSerialization.contacts(with: data)

// Required keys for export
let keys = CNContactVCardSerialization.descriptorForRequiredKeys()
```

---

# Part 7: ContactsUI

## CNContactPickerViewController

Lets users pick contacts **without requiring app-level authorization**. App receives one-time snapshot.

```swift
let picker = CNContactPickerViewController()
picker.delegate = self
picker.displayedPropertyKeys = [CNContactPhoneNumbersKey, CNContactEmailAddressesKey]
present(picker, animated: true)
```

### Predicates (set BEFORE presentation)

```swift
// Which contacts are selectable
picker.predicateForEnablingContact = NSPredicate(
    format: "phoneNumbers.@count > 0"
)

// Auto-select whole contact (skip property selection)
picker.predicateForSelectionOfContact = NSPredicate(
    format: "emailAddresses.@count > 0"
)

// Which properties can be selected individually
picker.predicateForSelectionOfProperty = NSPredicate(
    format: "key == 'phoneNumbers'"
)
```

**Gotcha**: Changing predicates only takes effect before the view is presented.

### Delegate (CNContactPickerDelegate)

```swift
func contactPicker(_ picker: CNContactPickerViewController,
                   didSelect contact: CNContact) { }
func contactPicker(_ picker: CNContactPickerViewController,
                   didSelect contacts: [CNContact]) { }  // Multi-selection
func contactPicker(_ picker: CNContactPickerViewController,
                   didSelect contactProperty: CNContactProperty) { }
func contactPickerDidCancel(_ picker: CNContactPickerViewController) { }
```

## CNContactViewController

Display a single contact with three initialization modes. Fetch an existing contact with `CNContactViewController.descriptorForRequiredKeys()` in `keysToFetch`:

```swift
// Existing contact
let vcExisting = CNContactViewController(for: contact)

// Unknown contact (partial data)
let vcUnknown = CNContactViewController(forUnknownContact: partialContact)

// New contact
let vcNew = CNContactViewController(forNewContact: nil)

// Display mode
vcExisting.allowsEditing = true
vcExisting.allowsActions = true  // Call, message, email buttons
vcExisting.displayedPropertyKeys = [CNContactPhoneNumbersKey]
vcExisting.highlightProperty(withKey: CNContactPhoneNumbersKey, identifier: nil)
```

---

# Part 8: Contact Access Button

SwiftUI component for privacy-conscious contact access. One match: a tap grants access to it. Several matches: a tap opens a view to choose from them. Status `.denied`: it prompts to allow access. Status `.authorized`: it doesn't appear.

```swift
ContactAccessButton(queryString: searchText) { identifiers in
    // Approval callback is synchronous — hop into a Task for async work
    Task {
        let contacts = await fetchContacts(withIdentifiers: identifiers)
    }
}
```

### Caption Options

| Value | Shows |
|-------|-------|
| `.defaultText` | Default text |
| `.email` | Email address |
| `.phone` | Phone number |

### Modifiers

```swift
.font(.system(size: 17, weight: .bold))
.foregroundStyle(.gray)
.tint(.green)
.contactAccessButtonCaption(.phone)
.contactAccessButtonStyle(ContactAccessButton.Style(imageWidth: 30))
```

### Security

Button only grants access when:
- **Legible**: Sufficient contrast between text and background
- **Unobstructed**: Entire button visible, not clipped
- **Validated tap**: Real user interaction, not simulated

---

# Part 9: contactAccessPicker

Modal sheet for managing limited access contact set. For bulk or non-immediate use cases.

```swift
@State private var isPresented = false

Button("Share More Contacts") {
    isPresented.toggle()
}
.contactAccessPicker(isPresented: $isPresented) { identifiers in
    // identifiers: [String] — newly permitted contacts only
    // Completion handler is synchronous — hop into a Task for async work
    Task {
        let contacts = await fetchContacts(withIdentifiers: identifiers)
    }
}
```

**Difference from CNContactPickerViewController**: `contactAccessPicker` changes persistent access. `CNContactPickerViewController` provides one-time snapshots.

---

# Part 10: ContactProvider Framework

Enables apps to expose contacts to the system Contacts ecosystem from third-party sources.

## Architecture

1. **Main app** controls the extension via `ContactProviderManager`
2. **Extension** enumerates contacts to the system
3. The extension runs in its own process, so it reads data the app stored through an **App Group** container

## ContactProviderManager (Main App Only)

```swift
import ContactProvider

let manager = try ContactProviderManager()  // DefaultContactProviderDomain, the only one it registers

try await manager.enable()            // Async — may prompt user
try await manager.disable()           // Deactivate
try await manager.reset()             // Clear all provider contacts
try await manager.invalidate()        // Terminate extension
try await manager.signalEnumerator(for: .rootContainer)  // Trigger enumeration (the default)

manager.isEnabled                     // Bool — activation state
```

**Cannot be used in app extensions** — main app only.

Provided contacts are read-only to other apps. People enable/disable each provider in Settings; disabling hides its contacts, and deleting the app deletes the extension and all its contacts. Besides `signalEnumerator`, Contacts syncs every enabled domain at low priority overnight on power. Xcode has a Contact Provider Extension target template.

## ContactProviderExtension Protocol

```swift
import ContactProvider
import ExtensionFoundation

@main
class Provider: ContactProviderExtension {
    required init() {}  // AppExtension requires init()

    func configure(for domain: ContactProviderDomain) {
        // Setup data access
    }

    func enumerator(for collection: ContactItem.Identifier)
        -> ContactItemEnumerator {
        return MyEnumerator()
    }

    func invalidate() async throws {
        // Cleanup
    }
}
```

**Info.plist**: Extension point `com.apple.contact.provider.extension`

## Enumeration

Two patterns:
1. **Content enumeration** — full initial sync via `ContactItemContentObserver`
2. **Change enumeration** — incremental updates via `ContactItemChangeObserver` and `ContactItemSyncAnchor`

```swift
class MyEnumerator: ContactItemEnumerator {
    func enumerateContent(
        in page: ContactItemPage,
        for observer: ContactItemContentObserver
    ) async {
        let contact = CNMutableContact()
        contact.givenName = "Jane"
        contact.familyName = "Appleseed"
        let item = ContactItem.contact(contact, ContactItem.Identifier("jane-001"))
        observer.didEnumerate([item])
        observer.didFinishEnumeratingContent(upTo: generationMarker)
    }

    func enumerateChanges(
        startingAt anchor: ContactItemSyncAnchor,
        for observer: ContactItemChangeObserver
    ) async {
        // Incremental updates since anchor
        observer.didFinishEnumeratingChanges(upTo: newAnchor, moreComing: false)
    }

    func invalidate() async {}
}
```

## ContactProvider Errors

| Case | Meaning |
|------|---------|
| `featureNotAvailable` | Framework not available |
| `deniedByUser` | User rejected |
| `extensionNotFound` | Extension not registered |
| `enumerationTimeout` | Extension too slow |
| `cannotEnumerate` | Enumeration failed |
| `pageExpired` | Content page expired |
| `changeAnchorExpired` | Sync anchor expired |
| `itemsLimitReached` | Too many contacts |
| `extensionInvalidated` | App invalidated the extension while it was enumerating |
| `extensionInvalidateTimeout` | Invalidate operation timed out |
| `domainNotRegistered` | Domain has not been registered |

---

# Part 11: Change History (TN3149)

## CNChangeHistoryFetchRequest

```swift
let request = CNChangeHistoryFetchRequest()
request.startingToken = savedToken           // nil = full fetch
request.includeGroupChanges = false          // Default NO
request.mutableObjects = false               // Default NO
request.shouldUnifyResults = true            // Default YES
request.additionalContactKeyDescriptors = [
    CNContactFormatter.descriptorForRequiredKeys(for: .fullName)
]
request.excludedTransactionAuthors = [Bundle.main.bundleIdentifier!]
```

## CNChangeHistoryEventVisitor Protocol

```swift
// Required
func visit(_ event: CNChangeHistoryDropEverythingEvent)   // Full re-sync
func visit(_ event: CNChangeHistoryAddContactEvent)        // New contact
func visit(_ event: CNChangeHistoryUpdateContactEvent)     // Modified
func visit(_ event: CNChangeHistoryDeleteContactEvent)     // Deleted

// Optional (when includeGroupChanges = true)
func visit(_ event: CNChangeHistoryAddGroupEvent)
func visit(_ event: CNChangeHistoryUpdateGroupEvent)
func visit(_ event: CNChangeHistoryDeleteGroupEvent)
func visit(_ event: CNChangeHistoryAddMemberToGroupEvent)
func visit(_ event: CNChangeHistoryRemoveMemberFromGroupEvent)
func visit(_ event: CNChangeHistoryAddSubgroupToGroupEvent)
func visit(_ event: CNChangeHistoryRemoveSubgroupFromGroupEvent)
```

**Must use visitor pattern** — do NOT use `isKindOfClass:` to determine event type.

**Gotcha**: `enumeratorForChangeHistoryFetchRequest:error:` is **Objective-C only** — unavailable in Swift.

**Token expiration**: Returns `DropEverything` + `Add` events for all contacts (and groups, with `includeGroupChanges`) — same code handles full and incremental sync.

**Transaction authors**: Use reverse-domain notation (bundle identifier). Filters results but doesn't provide attribution.

---

# Part 12: Error Reference

## CNError Codes

| Category | Code | Meaning |
|----------|------|---------|
| Authorization | `authorizationDenied` | No permission |
| Authorization | `featureDisabledByUser` | Feature turned off |
| Data | `recordDoesNotExist` | Contact/group deleted |
| Data | `recordNotWritable` | Read-only contact |
| Data | `insertedRecordAlreadyExists` | Duplicate insert |
| Validation | `validationTypeMismatch` | Wrong value type |
| Validation | `validationMultipleErrors` | Multiple validation failures |
| History | `changeHistoryExpired` | Sync token expired |
| History | `changeHistoryInvalidAnchor` | Bad sync anchor |
| History | `changeHistoryInvalidFetchRequest` | Invalid request |

Error `userInfo` provides: `affectedRecords`, `affectedRecordIdentifiers`, `keyPaths`.

---

# Part 13: Platform Availability

| API | iOS | macOS | watchOS | visionOS |
|-----|-----|-------|---------|----------|
| CNContactStore | ✓ | ✓ | ✓ | ✓ |
| Limited access (`.limited` status) | ✓ | Catalyst | ✓ | ✓ |
| CNContactPickerViewController | ✓ | Catalyst; AppKit has `CNContactPicker` | — | ✓ |
| CNContactViewController | ✓ | ✓ (an `NSViewController` with only a `contact` property) | — | ✓ |
| ContactAccessButton | ✓ | Catalyst | — | — |
| contactAccessPicker | ✓ | — | — | — |
| ContactProvider | ✓ | — | — | — |
| CNChangeHistoryFetchRequest | ✓ | ✓ | ✓ | ✓ |
| CNSaveRequest | ✓ | ✓ | — | ✓ |

---

## Resources

**WWDC**: 2024-10121

**Docs**: /contacts, /contacts/cncontactstore, /contacts/cnmutablecontact, /contactsui, /contactsui/cncontactpickerviewcontroller, /contactprovider, /technotes/tn3149-fetching-change-history-events

**Skills**: contacts, eventkit-ref, privacy-ux
