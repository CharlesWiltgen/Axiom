
# Keychain Services

Secure credential storage, SecItem API mental model, uniqueness constraints, data protection classes, biometric access control, keychain sharing, and Mac keychain differences for iOS/macOS apps.

## When to Use This Skill

Use when you need to:
- ☑ Store tokens, passwords, API keys, or cryptographic keys securely
- ☑ Debug errSecDuplicateItem, errSecItemNotFound, or errSecInteractionNotAllowed
- ☑ Choose the right kSecAttrAccessible level for your use case
- ☑ Add biometric or passcode protection to a keychain item
- ☑ Share credentials between apps or app extensions via access groups
- ☑ Migrate from UserDefaults/@AppStorage to keychain for sensitive data
- ☑ Understand why SecItemCopyMatching returns something different than expected
- ☑ Store or retrieve keychain items from a background context

## Example Prompts

"How do I store an auth token in the keychain?"
"errSecDuplicateItem when saving to keychain but the item doesn't exist"
"My keychain read fails in background refresh"
"How do I add Face ID protection to a keychain item?"
"Share keychain items between my app and widget extension"
"What's the difference between kSecAttrAccessibleAfterFirstUnlock and WhenUnlocked?"
"SecItemCopyMatching returns errSecItemNotFound but I just saved it"
"How do I use the keychain on macOS with Catalyst?"
"My keychain wrapper is returning nil — how do I debug this?"
"errSecInteractionNotAllowed in background task"

## Red Flags

Signs you're making this harder than it needs to be:

- ❌ Using a keychain wrapper without understanding SecItem — Wrappers hide the 4-function model and the underlying error codes, which makes failures hard to debug. Quinn "The Eskimo!" of Apple DTS: "I recommend that you think twice before using a keychain wrapper." Learn the model first.
- ❌ Storing tokens in UserDefaults or @AppStorage — These are plist files with no encryption beyond the device's file protection, included in device backups. Credentials belong in the keychain. No exceptions.
- ❌ Force-unwrapping SecItemCopyMatching results — The return type depends on which kSecReturn* flags you passed. A mismatch gives you a surprising type, not your data.
- ❌ Not specifying kSecAttrAccessible — Defaults to kSecAttrAccessibleWhenUnlocked, which fails while the device is locked. If your app does background refresh, push processing, or VoIP, this will bite you.
- ❌ Catching errSecDuplicateItem by deleting then re-adding — This creates a race condition and destroys metadata (creation date, access control). Use SecItemUpdate instead.
- ❌ Calling SecItemDelete with a broad query — It defaults to kSecMatchLimitAll and deletes ALL matching items. One careless query can wipe credentials.
- ❌ Ignoring errSecDuplicateItem — "It worked last time" means you have a query/uniqueness mismatch.

## The 4-Function Model

Quinn's mental model: the keychain is a database with per-class tables. The four SecItem functions map directly to SQL.

| SecItem Function | SQL Equivalent | Purpose |
|---|---|---|
| SecItemAdd | INSERT | Create a new item |
| SecItemCopyMatching | SELECT | Read one or more items |
| SecItemUpdate | UPDATE | Modify an existing item |
| SecItemDelete | DELETE | Remove items |

### Per-Class Tables

Each item class is a separate table with different columns (attributes):

| Class | kSecClass Value | Typical Use |
|---|---|---|
| Generic password | kSecClassGenericPassword | App credentials, tokens, secrets |
| Internet password | kSecClassInternetPassword | URL-associated credentials |
| Certificate | kSecClassCertificate | X.509 certificates |
| Key | kSecClassKey | Cryptographic keys |
| Identity | kSecClassIdentity | Certificate + private key pair |

For most iOS apps, you only need `kSecClassGenericPassword`. Internet passwords are for credentials tied to a specific server/protocol/port. Certificates and keys are for custom cryptographic operations.

## Uniqueness Constraints

This is a major source of keychain bugs. Each class has a **primary key** — a combination of attributes that must be unique.

### Generic Password Primary Key

```
kSecAttrService + kSecAttrAccount
  + kSecAttrAccessGroup + kSecAttrSynchronizable
```

### Internet Password Primary Key

```
kSecAttrServer + kSecAttrAccount + kSecAttrPort + kSecAttrPath
  + kSecAttrProtocol + kSecAttrAuthenticationType + kSecAttrSecurityDomain
  + kSecAttrAccessGroup + kSecAttrSynchronizable
```

See axiom-security (skills/keychain-ref.md) for the full attribute breakdown per class.

### The errSecDuplicateItem Trap

You call SecItemCopyMatching with a query and get errSecItemNotFound. You call SecItemAdd with what you think is the same item. You get errSecDuplicateItem. How?

**The query attributes don't match the uniqueness attributes.** Your copy query includes an attribute outside the primary key, such as `kSecAttrLabel` or `kSecAttrGeneric`, and the stored item has a different value for it. Your query misses the item, but your add ignores that attribute when checking uniqueness and collides with it.

```swift
// This query finds nothing (searching by service + label, but label isn't a primary key)
let copyQuery: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "com.app.auth",
    kSecAttrLabel as String: "auth-token",
    kSecReturnData as String: true
]
// Result: errSecItemNotFound (no item has this label)

// This add fails — an item with service "com.app.auth" + account "user-token"
// already exists. The add hits the primary key, which doesn't include the label.
let addQuery: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "com.app.auth",
    kSecAttrAccount as String: "user-token",
    kSecValueData as String: tokenData
]
// Result: errSecDuplicateItem
```

**Fix**: Identify the item by its primary key attributes, and leave non-key attributes out of the query. For generic passwords, always include `kSecAttrService` AND `kSecAttrAccount`. If the item is synced, also pass `kSecAttrSynchronizable`: queries skip synced items by default.

### The Safe Add-or-Update Pattern

```swift
func saveToKeychain(service: String, account: String, data: Data) -> OSStatus {
    let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: account
    ]

    let attributes: [String: Any] = [
        kSecValueData as String: data
    ]

    // Try update first
    var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)

    if status == errSecItemNotFound {
        // Item doesn't exist — add it
        var addQuery = query
        addQuery[kSecValueData as String] = data
        status = SecItemAdd(addQuery as CFDictionary, nil)
    }

    return status
}
```

This is safer than delete-then-add because it preserves item metadata and avoids race conditions.

Set `kSecAttrAccessible` in `addQuery`, not in `attributes`. Updating it, even to the level the item already has, silently removes the biometric or passcode requirement of an item created with `kSecAttrAccessControl`.

## Parameter Block Anatomy

Every SecItem function takes a dictionary. That dictionary contains properties from 5 groups, but which groups are valid depends on which function you're calling.

### The 5 Property Groups

| Group | Prefix/Pattern | Purpose |
|---|---|---|
| Class | kSecClass | Which table (generic password, key, etc.) |
| Attributes | kSecAttr* | Column values (service, account, label) |
| Search | kSecMatch* | Query modifiers (limit, case sensitivity) |
| Return type | kSecReturn* | What shape the result takes |
| Value type | kSecValue* | The actual data/reference |

### Which Groups Apply to Which Function

```dot
digraph param_blocks {
    rankdir=LR;

    "SecItemAdd" [shape=box];
    "SecItemCopyMatching" [shape=box];
    "SecItemUpdate\n(query dict)" [shape=box];
    "SecItemUpdate\n(attributes dict)" [shape=box];
    "SecItemDelete" [shape=box];

    "Class" [shape=ellipse];
    "Attributes" [shape=ellipse];
    "Search" [shape=ellipse];
    "Return type" [shape=ellipse];
    "Value type" [shape=ellipse];

    "SecItemAdd" -> "Class";
    "SecItemAdd" -> "Attributes";
    "SecItemAdd" -> "Return type";
    "SecItemAdd" -> "Value type";

    "SecItemCopyMatching" -> "Class";
    "SecItemCopyMatching" -> "Attributes";
    "SecItemCopyMatching" -> "Search";
    "SecItemCopyMatching" -> "Return type";
    "SecItemCopyMatching" -> "Value type" [label="refs only"];

    "SecItemUpdate\n(query dict)" -> "Class";
    "SecItemUpdate\n(query dict)" -> "Attributes";
    "SecItemUpdate\n(query dict)" -> "Value type" [label="refs only"];

    "SecItemUpdate\n(attributes dict)" -> "Attributes";
    "SecItemUpdate\n(attributes dict)" -> "Value type" [label="kSecValueData only"];

    "SecItemDelete" -> "Class";
    "SecItemDelete" -> "Attributes";
    "SecItemDelete" -> "Value type" [label="refs only"];
}
```

"Refs only" means `kSecValueRef` or `kSecValuePersistentRef`; `kSecValueData` isn't supported in a query.

Apple's documentation also lists search properties for update and delete queries, but leave them out with the data protection keychain. In Apple's open-source implementation, iOS returns `errSecParam` for any `kSecMatch*` key there, and macOS drops most of them, `kSecMatchLimit` included, so `kSecMatchLimitOne` doesn't stop a delete from removing every match. The macOS file-based keychain does use them: there, updating or deleting every match takes `kSecMatchLimitAll`.

### kSecMatchLimit Defaults

This is a documented pitfall from Quinn's thread. The default value of `kSecMatchLimit` depends on context:

| Context | Default kSecMatchLimit | Behavior |
|---|---|---|
| SecItemCopyMatching (any return type) | kSecMatchLimitOne | Returns one item |
| SecItemUpdate | kSecMatchLimitAll | Updates ALL matches |
| SecItemDelete | kSecMatchLimitAll | Deletes ALL matches |
| Any call on the macOS file-based keychain | kSecMatchLimitOne | Acts on one item, even for delete |

SecItemDelete deletes every item matching your query. If your query is broad (only `kSecClass` and `kSecAttrService`), you will delete every item for that service across all accounts. From Quinn: "This is a lesson that, once learnt, is never forgotten!"

### Return Type Determines Output Type

| kSecReturn* Flags | Output Type |
|---|---|
| kSecReturnData only | CFData (the raw secret) |
| kSecReturnAttributes only | CFDictionary (item metadata) |
| kSecReturnRef only | SecKey / SecCertificate / SecIdentity |
| kSecReturnData + kSecReturnAttributes | CFDictionary (metadata + kSecValueData key) |
| kSecReturnPersistentRef | CFData (persistent reference; can be stored on disk or passed between processes) |

Force-casting the result to the wrong type is a common crash source. Always match your cast to your return flags.

## Accessibility and Data Protection

`kSecAttrAccessible` controls when the keychain item's decryption key is available. This maps directly to the device's data protection classes.

| Level | Available When | Use Case |
|---|---|---|
| kSecAttrAccessibleWhenUnlocked | Device unlocked | Default. UI-driven credentials |
| kSecAttrAccessibleWhenUnlockedThisDeviceOnly | Device unlocked | High-security tokens |
| kSecAttrAccessibleAfterFirstUnlock | After first unlock until reboot | Background refresh, push processing |
| kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly | After first unlock until reboot | Background + high security |
| kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly | Passcode set + unlocked | Biometric-gated items |

`ThisDeviceOnly` items never sync, and restoring a backup to a different device leaves them behind.

### The Background Execution Trap

Your app works perfectly during normal use but fails with `errSecInteractionNotAllowed` (-25308) when background refresh runs on a locked device.

**The dangerous pattern**:

```swift
// Background task tries to read a token
let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "com.app.auth",
    kSecAttrAccount as String: "refresh-token",
    kSecReturnData as String: true
    // Item was stored with default WhenUnlocked accessibility (set at add time)
]
var result: AnyObject?
let status = SecItemCopyMatching(query as CFDictionary, &result)
// status == errSecInteractionNotAllowed when device is locked

// Developer's instinct: "the token is corrupted, delete and re-auth"
if status != errSecSuccess {
    SecItemDelete(query as CFDictionary)  // DELETES THE CREDENTIAL
}
```

The item is fine. The device is locked, so the decryption key isn't available, but deleting an item needs no key, so the delete succeeds. The developer's error handler destroys a perfectly valid credential because it misinterprets the error.

**The fix**: Store tokens needed in background with `kSecAttrAccessibleAfterFirstUnlock`:

```swift
let addQuery: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "com.app.auth",
    kSecAttrAccount as String: "refresh-token",
    kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
    kSecValueData as String: tokenData
]
```

And never delete on `errSecInteractionNotAllowed` — it means "try again when the device is unlocked", not "this item is broken". Keep handling it even with `AfterFirstUnlock`, because your app can run before the first unlock after a reboot.

## Access Control and Biometrics

`SecAccessControl` gates individual keychain items behind biometric authentication or device passcode.

**iPhone Mirroring caveat** When the app runs mirrored on a Mac, biometric requests fail by default — the iPhone's Face ID/Touch ID sensors are not accessible from the Mac (TN3210). For `LAContext.evaluatePolicy` flows, use `.deviceOwnerAuthenticationWithBiometricsOrCompanion` so approval happens on the Mac; with no companion nearby it behaves exactly like `.deviceOwnerAuthenticationWithBiometrics`. For `SecAccessControl`-gated items, combine `.companion` with a biometry flag via `.or` so the item stays readable under Mirroring. See axiom-uikit (skills/uikit-modernization.md) for the full Mirroring compatibility list.

### Creating a Biometric-Gated Item

```swift
var error: Unmanaged<CFError>?
guard let accessControl = SecAccessControlCreateWithFlags(
    nil,
    kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
    .biometryCurrentSet,
    &error
) else {
    // Handle error — usually an invalid flag combination
    return
}

let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "com.app.auth",
    kSecAttrAccount as String: "biometric-secret",
    kSecAttrAccessControl as String: accessControl,
    kSecValueData as String: secretData
]

let status = SecItemAdd(query as CFDictionary, nil)
// Fails if the device has no passcode: WhenPasscodeSet items can't be stored without one
```

### Access Control Flag Selection

```dot
digraph acl_decision {
    "What gates access?" [shape=diamond];
    "Enrollment change\nmatters?" [shape=diamond];
    "Biometric or\npasscode fallback?" [shape=diamond];

    ".biometryCurrentSet" [shape=box, label=".biometryCurrentSet\nInvalidates if fingerprints/face change"];
    ".biometryAny" [shape=box, label=".biometryAny\nSurvives enrollment changes"];
    ".userPresence" [shape=box, label=".userPresence\nBiometry with passcode fallback"];
    ".devicePasscode" [shape=box, label=".devicePasscode\nPasscode only, no biometry"];

    "What gates access?" -> "Enrollment change\nmatters?" [label="biometry"];
    "What gates access?" -> ".devicePasscode" [label="passcode only"];
    "What gates access?" -> "Biometric or\npasscode fallback?" [label="either"];
    "Enrollment change\nmatters?" -> ".biometryCurrentSet" [label="yes, re-auth\non change"];
    "Enrollment change\nmatters?" -> ".biometryAny" [label="no, any enrolled\nbiometry"];
    "Biometric or\npasscode fallback?" -> ".userPresence" [label="user convenience"];
}
```

| Flag | Behavior | When to Use |
|---|---|---|
| .biometryCurrentSet | Invalidated if biometry enrollment changes | Banking, medical — re-auth on new fingerprint/face |
| .biometryAny | Survives enrollment changes | Convenience auth, app lock |
| .userPresence | Biometry with passcode fallback | Most common choice — works even if biometry fails |
| .devicePasscode | Passcode only, no biometry prompt | Accessibility-first or biometry-averse users |

### LAContext for Reuse

By default, each read of a biometric-gated item prompts for authentication. To read several items after one prompt, pass the same `LAContext` to each query:

```swift
let context = LAContext()
context.localizedReason = "Access your saved credentials"

let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "com.app.auth",
    kSecAttrAccount as String: "biometric-secret",
    kSecUseAuthenticationContext as String: context,
    kSecReturnData as String: true
]
```

Once the context is authenticated, queries that pass it succeed without another prompt. Call `context.invalidate()` when you're done.

`touchIDAuthenticationAllowableReuseDuration` is different: it accepts a recent biometric unlock of the device's lock screen, so the user isn't prompted right after unlocking. It doesn't reuse biometric matches made inside your app. The default is 0, and the maximum is 5 minutes (`LATouchIDAuthenticationMaximumAllowableReuseDuration`).

## Sharing and Access Groups

### Keychain Access Groups vs App Groups

| Feature | Keychain Access Groups | App Groups |
|---|---|---|
| Entitlement | keychain-access-groups | com.apple.security.application-groups |
| Prefix | App ID prefix, usually the Team ID (Xcode adds `$(AppIdentifierPrefix)`) | None added (iOS-style IDs start with `group.`) |
| Scope | Keychain items only | Files, UserDefaults, AND keychain |
| Setup | Signing & Capabilities → Keychain Sharing | Signing & Capabilities → App Groups |

### How Access Groups Work

Every keychain item belongs to exactly one access group. If you don't specify `kSecAttrAccessGroup`, the item goes into your app's default access group: the first `keychain-access-groups` entry, or the App ID (`TEAMID.your.bundle.id`) when there is none. Adding Keychain Sharing therefore changes where new items go. Queries without a group search all of the app's groups.

To share between apps or extensions:

1. Add the same keychain access group to both targets (Signing & Capabilities → Keychain Sharing)
2. Specify the group when writing:

```swift
let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "com.app.shared-auth",
    kSecAttrAccount as String: "user-token",
    kSecAttrAccessGroup as String: "TEAMID.com.app.shared",
    kSecValueData as String: tokenData
]
```

### The Team ID Prefix Trap

You type `com.app.shared` in the Keychain Sharing capability, and Xcode writes `$(AppIdentifierPrefix)com.app.shared` to the entitlements file. It expands to `ABCD1234.com.app.shared` at build time.

But `kSecAttrAccessGroup` in your code must include the prefix: `"ABCD1234.com.app.shared"`.

App Groups do NOT get this prefix. If you're using an App Group for keychain sharing (via `kSecAttrAccessGroup` with a `group.` prefix), use the full string as-is. On macOS this works only when a provisioning profile validates the app's entitlements.

### The App ID Prefix Change Trap

If an app changes its App ID prefix, it loses access to items in its keychain access groups and its App ID group. This happens when:
- Transferring an app between developer accounts
- Moving a legacy app from a unique App ID prefix to the Team ID

Items in an app group access group survive, because an app group belongs to the team, not the prefix. Plan before the change:
1. Ship a version that moves items to an app group access group (SecItemUpdate with the new `kSecAttrAccessGroup`)
2. Give users time to update and run it
3. Change the prefix, or transfer the app and then transfer that app group too

This doesn't work for transferring Mac apps: a Mac app that has ever used an app group can't be transferred. If the change has already shipped, consider undoing it until you have a plan; otherwise prompt the user to re-authenticate.

## Mac Keychain Differences

macOS has two keychain systems. Understanding the difference prevents "it works on iOS but fails on Mac" bugs.

### File-Based Keychain (Legacy)

The traditional macOS keychain (`~/Library/Keychains/login.keychain-db`):
- All items visible in Keychain Access.app
- Uses ACLs (access control lists) for per-app access: by default, only the app that created an item can use it without a confirmation dialog
- No data protection classes
- The only option for `launchd` daemons, for command-line tools without a provisioning profile, and for reading existing file-based items

### Data Protection Keychain (Modern)

Aligned with iOS keychain behavior (from TN3137):
- Uses data protection classes (kSecAttrAccessible)
- Items scoped to access groups (same as iOS)
- The only keychain for Mac Catalyst apps and iOS apps on Mac
- Required for iCloud Keychain, biometric protection, and Secure Enclave keys

### Prefer the Data Protection Keychain

```swift
let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "com.app.auth",
    kSecAttrAccount as String: "token",
    kSecUseDataProtectionKeychain as String: true,  // Critical for Mac
    kSecValueData as String: tokenData
]
```

Set `kSecUseDataProtectionKeychain: true` for ALL keychain operations on macOS, except in a `launchd` daemon, in a command-line tool without a provisioning profile, or when you need existing file-based items. A command-line tool can use the data protection keychain only from inside an app-like bundle that holds the profile; otherwise calls fail with `errSecMissingEntitlement`. Other platforms ignore the key, so shared code can always set it.

Without this flag (or `kSecAttrSynchronizable: true`) on macOS, items go into the file-based keychain where:
- Access control behaves differently (ACLs instead of access groups and data protection)
- `kSecAttrAccessible` and `kSecAttrAccessGroup` don't apply
- Unsupported attributes are ignored instead of failing with `errSecNoSuchAttr`
- Moving existing items to the data protection keychain later needs migration code

## Anti-Rationalization

| Rationalization | Why It Fails | Time Cost |
|---|---|---|
| "UserDefaults is fine for tokens, it's a private app" | UserDefaults has no encryption beyond the device's file protection and is included in backups. Apple says not to store sensitive information there. Keychain items are encrypted with keys the Secure Enclave protects. | 4-8 hours for a security incident response |
| "I'll wrap it in a KeychainHelper class to simplify things" | Wrappers abstract the 4-function model, hiding uniqueness and parameter block semantics. When they break, you debug the wrapper AND the keychain. | 2-4 hours debugging a wrapper bug vs 30 min learning SecItem |
| "Delete then re-add is simpler than update" | Destroys creation date, access control settings, and persistent references. Creates a TOCTOU race if another process reads between delete and add. | 1-2 hours debugging intermittent failures |
| "WhenUnlocked is secure enough" | Correct for UI-driven reads. Fatal for background refresh, push processing, silent notifications. errSecInteractionNotAllowed at 3 AM with no user to unlock. | 2-6 hours diagnosing a background failure that only reproduces on locked devices |
| "I tested it on Simulator, it works" | The Simulator supports the keychain API but doesn't try to replicate iOS's security architecture (Quinn, thread/716730). Don't trust it for lock state, biometric gating, or Secure Enclave behavior. | 4-8 hours debugging device-only failures |
| "errSecInteractionNotAllowed means the token is corrupted" | It means the item needs an unlocked device or authentication UI. The token is fine. Deleting it destroys a valid credential and forces re-authentication. | 15-30 min user complaint cycle per incident |
| "Access groups are too complicated, I'll use App Groups for everything" | App Groups add keychain sharing as a side effect, but the semantics differ from keychain access groups. Team ID prefix behavior is different. Mixing both creates invisible access scope bugs. | 2-4 hours debugging cross-target access failures |

## Pressure Scenarios

### Scenario 1: "Just store it in UserDefaults for now"

**Context**: Sprint deadline, new feature requires storing an API token. Keychain code looks complicated.

**Pressure**: "UserDefaults is faster to implement. We'll move it to keychain in the security sprint."

**Reality**: Moving from UserDefaults to keychain later requires migration code (read from UserDefaults, write to keychain, delete from UserDefaults, handle partial migration). That migration itself becomes a security surface — the token exists in both locations during the transition. The "security sprint" never happens because there's always a higher-priority feature. Meanwhile, the token is in plaintext in the app's plist, included in every device backup.

**Correct action**: Use the safe add-or-update pattern from this skill. It's 15 lines of code. The SecItem call itself is not meaningfully harder than UserDefaults — the perceived complexity comes from not understanding the model.

**Push-back template**: "The keychain call is 15 lines, same as UserDefaults. Doing it in UserDefaults now means writing migration code later — which is actually harder. Let me write it correctly the first time."

### Scenario 2: "Delete the keychain item when we get an error"

**Context**: Background refresh fails intermittently with errSecInteractionNotAllowed. The quick fix: delete the "corrupted" token and force re-login.

**Pressure**: "Users are complaining about stale data. Just clear the token and re-auth on next launch."

**Reality**: The token is not corrupted. The device is locked and `kSecAttrAccessibleWhenUnlocked` prevents access. Deleting it forces every user to re-authenticate after any background failure — which is every night when their phone locks. The actual fix is changing the accessibility level to `kSecAttrAccessibleAfterFirstUnlock`, which takes one line.

**Correct action**: Change the item's accessibility to `kSecAttrAccessibleAfterFirstUnlock`. For existing items already stored with the wrong level, add a one-time migration that runs while the device is unlocked: SecItemUpdate with the new `kSecAttrAccessible` in `attributesToUpdate`. If it fails, the old item is still there. Leave out items created with `kSecAttrAccessControl`: that update silently removes their biometric or passcode requirement.

**Push-back template**: "The token isn't corrupted — the device is locked. Deleting it forces every user to re-login every morning. The fix is one line: change the accessibility class to AfterFirstUnlock. I can also add a migration for existing users."

### Scenario 3: "Use this keychain wrapper library, everyone uses it"

**Context**: Team is integrating a popular open-source keychain wrapper to "simplify" keychain access.

**Pressure**: "It has 5,000 GitHub stars and handles all the edge cases."

**Reality**: Quinn recommends thinking twice before using a keychain wrapper: it obscures the underlying API, so failures are hard to debug. Wrappers can hardcode kSecMatchLimit, assume return types, conflate accessibility with access control, or use delete-then-add instead of update. When the wrapper breaks, you debug both the wrapper's abstraction AND the underlying SecItem call. You also inherit the wrapper's opinion about access groups, accessibility, and error handling — which may not match your requirements.

**Correct action**: Write a thin extension or function specific to your app's needs. The safe add-or-update pattern, a read function, and a delete function cover most apps in under 50 lines. If you do adopt a wrapper, make sure its errors include the underlying OSStatus.

**Push-back template**: "The Apple DTS engineer who handles keychain questions recommends thinking twice before using a wrapper, because it hides what you need to debug. Our needs are 3 functions — save, read, delete. That's 50 lines of code we fully understand, versus a dependency that makes its own decisions about access groups and error handling."

## Checklist

Before shipping keychain code:

**Model**:
- [ ] Using SecItem functions directly (not a wrapper you don't understand)
- [ ] Queries for one item use its primary key attributes (service + account for generic passwords) and no others
- [ ] Using update-then-add pattern, not delete-then-add
- [ ] kSecMatchLimit set explicitly in SecItemCopyMatching queries, and no kSecMatch* keys in data protection keychain update or delete queries

**Data Protection**:
- [ ] kSecAttrAccessible set explicitly on every add operation
- [ ] Background-accessed items use AfterFirstUnlock (not WhenUnlocked)
- [ ] errSecInteractionNotAllowed handled without deleting the item
- [ ] Tested on a locked physical device (not just Simulator)

**Access Control**:
- [ ] Biometric flag matches security requirement (currentSet vs any)
- [ ] Authenticated LAContext is reused only as long as needed, then invalidated
- [ ] Graceful fallback if biometry is unavailable or fails

**Sharing**:
- [ ] Keychain access group entitlement matches code (including the App ID prefix)
- [ ] All sharing targets have the same access group in their entitlements
- [ ] Access group specified explicitly when adding shared items (not relying on default)

**Mac Compatibility** (if multiplatform):
- [ ] kSecUseDataProtectionKeychain set to true on all macOS operations (except daemons, command-line tools without a provisioning profile, and existing file-based items)
- [ ] Tested on macOS (not just iOS)

**Error Handling**:
- [ ] Every SecItem call checks the OSStatus return value
- [ ] errSecDuplicateItem handled (not swallowed or logged-and-ignored)
- [ ] errSecItemNotFound handled as a normal case (not an error in read flows)
- [ ] Error context includes service, account, and operation attempted

## Resources

**WWDC**: 2019-709

**Docs**: /security/keychain-services, /security/certificate-key-and-trust-services, /technotes/tn3137-on-mac-keychains, /technotes/tn3210-optimizing-your-app-for-iphone-mirroring

**Apple Forums**: thread/724023 (SecItem: Fundamentals), thread/724013 (SecItem: Pitfalls and Best Practices), thread/706128 (App ID Prefix Change and Keychain Access)

**Skills**: axiom-security (skills/keychain-diag.md), axiom-security (skills/keychain-ref.md), axiom-security (skills/cryptokit.md), axiom-security (skills/code-signing.md), axiom-security (skills/app-attest.md)
