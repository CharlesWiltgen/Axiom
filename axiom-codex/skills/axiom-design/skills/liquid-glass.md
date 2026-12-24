
# Liquid Glass — Apple's New Material Design System

## When to Use This Skill

Use when:
- Implementing Liquid Glass effects in your app
- Reviewing existing UI for Liquid Glass adoption opportunities
- Debugging visual artifacts with Liquid Glass materials
- Optimizing Liquid Glass performance
- **Requesting expert review of Liquid Glass implementation**
- Understanding when to use Regular vs Clear variants
- Troubleshooting tinting, legibility, or adaptive behavior issues

#### Related Skills
- Use `axiom-design (skills/liquid-glass-ref.md)` for comprehensive app-wide adoption guidance (app icons, controls, navigation, menus, windows, platform considerations)

## Example Prompts

- "How is Liquid Glass different from blur effects? Should I adopt it?"
- "My lensing effect looks like a regular blur. What am I missing?"
- "Liquid Glass looks odd on iPad vs iPhone. How do I adjust?"
- "How do I ensure text contrast on top of Liquid Glass?"
- "What are the expert criteria for reviewing a Liquid Glass implementation?"

---

## What is Liquid Glass?

Liquid Glass is Apple's next-generation material design system introduced at WWDC 2025. It represents a significant evolution from previous materials (Aqua, iOS 7 blurs, Dynamic Island) by creating a new digital meta-material that:

- **Dynamically bends and shapes light** (lensing) rather than scattering it
- **Moves organically** like a lightweight liquid, responding to touch and app dynamism
- **Adapts automatically** to size, environment, content, and light/dark modes
- **Unifies design language** across Apple platforms (iOS, iPadOS, macOS, tvOS, watchOS). The SwiftUI `glassEffect` API is unavailable on visionOS, which has its own glass material

**Core Philosophy**: Liquid Glass complements the evolution of rounded, immersive screens with rounded, floating forms that feel natural to touch interaction while letting content shine through.

---

## Visual Properties

### 1. Lensing (Primary Visual Characteristic)

Liquid Glass defines itself through **lensing** — warping and bending light to communicate presence, motion, and form. Elements materialize in/out by modulating light bending (not fading). Controls feel ultra-lightweight yet visually distinguishable.

### 2. Motion & Fluidity

- Responds to interaction by flexing with light
- Gel-like flexibility communicates transient, malleable nature
- Elements lift into Liquid Glass on interaction (controls)
- Dynamic morphing between app states as a singular floating plane

### 3. Adaptive Behavior

Liquid Glass **continuously adapts** without fixed light/dark appearance:
- Shadows intensify when text scrolls underneath; tint shifts for legibility
- Small elements (navbars) independently flip light/dark; large elements (menus, sidebars) don't flip but adapt depth
- Ambient environment subtly spills onto surface

---

## Implementation Guide

### Basic API Usage

#### The `glassEffect` Modifier

`glassEffect`, `Glass`, and `GlassEffectContainer` live in SwiftUICore (re-exported by `import SwiftUI`). There is a single overload: `glassEffect(_ glass: Glass = .regular, in shape: some Shape = DefaultGlassEffectShape())`.

```swift
// Basic usage — glass in the default shape (capsule-like)
Text("Hello")
    .glassEffect()

// Custom shape
Text("Hello")
    .glassEffect(in: RoundedRectangle(cornerRadius: 12))

// Interactive glass — interactive() and tint() are methods on Glass,
// NOT standalone view modifiers
Button("Tap Me") { /* action */ }
    .glassEffect(.regular.interactive())
```

`Glass` has exactly three base values — `.regular`, `.clear`, `.identity` — plus the chainable instance methods `.tint(_ color: Color?)` and `.interactive(_ isEnabled: Bool = true)`. There are no material-named variants (no `.thin`/`.thick`).

For buttons, prefer the dedicated glass button styles over a raw `glassEffect`:

```swift
Button("Add") { }.buttonStyle(.glass)            // GlassButtonStyle
Button("Buy") { }.buttonStyle(.glassProminent)   // GlassProminentButtonStyle
Button("Tag") { }.buttonStyle(.glass(.regular.tint(.blue)))  // tinted glass
```

**Automatic Adoption**: Standard controls get Liquid Glass automatically when you build; no code changes needed.

### Variants: Regular vs Clear

**CRITICAL DECISION**: Never mix Regular and Clear in the same interface.

#### Regular Variant (Default — Most Cases)

Most versatile. Full adaptive effects, automatic legibility, works in any size over any content. Use for navigation bars, tab bars, toolbars, buttons, menus, sidebars.

#### Clear Variant (Special Cases Only)

Permanently more transparent, no adaptive behaviors. Over bright content, add a dark **dimming layer** (HIG: 35% opacity) beneath it for legibility. Content that is already dark enough needs none, and neither do AVKit's standard playback controls, which provide their own.

**Use ONLY when ALL three conditions are met**:
1. Element is over **media-rich content**
2. Content layer won't be negatively affected by **dimming layer**
3. Content above glass is **bold and bright**

Using Clear without meeting all three conditions results in poor legibility. See `axiom-design (skills/liquid-glass-ref.md)` for implementation examples.

---

## Layered System Architecture

Liquid Glass is composed of four layers working together:

1. **Highlights** — Light sources produce highlights responding to geometry; some respond to device motion
2. **Shadows** — Content-aware: stronger over text, weaker over light backgrounds
3. **Internal Glow** — Material illuminates from within on interaction; spreads to nearby glass elements
4. **Adaptive Tinting** — Multiple layers adapt together to maintain hierarchy; all built-in automatically

---

## Scroll Edge Effects

Scroll edge effects dissolve content into background as it scrolls, lifting glass above moving content. Use `.scrollEdgeEffectStyle(.hard, for: .top)` when pinned accessory views exist (e.g., column headers) for extra visual separation. See `axiom-design (skills/liquid-glass-ref.md)` for full API details.

---

## Tinting & Color

Liquid Glass introduces **adaptive tinting** — selecting a color generates tones mapped to content brightness underneath, inspired by colored glass in reality. Compatible with all glass behaviors (morphing, adaptation, interaction).

### Tinting Rules

```swift
// ✅ Tint primary actions only — tint the glass material via Glass.tint()
Button("View Bag") { }.glassEffect(.regular.tint(.red))

// ❌ Don't tint everything — when everything is tinted, nothing stands out
VStack {
    Button("Action 1") { }.glassEffect(.regular.tint(.blue))
    Button("Action 2") { }.glassEffect(.regular.tint(.green))  // No hierarchy
}

// ❌ Solid fills break Liquid Glass character
Button("Action") { }.background(.red)  // Opaque, wrong

// ✅ Tint the glass instead of solid fills
Button("Action") { }.glassEffect(.regular.tint(.red))  // Grounded in environment
```

Reserve tinting for primary UI actions. Use color in the content layer for overall app color scheme.

---

## Legibility & Contrast

SwiftUI automatically uses **vibrant text and tint colors** within glass effects — no manual adjustment needed. Small elements (navbars, tabbars) flip light/dark for discernibility. Large elements (menus, sidebars) adapt but don't flip (too distracting for large surface area). Symbols/glyphs mirror glass behavior and maximize contrast automatically.

Use custom tint colors selectively for distinct functional purpose (e.g., `.tint(.orange)` on a single toolbar button for emphasis).

---

## Accessibility

Liquid Glass offers several accessibility features that modify material **without sacrificing its magic**:

### Reduced Transparency
- Makes Liquid Glass frostier
- Obscures more content behind it
- Applied automatically when system setting enabled

### Increased Contrast
- Makes elements predominantly black or white
- Highlights with contrasting border
- Applied automatically when system setting enabled

### Reduced Motion
- Decreases intensity of effects
- Disables elastic properties
- Applied automatically when system setting enabled

**Developer Action Required**: None - all features available automatically when using Liquid Glass.

---

## Performance Considerations

### View Hierarchy Impact

**Concern**: Liquid Glass rendering cost in complex view hierarchies

**Guidance** (Apple, "Applying Liquid Glass to custom views"):
- Put views that have their own `glassEffect` in one `GlassEffectContainer`; it gives the best rendering performance
- Too many containers, or too many effects outside a container, can degrade performance
- Limit how many glass effects are onscreen at the same time

**Optimization**:
```swift
// ❌ Stacked glass, with no container
ZStack {
    GlassContainer1()
        .glassEffect()
    ZStack {
        GlassContainer2()
            .glassEffect()
        // More nesting...
    }
}

// ✅ Side by side in one container
GlassEffectContainer {
    VStack {
        GlassContainer1()
            .glassEffect()

        GlassContainer2()
            .glassEffect()
    }
}
```

### Rendering Costs

- Don't animate Liquid Glass elements unnecessarily
- Profile with Instruments if experiencing performance issues

---

## Testing Liquid Glass

Test across these configurations:
- Light/dark modes
- Reduced Transparency enabled
- Increased Contrast enabled
- Reduced Motion enabled
- Dynamic Type (larger text sizes)
- Content scrolling (verify scroll edge effects)
- Right-to-left languages

See `axiom-testing (skills/ui-testing.md)` for UI testing patterns, including accessibility audits and screenshot capture.

---

## Design Review Pressure: Defending Your Implementation

### The Problem

Under design review pressure, you'll face requests to:
- "Use Clear variant everywhere — Regular is too opaque"
- "Glass on all controls for visual cohesion"
- "More transparency to let content shine through"

These sound reasonable. **But they violate the framework.** Your job: defend using evidence, not opinion.

### Red Flags — Designer Requests That Violate Skill Guidelines

If you hear ANY of these, **STOP and reference the skill**:

- ❌ **"Use Clear everywhere"** – Clear requires three specific conditions, not design preference
- ❌ **"Glass looks better than fills"** – Correct layer (navigation vs content) trumps aesthetics
- ❌ **"Users won't notice the difference"** – Clear variant fails legibility tests in low-contrast scenarios
- ❌ **"Stack glass on glass for consistency"** – Explicitly prohibited; use fills instead
- ❌ **"Apply glass to Lists for sophistication"** – Lists are content layer; causes visual confusion

### How to Push Back Professionally

#### Step 1: Show the Framework

```
"I want to make this change, but let me show you Apple's guidance on Clear variant.
It requires THREE conditions:

1. Media-rich content background
2. Content that can take a dimming layer, needed wherever it's bright
3. Bold, bright controls on top

Let me show which screens meet all three..."
```

#### Step 2: Demonstrate the Risk

Open the app on a device. Show:
- Clear variant in low-contrast scenario (unreadable)
- Regular variant in same scenario (legible)

#### Step 3: Offer Compromise

```
"Clear can work beautifully in these 6 hero sections where all three conditions apply.
Regular handles everything else with automatic legibility. Best of both worlds."
```

#### Step 4: Document the Decision

If overruled (designer insists on Clear everywhere):

```
Slack message to PM + designer:

"Design review decided to use Clear variant across all controls.
Important: Clear variant requires legibility testing in low-contrast scenarios
(bright sunlight, dark content). If we see accessibility issues after launch,
we'll need an expedited follow-up. I'm flagging this proactively."
```

#### Why this works
- You're not questioning their taste (you like Clear too)
- You're raising accessibility/legibility risk
- You're offering a solution that preserves their vision in hero sections
- You're documenting the decision (protects you post-launch)

### Real-World Example: App Store Launch Blocker (36-Hour Deadline)

#### Scenario
- 36 hours to launch
- Chief designer says: "Clear variant everywhere"
- Client watching the review meeting
- You already implemented Regular per the skill

#### What to do

```swift
// In the meeting, demo side-by-side:

// Regular variant (current implementation)
NavigationBar()
    .glassEffect() // Automatic legibility

// Clear variant (requested)
NavigationBar()
    .glassEffect(.clear) // Needs a dimming layer below it over bright content

// Show the three-condition checklist
// Demonstrate which screens pass/fail
// Offer: Clear in hero sections, Regular elsewhere
```

#### Result
- 30-minute compromise demo
- 90 minutes to implement changes
- Launch on schedule with optimal legibility
- No post-launch accessibility complaints

### When to Accept the Design Decision (Even If You Disagree)

Sometimes designers have valid reasons to override the skill. Accept if:

- [ ] They understand the three-condition framework
- [ ] They're willing to accept legibility risks
- [ ] You document the decision in writing
- [ ] They commit to monitoring post-launch feedback

#### Document in Slack

```
"Design review decided to use Clear variant [in these locations].
We understand this requires:
- All three conditions met: [list them]
- Potential legibility issues in low-contrast scenarios
- Accessibility testing across brightness levels

Monitoring plan:
- Gather user feedback first 48 hours
- Run accessibility audit
- Have fallback to Regular variant ready for push if needed"
```

This protects both of you and shows you're not blocking - just de-risking.

---

## Expert Review Checklist

When reviewing Liquid Glass implementation (your code or others'), check:

### 1. Material Appropriateness
- [ ] Is Liquid Glass used only on navigation layer (not content)?
- [ ] Are standard controls getting glass automatically (no custom backgrounds overriding them)?
- [ ] Is glass avoided on glass situations?

### 2. Variant Selection
- [ ] Is Regular variant used for most cases?
- [ ] If Clear variant used, do all three conditions apply?
  - [ ] Over media-rich content?
  - [ ] Dimming layer acceptable?
  - [ ] Content above is bold and bright?
- [ ] Are Regular and Clear never mixed in same interface?

### 3. Legibility & Contrast
- [ ] Are primary actions selectively tinted (not everything)?
- [ ] Is color used in content layer for overall app color scheme?
- [ ] Are solid fills avoided on glass elements?
- [ ] Do elements maintain legibility on various backgrounds?

### 4. Layering & Hierarchy
- [ ] Are content intersections avoided in steady states?
- [ ] Are elements on top of glass using fills/transparency (not glass)?
- [ ] Is visual hierarchy clear (navigation layer vs content layer)?

### 5. Scroll Edge Effects
- [ ] Are scroll edge effects applied where Liquid Glass meets scrolling content?
- [ ] Is hard style used for pinned accessory views?

### 6. Accessibility
- [ ] Does implementation work with Reduced Transparency?
- [ ] Does implementation work with Increased Contrast?
- [ ] Does implementation work with Reduced Motion?
- [ ] Are interactive elements hittable in all configurations?

### 7. Performance
- [ ] Are custom glass views grouped in a `GlassEffectContainer`?
- [ ] Are glass elements animated only when necessary?

---

## Common Mistakes & Solutions

### Glass Placement Errors

```swift
// ❌ Glass on content layer — competes with navigation
List(landmarks) { landmark in
    LandmarkRow(landmark).glassEffect()
}

// ✅ Glass on navigation layer only. The toolbar supplies it, so don't add
// .glassEffect() to its items: that stacks glass on glass
.toolbar {
    ToolbarItem { Button("Add") { } }
}

// ❌ Clear over bright media without dimming — poor legibility
ZStack {
    VideoPlayer(player: player)
    PlayButton().glassEffect(.clear)
}

// ✅ Clear with dimming layer
ZStack {
    VideoPlayer(player: player)
        .overlay(.black.opacity(0.35))
    PlayButton().glassEffect(.clear)
}
```

### Over-Tinting

Tint primary action only. When everything is tinted, nothing stands out.

### Static Material Expectations

Don't hardcode shadows or fixed opacity. Embrace adaptive behavior — test across light/dark modes and backgrounds.

---

## Troubleshooting

### Visual Artifacts

**Issue**: Glass appears too transparent or invisible

**Check**:
1. Are you using Clear variant? (Switch to Regular if inappropriate)
2. Is background content extremely light or dark? (Glass adapts - this may be correct behavior)
3. Is Reduced Transparency enabled? (Check accessibility settings)

**Issue**: Glass appears opaque or has harsh edges

**Check**:
1. Are you using solid fills on glass? (Remove, use tinting)
2. Is Increased Contrast enabled? (Expected behavior)
3. Does the shape have sharp corners? (Glass shows creases at them; round them)

### Dark Mode Issues

**Issue**: Glass doesn't flip to dark style on dark backgrounds

**Check**:
1. Is element large (menu, sidebar)? (Large elements don't flip - by design)
2. Is background actually dark? (Use Color Picker to verify)
3. Are you overriding appearance? (Remove `.preferredColorScheme()` if unintended)

**Issue**: Content on glass not legible in dark mode

**Fix**:
```swift
// Let SwiftUI handle contrast automatically
Text("Label")
    .foregroundStyle(.primary) // ✅ Adapts automatically

// Don't hardcode colors
Text("Label")
    .foregroundColor(.black) // ❌ Won't adapt to dark mode
```

### Performance Issues

**Issue**: Scrolling feels janky with Liquid Glass

**Debug**:
1. Profile with Instruments (see `axiom-swiftui` performance reference)
2. Check for excessive view body updates
3. Group custom glass views in a `GlassEffectContainer`, and reduce how many are onscreen at once
4. Verify not applying glass to content layer, such as one effect per list row

**Issue**: Animations stuttering

**Check**:
1. Are many glass shapes animating at once?
2. Profile with SwiftUI Instrument for long view updates
3. Consider reducing glass usage if critical path

---

## Known iOS 26 Limitations

Documented platform behaviors with no reliable fix from user code as of iOS 26.0/26.1 — not implementation mistakes. Listed here so you don't burn time chasing fixes that don't exist.

### SwiftUI TabView / nav bar floating pill stuck in wrong glass variant

**Symptom**: The floating tab-bar or nav-bar pill renders in the darker scroll-edge variant on cold start, after a navigation pop-back, or after a tab switch — then snaps to the correct lighter variant only after a ~1pt physical scroll triggers an appearance-state transition. Most visible against bright, saturated backgrounds (e.g. a teal `#129487`); effectively imperceptible in dark mode.

**Status**: Documented on iOS 26.0; no reliable fix from user code as of iOS 26.0/26.1. On iOS 26.5 only the tab-switch case remains, intermittently, and the pill then looks brighter than normal, not darker; iOS 27.3 doesn't show the problem. The new SwiftUI floating pill resists both `.toolbarBackground` and `UIAppearance` overrides.

**Workarounds** (tradeoffs, not fixes):
- Match the launch-screen color to your app background — papers over the cold-start flash only; does nothing for the pop-back or tab-switch cases.
- Set `UIDesignRequiresCompatibility=true` — forces the pre-Liquid-Glass appearance but disables Liquid Glass app-wide (heavy hammer; in an app built with Xcode 27.3 it takes effect only on OS 26, and OS 27 ignores it; see the UIDesignRequiresCompatibility section under Backward Compatibility below).

**Do not reach for `UITabBar.appearance()`**: `UITabBar.appearance().standardAppearance` was the long-standing escape hatch for forcing SwiftUI `TabView` bar appearance. On iOS 26's floating pill this bridge is unreliable — the new render path does not consistently honor the proxy — so it is a dead end here, not a workaround.

`.toolbarBackground(_:for: .tabBar)` doesn't color the floating tab bar on iPhone (iOS 26.5 and 27.3), whether it is on the TabView or on a tab's content. `.toolbarColorScheme(_:for: .tabBar)` on each tab's content does change the bar, and `.tint(_:)` on the TabView colors the selected item. Neither fixes the wrong-variant bug above.

---

## Migration from Previous Materials

### From UIBlurEffect / NSVisualEffectView

**Before** (UIKit):
```swift
let blurEffect = UIBlurEffect(style: .systemMaterial)
let blurView = UIVisualEffectView(effect: blurEffect)
view.addSubview(blurView)
```

**After** (SwiftUI with Liquid Glass):
```swift
ZStack {
    // Content
}
.glassEffect()
```

**Benefits**: Automatic adaptation (no manual style switching), platform-appropriate appearance, accessibility features included. For a response to touch and pointer, use `.glassEffect(.regular.interactive())`.

Convert only blurs behind controls and navigation. A blur in the content layer stays a standard material (HIG Materials).

### From Custom Materials

1. **Try Liquid Glass first** — may provide desired effect automatically
2. **Evaluate Regular vs Clear** — Clear may match custom transparency needs
3. **Test across configurations** — Liquid Glass adapts automatically

**When to keep custom materials**: Specific artistic effect not achievable with Liquid Glass, or non-standard UI paradigm incompatible with Liquid Glass principles.

### UIKit + SwiftUI Interop

When migrating incrementally, glass effects apply per-framework:
- SwiftUI views get `.glassEffect()`, grouped with `GlassEffectContainer` (note: `glassBackgroundEffect()` is a visionOS-only API, not available on iOS/macOS)
- UIKit views use `UIVisualEffectView(effect: UIGlassEffect())`, grouped with `UIGlassContainerEffect`; AppKit uses `NSGlassEffectView` (see `axiom-design (skills/liquid-glass-ref.md)` for migration mapping)
- Hosted SwiftUI views inside `UIHostingController` get glass effects independently

See `axiom-design (skills/liquid-glass-ref.md)` for complete UIBlurEffect migration mapping table.

---

## Backward Compatibility

### UIDesignRequiresCompatibility Key

A temporary opt-out from the new design on OS 26 (iOS, iPadOS, macOS, tvOS):

```xml
<key>UIDesignRequiresCompatibility</key>
<true/>
```

**Effect**: on OS 26 the system runs the app in a UI compatibility mode, so it looks as it did when built against earlier SDKs; system bars and controls use their previous styles.

**Built with Xcode 27.3, the key does nothing on OS 27.** Apple's documentation: "The system ignores this key when you build for iOS 27 or later, iPadOS 27 or later, Mac Catalyst 27 or later, macOS 27 or later, or tvOS 27 or later." Xcode builds with the 27 SDK, so what decides it is the OS the app runs on, not the deployment target. Measured on iPhone simulators with the key set: compatibility mode on iOS 26.5, new design with the key ignored on iOS 27.0.

Consequences:
- An app that keeps the key shows compatibility mode on iOS 26 and the new design on iOS 27, so it ships two appearances; test both. Code that needs the new design (navigation subtitles don't render in compatibility mode) runs only under `#available(iOS 27, *)` while the key remains, with a fallback on 26.x.
- The key cannot postpone the new design for OS 27 users. Adopt it now.

**Migration strategy**:
1. Audit in a build without the key
2. Update the interface incrementally, then remove the key; while it stays, it affects only OS 26 users

---

## API Reference

For complete API reference including `glassEffect()`, `GlassEffectContainer`, `glassEffectID`/`glassEffectUnion`, `GlassEffectTransition`, `buttonStyle(.glass)`/`.glassProminent`, toolbar modifiers, scroll edge effects, navigation/search APIs, controls/layout, the `Glass` configuration API (`.tint`/`.interactive`), and backward compatibility, see `axiom-design (skills/liquid-glass-ref.md)`.

---

## Resources

**WWDC**: 2025-219, 2025-256, 2025-323 (Build a SwiftUI app with the new design)

**Docs**: /technologyoverviews/adopting-liquid-glass, /swiftui/landmarks-building-an-app-with-liquid-glass, /swiftui/applying-liquid-glass-to-custom-views, /bundleresources/information-property-list/uidesignrequirescompatibility

**Skills**: axiom-design (skills/liquid-glass-ref.md)

---

**Platforms**: not visionOS (`glassEffect`, `GlassEffectContainer` and `.buttonStyle(.glass)` are unavailable there; visionOS uses its own `glassBackgroundEffect`; `backgroundExtensionEffect` is available on every platform)
