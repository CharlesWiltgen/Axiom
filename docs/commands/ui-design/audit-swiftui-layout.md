---
name: audit-swiftui-layout
description: Scan SwiftUI layouts for GeometryReader misuse, deprecated screen APIs, hardcoded breakpoints, identity loss
---

# audit-swiftui-layout

Scan SwiftUI layout code for patterns that break across device sizes or cause unexpected re-layouts.

## What This Command Does

Launches the **swiftui-layout-auditor** agent to flag layout patterns that look fine on the developer's simulator but break on iPad, landscape, Dynamic Type at maximum, or split-screen multitasking.

## What It Checks

1. **GeometryReader misuse** – a `GeometryReader` in a stack with no `.frame()`, nested readers, and readers used only for percentage sizing that `containerRelativeFrame` handles
2. **Deprecated screen APIs** – `UIScreen.main` and `UIDevice.current.orientation`, which return stale values under multitasking and window resizing
3. **Hardcoded breakpoints** – magic-number widths instead of `horizontalSizeClass` or `ViewThatFits`
4. **Identity loss** – conditional `HStack`/`VStack` swaps that destroy and recreate child views, losing animation continuity
5. **Controls under `.ignoresSafeArea()`** – buttons and other controls extended under the status bar, the Dynamic Island, or window controls, where people can't reach them

## Related Agent

- [swiftui-layout-auditor](/agents/swiftui-layout-auditor) – The agent that powers this command
- [swiftui-layout-ref](/reference/swiftui-layout-ref) – SwiftUI layout reference
