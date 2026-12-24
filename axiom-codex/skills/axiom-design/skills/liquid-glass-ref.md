
# Liquid Glass Adoption — Reference Guide

## When to Use This Skill

Use when:
- Planning comprehensive Liquid Glass adoption across your entire app
- Auditing existing interfaces for Liquid Glass compatibility
- Implementing app icon updates with Icon Composer
- Understanding platform-specific Liquid Glass behavior (iOS, iPadOS, macOS, tvOS, watchOS)
- Migrating from previous materials (blur effects, custom translucency)
- Ensuring accessibility compliance with Liquid Glass interfaces
- Reviewing search, navigation, or organizational component updates

#### Related Skills
- Use `axiom-design (skills/liquid-glass.md)` for implementing the Liquid Glass material itself and design review pressure scenarios
- Use `axiom-swiftui` (performance reference) for profiling Liquid Glass rendering performance
- Use `axiom-accessibility` for accessibility testing

---

## Overview

Adopting Liquid Glass doesn't mean reinventing your app from the ground up. Start by building your app in the latest version of Xcode to see the changes. If your app uses standard components from SwiftUI, UIKit, or AppKit, your interface picks up the latest look and feel automatically on the latest platform releases.

#### Key Adoption Strategy
1. Build with latest Xcode SDKs
2. Run on latest platform releases
3. Review changes using this reference
4. Adopt best practices incrementally

---

## Visual Refresh

### What Changes Automatically

#### Standard Components Get Liquid Glass
- Navigation bars, tab bars, toolbars
- Sheets, popovers, action sheets
- Buttons, sliders, toggles, and controls
- Sidebars, split views, menus

#### How It Works
- Liquid Glass combines optical properties of glass with fluidity
- Forms distinct functional layer for controls and navigation
- Adapts in response to overlap, focus state, and environment
- Helps bring focus to underlying content

### Leverage System Frameworks

#### ✅ DO: Use Standard Components

Standard components from SwiftUI, UIKit, and AppKit automatically adopt Liquid Glass with minimal code changes.

```swift
// ✅ Standard components get Liquid Glass automatically
NavigationStack {
    List(items) { item in
        Text(item.name)
    }
    .toolbar {
        ToolbarItem {
            Button("Add") { }
        }
    }
}
// Build with the current SDK → Liquid Glass applied
```

#### ❌ DON'T: Override with Custom Backgrounds

```swift
// ❌ Custom backgrounds interfere with Liquid Glass
NavigationStack { }
    .background(Color.blue.opacity(0.5)) // Breaks Liquid Glass effects
    .toolbar {
        ToolbarItem {
            Button("Add") { }
                .background(LinearGradient(colors: [.blue, .purple], startPoint: .top, endPoint: .bottom)) // Overlays system effects
        }
    }
```

#### What to Audit
- Split views
- Tab bars
- Toolbars
- Navigation bars
- Any component with custom background/appearance

**Solution** Remove custom effects and let the system determine background appearance.

### Test with Accessibility Settings

Liquid Glass adapts to: Reduce Transparency (frostier), Increase Contrast (black/white borders), Reduce Motion (no elastic animations). Verify legibility maintained under each setting and that custom elements provide fallback experiences. For detailed accessibility testing workflows, see `axiom-design (skills/liquid-glass.md)` discipline skill.

```swift
// In a UI test. The value must be the literal <true/>: "1" and "YES" do nothing.
app.launchArguments += ["-EnhancedBackgroundContrastEnabled", "<true/>",  // Reduce Transparency
    "-DarkenSystemColors", "<true/>",                                    // Increase Contrast
    "-ReduceMotionEnabled", "<true/>", "-ButtonShapesEnabled", "<true/>"]
```

These preference keys aren't documented by Apple, so have the app confirm the setting took (`UIAccessibility.isReduceTransparencyEnabled` and the like). Arguments named after the UIKit properties, such as `-UIAccessibilityIsReduceMotionEnabled`, have no effect.

### Avoid Overusing Liquid Glass

Liquid Glass brings attention to underlying content. Overusing it on multiple custom controls distracts from content. Apply `.glassEffect()` only to important functional elements (navigation, primary actions) — not content cards, list rows, or decorative elements.

```swift
// ✅ Content layer: no glass. Navigation layer: glass on functional buttons only.
ZStack {
    ScrollView { ForEach(articles) { ArticleCard($0) } }
    VStack {
        Spacer()
        HStack {
            Button("Filter") { }.glassEffect()
            Spacer()
            Button("Sort") { }.glassEffect()
        }.padding()
    }
}
```

---

## App Icons

App icons now take on a design that's dynamic and expressive. Updates to the icon grid result in standardized iconography that's visually consistent across devices. App icons contain layers that dynamically respond to lighting and visual effects.

### Platform Support

Layered icons: iOS, iPadOS, macOS, watchOS (circular mask). Appearance variants: default (light), dark, clear, tinted (Home Screen personalization).

### Design Principles

Design clean, simplified layers with solid fills and semi-transparent overlays. Let the system handle effects (reflection, refraction, shadow, blur, masking). Do NOT bake in pre-applied blur, manual shadows, hardcoded highlights, or fixed masking.

### Design Using Layers

Three layers: foreground (primary elements), middle (supporting), background (foundation). Export each layer as SVG (PNG only for features SVG can't express) on the template canvas — 1024 × 1024 px for iPhone, iPad, and Mac, 1088 × 1088 px for Apple Watch — and don't export the canvas mask.

### Icon Composer

Included in Xcode (also standalone from developer.apple.com/design/resources). Drag and drop layers, add optional background, adjust attributes (opacity, position, scale), preview with system effects and all appearance variants. Save the result as one Icon Composer file and add it to the Xcode project; it replaces the `AppIcon` asset catalog.

### Preview Against Updated Grids

Grids: iOS/iPadOS/macOS use rounded rectangle mask; watchOS uses circular mask. Download from developer.apple.com/design/resources. Keep elements centered to avoid clipping, test at all sizes, verify all appearance variants look intentional.

---

## Controls

Controls have refreshed look across platforms and come to life during interaction. Knobs transform into Liquid Glass during interaction, buttons fluidly morph into menus/popovers. Hardware shape informs curvature of controls (rounder forms nestle into corners).

### Updated Appearance

Bordered buttons default to capsule shape (mini/small/medium on macOS retain rounded-rectangle). Knobs transform into glass during interaction; buttons morph into menus/popovers. `controlSize(.extraLarge)` suits prominent controls; heights slightly taller on macOS. Use `controlSize(.small)` for high-density layouts. Standard controls adopt automatically — remove hard-coded `.frame()` dimensions.

### Review Updated Controls

Audit sliders, toggles, buttons, steppers, pickers, segmented controls, and progress indicators. Verify appearance matches interface, spacing looks natural, controls aren't cropped, and interaction feedback is responsive.

### Color in Controls

Use system colors (`.tint(.blue)`, `.accentColor`) — they adapt to light/dark contexts automatically. Avoid hard-coded RGB values (`Color(red:green:blue:)`) which may not adapt. Test in both modes and verify WCAG AA contrast ratios.

### Check for Crowding or Overlapping

Liquid Glass elements need breathing room. Use default `HStack` spacing (not `spacing: 4`) for glass buttons. Overcrowding or layering glass-on-glass creates visual noise. Use `GlassEffectContainer` when multiple glass elements must be close together.

### Optimize for Legibility with Scroll Edge Effects

Use `.scrollEdgeEffectStyle(.hard, for: .top)` to obscure content scrolling beneath controls. System bars (toolbars, navigation bars, tab bars) adopt this automatically; register a custom bar with `.safeAreaBar(edge:)` (UIKit: `UIScrollEdgeElementContainerInteraction`) so content scrolling beneath it gets the edge effect.

### Align Control Shapes with Containers

Use `ConcentricRectangle` (e.g. `.background(ConcentricRectangle().fill(.thinMaterial))`, or the `.rect(corners: .concentric)` shape sugar) to align control curvature with containers — creates concentric visual continuity from controls to sheets to windows to display. `ContainerRelativeShape` is the older, rounded-rect-only equivalent; there is no `containerRelativeShape()` view modifier.

### New Button Styles

Dedicated glass button styles exist — prefer these over a raw `.glassEffect()` on a button:
- `.glass` (`GlassButtonStyle`) — standard glass button
- `.glassProminent` (`GlassProminentButtonStyle`) — emphasized/primary glass button
- `.glass(_ glass: Glass)` — a configured glass button, e.g. `.buttonStyle(.glass(.regular.tint(.blue)))` (the `GlassButtonStyle(_:)` initializer is iOS 26.1+)

```swift
Button("Add") { }.buttonStyle(.glass)
Button("Buy") { }.buttonStyle(.glassProminent)
```

The existing `.borderedProminent` / `.bordered` styles also adapt to Liquid Glass automatically. All glass button styles are unavailable on visionOS.

---

## Navigation

Liquid Glass applies to topmost layer where you define navigation. Key navigation elements like tab bars and sidebars float in this Liquid Glass layer to help people focus on underlying content.

### Clear Navigation Hierarchy

Maintain two distinct layers: **Navigation** (tab bar, sidebar, toolbar — Liquid Glass) floats above **Content** (articles, photos, data — no glass). Do NOT apply `.glassEffect()` to content items like list rows — glass on the content layer blurs the boundary and competes with navigation.

### Tab Bar Adapting to Sidebar

Use `.tabViewStyle(.sidebarAdaptable)` (unavailable on watchOS) to let the tab bar adapt to sidebar on iPad/macOS while remaining a tab bar on iPhone. Transitions fluidly with adaptive window sizes.

```swift
TabView {
    Tab("Home", systemImage: "house") { ContentView() }
    Tab("Search", systemImage: "magnifyingglass") { SearchView() }
}
.tabViewStyle(.sidebarAdaptable)
```

### Split Views for Sidebar + Inspector Layouts

Use `NavigationSplitView` with sidebar, content, and detail columns. Liquid Glass applies automatically to sidebars and inspectors. iOS adapts column visibility; iPadOS/macOS shows all columns on large screens.

```swift
NavigationSplitView {
    List(folders, selection: $selectedFolder) { Label($0.name, systemImage: $0.icon) }
        .navigationTitle("Folders")
} content: {
    List(items, selection: $selectedItem) { ItemRow($0) }
} detail: {
    InspectorView(item: selectedItem)
}
```

### Check Content Safe Areas

Verify content peeks through appropriately beneath sidebars/inspectors. Use `.safeAreaInset(edge:)` when content needs to account for sidebar/inspector space.

#### Padding with Edge-to-Edge Glass

When glass extends edge-to-edge via `.ignoresSafeArea()`, use `.safeAreaPadding()` (not `.padding()`) on the content layer to respect device safe areas (notch, Dynamic Island, home indicator):

```swift
// ❌ .padding(.horizontal, 20) — doesn't account for safe areas
// ✅ .safeAreaPadding(.horizontal, 20) — 20pt beyond safe areas
```

Applies to: full-screen sheets with materials, edge-to-edge toolbars, floating panels, custom glass navigation bars. See `axiom-swiftui` (layout reference) for full `.safeAreaPadding()` vs `.padding()` guidance.

Verify: content visible beneath sidebar/inspector, not cropped, peek-through looks intentional, properly inset from notch/Dynamic Island/home indicator.

### Background Extension Effect

Mirrors and blurs content under sidebar/inspector for an immersive edge-to-edge feel, without actually scrolling content there. Best for hero images, photo galleries, and media-rich split views.

```swift
NavigationSplitView {
    SidebarView()
} detail: {
    DetailView()
        .backgroundExtensionEffect()
}
```

### Automatically Minimize Tab Bar (iOS)

Tab bars can recede when scrolling via `.tabBarMinimizeBehavior()`. Options: `.onScrollDown` (recommended for reading/media apps), `.onScrollUp`, `.automatic`, `.never`. Tab bar expands when scrolling in opposite direction.

---

## Menus and Toolbars

Menus have refreshed look across platforms. They adopt Liquid Glass, and menu items for common actions use icons to help people quickly scan and identify actions. iPadOS now has menu bar for faster access to common commands.

### Cross-Platform Menu Consistency

Menus now have consistent layout across iOS and macOS — icons on leading edge, same API (`Label` or standard control initializers) produces the same visual result on both platforms.

### Menu Icons for Standard Actions

#### Automatic Icon Adoption

For menu items that perform standard actions, the system uses the menu item's **selector** to pick the icon, so menus get icons by using the standard selectors — UIKit's from `UIResponderStandardEditActions`, AppKit's the standard responder actions such as `cut:`, `copy:` and `paste:`:

```swift
// ✅ UIKit: standard selectors get their icons automatically
let menu = UIMenu(children: [
    UICommand(title: "Cut", action: #selector(UIResponderStandardEditActions.cut(_:))),
    UICommand(title: "Copy", action: #selector(UIResponderStandardEditActions.copy(_:))),
    UICommand(title: "Paste", action: #selector(UIResponderStandardEditActions.paste(_:)))
])
```

#### Standard Selectors
- `cut(_:)`, `copy(_:)`, `paste(_:)`, `delete(_:)`, `selectAll(_:)`
- `find(_:)`, `rename(_:)`, `duplicate(_:)`, `move(_:)`, `export(_:)`, `printContent(_:)`
- Full list: `UIResponderStandardEditActions`. There is no standard `share` selector.

A SwiftUI `Button` runs a closure and has no selector, so give it the icon yourself with `Label` (below).

#### Custom Actions
```swift
// ✅ Provide icon for custom actions
Button {
    customAction()
} label: {
    Label("Custom Action", systemImage: "star.fill")
}
```

### Match Top Menu Actions to Swipe Actions

#### For consistency and predictability

```swift
// ✅ Swipe actions match contextual menu
List(emails) { email in
    EmailRow(email)
        .swipeActions(edge: .leading) {
            Button("Archive", systemImage: "archivebox") {
                archive(email)
            }
        }
        .swipeActions(edge: .trailing) {
            Button("Delete", systemImage: "trash", role: .destructive) {
                delete(email)
            }
        }
        .contextMenu {
            // ✅ Same actions appear at top
            Button("Archive", systemImage: "archivebox") {
                archive(email)
            }
            Button("Delete", systemImage: "trash", role: .destructive) {
                delete(email)
            }

            Divider()

            // Additional actions below
            Button("Mark Unread") { }
        }
}
```

**Why** Users expect swipe actions and menu actions to match. Consistency builds trust and predictability.

### Toolbar Grouping, Spacers, and Morphing

See `axiom-swiftui` (iOS 26 reference) for complete toolbar API coverage: `ToolbarSpacer`, `ToolbarItemGroup` visual grouping, `.sharedBackgroundVisibility(.hidden)`, toolbar morphing, `DefaultToolbarItem`, user-customizable toolbars, monochrome icon rendering, backward-compatible toolbar labels, and floating glass buttons.

**Liquid Glass-specific toolbar guidance:**
- Pick one style (icons OR text) per toolbar background group — mixing creates inconsistent visual weight under glass
- Use `.tint()` only to convey meaning (call to action, next step), not for decoration — monochrome reduces visual noise under Liquid Glass

### Provide Accessibility Labels for Icons

All icon-only buttons need `.accessibilityLabel("Action Name")` for VoiceOver and Voice Control users. Use `Label("Share", systemImage: "square.and.arrow.up")` to get automatic accessibility support.

### Audit Toolbar Customizations

Verify custom spacers, items, and visibility work with Liquid Glass backgrounds. Common issue: conditionally hiding content inside `ToolbarItem` creates empty pills — move the `if` outside to hide the entire `ToolbarItem` instead.

---

## Windows and Modals

Windows adopt rounder corners to fit controls and navigation elements. iPadOS apps show window controls and support continuous window resizing. Sheets and action sheets adopt Liquid Glass with increased corner radius.

### Arbitrary Window Sizes (iPadOS)

iPadOS 26 windows resize continuously (no preset size transitions). Use `.windowResizability(.contentSize)` and flexible layouts. Remove hard-coded size assumptions and test at various window sizes.

### Split Views for Fluid Column Resizing

Use `NavigationSplitView(columnVisibility:)` for automatic content reflow during continuous window resizing — avoids manual layout calculations and custom animation code.

### Use Layout Guides and Safe Areas

Use `.safeAreaInset(edge:)` so content automatically adjusts around window controls, title bars, and chrome.

### Sheets: Increased Corner Radius

Sheets have increased corner radius; half sheets are inset from edge (content peeks through) and become more opaque when transitioning to full height. Check that content isn't cropped by rounder corners and that background peek-through looks intentional.

### Remove presentationBackground

Remove `.presentationBackground()` from sheets — the system applies Liquid Glass sheet material automatically. Custom backgrounds interfere with the new material.

### Audit Sheet/Popover Backgrounds

Remove custom `VisualEffectView`/`UIBlurEffect` backgrounds from popovers and sheets. The system applies Liquid Glass automatically — no background modifier needed.

### Action Sheets: Inline Appearance

Action sheets now originate from the source element (not bottom edge) and allow interaction with other parts of the interface. Use `.confirmationDialog()` attached to the triggering button — the system positions the sheet automatically.

---

## Organization and Layout

Lists, tables, and forms have larger row height and padding to give content room to breathe. Sections have increased corner radius to match curvature of controls.

### Larger Row Height and Padding

Lists, tables, forms, and sections all have increased height, padding, spacing, and corner radius. Standard components adopt automatically. Remove hard-coded `.frame(height:)` and `.padding(.vertical:)` — let the system determine row height and padding.

This is a specific case of the general rule: see `skills/hig.md`, "What spacing, padding, or margin value should I use?". It applies well beyond Liquid Glass.

### Section Header Capitalization

iOS 26 no longer uppercases section headers — they render exactly as provided. Update to title-style capitalization: `Section(header: Text("User Settings"))` not `"user settings"`.

### Adopt Forms for Platform-Optimized Layouts

Use `.formStyle(.grouped)` for automatic row height, padding, spacing, and section corner radius that matches controls across platforms.

---

## Search

Platform conventions for search location and behavior optimize experience for each device. Review search field design conventions to provide engaging search experience.

### Keyboard Layout When Activating Search

#### What Changed (iOS)

When a person taps search field to give it focus, it slides upwards as keyboard appears.

#### Testing
- Tap search field
- Verify smooth upward slide
- Keyboard appears without covering search field
- Consistent with system search experiences (Spotlight, Safari)

#### No Code Changes Required
```swift
// ✅ Existing searchable modifier adopts new behavior
List(items) { item in
    Text(item.name)
}
.searchable(text: $searchText)
```

### Semantic Search Tabs

For Tab API patterns including `Tab(role: .search)`, see `axiom-swiftui (skills/nav-ref.md)`, "Tab + Navigation Integration".

---

## Platform Considerations

Liquid Glass can have distinct appearance and behavior across platforms, contexts, and input methods. Test across devices to understand material appearance.

### watchOS and tvOS

| Platform | Adoption | Key Requirement |
|----------|----------|-----------------|
| watchOS | Automatic on latest release, even without latest SDK | Use standard toolbar APIs and `.buttonStyle(.bordered)` |
| tvOS | Focus-based — glass appears when controls gain focus (Apple TV 4K 2nd gen+) | Standard controls adopt it automatically; apply `.glassEffect()` to custom controls yourself when they gain focus, detected with the standard focus APIs (`focusable(_:)`, `@FocusState` / `isFocused`) |

### visionOS: glassBackgroundEffect()

`glassBackgroundEffect()` is a **visionOS-only** modifier — it does not exist in the iOS, iPadOS, macOS, tvOS, or watchOS SDKs (calling it there won't compile). On visionOS it gives a view a glass background plate behind windowed/3D content.

On iOS, iPadOS, and macOS there is no separate "background" glass modifier: `glassEffect()` already renders translucent glass that underlying content shows through. Use `glassEffect()` (grouped with `GlassEffectContainer`) for controls and navigation; reach for `glassBackgroundEffect()` only in visionOS code.

### ScrollView + Glass Interaction

When Liquid Glass elements overlay scrollable content, handle clipping and visibility carefully:

```swift
ZStack {
    ScrollView {
        LazyVStack {
            ForEach(items) { item in
                ItemRow(item)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            Color.clear.frame(height: 80) // Space for floating glass controls
        }
    }

    VStack {
        Spacer()
        HStack {
            Button("Action") { }
                .glassEffect()
        }
        .padding()
    }
}
```

**Common issue**: A glass element inside a scroll view is cut off at the scroll view's edge, like any other view. To keep it whole, put it outside the scroll view (in an overlay, say), or add `.scrollClipDisabled()` to the scroll view.

### UIBlurEffect Migration Mapping

| Legacy | Liquid Glass Equivalent |
|---------------------|------------------------|
| `UIBlurEffect(style: .systemMaterial)` | `.glassEffect()` (standard) |
| `UIBlurEffect(style: .systemUltraThinMaterial)` | `.glassEffect(.clear)` (with conditions) |
| `UIBlurEffect(style: .systemChromeMaterial)` | System toolbar/navigation glass (automatic) |
| `UIVisualEffectView` with blur | UIKit: `UIVisualEffectView(effect: UIGlassEffect())` (group with `UIGlassContainerEffect`); SwiftUI: `.glassEffect()` |
| `.background(.thinMaterial)` | `.glassEffect()` or keep material (adapts automatically) |
| `.background(.ultraThinMaterial)` | `.glassEffect(.clear)` (with conditions) or keep material |
| Custom `NSVisualEffectView` (macOS) | AppKit: `NSGlassEffectView`; SwiftUI: `.glassEffect()` or system components |

**Migration steps**: (1) Swap the effect for your framework — UIKit: keep the `UIVisualEffectView` and set its effect to `UIGlassEffect()`; AppKit: replace `NSVisualEffectView` with `NSGlassEffectView`; SwiftUI: replace the material with `.glassEffect()`, (2) Test with Reduce Transparency to verify fallback, (3) Profile performance.

### Configuring the Glass Material

`glassEffect(_ glass: Glass = .regular, in shape: some Shape = DefaultGlassEffectShape())` takes a `Glass` value. `Glass` has three base values — `.regular`, `.clear`, `.identity` — and two chainable instance methods:

```swift
.glassEffect(.regular.tint(.blue))          // tint the glass material (Color?)
.glassEffect(.regular.interactive())        // glass reacts to touch (Bool = true)
.glassEffect(.regular.tint(.blue).interactive())
```

There are no material-named variants (no `.thin`/`.thick`); `tint`/`interactive` are methods on `Glass`, not standalone view modifiers.

### Combining and Morphing Custom Liquid Glass Effects

Wrap multiple `.glassEffect()` views in `GlassEffectContainer(spacing:) { }` to enable fluid morphing between glass shapes and improve rendering performance: the group needs only one sampling pass. Use for nearby glass elements, morphing animations, and performance-critical interfaces.

Morphing between glass shapes uses a shared namespace:

```swift
@Namespace private var glassNamespace

GlassEffectContainer {
    if expanded {
        DetailView().glassEffect().glassEffectID("panel", in: glassNamespace)
    } else {
        SummaryView().glassEffect().glassEffectID("panel", in: glassNamespace)
    }
}
```

- `glassEffectID(_ id:in namespace:)` — identifies an element so glass morphs across state changes.
- `glassEffectUnion(id:namespace:)` — merges adjacent glass shapes into one continuous surface.
- `glassEffectTransition(_:)` — sets the transition: `.matchedGeometry` (default morph), `.materialize`, or `.identity`.

### Performance Testing

Profile scrolling, animations, memory, and CPU with Instruments (Time Profiler, SwiftUI, Allocations, Core Animation). See `axiom-swiftui` (performance reference) for SwiftUI Instrument workflows and `axiom-performance (skills/performance-profiling.md)` for Instruments decision trees.

### Backward Compatibility

Add `UIDesignRequiresCompatibility = true` to Info.plist to keep the pre-Liquid-Glass appearance temporarily (previous blur/material styles). In an app built with Xcode 27.3, the system ignores the key on OS 27; it still applies on 26.x (measured on iOS). Migration strategy: audit in a build without the key, update incrementally, remove the key. Details: `skills/liquid-glass.md` (Backward Compatibility).

---

## Quick Reference: API Checklist

### Core Liquid Glass APIs
- [ ] `glassEffect()` - Apply Liquid Glass material
- [ ] `glassEffect(.clear)` - Clear variant (requires 3 conditions)
- [ ] `glassEffect(in: Shape)` - Custom shape
- [ ] `.regular.tint(_:)` / `.regular.interactive(_:)` - Configure the `Glass` value
- [ ] `glassEffectID(_:in:)` / `glassEffectUnion(id:namespace:)` - Morph/merge glass shapes
- [ ] `.buttonStyle(.glass)` / `.glassProminent` - Dedicated glass button styles

### Scroll Edge Effects
- [ ] `scrollEdgeEffectStyle(_:for:)` - Maintain legibility where glass meets scrolling content
- [ ] `.hard` style for pinned accessory views
- [ ] `.soft` style for gradual fade

### Controls and Shapes
- [ ] `ConcentricRectangle` / `.rect(corners: .concentric)` - Align control shapes with containers
- [ ] `.buttonStyle(.glass)` / `.glassProminent` - Glass button styles
- [ ] `.borderedProminent` / `.bordered` button styles (also adapt to glass)
- [ ] System colors with `.tint()` for adaptation

### Navigation
- [ ] `.tabViewStyle(.sidebarAdaptable)` - Tab bar adapts to sidebar
- [ ] `.tabBarMinimizeBehavior(_:)` - Minimize on scroll
- [ ] `Tab(role: .search)` - Semantic search tabs
- [ ] `NavigationSplitView` for sidebar + inspector layouts

### Toolbars and Menus
- [ ] `ToolbarSpacer(.fixed)` - Separate toolbar groups
- [ ] Standard selectors for automatic menu icons
- [ ] Match contextual menu actions to swipe actions

### Organization and Layout
- [ ] `.formStyle(.grouped)` - Platform-optimized form layouts
- [ ] Title-style capitalization for section headers
- [ ] Respect automatic row height and padding

### Performance
- [ ] `GlassEffectContainer` - Combine multiple glass effects
- [ ] Profile with Instruments
- [ ] Test with accessibility settings

### Backward Compatibility
- [ ] `UIDesignRequiresCompatibility` in Info.plist only if needed (in an Xcode 27.3 build it applies only on OS 26.x; OS 27 ignores it)

---

## Audit Checklist

Use this checklist when auditing app for Liquid Glass adoption. 29 highest-impact items grouped by category:

### Build and Test
- [ ] Built with the current SDK and run on latest platform releases
- [ ] Tested with Reduce Transparency, Increase Contrast, and Reduce Motion
- [ ] Performance profiled with Instruments (scrolling, animations, memory)

### Remove Custom Overrides
- [ ] Custom backgrounds removed from navigation bars, toolbars, tab bars
- [ ] `presentationBackground` removed from sheets and popovers
- [ ] Hard-coded control heights and row heights removed
- [ ] Custom blur/material backgrounds removed from sheets and popovers

### Icons and App Icon
- [ ] App icon uses foreground/middle/background layers, composed in Icon Composer
- [ ] All appearance variants tested (light/dark/clear/tinted)
- [ ] Accessibility labels provided for all toolbar/menu icons

### Controls
- [ ] New capsule button shapes reviewed; `controlSize(.small)` for high-density layouts
- [ ] System colors used (not hard-coded RGB); glass button styles (`.glass`/`.glassProminent`) or `.borderedProminent`/`.bordered` adopted
- [ ] Controls have adequate spacing (no crowding glass-on-glass)
- [ ] Scroll edge effects applied where glass meets scrolling content

### Navigation and Layout
- [ ] Clear hierarchy: navigation layer (glass) vs content layer (no glass)
- [ ] Tab bar adapts to sidebar where appropriate (`.sidebarAdaptable`)
- [ ] Content safe areas checked; `.safeAreaPadding()` for edge-to-edge glass
- [ ] Background extension effect considered for split views
- [ ] Section headers updated to title-style capitalization
- [ ] `.formStyle(.grouped)` adopted for forms

### Menus and Toolbars
- [ ] Standard selectors used for automatic menu icons
- [ ] Swipe actions match contextual menu actions
- [ ] Toolbar items grouped logically (see `axiom-swiftui` iOS 26 reference)

### Windows and Modals
- [ ] Arbitrary window sizes supported (iPadOS); flexible layouts used
- [ ] Sheet content checked around increased corner radius

### Platform
- [ ] watchOS: Standard toolbar APIs and button styles adopted
- [ ] tvOS: Standard focus APIs for Liquid Glass on focus
- [ ] `GlassEffectContainer` used for multiple nearby glass effects
- [ ] `UIDesignRequiresCompatibility` key considered if needed (ignored on OS 27 in 27-SDK builds)

---

## Resources

**WWDC**: 2025-219, 2025-323 (Build a SwiftUI app with the new design)

**Docs**: /TechnologyOverviews/liquid-glass, /TechnologyOverviews/adopting-liquid-glass, /design/Human-Interface-Guidelines/materials, /bundleresources/information-property-list/uidesignrequirescompatibility

**Sample Code**: /SwiftUI/Landmarks-Building-an-app-with-Liquid-Glass

**Skills**: axiom-design (skills/liquid-glass.md), axiom-swiftui, axiom-accessibility

---

**Platforms**: not visionOS (visionOS uses `glassBackgroundEffect`)
**Xcode**: 26+
