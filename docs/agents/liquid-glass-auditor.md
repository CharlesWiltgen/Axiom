# liquid-glass-auditor

Scans SwiftUI codebases for Liquid Glass adoption opportunities AND adoption-completeness gaps — both surfaces where the Liquid Glass visual treatment isn't yet applied (old `UIBlurEffect`/`NSVisualEffectView`/`.material`, custom floating views without glass, positionally placed toolbar actions, search bars in old positions) and adoption issues like wrong variant for content type (Regular vs Clear), nested glass causing visual muddiness, an app-wide `UIDesignRequiresCompatibility` opt-out, and missing accessibility re-check after glass adoption.

## Project Formats and Settings

The auditor finds your project in either format (`project.pbxproj` or the newer `project.xcproj`), including nested projects, and reads its build settings and `.xcconfig` files. It doesn't run Xcode, so settings it can't confirm are reported as declared rather than resolved, and a finding names a target only when that target's file membership confirms it compiles the file.

## Note on Audit Framing

Unlike safety-oriented auditors, this agent surfaces **adoption opportunities**, not bugs. A pre-adoption codebase isn't broken — it's pre-adoption. The Health Score reflects adoption progress (NOT ADOPTED → PARTIAL → ADOPTED), and findings are ranked by user-visible impact rather than danger.

## What It Does

- Detects 8 known adoption patterns: legacy `UIBlurEffect`/`NSVisualEffectView`/`.material` on floating surfaces; sheet toolbars that place Save/Cancel by position instead of `.confirmationAction`/`.cancellationAction`; custom floating views without glass; tab-based apps where search is a primary action but has no `Tab(role: .search)` tab; nested glass-on-glass layering; prominent buttons that need a semantic tint; custom tappable glass without `.glassEffect(.regular.interactive())`; and custom bars pinned over scrolling content with `.overlay`, a `ZStack`, or `.safeAreaInset` instead of `safeAreaBar`
- Flags an app-wide `UIDesignRequiresCompatibility` opt-out, which hides adoption from iOS 26 users and stops applying on iOS 27 once the app builds with the 27 SDK
- Identifies adoption-completeness gaps (Clear variant chosen for media-overlay surfaces, accessibility contrast re-check after glass adoption, flattened nesting, `Tab(role: .search)` for tab apps, semantic placement of commit and dismiss actions, mixed `.material` + `.glassEffect()` reviewed for consistency, interactive glass on tappable surfaces, glass-adoption rubric for consistency)
- Correlates findings that compound priority (glass over media + Regular variant = a candidate for Clear (with a dimming layer over bright media), glass adoption + no accessibility re-check = potential WCAG regression, nested glass = visual mud, compatibility opt-out + any opportunity = unreviewed design change on the first 27-SDK build)
- Produces a Liquid Glass Adoption Health Score (ADOPTED / PARTIAL / NOT ADOPTED — adoption progress, not danger)

## How to Use

**Natural language:**

- "Can you check my app for Liquid Glass adoption opportunities?"
- "I'm updating my app to iOS 26, what UI improvements can I make?"
- "Review my SwiftUI code for Liquid Glass patterns"
- "I have old UIBlurEffect code, should I migrate to Liquid Glass?"

**Explicit command:**

```bash
/axiom:audit liquid-glass
```

## Related

- **liquid-glass** skill (axiom-design) – design intent, component guidance, when to use Regular vs Clear variants, and the `UIDesignRequiresCompatibility` opt-out
- **liquid-glass-ref** skill (axiom-design) – comprehensive app-wide adoption guide and API reference
- **accessibility-auditor** agent – overlaps on contrast regression after glass adoption (re-run after migration)
- **swiftui-performance-analyzer** agent – overlaps on nested-glass frame-time impact on older devices
- **modernization-helper** agent – overlaps on adjacent modernization (`ObservableObject` → `Observable`, `@StateObject` → `@State`)
- **axiom-build** skills – overlaps on deployment-target and availability gating
- **health-check** agent – includes liquid-glass-auditor in project-wide scans
