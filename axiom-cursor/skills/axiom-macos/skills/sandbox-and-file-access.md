# macOS App Sandbox and File Access

## When to Use This Skill

Use when:
- Building a new macOS app that will ship on the Mac App Store
- App works in debug but fails in release, TestFlight, or production
- Getting "Operation not permitted" or "sandbox violation" errors
- Implementing file open/save/import workflows on macOS
- Persisting access to user-selected files across app launches
- Preparing a macOS app for App Store review or notarization
- Deciding which sandbox entitlements to request

#### Related Skills
- Use the distribution skill in this suite for code signing, notarization, and packaging
- Use `axiom-security` for Keychain, encryption, passkeys, and certificate management
- Use `axiom-integration` for App Groups and inter-process file sharing

## Red Flags — Anti-Patterns to Prevent

If you're doing ANY of these, STOP and use the patterns in this skill:

### ❌ CRITICAL — Never Do These

#### 1. Never testing in a sandboxed environment
```swift
// Debug signed without App Sandbox, Release with it: it worked in Xcode, you shipped.
// Then users report "can't open files" or "settings lost."
```
**Why this fails**: A build is sandboxed only if it is signed with the `com.apple.security.app-sandbox` entitlement; the build configuration doesn't decide it. A target without the App Sandbox capability is unrestricted by the sandbox in every configuration (privacy prompts and file permissions still apply), and when Debug and Release sign different entitlements, file operations that work in one can fail in the other. This is the #1 cause of "works on my machine" bugs in macOS development.

#### 2. Hardcoding file paths
```swift
// ❌ WRONG — Path differs per user, breaks in sandbox
let configPath = "/Users/you/Library/Application Support/MyApp/config.json"
```
**Why this fails**: Sandboxed apps get a container at `~/Library/Containers/<bundle-id>/`. Hardcoded paths point outside the container and will be denied. Use `FileManager` APIs to resolve paths.

#### 3. Forgetting to call stopAccessingSecurityScopedResource()
```swift
// ❌ WRONG — Kernel resource leak
let url = try URL(resolvingBookmarkData: data, options: .withSecurityScope,
                  bookmarkDataIsStale: &isStale)
url.startAccessingSecurityScopedResource()
let contents = try Data(contentsOf: url)
// ... never calls stopAccessingSecurityScopedResource()
```
**Why this fails**: Apple's documentation warns explicitly: "Failing to properly relinquish access leaks kernel resources, and sufficient kernel resource leaks can prevent your app from accessing file-system locations until relaunching." Every unbalanced `startAccessing` call leaks a kernel resource. Enough leaks and ALL file access stops working until the user force-quits your app.

#### 4. Storing bookmark data in UserDefaults
```swift
// ❌ WRONG — UserDefaults has size limits and sync issues
UserDefaults.standard.set(bookmarkData, forKey: "lastFile")
```
**Why this fails**: Bookmark data can be several KB. UserDefaults is not designed for binary blobs, has size limits, and syncs unpredictably. Store bookmarks in a dedicated file in your app's container.

#### 5. Assuming fileImporter URLs are permanently accessible
```swift
// ❌ WRONG — URL access expires when scope ends
.fileImporter(isPresented: $showImporter, allowedContentTypes: [.pdf]) { result in
    self.savedURL = try? result.get().first  // Saving URL for later
}
// Later, in a different view lifecycle...
let data = try Data(contentsOf: savedURL!)  // May fail — access revoked
```
**Why this fails**: URLs from `fileImporter` are security-scoped. Access is temporary. To use the file later or after relaunch, you must create a security-scoped bookmark immediately in the completion handler.

---

## The Sandbox Model

### What the Sandbox Does

The App Sandbox is a kernel-level access control system. It restricts your app to:
- Its own container directory (`~/Library/Containers/<bundle-id>/`)
- Files the user explicitly grants access to (via open/save panels, drag-and-drop)
- Resources declared via entitlements (network, hardware, standard folders)

Everything else is denied at the kernel level. No amount of error handling in your code can work around a sandbox denial — the operation simply fails.

### When a Build Isn't Sandboxed

Only the signed `com.apple.security.app-sandbox` entitlement turns the sandbox on. Xcode's macOS app template sets `ENABLE_APP_SANDBOX = YES` for every configuration, so a new app is sandboxed in Debug and Release alike. A build without the entitlement is unsandboxed whatever its configuration:
- `FileManager` calls succeed on any path file permissions and privacy grants allow
- Network connections work without network entitlements
- Camera and microphone need no sandbox entitlement (Hardened Runtime still needs `com.apple.security.device.camera` / `device.audio-input`, and privacy prompts still appear)

When sandbox behavior differs between Debug and Release, first check whether they sign different entitlements (separate `.entitlements` files, or a per-configuration `ENABLE_APP_SANDBOX`):

```bash
codesign -d --entitlements - Debug/MyApp.app
codesign -d --entitlements - Release/MyApp.app
```

### How to Test in the Sandbox

#### Method 1: Verify sandbox is active (Activity Monitor)
1. Build and run your app from Xcode
2. Open Activity Monitor
3. View > Columns > Sandbox
4. Check that your app shows "Yes" in the Sandbox column

If it shows "No", this build is not sandboxed. To enable it:

#### Method 2: Add the App Sandbox capability
1. Select your target in Xcode
2. Signing & Capabilities tab
3. Add "App Sandbox" capability if not present
4. The `com.apple.security.app-sandbox` entitlement is added to your entitlements file

#### Method 3: Test the release build
```bash
# Archive and export for testing
xcodebuild archive -scheme MyApp -archivePath MyApp.xcarchive
xcodebuild -exportArchive -archivePath MyApp.xcarchive \
  -exportOptionsPlist ExportOptions.plist -exportPath ./build
# Sandboxed only if signed with com.apple.security.app-sandbox; exporting doesn't add it
```

#### Method 4: TestFlight
TestFlight builds are always sandboxed. This is your best pre-release validation.

---

## File Access Patterns

### Decision Tree

```
Need to access a file?
├─ File is inside your app's container?
│  └─ Just read/write it — no special handling needed
├─ User picks a file interactively?
│  ├─ SwiftUI app?
│  │  └─ Use .fileImporter / .fileExporter
│  └─ AppKit app?
│     └─ Use NSOpenPanel / NSSavePanel
├─ Need to access the same file next launch?
│  └─ Create a security-scoped bookmark (see next section)
├─ Need access to Downloads/Pictures/Music/Movies?
│  └─ Add the specific folder entitlement
├─ Need to share files between your apps?
│  └─ Use App Group container
└─ Need access to arbitrary files?
   └─ User must grant Full Disk Access in System Settings
      (you cannot request this programmatically; from macOS 27.3
      users may grant it for some folders only — see below)
```

### SwiftUI File Import

```swift
struct ContentView: View {
    @State private var showImporter = false

    var body: some View {
        Button("Open File") { showImporter = true }
            .fileImporter(
                isPresented: $showImporter,
                allowedContentTypes: [.plainText, .pdf],
                allowsMultipleSelection: false
            ) { result in
                switch result {
                case .success(let urls):
                    guard let url = urls.first else { return }

                    // SwiftUI's docs: call start for fileImporter URLs, and balance it with stop
                    let didStart = url.startAccessingSecurityScopedResource()
                    defer { if didStart { url.stopAccessingSecurityScopedResource() } }

                    // Read the file
                    let data = try? Data(contentsOf: url)

                    // If you need this file later, bookmark it NOW
                    saveBookmark(for: url)

                case .failure(let error):
                    // Handle — do not swallow silently
                    logger.error("File import failed: \(error.localizedDescription)")
                }
            }
    }
}
```

### AppKit Open Panel

```swift
let panel = NSOpenPanel()
panel.allowedContentTypes = [.plainText]
panel.allowsMultipleSelection = false

panel.begin { response in
    guard response == .OK, let url = panel.url else { return }

    // Access is already started for URLs from NSOpenPanel
    defer { url.stopAccessingSecurityScopedResource() }

    let data = try? Data(contentsOf: url)

    // Bookmark if needed for future access
    saveBookmark(for: url)
}
```

### Key Rule

URLs from `NSOpenPanel`, `NSSavePanel`, and Dock drag-and-drop come with security-scoped access already started; call `stopAccessingSecurityScopedResource()` when done. URLs from SwiftUI's `fileImporter`/`fileExporter` do not say so: Apple's docs tell you to call `startAccessingSecurityScopedResource()` to access or bookmark them, then `stop`. An extra `start` on an already-started URL is harmless (calls are reference-counted), so when in doubt, start and balance with `stop`. If you need the file again later, create a bookmark while access is active.

---

## Security-Scoped Bookmarks

This is the pattern developers get wrong most often. Follow every step.

**Entitlement prerequisite.** Creating `.withSecurityScope` bookmarks requires the bookmark entitlement: `com.apple.security.files.bookmarks.app-scope` for app-scoped bookmarks, `com.apple.security.files.bookmarks.document-scope` for document-relative ones. If `bookmarkData(options: .withSecurityScope)` throws, or a resolved bookmark's `startAccessingSecurityScopedResource()` always returns `false` despite valid data, a missing bookmark entitlement is the usual cause — check it before debugging the code. (Recent macOS is sometimes lenient and resolves bookmarks without it, but Apple still documents it as required — declare it so you're not depending on undocumented behavior.)

### Step 1: Create the Bookmark

Create bookmark data immediately when you have access to the file — typically in the `fileImporter` completion or `NSOpenPanel` callback.

```swift
func saveBookmark(for url: URL) {
    do {
        let bookmarkData = try url.bookmarkData(
            options: .withSecurityScope,
            includingResourceValuesForKeys: nil,
            relativeTo: nil
        )
        // Store in a file, NOT UserDefaults
        try bookmarkData.write(to: bookmarkStorageURL)
    } catch {
        logger.error("Failed to create bookmark for \(url.path): \(error)")
    }
}
```

For read-only access on future launches, add `.securityScopeAllowOnlyReadAccess`:
```swift
let bookmarkData = try url.bookmarkData(
    options: [.withSecurityScope, .securityScopeAllowOnlyReadAccess],
    includingResourceValuesForKeys: nil,
    relativeTo: nil
)
```

### Step 2: Store the Bookmark

Store bookmark data in a file inside your app's container. A property list or JSON file mapping identifiers to bookmark data works well.

```swift
private var bookmarkStorageURL: URL {
    FileManager.default
        .urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        .appendingPathComponent("Bookmarks.plist")
}
```

### Step 3: Resolve the Bookmark

On next launch, resolve the stored bookmark back to a URL.

```swift
func resolveBookmark() -> URL? {
    guard let bookmarkData = try? Data(contentsOf: bookmarkStorageURL) else {
        return nil
    }

    var isStale = false
    do {
        let url = try URL(
            resolvingBookmarkData: bookmarkData,
            options: .withSecurityScope,
            relativeTo: nil,
            bookmarkDataIsStale: &isStale
        )

        // CRITICAL: Refresh stale bookmarks immediately
        if isStale {
            logger.info("Bookmark is stale, recreating for \(url.path)")
            // Minting a security-scoped bookmark needs active access
            if url.startAccessingSecurityScopedResource() {
                defer { url.stopAccessingSecurityScopedResource() }
                saveBookmark(for: url)
            }
        }

        return url
    } catch {
        logger.error("Failed to resolve bookmark: \(error)")
        return nil
    }
}
```

### Step 4: Access the File

```swift
func readBookmarkedFile() -> Data? {
    guard let url = resolveBookmark() else { return nil }

    // MUST call start — resolved bookmarks do NOT auto-start access
    guard url.startAccessingSecurityScopedResource() else {
        logger.error("Failed to start security-scoped access for \(url.path)")
        return nil
    }

    // MUST call stop — use defer to guarantee it
    defer { url.stopAccessingSecurityScopedResource() }

    return try? Data(contentsOf: url)
}
```

### The Critical Difference

| Source | Access auto-started? | Must call start? | Must call stop? |
|--------|---------------------|-------------------|-----------------|
| NSOpenPanel / NSSavePanel | Yes | No | Yes |
| fileImporter / fileExporter | Not documented | Yes (SwiftUI's docs say to call it) | Yes |
| Dock drag-and-drop | Yes | No | Yes |
| Resolved security-scoped bookmark | No | Yes | Yes |

Every source requires `stopAccessingSecurityScopedResource()`. Resolved bookmarks additionally require `startAccessingSecurityScopedResource()`.

### Document-Relative Bookmarks

For project files that reference other files (like an IDE referencing source files), use document-relative bookmarks:

```swift
let bookmarkData = try sourceFileURL.bookmarkData(
    options: .withSecurityScope,
    includingResourceValuesForKeys: nil,
    relativeTo: projectDocumentURL  // The parent document
)
```

Any process with access to the parent document can resolve these bookmarks.

---

## Cross-Team Container Access `OS27`

macOS 27 no longer prompts when an app accesses files in another developer team's **app data containers or app group containers**. Such access is denied by default, and the user manages exceptions in Privacy & Security settings (release note 161835690). No compiler diagnostic or SDK annotation flags it.

Code that reads or writes another team's container now fails at runtime with no prompt. An App Group does not route around this, because the release note covers other teams' group containers too. Sign both apps under one team and share an App Group, or have the user allow the access in Privacy & Security.

## Full Disk Access and Controlling Other Apps (macOS 27.3)

macOS 27.3 (macOS 27.3 beta 2 release notes, 192585326) changes how users grant two broad permissions. Only new requests see it; earlier grants stay in effect.

- **Full Disk Access can cover only some folders.** Apple guides users to grant just the folders a workflow needs. Treat a permission error in one folder as "no access there", never as empty or deleted: a backup or sync that prunes would remove the good copy. Keep going with the rest, rule out POSIX permissions and the sandbox, then tell the user which folders to add. Never read FDA as the whole disk.
- **Device Control and Data Access is now two settings**: System & App Protection Override (controlling other apps) and Accessibility. Users pick the requesting app from a list, and Apple guides them to allow only specific apps for System & App Protection Override. They can set an app to ask every time it needs access, for this and for Full Disk Access. A transparency indicator shows while your app controls another through System & App Protection Override.
- **Check per target app.** `AXIsProcessTrusted()` now returns `true` once the user may have allowed at least one app, so it no longer means "can control anything". Ask about the apps you need. Asking the user is asynchronous and doesn't change the value returned: an app the user is about to approve still reads `false`, so check again later. Before 27.3, use `AXIsProcessTrusted()`.

```swift
@preconcurrency import ApplicationServices   // kAXTrustedCheckOptionPrompt is a mutable global

@available(macOS 27.3, *)
func canControl(_ bundleIDs: [String], askUser: Bool) -> Bool {
    let options = [
        kAXTrustedCheckOptionTargetBundleIdentifier: bundleIDs as CFArray,
        kAXTrustedCheckOptionPrompt.takeUnretainedValue(): askUser,   // asks about apps not yet allowed; doesn't change this result
    ] as CFDictionary
    return AXIsProcessTrustedWithOptions(options)
}
// Every app: [kAXTrustedCheckOptionTargetBundleIdentifier: kAXTrustedCheckTargetAllApplications]
// (use the constant, not its value)
```

- **The answer is advisory.** Each target app decides per request; a refused request fails with `kAXErrorAPIDisabled`, which now means "not allowed to make accessibility requests to that app". Handle that error on every request, and never cache the trust result: access can change at any time.
- **Entitlements**: backup apps that rely on Full Disk Access, and assistive-technology apps that rely on Accessibility, can request an entitlement that keeps the pre-27.3 experience for new installs. Apple hasn't published the details yet (27.3 RC notes: "Additional entitlement details will be available soon"); for now, apps it already knows of keep the old experience without one.
- **Known issues in 27.3 beta 2; Apple lists both fixed from beta 3 (beta 3 and RC notes; not re-tested here)**: apps controlling others through System & App Protection Override may have trouble with Safari and other WebKit apps (192510863); apps that use the Core Graphics API to post input events "might not display a live activity properly", while the Accessibility API and listening event taps are unaffected (192728601).

## Entitlements

### Core Sandbox Entitlement

`com.apple.security.app-sandbox` — Required for Mac App Store. Enables the sandbox. Without other entitlements, your app can only access its own container.

### File Access Entitlements

| Entitlement | Grants |
|-------------|--------|
| `com.apple.security.files.user-selected.read-only` | Read files the user picks via open panel |
| `com.apple.security.files.user-selected.read-write` | Read/write files the user picks |
| `com.apple.security.files.user-selected.executable` | Write executables to user-selected locations |
| `com.apple.security.files.bookmarks.app-scope` | Create + resolve **app-scoped** security-scoped bookmarks (persist access across launches) |
| `com.apple.security.files.bookmarks.document-scope` | Create + resolve **document-scoped** bookmarks (a parent document referencing child files) |
| `com.apple.security.files.downloads.read-only` | Read the Downloads folder |
| `com.apple.security.files.downloads.read-write` | Read/write the Downloads folder |
| `com.apple.security.files.pictures.read-only` | Read the Pictures folder |
| `com.apple.security.files.pictures.read-write` | Read/write the Pictures folder |
| `com.apple.security.files.music.read-only` | Read the Music folder |
| `com.apple.security.files.music.read-write` | Read/write the Music folder |
| `com.apple.security.files.movies.read-only` | Read the Movies folder |
| `com.apple.security.files.movies.read-write` | Read/write the Movies folder |
| `com.apple.security.files.all` | Access all files (rarely approved for App Store) |

### Network Entitlements

| Entitlement | Grants |
|-------------|--------|
| `com.apple.security.network.client` | Outgoing network connections |
| `com.apple.security.network.server` | Incoming network connections |

### Other Common Entitlements

| Entitlement | Grants |
|-------------|--------|
| `com.apple.security.device.camera` | Camera access |
| `com.apple.security.device.audio-input` | Microphone access |
| `com.apple.security.device.usb` | USB device access |
| `com.apple.security.print` | Printing |
| `com.apple.security.personal-information.addressbook` | Contacts |
| `com.apple.security.personal-information.calendars` | Calendar |
| `com.apple.security.personal-information.location` | Location services |
| `com.apple.security.application-groups` | Shared container between apps |

### Temporary Exception Entitlements

Temporary exceptions (`com.apple.security.temporary-exception.*`) grant broader access than standard entitlements. They exist for migrating legacy apps to the sandbox.

**What App Review expects**: Temporary exceptions require justification. Apple may reject apps that use them without a clear migration path toward removing them. If you're building a new app, avoid temporary exceptions entirely. Use standard entitlements and user-interaction-based file access instead.

### Principle of Least Privilege

Request only what you need. An app requesting `files.all` when it only opens user-selected documents will face App Review scrutiny. Start with the minimum (`files.user-selected.read-write`) and add entitlements only when a feature requires them.

---

## Diagnosing Sandbox Violations

### Step 1: Check Console.app

Open Console.app and apply these filters:
- **Subsystem**: `com.apple.sandbox.reporting`
- **Category**: `violation`
- **Type**: Error

This shows detailed violation reports including the process name, the denied operation, and a stack trace.

### Step 2: Check Xcode Debug Output

When running from Xcode with sandbox enabled, watch the Debug area for messages like:
```
Sandbox is preventing this process from reading networkd settings file
```

### Step 3: Use Quinn's Diagnostic Approach

Quinn "The Eskimo!" from Apple DTS recommends this flow for macOS access issues:

1. **Confirm the problem is actually the sandbox** — Other access controls (POSIX permissions, TCC/Privacy, Full Disk Access) can also deny operations. A sandbox violation always appears in Console with `com.apple.sandbox.reporting`.

2. **Check for missing entitlements** — Compare your entitlements file against what the operation requires.

3. **Check for stale bookmarks** — If accessing a previously bookmarked file, the bookmark may be stale (file moved/renamed). Check the `bookmarkDataIsStale` flag.

4. **Check the code signing identity** — macOS associates sandbox containers with code signatures. Different signatures (debug vs release, different teams) trigger permission prompts or denials.

### Common Violation Messages

| Message Pattern | Likely Cause | Fix |
|----------------|-------------|-----|
| `deny(1) file-read-data` | Reading file outside sandbox | Use open panel or add entitlement |
| `deny(1) file-write-data` | Writing file outside sandbox | Use save panel or add entitlement |
| `deny(1) network-outbound` | Outgoing network without entitlement | Add `network.client` entitlement |
| `deny(1) network-inbound` | Listening without entitlement | Add `network.server` entitlement |
| `deny(1) mach-lookup` | IPC with system service | May need temporary exception or redesign |

### Enable Verbose Logging

For deeper investigation:
```bash
log stream --predicate "subsystem == 'com.apple.sandbox.reporting'" --level debug
```

---

## Common Mistakes

| Mistake | Symptom | Fix |
|---------|---------|-----|
| Not testing in sandbox | Works in one configuration, fails in another | Sign every configuration with the App Sandbox entitlement; compare with `codesign -d --entitlements -` |
| Not calling `stopAccessingSecurityScopedResource()` | File access stops working after many open/close cycles | Always use `defer` to balance every `start` with `stop` |
| Storing bookmarks in UserDefaults | Bookmark data lost or corrupted | Store in dedicated file in app container |
| Not checking `bookmarkDataIsStale` | Access fails after file is moved/renamed | Check flag and recreate bookmark when stale |
| Calling `startAccessing` on `NSOpenPanel`/`NSSavePanel` URLs | Wasted call (harmless) | Those URLs have access auto-started; just call `stop` |
| Not calling `startAccessing` on `fileImporter` URLs | Reads work right after picking, then fail | SwiftUI's docs say to call `start` for fileImporter URLs; balance it with `stop` |
| Not calling `startAccessing` on resolved bookmarks | Access denied despite valid bookmark | Resolved bookmarks require explicit `startAccessing` |
| Hardcoding `~/Library/...` paths | Path denied in sandbox | Use `FileManager.urls(for:in:)` or container paths |
| Requesting `files.all` unnecessarily | App Review rejection | Use `files.user-selected.read-write` + bookmarks |
| Forgetting `network.client` entitlement | All network requests fail silently | Add outgoing connection entitlement |
| Different code signing in debug vs release | Container permission prompt on launch | Use consistent team ID; expect prompts during development |

---

## Resources

**WWDC**: 2022-10096, 2023-10053, 2024-10123

**Docs**: /security/app-sandbox, /security/accessing-files-from-the-macos-app-sandbox, /security/discovering-and-diagnosing-app-sandbox-violations, /xcode/configuring-the-macos-app-sandbox

**Forum Posts**: App Sandbox Resources (Quinn/DTS), Resolving Trusted Execution Problems, The Case for Sandboxing a Directly Distributed App

**Skills**: axiom-security, distribution (this suite)
