
# Code Signing Diagnostics

Systematic troubleshooting for code signing failures: missing certificates, provisioning profile mismatches, Keychain issues in CI, entitlement conflicts, and App Store upload rejections.

## Overview

**Core Principle**: When code signing fails, the problem is usually one of these:
1. **Certificate issues** (expired, missing, wrong type, revoked)
2. **Provisioning profile issues** (expired, missing cert, wrong App ID, missing capability)
3. **Entitlement mismatches** (capability in Xcode but not in profile)
4. **Keychain issues** (locked in CI, errSecInternalComponent, partition list)
5. **Archive/export issues** (wrong export method, wrong cert type for distribution)
6. **Ambiguous identity** (multiple matching certificates)

**Always verify certificate + profile + entitlements BEFORE rewriting build settings or regenerating everything.**

## Red Flags

Symptoms that indicate code signing–specific issues:

| Symptom | Likely Cause |
|---------|--------------|
| "No signing certificate found" | Certificate expired, revoked, or not in keychain |
| "Provisioning profile doesn't include signing certificate" | Profile generated with different cert than the one in keychain |
| ITMS-90035 Invalid Signature | Signed with Development cert instead of Distribution, unsigned nested code, or files changed after signing |
| ITMS-90161 Invalid Provisioning Profile | Not a distribution profile, or the signing certificate isn't in it |
| errSecInternalComponent in CI | Keychain locked or `set-key-partition-list` not called |
| "ambiguous (matches … and …)" | Several identities match the name given to codesign, such as a renewed cert and the one it replaces |
| Profile "doesn't include the … entitlement" or "doesn't support the … capability" | Capability added in Xcode but profile not regenerated |
| "codesign wants to access key" dialog | Keychain access not granted to codesign |
| Build works locally, fails in CI | Missing keychain setup steps (create, unlock, partition list) |
| "Profile doesn't match bundle ID" or "has app ID …, which does not match the bundle ID" | Bundle identifier mismatch between Xcode target and profile |
| Export fails after successful archive | ExportOptions.plist specifies wrong method or profile |
| App extension signing fails | Extension needs its own profile with matching team and prefix |

## Anti-Rationalization

| Rationalization | Why It Fails | Time Cost |
|----------------|--------------|-----------|
| "Certificate was fine yesterday" | Certificates expire and get revoked. Changing an App ID or certificate in the portal marks the profiles that use it Invalid. Always re-verify. | 30-60 min debugging build settings when cert expired overnight |
| "Let me regenerate everything" | Starting over means revoking the old certificates, breaking other team members and CI. Diagnose first. | 2-4 hours + broken teammates + CI pipeline down |
| "I'll reset my keychain" | Destroys ALL stored credentials (SSH keys, saved passwords, other certs). Diagnose the specific cert. | 1-2 hours restoring all credentials |
| "Just disable code signing for now" | An unsigned build can't be installed on a device or uploaded. You'll hit the same issue later with less time. | Wasted time plus the original problem remains |
| "It's an Xcode bug, let me reinstall" | Code signing is configuration, not an Xcode bug. Reinstalling doesn't change your certificates or profiles. | 2-4 hours reinstalling Xcode while the config stays broken |
| "I'll use the wildcard profile" | A wildcard App ID can't enable capabilities that need an explicit App ID, such as push. Those apps need a profile for their own App ID. | 30+ min discovering missing capabilities |
| "CI worked before, nothing changed on our side" | Certificates and most provisioning profiles expire after about a year, someone else on the team may have revoked the cert, and CI runner images change under you. | Hours of "but we didn't change anything" while the cert is expired |
| "Let me check the code first" | Code signing errors don't come from your Swift code. They come from configuration — certificates, profiles, entitlements, keychains, or a build phase that changes the bundle after signing. | Hours debugging working code while the profile is expired |
| "Set build.keychain as default" | codesign finds identities through the search list, not the default keychain. `security default-keychain -s build.keychain` only sends new items to a keychain you're about to delete. Use `list-keychains -d user -s build.keychain login.keychain-db`, and keep the login keychain in it: `-s` replaces the whole list, so leaving it out hides saved passwords and other credentials. | 30+ min restoring the default keychain or search list |

## Mandatory First Steps

Before changing build settings or regenerating certificates, run these diagnostics:

### Step 1: Check Signing Identities

```bash
security find-identity -v -p codesigning
```

**Expected output**:
- At least one valid identity with "Apple Development" or "Apple Distribution"
- Each shows SHA-1 hash + name + Team ID

**Problems**:
- 0 valid identities → No certificates installed or all expired
- Only "Apple Development" but trying to archive → Need Distribution certificate
- Multiple entries with same name → Ambiguous identity (see Tree 5)

### Step 2: Decode Provisioning Profile

```bash
# Find profiles embedded in builds, newest first (macOS apps: Contents/embedded.provisionprofile)
find ~/Library/Developer/Xcode/DerivedData -name "embedded.mobileprovision" -print0 2>/dev/null | xargs -0 ls -t | head -3

# Decode it
security cms -D -i path/to/embedded.mobileprovision
```

**Check these fields**:
- `ExpirationDate` → Not expired?
- `DeveloperCertificates` → Contains your current certificate?
- `Entitlements` → Contains all capabilities your app uses?
- `ProvisionedDevices` → Contains your test device UDID? (Development/Ad Hoc only)
- `Name` → Matches what Xcode is configured to use?

### Step 3: Extract and Compare Entitlements

```bash
# What entitlements does the built app have?
codesign -d --entitlements - /path/to/MyApp.app

# What entitlements does the profile grant?
security cms -D -i embedded.mobileprovision | plutil -extract Entitlements xml1 -o - -

# What entitlements does Xcode's .entitlements file declare?
cat MyApp/MyApp.entitlements
```

**The profile must allow every entitlement the app claims.** The profile is an allowlist, so it may list more than the app uses, and use wildcards such as `TEAMID.*`. An entitlement in your .entitlements file that the profile doesn't allow → signing failure. On macOS, App Sandbox, Hardened Runtime and `get-task-allow` entitlements don't need a profile. An app that claims App Groups also launches without one, but authorize `group.` IDs in the profile anyway: otherwise macOS can ask users to approve access to the group container, or deny it, unless the app came from the Mac App Store or TestFlight. Don't rule out the profile because no prompt appeared: macOS 27 denies access to other teams' group containers without asking. An app group claim the profile doesn't authorize also stops the data protection keychain from honoring the app's entitlements.

### Step 4: Verify Certificate in Profile

```bash
# Get certificate SHA-1 from keychain
security find-identity -v -p codesigning | grep "Apple Distribution"
# Output: 1) ABCDEF123... "Apple Distribution: Company (TEAMID)"

# Count the certificates in the profile, then get the SHA-1 of each (.0, .1, …)
security cms -D -i embedded.mobileprovision | plutil -extract DeveloperCertificates raw -o - -
security cms -D -i embedded.mobileprovision | plutil -extract DeveloperCertificates.0 raw -o - - \
  | base64 -d | openssl x509 -inform DER -noout -fingerprint -sha1
```

One SHA-1 from the profile must match the SHA-1 from `find-identity` (`openssl` prints it with colons).

## Decision Trees

### Tree 1: "No signing certificate found"

```dot
digraph tree1 {
    "No signing certificate?" [shape=diamond];
    "Run find-identity" [shape=box, label="security find-identity -v -p codesigning"];
    "0 identities?" [shape=diamond];
    "Has identities but wrong type?" [shape=diamond];
    "Certificate expired?" [shape=diamond];

    "Import certificate" [shape=box, label="Import .p12 into keychain\nsecurity import cert.p12 -k login.keychain-db -P pass -T /usr/bin/codesign"];
    "Download from portal" [shape=box, label="Get a .p12 from whoever has the private key,\nor create a new certificate in\nXcode > Settings > Accounts > Manage Certificates\n(a .cer from the portal has no private key)"];
    "Use correct cert type" [shape=box, label="Archive needs Apple Distribution\nDebug needs Apple Development\nCheck CODE_SIGN_IDENTITY"];
    "Renew certificate" [shape=box, label="Create new cert (no need to revoke the expired one)\nUpdate profiles to use new cert\n(match users: see code-signing, Certificate Renewal)"];
    "CI keychain issue" [shape=box, label="In CI: create keychain, import cert,\nunlock, set-key-partition-list\n(see code-signing-ref CI section)"];

    "No signing certificate?" -> "Run find-identity";
    "Run find-identity" -> "0 identities?" [label="check output"];
    "0 identities?" -> "Import certificate" [label="yes, no certs at all"];
    "0 identities?" -> "Has identities but wrong type?" [label="no, has some"];
    "Has identities but wrong type?" -> "Use correct cert type" [label="yes, dev only but need dist"];
    "Has identities but wrong type?" -> "Certificate expired?" [label="no, correct type exists"];
    "Certificate expired?" -> "Renew certificate" [label="yes"];
    "Certificate expired?" -> "CI keychain issue" [label="no, cert valid but CI fails"];
    "Import certificate" -> "Download from portal" [label="don't have .p12"];
}
```

### Tree 2: "Provisioning profile doesn't include signing certificate"

```dot
digraph tree2 {
    "Profile cert mismatch?" [shape=diamond];
    "Automatic signing?" [shape=diamond];

    "Clean and retry" [shape=box, label="Xcode manages this profile.\nCheck the account and team in\nXcode > Settings > Accounts, then\nTry Again in Signing & Capabilities"];
    "Regenerate profile" [shape=box, label="Apple Developer Portal:\n1. Edit profile\n2. Select current certificate\n3. Generate\n4. Download and install"];
    "Check cert match" [shape=box, label="Step 4: Verify certificate SHA-1\nin keychain matches SHA-1\nembedded in profile"];
    "Revoked cert" [shape=box, label="If someone revoked the cert,\nthe profiles that use it are invalid.\nRegenerate them with the new cert."];

    "Profile cert mismatch?" -> "Automatic signing?" [label="check Xcode"];
    "Automatic signing?" -> "Clean and retry" [label="yes"];
    "Automatic signing?" -> "Check cert match" [label="no, manual signing"];
    "Check cert match" -> "Regenerate profile" [label="your cert is valid but not in the profile"];
    "Check cert match" -> "Revoked cert" [label="profile shows Invalid in the portal"];
}
```

### Tree 3: ITMS-90035/90161 Invalid Signature/Profile

```dot
digraph tree3 {
    "Upload rejected?" [shape=diamond];
    "ITMS-90035?" [shape=diamond];
    "ITMS-90161?" [shape=diamond];
    "ITMS-90046?" [shape=diamond];

    "Wrong cert" [shape=box, label="Signed with Development cert.\nRe-archive with Apple Distribution.\nCODE_SIGN_IDENTITY = Apple Distribution"];
    "Nested code" [shape=box, label="codesign --verify --deep --strict --verbose=4\nnames unsigned nested code or a file\nchanged after signing.\nAlso check the cert hasn't expired."];
    "Wrong profile" [shape=box, label="Not an App Store profile, expired,\nor signing cert not in it.\nRegenerate in portal, export again."];
    "Profile mismatch" [shape=box, label="Profile doesn't match binary.\nCheck bundle ID alignment.\nVerify ExportOptions.plist."];
    "Check entitlements" [shape=box, label="Entitlement or its value isn't supported,\nor isn't in the profile.\nFix it, or add the capability in portal,\nregenerate profile, re-archive."];

    "Upload rejected?" -> "ITMS-90035?" [label="check error code"];
    "Upload rejected?" -> "ITMS-90046?" [label="ITMS-90046"];
    "ITMS-90035?" -> "Wrong cert" [label="'Invalid Signature'"];
    "ITMS-90035?" -> "ITMS-90161?" [label="different error"];
    "ITMS-90046?" -> "Check entitlements" [label="'Invalid Entitlements'"];
    "ITMS-90161?" -> "Wrong profile" [label="'Invalid Provisioning Profile'"];
    "Wrong profile" -> "Profile mismatch" [label="profile type and cert are right"];
    "Wrong cert" -> "Nested code" [label="cert IS Distribution but still fails"];
}
```

### Tree 4: errSecInternalComponent / Keychain Locked in CI

```dot
digraph tree4 {
    "errSecInternalComponent?" [shape=diamond];
    "Keychain created?" [shape=diamond];
    "Keychain unlocked?" [shape=diamond];
    "Partition list set?" [shape=diamond];
    "Search list correct?" [shape=diamond];

    "Create keychain" [shape=box, label="security create-keychain -p pass build.keychain"];
    "Unlock keychain" [shape=box, label="security unlock-keychain -p pass build.keychain"];
    "Set partition list" [shape=box, label="security set-key-partition-list\n-S apple-tool:,apple: -s\n-k pass build.keychain"];
    "Add to search list" [shape=box, label="security list-keychains -d user\n-s build.keychain login.keychain-db"];
    "Set timeout" [shape=box, label="security set-keychain-settings\n-lut 21600 build.keychain\n(timeout longer than the build)"];
    "Check runner image" [shape=box, label="Runner image may have changed.\nCheck GitHub Actions runner changelog."];

    "errSecInternalComponent?" -> "Keychain created?" [label="CI environment"];
    "Keychain created?" -> "Create keychain" [label="no"];
    "Keychain created?" -> "Keychain unlocked?" [label="yes"];
    "Keychain unlocked?" -> "Unlock keychain" [label="no"];
    "Keychain unlocked?" -> "Partition list set?" [label="yes"];
    "Partition list set?" -> "Set partition list" [label="no"];
    "Partition list set?" -> "Search list correct?" [label="yes"];
    "Search list correct?" -> "Add to search list" [label="no — keychain not in search path"];
    "Search list correct?" -> "Set timeout" [label="yes — try extending timeout"];
    "Set timeout" -> "Check runner image" [label="still failing"];
}
```

### Tree 5: Ambiguous Identity / Multiple Certificates

```dot
digraph tree5 {
    "Ambiguous identity?" [shape=diamond];
    "Same name, different dates?" [shape=diamond];
    "Dev and Dist both present?" [shape=diamond];

    "List all" [shape=box, label="security find-identity -v -p codesigning\nNote SHA-1 hashes and expiry dates"];
    "Delete expired" [shape=box, label="Open Keychain Access\nDelete expired certificate\n(check expiry with openssl x509 -enddate)"];
    "Use SHA-1" [shape=box, label="Specify exact identity by SHA-1:\nCODE_SIGN_IDENTITY = 'SHA1HASH'\nor codesign -s 'SHA1HASH'"];
    "Specify full name" [shape=box, label="Use full identity name:\nCODE_SIGN_IDENTITY =\n'Apple Distribution: Company (TEAMID)'"];

    "Ambiguous identity?" -> "List all" [label="first"];
    "List all" -> "Same name, different dates?" [label="inspect"];
    "Same name, different dates?" -> "Delete expired" [label="yes, old + new cert"];
    "Same name, different dates?" -> "Dev and Dist both present?" [label="no"];
    "Dev and Dist both present?" -> "Specify full name" [label="yes, Xcode picks wrong one"];
    "Dev and Dist both present?" -> "Use SHA-1" [label="still ambiguous"];
}
```

### Tree 6: Entitlement Mismatch / Missing Capability

```dot
digraph tree6 {
    "Entitlement error?" [shape=diamond];
    "In Xcode but not profile?" [shape=diamond];
    "In profile but not Xcode?" [shape=diamond];

    "Run Step 3" [shape=box, label="Compare entitlements:\n1. codesign -d --entitlements - App\n2. Profile entitlements\n3. .entitlements file"];
    "Regenerate profile" [shape=box, label="Apple Developer Portal:\n1. App ID > Capabilities\n2. Enable missing capability\n3. Edit profile\n4. Generate and download"];
    "Add capability" [shape=box, label="Xcode > Target >\nSigning & Capabilities >\n+ Capability"];
    "Remove stale entitlement" [shape=box, label="Remove capability from\n.entitlements file that\nisn't supported by profile type"];

    "Entitlement error?" -> "Run Step 3" [label="diagnose"];
    "Run Step 3" -> "In Xcode but not profile?" [label="compare"];
    "In Xcode but not profile?" -> "Regenerate profile" [label="yes, capability missing from profile"];
    "In Xcode but not profile?" -> "Remove stale entitlement" [label="yes, but the app doesn't use it,\nor this profile type can't have it"];
    "In Xcode but not profile?" -> "In profile but not Xcode?" [label="no"];
    "In profile but not Xcode?" -> "Add capability" [label="yes, and the app uses it\n(otherwise it's harmless)"];
}
```

## Quick Reference Table

| Symptom | Check | Fix |
|---------|-------|-----|
| No signing certificate found | `security find-identity -v -p codesigning` | Import a .p12 with its private key, or create a new cert |
| Provisioning profile doesn't include cert | Step 4: SHA-1 comparison | Regenerate profile with current cert |
| ITMS-90035 Invalid Signature | `codesign -dvv` (Authority) and `codesign --verify --deep --strict --verbose=4` on the exported app | Sign with Apple Distribution cert; sign or remove the file it names |
| ITMS-90161 Invalid Provisioning Profile | `security cms -D -i` on profile | Use a current App Store profile that includes the signing cert |
| ITMS-90046 Invalid Entitlements | Step 3: three-way comparison | Add capability in portal, regenerate profile |
| errSecInternalComponent | CI keychain setup | Unlock the keychain and run `set-key-partition-list` |
| Ambiguous identity | `security find-identity -v` count | Delete the old cert or use SHA-1 hash |
| Entitlement mismatch | Three-way entitlement comparison | Make the profile allow everything in .entitlements |
| Profile expired | `security cms -D` check ExpirationDate | Regenerate the profile in the portal, then download it |
| Profile missing push | `grep aps-environment` in profile | Enable Push in portal, regenerate profile |
| Extension signing fails | Extension target signing config | Each extension needs own profile with matching team |
| Works locally, fails CI | CI keychain script completeness | Full setup: create, unlock, import, partition list, search list |
| "codesign wants to access key" | Keychain access settings | `security set-key-partition-list` or Keychain Access > Get Info > Access Control |
| App Groups entitlement error | Three-way comparison | Add App Group in portal App ID, regenerate profile |
| Build works, export fails | ExportOptions.plist | Verify method, profile name, team ID in plist |

## Pressure Scenarios

### Scenario 1: "Just regenerate everything"

**Context**: Code signing fails. Team member suggests revoking all certificates and generating new ones to start fresh.

**Pressure**: "It'll only take 5 minutes to regenerate everything."

**Reality**: Revoking a distribution certificate invalidates ALL provisioning profiles that use it — across ALL team members and CI systems. Every developer needs new certificates. Every CI pipeline breaks. Every profile needs regeneration. The "5 minute fix" becomes a 2-4 hour team-wide outage.

**Correct action**: Diagnose the specific issue with Steps 1-4. Most signing failures are a single expired or mismatched component, not a systemic problem.

**Push-back template**: "Revoking certificates breaks signing for everyone on the team and all CI pipelines. Let me run the diagnostic steps first — it's usually a single expired cert or mismatched profile, fixable without affecting anyone else."

### Scenario 2: "Xcode updated, signing broke — rollback"

**Context**: After an Xcode update, code signing stopped working. Someone suggests rolling back Xcode.

**Pressure**: "The build worked before the update, so the update broke it."

**Reality**: Xcode updates sometimes invalidate managed signing caches or change how automatic signing selects profiles. But the certificates and profiles themselves don't change. Rolling back Xcode loses access to new SDK features and doesn't fix the underlying configuration.

**Correct action**: Run Steps 1-2 to verify certificates and profiles are still valid. Check if Xcode's automatic signing is selecting a different profile. With manual signing, try Xcode → Settings → Accounts → Download Manual Profiles. Clean build folder.

**Push-back template**: "Xcode updates don't change our certificates or profiles. Let me check what Xcode's automatic signing is selecting now — it's likely picking a different profile than before. A 5-minute check will tell us exactly what changed."

### Scenario 3: "The archive failed, let me re-archive — it's probably corruption"

**Context**: Archive succeeded but export or upload failed. Developer wants to re-archive assuming the archive was corrupted.

**Pressure**: "Just do it again, it'll probably work this time."

**Reality**: Archive "corruption" is extremely rare. Export failures are almost always: wrong ExportOptions.plist method, wrong certificate type in the archive, or profile mismatch. Re-archiving with the same settings produces the same result.

**Correct action**: Inspect the archive before re-building:
1. `codesign -dvv` on the .app inside the .xcarchive to see what signed it (the Authority lines). With automatic signing, an archive is normally signed for development and re-signed at export
2. Check ExportOptions.plist method matches intent (`app-store-connect`, `release-testing`, etc.)
3. Verify the profile specified in ExportOptions exists and isn't expired

**Push-back template**: "Re-archiving with the same settings will produce the same result. Let me check what's actually in the archive — it takes 30 seconds with codesign -dvv and shows whether the cert, profile or export method is wrong."

## Checklist

Before declaring a signing issue fixed:

- [ ] `security find-identity -v -p codesigning` shows the expected identity
- [ ] Profile decoded with `security cms -D` — not expired, contains correct cert
- [ ] Profile allows every entitlement in the binary and the .entitlements file
- [ ] Build/archive succeeds with correct `CODE_SIGN_IDENTITY`
- [ ] If CI: keychain created, unlocked, partition list set, cert imported
- [ ] If CI: cleanup step runs on success AND failure

## Resources

**WWDC**: 2021-10204

**Docs**: /security, /bundleresources/entitlements, /xcode/distributing-your-app-for-beta-testing-and-releases, /technotes/tn3125-inside-code-signing-provisioning-profiles, /technotes/tn3161-inside-code-signing-certificates

**Skills**: axiom-security (skills/code-signing.md), axiom-security (skills/code-signing-ref.md)
