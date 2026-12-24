---
name: audit-accessibility
description: Scan your Swift code for accessibility problems — VoiceOver labels, Dynamic Type, color contrast, touch targets, Reduce Motion and keyboard navigation — with file:line references and WCAG levels
---

# /axiom:audit accessibility

Scans your SwiftUI and UIKit code for the problems that stop people with disabilities from using your app, and reports each finding with its file, line, severity and WCAG guideline. The command launches the accessibility-auditor agent, which only reads your code; it never changes it.

## When to Use

Run this command when:
- You're preparing an App Store submission, or filling in Accessibility Nutrition Labels: the findings show where a VoiceOver, Larger Text, Sufficient Contrast, Differentiate Without Color Alone or Reduced Motion claim isn't supported yet
- You've added custom controls, gestures or animations
- Users report VoiceOver or text-size problems
- You've adopted custom fonts
- You're preparing a release

## What It Checks

### Eight Known Anti-Patterns

| Pattern | Severity | What it looks for |
|---------|----------|-------------------|
| Missing VoiceOver labels | Critical in a common task, High elsewhere | Buttons and images with no `accessibilityLabel` |
| Fixed font sizes | High | `.font(.system(size:))` and `UIFont.systemFont(ofSize:)` that don't scale with Dynamic Type |
| Custom font scaling | High | UIKit custom fonts without `UIFontMetrics`, and SwiftUI `.custom(_:fixedSize:)` |
| Color contrast | High | Low-contrast text, and color used as the only signal |
| Layout scaling | Medium | Fixed padding and spacing with no `@ScaledMetric` |
| Touch targets | Medium | Tappable elements smaller than the platform's default control size (44×44 points on iOS, iPadOS and watchOS, 28×28 on macOS, 60×60 on visionOS, 66×66 on tvOS) |
| Reduce Motion | Medium | Animations that ignore the Reduce Motion setting |
| Keyboard navigation | Medium | Missing keyboard shortcuts and focus on iPadOS and macOS |

The agent reads the surrounding code for every match before reporting it, so decorative images hidden from VoiceOver, images given a `label:`, `Image(systemName:)` beside visible text (an icon-only button is still flagged), `.swipeActions` (exposed through the Actions rotor) and sizes driven by `@ScaledMetric` aren't flagged.

### What's Missing

Beyond the known patterns, the agent maps the app's screens and controls, then looks for what's absent:
- Flows VoiceOver users can't complete, such as gesture-only actions with no `accessibilityAction`
- Custom-drawn views that expose nothing to assistive technologies
- Sheets and alerts that leave VoiceOver focus behind
- Meaningful images marked as decorative
- Screens that break at the largest accessibility text sizes
- Findings that combine into something worse, such as an unlabeled button in a purchase flow

## Usage

```
/axiom:audit accessibility
```

In Cursor and Pi the command is `/axiom-audit accessibility`. In Codex, ask for the `axiom-audit-accessibility` skill. You can also just ask your assistant to check your app for accessibility issues.

The report includes:
- An accessibility surface map: the app's screens, custom controls and gestures
- Issue counts by severity
- An accessibility health score of **COMPLIANT**, **GAPS**, or **NON-COMPLIANT**, with the number of unlabeled controls and how many are in common tasks, Dynamic Type coverage, and violation counts for WCAG levels A, AA and AAA
- Each issue with its `file:line`, WCAG guideline, impact, and a code fix
- A testing checklist for VoiceOver, the largest text size, Reduce Motion and keyboard navigation

When a category has more than 50 issues, the report shows the top 10 and the total. The audit reads source code only; to check speech and settings on a running simulator, use [simulator-tester](/agents/simulator-tester).

## Example Output

An excerpt, in the agent's report format:

```markdown
## Accessibility Health Score

| Metric | Value |
|--------|-------|
| VoiceOver labels | 42 interactive elements, 1 unlabeled, 1 of those in common tasks |
| WCAG Level A | 1 violation |
| WCAG Level AA | 1 violation |
| **Health** | **NON-COMPLIANT** |

## Issues by Severity

### [CRITICAL/HIGH] Missing VoiceOver Labels: Add-to-cart button has no label
**File**: ProductCard.swift:42
**Phase**: 4: Compound
**WCAG**: 4.1.2 Name, Role, Value (Level A)
**Issue**: An icon-only button in the purchase flow has no `accessibilityLabel`
**Impact**: VoiceOver users can't add items to the cart
**Fix**: `.accessibilityLabel("Add to cart")`

### [HIGH/HIGH] Fixed Font Sizes: Price label uses a fixed 17-point font
**File**: PriceLabel.swift:18
**Phase**: 2: Detection
**WCAG**: 1.4.4 Resize Text (Level AA)
**Issue**: `.font(.system(size: 17))` doesn't scale with Dynamic Type
**Impact**: The price stays small at larger text sizes
**Fix**: `.font(.body)`
```

## Related

- [accessibility-auditor](/agents/accessibility-auditor) – The agent this command runs
- [accessibility-diag](/diagnostic/accessibility-diag) – Fixing each kind of finding, and verifying the result with VoiceOver and Accessibility Inspector
- [typography-ref](/reference/typography-ref) – Text styles and Dynamic Type, for the font findings
- [ux-flow-auditor](/agents/ux-flow-auditor) – Finds dead ends and dismiss traps, which also strand VoiceOver users
- [health-check](/agents/health-check) – Runs this audit together with every other relevant auditor
