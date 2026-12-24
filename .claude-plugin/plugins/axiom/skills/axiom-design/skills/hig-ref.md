
# Apple Human Interface Guidelines — Comprehensive Reference

## Overview

The Human Interface Guidelines (HIG) define Apple's design philosophy and provide concrete guidance for creating intuitive, accessible, platform-appropriate experiences across all Apple devices.

### Design Principles

The HIG's Design principles page names eight principles, "tools to help you weigh competing priorities and make key decisions": Purpose, Agency, Responsibility, Familiarity, Flexibility, Simplicity, Craft and Delight. Clarity and deference are not among them. For one-line summaries of each, see `axiom-design (skills/hig.md)`, HIG Design Principles.

### Design System Philosophy

From WWDC25: "A systematic approach means designing with intention at every level, ensuring that all elements, from the tiniest control to the largest surface, are considered in relation to the whole."

#### Related Skills
- Use `axiom-design (skills/hig.md)` for quick decisions and checklists
- Use `axiom-design (skills/liquid-glass.md)` for Liquid Glass material implementation
- Use `axiom-design (skills/liquid-glass-ref.md)` for Liquid Glass app-wide adoption
- Use `axiom-accessibility` for accessibility troubleshooting

---

## Color System

### Semantic Colors Explained

Instead of hardcoded color values, use **semantic colors** that describe the *purpose* of a color rather than its appearance. Semantic colors automatically adapt to light/dark mode and accessibility settings.

**Key insight from WWDC19:** "When you're designing for Dark Mode, it's often helpful to think about the lights as having been dimmed rather than everything being flipped inside out." Colors are NOT simply inverted—table row backgrounds are lighter in both modes.

### Label Colors (Foreground Content)

Four semantic label levels for text and symbols, each progressively less prominent:

| Style | Semantic Color | Usage |
|---|---|---|
| `.primary` | `label` | Titles, most prominent text |
| `.secondary` | `secondaryLabel` | Subtitles, less prominent |
| `.tertiary` | `tertiaryLabel` | Tertiary content |
| `.quaternary` | `quaternaryLabel` | Quaternary content; lowest contrast, so avoid it on thin and ultra-thin materials |

Placeholder text has its own color, `placeholderText` (HIG Color).

```swift
Text("Title").foregroundStyle(.primary)    // Black in Light, white in Dark
Text("Subtitle").foregroundStyle(.secondary)
```

### Background Colors (Primary → Tertiary)

Background colors come in two sets — **ungrouped** (standard lists) and **grouped** (iOS Settings style):

| Level | Ungrouped | Grouped |
|---|---|---|
| Primary | `.systemBackground` | `.systemGroupedBackground` |
| Secondary | `.secondarySystemBackground` | `.secondarySystemGroupedBackground` |
| Tertiary | `.tertiarySystemBackground` | `.tertiarySystemGroupedBackground` |

`.systemBackground` is pure white in Light Mode and pure black in Dark Mode (its base color).

```swift
// Standard list → ungrouped background. A plain List shows a custom background
// as is; an inset grouped List or a Form also needs .scrollContentBackground(.hidden)
List { Text("Item") }
    .listStyle(.plain)
    .background(Color(uiColor: .systemBackground))

// Settings-style list → grouped backgrounds
List { Section("Section") { Text("Item") } }
    .listStyle(.grouped)
```

### Base vs Elevated Backgrounds

There are actually **two sets** of background colors for layering interfaces:

- **Base set:** Used for background apps/interfaces
- **Elevated set:** Used for foreground apps/interfaces

**Why this matters:**

In Light Mode, simple drop shadows create visual separation. In Dark Mode, drop shadows are less effective, so the system uses **lighter colors for elevated content**.

**Example:** iPad multitasking:
- Mail app alone → base color set
- Contacts in slide-over → elevated colors (lighter, stands out)
- Both side-by-side → both use elevated colors for contrast around splitter
- Email compose sheet → elevated colors with overlay dimming

**Critical:** Some darker colors may not contrast well when elevated. Always test designs in elevated state. Semi-opaque fill and separator colors adapt gracefully.

### Tint Colors (Dynamic Adaptation)

Tint colors are **dynamic** - they have variants for Light and Dark modes:

```swift
// Tint color automatically adapts
Button("Primary Action") {
    // action
}
.tint(.blue)
// Gets lighter in Dark Mode, darker in Light Mode
```

**Custom tint colors:**
When creating custom tint colors, select colors that work well in both modes. Use a contrast calculator to aim for **4.5:1 or higher** contrast ratio. Colors that work in Light Mode may have insufficient contrast in Dark Mode.

### Fill Colors (Semi-Transparent)

Fill colors are **semi-transparent** to contrast well against variable backgrounds:

```swift
// System fill colors
Color(uiColor: .systemFill)
Color(.secondarySystemFill)
Color(.tertiarySystemFill)
Color(.quaternarySystemFill)
```

**When to use:** Controls, buttons, and interactive elements that need to appear above dynamic backgrounds.

### Separator Colors

```swift
// Standard separator (semi-transparent)
Color(.separator)

// Opaque separator
Color(.opaqueSeparator)
```

**Opaque separators** are used when transparency would create undesirable results (e.g., intersecting grid lines where overlapping semi-transparent colors create optical illusions).

### When to Use Permanent Dark Backgrounds

**Apple's explicit guidance:**
> "In rare cases, consider using only a dark appearance in the interface. For example, it can make sense for an app that supports **immersive media viewing** to use a permanently dark appearance that lets the UI recede and helps people focus on the media."

**Example from Apple's apps:** the HIG shows Stocks on iPhone, which has a dark-only appearance.

**For all other apps:** Support both Light and Dark modes via system backgrounds.

### Creating Custom Colors

When you need custom colors:

1. **Open Assets.xcassets**
2. **Add Color Set**
3. **Configure variants:**
   - Light mode color
   - Dark mode color
   - High Contrast Light (optional but recommended)
   - High Contrast Dark (optional but recommended)

```swift
// Use custom color from asset catalog
Color("BrandAccent")
// Automatically uses correct variant
```

---

## Typography

### System Fonts

**San Francisco (SF):** The system sans-serif font family.
- SF Pro: General use
- SF Compact: watchOS and space-constrained layouts
- SF Mono: Code and monospaced text
- SF Rounded: Softer, friendlier feel
- Weights: Ultralight, Thin, Light, Regular, Medium, Semibold, Bold, Heavy, Black

**New York (NY):** System serif font family for editorial content.

**Both available as variable fonts** with seamless weight transitions.

### Font Weight Recommendations

**From Apple HIG:** "In general, avoid light font weights. For example, if you're using system-provided fonts, prefer Regular, Medium, Semibold, or Bold font weights, and avoid Ultralight, Thin, and Light font weights, which can be difficult to see, especially when text is small."

**Why:** Light weights have legibility issues, especially at small sizes, in bright lighting, or for users with visual impairments.

**Hierarchy:**
```swift
// Headers - Bold weight for prominence
Text("Header")
    .font(.title.weight(.bold))

// Subheaders - Semibold
Text("Subheader")
    .font(.title2.weight(.semibold))

// Body - Regular or Medium
Text("Body text")
    .font(.body)

// Captions - Regular (never Light)
Text("Caption")
    .font(.caption)
```

### Text Styles for Hierarchy

Use built-in text styles for automatic hierarchy and Dynamic Type support:

```swift
.font(.largeTitle)  .font(.title)       .font(.title2)
.font(.title3)      .font(.headline)    .font(.body)
.font(.callout)     .font(.subheadline) .font(.footnote)
.font(.caption)     .font(.caption2)
```

All text styles scale automatically with Dynamic Type, except on macOS, which doesn't support it.

### Dynamic Type Support

**HIG target:** Ideally let people enlarge text by at least **200%** (140% in watchOS apps).

**Implementation:**
```swift
// ✅ CORRECT - Scales automatically
Text("Hello")
    .font(.body)

// ❌ WRONG - Fixed size, doesn't scale
Text("Hello")
    .font(.system(size: 17))
```

**Layout considerations:**
- Reduce multicolumn layouts at larger sizes
- Minimize text truncation
- Use stacked layouts instead of inline at large sizes
- Maintain consistent information hierarchy regardless of size

**Not all content scales equally:** Prioritize what users actually care about. Secondary elements like tab titles shouldn't grow as much as primary content.

### Custom Fonts

When using custom fonts:
- Ensure legibility at various distances and conditions
- Implement Dynamic Type support
- Respond to Bold Text accessibility setting
- Test at all text sizes
- Match system font behaviors for accessibility

**If your custom font is thin:** Aim for larger than the HIG's recommended sizes (default/minimum on iOS: 17/11 pt).

### Leading (Line Spacing)

**Loose leading:** Wide columns (easier to track to next line)
**Tight leading:** Constrained height (avoid for 3+ lines)

```swift
// Adjust leading for specific layouts
Text("Long content...")
    .lineSpacing(8) // Add space between lines
```

---

## Shapes & Geometry

### Three Shape Types

From WWDC25: "There's a quiet geometry to how our shapes fit together, driven by **concentricity**. By aligning radii and margins around a shared center, shapes can comfortably nest within each other."

#### 1. Fixed Shapes

Constant corner radius regardless of size:

```swift
RoundedRectangle(cornerRadius: 12)
```

**Use when:** You need a specific, unchanging corner radius.

#### 2. Capsules

Radius is half the container's height:

```swift
Capsule()
```

**Use when:** You want shapes that adapt to content while maintaining rounded ends. Perfect for buttons, pills, and controls.

**Found throughout iOS 26:** Sliders, switches, grouped table views, tab bars, navigation bars.

#### 3. Concentric Shapes

Radius derives from the container's corner radius minus the padding between them, so nested corners share a center:

```swift
ConcentricRectangle(corners: .concentric(minimum: .fixed(8)))
```

**Use when:** Nesting shapes within containers to maintain visual harmony. System containers (sheets, glass containers, widgets) provide the container shape; custom containers declare one with `.containerShape(_:)`. The `minimum:` floor keeps corners rounded when no container radius resolves. Full API surface: `axiom-swiftui (skills/26-ref.md)` Corner Concentricity.

### Concentricity Principle

**Hardware ↔ Software harmony:** Apple's hardware features consistent bezel curvature. The same precision now guides UI, with curvature, size, and proportion aligning to create unified rhythm between what you hold and what you see.

**Example of concentricity:**
```
Window (rounded corners)
  ├─ Sheet (concentric to window)
  │   ├─ Card (concentric to sheet)
  │   │   └─ Button (concentric to card)
```

### Platform-Specific Guidance

**iOS:**
- **Capsules** for buttons, switches, grouped lists
- Creates hierarchy and focus in touch-friendly layouts

**macOS:**
- **Mini, Small, Medium controls** → Rounded rectangles (dense layouts, inspector panels)
- **Large, X-Large controls** → Capsules (spacious areas, emphasis via Liquid Glass)

### Optical Centering

To preserve optical balance, views are:
- Mathematically centered when it makes sense
- Subtly offset when optical weight requires it

**Example:** Asymmetric icons may need padding adjustments for optical centering rather than geometric centering.

---

## Materials & Depth

### Standard Materials

Materials allow background content to show through, creating visual depth and hierarchy.

#### Four Thickness Options

1. **Ultra-thin** — Minimal separation, content clearly visible
2. **Thin** — More translucent than regular, so people keep the context of what's behind it
3. **Regular** — Default, works well in most circumstances
4. **Thick** — Most separation from background

**Choosing thickness:**
- Content needs more contrast → thicker material
- Simpler content → thin/ultra-thin material

```swift
// Apply material
.background(.ultraThinMaterial)
.background(.thinMaterial)
.background(.regularMaterial)
.background(.thickMaterial)
```

### Vibrancy with Materials

**Key principle:** Use vibrant colors on top of materials for legibility. Solid colors can get muddy depending on background context. Vibrancy maintains contrast regardless of background.

```swift
// Vibrant text on material
VStack {
    Text("Primary")
        .foregroundStyle(.primary) // Vibrant
    Text("Secondary")
        .foregroundStyle(.secondary) // Vibrant
}
.background(.regularMaterial)
```

### Liquid Glass

**Purpose:** Creates a distinct functional layer for controls and navigation, floating above content.

**Two variants:**

1. **Regular Liquid Glass**
   - Default, and the variant you'll use most; most system components use it
   - Full visual and adaptive effects
   - Provides legibility regardless of context
   - Works over any background

2. **Clear Liquid Glass**
   - Highly translucent
   - No adaptive behaviors
   - **Only use for components over visually rich backgrounds** (photos, videos)
   - Over bright content, needs a dark dimming layer beneath it for legibility

**Modals & Sheets:** Sheets, alerts, and popovers automatically adopt Liquid Glass — remove custom `.presentationBackground()` or `UIBlurEffect` backgrounds. The system handles the material and corner radius, and menus, alerts, popovers and dialogs morph out of the glass control that presents them. For a sheet to morph out of its button, make the presenting toolbar item the source of a navigation zoom transition and the sheet content its destination. Don't add your own Liquid Glass to the sheet body. Where content inside the modal needs a background, use the semantic background colors: in Dark Mode they switch from base to elevated in a modal by themselves.

**Sheet button placement (HIG, updated 2026-03-24):**
- Always pair a confirmation button (Done) with Cancel — or with Back when the sheet is mid-flow. Never ship a solo Done; it implies completion is the only exit.
- Don't show Cancel, Done, and Back together. Choose the pair the step needs.
- iOS / iPadOS: Cancel on the leading edge of the top toolbar, Done on the trailing edge. In SwiftUI, `.cancellationAction` and `.confirmationAction` produce these placements — see `axiom-swiftui (skills/toolbars.md)` Pattern 2.
- watchOS: prefer SF Symbols for sheet action labels.

**Cross-reference:** For full Liquid Glass implementation patterns (sheets, alerts, popovers, morphing transitions), see `axiom-design (skills/liquid-glass-ref.md)`. For decision trees, see `axiom-design (skills/liquid-glass.md)`.

---

## Alerts & Action Sheets

An alert interrupts with critical information. An action sheet — `.confirmationDialog` in SwiftUI — offers choices about an action the person just started. Both interrupt the current task, so ration them. Don't count on an open action sheet to block the controls behind it: Apple's Liquid Glass guidance says it "lets people interact with other parts of the interface".

### Alert, Action Sheet, or Neither

| Situation | Use |
|---|---|
| Uncommon destructive action that can't be undone | Alert with a Cancel button |
| Common destructive action that can be undone (delete an email or file) | No alert; rely on Undo |
| Several choices about an action the person started (delete the draft or save it) | Action sheet. An alert can only confirm or cancel |
| Choices the person asked to reveal (iOS, iPadOS) | Menu, not an action sheet |
| Information with nothing to act on | An indicator in context, such as Mail's offline indicator, not an alert |
| Problem found at launch (no network) | Avoid an alert at launch. Show cached or placeholder content plus a nonintrusive label |
| Input needed to resolve the situation (a password) | Alert with a text field (iOS, iPadOS, macOS, visionOS) |

### Alert Content

- Every platform: a title, an optional message, and at most three buttons.
- The title says what happened, in what context, and why, in two lines at most. Avoid an uninformative title such as "Error" or "Error 329347 occurred".
- A title that is a full sentence uses sentence case and ending punctuation. A fragment uses title case and no punctuation.
- Add a message only if it adds something. Use short, complete sentences.
- Don't explain the buttons. If you must, write "choose" so the wording fits any input method, and name the button by its exact title without quotes.
- Keep the tone direct and neutral. Don't accuse the person, and don't play down how serious the problem is.
- iOS/iPadOS: keep the text short enough that the alert doesn't scroll at large text sizes.

### Alert Buttons

- Title each button with one or two words that name the result, ideally a verb tied to the alert text: "Erase", "Replace", "View All". Title case, no ending punctuation.
- Use "OK" only in a purely informational alert. Avoid "Yes" and "No".
- A button that cancels is always titled "Cancel". Never make Cancel the default button. A lone default button is "Done", not "Cancel".
- The most likely button, and always the default, goes on the trailing side of a row or at the top of a stack. Cancel typically goes on the leading side of a row or at the bottom of a stack.
- **Destructive style marks only destruction the person didn't choose.** When they chose Empty Trash, the Empty Trash button in the confirming alert is *not* destructive-styled, because it carries out their own intent and pressing Return to confirm matters more. A button that destroys something the person never set out to destroy *is* destructive. For example, in a sync-conflict alert the system raised, "Use iCloud Version" discards their local edits.
- If any button is destructive, include Cancel.
- To make people read the alert instead of pressing Return out of habit, give it no default button.
- People also cancel with Esc or Command-Period on a keyboard (iOS, iPadOS, macOS, visionOS), by leaving to the Home Screen (iOS, iPadOS), or with the Menu button on the remote (tvOS).

### Action Sheet Content

- Keep the title to one line. Add a message only when the title and the context aren't enough.
- **Here the destructive style is the opposite of the alert rule.** Style every destructive choice as destructive and put it at the top, where people notice it. Cancel goes at the bottom (on watchOS, the upper-left corner).
- iOS/iPadOS: don't let the sheet scroll. watchOS: use at most four buttons, Cancel included.
- The HIG lists action sheets as unsupported on visionOS.
- Since OS 26 an action sheet comes from its source element, so attach `.confirmationDialog` to the triggering control. See `axiom-design (skills/liquid-glass-ref.md)`, Action Sheets.

### Platform Notes

- **macOS**: the app icon shows automatically. Add the caution symbol (`exclamationmark.triangle`) only when extra attention is really needed, such as a possible unexpected loss of data, and never for a Save or an Empty Trash whose whole purpose is to overwrite or remove. Alerts that repeat can offer a suppression checkbox. macOS alerts can also carry an accessory view and a Help button.
- **visionOS**: in the Shared Space the alert sits in front of its window and moves with it. In a Full Space it centers in the field of view. An accessory view is at most 154 pt tall with a 16 pt corner radius.
- **tvOS, watchOS**: no alert rules beyond the ones above.

### SwiftUI Mapping

From the SDK doc comments:
- `.alert` adds **no** Cancel of its own. Add `Button("Cancel", role: .cancel)`. An alert with no actions gets a standard "OK".
- `.confirmationDialog` always includes a dismiss action, and a `.cancel`-role button takes its place. In regular width on iOS it shows as a popover that the person dismisses by tapping outside it.
- The system may reorder buttons by role and prominence. Set each button's `role`, and don't count on the order you write them in for placement.
- `.keyboardShortcut(.defaultAction)` influences which button is the default.
- On iOS, tvOS and watchOS, action labels must be `Text`, and other views are omitted. The message supports only unstyled text.

```swift
struct DocumentView: View {
    @State private var confirmingErase = false
    @State private var resolvingConflict = false
    @State private var confirmingDiscard = false
    let fileName: String

    var body: some View {
        Form { Text(fileName) }
            // The person chose Erase: the confirming button carries out their intent, so no destructive role
            .alert("Erase all content?", isPresented: $confirmingErase) {
                Button("Cancel", role: .cancel) { }
                Button("Erase") { eraseAll() }
            } message: {
                Text("You can't undo this action.")
            }
            // The system raised this alert; discarding local edits is destruction the person didn't choose
            .alert("“\(fileName)” was changed on another device.", isPresented: $resolvingConflict) {
                Button("Cancel", role: .cancel) { }
                Button("Use iCloud Version", role: .destructive) { useCloudVersion() }
            } message: {
                Text("Your edits on this device conflict with the newer version in iCloud.")
            }
            .toolbar {
                Button("Discard") { confirmingDiscard = true }
                    // Several choices about an action the person started: an action sheet, which supplies Cancel itself
                    .confirmationDialog("Discard Changes", isPresented: $confirmingDiscard, titleVisibility: .visible) {
                        Button("Delete Draft", role: .destructive) { deleteDraft() }
                        Button("Save Draft") { saveDraft() }
                    }
            }
    }

    func eraseAll() {}
    func useCloudVersion() {}
    func deleteDraft() {}
    func saveDraft() {}
}
```

On macOS, `.dialogSeverity(.critical)` draws the caution symbol over the app icon, so use it as sparingly as the symbol. `.dialogIcon(_:)` replaces the icon, and `.dialogSuppressionToggle(isSuppressed:)` adds the suppression checkbox. The UIKit equivalents are `UIAlertController` (`.alert`/`.actionSheet`, `UIAlertAction.Style.destructive`/`.cancel`, `preferredAction` for the default). AppKit's `NSAlert` has `alertStyle = .critical`, `showsSuppressionButton`, `accessoryView` and `showsHelp`. For error alerts (`.alert(error:)`), see `axiom-swiftui (skills/architecture.md)`. For choosing a presentation API, see `axiom-swiftui (skills/presentations.md)`.

---

## Layout Principles

### Visual Hierarchy

**Place items to convey their relative importance:**
- Important content → top and leading side
- Secondary content → below or trailing
- Tertiary content → separate views or progressive disclosure

**From Apple HIG:** "Order content by relative importance. People often start by viewing content in reading order — that is, from top to bottom and from the leading to trailing side — so place the most important items near the top and leading side of the window or display."

### Grouping & Organization

Group related items using:
- Negative space (whitespace)
- Container shapes
- Separator lines

**Ensure content and controls remain clearly distinct** through Liquid Glass material and scroll edge effects.

### Content Extension to Edges

"For full-screen background content, be sure to extend it underneath sidebars, toolbars, and tab bars to fit the entire screen or window."

**Background extension effect:** Use when sidebars or inspectors would cover important parts of a full-window background image; it mirrors and blurs the image beneath them (`backgroundExtensionEffect()`, `UIBackgroundExtensionView`).

```swift
// Content extends to edges
VStack {
    FullWidthImage()
        .ignoresSafeArea() // Extends to screen edges
}
```

### Safe Areas & Layout Guides

**Safe Areas:** Rectangular regions unobstructed by:
- Status bar
- Navigation bar
- Tab bar
- Toolbar
- Device features (Dynamic Island, notch, home indicator)

**Layout Guides:** Define rectangular regions for positioning and spacing content with:
- Predefined margins
- Text width optimization
- Reading width constraints

**Key principle:** "Respecting the safe area is essential to make sure system UI and hardware features like the Dynamic Island don't obstruct content and controls."

```swift
// Respect safe areas
VStack {
    Text("Content")
}
.safeAreaInset(edge: .bottom) {
    BottomBar()
}
```

### Align Components

"Align elements to make them easier to scan, and use indentation to convey hierarchy."

**Grid alignment:**
- Text baselines align
- Controls align on common grid
- Spacing is consistent and rhythmic

### Adaptability Requirements

Design layouts that:
- "Design a layout that adapts gracefully and consistently"
- Support Dynamic Type text-size changes
- Work across multiple devices, orientations, and localizations
- Account for different screen sizes, resolutions, and system features

---

## Accessibility

### Vision Accessibility

#### Text & Legibility

**HIG guidance:**
- Ideally let people enlarge text by at least **200%** (140% in watchOS apps)
- Implement Dynamic Type for systemwide text adjustment
- Use font weights that aid legibility (avoid Ultralight, Thin and Light; if a custom font is thin, set it larger than the recommended sizes)

#### Color Contrast

**Minimum contrast (the HIG's Accessibility Inspector table, drawn from WCAG Level AA):**
- Text up to 17 pt: **4.5:1**
- Text 18 pt and larger: **3:1**
- Bold text at any size: **3:1**

WCAG itself counts bold text as large only from 14 pt, so bold text under 14 pt needs 4.5:1 to meet AA.

For custom foreground and background colors, the HIG asks you to strive for **7:1**, especially in small text.

**Implementation:**
```swift
// ✅ Use semantic colors (adapt to appearance and Increase Contrast)
Text("Label").foregroundStyle(.primary)

// ❌ Custom colors may fail contrast
Text("Label").foregroundStyle(.gray) // Check with calculator
```

**High contrast mode:**
Provide higher contrast color schemes when "Increase Contrast" accessibility setting is enabled.

**Test in both Light and Dark modes.**

#### Color Considerations

**Critical:** "Convey information with more than color alone" to support colorblind users.

**Solutions:**
- Use distinct shapes or icons alongside color
- Add text labels
- Employ system-defined colors with accessible variants
- Test with Color Blindness simulators

**Example:**
```swift
// ❌ Only color indicates status
Circle().fill(isActive ? .green : .red)

// ✅ Shape + color
HStack {
    Image(systemName: isActive ? "checkmark.circle.fill" : "xmark.circle.fill")
    Text(isActive ? "Active" : "Inactive")
}
.foregroundStyle(isActive ? .green : .red)
```

#### Screen Readers

Describe interface and content for VoiceOver accessibility:

```swift
Button {
    share()
} label: {
    Image(systemName: "square.and.arrow.up")
}
.accessibilityLabel("Share")
```

### Hearing Accessibility

#### Media Alternatives

For video/audio content, provide:
- Captions for dialogue
- Subtitles
- Audio descriptions for visual-only information
- Transcripts for longer-form media

#### Audio Cues

Pair audio signals with:
- Haptic feedback
- Visual indicators

### Mobility Accessibility

**Touch targets:**
- Hit region: at least **44x44 points** (60x60 on visionOS), per the HIG's Buttons page; a control may be drawn as small as 28x28 if its hit region stays that size
- Spacing: about 12 points around controls with a bezel, about 24 around controls without one

**Gestures:**
- Use simple gestures
- Offer alternatives (buttons alongside gestures)
- Support Voice Control
- Enable keyboard navigation

**Assistive technologies:**
- VoiceOver
- Switch Control
- Full Keyboard Access

### Cognitive Accessibility

#### Interaction Design

- "Keep actions simple and intuitive"
- Avoid time-based auto-dismissing views
- Prevent autoplay of audio/video without controls

#### Motion & Visual Effects

**Respect "Reduce Motion":**
- Minimize animations
- Avoid excessive flashing lights
- Support "Dim Flashing Lights"
- Reduce bounce effects
- Minimize z-axis depth changes

```swift
// Check Reduce Motion setting
@Environment(\.accessibilityReduceMotion) var reduceMotion

var body: some View {
    content
        .animation(reduceMotion ? nil : .spring(), value: isExpanded)
}
```

#### Game Accommodations

Offer adjustable difficulty levels.

### visionOS Specific

Prioritize comfort:
- Maintain horizontal layouts
- Reduce animation speed
- Avoid head-anchored content (prevents assistive technology use)

---

## Motion & Animation

### Core Principles

**Purposeful Animation:** "Add motion purposefully, supporting the experience without overshadowing it."

**Avoid gratuitous animations** that distract or cause discomfort. Motion should enhance rather than dominate the interface.

### Accessibility First

**Make motion optional.** Supplement visual feedback with **haptics** and **audio** to communicate important information, ensuring all users can understand your interface regardless of motion preferences.

### Best Practices for Feedback

#### Realistic Motion

Design animations aligned with user expectations and gestures. Feedback should be:
- "Brief and precise"
- Lightweight
- Effectively conveying information without distraction

#### Frequency Considerations

**Avoid animating frequent UI interactions.** Standard system elements already include subtle animations, so custom elements shouldn't add unnecessary motion to common actions.

#### User Control

"Let people cancel motion" by not forcing them to wait for animations to complete before proceeding, especially for repeated interactions.

```swift
// ✅ Allow immediate tap, don't block on animation
Button("Next") {
    withAnimation(.easeOut(duration: 0.2)) {
        showNext = true
    }
}
// User can tap again immediately, not forced to wait
```

### Platform-Specific Guidance

#### visionOS

- **Avoid motion at peripheral vision edges** — causes discomfort
- Use fades when relocating objects rather than visible movement
- Maintain stationary frames of reference
- Avoid sustained oscillations (especially at 0.2 Hz frequency)
- Prevent virtual world rotation (disrupts stability)

#### watchOS

SwiftUI provides animation capabilities; WatchKit offers `WKInterfaceImage` for layout animations and sequences.

---

## Icons & Symbols

### SF Symbols

7,000+ vector symbols that match San Francisco font, scale with Dynamic Type, and adapt to Bold Text and Dark Mode automatically. Nine weights, three scales, four rendering modes, and 12+ animation effects.

> **For comprehensive coverage** of rendering modes (Monochrome, Hierarchical, Palette, Multicolor), symbol effects (Bounce, Pulse, Wiggle, Draw On/Off), and custom symbol authoring, see `axiom-design (skills/sf-symbols.md)` (decision trees) and `axiom-design (skills/sf-symbols-ref.md)` (complete API).

### Custom Interface Icons

**Design principles:** Recognizable, simplified designs with familiar visual metaphors. Maintain uniform size, detail level, stroke thickness, and perspective. Match icon weight with adjacent text. Adjust padding for optical centering when visual weight is asymmetric.

**Format:** Use **PDF or SVG** for automatic scaling. System components handle selected states automatically.

### When to Use Icons vs Text

From WWDC25: "A pencil might suggest annotate, and a checkmark can look like confirm—making actions like Select or Edit easy to misread. **When there's no clear shorthand, a text label is always the better choice.**"

**Use icons when:**
- Symbol has clear, universal meaning (share, trash, settings)
- Space is constrained
- Icon aids quick scanning

**Use text when:**
- Action has no clear symbol
- Multiple similar actions exist
- Clarity is more important than space

### Accessibility

**Always provide alternative text labels** enabling VoiceOver descriptions:

```swift
Image(systemName: "star.fill")
    .accessibilityLabel("Favorite")
```

---

## Gestures & Input

### Core Gesture Design Principles

**Consistency and Familiarity:** "People expect most gestures to work the same regardless of their current context." Standard gestures like tap, swipe, and drag should perform their expected functions across platforms.

**Responsive Feedback:** "Handle gestures as responsively as possible" and provide immediate feedback during gesture performance so users can predict outcomes.

### Standard Gestures

Basic gestures supported across all platforms (though precise movements vary by device):
- Tap and double tap
- Swipe
- Drag
- Touch and hold

Pinch to zoom and rotate work on iOS, iPadOS, macOS and visionOS. The HIG also lists tvOS, but `MagnifyGesture`, `RotateGesture` and UIKit's pinch and rotation recognizers are unavailable there and on watchOS.

### Touch Target Requirements

**Minimum touch target sizes:**

| Platform | Control size, default / minimum | Spacing |
|----------|-------------|---------|
| iOS/iPadOS | 44x44 / 28x28 points | ~12pt (bezel) to ~24pt (no bezel) |
| macOS | 28x28 / 20x20 points | System spacing |
| watchOS | 44x44 / 28x28 points | Prefer system controls |
| visionOS | 60x60 / 28x28 points | Button centers at least 60pt apart |
| tvOS | 66x66 / 56x56 points | Room to grow when focused |

Whatever the drawn size, keep each button's hit region at least 44x44 points (60x60 on visionOS).

```swift
// ✅ Adequate touch target: size the label, so the whole area belongs to the button
Button { } label: {
    Text("Tap")
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
}

// ❌ Too small
Button("Tap") { }
    .frame(width: 20, height: 20) // Fails accessibility
```

### Custom Gesture Guidelines

Custom gestures should only be implemented when necessary and must be:
- **Discoverable** — Users can find them
- **Straightforward to perform** — Easy to execute
- **Distinct from other gestures** — No conflicts
- **Never the only method** — Provide alternatives for important actions

**Warning:** Don't replace standard gestures with custom ones. Shortcuts should supplement, not replace, familiar interactions.

### Accessibility

**Critical:** "Give people more than one way to interact with your app." Never assume users can perform specific gestures.

**Provide alternatives:**
- Voice control
- Keyboard navigation
- Button alternatives to gestures

```swift
// ✅ Swipe action + button alternative
.swipeActions {
    Button("Delete", role: .destructive) {
        delete()
    }
}
.contextMenu {
    Button("Delete", role: .destructive) {
        delete()
    }
}
```

---

## Launch & Onboarding

### Launch Screens

**Mandatory for:** iOS, iPadOS, tvOS
**Not required for:** macOS, visionOS, watchOS

**Design principle:** "Design a launch screen that's nearly identical to the first screen of your app or game" to avoid jarring visual transitions.

#### Best Practices

**Minimize branding:**
- Avoid logos
- No splash screens
- No artistic flourishes
- Purpose: Enhance perception of quick startup, not showcase brand

**No text:**
- Launch screen content cannot be localized
- Avoid text entirely

**Match appearance:**
- Respect device orientation
- Adapt to light/dark mode

```swift
// Launch screen matches first screen
// Transitions smoothly without flash
```

### Onboarding

Onboarding is a **separate experience** that follows the launch phase. Provides "a high-level view of your app or game" and can include a splash screen if needed.

**When to use:** Only when you have meaningful context to communicate to new users.

**What onboarding can include:**
- Branding and splash screens
- Educational content
- Permission requests, but only for access the app can't function without; ask for the rest when people first use the feature that needs it
- Essential setup only; postpone account setup and customization that can wait, and start from reasonable defaults

**Timeline:**
1. Launch — System displays launch screen, transitions to first screen
2. Onboarding (optional) — Can include branding and education
3. Continued use — "Restore the previous state when your app restarts so people can continue where they left off"

---

## Platform-Specific Guidance

### iOS

**Tab Bar Guidelines:**
- Five or fewer tabs on iPhone; with more than five, `UITabBarController` shows the first four and moves the rest under an automatic More tab, which the HIG says to avoid
- Every tab must have icon AND text label — icon-only violates HIG
- Always visible — don't hide during navigation within a tab
- Give tabs to the sections people use most
- Maintain tab state: preserve scroll position and navigation state when switching
- Liquid Glass is automatic — don't add custom blur/material backgrounds
- iPad: the tab bar sits near the top; `.tabViewStyle(.sidebarAdaptable)` adds a button that converts it to a sidebar (`.tabBarOnly` keeps it fixed)

**Navigation Bar Guidelines:**
- Always use system back button (chevron) — don't replace with custom "X"
- Title describes current view content, not app name
- Large titles (`prefersLargeTitles`) for top-level views only; inline for pushed views
- Keep only the essential actions in the bar, in at most three groups, and put the rest in a More (`…`) menu
- Liquid Glass with toolbar morphing between views

**System integration:** Widgets, Home Screen quick actions, Spotlight, Shortcuts, Activity views

### iPadOS

Extends iOS with larger display, sidebar navigation, split view, pointer/trackpad, arbitrary windows. Don't just scale iOS layouts — leverage sidebars and split views.

### macOS

Pointer-first, keyboard-centric. Dense layouts, smaller controls than iOS. Multiple windows, menu bar, contextual menus, keyboard shortcuts essential. Controls: Mini/Small/Medium → rounded rectangles, Large/X-Large → capsules.

### watchOS

Very small display — glanceable, brief interactions. Use full-screen color and imagery to suit the shape of the display. Keep navigation shallow, use the Digital Crown for vertical navigation, and put no more than two or three controls side by side. Complications and notifications may be seen more often than the app itself. Always-on display consideration.

**Adapting from iPad/iOS:** Replace sidebars with page-based flow. Convert swipe/pinch to Digital Crown rotation. Use opacity/spacing for hierarchy; keep the system's material backgrounds on full-screen modals (watchOS has materials and Liquid Glass). Put at-a-glance data in complications. `@State`/`@Environment` reuse well; expect to redesign the view hierarchy for the small screen.

### tvOS

10-foot viewing distance, focus-based navigation, gestural remote. Large focusable targets, prominent focus states, limited text input, directional navigation.

**Focus Engine**: tvOS uses a UIKit Focus Engine for hardware navigation that coexists with SwiftUI's @FocusState. The Focus Engine is the ultimate authority — @FocusState assignments are ignored if the Focus Engine considers a view unfocusable. Use UIFocusGuide to bridge navigation gaps between isolated views.

**TVUIKit**: tvOS-exclusive components — TVPosterView (parallax focus effects), TVDigitEntryViewController (PIN entry). SwiftUI provides the parallax focus effect itself: `.buttonStyle(.borderless)` applies it to the first image in a button's label, or apply `.hoverEffect(.highlight)` to a view inside a focusable button's label. PIN entry has no SwiftUI equivalent; bridge TVDigitEntryViewController (a view controller) with UIViewControllerRepresentable, and TVPosterView (a view) with UIViewRepresentable.

**Text input**: Selecting a text field opens a full-screen system keyboard, with the keys in a line when people use the Siri Remote, so keep typing to a minimum and offer choices such as buttons where you can. When a field is unavoidable, consider the shadow input pattern (a styled Button that opens a text-entry sheet). See `axiom-swift (skills/tvos.md)` for implementation details.

**Storage**: Every local file is purgeable — when space is low and the app is not running, the system can delete it. `UserDefaults` is the only guaranteed local persistence (Apple's archived tvOS guide: 500 KB; the SDK warns at 512 KB and terminates the process at 1 MB). See `axiom-swift (skills/tvos.md)` for data strategy.

### visionOS

Spatial computing with glass materials, 3D layouts, depth. Comfortable viewing depth, avoid head-anchored content, center content in field of view.

---

## Inclusive Design

### Language & Communication

**Welcoming language requirements:**
- Use plain, direct, and respectful tone
- Don't suggest exclusivity based on education level
- Address people directly with "you/your" rather than "the user"
- Define specialized or technical terms when necessary
- Replace culture-specific expressions with plain alternatives

**Avoid phrases with oppressive origins** (e.g., "peanut gallery").

**Exercise caution with humor** — it's subjective and difficult to translate across cultures.

### Visual Representation

**Portraying human diversity:**
- Feature people demonstrating range of racial backgrounds, body types, ages, physical capabilities
- Avoid stereotypical representations in occupations and behaviors

**Avoiding assumptions:**
- Don't assume narrow definitions of family structures
- Don't assume universal experiences
- Replace culture-specific security questions with more universal experiences

### Gender Identity & Pronouns

**Best practices:**
- Avoid unnecessary gender references in copy
- Provide inclusive options: "nonbinary," "self-identify," "decline to state"
- Use nongendered imagery
- Allow customization of avatars and characters

### Accessibility & Disability

**Recognize:**
- Disabilities exist on spectrums
- Temporary/situational disabilities affect everyone

**Include:**
- People with disabilities in diversity representations
- Adopt people-first approach in writing ("person with disability" vs "disabled person")

### Localization & Global Considerations

**Prepare software for:**
- Internationalization
- Translation into multiple languages

**Cultural color awareness:**
- Colors carry culture-specific meanings
- Red signifies danger in some cultures, positive meanings elsewhere

**Use plain language** and avoid stereotypes to facilitate smoother localization.

---

## Branding

### Core Principles

**Voice & Tone:** Maintain consistent brand personality through written communication.

**Visual Elements:**
- Consider accent color for UI components
- Custom font if strongly associated with brand (but system fonts work better for body copy due to legibility)

### Key Restraint Guidelines

**Most critical guidance — restraint:**

**Defer to content:** "Using screen space for an element that does nothing but display a brand asset can mean there's less room for the content people care about."

**Logo minimalism:** "Resist the temptation to display your logo throughout your app or game unless it's essential for providing context."

**Familiar patterns:** Maintain standard UI behaviors and component placement even with stylized designs to keep interfaces approachable.

**Launch screen caution:** Avoid using launch screens for branding since they disappear too quickly; consider onboarding screens instead for brand integration.

### Appropriate Branding

**Do:**
- Use your brand's accent color judiciously: primary actions and status indicators, not every control
- Include branding in onboarding (not launch screen)
- Use brand voice in copy
- Feature brand in content, not chrome

**Don't:**
- Display logo in navigation bar
- Override system backgrounds with brand colors
- Turn the launch screen into a splash screen (a brief splash goes at the start of onboarding, or right after launch if there is none)
- Make branding compete with content

### Legal Consideration

Apple trademarks cannot appear in your app name or images—consult Apple's official trademark guidelines.

---

## Troubleshooting Common HIG Issues

### Color Contrast Failures

**Symptom:** Colors don't meet WCAG contrast standards by default, so Sufficient Contrast can be declared in Accessibility Nutrition Labels only if Increase Contrast (or an alternate color scheme) brings them up to the minimum.

**Diagnosis:** Test with Accessibility Inspector, contrast calculators, both Light/Dark modes, and Increase Contrast enabled. See Accessibility > Vision section above for contrast ratio requirements.

**Solution:**
```swift
// ❌ Custom gray may fail contrast
Text("Label").foregroundStyle(.gray)

// ✅ Semantic colors (adapt to appearance and Increase Contrast; still measure)
Text("Label").foregroundStyle(.secondary)

// ❌ Fixed custom color: ~10.4:1 on white (AAA) but ~2:1 on black, so it fails in Dark Mode
Text("Label").foregroundStyle(Color(red: 0.25, green: 0.25, blue: 0.25))

// ✅ Asset-catalog color with Any and Dark (and Increased Contrast) variants, each measured
Text("Label").foregroundStyle(Color("BodyText"))
```

### Touch Targets Too Small

**Symptom:** Users report difficult tapping, or buttons have hit regions smaller than the HIG's 44x44pt.

**Diagnosis:**
```swift
// Check button size
Button("Tap") { }
    .frame(width: 30, height: 30) // ❌ Too small
```

**Solution:**
```swift
// ✅ Expand the hit region to the HIG's 44x44, inside the button's label
Button { } label: {
    Text("Tap")
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
}

// ✅ Alternative: pad the label, then check that it reaches 44x44
Button { } label: {
    Text("Tap")
        .padding()
        .contentShape(Rectangle())
}
```

### Dark Mode Issues

**Symptom:** Colors look wrong in Dark Mode, insufficient contrast.

**Diagnosis:**
- Hardcoded colors that don't adapt
- Custom colors without dark variants
- Not testing in both appearance modes

**Solution:**
```swift
// ❌ PROBLEM: Hardcoded white text
Text("Label").foregroundStyle(.white)
// Invisible in Light Mode

// ✅ SOLUTION: Semantic color
Text("Label").foregroundStyle(.primary)
// Black in Light, white in Dark

// ✅ ALTERNATIVE: Asset catalog color with variants
Text("Label").foregroundStyle(Color("BrandText"))
// Define in Assets.xcassets with Light/Dark variants
```

### Light Font Weight Legibility

**Symptom:** Text hard to read, especially at small sizes or in bright lighting.

**Diagnosis:**
```swift
Text("Headline")
    .font(.system(size: 17, weight: .ultraLight)) // ❌ Too light
```

**Solution:**
```swift
// ✅ Use Regular minimum
Text("Headline")
    .font(.system(size: 17, weight: .regular))

// ✅ Better: Use system text styles
Text("Headline")
    .font(.headline) // Automatically uses appropriate weight
```

### Dynamic Type Not Working

**Symptom:** Text doesn't scale when user changes text size in Settings.

```swift
// ❌ Fixed size doesn't scale
Text("Label").font(.system(size: 17))

// ✅ Text styles scale automatically
Text("Label").font(.body)

// ✅ Custom font with scaling
Text("Label").font(.custom("CustomFont", size: 17, relativeTo: .body))
```

### Reduce Motion Not Respected

**Symptom:** Users with motion sensitivity experience discomfort.

**Diagnosis:**
- Animations always play regardless of setting
- No alternative for motion-sensitive users

**Solution:**
```swift
// ✅ Check Reduce Motion setting
@Environment(\.accessibilityReduceMotion) var reduceMotion

var body: some View {
    content
        .animation(reduceMotion ? nil : .spring(), value: isExpanded)
}

// ✅ Alternative: Simpler animation
.animation(reduceMotion ? .linear(duration: 0.1) : .spring(), value: isExpanded)
```

### VoiceOver Labels Missing

**Symptom:** VoiceOver describes the icon, or reads an image name, instead of the action.

**Diagnosis:**
```swift
// ❌ Image button without label
Button {
    share()
} label: {
    Image(systemName: "square.and.arrow.up")
}
// VoiceOver reads the symbol's default label or name, which may not describe the action
```

**Solution:**
```swift
// ✅ Add accessibility label
Button {
    share()
} label: {
    Image(systemName: "square.and.arrow.up")
}
.accessibilityLabel("Share")
// VoiceOver says: "Share, Button"
```

### Information Only Conveyed by Color

**Symptom:** Colorblind users can't distinguish status.

**Diagnosis:**
```swift
// ❌ Only color indicates state
Circle()
    .fill(isComplete ? .green : .red)
```

**Solution:**
```swift
// ✅ Use shape + color + text
HStack {
    Image(systemName: isComplete ? "checkmark.circle.fill" : "xmark.circle.fill")
    Text(isComplete ? "Complete" : "Incomplete")
}
.foregroundStyle(isComplete ? .green : .red)
```

### Launch Screen Branding

**Symptom:** Launch screen shows a logo, text, or a splash-style graphic. The App Review Guidelines don't mention launch screens; this is HIG guidance ("The launch screen isn't a branding opportunity").

**Diagnosis:**
- Launch screen contains branding elements that aren't a fixed part of the first screen
- Launch screen has text, which won't be localized

**Solution:**
```swift
// ❌ Launch screen with logo
// Launch.storyboard contains app logo

// ✅ Launch screen matches first screen
// Launch.storyboard shows same background/layout as first screen
// No text, no logos, minimal branding

// Move branding to onboarding screen instead
```

### Custom Appearance Toggle Issues

**Symptom:** Users confused by app-specific dark mode setting, double settings.

**Diagnosis:**
- App has its own Light/Dark toggle
- Conflicts with system Settings → Appearance (Display & Brightness on iOS 26)

**Solution:**
```swift
// ❌ App-specific appearance toggle
.preferredColorScheme(userPreference == .dark ? .dark : .light)

// ✅ Respect system preference
// Remove custom toggle, use system preference
// Let iOS Settings control appearance
```

---

## Resources

**WWDC**: 2025-356, 2019-808

**Docs**: /design/human-interface-guidelines, /design/human-interface-guidelines/color, /design/human-interface-guidelines/dark-mode, /design/human-interface-guidelines/materials, /design/human-interface-guidelines/typography, /design/human-interface-guidelines/layout, /design/human-interface-guidelines/accessibility, /design/human-interface-guidelines/icons, /design/human-interface-guidelines/alerts, /design/human-interface-guidelines/action-sheets, /design/human-interface-guidelines/apple-pay, /design/human-interface-guidelines/wallet, /design/human-interface-guidelines/tap-to-pay-on-iphone

**Skills**: axiom-design (skills/hig.md), axiom-design (skills/liquid-glass.md), axiom-design (skills/liquid-glass-ref.md), axiom-swiftui, axiom-accessibility, axiom-swift (skills/tvos.md), axiom-payments
