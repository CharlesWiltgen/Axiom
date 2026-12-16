---
name: tvos
description: Building or porting an app for Apple TV — the dual focus system, purgeable local storage, Siri Remote input, the missing WebView, text input, and media playback
skill_type: discipline
---

# tvOS Development

Building or porting an app for Apple TV: the dual focus system, purgeable local storage, Siri Remote input, the missing WebView, text input, and media playback.

## When to Use

Use this skill when:
- Building a new tvOS app or adding a tvOS target
- Porting an iOS app to Apple TV
- Focus doesn't move where you expect, or `@FocusState` assignments are ignored
- Data disappears between launches on tvOS
- Handling Siri Remote input across both remote generations
- Needing web content on tvOS, which has no WebView
- Setting up text input, AVPlayer, or Menu-button back navigation in a media app

## Example Prompts

- "I'm porting my iOS app to tvOS and focus navigation doesn't work."
- "My tvOS app loses all data between launches."
- "How do I handle Siri Remote input in SwiftUI on tvOS?"
- "WebView doesn't work on tvOS. How do I display web content?"
- "Can I subclass `AVPlayerViewController` to take over the Menu button?"
- "Which Apple TV should I profile my app on?"

## What This Skill Provides

- A porting triage of the five areas behind most tvOS-specific bugs: storage, focus, web views, text input, and AVPlayer
- The dual focus system: the UIKit Focus Engine (`preferredFocusEnvironments`, `UIFocusGuide`) alongside SwiftUI focus (`@FocusState`, `.focusSection()`, `.defaultFocus`), why the Focus Engine has the final say, and common focus gotchas
- Siri Remote input for both generations, through SwiftUI focus, UIKit gesture recognizers and press handling, and GameController's `GCMicroGamepad`, plus progress-bar scrubbing
- Storage constraints: every local directory is purgeable, `UserDefaults` is the only local storage guaranteed to persist and is capped (the SDK warns at 512 KB and terminates the app at 1 MB), an iCloud-first loading pattern, and which databases hold up on tvOS
- Working without a WebView: JavaScriptCore for parsing, native rendering, a local HTTP server for rewritten HLS playlists, and device code flow for sign-in
- TVUIKit components such as `TVPosterView`, `TVLockupView`, and `TVDigitEntryViewController`
- Text input: the fullscreen keyboard, a shadow input pattern for SwiftUI, `UISearchController`, and `.searchable()`
- AVPlayer tuning (stalling, buffering, the `.ambient` audio session), custom overlays through `customOverlayViewController`, and a Menu-button state machine for media apps
- Network and hardware differences: IPv6-only networks, which Apple TV models run tvOS 27, and why focus and performance need testing on a real device

## Documentation Scope

This page documents the `tvos` skill (in the `axiom-swift` suite), which your assistant draws on when you build an Apple TV app or port an iOS app to tvOS.

## Related

- [storage](/skills/persistence/storage) – The full storage decision tree; tvOS's purgeable directories are its most extreme case
- [sqlitedata](/skills/persistence/sqlitedata) – CloudKit SyncEngine patterns for the iCloud-first storage tvOS needs
- [liquid-glass](/skills/ui-design/liquid-glass) – The Liquid Glass design language that tvOS 26 adopts
- [avfoundation-ref](/reference/avfoundation-ref) – Audio and video playback reference
- [accessibility-diag](/diagnostic/accessibility-diag) – tvOS 27 Large Text (Dynamic Type) adoption and layout adaptation
