# resize-auditor

Scans UIKit code, Info.plist, and the scene manifest for assumptions that can break layout or block launch under iOS 27's resizable window model.

## What It Does

- Detects launch-blocking configuration: app-delegate-only lifecycle (no scene delegate), which no longer launches when built against the iOS 27 SDK
- Finds deprecated geometry sources — `UIScreen.main` bounds/scale, `UIRequiresFullScreen`, orientation- and idiom-derived layout
- Flags cached window geometry and hardcoded device-size constants
- Checks rendering surfaces (Metal `drawableSize`, SpriteKit scale modes) for live-resize handling
- Checks iPhone Mirroring input compatibility (scroll-type masks, touch-type assumptions in custom gestures)
- Checks iPhone Duo readiness — per-side safe-area math, hand-built bars that can't move to the side, and window requests without error handling
- Reasons about completeness: minimum window size, resize throttling, per-scene state restoration, multi-window opt-in
- Produces a Resize Readiness Score (RESIZE-READY / PARTIAL / FIXED-CANVAS)
- Recommends validating the fixes with a scoped `axui resize sweep` on a simulator that supports app resizing, which records effective sizes, a capture for each breakpoint, and any requested identifier assertion

## How to Use

**Natural language:**
- "Audit my app for screen resizing support"
- "Is my app ready for resizable windows on iOS 27?"
- "Check whether my app will work in iPhone Mirroring"
- "Is my app ready for iPhone Duo?"

**Explicit command:**
```bash
/axiom:audit resize
```

## Related

- [UIKit Modernization](/skills/ui-design/uikit-modernization) – the migration content behind every fix: scene lifecycle, geometry replacements, Mirroring compatibility
- [UIKit Adaptive Layout](/skills/ui-design/uikit-adaptive-layout) – building the layouts that pass this audit
- [swiftui-layout-auditor](/agents/swiftui-layout-auditor) – the SwiftUI-side counterpart; run both on mixed codebases
- [spritekit-auditor](/agents/spritekit-auditor) – deeper SpriteKit findings beyond the resize strategy
- [iPhone Duo](/skills/ui-design/iphone-duo) – the adaptation rules behind the Duo checks
- [axui Reference](/reference/axui-ref) – running a scoped simulator resize sweep and verifying restoration
