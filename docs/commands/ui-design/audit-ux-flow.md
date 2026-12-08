---
name: audit-ux-flow
description: Scan SwiftUI/UIKit flows for dead-end views, dismiss traps, buried CTAs, missing empty/loading/error states
---

# audit-ux-flow

Scan user-flow code for journey defects that lead to abandonment or stuck states.

## What This Command Does

Launches the **ux-flow-auditor** agent to find places where users get stuck — sheets without dismiss buttons, screens with no path forward, primary actions hidden three taps deep, missing states for empty/loading/error conditions.

## What It Checks

1. **Dead-end views** – navigation destinations with no action, onward navigation, or completion state
2. **Dismiss traps** – a `.fullScreenCover`, or a `.sheet` with `.interactiveDismissDisabled(true)`, that has no dismiss control; alerts and confirmation dialogs with no cancel action
3. **Buried CTAs** – a primary action below the fold, in a secondary toolbar placement, or only inside a `Menu` or `DisclosureGroup`
4. **Missing empty/loading/error states** – list views that show blank when empty, no spinner during fetch, no recovery from network error
5. **Accessibility dead ends** – flows that work for sighted users but fail VoiceOver navigation

CRITICAL and HIGH findings include an Urgency × Blast-Radius × Fix-Effort × ROI rating to help prioritize fixes.

## Related Agent

- [ux-flow-auditor](/agents/ux-flow-auditor) – The agent that powers this command
