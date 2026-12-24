---
name: system-media-routing
description: Cast/route media to non-AirPlay system routes (Google Cast, DLNA) with the iOS 27 AVSystemRouting framework
skill_type: reference
apple_platforms: iOS 27+
---

# System Media Routing (Casting Beyond AirPlay)

`import AVSystemRouting` is a new iOS 27 framework (iOS only — no macOS/visionOS/tvOS/watchOS/Mac Catalyst) that lets a media app route playback to **non-AirPlay system routes** — third-party casting targets such as Google Cast / Chromecast and DLNA — surfaced in the same system route picker and Control Center as AirPlay. Instead of bundling a per-vendor cast SDK, your app adopts one Apple API and drives playback through a uniform interface.

::: warning Routes depend on the vendor
A third-party route exists only where the vendor's media device extension is installed. Treat these routes as *may or may not be present*: always `#available`-gate, check `supportedExtensionAvailable` at runtime, and keep your existing AirPlay / in-app cast path as the fallback. Apple's documentation states no region limit, though press reports before iOS 27 was announced said the feature might be limited to the EU.
:::

## When to Use

Use this skill when you're:
- Casting to non-AirPlay devices (Chromecast, DLNA, …) without bundling each vendor's cast SDK
- Making playback follow a route the user picked from the system picker / Control Center, and controlling or observing that remote playback

For AirPlay specifically, the existing `AVRoutePickerView` + `AVPlayer` path still applies — AVSystemRouting is the addition for third-party protocols.

## Example Prompts

- "How do I cast to Chromecast on iOS 27 without the Google Cast SDK?"
- "Support non-AirPlay casting / DLNA as a system route."
- "Respond when the user picks a third-party media route and control playback."
- "What's the difference between AVSystemRouteSession `.player` and `.application` modes?"
- "Why does 'no such module AVSystemRouting' happen when I build for the simulator?"
- "Why is `supportedExtensionAvailable` always false?"
- "How do I stop users seeking through an ad on a cast route?"

## What This Skill Provides

- **Explicit adoption model** – observe `AVSystemRouteController` events, and on an *activate* event start an `AVSystemRouteSession` on the route (playback is **not** auto-routed)
- **`LaunchMode` guidance** – `.player` (hand a URL to the system media player on the device) vs `.application` (companion app + bidirectional `dataChannel`)
- **`playbackControl` vs `dataChannel`** – AVKit's `AVPlaybackUserInterfaceControllable` for playback control and observation in both modes, plus raw `Data` exchange with a companion app in `.application` mode. (Do **not** use `AVInterfaceControllable`: it is unavailable in the 27.3 SDKs, so code or AI suggestions that reference it don't compile.)
- **What `playbackControl` actually gives you** – which members you set (`isPlaying`, `volume`, `state`) and call (`seek(to:tolerance:)`) versus read (`isReady`, `isBuffering`, `segments`, `seekableTimeRanges`), and that it is `@MainActor`-isolated and `Observable`
- **Info.plist prerequisites** – `MDESupportsUniversalURLPlayback` / `MDESupportedProtocols`. Without them `supportedExtensionAvailable` is always `false`, even with a provider installed, so check them first when "nothing appears"
- **The simulator wall** – `AVSystemRouting` is **absent** from the iPhoneSimulator SDK, so you get `no such module` and `#available` cannot help. Covers the `canImport` guard and the device-only CI lane
- **Ad-gating the scrubber** – nothing enforces it for you: `requiresLinearPlayback` is a read-only indicator, and `seekableTimeRanges` only *typically* excludes ad segments (with `nil` and `[]` meaning **opposite** things). Covers the three-source gate — `supportedSeekCapabilities`, `seekableTimeRanges`, and subtracting the `requiresLinearPlayback` segments
- **Consumer vs provider** – your app is the consumer (no extension); a casting-protocol vendor ships the media device extension. `AVSystemRouteController.supportedExtensionAvailable` reports whether one is installed
- **Availability gating** – `#available(iOS 27, *)` plus a `supportedExtensionAvailable` check, with an AirPlay fallback

## Related

- [Now Playing](/skills/integration/now-playing) – Lock Screen / Control Center metadata and remote commands for the content you route
- [avfoundation-ref](/reference/avfoundation-ref) – the `AVPlayer` / AirPlay path AVSystemRouting complements
