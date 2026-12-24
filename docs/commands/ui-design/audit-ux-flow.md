---
name: audit-ux-flow
description: Scan SwiftUI/UIKit flows for dead-end views, dismiss traps, buried CTAs, missing empty/loading/error states
---

# /axiom:audit ux-flow

Scan user-flow code for journey defects that lead to abandonment or stuck states.

## What This Command Does

Launches the **ux-flow-auditor** agent to find places where users get stuck — sheets without dismiss buttons, screens with no path forward, primary actions buried below the fold or inside menus, missing states for empty/loading/error conditions.

## What It Checks

1. **Dead-end views** – navigation destinations with no action, onward navigation, or completion state
2. **Dismiss traps** – a `.fullScreenCover`, or a `.sheet` with `.interactiveDismissDisabled()`, that has no dismiss control; alerts whose only actions commit to something, since an alert gets no default cancel action
3. **Buried CTAs** – a primary action below the fold, in a secondary toolbar placement, or only inside a `Menu` or `DisclosureGroup`
4. **Promise-scope mismatch** – titles and link labels that don't match the screen they open
5. **Deep link dead ends** – links that open a missing or blank item with no fallback
6. **Missing empty/loading/error states** – list views that show blank when empty, no spinner during fetch, no recovery from network error
7. **Accessibility dead ends** – flows that work for sighted users but fail VoiceOver navigation
8. **Onboarding gaps** – long first-launch flows, or sign-up before the app shows any value
9. **Broken data paths** – `.constant()` bindings in production, environment values never provided
10. **Platform parity gaps** – no iPad split view, size-class adaptation or landscape layout

CRITICAL and HIGH findings are rated for urgency, blast radius (how many users they affect) and fix effort (small, medium or large), and sorted by urgency, then blast radius.

## Usage

```
/axiom:audit ux-flow
```

In Cursor and Pi the command is `/axiom-audit ux-flow`. In Codex, ask for the `axiom-audit-ux-flow` skill. You can also just ask your assistant to check your app for UX dead ends.

## Related

- [ux-flow-auditor](/agents/ux-flow-auditor) – The agent that powers this command
