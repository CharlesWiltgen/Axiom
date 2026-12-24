
# Code Signing API Reference

Comprehensive CLI and API reference for iOS/macOS code signing: certificate management, provisioning profile inspection, entitlement extraction, Keychain operations, codesign verification, fastlane match, and Xcode build settings.

## Quick Reference

```bash
# Diagnostic flow — run these 3 commands first for any signing issue
security find-identity -v -p codesigning          # List valid signing identities
security cms -D -i path/to/embedded.mobileprovision  # Decode provisioning profile
codesign -d --entitlements - MyApp.app             # Extract entitlements from binary
```

---

## Certificate Reference

### Certificate Types

| Type | Purpose | Validity | Belongs to / limit |
|------|---------|----------|-----------------|
| Apple Development | Debug builds on registered devices | 1 year | An individual |
| Apple Distribution | App Store, TestFlight and Ad Hoc | 1 year | The team; the number is capped, but Apple doesn't document the cap |
| iOS Distribution (legacy) | Same, for Xcode 11 and earlier | 1 year | The team; capped |
| iOS Development (legacy) | Debug builds, for Xcode 11 and earlier | 1 year | An individual |
| Developer ID Application | macOS distribution outside App Store | 5 years | The team; up to 5 |
| Developer ID Installer | macOS package signing | 5 years | The team; up to 5 |
| Apple Push Services | APNs .p12 certificate auth | 1 year | A separate certificate for each app |

### CSR Generation

```bash
# Generate Certificate Signing Request
openssl req -new -newkey rsa:2048 -nodes \
  -keyout CertificateSigningRequest.key \
  -out CertificateSigningRequest.certSigningRequest \
  -subj "/emailAddress=dev@example.com/CN=Developer Name/C=US"
```

Or use Keychain Access: Certificate Assistant → Request a Certificate From a Certificate Authority.

### Certificate Inspection

```bash
# View certificate details (from .cer file)
openssl x509 -in certificate.cer -inform DER -text -noout

# View certificate from .p12
openssl pkcs12 -in certificate.p12 -nokeys -clcerts | openssl x509 -text -noout

# List certificates in Keychain with SHA-1 hashes
security find-identity -v -p codesigning

# Example output:
#   1) ABC123... "Apple Development: dev@example.com (TEAMID)"
#   2) DEF456... "Apple Distribution: Company Name (TEAMID)"
#      2 valid identities found

# Find specific certificate by name (options go before the keychain; a -p after it is ignored)
security find-certificate -c "Apple Distribution" -p login.keychain-db

# Check certificate expiration (pipe PEM output to openssl)
security find-certificate -c "Apple Distribution" -p login.keychain-db | openssl x509 -noout -enddate
```

### Certificate Installation

```bash
# Import .p12 into Keychain (-P passes the .p12 password; leave it out to be prompted)
security import certificate.p12 -k ~/Library/Keychains/login.keychain-db -P "$P12_PASSWORD" -T /usr/bin/codesign

# Import .cer into Keychain
security import certificate.cer -k ~/Library/Keychains/login.keychain-db

# For CI: import into temporary keychain (see CI section below)
```

---

## Provisioning Profile Reference

### Profile Types

| Type | Contains | Use Case |
|------|----------|----------|
| Development | Dev cert + device UDIDs + App ID + entitlements | Debug builds on registered devices |
| Ad Hoc | Distribution cert + device UDIDs + App ID + entitlements | Testing on specific devices without TestFlight |
| App Store | Distribution cert + App ID + entitlements (no device list) | App Store + TestFlight submission |
| Enterprise | Enterprise cert + App ID + entitlements (no device list) | In-house distribution (Enterprise program only) |

### Profile Contents

A provisioning profile (`.mobileprovision`, or `.provisionprofile` on macOS) is a signed plist containing:

```
├── AppIDName           — App ID name
├── ApplicationIdentifierPrefix  — Team ID
├── CreationDate        — When profile was created
├── DeveloperCertificates  — Embedded signing certificates (DER-encoded)
├── Entitlements        — Granted entitlements
│   ├── application-identifier
│   ├── aps-environment (development|production)
│   ├── com.apple.developer.associated-domains
│   ├── keychain-access-groups
│   └── ...
├── ExpirationDate      — When profile expires (typically 1 year; Developer ID 18 years)
├── Name                — Profile name in Apple Developer Portal
├── ProvisionedDevices  — UDIDs (Development/Ad Hoc only)
├── ProvisionsAllDevices — true (Enterprise/Developer ID only)
├── TeamIdentifier      — Team ID array
├── TeamName            — Team display name
├── TimeToLive          — Days from creation to expiration
├── UUID                — Unique profile identifier
└── Version             — Profile version (1)
```

### Decode Provisioning Profile

```bash
# Decode and display full contents
security cms -D -i path/to/embedded.mobileprovision

# Extract specific fields
security cms -D -i embedded.mobileprovision | plutil -extract Entitlements xml1 -o - -

# Check aps-environment (push notifications)
security cms -D -i embedded.mobileprovision | grep -A1 "aps-environment"

# Check expiration
security cms -D -i embedded.mobileprovision | grep -A1 "ExpirationDate"

# List provisioned devices (Development/Ad Hoc only)
security cms -D -i embedded.mobileprovision | grep -A100 "ProvisionedDevices"

# Check team ID
security cms -D -i embedded.mobileprovision | grep -A1 "TeamIdentifier"
```

### Profile Installation Paths

```bash
# Installed profiles since Xcode 16 (Xcode manages these)
#   ~/Library/Developer/Xcode/UserData/Provisioning Profiles/
# Before Xcode 16; Xcode still loads profiles from here
#   ~/Library/MobileDevice/Provisioning Profiles/

# List installed profiles
ls ~/Library/Developer/Xcode/UserData/Provisioning\ Profiles/

# Decode a specific installed profile
security cms -D -i ~/Library/Developer/Xcode/UserData/Provisioning\ Profiles/<UUID>.mobileprovision

# Find profiles embedded in built apps, newest first
# (macOS apps use Contents/embedded.provisionprofile)
find ~/Library/Developer/Xcode/DerivedData -name "embedded.mobileprovision" -print0 2>/dev/null | xargs -0 ls -t | head -5

# Install a profile manually (copy to managed directory)
cp MyProfile.mobileprovision ~/Library/Developer/Xcode/UserData/Provisioning\ Profiles/
```

---

## Entitlements Reference

### Common Entitlements

| Entitlement | Key | Values |
|-------------|-----|--------|
| App ID | `application-identifier` | `TEAMID.com.example.app` |
| Push Notifications | `aps-environment` | `development` / `production` |
| App Groups | `com.apple.security.application-groups` | `["group.com.example.shared"]` |
| Keychain Sharing | `keychain-access-groups` | `["TEAMID.com.example.keychain"]` |
| Associated Domains | `com.apple.developer.associated-domains` | `["applinks:example.com"]` |
| iCloud | `com.apple.developer.icloud-container-identifiers` | Container IDs |
| HealthKit | `com.apple.developer.healthkit` | `true` |
| Apple Pay | `com.apple.developer.in-app-payments` | Merchant IDs |
| Network Extensions | `com.apple.developer.networking.networkextension` | Array of types |
| Siri | `com.apple.developer.siri` | `true` |
| Sign in with Apple | `com.apple.developer.applesignin` | `["Default"]` |

### Entitlement .plist Format

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>aps-environment</key>
    <string>development</string>
    <key>com.apple.security.application-groups</key>
    <array>
        <string>group.com.example.shared</string>
    </array>
    <key>com.apple.developer.associated-domains</key>
    <array>
        <string>applinks:example.com</string>
    </array>
</dict>
</plist>
```

### Extraction and Comparison

```bash
# Extract entitlements from signed app binary
codesign -d --entitlements - /path/to/MyApp.app

# Extract to file (without --xml, codesign writes a readable dump, not a plist)
codesign -d --entitlements entitlements.plist --xml /path/to/MyApp.app

# Compare entitlements between app and provisioning profile
diff <(codesign -d --entitlements - --xml MyApp.app 2>/dev/null | plutil -convert xml1 -o - -) \
     <(security cms -D -i embedded.mobileprovision | plutil -extract Entitlements xml1 -o - -)

# Extract entitlements from .ipa
unzip -o MyApp.ipa -d /tmp/ipa_contents
codesign -d --entitlements - /tmp/ipa_contents/Payload/*.app
```

The profile's entitlements are an allowlist, so differences are normal: it may allow entitlements the app doesn't claim, and use wildcards such as `TEAMID.*`. The problem to look for is an entitlement the app claims that the profile doesn't allow. On macOS, App Sandbox, Hardened Runtime and `get-task-allow` entitlements don't need a profile. An app that claims App Groups also launches without one, but authorize `group.` IDs in the profile anyway, or macOS can ask users to approve access to the group container, or deny it.

---

## CLI Command Reference

### `security` Commands

```bash
# --- Identity & Certificate ---

# List valid code signing identities
security find-identity -v -p codesigning
# -v: valid only, -p codesigning: code signing policy

# Find certificate by common name
security find-certificate -c "Apple Distribution" -p login.keychain-db
# -c: common name substring, -p: output PEM; the keychain comes last, after every option

# Find certificate by SHA-1 hash (the hash line comes before the certificate's attributes)
security find-certificate -Z -a login.keychain-db | grep -A20 "ABC123"

# --- Import/Export ---

# Import .p12 (with password, allow codesign access)
security import certificate.p12 -k login.keychain-db -P "$PASSWORD" -T /usr/bin/codesign -T /usr/bin/security

# Import .cer
security import certificate.cer -k login.keychain-db

# Export every identity in the keychain (certificates + private keys) to .p12
security export -t identities -f pkcs12 -k login.keychain-db -P "$PASSWORD" -o exported.p12

# --- Provisioning Profile Decode ---

# Decode provisioning profile (CMS/PKCS7 signed plist)
security cms -D -i embedded.mobileprovision

# --- Keychain Management ---

# Create temporary keychain (for CI)
security create-keychain -p "$KEYCHAIN_PASSWORD" build.keychain

# Show the default keychain (where new items go). Signing doesn't need it changed:
# codesign finds identities through the search list below
security default-keychain

# Add to search list (required for codesign to find certs). -s replaces the whole list
security list-keychains -d user -s build.keychain login.keychain-db

# Unlock keychain (required in CI before signing)
security unlock-keychain -p "$KEYCHAIN_PASSWORD" build.keychain

# Set keychain lock timeout; make it longer than the build
security set-keychain-settings -lut 21600 build.keychain
# -l: lock on sleep, -u: lock after the timeout, -t: timeout in seconds (no -t means no timeout)

# Allow codesign to access keys without UI prompt (critical for CI)
security set-key-partition-list -S apple-tool:,apple: -s -k "$KEYCHAIN_PASSWORD" build.keychain

# Delete keychain (CI cleanup)
security delete-keychain build.keychain
```

### `codesign` Commands

```bash
# --- Signing ---

# Sign with specific identity
codesign -s "Apple Distribution: Company Name (TEAMID)" MyApp.app
# -s: signing identity (name or SHA-1 hash)

# Sign with entitlements file
codesign -s "Apple Distribution" --entitlements entitlements.plist MyApp.app

# Force re-sign (overwrite existing signature)
# Pass the entitlements again: without them, -f silently drops the app's existing ones
codesign -f -s "Apple Distribution" --entitlements entitlements.plist MyApp.app

# Sign with timestamp (required for notarization)
codesign -s "Developer ID Application" --timestamp MyApp.app

# Don't sign with --deep: deprecated for signing since macOS 13.
# Sign nested code (frameworks, extensions) first, then the app that contains it
codesign -f -s "Apple Distribution" MyApp.app/Frameworks/MyKit.framework
codesign -f -s "Apple Distribution" --entitlements entitlements.plist MyApp.app

# --- Verification ---

# Verify signature is valid
codesign --verify --verbose=4 MyApp.app

# Verify deep (check nested code)
codesign --verify --deep --strict MyApp.app

# Display signing information
codesign -dv MyApp.app
# Shows: Identifier, Format, TeamIdentifier

# Also show the Authority chain (which certificate signed it)
codesign -dvv MyApp.app

# Extract entitlements from signed binary
codesign -d --entitlements - MyApp.app
codesign -d --entitlements - --xml MyApp.app  # XML format
```

### `openssl` Commands

> **Note**: `/usr/bin/openssl` on macOS is LibreSSL, not OpenSSL. If Homebrew's OpenSSL 3 or later fails to read a `.p12` with an "unsupported" RC2-40-CBC error, add `-legacy`, or use `/usr/bin/openssl`. In the other direction, macOS 14 and earlier can't import a `.p12` made by OpenSSL 3 with its default algorithms: `security import` reports "MAC verification failed during PKCS12 import (wrong password?)" even when the password is right. macOS 15 and later import it; for an older build machine, create the file with `-legacy`.

```bash
# --- Certificate Inspection ---

# View .cer details
openssl x509 -in certificate.cer -inform DER -text -noout

# View .pem details
openssl x509 -in certificate.pem -text -noout

# Check certificate expiration
openssl x509 -in certificate.cer -inform DER -noout -enddate

# Extract public key
openssl x509 -in certificate.cer -inform DER -pubkey -noout

# --- PKCS12 (.p12) ---

# Extract certificate from .p12
openssl pkcs12 -in certificate.p12 -nokeys -clcerts -out cert.pem

# Extract private key from .p12
openssl pkcs12 -in certificate.p12 -nocerts -nodes -out key.pem

# Create .p12 from cert + key
openssl pkcs12 -export -in cert.pem -inkey key.pem -out certificate.p12

# Verify .p12 contents
openssl pkcs12 -info -in certificate.p12 -nokeys
```

---

## Xcode Build Settings Reference

| Setting | Key | Values |
|---------|-----|--------|
| Code Signing Style | `CODE_SIGN_STYLE` | `Automatic` / `Manual` |
| Signing Identity | `CODE_SIGN_IDENTITY` | `Apple Development` / `Apple Distribution` / `iPhone Distribution` |
| Development Team | `DEVELOPMENT_TEAM` | Team ID (10-char alphanumeric) |
| Provisioning Profile | `PROVISIONING_PROFILE_SPECIFIER` | Profile name or UUID |
| Provisioning Profile (legacy) | `PROVISIONING_PROFILE` | Profile UUID (deprecated, use SPECIFIER) |
| Other Code Signing Flags | `OTHER_CODE_SIGN_FLAGS` | `--timestamp` / `--options runtime` |
| Code Sign Entitlements | `CODE_SIGN_ENTITLEMENTS` | Path to .entitlements file |
| Enable Hardened Runtime | `ENABLE_HARDENED_RUNTIME` | `YES` / `NO` (macOS) |

### xcodebuild Signing Overrides

A build setting on the command line applies to every target. With app extensions, set `PROVISIONING_PROFILE_SPECIFIER` per target in the project or an `.xcconfig` instead, because each needs its own profile.

```bash
# Automatic signing (in CI, also pass -authenticationKeyPath, -authenticationKeyID
# and -authenticationKeyIssuerID)
xcodebuild -scheme MyApp -configuration Release \
  -allowProvisioningUpdates \
  CODE_SIGN_STYLE=Automatic \
  DEVELOPMENT_TEAM=YOURTEAMID

# Manual signing
xcodebuild -scheme MyApp -configuration Release \
  CODE_SIGN_STYLE=Manual \
  CODE_SIGN_IDENTITY="Apple Distribution: Company Name (TEAMID)" \
  PROVISIONING_PROFILE_SPECIFIER="MyApp App Store Profile"

# Archive for distribution
xcodebuild archive -scheme MyApp \
  -archivePath build/MyApp.xcarchive \
  CODE_SIGN_STYLE=Manual \
  CODE_SIGN_IDENTITY="Apple Distribution" \
  PROVISIONING_PROFILE_SPECIFIER="MyApp App Store"

# Export .ipa from archive
xcodebuild -exportArchive \
  -archivePath build/MyApp.xcarchive \
  -exportOptionsPlist ExportOptions.plist \
  -exportPath build/ipa
```

### ExportOptions.plist

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>method</key>
    <string>app-store-connect</string>
    <key>teamID</key>
    <string>YOURTEAMID</string>
    <key>signingStyle</key>
    <string>manual</string>
    <key>signingCertificate</key>
    <string>Apple Distribution</string>
    <key>provisioningProfiles</key>
    <dict>
        <key>com.example.myapp</key>
        <string>MyApp App Store Profile</string>
    </dict>
    <key>uploadSymbols</key>
    <true/>
</dict>
</plist>
```

Export method values: `app-store-connect`, `release-testing` (Ad Hoc), `debugging` (development), `enterprise`, `developer-id`. The older names `app-store`, `ad-hoc` and `development` are deprecated.

---

## fastlane match Reference

### Setup

```bash
# Initialize match (interactive — choose storage type)
fastlane match init
# Options: git, google_cloud, s3, gitlab_secure_files

# Generate certificates + profiles for all types
fastlane match development
fastlane match appstore
fastlane match adhoc
```

### Matchfile

```ruby
# fastlane/Matchfile
git_url("https://github.com/your-org/certificates.git")
storage_mode("git")

type("appstore")  # Default type

app_identifier(["com.example.app", "com.example.app.widget"])
username("dev@example.com")
team_id("YOURTEAMID")

# For multiple targets with different profiles
# for_lane(:beta) do
#   type("adhoc")
# end
```

### Usage

```bash
# Generate or fetch development certs + profiles
fastlane match development

# Generate or fetch App Store certs + profiles
fastlane match appstore

# CI: read-only mode (never create, only fetch)
fastlane match appstore --readonly

# Renew an expired cert (no portal revocation) and regenerate its profiles; run locally, not in CI
MATCH_RENEW_EXPIRED_CERTS=true MATCH_FORCE=true fastlane match appstore
MATCH_FORCE=true fastlane match adhoc   # same distribution cert: regenerate its profiles too

# Clean slate only: revokes every cert of the type, deletes their profiles,
# and stops Ad Hoc / Enterprise builds working (fastlane docs)
fastlane match nuke distribution  # Also: nuke development, nuke enterprise
fastlane match appstore           # Generate fresh
```

### Environment Variables for CI

```bash
MATCH_GIT_URL="https://github.com/your-org/certificates.git"
MATCH_PASSWORD="encryption_password"       # Encrypts the repo
MATCH_READONLY="true"                      # CI should never create certs
FASTLANE_USER="dev@example.com"
FASTLANE_TEAM_ID="YOURTEAMID"
```

`setup_ci` sets `MATCH_KEYCHAIN_NAME`, `MATCH_KEYCHAIN_PASSWORD` and `MATCH_READONLY` itself. Set `MATCH_KEYCHAIN_NAME` yourself only when you also create that keychain: when it's already set, `setup_ci` skips creating one.

### CI Fastfile Example

```ruby
# fastlane/Fastfile
lane :release do
  setup_ci  # Creates a temporary keychain and points match at it

  match(
    type: "appstore",
    readonly: true  # Critical: never create certs in CI
  )

  build_app(
    scheme: "MyApp",
    export_method: "app-store-connect"
  )

  upload_to_app_store(skip_metadata: true, skip_screenshots: true)
end
```

---

## Keychain Management for CI

### Complete CI Keychain Setup Script

```bash
#!/bin/bash
set -euo pipefail

KEYCHAIN_NAME="ci-build.keychain-db"
KEYCHAIN_PASSWORD="ci-temporary-password"

# 1. Create temporary keychain
security create-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN_NAME"

# 2. Add to search list (MUST include login.keychain-db or it disappears)
security list-keychains -d user -s "$KEYCHAIN_NAME" login.keychain-db

# 3. Unlock keychain
security unlock-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN_NAME"

# 4. Keep keychain from locking during build (6 hours)
security set-keychain-settings -lut 21600 "$KEYCHAIN_NAME"

# 5. Import signing certificate
security import "$P12_PATH" -k "$KEYCHAIN_NAME" -P "$P12_PASSWORD" \
  -T /usr/bin/codesign -T /usr/bin/security

# 6. Allow codesign access without UI prompt (CRITICAL)
# Without this, CI gets errSecInternalComponent
security set-key-partition-list -S apple-tool:,apple: -s \
  -k "$KEYCHAIN_PASSWORD" "$KEYCHAIN_NAME"

echo "Keychain ready for code signing"
```

### CI Keychain Cleanup Script

```bash
#!/bin/bash
# Run in CI post-build (always, even on failure)

KEYCHAIN_NAME="ci-build.keychain-db"

# Delete temporary keychain
security delete-keychain "$KEYCHAIN_NAME" 2>/dev/null || true

# Restore default keychain search list
security list-keychains -d user -s login.keychain-db
```

### GitHub Actions Example

```yaml
- name: Install signing certificate
  env:
    P12_BASE64: ${{ secrets.P12_BASE64 }}
    P12_PASSWORD: ${{ secrets.P12_PASSWORD }}
    KEYCHAIN_PASSWORD: ${{ secrets.KEYCHAIN_PASSWORD }}
    PROVISION_PROFILE_BASE64: ${{ secrets.PROVISION_PROFILE_BASE64 }}
  run: |
    # Decode certificate
    echo "$P12_BASE64" | base64 --decode > certificate.p12

    # Decode provisioning profile
    echo "$PROVISION_PROFILE_BASE64" | base64 --decode > profile.mobileprovision

    # Create and configure keychain
    security create-keychain -p "$KEYCHAIN_PASSWORD" build.keychain
    security list-keychains -d user -s build.keychain login.keychain-db
    security unlock-keychain -p "$KEYCHAIN_PASSWORD" build.keychain
    security set-keychain-settings -lut 21600 build.keychain
    security import certificate.p12 -k build.keychain -P "$P12_PASSWORD" \
      -T /usr/bin/codesign -T /usr/bin/security
    security set-key-partition-list -S apple-tool:,apple: -s \
      -k "$KEYCHAIN_PASSWORD" build.keychain

    # Install provisioning profile
    mkdir -p ~/Library/Developer/Xcode/UserData/Provisioning\ Profiles
    cp profile.mobileprovision ~/Library/Developer/Xcode/UserData/Provisioning\ Profiles/

- name: Cleanup keychain
  if: always()
  run: security delete-keychain build.keychain 2>/dev/null || true
```

### Xcode Cloud

Xcode Cloud manages signing automatically:
- Builds use cloud signing with cloud-managed certificates — no manual cert management needed
- Cloud signing keeps the private key in the cloud and signs through a web service, while `codesign` uses only identities in a local keychain, so don't plan on a custom script signing with the cloud-managed certificate
- Use `ci_post_clone.sh` for other setup, such as installing a tool; custom scripts can't use `sudo`

---

## APNs Authentication: .p8 vs .p12

| Aspect | .p8 (Token-Based) | .p12 (Certificate-Based) |
|--------|-------|-------------|
| Validity | Never expires (revoke to invalidate) | 1 year (must renew annually) |
| Scope | Team-scoped key: every app in the team. Topic-specific key: chosen topics. Both cover one environment, Sandbox or Production (older team keys cover both) | One app, both environments |
| Limit | 2 team-scoped and 200 topic-specific keys per environment | A separate certificate for each app |
| Setup complexity | Lower (one key for all apps) | Higher (per-app certificate) |
| Server implementation | JWT token generation required | TLS client certificate |
| Recommended | Yes: no annual renewal, no per-app certificate | Still supported |

### .p8 Key Usage

```bash
# Generate JWT for APNs (simplified — use a library in production)
# Header: {"alg": "ES256", "kid": "KEY_ID"}
# Payload: {"iss": "TEAM_ID", "iat": TIMESTAMP}
# Sign with .p8 private key

# JWT is valid for 1 hour — cache it and refresh every 20–60 minutes
# (APNs returns an error if you change tokens more often than every 20 minutes)
```

### .p12 Certificate Usage

```bash
# Send push with certificate authentication
curl -v \
  --cert-type P12 --cert apns-cert.p12:password \
  --header "apns-topic: com.example.app" \
  --header "apns-push-type: alert" \
  --data '{"aps":{"alert":"Hello"}}' \
  --http2 https://api.sandbox.push.apple.com/3/device/$TOKEN
# Production: https://api.push.apple.com/3/device/$TOKEN
```

---

## Error Codes Reference

### security Command Errors

| Error | Code | Cause |
|-------|------|-------|
| errSecInternalComponent | -2070 | Keychain locked or `set-key-partition-list` not called |
| errSecItemNotFound | -25300 | Certificate/key not in searched keychains |
| errSecDuplicateItem | -25299 | Certificate already exists in keychain |
| errSecAuthFailed | -25293 | Wrong keychain password |
| errSecPkcs12VerifyFailure | -25264 | Wrong .p12 password, or a .p12 made with modern algorithms on macOS 14 or earlier |
| errSecInteractionNotAllowed | -25308 | Keychain locked, no UI available (CI without unlock) |
| errSecMissingEntitlement | -34018 | App missing required entitlement for keychain access |

### codesign and Xcode Signing Errors

| Error | Cause | Fix |
|-------|-------|-----|
| `No signing certificate "…" found` (Xcode) | No valid identity of that type in keychain | Import cert or check expiration |
| `no identity found` (codesign) | No keychain in the search list has a matching identity | Import cert, or add its keychain to the search list |
| `ambiguous (matches ...)` | Multiple matching identities | Specify full identity name or SHA-1 hash |
| `a sealed resource is missing or invalid` | A file changed after its bundle was signed. Xcode signs embedded frameworks when it copies them, so a later Run Script phase that edits one breaks it, and the build still succeeds. It signs the app after all build phases, but an incremental build can re-run a script without signing the app again: a script that writes a new value into the app each time (a timestamp, a commit hash) passes a clean build and breaks the next one. A scheme post-action or a CI step after the build breaks the app's own seal | The error names the file. Move the change into the framework's own target, or re-sign the framework in that script, then let Xcode sign the app. For a script that writes into the app, have it write its own file and list that file under the phase's Output Files, so Xcode signs again when it changes |
| `invalid signature (code or signature have been modified)` | Binary tampered post-signing | Re-sign or rebuild |

### ITMS (App Store Upload) Errors

Apple publishes no list of these codes. The meanings below come from the messages developers have reported, so read the full text of the message before you act on the code.

| Code | Error | Cause | Fix |
|------|-------|-------|-----|
| ITMS-90035 | Invalid Signature | Wrong certificate type, unsigned nested code, or a file changed after signing | Sign with a valid Apple Distribution cert; find the failing file with `codesign --verify --deep --strict --verbose=4` |
| ITMS-90161 | Invalid Provisioning Profile | Not a distribution profile, or the signing certificate isn't in it | Regenerate an App Store profile in Developer Portal |
| ITMS-90046 | Invalid Code Signing Entitlements | An entitlement, or its value, isn't supported or isn't in the profile | Correct the entitlement, or add the capability in portal and regenerate profile |
| ITMS-90078 | Missing Push Notification Entitlement (warning) | The app or a library it links registers for push, but the signature has no `aps-environment` | Enable Push Notifications capability if the app uses push |
| ITMS-90174 | Missing Provisioning Profile | No `embedded.mobileprovision` in the app | Archive with correct signing settings |
| ITMS-90283 | Invalid Provisioning Profile | Entitlements or signing certificate don't match the profile | Regenerate the profile, then compare entitlements |
| ITMS-90426 | Invalid Swift Support | The `SwiftSupport` folder is missing from the .ipa | Export with Xcode or `xcodebuild -exportArchive`, using a release version of Xcode |

Not signing errors, though uploads fail with them at the same stage: ITMS-90056 (Info.plist has no `CFBundleVersion`), ITMS-90474 (iPad multitasking needs all four orientations), ITMS-90478 (a later version is already closed for new builds), ITMS-90717 (the App Store icon has an alpha channel).

## Resources

**WWDC**: 2021-10204

**Docs**: /security, /bundleresources/entitlements, /xcode/distributing-your-app-for-beta-testing-and-releases, /technotes/tn3125-inside-code-signing-provisioning-profiles, /technotes/tn3161-inside-code-signing-certificates

**Skills**: axiom-security (skills/code-signing.md), axiom-security (skills/code-signing-diag.md)
