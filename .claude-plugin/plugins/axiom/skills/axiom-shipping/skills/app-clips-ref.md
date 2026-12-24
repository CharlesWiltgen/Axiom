
# App Clips — Reference

Reference tables for App Clip size tiers, entitlements, invocations, AASA format, data sharing, and restrictions. For the discipline (architecture decisions, gotchas, debugging), see `skills/app-clips.md`.

## Size limits

Uncompressed App Clip binary, after app thinning, per variant:

| Invocations supported | Limit | Conditions |
|---------------------------|-------|------------|
| Digital only | 100 MB | Reliable-internet contexts |
| Any physical (App Clip Code, QR, NFC) | 15 MB | 25 MB when the App Clip's minimum deployment target is iOS 27.3 or later |

Sources: App Store Connect ▸ Reference ▸ Maximum build file sizes (lists 10/15/100 MB only) and Apple's "Choosing the right functionality for your App Clip" (adds the iOS 27.3 25 MB row). They disagree on the physical tier, so measure each variant against 15 MB unless the clip targets iOS 27.3 or later.

Exception: the App Store Connect-generated App Clip **demo link** is Apple's production path for a clip that is a demo version of your app. It allows the 100 MB limit with physical and digital invocations, cannot carry URL parameters, and works only once the app and clip have passed App Review and are on the App Store. It does not replace the default experience. Apple says to reserve the demo URL for a demo version of your app; a task-oriented clip uses the default link or a custom link.

## Bundle and target

- App Clip bundle ID: the full app's bundle ID as a prefix plus a suffix; Xcode's template uses **`<ParentBundleID>.Clip`**.
- App Clip is a separate target embedded in the full app; both ship in **one archive**.
- Shared code via a common framework or shared source membership — counts against the size budget.

## Entitlements

| Target | Entitlement | Value |
|--------|-------------|-------|
| App Clip | `com.apple.developer.parent-application-identifiers` | `[ <TeamID>.<ParentBundleID> ]` |
| App Clip | `com.apple.developer.on-demand-install-capable` | `true` |
| Full app | `com.apple.developer.associated-appclip-app-identifiers` | added automatically by Xcode at archive time |

Both targets also need **Associated Domains** to invoke the clip from your own website's URLs (see below); the App Store Connect default `appclip.apple.com` link needs no server changes.

## Invocation methods

| Method | Type | Size impact |
|--------|------|-------------|
| App Clip Code | Physical | Physical-tier cap |
| NFC tag | Physical | Physical-tier cap |
| QR code | Physical | Physical-tier cap |
| Safari Smart App Banner | Digital | 100 MB eligible |
| Maps | Digital | 100 MB eligible |
| Messages | Digital | 100 MB eligible |
| Spotlight | Digital | 100 MB eligible |
| `https://appclip.apple.com/...` default link | Digital | 100 MB eligible |

## Associated Domains and AASA

Entitlement entry (on both the App Clip and the full app targets):

```
appclips:example.com
```

AASA file at `https://example.com/.well-known/apple-app-site-association` (HTTPS, valid JSON, no redirects, answers Apple's `AASA-Bot` / CFNetwork fetch):

```json
{
  "appclips": {
    "apps": ["ABCDE12345.com.example.MyApp.Clip"]
  }
}
```

For Universal Links into the full app, the same file also carries the standard `applinks` section.

## App Store Connect launch experience

- **Default experience** (required): header image, subtitle (≤ 56 characters), call-to-action verb (e.g. Open / View / Play). Plus the URL the experience opens.
- **Advanced experiences**: per-URL or per-place cards (Maps place cards, multi-location). Configured in App Store Connect.

## Data sharing with the full app

| Mechanism | Notes |
|-----------|-------|
| App Group shared container | Files and shared `UserDefaults` both targets can read |
| Keychain | Items the App Clip stores are readable by the full app; the clip can't read the full app's items |
| Sign in with Apple | Re-establish identity in the full app |
| CloudKit public database | Read-only from the App Clip; no private/shared containers |

Write handoff data **before** prompting the upgrade; read it on first launch of the full app.

## Restrictions

Capabilities an App Clip lacks or has only in limited form:

- **No background execution** — no `BGTaskScheduler`, no Background Modes, no background URLSession, no background Bluetooth.
- **Ephemeral notifications are opt-in** — set `NSAppClipRequestEphemeralUserNotification` to `true` in the `NSAppClip` Info.plist dictionary (default `NO`) for up to 8 hours per launch; for multi-day functionality you can explicitly request standard notification permission.
- **No persistent identity** — device name and `identifierForVendor` both return an empty string.
- **No ATT / SKAdNetwork** — an App Clip can't request tracking authorization, and SKAdNetwork calls from its code have no effect. Apple's AdAttributionKit docs don't mention App Clips, so don't count on attribution from one; measure in the full app.
- **Restricted frameworks** — App Intents, HealthKit, HomeKit, Contacts, EventKit, Core Motion, MediaPlayer, PhotoKit, Speech, Nearby Interaction, and others are unavailable at runtime; verify a framework's App Clip availability before depending on it.
- **No standalone submission** — always submitted embedded in the full app.
- **Not on the Home screen, not user-managed** — the system removes an App Clip after a period of inactivity, so its container is not durable storage.

## App Clip Live Activities

An App Clip may present a Live Activity via its own widget-extension target that contains **only** the Live Activity (no static/timeline widgets). See axiom-integration (skills/live-activities.md).

## Resources

**WWDC**: 2020-10174, 2020-10120, 2021-10013, 2022-10097, 2023-10178

**Docs**: /appclip, /appclip/creating-an-app-clip-with-xcode, /appclip/configuring-the-launch-experience-of-your-app-clip, /appclip/associating-your-app-clip-with-your-website, /appclip/sharing-data-between-your-app-clip-and-your-full-app

**Skills**: skills/app-clips.md, skills/app-store-submission.md, axiom-integration (skills/live-activities.md)
