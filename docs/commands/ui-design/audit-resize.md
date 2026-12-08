---
name: audit-resize
description: Scan UIKit code, Info.plist, and the scene manifest for iOS 27 resize readiness — scene lifecycle, UIScreen.main, fixed-canvas rendering, Mirroring input, iPhone Duo
---

# /axiom:audit resize

Scan your app for readiness under the iOS 27 windowing model, where every window resizes — iPhone apps included (iPhone Mirroring on the Mac, iPhone-only apps on iPad).

## What This Command Does

Launches the **resize-auditor** agent to sweep UIKit code, Info.plist, and the scene manifest for the assumptions that break — or block launch entirely — when the canvas stops being fixed.

## What It Checks

1. **Scene lifecycle** – app-delegate-only apps no longer launch when built against the iOS 27 SDK
2. **Deprecated geometry sources** – `UIScreen.main` bounds/scale, `UIRequiresFullScreen`, orientation- and idiom-derived layout
3. **Fixed-canvas assumptions** – cached window geometry, hardcoded device-size constants
4. **Rendering surfaces** – Metal `drawableSize` and SpriteKit scale modes without live-resize handling
5. **iPhone Mirroring input** – custom gestures missing scroll-type masks or making touch-type assumptions
6. **iPhone Duo readiness** – per-side safe-area math, hand-built bars that can't move to the side, and window requests without error handling
7. **Completeness** – minimum window size, resize throttling, per-scene state restoration, multi-window opt-in, Face ID under iPhone Mirroring (the companion-capable authentication policy), and collection layouts derived from the layout environment

## Usage

```
/axiom:audit resize
```

In Cursor and Pi the command is `/axiom-audit resize`. In Codex, ask for the `axiom-audit-resize` skill. You can also just ask your assistant to check your app for window-resizing readiness.

## Related

- [resize-auditor](/agents/resize-auditor) – The agent that powers this command
- [UIKit Modernization](/skills/ui-design/uikit-modernization) – The migration content behind every fix
- [audit-swiftui-layout](/commands/ui-design/audit-swiftui-layout) – The SwiftUI-side layout audit; run both on mixed codebases
