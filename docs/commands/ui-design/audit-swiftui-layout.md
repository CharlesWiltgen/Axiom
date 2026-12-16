---
name: audit-swiftui-layout
description: Scan SwiftUI layouts for GeometryReader misuse, deprecated screen APIs, hardcoded breakpoints, identity loss
---

# /axiom:audit swiftui-layout

Scan SwiftUI layout code for patterns that break across device sizes or cause unexpected re-layouts.

## What This Command Does

Launches the **swiftui-layout-auditor** agent to flag layout patterns that look fine on the developer's simulator but break on iPad, landscape, Dynamic Type at maximum, or split-screen multitasking.

## What It Checks

1. **GeometryReader misuse** – a `GeometryReader` in a stack with no `.frame()`, nested readers, and readers used only for percentage sizing that `containerRelativeFrame` handles
2. **Screen and device-orientation APIs** – `UIScreen.main` (deprecated in iOS 26) and `UIDevice.current.orientation`, which describe the whole screen or the physical device rather than your window, so they're wrong under multitasking and window resizing
3. **UIRequiresFullScreen** – the deprecated Info.plist key, which no longer opts an app out of resizing
4. **Hardcoded breakpoints** – magic-number widths instead of `horizontalSizeClass` or `ViewThatFits`
5. **Size class as orientation** – `horizontalSizeClass` compared to infer portrait or landscape
6. **Identity loss** – conditional `HStack`/`VStack` swaps that destroy and recreate child views, losing animation continuity
7. **Controls under `.ignoresSafeArea()`** – buttons and other controls extended under the status bar, the Dynamic Island, or window controls, where people can't reach them
8. **Hand-built toolbar rows** – rows of action buttons pinned to an edge instead of `.toolbar`, which can't join overflow or move to the side on iPhone Duo

## Usage

```
/axiom:audit swiftui-layout
```

In Cursor and Pi the command is `/axiom-audit swiftui-layout`. In Codex, ask for the `axiom-audit-swiftui-layout` skill. You can also just ask your assistant to check your SwiftUI layouts for adaptivity problems.

## Related

- [swiftui-layout-auditor](/agents/swiftui-layout-auditor) – The agent that powers this command
- [swiftui-layout-ref](/reference/swiftui-layout-ref) – SwiftUI layout reference
