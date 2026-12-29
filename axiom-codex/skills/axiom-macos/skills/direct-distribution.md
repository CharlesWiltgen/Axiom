# macOS Direct Distribution

## When to Use This Skill

Use when:
- Distributing a macOS app outside the Mac App Store via Developer ID
- Setting up code signing for direct distribution (not App Store)
- Notarizing software with `notarytool`
- Troubleshooting Gatekeeper blocks, notarization failures, or code signing errors
- Adding auto-updates to a directly distributed app (Sparkle)
- Packaging apps as DMG, zip, or installer package
- Migrating from deprecated `altool` to `notarytool`

#### Related Skills
- Use `skills/sandbox-and-file-access.md` for App Sandbox entitlements, file access, container architecture
- Use `axiom-security` for Keychain, encryption, passkeys, certificate management
- Use `axiom-shipping` for App Store submission, rejections, privacy manifests

## Red Flags — Anti-Patterns to Prevent

If you are doing ANY of these, STOP and follow the guidance in this skill.

### Using altool for notarization

```bash
# ❌ REJECTED — altool is no longer accepted as of November 1, 2023
xcrun altool --notarize-app --file MyApp.zip ...
```
**Why this fails**: Apple's notary service no longer accepts submissions from `altool`. You must use `notarytool` or the Notary REST API. See TN3147.

### Signing in the wrong order

```bash
# ❌ WRONG — signing the app before its embedded frameworks
codesign -s "Developer ID Application" MyApp.app
codesign -s "Developer ID Application" MyApp.app/Contents/Frameworks/Sparkle.framework
```
**Why this fails**: Signing the outer bundle first, then signing an inner framework, invalidates the outer signature. macOS validates nested signatures as part of the parent. Always sign inside-out.

### Using --deep for code signing

```bash
# ❌ WRONG — applies identical options to all nested code
codesign --deep -s "Developer ID Application" -o runtime MyApp.app
```
**Why this fails**: `--deep` applies the same entitlements, options, and identity to every nested component. Different components often need different entitlements (e.g., XPC services vs main app) or no entitlements at all (frameworks). Quinn "The Eskimo!" calls this "--deep Considered Harmful."

### Skipping Hardened Runtime

```bash
# ❌ WRONG — notarization will reject this
codesign -s "Developer ID Application" --timestamp MyApp.app
```
**Why this fails**: Hardened Runtime (`-o runtime`) is mandatory for notarization. Without it, Apple's notary service rejects the submission.

### Not stapling the notarization ticket

**Why this fails**: Without stapling, Gatekeeper must contact Apple's servers to verify notarization. If the user is offline, Gatekeeper might block the app. Stapling embeds the ticket directly in the distribution file.

### Leaving get-task-allow in distribution builds

**Why this fails**: The `com.apple.security.get-task-allow` entitlement allows debugger attachment. Notarization rejects code with this entitlement because an attacker could inject code at runtime. Remove it from distribution entitlements.

---

## Distribution Checklist

This is the end-to-end workflow from signed code to delivered product. Complete every step in order.

### Phase 1: Prepare

- [ ] Verify Developer ID identity is available:
  ```bash
  security find-identity -p codesigning -v
  # Look for "Developer ID Application: <Name> (<TeamID>)"
  ```
- [ ] Create distribution entitlements file (remove `com.apple.security.get-task-allow`, set `com.apple.developer.aps-environment`, the macOS push key, to "production" if using push; other platforms use `aps-environment`)
- [ ] Verify entitlements file is ASCII XML with LF line endings, no BOM:
  ```bash
  plutil -convert xml1 MyApp.entitlements
  ```
- [ ] Enable Hardened Runtime in Xcode (Signing & Capabilities) or plan to pass `-o runtime` to `codesign`
- [ ] Add only the Hardened Runtime exceptions your app actually needs

### Phase 2: Sign (Inside-Out)

- [ ] Sign embedded frameworks first:
  ```bash
  codesign -f -s "Developer ID Application: <Name> (<TeamID>)" \
    --timestamp -o runtime \
    MyApp.app/Contents/Frameworks/SomeFramework.framework
  ```
- [ ] Sign helpers, XPC services, and extensions, each with its own entitlements file:
  ```bash
  codesign -f -s "Developer ID Application: <Name> (<TeamID>)" \
    --timestamp -o runtime \
    --entitlements Helper.entitlements \
    MyApp.app/Contents/XPCServices/Helper.xpc
  ```
  Omit `--entitlements` only when the component has none: re-signing without it drops the entitlements in the old signature, including App Sandbox and keychain access groups.
- [ ] Sign the main app last, with entitlements:
  ```bash
  codesign -f -s "Developer ID Application: <Name> (<TeamID>)" \
    --timestamp -o runtime \
    --entitlements MyApp.entitlements \
    MyApp.app
  ```
- [ ] Verify the signature:
  ```bash
  codesign -v -vvv --strict --deep MyApp.app
  ```

### Phase 3: Package

- [ ] Choose a container format (see Packaging section below)
- [ ] For DMG: create, copy app, sign the DMG:
  ```bash
  hdiutil create -volname "MyApp" -srcfolder MyApp.app -ov -format UDZO MyApp.dmg
  codesign -s "Developer ID Application: <Name> (<TeamID>)" --timestamp MyApp.dmg
  ```
- [ ] For zip: use `ditto` (preserves symlinks and resource forks):
  ```bash
  ditto -c -k --sequesterRsrc --keepParent MyApp.app MyApp.zip
  ```
- [ ] For pkg: build and sign:
  ```bash
  productbuild --component MyApp.app /Applications MyApp-unsigned.pkg
  productsign --sign "Developer ID Installer: <Name> (<TeamID>)" \
    MyApp-unsigned.pkg MyApp.pkg
  ```

### Phase 4: Notarize

- [ ] Confirm the release team's existing Keychain profile. `AC_PASSWORD` below is an example profile name. If none is configured, see **notarytool Commands**.
- [ ] Submission uploads the artifact to Apple. Confirm the team, file and authorization to submit before proceeding:
  ```bash
  xcrun notarytool submit MyApp.dmg \
    --keychain-profile "AC_PASSWORD" \
    --wait
  ```
- [ ] Check the log even on success (warnings matter):
  ```bash
  xcrun notarytool log <submission-id> \
    --keychain-profile "AC_PASSWORD"
  ```

### Phase 5: Staple and Deliver

- [ ] Staple the notarization ticket:
  ```bash
  xcrun stapler staple MyApp.dmg
  ```
- [ ] Verify stapling:
  ```bash
  xcrun stapler validate MyApp.dmg
  ```
- [ ] Test on a clean Mac or VM (see Troubleshooting section)
- [ ] Publish only after the release owner confirms the artifact, destination and release channel.

---

## Code Signing

### Signing Order

Sign inside-out. The outer signature includes hashes of inner signatures, so signing inner components after the outer signature invalidates it.

| Order | Component | Example |
|-------|-----------|---------|
| 1 | Dylibs | `Contents/Frameworks/*.dylib` |
| 2 | Frameworks | `Contents/Frameworks/*.framework` |
| 3 | XPC services | `Contents/XPCServices/*.xpc` |
| 4 | Helpers/tools | `Contents/MacOS/helper-tool` |
| 5 | App extensions | `Contents/PlugIns/*.appex` |
| 6 | Main app | `MyApp.app` |

### Essential codesign Flags

| Flag | Purpose | When Required |
|------|---------|---------------|
| `-s "Developer ID Application: ..."` | Signing identity | Always |
| `-f` | Force re-sign | When re-signing previously signed code |
| `--timestamp` | Secure timestamp from Apple | Developer ID (notarization requires it) |
| `-o runtime` | Enable Hardened Runtime | Developer ID (notarization requires it) |
| `--entitlements path` | Apply entitlements | Each main executable that needs them (app, extension, XPC service, tool), never libraries |
| `-i com.example.tool` | Set identifier | Non-bundled executables only |

### Never Use

- **`--deep`** — Applies identical options to all nested code. Different components need different entitlements.
- **`sudo codesign`** — codesign depends on user account information. Running as root breaks identity lookup.

### Verify a Signature

```bash
# Full verification with strict checks
codesign -v -vvv --strict --deep MyApp.app

# Display signing details
codesign -d -vvv MyApp.app

# Check designated requirement
codesign --display -r - MyApp.app
```

---

## Hardened Runtime

Hardened Runtime protects against code injection, DLL hijacking, and memory tampering. It works alongside System Integrity Protection. Required for notarization.

Most apps work without any exceptions. Add exceptions only when your app genuinely needs them.

### Runtime Exceptions

| Exception | Entitlement | Use Case |
|-----------|------------|----------|
| JIT compilation | `com.apple.security.cs.allow-jit` | JavaScript engines, regex engines |
| Unsigned executable memory | `com.apple.security.cs.allow-unsigned-executable-memory` | Legacy code, avoid if possible |
| DYLD environment variables | `com.apple.security.cs.allow-dyld-environment-variables` | Plugin hosts, debugging tools |
| Disable library validation | `com.apple.security.cs.disable-library-validation` | Loading third-party frameworks/plugins |
| Disable executable memory protection | `com.apple.security.cs.disable-executable-page-protection` | Extremely rare, removes core protections |
| Debugging tool | `com.apple.security.cs.debugger` | Instruments-like tools |

### Resource Access Entitlements

| Resource | Entitlement |
|----------|------------|
| Camera | `com.apple.security.device.camera` |
| Microphone | `com.apple.security.device.audio-input` |
| Location | `com.apple.security.personal-information.location` |
| Contacts | `com.apple.security.personal-information.addressbook` |
| Calendar | `com.apple.security.personal-information.calendars` |
| Photos | `com.apple.security.personal-information.photos-library` |
| Apple Events | `com.apple.security.automation.apple-events` |

Even with entitlements, the user still sees a permission prompt at runtime.

---

## Notarization

### notarytool Commands

For a new profile, the release owner can use `notarytool store-credentials` on the signing Mac. This writes a persistent Keychain entry. With an Apple ID and team ID, omit the password option and enter the app-specific password at the secure prompt. For an App Store Connect API key, follow the team's key handling procedure. Do not create or replace a profile during troubleshooting. Keep secrets out of chat, command arguments and logs.

The following examples assume an approved profile. For an existing submission, use its ID to check status and logs without uploading the artifact again.

```bash
# Submit and wait (blocks until complete)
xcrun notarytool submit MyApp.dmg --keychain-profile "AC_PASSWORD" --wait

# Submit without waiting (returns submission ID)
xcrun notarytool submit MyApp.dmg --keychain-profile "AC_PASSWORD"

# Check status of a submission
xcrun notarytool info <submission-id> --keychain-profile "AC_PASSWORD"

# Retrieve the notary log (always check, even on success)
xcrun notarytool log <submission-id> --keychain-profile "AC_PASSWORD"

# View submission history
xcrun notarytool history --keychain-profile "AC_PASSWORD"
```

### Accepted Upload Formats

| Format | Staple-able | Notes |
|--------|-------------|-------|
| `.dmg` (UDIF) | Yes | Sign it too; Apple recommends signing every container that supports it |
| `.pkg` (flat) | Yes | Must be signed installer package |
| `.zip` | No | Cannot staple; staple contents before zipping |

### Common Notarization Failures

| Error | Cause | Fix |
|-------|-------|-----|
| "The signature does not include a secure timestamp" | Missing `--timestamp` | Re-sign with `--timestamp` flag |
| "The executable does not have the hardened runtime enabled" | Missing `-o runtime` | Re-sign with `-o runtime` flag |
| "The signature of the binary is invalid" | Signed in wrong order or modified after signing | Re-sign inside-out, don't modify after |
| "The binary uses an SDK older than the 10.9 SDK" | Linked against ancient SDK | Rebuild with a current SDK |
| "The executable requests the com.apple.security.get-task-allow entitlement" | Debug entitlement in distribution build | Remove from distribution entitlements file |

### Stapling

```bash
# Staple to DMG or pkg
xcrun stapler staple MyApp.dmg

# Staple to app bundle (before zipping)
xcrun stapler staple MyApp.app

# Validate stapling
xcrun stapler validate MyApp.dmg
```

For zip distribution: staple the `.app` first, then create the zip with `ditto`.

### Stapler Troubleshooting

Skip Apple's `killall trustd` / `/Library/Keychains/crls/valid.sqlite3` workaround: it applies only to error -68 on macOS 10.13. See the `stapler` man page for exit codes.

If stapling fails with error 65, run `xcrun stapler staple -v <item>` and read which of two common problems it reports (Apple DTS, "Resolving Error 65 When Stapling"):

- **No ticket for this file** (`Record not found`, `Could not find base64 encoded ticket`): the file isn't the one that was notarized. In `xcrun notarytool log <submission-id>`, `status` must be `Accepted`, `sha256` must match `shasum -a 256` of the file being stapled, and the item's `CDHash` from `codesign -d -vvv <item>` must appear in `ticketContents`. Re-signing or rebuilding after notarization changes the hash: staple exactly what you submitted, or notarize again.
- **Ticket found but not valid** (`Could not validate ticket`): usually this Mac has custom trust settings on an Apple certificate, even "Always Trust". `security dump-trust-settings` and `security dump-trust-settings -d` list them; in Keychain Access, set the Apple root and intermediate certificates back to "Use System Defaults".

---

## Packaging

### DMG (Recommended for User-Facing Distribution)

Best for: drag-to-install experience, can include `/Applications` symlink, supports custom backgrounds, staple-able.

```bash
# Create compressed DMG
hdiutil create -volname "MyApp" -srcfolder MyApp.app -ov -format UDZO MyApp.dmg

# Sign the DMG itself
codesign -s "Developer ID Application: <Name> (<TeamID>)" --timestamp MyApp.dmg
```

### Zip (Simplest, No Stapling)

Best for: Sparkle updates, automated distribution, CI artifacts.

```bash
# MUST use ditto to preserve symlinks and resource forks
ditto -c -k --sequesterRsrc --keepParent MyApp.app MyApp.zip
```

Zip files cannot be stapled. Staple the `.app` before creating the zip. Gatekeeper still verifies notarization online for non-stapled archives.

### Installer Package (System-Level Installation)

Best for: installing daemons, launch agents, privileged helpers, multi-component products.

```bash
# Build the package
productbuild --component MyApp.app /Applications MyApp-unsigned.pkg

# Sign with Developer ID Installer identity (not Application)
productsign --sign "Developer ID Installer: <Name> (<TeamID>)" \
  MyApp-unsigned.pkg MyApp.pkg
```

---

## Auto-Updates with Sparkle

Sparkle is the standard auto-update framework for directly distributed macOS apps. MIT-licensed, supports EdDSA signatures, sandboxing, and silent background updates.

### Setup

1. Add Sparkle via SPM:
   - File > Add Package Dependencies > `https://github.com/sparkle-project/Sparkle`

2. For a released app, match `SUPublicEDKey` to the existing signing identity. If it's missing or different, stop and consult the release owner. For first-time setup only, the release owner can use `generate_keys` from the verified Sparkle distribution. It stores the private key in the login Keychain. Copy only the public key into `Info.plist` as `SUPublicEDKey`.

3. Add `SUFeedURL` to `Info.plist`:
   ```xml
   <key>SUFeedURL</key>
   <string>https://example.com/appcast.xml</string>
   ```

4. For sandboxed apps, add to `Info.plist`:
   ```xml
   <key>SUEnableInstallerLauncherService</key>
   <true/>
   ```
   And add the XPC temporary exception to your `.entitlements`:
   ```xml
   <key>com.apple.security.temporary-exception.mach-lookup.global-name</key>
   <array>
       <string>$(PRODUCT_BUNDLE_IDENTIFIER)-spks</string>
       <string>$(PRODUCT_BUNDLE_IDENTIFIER)-spki</string>
   </array>
   ```

### SwiftUI Integration

```swift
import Sparkle
import SwiftUI

@MainActor  // Sparkle's updater types are main-actor isolated
final class CheckForUpdatesViewModel: ObservableObject {
    @Published var canCheckForUpdates = false

    private let controller = SPUStandardUpdaterController(
        startingUpdater: true,
        updaterDelegate: nil,
        userDriverDelegate: nil
    )

    init() {
        controller.updater.publisher(for: \.canCheckForUpdates)
            .assign(to: &$canCheckForUpdates)
    }

    func checkForUpdates() {
        controller.updater.checkForUpdates()
    }
}

struct CheckForUpdatesView: View {
    @ObservedObject var viewModel: CheckForUpdatesViewModel

    var body: some View {
        Button("Check for Updates...") {
            viewModel.checkForUpdates()
        }
        .disabled(!viewModel.canCheckForUpdates)
    }
}
```

Add to your `App`:

```swift
@main
struct MyApp: App {
    @StateObject private var updaterViewModel = CheckForUpdatesViewModel()

    var body: some Scene {
        WindowGroup { ContentView() }
            .commands {
                CommandGroup(after: .appInfo) {
                    CheckForUpdatesView(viewModel: updaterViewModel)
                }
            }
    }
}
```

### Publishing an Update

1. Archive and export with Developer ID distribution
2. Create the archive:
   ```bash
   ditto -c -k --sequesterRsrc --keepParent MyApp.app MyApp.zip
   ```
3. With release signing authorized, use the verified Sparkle distribution's `generate_appcast` on a staging copy of the updates folder. It needs Keychain access to sign the updates. Review the generated versions, URLs and signatures before publishing.
4. Confirm the release owner's approval for the target channel and feed. Upload the archive and any delta files first. Verify their availability before publishing `appcast.xml` last.

### Key Info.plist Settings

| Key | Default | Purpose |
|-----|---------|---------|
| `SUFeedURL` | (required) | Appcast URL |
| `SUPublicEDKey` | (required) | EdDSA public key for signature verification |
| `SUEnableAutomaticChecks` | Prompt user | Set `YES` to skip the permission prompt |
| `SUAutomaticallyUpdate` | `NO` | Silent background updates |
| `SUScheduledCheckInterval` | 86400 (1 day) | Minimum: 3600 (1 hour) |

### Signing Sparkle in Manual Builds

If you re-sign Sparkle manually (not using Xcode's Archive/Export), sign inside-out:

```bash
codesign -f -s "$IDENTITY" --timestamp -o runtime \
  Sparkle.framework/Versions/B/XPCServices/Installer.xpc
codesign -f -s "$IDENTITY" --timestamp -o runtime --preserve-metadata=entitlements \
  Sparkle.framework/Versions/B/XPCServices/Downloader.xpc
codesign -f -s "$IDENTITY" --timestamp -o runtime \
  Sparkle.framework/Versions/B/Autoupdate
codesign -f -s "$IDENTITY" --timestamp -o runtime \
  Sparkle.framework/Versions/B/Updater.app
codesign -f -s "$IDENTITY" --timestamp -o runtime \
  Sparkle.framework
```

Do NOT use `--deep` on Sparkle. Its XPC services have different signing requirements.

---

## Troubleshooting

### Gatekeeper Blocks

Keep quarantine intact. Reproduce the problem with the actual distributed artifact on a clean test Mac or VM. On macOS 14 or later, check the downloaded disk image and the app inside it. Substitute their actual paths.

```bash
xattr -p com.apple.quarantine MyApp.dmg
codesign --verify --deep --strict --verbose=2 MyApp.app
syspolicy_check distribution MyApp.app
```

If quarantine is missing, repeat the download through Safari. Compare the signed app with the notary log and inspect any reported policy or signature failure before rebuilding.

### Dangling Load Command Paths

BY FAR the most common Gatekeeper failure. A Mach-O binary has a load command, usually an `LC_RPATH` entry, whose path does not exist at runtime.

Check every Mach-O image in the bundle, nested frameworks and dylibs included:

```bash
# Run-path entries (otool -L does not show these)
otool -l MyApp.app/Contents/MacOS/MyApp | grep -B 1 -A 2 LC_RPATH

# Library references: look for /usr/local/lib/... or build-directory paths
otool -L MyApp.app/Contents/MacOS/MyApp
```

Remove the bad entries in the build settings, or with `install_name_tool`, then re-sign.

### Unicode Normalization in Zip Archives

The Finder's Archive Utility can convert precomposed Unicode filenames to decomposed form, breaking code signatures. Stick to ASCII when naming files in your bundle. Use `ditto` instead of Finder compression.

### cdhash Matching for Notarization Issues

When Gatekeeper logs show `ticket not available: 2/2/<cdhash>`:

1. Get your app's cdhash:
   ```bash
   codesign -d -vvv MyApp.app
   # Look for "CDHash=" line
   ```
2. Compare with the cdhash in the notary log
3. If they differ, you are testing a different binary than you notarized

### System Log Diagnostics

```bash
# Stream trusted execution logs
log stream --predicate "sender == 'AppleMobileFileIntegrity' or \
  sender == 'AppleSystemPolicy' or process == 'amfid' or \
  process == 'taskgated-helper' or process == 'syspolicyd'"
```

Search keywords: `gk`, `xprotect`, `syspolicy`, `amfi`, `cmd`

### Testing a Notarized Product

Always test from a clean download, not from your build directory. The build directory does not have the quarantine attribute that triggers Gatekeeper.

1. Use the release team's approved staging or distribution URL
2. Download through Safari on a test Mac
3. Verify the quarantine attribute exists:
   ```bash
   xattr -l MyApp.dmg
   # Should show com.apple.quarantine
   ```
4. Open normally (double-click in Finder)

---

## Resources

**WWDC**: 2018-702, 2019-703, 2021-10261, 2022-10109, 2023-10266

**Docs**: /security/notarizing-macos-software-before-distribution, /xcode/creating-distribution-signed-code-for-the-mac, /xcode/packaging-mac-software-for-distribution, /security/hardened-runtime, /technotes/tn3147-migrating-to-the-latest-notarization-tool

**Forum Posts** (Quinn "The Eskimo!"): Resolving Trusted Execution Problems, Resolving Gatekeeper Problems, The Care and Feeding of Developer ID, --deep Considered Harmful, Testing a Notarised Product, The Pros and Cons of Stapling, Resolving Error 65 When Stapling

**Skills**: skills/sandbox-and-file-access.md, axiom-security, axiom-shipping
