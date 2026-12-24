
# Background Assets Framework — Complete API Reference

## Overview

The Background Assets framework (`BackgroundAssets`) delivers asset packs to apps through system-managed downloads. This reference covers every public API, Info.plist key, error type, manifest schema, and tooling command. For when-and-why decisions, see `skills/background-assets.md`.

### Two layers

- **Managed asset packs**: high-level `AssetPackManager` actor and download policies. Use `StoreDownloaderExtension` for Apple-hosted, `ManagedDownloaderExtension` for managed server-hosted. The recommended path for new apps.
- **Unmanaged**: lower-level `BADownloadManager`, `BAURLDownload`, `BADownloaderExtension` with manual delegate logic. Use only when you need download-level control the managed layer doesn't expose.

### Distribution

- All platforms except **watchOS** support Background Assets for App Store distribution
- Asset pack archives use the `.aar` format
- Transport is HTTPS-only — plain HTTP is not supported

### On-Demand Resources is deprecated

The entire On-Demand Resources surface (`NSBundleResourceRequest`, its preservation-priority methods, `NSBundleResourceRequestLowDiskSpaceNotification`, `NSBundleResourceRequestLoadingPriorityUrgent`) is deprecated in the 27 SDKs with the message "Use Background Assets instead." Treat Background Assets as the only supported asset-delivery channel going forward; migrate ODR tag-based apps to asset packs.

---

## When to Use This Reference

Use this reference when:
- Looking up `AssetPackManager` method signatures
- Looking up `AssetPack.Status` flags
- Looking up Info.plist keys
- Looking up `BAErrorCode` cases for error handling
- Writing a `StoreDownloaderExtension` or `BADownloaderExtension`
- Authoring a `Manifest.json` for `xcrun ba-package`
- Setting up local testing with `xcrun ba-serve`
- Integrating Background Assets with Foundation Models adapter delivery (26-era — see the Adapter Bridge status note)

**Related Skills**:
- `skills/background-assets.md` — Discipline skill with decision trees, when-not-to-use, pressure scenarios
- `axiom-ai (skills/foundation-models-adapters-ref.md)` — Foundation Models adapter runtime API that consumes Background Assets

---

## AssetPackManager (managed)

### Overview

`AssetPackManager` is an actor that gives the app process visibility into managed asset packs — checking status, ensuring availability, streaming updates, reading files, and cleaning up obsolete packs.

```swift
import BackgroundAssets

let manager = AssetPackManager.shared
```

`AssetPackManager` conforms to `Sendable` and `SendableMetatype`. Always access via `AssetPackManager.shared`.

### Fetching asset pack metadata

On OS 27, the manifest is the metadata entry point:

```swift
// OS 27 — fetch the manifest, then look up packs on it
let manifest = try await AssetPackManager.shared.manifest  // AssetPackManifest
let packs = manifest.assetPacks                            // Set<AssetPack>
let assetPack = manifest.assetPack(withID: "Tutorial")     // AssetPack?
```

On 26, fetch packs directly from the manager (both deprecated in 27 in favor of the manifest path):

```swift
let assetPack = try await AssetPackManager.shared.assetPack(withID: "Tutorial")
let packs = try await AssetPackManager.shared.allAssetPacks
```

### Ensuring availability

```swift
// Block until the pack is locally available (downloads if needed)
try await AssetPackManager.shared.ensureLocalAvailability(of: assetPack)

// Force a fresh version check before returning (from 26.4)
try await AssetPackManager.shared.ensureLocalAvailability(
    of: assetPack,
    requireLatestVersion: true
)
```

`ensureLocalAvailability(of:)` returns when the pack's state is `.downloaded` or `.upToDate`. Throws on download failure or unrecoverable state. The older `of:`-only overload is deprecated from 26.4, renamed to `ensureLocalAvailability(of:requireLatestVersion:)`; since the new parameter defaults to `false`, existing `ensureLocalAvailability(of: pack)` call sites resolve to the new overload unchanged.

#### Batch variant OS27

```swift
// Ensure several packs at once
try await AssetPackManager.shared.ensureLocalAvailability(
    of: [tutorialPack, texturesPack],
    requireLatestVersions: false
)
```

The `Set`-based overload throws when the system can't ensure one or more packs' local availability. Cast with `as? AssetPackManager.LocalAvailabilityError` (documented as possible, not guaranteed); when it matches, it carries `successes: Set<AssetPack>` and `failures: [AssetPack: any Error]`, so you can retry only what failed.

### Status streaming

`statusUpdates` is an `AsyncSequence` that emits each status change. Apple's doc comment says the all-packs sequence "never finishes" — only the per-pack sequence finishes, after yielding `.finished` or `.failed`.

```swift
// All packs — the property itself is actor-isolated, so await the access
for await update in await AssetPackManager.shared.statusUpdates {
    // each update is a DownloadStatusUpdate carrying its AssetPack
}

// Specific pack
let updates = AssetPackManager.shared.statusUpdates(forAssetPackWithID: "Tutorial")
for await status in updates {
    switch status {
    case .began:
        // Download just started
        break
    case .paused:
        // Download paused; .began arrives again when it resumes
        break
    case .downloading(_, let progress):
        // Bind progress.fractionCompleted to a ProgressView
        break
    case .finished:
        // Pack is now local — safe to consume
        break
    case .failed(_, let error):
        // Inspect error; show retry UI
        break
    @unknown default:
        break
    }
}
```

### Status queries

```swift
// Local-only status (no server round-trip)
let localStatus = await AssetPackManager.shared.localStatus(ofAssetPackWithID: "Tutorial")
let isLocal = AssetPackManager.shared.assetPackIsAvailableLocally(withID: "Tutorial")
// (nonisolated synchronous — no await needed)

// How the downloaded version compares with this AssetPack instance
let status = try await AssetPackManager.shared.status(relativeTo: someAssetPack)
```

`status(relativeTo:)`, `localStatus(ofAssetPackWithID:)`, and `assetPackIsAvailableLocally(withID:)` are all available from 26.4. The original `status(ofAssetPackWithID:)` is deprecated from 26.4 in favor of `status(relativeTo:)`. Of these three, only `assetPackIsAvailableLocally(withID:)` is synchronous; the other two are `async`.

#### Local version and installed size — from 27.2

```swift
@available(anyAppleOS 27.2, *)
@available(watchOS, unavailable)
func describeLocalPack() async throws -> (version: Int, bytes: Int64) {
    let manager = AssetPackManager.shared
    let version = try manager.localVersion(ofAssetPackWithID: "Tutorial")   // synchronous
    let bytes = try await manager.localSize(ofAssetPackWithID: "Tutorial", calculationMethod: .allocated)
    return (version, bytes)
}
```

Both throw `ManagedBackgroundAssetsError.assetPackNotFound(withID:)` when the pack isn't on the device. `localSize` is the installation size, which can exceed the download size, and it can take a long time for a pack with many files — don't call it on a hot path. `.allocated` approximates the bytes freed by removing the pack (use it for a "frees X" label); `.logical` counts file bytes, which compression and alignment can push above or below disk usage.

### Reading file contents

All three file APIs (`contents`, `descriptor`, `url`) are `nonisolated` and synchronous — bare `try`, no `await`:

```swift
// Read a file's bytes
let data = try AssetPackManager.shared.contents(
    at: "Videos/Introduction.m4v",
    searchingInAssetPackWithID: "Tutorial",
    options: []
)

// Or get a file descriptor for streaming
let descriptor = try AssetPackManager.shared.descriptor(
    for: "Videos/Introduction.m4v",
    searchingInAssetPackWithID: "Tutorial"
)
defer { try? descriptor.close() }  // errors can't propagate from defer
// Read via FileHandle(fileDescriptor: descriptor.rawValue) or System read APIs

// Resolve a URL for an opened pack
let url = try AssetPackManager.shared.url(for: "Videos/Introduction.m4v")
```

### Update lifecycle

```swift
// Fetch the latest pack info, start updates for outdated packs, and REMOVE obsolete ones.
// Returns once the downloads are registered, not when they finish
// (@discardableResult — returns (updatingIDs: Set<String>, removedIDs: Set<String>))
try await AssetPackManager.shared.checkForUpdates()

// Remove a pack to free storage (system does NOT auto-evict)
try await AssetPackManager.shared.remove(assetPackWithID: "Tutorial")
```

The system already polls for updates and keeps downloaded packs current in the background, so call `checkForUpdates()` only when you need that check now. Call `remove(assetPackWithID:)` once your code is done with a pack; the system keeps packs installed indefinitely otherwise.

---

## AssetPack.Status

`AssetPack.Status` is an `OptionSet`, not an enum. Its values are combinable bit flags, so membership-test them with `contains(_:)` — do NOT exhaustively `switch` over them.

```swift
public struct Status: OptionSet, Sendable {
    public static let downloadAvailable: AssetPack.Status
    public static let updateAvailable: AssetPack.Status
    public static let upToDate: AssetPack.Status
    public static let outOfDate: AssetPack.Status
    public static let obsolete: AssetPack.Status
    public static let downloading: AssetPack.Status
    public static let downloaded: AssetPack.Status
    public let rawValue: Int
    public init(rawValue: Int)
}

// Membership-test the flags, do NOT exhaustively switch:
if status.contains(.downloaded) || status.contains(.upToDate) {
    // Pack is local and ready to consume
}
```

The five lifecycle values streamed by `statusUpdates` are a separate `DownloadStatusUpdate` enum (not `AssetPack.Status`):

```swift
case .began(AssetPack)
case .paused(AssetPack)
case .downloading(AssetPack, Progress)
case .finished(AssetPack)
case .failed(AssetPack, Error)
```

| State | Meaning |
|-------|---------|
| `downloadAvailable` | Server has the pack, device doesn't yet |
| `downloading` | Active download in progress |
| `downloaded` | Pack is local, version unspecified |
| `upToDate` | Pack is local, matches server's latest |
| `outOfDate` | The local version is out of date. Doesn't imply the update can be downloaded over the current connection |
| `updateAvailable` | An update can be downloaded now — check this, not `outOfDate`, before offering one |
| `obsolete` | No longer available to download: it can't be updated, and can't be redownloaded once removed |

---

## Localized Asset Packs OS27

Localized asset packs let the system deliver only the assets matching the user's preferred language (selected in Settings), instead of installing every language variant. Declare a `language` tag (BCP-47) in the asset pack manifest; the system identifies the user's language and downloads only matching packs.

### Fallback chain

When no pack matches the user-selected language exactly, the system falls back automatically:

1. **Regional fallback** — another variant of the same base language (e.g. user selects English-UK, no en-GB pack exists → the en-US pack is used)
2. **Primary app language** — if no similar regional variant exists at all (e.g. user selects Spanish, no Spanish pack and no regional variant → the app's primary language, English, is used)

### Manifest declaration

```json
{
    "assetPackID": "voice-english",
    "downloadPolicy": { "onDemand": {} },
    "language": "en-US",
    "sourceRoot": ".",
    "fileSelectors": [ {"file": "Audio/voice-en.m4a"} ],
    "platforms": []
}
```

Upload localized variants of your asset packs to App Store Connect to reduce per-device install size. Devices on OS 26 don't receive localized packs, so keep a non-localized pack for them. App Store Connect accepts only language, script and region subtags.

### API surface

| Need | API |
|------|-----|
| Pack's language | `AssetPack.language: Locale.Language?` (`nil` = not localized) |
| Manifest's primary language | `AssetPackManifest.primaryLanguage: Locale.Language?` |
| Manifest's available languages | `AssetPackManifest.availableLanguages: [Locale.Language]` |
| Manifest's localized packs | `AssetPackManifest.localizedAssetPacks` / `.localizedAssetPacks(for:)` |
| Manifest's resolved language (read-only) | `AssetPackManifest.resolvedLanguage: Locale.Language?` |
| Resolved language (read/override) | `AssetPackManager.shared.resolvedLanguage: Locale.Language?` (get/set) |
| Languages available locally | `AssetPackManager.shared.locallyAvailableLanguages` (`get async`) |
| Reconcile downloads after change | `AssetPackManager.shared.reconcilePreferredLanguages() async throws` |
| Read a localized file | `contents(at:asLocalizedFor:options:)`, `descriptor(for:asLocalizedFor:)`, `url(for:asLocalizedFor:)` |

### Reading localized files

The `asLocalizedFor:` overloads exist for one situation: you deliberately ship the **same relative path** in several differently localized packs. All asset packs share a single namespace, so with split-language functionality installed, `contents(at:searchingInAssetPackWithID:options:)` would read from an undefined pack. Passing a `Locale.Language` resolves the ambiguity without making you look up a pack ID. In every other situation, prefer the `searchingInAssetPackWithID:` forms.

```swift
let language = Locale.Language(identifier: "he")

// Searches only packs localized for `language`
let data = try AssetPackManager.shared.contents(
    at: "Videos/Introduction.m4v",
    asLocalizedFor: language,
    options: .mappedIfSafe
)

// Only the URL form resolves whole directories (including packages),
// merging the matching slices from every localized pack
let url = try AssetPackManager.shared.url(
    for: "Videos",
    asLocalizedFor: language
)
```

Language matching follows Unicode CLDR implicit script and region tags: `en` matches `en-US` and `en-Latn-US`, but **not** `en-CA`. All three overloads are `nonisolated` and synchronous, like their non-localized siblings. `url(for:asLocalizedFor:)` is the least efficient of the three and returns a well-formed URL even when nothing exists at the path. It is synchronous, so call it off the main thread, and don't use it to reach the namespace root.

### Behavior notes

- `resolvedLanguage` respects a language your app sets manually; set it to `nil` to revert to the user's system-wide preference. Setting it does **not** immediately download or remove packs — call `reconcilePreferredLanguages()` to reconcile.
- Setting `resolvedLanguage` also changes the app's **display language**. Never set it from inside your downloader extension.
- `reconcilePreferredLanguages()` downloads missing localized packs, waits for those downloads, and removes unneeded ones. Don't use it if your app offers split-language functionality — handle reconciliation manually in that case. It won't remove localized packs you downloaded manually, and it can throw `LocalAvailabilityError` (possible, not guaranteed) when some or all packs fail to reconcile.
- If the user recently changed their preferred language, `resolvedLanguage` can be temporarily out of sync with the set of locally available packs.
- The extension side of a language change arrives as `BAContentRequest.languageChange` — see the BAContentRequest table below.

---

## StoreDownloaderExtension (Apple-hosted, recommended)

### Overview

`StoreDownloaderExtension` is the boilerplate-free path: Apple manages the download, the app declares which packs to allow, and that's the entire extension.

```swift
import BackgroundAssets
import ExtensionFoundation
import StoreKit

@main
struct DownloaderExtension: StoreDownloaderExtension {
    func shouldDownload(_ assetPack: AssetPack) -> Bool {
        // Return true to allow the system to download this pack.
        // Filter by ID to skip variants not relevant to this device:
        // return assetPack.id.hasPrefix("highres-")
        return true
    }
}
```

### Protocol surface

```swift
// StoreKit — an empty refinement; Apple's implementation handles the mechanics
public protocol StoreDownloaderExtension: ManagedDownloaderExtension {}

// BackgroundAssets — the requirement you implement
public protocol ManagedDownloaderExtension: BADownloaderExtension
where Self.Configuration: ManagedDownloaderExtensionConfiguration {
    func shouldDownload(_ assetPack: AssetPack) -> Bool
}
```

`StoreDownloaderExtension` declares nothing of its own — it is StoreKit's Apple-hosted refinement of `ManagedDownloaderExtension`, which is the protocol that declares `shouldDownload(_:)` (and supplies a protocol-extension default). Both extensions are `@main`-annotated entry points in the extension target.

### Foundation Models adapter pattern

> 26-era pattern: the `SystemLanguageModel.Adapter` runtime is deprecated 26.4 / obsoleted 27.0 in the 27 SDK (see the Adapter Bridge status note).

```swift
import BackgroundAssets
import ExtensionFoundation
import FoundationModels
import StoreKit  // StoreDownloaderExtension is declared in StoreKit

@main
struct AdapterDownloaderExtension: StoreDownloaderExtension {
    func shouldDownload(_ assetPack: AssetPack) -> Bool {
        // Always allow non-FM-adapter packs
        if !assetPack.id.hasPrefix("fmadapter-") {
            return true
        }
        // No 26-trained adapter loads on 27, so never download one there
        if #available(iOS 27, macOS 27, visionOS 27, *) { return false }
        // For FM adapter packs, only download variants the runtime reports
        // compatible with the current base model
        let compatible = SystemLanguageModel.Adapter
            .compatibleAdapterIdentifiers(name: "MyAdapter")
        return compatible.contains(assetPack.id)
    }
}
```

No public `AssetPack`-taking compatibility check exists (`isCompatible` is `internal`, so calling it doesn't compile) — gate by membership in `compatibleAdapterIdentifiers(name:)` or by pack-ID convention.

---

## BADownloaderExtension (unmanaged server-hosted)

### Overview

`BADownloaderExtension` is the unmanaged server-download extension protocol. Use it when:
- Hosting asset files on your own CDN with download-level control
- Needing custom download decisions beyond pack-ID filtering

For **managed** server-hosted packs, adopt `ManagedDownloaderExtension` instead — it refines `BADownloaderExtension` and adds `shouldDownload(_:)` (`StoreDownloaderExtension` is its Apple-hosted refinement).

```swift
import BackgroundAssets
import ExtensionFoundation

@main
struct DownloaderExtension: BADownloaderExtension {
    // The scheduling entry point: the system asks which downloads to start
    // for an install / update / periodic / language-change content request.
    func downloads(
        for request: BAContentRequest,
        manifestURL: URL,
        extensionInfo: BAAppExtensionInfo
    ) -> Set<BADownload> {
        // manifestURL is a local file: the system already downloaded it from
        // BAManifestURL. Parse it, then build BAURLDownload values from it
        return []
    }

    func backgroundDownload(
        _ finishedDownload: BADownload,
        finishedWithFileURL fileURL: URL
    ) {
        // Move the file to your shared container
    }

    func backgroundDownload(
        _ failedDownload: BADownload,
        failedWithError error: any Error
    ) {
        // Retry policy, logging
    }

    // Optional: respond to auth challenges for protected CDNs
    func backgroundDownload(
        _ download: BADownload,
        didReceive challenge: URLAuthenticationChallenge
    ) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        (.performDefaultHandling, nil)
    }
}
```

Only the auth-challenge handler is `async`; the finished/failed handlers are synchronous. `extensionWillTerminate()` also exists on the protocol but is deprecated since iOS 16.4 ("will not be invoked in all applicable circumstances and should not be relied upon") — don't put required cleanup there. The extension runs in its own process, not your app's. Communication with the host app goes through the shared App Group declared in `BAAppGroupID`.

---

## Unmanaged Legacy API

For apps that need fine download control.

### BADownloadManager

```swift
import BackgroundAssets

let manager = BADownloadManager.shared
manager.delegate = self  // BADownloadManagerDelegate

// Schedule a download
let url = URL(string: "https://example.com/assets/pack.aar")!
let download = BAURLDownload(
    identifier: "pack",
    request: URLRequest(url: url),
    essential: false,        // BADownloadManager can't schedule essential downloads
    fileSize: 50_000_000,    // must match the real size, or the download fails
    applicationGroupIdentifier: "group.com.example.app",
    priority: .default
)

try manager.startForegroundDownload(download)
// or
try manager.scheduleDownload(download)
```

Only the extension can schedule an essential download, by returning it for an `.install` or `.update` request. If one fails there, reschedule `download.removingEssential()`.

### Exclusive control

`BADownloadManager` is shared between the app and its downloader extension, so both sides must serialize access or they schedule against each other. Both must call this API for it to mean anything — one-sided use buys nothing.

```swift
// Acquire, run the body, relinquish
let scheduled = try await BADownloadManager.shared.withExclusiveControl { @Sendable in
    try BADownloadManager.shared.scheduleDownload(download)
    return true
}

// Give up if control can't be acquired by a deadline.
// Passing Date() attempts acquisition and fails instantly if unavailable.
try await BADownloadManager.shared.withExclusiveControl(
    before: Date().addingTimeInterval(5)
) { @Sendable in
    try BADownloadManager.shared.scheduleDownload(download)
}
```

The body must be `@Sendable`: these are nonisolated `async` methods, so an unannotated closure written in main-actor code fails Swift 6 with "sending value of non-Sendable type".

These `async` overloads are Swift-overlay additions carrying `@backDeployed(before: iOS 27, macOS 27, tvOS 27, visionOS 27)`, so building with the 27 SDK makes them callable from a **26** deployment target. New spelling, not new availability — do not gate them behind `if #available(iOS 27, *)`.

The completion-handler forms they replace — `withExclusiveControl { acquired, error in }` and `withExclusiveControl(beforeDate:perform:)` — are **deprecated in Swift at 27** (each carries its own message — "Use the asynchronous overload of `withExclusiveControl(_:)` instead" and "Use `withExclusiveControl(before:_:)` instead"). The deprecation is Swift-only; the Objective-C `performWithExclusiveControl:` spelling is not deprecated. Unavailable on watchOS.

### BAURLDownload

```swift
// the essential/priority initializer; no default arguments
public init(
    identifier: String,
    request: URLRequest,
    essential: Bool,
    fileSize: Int,
    applicationGroupIdentifier: String,
    priority: BADownload.Priority
)
```

### BADownload.State

```swift
public enum State {
    case created
    case waiting
    case downloading
    case finished
    case failed
}
```

### BADownload.Priority

A typed-extensible integer (`NS_TYPED_EXTENSIBLE_ENUM`) — imports as a struct with static constants, not an enum:

```swift
public struct Priority { /* RawRepresentable over Int */ }
// BADownload.Priority.min, .default, .max
```

### BAContentRequest

The framework distinguishes four content-request types, delivered to your extension's `downloads(for:manifestURL:extensionInfo:)` scheduling entry point:

```swift
public enum BAContentRequest {
    case install         // raw value 1
    case update          // 2
    case periodic        // 3
    case languageChange  // 4
}
```

| Case | Delivered when |
|------|----------------|
| `install` | The app was installed |
| `update` | The app was updated |
| `periodic` | The system requests updated content within the app |
| `languageChange` `OS27` | Someone changed the app's preferred language |

`languageChange` is the extension-side counterpart to localized asset packs: it fires when the preferred language changes, so the extension can schedule the newly needed language variants. The case is iOS 27 / macOS 27 / tvOS 27 / visionOS 27 (iPadOS follows iOS); the enum itself is unavailable on watchOS.

What recompiling a 26-era `switch` against the 27 SDK costs you depends on its shape:

| The 26-era switch | Building against the 27 SDK |
|---|---|
| No `@unknown default` | **Build break** — `error: switch must be exhaustive ... add missing case: '.languageChange'` |
| Already has `@unknown default` | Compiles — `warning: switch must be exhaustive` |

In Swift 6 language mode you need **both** the new case and `@unknown default`: adding only the case gives `error: switch covers known cases, but 'BAContentRequest' may have additional unknown values, possibly added in future versions`. And `@unknown default` on its own silently routes real language-change requests into the default branch, which is how this change turns into a bug rather than a build error. Pattern position is safe below 27 — `case .languageChange:` compiles unguarded at a 26 deployment target; only using the case as a *value* needs a version gate.

---

## Info.plist Keys

Authoritative reference of every Background Assets Info.plist key.

| Key | Type | Layer | Purpose |
|-----|------|-------|---------|
| `BAHasManagedAssetPacks` | Boolean | Managed | Opt into managed asset packs — set to `YES` |
| `BAUsesAppleHosting` | Boolean | Managed | Use Apple-hosted asset packs — set to `YES` alongside `BAHasManagedAssetPacks` and `BAAppGroupID`, and omit every other Background Assets key |
| `BAAppGroupID` | String | Managed + Unmanaged | App Group identifier shared between the app and its downloader extension |
| `BAManifestURL` | String | Self-hosted (managed + unmanaged) | URL serving your manifest; the system downloads it before launching your extension and passes the local file to it |
| `BAEssentialMaxInstallSize` | Number (bytes) | Self-hosted | Combined, maximum size of the **essential** assets that download before the system launches your app (uncompressed sizes) |
| `BAMaxInstallSize` | Number (bytes) | Self-hosted | Combined, maximum size of the **non-essential** assets that download after the essential ones (uncompressed sizes) |
| `BAInitialDownloadRestrictions` | Dictionary | Self-hosted | Constraints on the downloads that happen immediately after app installation. Its keys are the three below |

Apple documents each self-hosted key as required to use Background Assets; only Apple-hosted apps omit them.

Keys inside `BAInitialDownloadRestrictions`:

| Key | Type | Purpose |
|-----|------|---------|
| `BADownloadAllowance` | Number (bytes) | Upper bound on the combined size of the non-essential asset files, not individual files — use the **compressed** sizes |
| `BADownloadDomainAllowList` | Array of strings | Domains the extension may download assets from, in DNS format (prefix a wildcard with `*`, e.g. `*.example.com`) |
| `BAEssentialDownloadAllowance` | Number (bytes) | Upper bound on the combined size of the essential download files only, which download before the system launches your app — use the **compressed** sizes |

### Managed Apple-hosted minimal set

```xml
<key>BAHasManagedAssetPacks</key>
<true/>
<key>BAUsesAppleHosting</key>
<true/>
<key>BAAppGroupID</key>
<string>group.com.example.app</string>
```

### Unmanaged legacy minimal set

```xml
<key>BAAppGroupID</key>
<string>group.com.example.app</string>
<key>BAManifestURL</key>
<string>https://example.com/assets/Manifest.json</string>
<key>BAEssentialMaxInstallSize</key>
<integer>104857600</integer>
<key>BAMaxInstallSize</key>
<integer>524288000</integer>
<key>BAInitialDownloadRestrictions</key>
<dict>
    <key>BADownloadAllowance</key>
    <integer>524288000</integer>
    <key>BAEssentialDownloadAllowance</key>
    <integer>104857600</integer>
    <key>BADownloadDomainAllowList</key>
    <array>
        <string>*.example.com</string>
    </array>
</dict>
```

The unmanaged manifest's format is yours to define; your extension parses it.

### Managed server-hosted set

Use the unmanaged set above plus `BAHasManagedAssetPacks` = `YES` (no `BAUsesAppleHosting`). `BAManifestURL` must serve a download manifest made with `xcrun ba-package download-manifest create`, not the authoring `Manifest.json`. The device sends its platform as a query parameter, so serve one download manifest per platform.

---

## Manifest Schema

Asset packs are described by `Manifest.json` files packaged into `.aar` archives via `xcrun ba-package`.

### Minimal example

```json
{
    "assetPackID": "Tutorial",
    "downloadPolicy": {
        "essential": {
            "installationEventTypes": ["firstInstallation"]
        }
    },
    "fileSelectors": [
        {"file": "Videos/Introduction.m4v"}
    ],
    "platforms": []
}
```

### Field reference

| Field | Type | Required | Purpose |
|-------|------|----------|---------|
| `assetPackID` | String | Yes | Unique identifier for the asset pack |
| `downloadPolicy` | Object | Yes | One of `essential`, `prefetch`, `onDemand` |
| `fileSelectors` | Array | Yes | Files to include — each item is **one of six selector shapes** (see below); paths are relative |
| `platforms` | Array | Yes | Empty array = all platforms; or list specific platforms |
| `sourceRoot` `OS27` | String | No | Relative path from the manifest's location to the root against which file selectors resolve |
| `language` `OS27` | String | No | BCP-47 tag marking the pack as localized (see Localized Asset Packs above) |
| `userInfo` | Object | No | Custom keys and values, surfaced to your code as `AssetPack.userInfo` (JSON-encoded `Data`). **Self-hosted packs only** — remove it for Apple-hosted packs |

The six selector shapes, as `xcrun ba-package template` documents them:

```json
"fileSelectors": [
    { "file": "Videos/Introduction.m4v" },                                  // one file
    { "directory": "Textures" },                                            // recursive
    { "filePattern": "Audio/*.wav" },                                       // UNIX glob, relative to the source root
    { "fileSource": "build/a.png", "fileDestination": "Textures/a.png" },   // file, renamed
    { "directorySource": "raw", "directoryDestination": "Textures" },       // directory, renamed
    { "fileExclusion": "Textures/draft.png" }                               // exclude what another selector matched
]
```

A selector object with zero valid keys is a hard error: `xcrun ba-package evaluate` reports `DecodingError.typeMismatch: Expected value of type FileSelector ... Zero valid keys were found; one or two keys should be present.`

### Download policy shapes

```json
// essential — downloaded during install, contributes to App Store install progress
"downloadPolicy": {
    "essential": {
        "installationEventTypes": ["firstInstallation"]
    }
}

// prefetch — starts during install, may continue in background after
"downloadPolicy": {
    "prefetch": {
        "installationEventTypes": ["firstInstallation", "subsequentUpdate"]
    }
}

// onDemand — empty object; downloaded only on explicit API call
"downloadPolicy": {
    "onDemand": {}
}
```

`installationEventTypes` values:
- `firstInstallation` — pack is downloaded the first time the app installs
- `subsequentUpdate` — pack is re-evaluated on each app update

### Platform constraints

- Apple-Hosted asset packs must not contain macOS executable code (Apple's hosting rules exclude it)
- Asset packs can contain any file type otherwise (images, audio, video, JSON, ML model files, `.fmadapter` packs)

---

## Errors

### ManagedBackgroundAssetsError

```swift
public enum ManagedBackgroundAssetsError: CustomStringConvertible, LocalizedError {
    case assetPackNotFound(withID: String)
    case fileNotFound(at: FilePath)
}
```

| Case | Meaning | Response |
|------|---------|----------|
| `assetPackNotFound` | Pack ID not present in manifest (or not yet downloaded) | Verify `assetPackID` matches manifest and server response |
| `fileNotFound` | File missing within an otherwise-available pack | Verify `fileSelectors` in manifest match the path you're querying |

`ManagedBackgroundAssetsError` has exactly these two Swift cases. Objective-C carries a third code, `BAManagedErrorCodeLocalAvailabilityFailure`, whose Swift surface is the separate `AssetPackManager.LocalAvailabilityError` struct `OS27` — which the `Set`-based `ensureLocalAvailability` and `reconcilePreferredLanguages()` may throw. Its `successes` / `failures` properties refine away the `BASuccessesErrorKey` and `BAFailuresErrorKey` `userInfo` keys, so Swift code never reads those keys directly.

### BAErrorCode

```swift
public enum BAErrorCode: Int {
    case downloadInvalid = 0
    case callFromExtensionNotAllowed = 50
    case callFromInactiveProcessNotAllowed = 51
    case callerConnectionNotAccepted = 55
    case callerConnectionInvalid = 56
    case downloadAlreadyScheduled = 100
    case downloadNotScheduled = 101
    case downloadFailedToStart = 102
    case downloadAlreadyFailed = 103
    case downloadEssentialDownloadNotPermitted = 109
    case downloadBackgroundActivityProhibited = 111
    case downloadWouldExceedAllowance = 112
    case downloadDoesNotExist = 113
    case sessionDownloadDisallowedByDomain = 202
    case sessionDownloadDisallowedByAllowance = 203
    case sessionDownloadAllowanceExceeded = 204
    case sessionDownloadNotPermittedBeforeAppLaunch = 206
}
```

All 17 cases, with the four the table below expands in bold:

| Case | Meaning | Response |
|------|---------|----------|
| `downloadInvalid` (0) | "Invalid error code" — no specific failure identified | Log the underlying error; treat it as a generic failure |
| `callFromExtensionNotAllowed` (50) | The method can't be called from the download extension | Move the call into the app process |
| `callFromInactiveProcessNotAllowed` (51) | The method can't be called from an inactive process, such as `startForegroundDownload(_:)` while the app is in the background | Call it while the app is active; from the extension it fails with 50 instead |
| `callerConnectionNotAccepted` (55) | The caller wasn't accepted, based on its application or extension identifier | Check the calling process's application / extension identifier |
| `callerConnectionInvalid` (56) | The connection to the background asset system service is invalid | The process lost the service connection; retry from a fresh process |
| **`downloadAlreadyScheduled`** (100) | A download with this identifier is already scheduled | Follow it through the `BADownloadManager` delegate, or find it with `fetchCurrentDownloads()`, instead of scheduling it again |
| `downloadNotScheduled` (101) | The download you're asking about isn't scheduled | Verify the download identifier; nothing is enqueued under it |
| `downloadFailedToStart` (102) | Download could not start | Retry with backoff |
| `downloadAlreadyFailed` (103) | The download has already failed | Inspect the recorded failure; don't retry the same instance |
| `downloadEssentialDownloadNotPermitted` (109) | Marked essential in a context that prohibits essential downloads | Schedule it non-essential (`removingEssential()`); only the extension can schedule essential downloads, for `.install` or `.update` |
| **`downloadBackgroundActivityProhibited`** (111) | Low Power Mode is on or Background App Refresh is off | Prompt user, offer foreground fallback |
| **`downloadWouldExceedAllowance`** (112) | Download would exceed the Info.plist allowance that applies before first launch (not a storage limit) | Raise `BADownloadAllowance` / `BAEssentialDownloadAllowance` to the real compressed total, or schedule after the app launches |
| `downloadDoesNotExist` (113) | The `BADownload` object no longer exists | Drop your reference to it |
| `sessionDownloadDisallowedByDomain` (202) | URL isn't permitted before the app launches | Add the domain to `BADownloadDomainAllowList`, or wait for launch |
| `sessionDownloadDisallowedByAllowance` (203) | The download allowance has run out | Same as 112 |
| **`sessionDownloadAllowanceExceeded`** (204) | The download failed because it exceeded the allowance | Same as 112; also check that `fileSize` matches the real file |
| `sessionDownloadNotPermittedBeforeAppLaunch` (206) | Can't be scheduled before the app has launched | Schedule it after the app launches |

### Foundation Models adapter errors

```swift
public enum SystemLanguageModel.Adapter.AssetError: Error, LocalizedError, Sendable {
    case compatibleAdapterNotFound(_:)  // No adapter variant matches current base model
    case invalidAdapterName(_:)          // Adapter name has an unsupported character (use letters, digits, underscores)
    case invalidAsset(_:)                // Asset pack files are malformed
}
```

The `AssetError` cases each carry a `Context` value; check `errorDescription` for human-readable detail. Like the rest of the adapter runtime, `AssetError` is deprecated from 26.4 in the 27 SDK.

---

## Tooling

### xcrun ba-package

Authors and packages asset packs. Ships with Xcode on macOS; Apple also offers Managed Background Assets Developer Tools for Linux, which don't support localized packs, and announced a Windows version at WWDC 2025 (look on the developer site's Downloads page). For a Foundation Models adapter, use `xcrun ba-package foundation-models package` (see `axiom-ai (skills/foundation-models-adapters-ref.md)`).

```bash
# Generate a manifest template
xcrun ba-package template -o Manifest.json

# Package the manifest + referenced files into a .aar archive
xcrun ba-package Manifest.json -o Tutorial.aar

# Evaluate a manifest without packaging (Xcode 27) — validates structure
# and prints the file paths its selectors match
xcrun ba-package evaluate Manifest.json
```

A `download-manifest` subcommand additionally works with download manifests for self-hosted asset packs. (There is no archive-inspection subcommand.) When the manifest sets `sourceRoot`, a relative `-o` path resolves against that folder, not the current directory; pass an absolute path to avoid losing the archive there.

The resulting `.aar` archive is what you upload to App Store Connect (Apple-hosted) or place on your CDN (server-hosted).

#### Steam depot conversion (Xcode 27)

The `convert` subcommand turns a Steam depot build script (`.vdf`) into an asset pack manifest:

```bash
# Convert a Steam depot to an asset pack manifest
xcrun ba-package convert --asset-pack-id voice-english -l en-US --on-demand voice-english.vdf -o voice-english.json

# Then package the generated manifest (it sets sourceRoot, so use an absolute -o path)
xcrun ba-package voice-english.json -o "$PWD/voice-english.aar"
```

Three arguments: the asset pack ID, the language ID (if applicable), and the desired download policy. The `convert` subcommand requires Xcode 27 on macOS; Apple says the same converter is coming soon to Linux and Windows.

### xcrun ba-serve

Runs a local HTTPS mock server for testing asset packs without uploading. Requires Developer Mode enabled on test devices.

```bash
# Serve one or more archives over HTTPS. --host must match the SSL certificate's name;
# for a physical device, use the Mac's hostname or IP address, not localhost
xcrun ba-serve --host localhost Tutorial.aar HighQualityTextures.aar

# Configure a base URL (macOS test devices; on iOS/iPadOS/tvOS/visionOS
# this is a Settings > Developer > Development Overrides field, not a CLI)
xcrun ba-serve url-override "https://localhost:PORT"
```

Setup on the test device:
1. **Enable Developer Mode**: Settings > Privacy & Security > Developer Mode
2. **Trust your root CA**: create it in Keychain Access (Certificate Assistant > Create a Certificate Authority), deliver it to the device as an Apple Configurator profile (File > New Profile, Certificates tab; App Store ID 1037126344), then issue a leaf SSL certificate from it. `ba-serve` does not generate the CA — it prompts you to pick an already-issued identity (choose the SSL certificate, not your root CA)
3. **Configure URL override** on iOS / iPadOS / tvOS / visionOS via Settings > Developer > Development Overrides

`ba-serve` runs HTTPS only — plain HTTP requests are rejected.

### Xcode 27 mock server

When you run your project in Xcode 27, a Background Assets mock server automatically starts and attaches to the debug session to serve assets — no manual `ba-serve` setup while debugging. Select the folder containing your packaged asset packs in the scheme editor: Edit Scheme > Run > Options.

### Unity plug-ins (Background Assets + StoreKit)

Two Apple Unity plug-ins — **Background Assets** and **StoreKit** — joined the Apple Unity plug-in portfolio at WWDC 2026, alongside Apple's existing plug-ins on GitHub. Each exposes a C#-based Unity API bridging to the native framework. Build/package/test requirements: Xcode 27, Python 3, and Unity 2022 LTS or later (built with the same Python script as the other Apple Unity plug-ins).

C# bridge shapes from the session (Background Assets side):

```csharp
using Apple.BackgroundAssets;

AssetPackManifest manifest = await AssetPackManager.GetManifestAsync();
AssetPack assetPack = manifest.GetAssetPack(assetPackId);
await foreach (AssetPackManager.DownloadStatusUpdate statusUpdate
               in AssetPackManager.DownloadStatusUpdatesAsync(assetPackId)) {
    // Update download progress in UI
}
await AssetPackManager.EnsureLocalAvailabilityOfAssetPackAsync(assetPack);
```

For the StoreKit plug-in's C# surface (`Product.FetchProducts`, `product.Purchase()`, `Transaction.Updates`, `Transaction.GetCurrentEntitlements()`), see `skills/in-app-purchases.md`.

---

## Apple-Hosted Asset Pack Quotas

| Resource | Limit | Notes |
|----------|-------|-------|
| Compressed asset pack total | **200 GB** per app, shared across platforms | Each pack counts once, at the size of its largest eligible version |
| Asset pack count | **200** per app, shared across platforms | Counts packs, not versions |
| Per-pack practical limit | None documented | Apple-Hosted Background Assets "hosts up to 200GB of compressed assets" total |

### "Asset pack total" calculation rules

Apple sums the maximum size over all versions of each asset pack record eligible for TestFlight or App Store. Statuses **excluded** from quota:
- Awaiting Upload
- Processing
- Failed TestFlight
- Superseded, when superseded for both TestFlight and the App Store

Apple's documented example:
> "AssetPackID1 has two versions: version 1 is 4 GB, and version 2 is 2 GB. AssetPackID2 has one version: version 1 is 1 GB. The asset pack total for this app is 5 GB."

Quota warnings:
- Email + App Store Connect banner at **80% of limit**
- Archiving a pack reclaims its quota, but it archives **every** version, including the live App Store one, and can't be undone. Archive only packs no shipping app version uses

### Upload paths for Apple-hosted

Asset packs upload **independently of app builds** via:
- **Transporter** (macOS app)
- **`altool`** command-line tool
- **`iTMSTransporter`** command-line tool
- **App Store Connect REST API**

---

## Foundation Models Adapter Bridge

The Foundation Models framework's adapter loading hooks directly into Background Assets. This section captures the cross-framework API surface.

**Status (27 SDK)**: the custom-adapter runtime — `SystemLanguageModel.Adapter`, `SystemLanguageModel(adapter:guardrails:)`, and `compatibleAdapterIdentifiers(name:)` — is retroactively **deprecated from 26.4 and obsoleted at 27.0** in the 27 SDK (iOS / macOS / visionOS; no deprecation appears in the 26.5 SDK). Compile-verified: building with the 27 SDK for an iOS 27 deployment target fails ("'Adapter' was obsoleted in iOS 27.0"); deployment targets of 26.x still compile. Apple still states no replacement through the 27 SDK — treat adapter delivery as a 26-era surface and re-check 27.x SDKs. The Background Assets delivery mechanics below are unaffected; only the FM-side consumption API is going away.

### SystemLanguageModel.Adapter.compatibleAdapterIdentifiers(name:)

```swift
static func compatibleAdapterIdentifiers(name: String) -> [String]
```

Returns asset pack identifiers compatible with the current base model, in descending preference order. On devices that support Apple Intelligence the result is guaranteed to be non-empty, whether or not you uploaded a matching pack; a missing pack surfaces as `assetPackNotFound` from `assetPack(withID:)`.

```swift
let ids = SystemLanguageModel.Adapter.compatibleAdapterIdentifiers(name: "MyAdapter")
guard let preferredID = ids.first else { return }  // no Apple Intelligence
let pack = try await AssetPackManager.shared.assetPack(withID: preferredID)
try await AssetPackManager.shared.ensureLocalAvailability(of: pack)
```

### SystemLanguageModel.Adapter.removeObsoleteAdapters()

```swift
static func removeObsoleteAdapters() throws
```

Removes adapter asset packs that no longer match any current base model. Below 27, call it at app launch and after OS upgrades. It's unavailable inside an `if #available(iOS 27, …)` branch; there, remove the `fmadapter-` packs with `AssetPackManager.shared.remove(assetPackWithID:)` (see Pattern 3).

---

## Complete Patterns

### Pattern 1: Apple-hosted managed pack lifecycle

```swift
import BackgroundAssets
import System  // FileDescriptor

@MainActor
final class TutorialAssetController {
    static let packID = "Tutorial"

    func ensureReady() async throws {
        // 26 path; on OS 27 prefer: AssetPackManager.shared.manifest.assetPack(withID:)
        let pack = try await AssetPackManager.shared.assetPack(withID: Self.packID)
        try await AssetPackManager.shared.ensureLocalAvailability(of: pack)
    }

    func video() throws -> FileDescriptor {
        try AssetPackManager.shared.descriptor(
            for: "Videos/Introduction.m4v",
            searchingInAssetPackWithID: Self.packID
        )
    }

    func dispose() async throws {
        try await AssetPackManager.shared.remove(assetPackWithID: Self.packID)
    }
}
```

### Pattern 2: Stream-driven SwiftUI progress

```swift
struct AssetDownloadView: View {
    @State private var progress: Double = 0
    @State private var status: String = "Idle"
    let packID: String

    var body: some View {
        VStack {
            ProgressView(value: progress)
            Text(status)
        }
        .task {
            let updates = AssetPackManager.shared
                .statusUpdates(forAssetPackWithID: packID)
            for await update in updates {
                switch update {
                case .began: status = "Starting"
                case .paused: status = "Paused"
                case .downloading(_, let p):
                    progress = p.fractionCompleted
                    status = "Downloading"
                case .finished:
                    progress = 1
                    status = "Ready"
                case .failed(_, let error):
                    status = "Failed: \(error.localizedDescription)"
                @unknown default:
                    break
                }
            }
        }
    }
}
```

### Pattern 3: Foundation Models adapter delivery

> 26-era pattern: the `SystemLanguageModel.Adapter` runtime is deprecated 26.4 / obsoleted 27.0 in the 27 SDK (see the Adapter Bridge status note). Compiles only for pre-27 deployment targets.

```swift
import BackgroundAssets
import FoundationModels

@MainActor
final class AdapterLifecycle {
    func prepare(name: String) async throws -> LanguageModelSession {
        // No 26-trained adapter loads on 27+, and removeObsoleteAdapters() is
        // unavailable there. Remove the packs directly, then use the base model
        if #available(iOS 27, macOS 27, visionOS 27, *) {
            let packs = (try? await AssetPackManager.shared.manifest.assetPacks) ?? []
            for pack in packs where pack.id.hasPrefix("fmadapter-") {
                try? await AssetPackManager.shared.remove(assetPackWithID: pack.id)
            }
            guard SystemLanguageModel.default.isAvailable else {
                throw AdapterError.appleIntelligenceUnavailable
            }
            return LanguageModelSession()
        }

        // Clean up adapters that don't match this OS version
        try SystemLanguageModel.Adapter.removeObsoleteAdapters()

        // Unsupported, off or not ready: neither model can respond
        guard SystemLanguageModel.default.isAvailable else {
            throw AdapterError.appleIntelligenceUnavailable
        }

        // Pick the compatible variant
        let ids = SystemLanguageModel.Adapter
            .compatibleAdapterIdentifiers(name: name)
        guard let preferredID = ids.first else {
            throw AdapterError.appleIntelligenceUnavailable
        }

        // Start the download and wait for it. Listening to statusUpdates alone
        // never starts one. Throws assetPackNotFound if you uploaded no such pack
        let pack = try await AssetPackManager.shared.assetPack(withID: preferredID)
        try await AssetPackManager.shared.ensureLocalAvailability(of: pack)

        let adapter = try SystemLanguageModel.Adapter(name: name)
        let model = SystemLanguageModel(adapter: adapter)
        return LanguageModelSession(model: model)
    }

    enum AdapterError: Error {
        case appleIntelligenceUnavailable
    }
}
```

### Pattern 4: Manifest authoring + local testing

```bash
# 1. Generate manifest template
xcrun ba-package template -o Manifest.json

# 2. Edit Manifest.json
cat > Manifest.json <<EOF
{
    "assetPackID": "HighQualityTextures",
    "downloadPolicy": {"onDemand": {}},
    "fileSelectors": [
        {"directory": "Textures"}
    ],
    "platforms": []
}
EOF

# 3. Package
xcrun ba-package Manifest.json -o HighQualityTextures.aar

# 4. Evaluate the manifest (Xcode 27)
xcrun ba-package evaluate Manifest.json

# 5. Serve locally for device testing
xcrun ba-serve --host localhost HighQualityTextures.aar
```

### Pattern 5: Custom server-hosted extension

```swift
import BackgroundAssets
import ExtensionFoundation
import os

@main
struct CustomDownloaderExtension: BADownloaderExtension {
    func downloads(
        for request: BAContentRequest,
        manifestURL: URL,
        extensionInfo: BAAppExtensionInfo
    ) -> Set<BADownload> {
        // Essential downloads are only allowed for .install and .update
        guard request == .install || request == .update else { return [] }
        let download = BAURLDownload(
            identifier: "tutorial",
            request: URLRequest(url: URL(string: "https://cdn.example.com/Tutorial.aar")!),
            essential: true,
            fileSize: 50_000_000,
            applicationGroupIdentifier: "group.com.example.app",
            priority: .default
        )
        return [download]
    }

    func backgroundDownload(
        _ finishedDownload: BADownload,
        finishedWithFileURL fileURL: URL
    ) {
        // Move to the shared container before returning, or the system deletes the file.
        // moveItem fails if the destination exists, as it does after an app update
        let sharedURL = FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: "group.com.example.app")!
            .appendingPathComponent("Tutorial.aar")
        do {
            if FileManager.default.fileExists(atPath: sharedURL.path) {
                try FileManager.default.removeItem(at: sharedURL)
            }
            try FileManager.default.moveItem(at: fileURL, to: sharedURL)
        } catch {
            Logger(subsystem: "com.example.app", category: "downloads")
                .error("Couldn't save \(finishedDownload.identifier): \(error)")
        }
    }

    func backgroundDownload(
        _ failedDownload: BADownload,
        failedWithError error: any Error
    ) {
        // Reschedule it yourself, once, as a non-essential download
        guard failedDownload.isEssential else { return }
        try? BADownloadManager.shared.scheduleDownload(failedDownload.removingEssential())
    }
}
```

---

## API Quick Reference

- **`AssetPackManager.shared`** — Actor. Methods: `manifest` (27; replaces `assetPack(withID:)` + `allAssetPacks`, both deprecated 27), `ensureLocalAvailability(of:)` (deprecated 26.4), `ensureLocalAvailability(of:requireLatestVersion:)` (26.4), `ensureLocalAvailability(of:requireLatestVersions:)` (Set, 27), `statusUpdates`, `statusUpdates(forAssetPackWithID:)`, `localStatus(ofAssetPackWithID:)`, `status(relativeTo:)`, `assetPackIsAvailableLocally(withID:)`, `localVersion(ofAssetPackWithID:)` / `localSize(ofAssetPackWithID:calculationMethod:)` (27.2), `contents(at:searchingInAssetPackWithID:options:)`, `descriptor(for:searchingInAssetPackWithID:)`, `url(for:)`, localized variants `contents(at:asLocalizedFor:options:)` / `descriptor(for:asLocalizedFor:)` / `url(for:asLocalizedFor:)` (27), `resolvedLanguage` / `locallyAvailableLanguages` / `reconcilePreferredLanguages()` (27), `checkForUpdates()`, `remove(assetPackWithID:)`
- **`AssetPackManifest`** — `assetPacks`, `assetPack(withID:)` (27), `primaryLanguage` / `availableLanguages` / `resolvedLanguage` / `localizedAssetPacks` / `localizedAssetPacks(for:)` (27)
- **`AssetPack.language: Locale.Language?`** (27) — `nil` when the pack isn't localized
- **`AssetPackManager.LocalAvailabilityError`** (27) — `successes: Set<AssetPack>`, `failures: [AssetPack: any Error]`
- **`AssetPack.Status`** — `OptionSet` flags (membership-test, don't switch): `downloadAvailable`, `downloading`, `downloaded`, `upToDate`, `outOfDate`, `obsolete`, `updateAvailable`; stream-only `DownloadStatusUpdate` enum cases (unlabeled payloads): `began(AssetPack)`, `paused(AssetPack)`, `downloading(AssetPack, Progress)`, `finished(AssetPack)`, `failed(AssetPack, Error)`
- **Extensions** — `StoreDownloaderExtension` (Apple-hosted), `ManagedDownloaderExtension` (managed server-hosted; its parent), `BADownloaderExtension` (unmanaged)
- **Unmanaged types** — `BADownloadManager`, `BAURLDownload`, `BADownload`, `BADownload.State`, `BADownload.Priority`, `BAContentRequest` (`.install`, `.update`, `.periodic`, `.languageChange` (27))
- **Exclusive control** — `BADownloadManager.withExclusiveControl(_:)` / `withExclusiveControl(before:_:)` — `async` Swift-overlay overloads, back-deployed so they need no 27 gate; the completion-handler spellings are deprecated in Swift at 27
- **Errors** — `ManagedBackgroundAssetsError.assetPackNotFound`, `.fileNotFound`; `BAErrorCode` (all 17 cases, `downloadInvalid = 0` through `sessionDownloadNotPermittedBeforeAppLaunch = 206`)
- **Info.plist** — `BAHasManagedAssetPacks`, `BAUsesAppleHosting`, `BAAppGroupID`, `BAManifestURL`, `BAEssentialMaxInstallSize`, `BAMaxInstallSize`, `BAInitialDownloadRestrictions` (whose dictionary holds `BADownloadAllowance`, `BADownloadDomainAllowList`, `BAEssentialDownloadAllowance`)
- **Tooling** — `xcrun ba-package template`, `xcrun ba-package <manifest> -o <archive>`, `xcrun ba-package download-manifest` (self-hosted), `xcrun ba-package convert` (Steam `.vdf` → manifest, Xcode 27), `xcrun ba-package evaluate` (Xcode 27), `xcrun ba-serve --host <host> <archives...>`, `xcrun ba-serve url-override <url>`, Xcode 27 auto-attached mock server (scheme Run settings)
- **FM bridge** — `SystemLanguageModel.Adapter.compatibleAdapterIdentifiers(name:)`, `.removeObsoleteAdapters()` (deprecated 26.4 / obsoleted 27.0 in the 27 SDK — see the Adapter Bridge status note)

---

## Resources

**WWDC**: 2025-325, 2026-378

**Docs**: /backgroundassets, /backgroundassets/creating-managed-asset-packs, /backgroundassets/testing-asset-packs-locally, /backgroundassets/downloading-apple-hosted-asset-packs, /help/app-store-connect/reference/app-uploads/apple-hosted-asset-pack-size-limits, /help/app-store-connect/manage-asset-packs/overview-of-apple-hosted-asset-packs

**Skills**: skills/background-assets.md, skills/background-processing.md, skills/in-app-purchases.md, axiom-ai (skills/foundation-models-adapters-ref.md)

---

**Platforms**: not watchOS
**Content**: All public APIs, Info.plist keys, manifest schema, tooling commands, Foundation Models adapter bridge
