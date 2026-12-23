
# Background Assets

## Overview

Background Assets delivers content too large for the app bundle — ML model variants, game levels, design-tool kits, media libraries, **and Foundation Models custom adapters** — through a system-managed channel. For managed asset packs the system handles install-time scheduling, background updates, and compression; you describe what to deliver and when. **Core principle**: the bundle is for code and first-launch UX, Background Assets is for everything else.

**Key insight**: Asset delivery is a *system integration* concern, not a download problem. Building a custom URLSession stack to fetch assets reinvents what `BackgroundAssets` already does correctly — and can't replicate its App Store install-progress integration or its downloads before first launch.

**Foundation Models adapters** (26-era): deliver `.fmadapter` packs (~160 MB each, pinned to one system-model version) via Background Assets — Apple says adapters shouldn't be part of the main bundle. Training toolkit 26.0.0 is the last release and isn't compatible with 27 or later. The `SystemLanguageModel.Adapter` runtime is retroactively deprecated from 26.4 and **obsoleted at 27.0** in the 27 SDK with no replacement named — build adapter delivery only for a pre-27 deployment target. See `axiom-ai (skills/foundation-models-adapters-ref.md)` for the adapter-specific delivery pattern.

**Distribution**: "All platforms except watchOS" for App Store delivery.

**On-Demand Resources is deprecated**: the `NSBundleResourceRequest` (ODR) family is deprecated in the 27 SDKs with the message "Use Background Assets instead" — migrate ODR tag-based delivery to asset packs.

---

## Example Prompts

Real questions developers ask that this skill answers:

#### 1. "Where should I put this 500 MB game level pack?"
→ The skill covers the bundle-vs-Background-Assets decision and the three download policies (`essential`, `prefetch`, `onDemand`).

#### 2. "Apple-hosted or self-hosted asset packs — which should I pick?"
→ The skill covers the cost / latency / quota / App Review tradeoffs between `StoreDownloaderExtension` (Apple-hosted) and `ManagedDownloaderExtension` (server-hosted).

#### 3. "How do I ship a Foundation Models adapter?"
→ 26-era only — the adapter runtime is obsoleted at 27.0. The skill covers adapter-specific lifecycle (per-base-model compatibility, obsolete-pack cleanup at launch, `onDemand` download policy) with a cross-reference to the FM adapter runtime API.

#### 4. "My users report the asset pack 'isn't downloading'."
→ The skill covers `BAErrorCode.downloadBackgroundActivityProhibited`, its causes (Low Power Mode on or Background App Refresh off), and `AssetPack.Status` interpretation.

#### 5. "How do I test asset pack downloads without uploading to App Store Connect?"
→ The skill covers `xcrun ba-serve` local HTTPS mock server + developer-mode + URL override workflow.

#### 6. "How big can my asset packs be?"
→ The skill covers the 200 GB / 200-pack Apple-hosted quota, per-pack practical limits, and the "asset pack total" calculation rules.

---

## Red Flags — Asset Delivery Mistakes

If you see ANY of these, you're heading toward either an oversized IPA, a brittle custom download stack, or quota surprises:

- **Bundling large assets that aren't needed at first launch**: Everyone downloads them before the app can open, and changing one asset means resubmitting the app
- **Custom `URLSession` stack to fetch asset packs**: Reinvents what Background Assets does correctly, loses install-progress integration
- **Using `BGProcessingTask` to schedule asset downloads**: Wrong tool — `BGProcessingTask` is for compute, Background Assets is for fetching
- **Treating asset pack download as instant**: Even `essential` packs can fail under poor network; always check `AssetPack.Status` before consuming
- **Not handling `BAErrorCode.downloadBackgroundActivityProhibited`**: Low Power Mode is on or Background App Refresh is off; you need a foreground fallback
- **Bundling Foundation Models `.fmadapter` files in the app bundle**: Apple says adapters shouldn't ship in the main bundle — each is ~160 MB, and the device needs only the one its system model accepts
- **Assuming asset packs auto-evict**: The system does NOT remove asset packs while your app is installed; call `remove(assetPackWithID:)` when done
- **Hyphens in adapter names**: The identifier regex `/fmadapter-\w+-\w+/` breaks on hyphens; use underscores
- **Using Background Assets for anything but your app's assets**: Apple restricts it to downloading additional app assets — never to collect or transmit data that identifies a user or device, or for advertising or ad measurement
- **Taking exclusive control on only one side**: `BADownloadManager.withExclusiveControl` serializes your app against its downloader extension, and the header is explicit — "Both the extension and app must use this API to ensure exclusive access." A one-sided call buys nothing; the other side still schedules underneath you

---

## Mandatory First Steps

Before writing any Background Assets code, complete these:

### Step 1: Decide if Background Assets is the right channel (5 minutes)

| Asset profile | Channel |
|---------------|---------|
| Needed at first launch, small enough to keep in the bundle | App bundle |
| Needed at first launch, too large for the bundle | Background Assets with `essential` policy |
| Needed soon after launch | Background Assets with `prefetch` policy |
| Needed on user demand (level pack, advanced feature) | Background Assets with `onDemand` policy |
| Foundation Models `.fmadapter` (any size) | Background Assets with `onDemand` policy (don't bundle) |
| User-generated content | iCloud / your own storage, NOT Background Assets |
| Frequently-changing data (≤ daily) | URLSession + your cache, NOT Background Assets |

Asset packs can be updated without a new app build, on Apple's hosting or yours, so shipping assets more often than the app is a supported use. Live data that changes by the day or per user isn't.

### Step 2: Decide Apple-hosted vs server-hosted (5 minutes)

| Concern | Apple-hosted | Server-hosted |
|---------|--------------|----------------|
| Hosting cost | Free (200 GB / 200-pack quota included) | Your CDN bill |
| Asset upload | Transporter / `altool` / iTMSTransporter / App Store Connect REST API | Push to your server |
| Update latency | Each pack version goes through App Review, with or without an app version | Whenever you push |
| Which app versions get an update | The live pack version goes to **every** installed app version, so it must work with older builds | You decide |
| Per-platform availability | All platforms except watchOS (App Store distribution) | All platforms except watchOS |
| App Review burden | The first pack goes in with the first app version that uses it; after approval, submit pack versions on their own or together | No separate pack submission |
| Extension code | Minimal `StoreDownloaderExtension` (two-line boilerplate) | `ManagedDownloaderExtension` (managed) or `BADownloaderExtension` (unmanaged legacy) |
| Right for | Content that can wait for App Review | Content that must ship without App Review latency, content tied to live server features |

**Default recommendation**: Apple-hosted unless you have a specific reason for server-hosted. For Foundation Models adapters specifically, either works, but Apple-hosted lets you reuse the included 200 GB quota and avoid running your own CDN.

### Step 3: Configure Info.plist correctly (2 minutes)

For **managed Apple-hosted** asset packs (the common new-app case):

```xml
<key>BAHasManagedAssetPacks</key>
<true/>
<key>BAUsesAppleHosting</key>
<true/>
<key>BAAppGroupID</key>
<string>group.com.example.app</string>
```

For **server-hosted** (managed or unmanaged):

```xml
<!-- Managed only. Never add BAUsesAppleHosting here -->
<key>BAHasManagedAssetPacks</key>
<true/>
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

**Common mistake**: omitting `BAAppGroupID`. Every configuration requires it: the app and its downloader extension coordinate and share files through that app group.

---

## Decision Tree

```dot
digraph background_assets {
    start [label="Need to deliver content\nlarger than app bundle?" shape=ellipse];
    ba_or_not [label="App asset files,\nnot live data or UGC?" shape=diamond];
    bundle [label="Bundle it (small enough)" shape=box];
    other [label="Use iCloud or URLSession\n(frequent updates / UGC)" shape=box];
    when [label="When is it needed?" shape=diamond];
    essential [label="essential policy" shape=box];
    prefetch [label="prefetch policy" shape=box];
    on_demand [label="onDemand policy" shape=box];
    hosting [label="Hosting choice?" shape=diamond];
    apple_hosted [label="Apple-hosted\nStoreDownloaderExtension" shape=box];
    server_hosted [label="Server-hosted\nManagedDownloaderExtension" shape=box];
    fm_adapter [label="Foundation Models adapter?\n(pre-27 only)" shape=diamond];
    fm_pattern [label="onDemand + per-base-model lifecycle\nobsoleted at 27.0\n(see axiom-ai)" shape=box];

    start -> ba_or_not;
    ba_or_not -> when [label="yes"];
    ba_or_not -> other [label="no"];
    ba_or_not -> bundle [label="small enough to bundle"];

    when -> fm_adapter [label="any"];
    fm_adapter -> fm_pattern [label="yes"];
    fm_adapter -> essential [label="no — needed at first launch"];
    fm_adapter -> prefetch [label="no — needed soon after launch"];
    fm_adapter -> on_demand [label="no — needed on user action"];

    essential -> hosting;
    prefetch -> hosting;
    on_demand -> hosting;
    fm_pattern -> hosting;

    hosting -> apple_hosted [label="default: included quota,\nupdates can wait for App Review"];
    hosting -> server_hosted [label="updates can't wait for App Review,\nor own CDN"];
}
```

### Download Policy Cheatsheet

| Policy | When downloaded | App Store install progress | Use case |
|--------|-----------------|----------------------------|----------|
| `essential` | During install | Counts toward | Content the app cannot start without |
| `prefetch` | Starts during install, may continue after | Doesn't block install | First-session features beyond the first launch |
| `onDemand` | Only when your code calls `ensureLocalAvailability(of:)` | None | Optional content, FM adapters, level packs |

**For Foundation Models adapters**: use `onDemand`. An `essential` or `prefetch` adapter pack downloads on every device, including those whose system model can't load it, unless the extension's `shouldDownload(_:)` filters against `compatibleAdapterIdentifiers(name:)`.

---

## Common Patterns

### Pattern 1: Apple-Hosted Managed Asset Pack (default)

**Use when**: Asset updates can wait for App Review, and you want zero hosting bill.

#### Authoring (developer Mac)

```bash
# Generate manifest template
xcrun ba-package template -o Manifest.json

# Edit Manifest.json to declare your asset pack(s):
# {
#     "assetPackID": "Tutorial",
#     "downloadPolicy": {"essential": {"installationEventTypes": ["firstInstallation"]}},
#     "fileSelectors": [{"file": "Videos/Introduction.m4v"}],
#     "platforms": []
# }

# Package into .aar archive
xcrun ba-package Manifest.json -o Tutorial.aar
```

Upload `Tutorial.aar` to App Store Connect via Transporter, `altool`, iTMSTransporter, or the App Store Connect REST API. Submit the first version of the pack with the app version that uses it. Once the app is approved, you can submit later pack versions to App Review without an app update.

#### Extension (two-line boilerplate)

```swift
import BackgroundAssets
import ExtensionFoundation
import StoreKit

@main
struct DownloaderExtension: StoreDownloaderExtension {
    func shouldDownload(_ assetPack: AssetPack) -> Bool { true }
}
```

Apple's `StoreDownloaderExtension` handles every download mechanic for you — return `true` to allow the system to manage the pack.

#### App-side consumption

```swift
// Ensure available before consuming
// (26 path — on OS 27, AssetPackManager.shared.assetPack(withID:) is deprecated;
//  use `try await AssetPackManager.shared.manifest` and look up packs on it)
let assetPack = try await AssetPackManager.shared.assetPack(withID: "Tutorial")
try await AssetPackManager.shared.ensureLocalAvailability(of: assetPack)

// Read file contents
let descriptor = try AssetPackManager.shared.descriptor(
    for: "Videos/Introduction.m4v"
)
defer { try? descriptor.close() }
```

**Lifecycle responsibilities**: call `remove(assetPackWithID:)` when you're done with a pack — the system does NOT auto-evict. It does keep downloaded packs up to date in the background; `checkForUpdates()` forces that check now, and also removes obsolete packs.

---

### Pattern 2: Server-Hosted Managed Asset Pack

**Use when**: Content updates can't wait for App Review, or you have a CDN strategy in place.

```swift
import BackgroundAssets
import ExtensionFoundation

@main
struct DownloaderExtension: ManagedDownloaderExtension {
    func shouldDownload(_ assetPack: AssetPack) -> Bool {
        // Custom logic: which packs do we actually want on this device?
        return true
    }
}
```

(`shouldDownload(_:)` is declared on `ManagedDownloaderExtension`; the lower-level `BADownloaderExtension` protocol — `downloads(for:manifestURL:extensionInfo:)` plus the finished/failed handlers — is the unmanaged-legacy surface. See `skills/background-assets-ref.md`.)

Set `BAManifestURL` in the app's Info.plist and host the `.aar` files yourself. That URL must serve a download manifest generated with `xcrun ba-package download-manifest create`, one per platform (the device sends its platform as a query parameter). An `assetPackID` the manifest doesn't list surfaces as `ManagedBackgroundAssetsError.assetPackNotFound`.

---

### Pattern 3: Foundation Models Adapter Delivery

**Use when**: Shipping a custom `.fmadapter` package trained with Apple's Foundation Models Adapter Training Toolkit. For the training and runtime API, see `axiom-ai (skills/foundation-models-adapters.md)` and `axiom-ai (skills/foundation-models-adapters-ref.md)`.

> **27 SDK status**: the `SystemLanguageModel.Adapter` runtime is retroactively deprecated from 26.4 and **obsoleted at 27.0** in the 27 SDK — this pattern compiles only for pre-27 deployment targets, and as of the 27 SDK still names no replacement. The Background Assets delivery side is unaffected.

```swift
import BackgroundAssets
import FoundationModels

func adapterSession() async -> LanguageModelSession? {
    // No 26-trained adapter loads on 27+, and removeObsoleteAdapters() is unavailable
    // there. Remove the packs directly, then use the base model.
    if #available(iOS 27, macOS 27, visionOS 27, *) {
        let packs = (try? await AssetPackManager.shared.manifest.assetPacks) ?? []
        for pack in packs where pack.id.hasPrefix("fmadapter-") {
            try? await AssetPackManager.shared.remove(assetPackWithID: pack.id)
        }
        return SystemLanguageModel.default.isAvailable ? LanguageModelSession() : nil
    }

    // 1. Clean up adapters that no longer match the current base model.
    try? SystemLanguageModel.Adapter.removeObsoleteAdapters()

    // Apple Intelligence is unsupported, off or not ready: no session can respond.
    guard SystemLanguageModel.default.isAvailable else { return nil }

    // 2. Pick the adapter variant that matches the current system model.
    guard let assetPackID = SystemLanguageModel.Adapter
        .compatibleAdapterIdentifiers(name: "MyAdapter").first else {
        return nil  // The device doesn't support Apple Intelligence
    }

    do {
        // 3. Start the download and wait for it. Iterating statusUpdates alone never
        //    starts an onDemand download; use it alongside this call for progress UI.
        let pack = try await AssetPackManager.shared.assetPack(withID: assetPackID)
        try await AssetPackManager.shared.ensureLocalAvailability(of: pack)

        // 4. Load it.
        let adapter = try SystemLanguageModel.Adapter(name: "MyAdapter")
        return LanguageModelSession(model: SystemLanguageModel(adapter: adapter))
    } catch {
        // No pack uploaded for this system model, or the download failed.
        print("Adapter unavailable, using base model: \(error)")
        return LanguageModelSession()
    }
}
```

**Why the `compatibleAdapterIdentifiers(name:)` indirection**: each adapter is pinned to one specific base-model version. The function returns the asset pack IDs whose adapter variants match the current device's system model, in descending preference order. Never hardcode the asset pack ID.

For the full adapter runtime contract (compile, error cases, draft model), see `axiom-ai (skills/foundation-models-adapters-ref.md)`. For the Background Assets surface used here, see `skills/background-assets-ref.md`.

---

### Pattern 4: Local Testing Without App Store Connect

**Use when**: Iterating on asset pack manifests, download policies, or extension logic locally.

```bash
# Serve packed asset archives over HTTPS. --host must match the SSL certificate's name;
# for a physical device, use the Mac's hostname or IP address, not localhost
xcrun ba-serve --host localhost Tutorial.aar HighQualityTextures.aar

# Override the base URL — the macOS test-device path
xcrun ba-serve url-override "https://localhost:PORT"
```

Then on the test device:
1. Enable Developer Mode (Settings > Privacy & Security > Developer Mode)
2. Trust your root CA: create it in Keychain Access (Certificate Assistant > Create a Certificate Authority), deliver it as an Apple Configurator profile (File > New Profile, Certificates tab), then issue a leaf certificate from it. `ba-serve` doesn't generate the CA — it prompts you to choose an already-issued identity (pick the SSL certificate, not the root CA)
3. For iOS / iPadOS / tvOS / visionOS, configure the URL override under Settings > Developer > Development Overrides — only macOS test devices use the `ba-serve url-override` command above

The mock server runs HTTPS only — plain HTTP is not supported by the framework.

**Xcode 27 shortcut**: running your project in Xcode 27 automatically starts a Background Assets mock server attached to the debug session — pick the folder of packaged asset packs in Edit Scheme > Run > Options. Manual `ba-serve` remains the path for on-device testing outside a debug session.

---

## Pressure Scenarios

### Scenario 1: "I'll just bundle the assets, it's simpler"

**The temptation**: "Background Assets adds an extension, an Info.plist, an upload step, and lifecycle code. The IPA just works."

**The reality**:
- Nobody can open the app until the whole bundle has downloaded, and App Store Connect warns when a variant passes the 200 MB over-the-air limit
- Changing one asset means resubmitting the whole app; an asset pack can be updated on its own
- The app bundle has a size limit of its own (4 GB on most platforms)
- For Foundation Models adapters specifically, Apple says adapters shouldn't ship in the main bundle, because they make the app too big to install

**Time cost comparison**:
- Bundle 500 MB now, switch to Background Assets in 6 months: 1-2 day migration plus user re-download
- Background Assets up front: 4-6 hours total (extension boilerplate + manifest + app-side glue)

**What actually works**:
- Bundle only what's needed for first-launch UX
- Anything else: Background Assets with the policy that matches when it's needed
- For Foundation Models adapters: always Background Assets, always `onDemand`

**Pushback template**: "Bundling skips the extension wiring once, but every new user waits for the whole bundle before opening the app, and every asset change is an app submission. For Foundation Models adapters, Apple advises against it outright. The four hours to wire up Background Assets pay off at the first asset update."

---

### Scenario 2: "We'll just use URLSession in the background"

**The temptation**: "URLSession with `URLSessionConfiguration.background` does background downloads. Why introduce another framework?"

**The reality**:
- Background URLSession doesn't integrate with App Store install progress — users can't see the asset download as part of installing the app
- You handle version checks, updates, and concurrent download coordination yourself
- For server-hosted asset packs, you'd be implementing what `ManagedDownloaderExtension` already provides
- For Apple-hosted asset packs, you can't even reach Apple's CDN with URLSession — the asset packs are not addressable URLs you can fetch directly
- Background URLSession can't start until someone opens the app; the Background Assets extension runs at install, at update, and periodically in between

**Time cost comparison**:
- URLSession path: 2-3 days to ship something that approximates Background Assets badly
- Background Assets: 4-6 hours total

**What actually works**:
- Use Background Assets for asset delivery
- Use URLSession for *user-driven, foreground* downloads, real-time streaming, or content the system shouldn't manage on your behalf

**Pushback template**: "URLSession is the right tool for foreground downloads and streaming. For *asset delivery* — content the system should manage with App Store install integration — Background Assets is the supported channel. We'd reimplement half its features badly and still not get the install-progress hookup."

---

### Scenario 3: "The adapter covers every user" (26-era — the adapter runtime is obsoleted at 27.0)

**The temptation**: "We trained one adapter, let's just ship it. Why build a fallback?"

**The reality**:
- Each `.fmadapter` is bound to **one specific system model version**
- Toolkit 26.0.0 is Apple's last, and its adapters aren't compatible with 27 or later, so there is no toolkit to retrain with
- `compatibleAdapterIdentifiers(name:)` reports what the device's system model accepts, not what you uploaded. When you uploaded no such pack, the lookup or `Adapter(name:)` throws
- Every user who updates to 27 loses the adapter

**What actually works**:
- Ship the one adapter as an `onDemand` asset pack
- Look up its ID via `compatibleAdapterIdentifiers(name:)`; never hardcode it
- Catch the failure and use the base model, or refuse the feature with a clear message
- At launch, run `removeObsoleteAdapters()` below 27; on 27, where it's unavailable, remove the `fmadapter-` packs with `remove(assetPackWithID:)`

**Pushback template**: "One adapter is right: toolkit 26.0.0 is the last one Apple released. What we can't do is make it the only path. Every device that updates to 27 loses it, and we can't retrain for 27. Let me wire a base-model fallback before we ship."

---

## Audit Checklists

### Setup

- [ ] `BAHasManagedAssetPacks` set in Info.plist?
- [ ] `BAAppGroupID` matches an App Group both the app and the extension belong to?
- [ ] For Apple-hosted: `BAUsesAppleHosting=YES`?
- [ ] Extension is `StoreDownloaderExtension` (Apple-hosted), `ManagedDownloaderExtension` (managed server-hosted), or `BADownloaderExtension` (unmanaged legacy)?
- [ ] Asset pack `assetPackID` values match between manifest and app code?
- [ ] Download policy matches actual need (`essential` / `prefetch` / `onDemand`)?

### Lifecycle

- [ ] App calls `remove(assetPackWithID:)` when done with a pack?
- [ ] For Foundation Models adapters (26-era; obsoleted at 27.0): `SystemLanguageModel.Adapter.removeObsoleteAdapters()` called at launch below 27, and the `fmadapter-` packs removed with `remove(assetPackWithID:)` on 27?
- [ ] App awaits `ensureLocalAvailability(of:)` (or checks `AssetPack.Status`) before consuming pack contents, even for `essential` packs?
- [ ] Error handling for `ManagedBackgroundAssetsError.assetPackNotFound` and `ManagedBackgroundAssetsError.fileNotFound`?
- [ ] Error handling for `BAErrorCode.downloadBackgroundActivityProhibited` (foreground fallback)?

### Quota and size

- [ ] Total of all Apple-hosted asset packs (compressed, each at its largest version) ≤ 200 GB?
- [ ] Total asset pack count ≤ 200?
- [ ] Only unused packs archived to reclaim quota? (Archiving removes every version, including the live one, and can't be undone)
- [ ] 80% quota warning email handled by someone on the team?
- [ ] No Apple-hosted asset pack contains macOS executables (excluded)?

### Production

- [ ] Tested on real device, not just simulator?
- [ ] Tested with Background App Refresh disabled in Settings?
- [ ] Tested with Low Power Mode enabled?
- [ ] Tested cold-install path (essential / prefetch downloads visible in install progress)?
- [ ] For adapters (26-era; obsoleted at 27.0): base-model fallback tested on a device running 27?

---

## Quick Reference

### API entry points (managed)

| Need | API |
|------|-----|
| Fetch metadata | `AssetPackManager.shared.assetPack(withID:)` (deprecated 27 → `manifest.assetPack(withID:)`) |
| Ensure available | `AssetPackManager.shared.ensureLocalAvailability(of:)` |
| Stream status | `AssetPackManager.shared.statusUpdates(forAssetPackWithID:)` |
| Read file | `AssetPackManager.shared.contents(at:searchingInAssetPackWithID:options:)` or `.descriptor(for:...)` |
| Force update check | `AssetPackManager.shared.checkForUpdates()` |
| Remove pack | `AssetPackManager.shared.remove(assetPackWithID:)` |
| Localized packs `OS27` | `manifest` `language` tag, `resolvedLanguage`, `reconcilePreferredLanguages()`, `contents(at:asLocalizedFor:options:)`; the extension side of a language change arrives as `BAContentRequest.languageChange` — see `skills/background-assets-ref.md` |

### Tooling

| Task | Command |
|------|---------|
| Generate manifest template | `xcrun ba-package template -o Manifest.json` |
| Package into `.aar` | `xcrun ba-package Manifest.json -o Pack.aar` |
| Convert Steam depot (Xcode 27) | `xcrun ba-package convert --asset-pack-id <id> -l <lang> --on-demand depot.vdf -o Manifest.json` |
| Local HTTPS test server | `xcrun ba-serve --host localhost Pack.aar` |
| Override base URL (macOS test device) | `xcrun ba-serve url-override "https://..."` |

### Errors

| Error | Meaning | Response |
|-------|---------|----------|
| `ManagedBackgroundAssetsError.assetPackNotFound` | Pack ID not on Apple/your server | Verify manifest and pack ID |
| `ManagedBackgroundAssetsError.fileNotFound` | File missing within pack | Verify file selectors in manifest |
| `BAErrorCode.downloadBackgroundActivityProhibited` | Low Power Mode is on or Background App Refresh is off | Prompt user, offer foreground fallback |
| `BAErrorCode.downloadWouldExceedAllowance` | Self-hosted download would exceed the Info.plist allowance that applies before first launch (not storage) | Raise `BADownloadAllowance` / `BAEssentialDownloadAllowance`, or schedule after launch |
| `SystemLanguageModel.Adapter.AssetError.compatibleAdapterNotFound` | No adapter variant matches current base model | Fall back to the base model; no toolkit exists to retrain for 27 |

For full type signatures, all Info.plist keys, and the unmanaged (legacy) `BADownloadManager` surface, see `skills/background-assets-ref.md`.

---

## Resources

**WWDC**: 2025-325, 2026-378

**Docs**: /backgroundassets, /backgroundassets/creating-managed-asset-packs, /backgroundassets/testing-asset-packs-locally, /backgroundassets/downloading-apple-hosted-asset-packs, /help/app-store-connect/reference/app-uploads/apple-hosted-asset-pack-size-limits

**Skills**: skills/background-assets-ref.md, skills/background-processing.md, skills/in-app-purchases.md, axiom-ai (skills/foundation-models-adapters-ref.md)

---

**Platforms**: not watchOS
