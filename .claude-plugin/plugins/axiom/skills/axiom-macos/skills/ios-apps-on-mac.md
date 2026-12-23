# iOS Apps on Mac — Designed for iPad & Mac Catalyst

Two migration paths bring an iOS codebase to the Mac without a native rewrite: running the iOS app unmodified on Apple Silicon ("Designed for iPad" / "Designed for iPhone"), and building a Mac app with Mac Catalyst. They are different products with different obligations — choose deliberately, don't drift into one.

(iPhone Mirroring is a third way users get your iPhone app on a Mac screen, with no opt-in or distribution work — see axiom-uikit (skills/uikit-modernization.md) for its compatibility checklist.)

## Choosing the Mac experience

```dot
digraph mac_path {
    "Willing to do Mac-specific work?" [shape=diamond];
    "How deep should Mac integration go?" [shape=diamond];

    "Willing to do Mac-specific work?" -> "Designed for iPad (run unmodified)" [label="no — ship what exists"];
    "Willing to do Mac-specific work?" -> "How deep should Mac integration go?" [label="yes"];
    "How deep should Mac integration go?" -> "Mac Catalyst destination" [label="keep the UIKit codebase,\nadd menu bar/toolbar/settings"];
    "How deep should Mac integration go?" -> "Native SwiftUI/AppKit target" [label="full Mac product\n(rest of this suite)"];
}
```

For new cross-platform code, a SwiftUI multiplatform target usually beats both paths — this skill is for existing iOS/iPad codebases. The native-target path is the rest of this suite (skills/windows.md, skills/menus-and-commands.md, skills/swiftui-differences.md).

## Designed for iPad / Designed for iPhone (run unmodified)

Compatible iOS apps are **automatically offered on the Mac App Store** for Apple Silicon Macs — availability is opt-out, not opt-in. Manage it in App Store Connect's availability settings; the choice is app-level and applies to every version. Releasing a macOS version of the app (Catalyst or native) replaces the iOS app on the Mac App Store — existing users are updated to the Mac app — and once it is there, the iOS-on-Mac option goes away.

The app runs on the Mac Catalyst infrastructure but stays an iOS app:

- The idiom stays `.pad` (or `.phone` for iPhone-only apps) — **never `.mac`**. Don't try to detect the Mac via idiom.
- Touch events are synthesized from the mouse, **one touch at a time**. Standard pinch, rotate, zoom and scroll gesture recognizers map to the trackpad, but custom multifinger gestures don't translate. The system offers Touch Alternatives (keyboard, mouse and trackpad equivalents); real keyboard shortcuts and menu commands are the better answer.
- Hardware-dependent frameworks (Core Motion, ARKit) stay linkable but **return errors at runtime**; other capabilities degrade rather than fail (location resolves via Wi-Fi at lower accuracy, no TrueDepth camera). Check capability availability before use instead of assuming device hardware.
- Multi-window on the Mac requires the same `UIApplicationSupportsMultipleScenes` declaration as iPad multi-window.

Opt out only when the app genuinely cannot work (heavy iOS-exclusive hardware reliance, essential custom multifinger interactions) or a real Mac version already exists. "The absence of specific hardware on a Mac doesn't always require you to opt out" — gate features, not the whole app.

**TestFlight on the Mac** — testing the unmodified iOS build on Apple silicon Macs is enabled per tester group ("Test iPhone and iPad apps on Apple silicon Macs" → Enable) and applies to every build in that group. It works even when the app is opted out of the Mac App Store; the minimum macOS then comes from the build's `LSMinimumSystemVersion`. Testers install through the TestFlight app for Mac.

## Mac Catalyst

Enable the **Mac Catalyst destination** on the app target — same project, same source, a real Mac app out the back.

#### Pick the interface idiom first

| Setting | Idiom | Rendering |
|---|---|---|
| Scale Interface to Match iPad (default) | `.pad` | iPad metrics scaled to 77% |
| Optimize Interface for Mac | `.mac` | native AppKit-styled controls at 100% |

"Optimize for Mac" is the better end state but the bigger migration: control sizes, fonts, and some UIKit metrics change. See axiom-design (skills/typography-ref.md) for the 77%-scaling type consequences of staying on the iPad idiom.

#### The adoption checklist — what makes it a Mac app

A Catalyst app that ships the raw iPad layout in a Mac window reads as a port. The Mac-defining work:

- **Menu bar** — build real menus with `UIMenuBuilder` (`buildMenu(with:)`); cover the standard App/File/Edit/View/Window/Help organization (see skills/menus-and-commands.md for what belongs where) and give every action a keyboard shortcut.
- **Window chrome** — configure `UIWindowScene.titlebar` (`UITitlebar`): `titleVisibility`, `toolbarStyle`, and an `NSToolbar` (via `NSToolbar+UIKitAdditions`, with sidebar-tracking separator items). Move primary actions from in-content buttons into the toolbar.
- **Settings window** — Mac users expect a Settings scene, not an in-app settings screen (see skills/settings.md).
- **Pointer and keyboard** — hover via `UIHoverGestureRecognizer`, full keyboard navigation, right-click context menus. Remove touch-only assumptions (swipe-only actions, long-press-only menus).
- **Printing** — Mac users expect ⌘P wherever printable content appears. `UIPrintInteractionController` + the `UIPrintFormatter` family (`UIViewPrintFormatter`, `UIMarkupTextPrintFormatter`) work in Catalyst and present the system print panel; wire File > Print to it — a `UIKeyCommand` for ⌘P in the menu builder, or `CommandGroup(replacing: .printItem)` in a SwiftUI-lifecycle app. An app with visible documents and a dead ⌘P reads as a port.
- **AppKit where needed** — Catalyst apps may call AppKit APIs marked available in Mac Catalyst; bridge patterns live in skills/appkit-interop.md.

#### Shipping the Mac build (TestFlight and the Mac App Store)

One app record, two builds. Add the **macOS platform** to the iOS app's record in App Store Connect, then archive the Mac version separately with **My Mac** as the run destination (CLI: `-destination 'generic/platform=macOS,variant=Mac Catalyst'`). The Mac build goes through TestFlight and App Review on its own. App Store Connect's help says platform builds come "from a separate Xcode target" — that does not apply to Catalyst, which is the same target with a second destination.

- **Bundle ID** — keep the iOS bundle ID: the macOS platform shares the record's bundle ID, which is what makes universal purchase work. Leave "Derive Mac Catalyst Product Bundle Identifier" (`DERIVE_MACCATALYST_PRODUCT_BUNDLE_IDENTIFIER`, default NO) off; a derived ID is a different app to App Store Connect.
- **Signing** — the distribution profile type is "Mac App Store Connect", which covers Catalyst; automatic signing creates it. App Sandbox is required for the Mac App Store. Xcode adds the App Sandbox and Hardened Runtime capabilities to the macOS target when Mac Catalyst is enabled — confirm both under Signing & Capabilities for the Mac destination before archiving, and add the entitlements the Mac build needs (file access, network client).
- **Build numbers** — the Mac build may carry a different version and build string from the iOS build, but Mac build strings must keep increasing across all versions. Restarting at 1 for a new version, which iOS allows, is not allowed on the Mac. The export option `manageAppVersionAndBuildNumber` (default YES) lets Xcode assign them at upload.
- **Before upload** — set the app category in the target (macOS apps carry one in the project, matching the primary category in App Store Connect). Xcode excludes incompatible frameworks from the Mac build where it can; for the rest, select only iOS under Filters in Frameworks, Libraries, and Embedded Content.
- **Testers** — the TestFlight app for Mac. Review applies to external testing: the first build added to an external group goes to App Review, and later builds may not need a full review. Export with `testFlightInternalTestingOnly` to keep a build internal-only.

Outside the Mac App Store: Developer ID + notarization (skills/direct-distribution.md).

## Don't confuse the three runtime checks

| Check | True for | Kind |
|---|---|---|
| `#if targetEnvironment(macCatalyst)` | Catalyst builds only | compile-time |
| `ProcessInfo.processInfo.isMacCatalystApp` | Catalyst **and** iOS-on-Mac | runtime |
| `ProcessInfo.processInfo.isiOSAppOnMac` | iOS-on-Mac only | runtime |

`isMacCatalystApp` being true for unmodified iOS apps on Mac is the trap — Apple's own header note says to use `isiOSAppOnMac` to tell the two apart.

## Resources

**Docs**: /apple-silicon/running-your-ios-apps-in-macos, /apple-silicon/adapting-ios-code-to-run-in-the-macos-environment, /apple-silicon/providing-touch-gesture-equivalents-using-touch-alternatives, /uikit/mac-catalyst, /uikit/uimenubuilder, /uikit/uiprintinteractioncontroller, /foundation/processinfo

**Skills**: skills/windows.md, skills/menus-and-commands.md, skills/settings.md, skills/appkit-interop.md, skills/direct-distribution.md, axiom-uikit (skills/uikit-modernization.md), axiom-design (skills/typography-ref.md)
