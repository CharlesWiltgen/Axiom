
# Apple Human Interface Guidelines — Quick Reference

## When to Use This Skill

Use when:
- Making visual design decisions (colors, backgrounds, typography)
- Reviewing UI for HIG compliance
- Answering "Should I use a dark background?"
- Choosing between design options
- Defending design decisions to stakeholders
- Quick lookups for common design questions

#### Related Skills
- Use `axiom-design (skills/hig-ref.md)` for comprehensive details and code examples
- Use `axiom-design (skills/liquid-glass.md)` for Liquid Glass material design implementation and the `UIDesignRequiresCompatibility` opt-out
- Use `axiom-design (skills/liquid-glass-ref.md)` for the Liquid Glass app-wide adoption guide
- Use `axiom-accessibility` for accessibility troubleshooting

---

## Quick Decision Trees

### Background Color Decision

```
Is your app media-focused (photos, videos, music)?
├─ Yes → Consider permanent dark appearance
│        WHY: "Lets UI recede, helps people focus on media" (Apple HIG)
│        EXAMPLES: Apple Music, Photos, Clock apps use dark
│        CODE: .preferredColorScheme(.dark) on root view
│
└─ No → Use system backgrounds (respect user preference)
         CODE: systemBackground (adapts to light/dark automatically)
         GROUPED: systemGroupedBackground for iOS Settings-style lists
```

**Apple's guidance:** "In rare cases, consider using only a dark appearance in the interface. For example, it can make sense for an app that supports immersive media viewing to use a permanently dark appearance that lets the UI recede and helps people focus on the media."

### Color Selection Decision

```
Do you need a specific color value?
├─ No → Use semantic colors
│        label, secondaryLabel, tertiaryLabel, quaternaryLabel
│        systemBackground, secondarySystemBackground, tertiarySystemBackground
│        WHY: Automatically adapts to light/dark/high contrast
│
└─ Yes → Create Color Set in asset catalog
         1. Open Assets.xcassets
         2. Add Color Set
         3. Configure variants:
            ├─ Light mode color
            ├─ Dark mode color
            └─ High contrast (optional but recommended)
```

**Key principle:** "Semantic colors (like labelColor and controlColor in macOS or separator in iOS and iPadOS) automatically adapt to the current appearance." (HIG Dark Mode)

### Font Weight Decision

```
Which font weight should I use?
├─ ❌ AVOID: Ultralight, Thin, Light
│            WHY: Legibility issues, especially at small sizes
│
├─ ✅ PREFER: Regular, Medium, Semibold, Bold
│             WHY: Maintains legibility across sizes and conditions
│
└─ Headers: Semibold or Bold for hierarchy
            Body: Regular or Medium
```

**Apple's guidance:** "In general, avoid light font weights. For example, if you're using system-provided fonts, prefer Regular, Medium, Semibold, or Bold font weights, and avoid Ultralight, Thin, and Light font weights, which can be difficult to see, especially when text is small."

---

## Core Principles Checklist

### Before Shipping Any UI

**Verify every screen passes these checks:**

#### Appearance
- [ ] Works in Light Mode
- [ ] Works in Dark Mode
- [ ] Passes with Increased Contrast enabled
- [ ] Passes with Reduce Transparency enabled

#### Typography
- [ ] Supports Dynamic Type (text scales to 200%)
- [ ] No light font weights (Regular minimum)
- [ ] Hierarchy clear at all text sizes
- [ ] No truncation at large text sizes

#### Accessibility
- [ ] Contrast ratio ≥ 4.5:1 minimum
- [ ] Contrast ratio ≥ 7:1 for small text (recommended)
- [ ] Touch targets ≥ 44x44 points
- [ ] Information conveyed by more than color alone
- [ ] VoiceOver labels for all interactive elements

#### Motion
- [ ] Respects Reduce Motion setting
- [ ] Animations can be canceled/skipped
- [ ] No auto-playing video without controls

#### Localization
- [ ] No hardcoded strings in images
- [ ] Right-to-left language support
- [ ] Proper text directionality

---

## Common Design Questions

### Q: Should my app have a dark background?

**A:** Only for media-focused apps (photos, videos, music) where content should be the hero. Use system backgrounds for everything else.

**Apple's own apps:**
| App | Background | Reason |
|-----|------------|--------|
| Music | Dark | Album art is focus |
| Photos | Dark | Images are hero |
| Clock | Dark | Nighttime use |
| Notes | System | Document editing |
| Settings | System | Utilitarian |

**Code:**
```swift
// ❌ WRONG - Don't override unless media-focused
.background(Color.black)

// ✅ CORRECT - Let system decide
.background(Color(uiColor: .systemBackground))
```

### Q: What's the right background color?

**A:** Use `systemBackground` which adapts to light/dark automatically. For grouped content (like iOS Settings), use `systemGroupedBackground`.

**Color hierarchy:**
- Primary: `systemBackground` - Main background
- Secondary: `secondarySystemBackground` - Grouping elements
- Tertiary: `tertiarySystemBackground` - Grouping within secondary

```swift
// ✅ Standard list
List { }
    .background(Color(uiColor: .systemBackground))

// ✅ Grouped list (Settings style)
List { }
    .listStyle(.grouped)
    .background(Color(uiColor: .systemGroupedBackground))
```

### Q: How do I ensure legibility?

**A:** Use semantic label colors, maintain 4.5:1 contrast, avoid light font weights.

**Label hierarchy:**
```swift
// Most prominent
Text("Title").foregroundStyle(.primary)

// Subtitles
Text("Subtitle").foregroundStyle(.secondary)

// Tertiary information
Text("Detail").foregroundStyle(.tertiary)

// Quaternary information (lowest contrast; avoid on thin materials)
Text("Quaternary").foregroundStyle(.quaternary)
```

### Q: Should I use SF Symbols or custom icons?

**A:** SF Symbols unless you need brand-specific imagery. They scale with Dynamic Type and adapt to appearance automatically.

**Benefits of SF Symbols:**
- 7,000+ symbols included
- Automatic light/dark adaptation
- Scale with Dynamic Type
- Become bolder with Bold Text accessibility
- Nine weights matching San Francisco font

**When to use custom:**
- Brand-specific imagery
- App-specific concepts not in SF Symbols
- Unique visual style requirement

### Q: Light/Dark Mode or user choice?

**A:** Always support both. Never create app-specific appearance settings.

**Apple's guidance:** "Avoid offering an app-specific appearance setting. An app-specific appearance mode option creates more work for people because they have to adjust more than one setting to get the appearance they want. Worse, they may think your app is broken because it doesn't respond to their systemwide appearance choice."

### Q: What contrast ratio do I need?

**A:** 4.5:1 minimum for normal text, 7:1 recommended for small text.

**WCAG Contrast Standards:**
- **AA (required):** 4.5:1 for normal text, 3:1 for large text (18pt+/14pt+ bold)
- **AAA (enhanced):** 7:1 for normal text, 4.5:1 for large text
- **Apple guidance:** "Using system-defined colors can help you achieve a good contrast ratio" (HIG Dark Mode). They don't guarantee it: the HIG warns that quaternary label contrast is too low on thin and ultra-thin materials, so still measure

**Testing:** Use online contrast calculators or Xcode's Accessibility Inspector.

### Q: What's the minimum touch target size?

**A:** Hit region ≥44x44pt (60x60 visionOS) — HIG Buttons. The drawn control may be smaller, down to the minimum control size, if the hit region stays that large.

**Control size, HIG default / minimum (Accessibility page):**
- iOS/iPadOS: 44x44 / 28x28 points
- macOS: 28x28 / 20x20 points; larger for primary actions
- watchOS: 44x44 / 28x28 points; prefer system controls
- visionOS: 60x60 / 28x28 points; place button centers at least 60 points apart
- tvOS: 66x66 / 56x56 points; give focusable elements room to grow when focused (the HIG's 60/80pt tvOS figures are safe-area insets, not spacing)

### Q: What spacing, padding, or margin value should I use?

**A:** None — omit the length and let the system supply it.

Apple's HIG Layout guidance publishes no iOS spacing scale. It says to respect "system-defined safe areas, margins, and guides" and let the interface adapt. The SDK encodes that rule in the type signatures: the SwiftUI spacing modifiers take an **optional** length, and for padding, safe-area padding and stack or grid spacing `nil` means system-determined.

```swift
// From SwiftUICore.swiftinterface — the length is Optional, defaulting to nil
public func padding(_ edges: Edge.Set = .all, _ length: CGFloat? = nil) -> some View
```

```swift
// ❌ WRONG — invents values Apple never published; won't adapt
VStack(spacing: 12) { … }
    .padding(.horizontal, 20)

// ✅ RIGHT — system decides, and adapts across platform, size class, and Dynamic Type
VStack { … }
    .padding(.horizontal)
```

**System-spacing APIs.** The length-taking ones type it as `CGFloat?`. Padding, safe-area padding and stack or grid spacing default it to `nil`, which means system-determined. `.listRowInsets` and `.listSectionMargins` require the argument; pass `nil` explicitly there. For `.contentMargins`, `nil` keeps the container's default instead (below).

| API | How to get the system value | Use for |
|-----|------------------------------|---------|
| `.padding(_:_:)` | omit the length | general spacing around a view |
| `.safeAreaPadding(_:_:)` | omit the length | spacing measured beyond the safe area, not from the view edge |
| `.contentMargins(_:_:for:)` | none — `nil` keeps the container's default, 0 on a `ScrollView` | scroll content insets; `.scrollContent` leaves the indicators at the edge |
| `.contentMargins(for: .container)` `OS27` | the guide is the system value (27.1) | system layout margins, asymmetric on iPhone Duo next to a vertical bar (Apple); read with `GeometryProxy.contentMargins(for:)` |
| `.listRowInsets(_:_:)` | pass `nil` | per-row insets in a `List` |
| `.listSectionMargins(_:_:)` | pass `nil` | `List` section margins (iOS/visionOS only — unavailable on macOS, tvOS, watchOS) |
| `VStack`/`HStack` | omit `spacing:` | system default inter-view spacing |
| `Grid` | omit `horizontalSpacing:`/`verticalSpacing:` | system default grid gutters |

`.contentMargins(.horizontal)` does not compile — with the length omitted the call resolves to the single-`CGFloat` overload and `.horizontal` is not a `CGFloat`. `.contentMargins(.horizontal, nil, for: .scrollContent)` compiles but adds nothing: it keeps the container's default, measured 0 on a `ScrollView` and a `List`'s margins unchanged. For a system-sized scroll margin use `.safeAreaPadding(.horizontal)` or `.contentMargins(for: .container)` (both move the scroll indicator in), or from 27.1 read the guide and pass it to `.contentMargins(_:_:for: .scrollContent)` to keep the indicator at the edge — axiom-swiftui (skills/layout-ref.md), "Scroll Views Turn Safe Area into Content Margins".

UIKit equivalents: `layoutMarginsGuide` (from 27.1, SwiftUI reads the system layout margins through `ContentMarginGuide.container`), `directionalLayoutMargins`, `readableContentGuide` (caps line length for readability).

**When a literal is legitimate.** Three cases, and all of them are exceptions you justify, not defaults:
- Implementing a design system that defines its own scale — then the scale lives in one place, not scattered at call sites
- Optical correction where the system value is demonstrably wrong for a specific glyph or asset
- Non-standard canvases (games, custom drawing) that aren't participating in system layout

If you type a number, leave a comment saying which system value was wrong and why. A bare literal is indistinguishable from a guess.

**Where the published numbers actually live.** Apple's concrete values are platform-specific, never a general scale. 44x44pt touch targets come from accessibility and controls guidance (see the touch-target question above). Layout guidance itself publishes figures only for tvOS and visionOS: tvOS safe-area content insets (*"Inset primary content 60 points from the top and bottom of the screen, and 80 points from the sides"*), the tvOS grid tables (unfocused content widths with 40 pt horizontal spacing), and visionOS button separation (*"place buttons so their centers are at least 60 points apart"*). There is no published iOS spacing scale — which is the whole reason the rule above is "omit the length".

### Q: Should this list have a section index (the A–Z strip on the trailing edge)?

**A:** Only if the list is long, sorted, and people scan it by letter — contacts, songs, a music library. An index over a short or unsorted list is decoration that steals a thumb-width of the trailing edge.

**The hard rule:** never put an index on a list whose rows carry trailing controls — disclosure indicators, chevrons, detail buttons. Apple's guidance is explicit that both occupy the trailing side and *"it can be difficult for people to use one element without activating the other."*

**You usually don't have to choose.** The conflict is with the *chevron*, not with push navigation. `.navigationLinkIndicatorVisibility(.hidden)` hides the indicator while the row stays a `NavigationLink` — it still pushes and still announces as a link to VoiceOver. Apple's own Contacts app is exactly this: A–Z index, push-to-detail, no chevrons. Only when a row genuinely needs a *tappable* trailing control (a detail button, a favorite toggle) is it a real either/or, and then the index is the thing that goes.

**Also worth knowing before you design around it:**
- The index shows only sections that have an index label, so it doesn't have to be a complete alphabet
- watchOS renders it as a transient label beside the scroll indicator during crown scrolling, not a persistent strip — don't design a watch layout that assumes the iOS presentation
- macOS and tvOS have no section index at all

For the SwiftUI API (`sectionIndexLabel`, `listSectionIndexVisibility`, and the availability asymmetry between them), see axiom-swiftui (skills/26-ref.md), "Section Index".

### Q: Should this be an alert?

**A:** Usually not. An alert is for critical information people need right away, typically an uncommon destructive action that can't be undone. An undoable delete needs only Undo. A plain do-it-or-cancel confirmation can be a simple alert. An action sheet becomes necessary when there are extra choices beyond confirm/cancel (delete the draft *or* save it). Information with nothing to act on belongs in context. Avoid alerts at launch.

**The rule people miss** In an alert, the destructive style marks only destruction the person *didn't* choose. Confirming the Empty Trash they just picked is a plain button. Action sheets reverse this: every destructive choice is styled and goes at the top.

**The SwiftUI trap** `.alert` adds no Cancel for you, and `.confirmationDialog` does.

For the situation table, wording, button placement, platform differences and the SwiftUI/UIKit/AppKit mapping, see `axiom-design (skills/hig-ref.md)`, "Alerts & Action Sheets".

---

## Design Review Checklist

### When Reviewing Any Design

Use this checklist for design reviews, App Store submissions, or stakeholder presentations:

#### Content-First Design
- [ ] Does UI defer to content? (Not competing for attention)
- [ ] Is branding restrained? (No logo on every screen)
- [ ] Are backgrounds content-appropriate? (Media apps dark, others system)

#### Platform Consistency
- [ ] Does it feel native to iOS/iPad/Mac?
- [ ] Uses system colors and fonts?
- [ ] Standard gestures work as expected?
- [ ] Navigation patterns familiar?

#### Accessibility Compliance
- [ ] All contrast ratios meet requirements?
- [ ] All touch targets ≥ 44x44 points?
- [ ] Information conveyed beyond color?
- [ ] VoiceOver labels complete?
- [ ] Dynamic Type supported?

#### Light & Dark Modes
- [ ] Works in both appearance modes?
- [ ] Colors adapt automatically?
- [ ] No hardcoded color values?
- [ ] Increased Contrast tested?

#### Localization-Ready
- [ ] No hardcoded strings in images?
- [ ] RTL language support?
- [ ] Text doesn't truncate?
- [ ] Layouts adapt to text size?

---

## Design Review Pressure: Defending HIG Decisions

### The Problem

In design reviews, you'll hear:
- "Let's add our logo to every screen for brand consistency"
- "Use light font weights—they look more elegant"
- "Make a custom appearance toggle—some users prefer dark"
- "This screen needs a splash screen for our brand"

These violate HIG. Here's how to push back professionally.

### Red Flags — Requests That Violate HIG

If you hear ANY of these, **reference this skill**:

- ❌ **"Add logo to navigation bar"** — Wastes space, distracts from content
- ❌ **"Use Ultralight font"** — Legibility issues, fails accessibility
- ❌ **"Custom dark mode toggle"** — Creates more work for users, ignores system preference
- ❌ **"Splash screen for branding"** — The HIG says a launch screen isn't a branding opportunity; put a splash screen at the start of onboarding, or right after launch if there is none
- ❌ **"Custom brand color for all text"** — May fail contrast requirements

### How to Push Back Professionally

#### Step 1: Show the HIG Guidance

```
"I want to make this change, but let me show you Apple's guidance:

[Show the relevant HIG section from this skill or hig-ref]

Apple explicitly recommends against this because..."
```

#### Step 2: Demonstrate the Risk

**For contrast issues:**
- Show the design at 4.5:1 contrast (passing)
- Show their proposal (failing)
- Explain that it fails WCAG AA, so the app can declare Sufficient Contrast in Accessibility Nutrition Labels only if Increase Contrast (or an alternate color scheme) fixes it

**For appearance toggles:**
- Show iOS Settings → Display & Brightness
- Explain users already have this control
- Demonstrate confusion of two separate settings

#### Step 3: Offer Compromise

```
"I understand the brand concern. Here are HIG-compliant alternatives:

1. Use your brand color as the accent color, applied judiciously (primary actions, status indicators)
2. Feature branding in onboarding (not launch screen)
3. Move your brand color into the content layer, where it scrolls beneath Liquid Glass controls
4. Include subtle branding in content, not chrome"
```

#### Step 4: Document the Decision

If overruled:

```
Slack message to PM + designer:

"Design review decided to [violate HIG guidance].

Important risks to monitor:
- App Store rejection (HIG violations)
- Accessibility issues (users with visual impairments)
- User complaints (departure from platform norms)

I'm flagging this proactively. If we see issues after launch,
we'll need an expedited follow-up."
```

### When to Accept the Design Decision

Sometimes designers have valid reasons to override HIG. Accept if:

- [ ] They understand the HIG guidance
- [ ] They accept the accessibility cost: users who can't complete tasks, and Accessibility Nutrition Label claims the app can't make
- [ ] You document the decision in writing
- [ ] They commit to monitoring post-launch feedback

---

## HIG Design Principles

The HIG's Design principles page groups its guidance under eight principles, tools "to help you weigh competing priorities" rather than rules. Clarity and deference are not among them.

- **Purpose** — Create value; keep focused on the features that matter most
- **Agency** — Stay out of the way; let people explore and recover from mistakes
- **Responsibility** — Be transparent about what the app does and why; keep people's information safe
- **Familiarity** — Use concepts people know; keep visuals and interactions consistent; provide clear feedback
- **Flexibility** — Design for everyone; preserve a person's context across platforms; support many input methods
- **Simplicity** — Include just what's necessary; be concise; establish hierarchy
- **Craft** — Quality sets the tone; experiment and iterate; keep the interface current
- **Delight** — Identify the emotion you want to inspire; don't mistake delight for decoration

---

## Platform-Specific Quick Tips

### iOS
- Portrait-first design
- One-handed reachability
- Bottom tab bar for primary navigation
- Swipe back gesture

### iPadOS
- Sidebar-adaptable layouts
- Split view support
- Pointer interactions
- Arbitrary window sizing

### macOS
- Menu bar for commands
- Dense layouts acceptable
- Pointer-first interactions
- Window chrome and controls

### watchOS
- Glanceable interfaces
- Full-bleed content
- Minimal padding
- Digital Crown interactions

### tvOS
- Focus-based navigation
- 10-foot viewing distance
- Large focusable targets
- Gestural remote

### visionOS
- Spatial layout
- Glass materials
- Comfortable viewing depth
- Avoid head-anchored content

---

## Payments

Apple Pay, Wallet, and Tap to Pay each have their own HIG with rules App Review enforces. The discipline lives in `axiom-payments`:

- **Apple Pay button + Apple Pay Mark + payment-sheet UX** → `axiom-payments/skills/apple-pay.md` § "Apple Pay Mark vs Apple Pay Button" + `apple-pay-web.md` § "Acceptable Use Guidelines" (parity rule)
- **Wallet pass design** (image specs, Apple Watch layout, semantic tags, poster event ticket iOS 18+) → `axiom-payments/skills/wallet-passes.md` § "iOS 18 Poster Event Ticket Migration" + `wallet-passes-ref.md` image table
- **Tap to Pay on iPhone** (button label, T&C flow, progress indicator, generic labels for non-payment uses) → `axiom-payments/skills/tap-to-pay.md` § "Checkout UX"

## Resources

**WWDC**: 2025-356, 2019-808

**Docs**: /design/human-interface-guidelines, /design/human-interface-guidelines/layout, /design/human-interface-guidelines/lists-and-tables, /design/human-interface-guidelines/color, /design/human-interface-guidelines/dark-mode, /design/human-interface-guidelines/typography, /design/human-interface-guidelines/apple-pay, /design/human-interface-guidelines/wallet, /design/human-interface-guidelines/tap-to-pay-on-iphone

**Skills**: axiom-design (skills/hig-ref.md), axiom-design (skills/liquid-glass.md), axiom-design (skills/liquid-glass-ref.md), axiom-swiftui (skills/26-ref.md), axiom-accessibility, axiom-payments
