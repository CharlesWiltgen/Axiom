
# Code Signing

Certificate management, provisioning profiles, entitlements configuration, CI/CD signing setup, and distribution build preparation for iOS/macOS apps.

## When to Use This Skill

Use when you need to:
- ☑ Set up code signing for a new project or CI/CD pipeline
- ☑ Debug any code signing error (certificate, profile, entitlement, Keychain)
- ☑ Configure signing for App Store, TestFlight, or Ad Hoc distribution
- ☑ Manage certificates and profiles across a team
- ☑ Set up fastlane match for team-wide certificate management
- ☑ Understand automatic vs manual signing tradeoffs
- ☑ Add a new capability that requires entitlement changes
- ☑ Fix CI/CD signing failures (errSecInternalComponent, locked keychain)

## Example Prompts

"How do I set up code signing for my app?"
"My build fails with 'No signing certificate found'"
"How do I set up fastlane match for my team?"
"errSecInternalComponent in GitHub Actions"
"ITMS-90035 when uploading to App Store"
"How do I add push notification entitlements?"
"Multiple certificates match — ambiguous identity"
"Code signing works locally but fails in CI"
"How do I sign for App Store distribution?"
"My provisioning profile expired, what do I do?"

## Red Flags

Signs you're making this harder than it needs to be:

- ❌ Sharing certificates via Slack/email — .p12 files in chat create security risks and version confusion. Use fastlane match or Xcode's automatic signing.
- ❌ Disabling code signing to "fix" a build — An unsigned build can't be installed on a device or uploaded. The error will return.
- ❌ Committing an unencrypted .p12 to git — It holds the private key, which lets anyone sign as your team. Use CI secrets management (GitHub Secrets, environment variables) or match's encrypted storage. A .mobileprovision holds no key, but it lists device UDIDs and changes often; keep it with the certificate.
- ❌ Revoking and regenerating all certificates "to be safe" — Breaks every team member and CI pipeline that uses the old ones.
- ❌ Depending on an identity that only one person has for team/CI builds — When that person leaves or changes Macs, everything breaks.
- ❌ Ignoring "profile doesn't include signing certificate" warnings — This always becomes a build failure. Fix it now.
- ❌ Setting `CODE_SIGN_IDENTITY = ""` to suppress errors — Defers the problem to archive/export where it's harder to debug.
- ❌ Manually managing profiles for automatic-signing projects — Pick one approach. Mixing causes conflicts.

## Mandatory First Steps

Before configuring or debugging any code signing issue:

### 1. List Available Signing Identities

```bash
security find-identity -v -p codesigning
```

This tells you what certificates are installed, valid, and available for signing.

### 2. Decode the Provisioning Profile

```bash
# Find profiles embedded in builds, newest first (macOS apps: Contents/embedded.provisionprofile)
find ~/Library/Developer/Xcode/DerivedData -name "embedded.mobileprovision" -print0 2>/dev/null | xargs -0 ls -t | head -3

# Decode it
security cms -D -i path/to/embedded.mobileprovision
```

Check: expiration, embedded certificates, entitlements, device list.

### 3. Extract Entitlements from the Binary

```bash
codesign -d --entitlements - /path/to/MyApp.app
```

Compare these against the profile's entitlements and your .entitlements file. The profile is an allowlist: it must allow every entitlement the app claims, but it may list more, and use wildcards such as `TEAMID.*`.

### 4. Verify Certificate in Profile

```bash
# Get SHA-1 from keychain
security find-identity -v -p codesigning | grep "Apple Distribution"
# Output: 1) ABCDEF123... "Apple Distribution: Company (TEAMID)"

# Count the certificates in the profile, then get the SHA-1 of each (.0, .1, …)
security cms -D -i embedded.mobileprovision | plutil -extract DeveloperCertificates raw -o - -
security cms -D -i embedded.mobileprovision | plutil -extract DeveloperCertificates.0 raw -o - - \
  | base64 -d | openssl x509 -inform DER -noout -fingerprint -sha1
```

One of the profile's SHA-1 hashes must match the keychain's (`openssl` prints it with colons, `find-identity` without). If none does, the profile was generated with a different certificate than the one in your keychain.

## Automatic vs Manual Signing

```dot
digraph signing_decision {
    "New project or\nsmall team?" [shape=diamond];
    "CI/CD pipeline?" [shape=diamond];
    "Need to choose the cert or\nprofile for each target?" [shape=diamond];
    "Can CI use cloud signing?\n(Xcode Cloud, an Admin API key, or\nan Xcode account with access)" [shape=diamond];

    "Automatic Signing" [shape=box, label="Use Automatic Signing\nXcode manages everything"];
    "Manual + match" [shape=box, label="Use Manual Signing\n+ fastlane match"];
    "Manual Signing" [shape=box, label="Use Manual Signing\nspecify profiles explicitly"];
    "Automatic + overrides" [shape=box, label="Use Automatic Signing\nin Xcode; cloud signing in CI"];

    "CI/CD pipeline?" -> "Can CI use cloud signing?\n(Xcode Cloud, an Admin API key, or\nan Xcode account with access)" [label="yes"];
    "CI/CD pipeline?" -> "New project or\nsmall team?" [label="no"];
    "Can CI use cloud signing?\n(Xcode Cloud, an Admin API key, or\nan Xcode account with access)" -> "Automatic + overrides" [label="yes"];
    "Can CI use cloud signing?\n(Xcode Cloud, an Admin API key, or\nan Xcode account with access)" -> "Manual + match" [label="no"];
    "New project or\nsmall team?" -> "Automatic Signing" [label="yes"];
    "New project or\nsmall team?" -> "Need to choose the cert or\nprofile for each target?" [label="no"];
    "Need to choose the cert or\nprofile for each target?" -> "Manual Signing" [label="yes"];
    "Need to choose the cert or\nprofile for each target?" -> "Automatic Signing" [label="no"];
}
```

### Automatic Signing

**Best for**: Solo developers, small teams, and CI that can use cloud signing.

Xcode manages certificates and provisioning profiles automatically. You just select a team.

```
Xcode → Target → Signing & Capabilities → ✓ Automatically manage signing → Select Team
```

**How it works**:
- Xcode creates/downloads certificates as needed
- Generates provisioning profiles that match your capabilities
- Regenerates profiles when you add/remove capabilities
- Registers devices when you connect them
- Signs for distribution with a cloud-managed certificate when there's no local one, so nobody has to share a private key. Admins and the Account Holder can do this by default for App Store Connect distribution; an App Manager or Developer needs access to cloud-managed distribution certificates in App Store Connect. Cloud-managed Developer ID certificates need a separate permission, even for an Admin

**Limitations**:
- CI needs Xcode Cloud, or `xcodebuild -allowProvisioningUpdates` with an App Store Connect API key (`-authenticationKeyPath`, `-authenticationKeyID`, `-authenticationKeyIssuerID`) or an account signed in to Xcode on the build machine. Pass the same flags to `-exportArchive`, which does the distribution signing
- For distribution, use a team API key with the Admin role: developers report that App Manager and Developer keys fail with "Cloud signing permission error", and a key can't be given the separate access a user can. An Admin key can also manage users, so if CI can't hold one, use manual signing. Don't count on an API key for Developer ID
- You don't choose the profile; Xcode does

### Manual Signing

**Best for**: CI that can't use cloud signing, and apps where you need to choose the certificate and profile for each target.

You explicitly specify which certificate and profile to use.

```
Xcode → Target → Signing & Capabilities → ✗ Automatically manage signing
→ Select Provisioning Profile for each configuration (Debug/Release)
```

**How it works**:
- You create certificates and profiles in Apple Developer Portal
- Download and install profiles manually (or use match)
- Specify exact profile in Xcode or xcodebuild
- Full control over which cert/profile combination is used

**Required build settings**:
```
CODE_SIGN_STYLE = Manual
CODE_SIGN_IDENTITY = Apple Distribution: Company Name (TEAMID)
PROVISIONING_PROFILE_SPECIFIER = MyApp App Store Profile
DEVELOPMENT_TEAM = YOURTEAMID
```

## Certificate Types and Lifecycle

### Certificate Type Selection

| Scenario | Certificate Type | Notes |
|----------|-----------------|-------|
| Debug build on device | Apple Development | Auto-created by Xcode |
| TestFlight / App Store | Apple Distribution | Belongs to the team, not a person; the number per team is capped |
| Ad Hoc distribution | Apple Distribution | Same cert, different profile type |
| macOS outside App Store | Developer ID Application | 5-year validity |

### Certificate Renewal Workflow

Certificates expire after 1 year (5 years for Developer ID). When a cert expires:

1. **Don't revoke the expired cert** — it already can't sign anything, so revoking it fixes nothing. Apps already on the App Store aren't affected by the expiry

If you use fastlane match, do this instead of steps 2–6: run `MATCH_RENEW_EXPIRED_CERTS=true MATCH_FORCE=true fastlane match [type]` on your machine, not in CI (CI runs read-only). `renew_expired_certs` replaces the expired cert in match storage without revoking anything on the portal, and `force` regenerates the profiles with it. Then run `MATCH_FORCE=true fastlane match [type]` for every other profile type on the same cert (`appstore` and `adhoc` share the distribution cert), or those profiles keep the expired one. Developer ID renewal needs the Account Holder's Apple ID login, not an API key. Don't `match nuke` to renew: by default it revokes every certificate of that type and deletes their profiles, and fastlane warns that Ad Hoc and Enterprise builds stop working after a nuke.

Without match:

2. Create a new certificate in Apple Developer Portal
3. Download and install the new certificate
4. Edit ALL provisioning profiles that used the old cert → select the new cert → regenerate
5. Download and install updated profiles
6. Update CI with the new .p12 and profiles

**Team coordination**: Notify the team before replacing a distribution cert. It's shared, so everyone who signs with it needs the new one and the new profiles.

## Provisioning Profile Patterns

### Development Profile

For debug builds on registered devices:

- Contains: Development certificate + registered device UDIDs + App ID + entitlements
- Created: Automatically by Xcode (automatic signing) or manually in portal
- Devices: Must be explicitly registered in portal (100 devices per product family per membership year)

### Ad Hoc Profile

For testing on specific devices without TestFlight:

- Contains: Distribution certificate + registered device UDIDs + App ID + entitlements
- Use case: QA testing, client demos, beta testing without TestFlight
- Limitation: Same 100-device annual limit as Development

### App Store Profile

For TestFlight and App Store submission:

- Contains: Distribution certificate + App ID + entitlements (NO device list)
- No device limit — TestFlight supports up to 10,000 external testers per app
- With manual signing, required for an App Store Connect upload from Xcode Organizer or `xcodebuild -exportArchive`; automatic signing creates it

### Enterprise Profile

For in-house distribution (Apple Developer Enterprise Program only):

- Contains: Enterprise certificate + App ID + entitlements (NO device list)
- Distribute internally without device registration
- Cannot submit to App Store
- For employees only — the program is only for proprietary apps used inside the organization, so never distribute these builds to the public
- When the certificate expires or is revoked, the apps signed with it stop running

## Entitlements Configuration

### Adding a New Capability

1. **Apple Developer Portal**: App IDs → Select your App ID → Capabilities → Enable the capability
2. **Xcode**: Target → Signing & Capabilities → + Capability → Select capability
3. **Regenerate profile**: If using manual signing, edit the provisioning profile to include the new capability, then generate and download

If using automatic signing, Xcode handles steps 1 and 3 automatically.

### Common Capability → Entitlement Mapping

| Capability | Entitlement Key | Profile Requirement |
|-----------|-----------------|---------------------|
| Push Notifications | `aps-environment` (`com.apple.developer.aps-environment` on macOS) | Must be in profile |
| App Groups | `com.apple.security.application-groups` | Must be in profile. macOS launches the app without it, but put `group.` IDs in the profile there too, or macOS can ask users to approve access to the group container, or deny it. Mac-only Team-ID-prefixed groups aren't registered in the portal |
| Associated Domains | `com.apple.developer.associated-domains` | Must be in profile |
| Sign in with Apple | `com.apple.developer.applesignin` | Must be in profile |
| HealthKit | `com.apple.developer.healthkit` | Must be in profile |
| iCloud | `com.apple.developer.icloud-*` | Must be in profile |
| In-App Purchase | Automatic | No profile change needed |
| Background Modes | `UIBackgroundModes` (Info.plist) | No profile change needed |
| Keychain Sharing | `keychain-access-groups` | Must be in profile. Profiles already allow `TEAMID.*`, so an existing one needs no change; a Mac app without a profile needs one |
| Tap to Pay on iPhone | `com.apple.developer.proximity-reader.payment.acceptance` | Apple-managed (not a regular capability); see `axiom-payments/skills/tap-to-pay.md` for the request workflow |

### Multi-Target Entitlements

Each target (app, widget, extension, etc.) needs its own:
- App ID in the Developer Portal
- Provisioning profile
- .entitlements file, if it uses a capability that has an entitlement

All targets must share the same Team ID. App Groups enable data sharing between targets.

```
com.example.app                  → MyApp.entitlements
com.example.app.widget           → Widget/Widget.entitlements
com.example.app.NotificationService → NotificationService/NotificationService.entitlements
```

## CI/CD Signing Setup

### Without fastlane (raw scripts)

See `axiom-security (skills/code-signing-ref.md)` for complete CI keychain scripts. The critical steps:

1. **Create** temporary keychain
2. **Add to search list** (include login.keychain-db: `list-keychains -s` replaces the whole list, and dropping the login keychain hides its credentials). `default-keychain -s` isn't needed: it only changes where new items are saved, and points them at a keychain you're about to delete
3. **Unlock** keychain
4. **Import** .p12 certificate
5. **Set partition list** (prevents errSecInternalComponent)
6. **Install** provisioning profile to `~/Library/Developer/Xcode/UserData/Provisioning Profiles/` (Xcode also still loads the pre-Xcode 16 location, `~/Library/MobileDevice/Provisioning Profiles/`)
7. **Build/archive** with explicit signing settings
8. **Cleanup** — delete temporary keychain (always, even on failure)

### With fastlane match

fastlane match manages certificates and profiles in a shared git repo (or cloud storage), encrypted with a passphrase.

**Initial setup** (run once by a team admin):
```bash
fastlane match init              # Choose storage (git, google_cloud, s3, gitlab_secure_files)
fastlane match development       # Generate dev certs + profiles
fastlane match appstore          # Generate distribution certs + profiles
```

**CI usage** (readonly — never generate in CI):
```ruby
# Fastfile
lane :release do
  setup_ci                        # Creates temporary keychain
  match(type: "appstore", readonly: true)
  build_app(scheme: "MyApp", export_method: "app-store-connect")
end
```

**Key rules**:
- CI must use `readonly: true` — never generate certificates from CI
- Set `MATCH_PASSWORD` as a CI secret (encrypts/decrypts the cert repo)
- Use `setup_ci` to create a temporary keychain (handles all keychain setup)
- List every target's bundle ID in `app_identifier` in Matchfile

### Xcode Cloud

Xcode Cloud handles signing automatically:
- No certificate management needed — it signs with cloud-managed certificates, whose private keys stay in the cloud, so `codesign` in a custom script can't use them
- Configure in Xcode → Product → Xcode Cloud → Manage Workflows
- Use `ci_post_clone.sh` for custom setup, such as installing a tool
- Distribution signing is handled during the "Archive" action

## Anti-Patterns

### Anti-Pattern 1: Sharing .p12 via Chat

**Wrong**:
```
Slack: "Hey, here's the distribution cert 📎 cert.p12, password is Company123"
```

**Right**: Use fastlane match (encrypted git repo), or Xcode's automatic signing with each person signed in to the team with their own Apple Account; Xcode shares cloud-managed certificates across the team.

**Why it matters**: .p12 files shared in chat create security risks (credentials in chat history), version confusion (which cert is current?), and single-point-of-failure (if the sender's cert expires or is revoked). When the shared cert breaks, it breaks for everyone who imported it.

### Anti-Pattern 2: Committing Secrets to Git

**Wrong**:
```
git add certificates/distribution.p12
git add profiles/AppStore.mobileprovision
git commit -m "Add signing files"
```

**Right**: Use CI secrets management:
```bash
# GitHub Actions
echo "$P12_BASE64" | base64 --decode > certificate.p12   # From secrets
echo "$PROFILE_BASE64" | base64 --decode > profile.mobileprovision
```

**Why it matters**: The .p12 contains the private key, which lets anyone who has it and the password sign apps as your team. Even in private repos, git history is permanent. Once committed, the credential is in every clone forever.

**If already committed**: Scrub history with `git filter-repo --path path/to/cert.p12 --invert-paths`, then rotate the compromised certificate (revoke in portal, create new, update CI secrets). Every existing clone still has the old cert — treat it as compromised.

### Anti-Pattern 3: "Fix" Signing by Disabling It

**Wrong**:
```
CODE_SIGN_IDENTITY = ""
CODE_SIGNING_REQUIRED = NO
CODE_SIGNING_ALLOWED = NO
```

**Right**: Diagnose the actual signing error with the mandatory diagnostic steps.

**Why it matters**: With code signing disabled, Simulator builds work and a device build may compile, but it can't be installed on a device, exported for distribution, or uploaded. The problem is deferred to a point where it's harder to debug and closer to a deadline.

### Anti-Pattern 4: Using One Person's Identity for Team/CI

**Wrong**:
```
# CI pipeline uses an identity whose private key only one developer has
security import ~/your-identity.p12 ...
CODE_SIGN_IDENTITY = "Apple Distribution: Company Name (TEAMID)"
```

**Right**: Keep the team's distribution certificate and its private key in fastlane match, or use cloud signing with an Admin App Store Connect API key:
```ruby
match(type: "appstore", readonly: true)
```

**Why it matters**: The distribution certificate belongs to the team, but it's useless without its private key. When the only person who has the key leaves or changes machines, nobody can renew CI or sign a release without making a new certificate and new profiles.

## Pressure Scenarios

### Scenario 1: "Just disable code signing so we can ship today"

**Context**: Build deadline approaching, code signing error blocking the archive.

**Pressure**: "We don't need signing for testing, just disable it and we'll fix it after release."

**Reality**: You can't submit to TestFlight or the App Store without valid code signing. Disabling it now defers a blocking issue to the most time-pressured moment — the actual submission. The diagnostic steps identify which component is wrong.

**Correct action**: Run Steps 1-4 from Mandatory First Steps. Most signing issues are a single expired or mismatched component.

**Push-back template**: "We can't submit to TestFlight or the App Store without valid signing. The diagnostic steps will tell us which component is wrong. Disabling it now means we'll hit the same blocker during submission with even less time."

### Scenario 2: "Use my personal certificate for the team build"

**Context**: CI is broken because the distribution certificate expired. A team member offers their personal cert as a quick fix.

**Pressure**: "I have a working cert, just use mine for now."

**Reality**: An Apple Development certificate can't sign a distribution build at all. A distribution identity that only one person holds creates a single point of failure: when that person is unavailable or leaves, nobody else has the private key, and the team has to replace the certificate anyway. The proper fix (renewing the team cert) avoids that.

**Correct action**: Renew the team's distribution certificate in Apple Developer Portal. Update CI secrets. Regenerate provisioning profiles with the new cert.

**Push-back template**: "Your cert would work short-term, but it makes you a single point of failure for all builds. Renewing the team cert is about the same work, fixes CI, and doesn't create a dependency on one person."

### Scenario 3: "Commit the .p12 to the repo so CI has it"

**Context**: Setting up CI/CD for the first time. Developer wants to commit the certificate to git for convenience.

**Pressure**: "It's a private repo, nobody else can see it."

**Reality**: Git history is permanent. Even in private repos, the .p12 (which contains the private key) lives in every clone, every fork, and every backup forever. If the repo is ever made public, open-sourced, or accessed by a contractor, the signing key is exposed. CI secrets management exists specifically for this.

**Correct action**: Base64-encode the .p12 and store as a CI secret (GitHub Secrets, GitLab CI Variables, etc.). Decode at build time.

**Push-back template**: "Git history is permanent — once committed, the certificate is in every clone forever. CI secrets management (GitHub Secrets) takes the same effort to set up and is designed for exactly this. Let me set it up properly."

## Checklist

Before archiving for distribution:

**Certificates**:
- [ ] Distribution certificate valid (not expired, not revoked)
- [ ] `security find-identity -v -p codesigning` shows the expected identity
- [ ] Certificate matches what provisioning profile expects

**Provisioning Profiles**:
- [ ] Profile not expired
- [ ] Profile type matches distribution method (App Store, Ad Hoc, Enterprise)
- [ ] Profile contains the certificate being used for signing
- [ ] Profile bundle ID matches target's bundle identifier

**Entitlements**:
- [ ] Profile allows every capability enabled in Xcode
- [ ] .entitlements file doesn't contain capabilities not in profile
- [ ] App extensions have their own profiles with correct entitlements
- [ ] App Groups consistent across main app and extensions

**Build Settings**:
- [ ] `CODE_SIGN_STYLE` matches intent (Automatic or Manual)
- [ ] `CODE_SIGN_IDENTITY` correct for build type (Development vs Distribution)
- [ ] `PROVISIONING_PROFILE_SPECIFIER` set for manual signing
- [ ] `DEVELOPMENT_TEAM` set to correct Team ID

**CI/CD** (if applicable):
- [ ] Keychain created, unlocked, and partition list set
- [ ] Certificate imported into CI keychain
- [ ] Profile installed to `~/Library/Developer/Xcode/UserData/Provisioning Profiles/`
- [ ] Cleanup step runs on success and failure (`if: always()`)

## Resources

**WWDC**: 2021-10204

**Docs**: /security, /bundleresources/entitlements, /xcode/distributing-your-app-for-beta-testing-and-releases, /technotes/tn3125-inside-code-signing-provisioning-profiles, /technotes/tn3161-inside-code-signing-certificates

**Skills**: axiom-security (skills/code-signing-ref.md), axiom-security (skills/code-signing-diag.md)
