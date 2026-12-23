
# iOS File Protection Reference

**Purpose**: Comprehensive reference for file encryption and data protection APIs
**Context**: Built on iOS Data Protection architecture using hardware encryption

## When to Use This Skill

Use this skill when you need to:
- Protect sensitive user data at rest
- Choose appropriate FileProtectionType for files
- Understand when files are accessible/encrypted
- Debug "file not accessible" errors after device lock
- Implement secure file storage
- Compare Keychain vs file protection approaches
- Handle background file access requirements

## Overview

iOS Data Protection provides **hardware-accelerated file encryption** tied to the device passcode. Every file is always stored encrypted; the protection level decides when the key that opens it is available.

**Key concepts**:
- Each file gets its own random 256-bit key, wrapped by the key of its protection level
- Every level's key except `.none`'s is protected with the user's passcode and the device's hardware UID
- Files become **inaccessible** when device is locked (depending on protection level)
- A new file with no level of its own takes its directory's level, which is `.completeUntilFirstUserAuthentication` unless you or the Data Protection entitlement changed it
- Encryption runs in the hardware AES engine. Apple documents "a small performance penalty" only for `.completeUnlessOpen` files, when they are created and opened

---

## Protection Levels Comparison

| Level | Accessible When | Use For | Access While Locked |
|-------|-----------------|---------|---------------------|
| **complete** | Only while unlocked | Sensitive data (health, finances) | ❌ No |
| **completeUnlessOpen** | While unlocked, or while already open; new files can be created while locked | Large downloads, videos | ✅ If already open, or to create a new file |
| **completeUntilFirstUserAuthentication** | After first unlock following boot | Most app data | ✅ Yes (after first unlock) |
| **none** | Always, even before first unlock | Non-sensitive files needed before first unlock | ✅ Yes |

The SDK also declares `.completeWhenUserInactive` (not on macOS). Apple documents no access rule for it, so test before relying on it.

### Detailed Level Descriptions

#### .complete

**Full Description**:
> "The file is stored in an encrypted format on disk and cannot be read from or written to while the device is locked or booting."

**Use For**:
- User health data
- Financial information
- Password vaults
- Sensitive documents
- Personal photos (if app requires maximum security)

**Behavior**:
- Encrypted: ✅ Always
- Accessible: Only when device unlocked
- Background access: Only while the device is unlocked
- Available after boot: ❌ No (until user unlocks)

**Code Example**:

```swift
// ✅ CORRECT: Maximum security for sensitive data
func saveSensitiveData(_ data: Data, to url: URL) throws {
    try data.write(to: url, options: .completeFileProtection)
}

// Or set on existing file
try FileManager.default.setAttributes(
    [.protectionKey: FileProtectionType.complete],
    ofItemAtPath: url.path
)
```

**Tradeoffs**:
- ✅ Maximum security
- ❌ Background work can't read or write the file while the device is locked

#### .completeUnlessOpen

**Full Description**:
> "The file is stored in an encrypted format on disk after it is closed."

**Use For**:
- Large file downloads (continue in background)
- Video files being played
- Documents being edited
- Any file that must stay readable or writable after the device locks

**Behavior**:
- Encrypted: ✅ Always
- Accessible: While unlocked; a file already open stays accessible after the device locks
- Background access: While locked, only through a handle that is already open, or to create a new file
- Available after boot: ❌ No existing file opens until the user unlocks

**Code Example**:

```swift
// ✅ CORRECT: Keep writing after the device locks
// Call while unlocked: creating the file closes it, and a closed file can't be reopened while locked
func openDownloadFile(at destination: URL) throws -> FileHandle {
    try Data().write(to: destination, options: .completeFileProtectionUnlessOpen)
    return try FileHandle(forWritingTo: destination)
}

// Writes keep working while locked, for as long as the handle stays open
func finishDownload(_ fileHandle: FileHandle) throws {
    try fileHandle.close()  // Can't be opened again until the device is unlocked
}
```

**Tradeoffs**:
- ✅ Closed files are unreadable while the device is locked
- ✅ Access while locked (if already open)
- ⚠️ The file's key stays in memory while it is open

#### .completeUntilFirstUserAuthentication

**Full Description**:
> "The file is stored in an encrypted format on disk and cannot be accessed until after the device has booted."

**Use For**:
- Most application data
- User preferences
- Downloaded content
- Database files
- Anything that needs background access

**Behavior**:
- Encrypted: ✅ Always
- Accessible: After first unlock following boot
- Background access: ✅ Yes (after first unlock)
- Available after boot: ❌ No (until user unlocks once)

**This is already the default**, so you set it only to lower a file or directory whose inherited level is stricter.

**Code Example**:

```swift
// ✅ CORRECT: Balanced security for most app data
func saveAppData(_ data: Data, to url: URL) throws {
    try data.write(
        to: url,
        options: .completeFileProtectionUntilFirstUserAuthentication
    )
}

// ✅ Works in the background, even while locked, after the first unlock
func readInBackground(from url: URL) throws -> Data {
    try Data(contentsOf: url)
}
```

**Tradeoffs**:
- ✅ Protected during boot (device stolen while off)
- ✅ Background access (normal operation)
- ⚠️ Accessible while locked (less protection than .complete)

#### .none

**Full Description**:
> "The file has no special protections associated with it."

**Use For**:
- Non-sensitive files that code must read after a reboot, before the first unlock
- Nothing else: caches, temporary files and thumbnails work with the default level

**Behavior**:
- Encrypted: ✅ Always, but the key is protected only by the device's hardware UID, not by the passcode
- Accessible: ✅ Always
- Background access: ✅ Always
- Available after boot: ✅ Always

**Code Example**:

```swift
// ⚠️ USE SPARINGLY: Only for non-sensitive data needed before first unlock
func savePreUnlockConfiguration(_ data: Data, to url: URL) throws {
    try data.write(to: url, options: .noFileProtection)
}
```

**Tradeoffs**:
- ✅ Always accessible
- ❌ The passcode adds no protection: everything needed to decrypt the file is on the device

---

## Setting File Protection

### At File Creation

```swift
// ✅ RECOMMENDED: Set protection when writing
let sensitiveData = userData.jsonData()
try sensitiveData.write(
    to: fileURL,
    options: .completeFileProtection
)
```

### On Existing Files

```swift
// ✅ CORRECT: Change protection on existing file
try FileManager.default.setAttributes(
    [.protectionKey: FileProtectionType.complete],
    ofItemAtPath: fileURL.path
)
```

### Default Protection for Directory

```swift
// ✅ CORRECT: Set default protection for directory
// Files created in it from now on inherit this level; existing files keep theirs
try FileManager.default.setAttributes(
    [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
    ofItemAtPath: directoryURL.path
)
```

### Checking Current Protection

```swift
// ✅ Check file's current protection level
func checkFileProtection(at url: URL) throws -> FileProtectionType? {
    let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
    return attributes[.protectionKey] as? FileProtectionType
}

// Usage
if let protection = try? checkFileProtection(at: fileURL) {
    switch protection {
    case .complete:
        print("Maximum protection")
    case .completeUntilFirstUserAuthentication:
        print("Standard protection")
    default:
        print("Other protection")
    }
}
```

---

## File Protection vs Keychain

### Decision Matrix

| Use Case | Recommended | Why |
|----------|-------------|-----|
| Passwords, tokens, keys | **Keychain** | Designed for small secrets |
| Small sensitive values | **Keychain** | Encrypted separately, per-item access control |
| Large data | **File Protection** | Keychain not designed for large data |
| User documents | **File Protection** | Natural file-based storage |
| Structured secrets | **Keychain** | Query by key, access control |

### Code Comparison

```swift
// ✅ CORRECT: Small secrets in Keychain
let passwordData = password.data(using: .utf8)!
let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrAccount as String: "userPassword",
    kSecValueData as String: passwordData,
    kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlocked
]
SecItemAdd(query as CFDictionary, nil)

// ✅ CORRECT: Files with file protection
let userData = try JSONEncoder().encode(user)
try userData.write(to: fileURL, options: .completeFileProtection)
```

**Keychain advantages**:
- More granular access control (Face ID/Touch ID)
- Separate encryption (not tied to file system)
- Items have outlived app deletion on iOS so far, but Apple calls that an implementation detail; don't rely on it either way

**File protection advantages**:
- Works with existing file operations
- Handles large data efficiently
- Automatic with minimal code

---

## Background Access Considerations

### iOS Background Modes and File Protection

```swift
// ❌ WRONG: .complete files can't be accessed while the device is locked
class BackgroundTask {
    func performBackgroundSync() {
        // This FAILS if file has .complete protection and device is locked
        let data = try? Data(contentsOf: sensitiveFileURL)
        // data will be nil if device locked
    }
}

// ✅ CORRECT: Use .completeUntilFirstUserAuthentication
// Files accessible in background after first unlock
try data.write(
    to: fileURL,
    options: .completeFileProtectionUntilFirstUserAuthentication
)
```

### Handling Protection Errors

```swift
// ✅ CORRECT: Handle protection errors gracefully
func readFile(at url: URL) throws -> Data? {
    do {
        return try Data(contentsOf: url)
    } catch CocoaError.fileReadNoPermission {
        // Locked device, or ordinary missing permissions: retry after unlock
        return nil
    }
}
```

The same error covers files your app has no permission to read at all, so check `UIApplication.shared.isProtectedDataAvailable` before you blame the lock.

---

## iCloud and File Protection

### How Protection Works with iCloud

**Local file protection**:
- Applied to local cached copies
- Does NOT affect iCloud-stored versions
- iCloud has its own encryption (in transit and at rest)

**iCloud encryption**:
- Encrypted in transit and at rest. Some categories, such as iCloud Keychain and Health data, are always end-to-end encrypted
- iCloud Drive files use keys Apple holds, unless the user turns on Advanced Data Protection, which makes iCloud Drive end-to-end encrypted too
- File protection only affects local device

```swift
struct ICloudUnavailableError: Error {}

// ✅ CORRECT: Protection on iCloud file affects local copy only
@concurrent  // Apple: don't look up the container on the main thread
func saveToICloud(data: Data, filename: String) async throws {
    guard let iCloudURL = FileManager.default.url(
        forUbiquityContainerIdentifier: nil
    ) else { throw ICloudUnavailableError() }  // iCloud off, or no such container

    let fileURL = iCloudURL.appendingPathComponent(filename)

    // This protection applies to local cached copy
    try data.write(to: fileURL, options: .completeFileProtection)

    // iCloud has separate encryption for cloud storage
}
```

---

## Common Patterns

### Pattern 1: Raising the App-Wide Default

Setting `.completeUntilFirstUserAuthentication` at launch changes nothing, because it is already the default. To protect everything more strictly, add the Data Protection entitlement (below) with a higher level, then give the files that background work needs a directory at a lower one:

```swift
// ✅ CORRECT: One directory stays readable while locked
func makeBackgroundReadableDirectory() throws -> URL {
    let directory = URL.applicationSupportDirectory.appending(path: "BackgroundReadable")
    try FileManager.default.createDirectory(
        at: directory,
        withIntermediateDirectories: true,
        attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
    )
    return directory
}
```

### Pattern 2: Protecting Database Files

A database is several files (`.sqlite`, `-wal`, `-shm`), and all of them need the same level. SQLite and GRDB files take the level of the directory they are created in, so give the database its own directory, created as in Pattern 1. Core Data has its own store option, which defaults to `.completeUntilFirstUserAuthentication`, so set a stricter level there. With `.complete`, background work can't read or save the store while the device is locked; keep the default if the app needs that:

```swift
import CoreData

func protectedStoreDescription(at databaseURL: URL) -> NSPersistentStoreDescription {
    let description = NSPersistentStoreDescription(url: databaseURL)
    description.setOption(
        FileProtectionType.complete as NSObject,
        forKey: NSPersistentStoreFileProtectionKey
    )
    return description
}
```

SwiftData's `ModelConfiguration` has no protection option. Check what a store's files got with `checkFileProtection(at:)` above.

### Pattern 3: Downgrading Protection for Background Tasks

```swift
// ⚠️ SOMETIMES NECESSARY: Lower protection for background access
func enableBackgroundAccess(for url: URL) throws {
    try FileManager.default.setAttributes(
        [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
        ofItemAtPath: url.path
    )
}

// Only do this if:
// 1. Background access is truly required
// 2. Data sensitivity allows it
// 3. You've considered security tradeoffs
```

---

## Debugging File Protection Issues

### Issue: File Not Accessible in Background

**Symptom**: Background tasks fail to read files

```swift
// Debug: Check current protection
if let protection = try? FileManager.default.attributesOfItem(
    atPath: url.path
)[.protectionKey] as? FileProtectionType {
    print("Protection: \(protection)")
    if protection == .complete {
        print("❌ Can't access in background when locked")
    }
}
```

**Solution**: Use `.completeUntilFirstUserAuthentication` instead

### Issue: Files Inaccessible After Restart

**Symptom**: App can't access files immediately after device reboot

**Cause**: Using `.complete` or `.completeUntilFirstUserAuthentication` (works as designed)

**Solution**: This is expected behavior. Either:
1. Wait for user to unlock device (`UIApplication.protectedDataDidBecomeAvailableNotification`)
2. Handle gracefully with appropriate UI
3. Use `.none` for files that must be accessible (security tradeoff)

---

## Entitlements

Setting a level per file or directory, including `.complete`, needs no entitlement.

### Data Protection Entitlement

```xml
<!-- Sets the default level for the app's whole container -->
<key>com.apple.developer.default-data-protection</key>
<string>NSFileProtectionComplete</string>
```

**When needed**: only to change the default. The value is `NSFileProtectionComplete`, `NSFileProtectionCompleteUnlessOpen`, `NSFileProtectionCompleteUntilFirstUserAuthentication` or `NSFileProtectionNone`.

**When it applies**: when the app's container is created. After you change it, delete and reinstall the app to test, and set the level yourself on files that existing installs already have.

**How to add**:
1. Xcode → Target → Signing & Capabilities
2. "+ Capability" → Data Protection
3. Select protection level

---

## Quick Reference Table

| Scenario | Recommended Protection | Accessible When Locked? | Background Access? |
|----------|------------------------|-------------------------|---------------------|
| User health data | `.complete` | ❌ No | Only while unlocked |
| Financial records | `.complete` | ❌ No | Only while unlocked |
| Most app data | `.completeUntilFirstUserAuthentication` | ✅ Yes (after first unlock) | ✅ Yes |
| Downloads (large files) | `.completeUnlessOpen` | ✅ While open | ✅ While open |
| Database files | `.completeUntilFirstUserAuthentication` | ✅ Yes | ✅ Yes |
| Downloaded images | `.completeUntilFirstUserAuthentication` | ✅ Yes | ✅ Yes |
| Public caches, temp files | `.completeUntilFirstUserAuthentication` | ✅ Yes | ✅ Yes |
| Non-sensitive files needed before first unlock | `.none` | ✅ Yes, even before first unlock | ✅ Yes |

---

## Related Skills

- `axiom-data (skills/storage.md)` — Decide when to use file protection vs other security measures
- `axiom-data (skills/storage-management-ref.md)` — File lifecycle, purging, and disk management
- `axiom-data (skills/storage-diag.md)` — Debug file access issues
- `axiom-security (skills/keychain.md)` — Secure credential storage (tokens, passwords, keys)
- `axiom-security (skills/keychain-ref.md)` — Complete SecItem API reference
- `axiom-security (skills/cryptokit.md)` — Encryption and signing with CryptoKit
