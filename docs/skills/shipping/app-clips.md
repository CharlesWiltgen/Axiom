---
name: app-clips
description: Lightweight install-free app slices — size tiers, invocation, AASA, launch experiences, and data handoff
skill_type: skill
version: 1.0
apple_platforms: iOS
---

# App Clips

An App Clip is a small slice of your app a user can launch instantly — from a website link, App Clip Code, NFC tag, QR code, Maps, Messages, or Spotlight — without installing the full app. It's a separate Xcode target embedded inside your full app's archive, living under tight size and capability limits.

Part of the **axiom-shipping** suite (`skills/app-clips.md` and `skills/app-clips-ref.md`).

## When to Use

Use this skill when you're:
- Adding an App Clip target to an existing app
- Choosing an invocation method (and understanding how it caps your size budget)
- Configuring associated domains and the AASA file for App Clip links
- Setting up the App Store Connect default and advanced launch experiences
- Handing off App Clip data to the full app on upgrade
- Debugging "App Clip won't invoke" or "build exceeds maximum size"

## Example Prompts

- "How do I add an App Clip to my app?"
- "What's the App Clip size limit?"
- "Why does my App Clip link do nothing?"
- "How do I share data between my App Clip and the full app?"
- "How do I set up the App Clip launch experience in App Store Connect?"

## Key Concepts

### Size tiers — the make-or-break constraint

The uncompressed App Clip binary (after thinning) must fit the ceiling for its invocations:

| Invocations | Limit | Conditions |
|-------------|-------|------------|
| Digital only | 100 MB | Reliable internet |
| Any physical (App Clip Code, QR, NFC) | 15 MB | 25 MB if the clip's minimum deployment target is iOS 27.3 or later |

The 100 MB tier is digital-invocations-only. The moment you support a physical invocation (App Clip Code, QR, NFC), you're capped at 15 MB (25 MB from an iOS 27.3 deployment target, per Apple's App Clip documentation; App Store Connect's size table still lists 15 MB).

### It ships with the full app

The App Clip bundle ID uses the full app's bundle ID as its prefix (Xcode's template uses `<ParentBundleID>.Clip`), and the clip is embedded in the full app's archive — never submitted standalone. Entitlements (`parent-application-identifiers`, `on-demand-install-capable`, and the auto-added `associated-appclip-app-identifiers`) tie the two together.

### App Clip links need a correct AASA

Add an `appclips:` Associated Domain and serve an `apple-app-site-association` file with an `appclips` key. The system verifies this file before it permits an invocation from your website, so a 404 or redirect here is one reason "the link does nothing". In App Store Connect, **View Status** and then **Load Debug Status** show whether Apple could validate your domain.

### Plan for no persistent identity

App Clips can't use App Intents, HealthKit, Contacts, and other frameworks; can opt in to ephemeral notifications (8 hours/launch); have no ATT/SKAdNetwork, and both the device name and `identifierForVendor` return an empty string. Hand off data to the full app via a shared App Group or Keychain before the user upgrades.

## Common Mistakes

| Mistake | Cost | Fix |
|---------|------|-----|
| 100 MB tier with a QR/NFC invocation | Over the physical-tier cap (15 MB, or 25 MB at iOS 27.3+) | 100 MB is digital-invocation-only |
| NFC/QR while relying on 100 MB | Over the physical-tier cap | Keep physical-invocation clips within 15 MB (25 MB at iOS 27.3+) |
| Wrong bundle ID | Clip not recognized as the app's | Keep the full app's bundle ID as the prefix |
| Misconfigured AASA | Link does nothing | Serve valid JSON, no redirects, `appclips` key |
| Using denylisted frameworks | Compiles, then returns empty or unavailable results at runtime | App Intents / HealthKit / Contacts provide no functionality |
| Data lost on upgrade | Poor UX | Hand off via App Group / Keychain |

## Related

- [App Store Submission](/skills/shipping/app-store-submission) – App Clips ship with the parent app
- [App Review Guidelines](/skills/shipping/app-review-guidelines) – Review rules that apply to App Clips
- For App Clip Live Activities, see the axiom-integration suite (live-activities)

## Resources

**WWDC**: 2020-10174, 2020-10120, 2021-10013, 2022-10097, 2023-10178

**Docs**: /appclip, /appclip/creating-an-app-clip-with-xcode, /appclip/configuring-the-launch-experience-of-your-app-clip, /appclip/associating-your-app-clip-with-your-website, /appclip/sharing-data-between-your-app-clip-and-your-full-app
