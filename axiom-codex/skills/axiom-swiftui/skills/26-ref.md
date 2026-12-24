
# SwiftUI 26 Features

## Overview

Comprehensive guide to new SwiftUI features in iOS 26, iPadOS 26, macOS Tahoe, watchOS 26, and visionOS 26. From the Liquid Glass design system to rich text editing, these enhancements make SwiftUI more powerful across all Apple platforms.

**Core principle** From low level performance improvements all the way up through the buttons in your user interface, there are some major improvements across the system.

## When to Use This Skill

- Adopting the Liquid Glass design system
- Implementing rich text editing with AttributedString
- Embedding web content with WebView
- Optimizing list and scrolling performance
- Using the @Animatable macro for custom animations
- Building 3D spatial layouts on visionOS
- Bridging SwiftUI scenes to UIKit/AppKit apps
- Implementing drag and drop with multiple items
- Creating 3D charts with Chart3D
- Adding widgets to visionOS or CarPlay
- Adding custom tick marks to sliders (chapter markers, value indicators)
- Constraining slider selection ranges with `enabledBounds`
- Customizing slider appearance (thumb visibility, current value labels)
- Creating sticky safe area bars with blur effects
- Opening URLs in in-app browser
- Using system-styled close and confirm buttons
- Applying glass button styles (iOS 26.1+)
- Controlling button sizing behavior
- Implementing compact search toolbars
- Adjusting line height or baseline spacing for text

## System Requirements

**Platforms**: not tvOS

---

## Liquid Glass Design System

**For comprehensive coverage**, see `axiom-design (skills/liquid-glass.md)` (design principles, variants, review pressure) and `axiom-design (skills/liquid-glass-ref.md)` (app-wide adoption guide). This section covers WWDC 256-specific APIs only.

### Automatic Adoption

With no code changes, navigation containers, tab bars, toolbars, toggles, segmented pickers, and sliders automatically adopt the new design. Bordered buttons default to capsule shape. Sheets get Liquid Glass background (remove any `presentationBackground` customizations).

### Toolbar APIs

#### ToolbarSpacer

```swift
.toolbar {
    ToolbarItem(placement: .bottomBar) { Button("Archive", systemImage: "archivebox") { } }
    ToolbarSpacer(.flexible, placement: .bottomBar)  // Push items apart
    ToolbarItem(placement: .bottomBar) { Button("Compose", systemImage: "square.and.pencil") { } }
}
// .fixed separates groups visually; .flexible pushes apart (like Spacer in HStack)
```

#### ToolbarItemGroup (Visual Grouping)

Items in a `ToolbarItemGroup` share a single glass background "pill". `ToolbarItemPlacement` says what an item does, and the system places it: use `confirmationAction` for the commit button and `cancellationAction` for dismiss. Apple documents an automatic accent background for `confirmationAction` only on macOS and Mac Catalyst; check how it renders on iOS, and apply `.buttonStyle(.glassProminent)` if it needs more emphasis. Use `.sharedBackgroundVisibility(.hidden)` to exclude items (e.g., avatars) from group background.

#### Toolbar Morphing

Attach `.toolbar {}` to individual views inside NavigationStack (not to NavigationStack itself). iOS 26 morphs between per-view toolbars during push/pop. Use `toolbar(id:)` with matching `ToolbarItem(id:)` across screens to keep items still. That works when both bars hold the same items; when one comes or goes, as "filter" does here, a matching item can still blur:

```swift
// MailboxList
.toolbar(id: "main") {
    ToolbarItem(id: "filter", placement: .bottomBar) { Button("Filter") { } }
    ToolbarSpacer(.flexible, placement: .bottomBar)
    ToolbarItem(id: "compose", placement: .bottomBar) { Button("New Message") { } }
}
// MessageList — "filter" absent (animates out)
.toolbar(id: "main") {
    ToolbarSpacer(.flexible, placement: .bottomBar)
    ToolbarItem(id: "compose", placement: .bottomBar) { Button("New Message") { } }
}
```

**#1 gotcha**: A toolbar on the NavigationStack itself shows no items.

#### DefaultToolbarItem

Reposition system-provided items (like search) within your toolbar layout:

```swift
DefaultToolbarItem(kind: .search, placement: .bottomBar)
// Replaces system's default placement of matching kind
```

Use in collapsed `NavigationSplitView` sidebar to specify which column shows search on iPhone.

#### User-Customizable Toolbars

`toolbar(id:)` enables user customization (rearrange, show/hide). Only `.secondaryAction` items support customization on iPadOS. Use `showsByDefault: false` for optional items. Add `ToolbarCommands()` for macOS menu item.

#### Other Toolbar Features

- `.navigationSubtitle("3 unread")` — Secondary line below title; custom subtitle placements and gotchas in `skills/toolbars.md` Pattern 14
- `.badge(3)` on toolbar items — Notification counts
- Monochrome icon rendering — Reduces visual noise; tint for meaning, not decoration
- Scroll edge blur — Automatic, no code required

### Bottom-Aligned Search

**Foundational search APIs**: See `skills/search-ref.md`. This section covers iOS 26 refinements only.

```swift
NavigationSplitView {
    List { }.searchable(text: $searchText)
}
// Bottom-aligned on iPhone, top trailing on iPad (automatic)
// Use placement: .sidebar to restore sidebar-embedded search on iPad
```

- `searchToolbarBehavior(.minimize)` — Compact search that expands on tap; `.minimize` compiles only for iOS and visionOS
- Search tab (`Tab(role: .search)`) — see swiftui-nav-ref Section 5.7

#### Known Issue (iOS 26.0): `.onGeometryChange` breaks `Tab(role: .search)` morph on first activation

**Symptom** On first activation of the search-role tab, the search field renders as a separate top bar (legacy `.navigationBarDrawer` placement) instead of morphing from the tab icon. The circular search-role icon still appears in the tab bar, so the visible failure is "two search affordances" rather than "no search." Subsequent activations render correctly.

**Cause** `.onGeometryChange(...) action: { state = ... }` *anywhere* in the TabView's subtree — on the body containing the TabView, on the TabView itself, or on any individual tab's content. The geometry-driven state write triggers a TabView re-render during initial layout that the search-tab morph integration doesn't recover from. Cached state on subsequent activations bypasses the issue.

**Fix** Don't write observable state from `.onGeometryChange` for any value the TabView's structure depends on. For one-time window-size reads at launch (e.g., to gate tab inclusion), seed `@State` once via `UIApplication.shared.connectedScenes`:

```swift
@State private var windowWidth: CGFloat = {
    UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .first?.effectiveGeometry.coordinateSpace.bounds.width ?? 0
}()
```

For continuous size tracking, push the observer outside the TabView's coordinate space (sibling `Color.clear`) or read from a `GeometryReader` *above* the TabView.

**Status** Reproduced on iOS 26.0, not on 26.5 or 27.3. Apply the fix only if you see the symptom. See `skills/nav-diag.md` Pattern 4e for full diagnosis, all the fix options, and verification steps.

### Glass Effect for Custom Views

```swift
Button("To Top", systemImage: "chevron.up") { scrollToTop() }
    .padding()
    .glassEffect()  // Add .interactive for custom controls on iOS
```

- `GlassEffectContainer` — Required when multiple glass elements are nearby (glass can't sample glass)
- `glassEffectID(_:in:)` — Fluid morphing transitions between glass elements using a namespace
- Sheet morphing — Use `.matchedTransitionSource` + `.navigationTransition(.zoom(...))` to morph sheets from buttons

### Button & Control Changes

- Capsule shape default for bordered buttons (override with `.buttonBorderShape(.roundedRectangle)`)
- `.controlSize(.extraLarge)` — extra-large control size
- `.controlSize(.small)` on containers — Denser controls
- `.buttonStyle(.glass)` / `.glassProminent` / `.glass(.regular.tint(.blue))` — Glass button styles (the `GlassButtonStyle(_:)` initializer is iOS 26.1+)
- `.buttonSizing(.automatic/.flexible/.fitted)` — Control button layout behavior
- `Button(role: .close)` / `Button(role: .confirm)` — System-styled close/confirm
- `ConcentricRectangle()` — corners resolve concentric with the container's (see Corner Concentricity below)
- Menus: icons on leading edge, consistent iOS/macOS

### Corner Concentricity (`ConcentricRectangle`)

A `Shape` whose corners resolve concentric to the container shape's corners — sharing a center with the container's corner radius — instead of using a hardcoded value. System containers (sheets, glass containers, widgets) provide the container shape automatically; give a custom container one with `.containerShape(_:)`. When a corner sits far from the container's corner the resolved radius can be zero (square corner) — pass `.concentric(minimum:)` to guarantee a floor. If the container shape isn't a `RoundedRectangularShape`, the result is an inset version of the container shape.

The device's screen is a container too: a view that extends to the display's rounded corners (under `.ignoresSafeArea()`) resolves its corners concentric to the hardware's, and on a device with square corners they resolve to zero. So never look up the screen's corner radius — not through a private screen property, not from a per-model table; let the shape resolve it.

```swift
// Inside a sheet/glass container/widget the container shape is provided;
// on a custom container, set .containerShape(.rect(cornerRadius: 32)) on the container.
CardContent()
    .padding(12)
    .background(ConcentricRectangle(corners: .concentric(minimum: .fixed(8))).fill(.background))

// A custom bottom sheet, shaped like the Notes Format sheet: fixed top corners,
// bottom corners concentric with the device's
SheetContent()
    .background(
        ConcentricRectangle(uniformTopCorners: .fixed(24), uniformBottomCorners: .concentric)
            .fill(.background)
            .ignoresSafeArea()
    )
```

Give a bottom-attached sheet concentric bottom corners, not zero. Flush with the screen edge they resolve to the display's own radius, so the sheet reads as continuing below the glass; once it's inset (a floating detent, or any padding) they keep the display's center, where a zero radius would show a square corner inside the rounded screen.

On iPhone Duo, concentricity follows each display's corner shape — `ConcentricRectangle` (UIKit: `UICornerConfiguration`) fits both displays without per-device radii. See skills/iphone-duo.md (Match the new corners and support landscape).

| API | Notes |
|-----|-------|
| `ConcentricRectangle()` | All four corners `.concentric` |
| `init(corners:isUniform:)` | One `Edge.Corner.Style` for every corner; `isUniform: true` resolves each corner, then applies the largest radius to all |
| Per-corner/per-edge inits | `topLeadingCorner:…`, `uniformTopCorners:uniformBottomCorners:`, `uniformLeadingCorners:uniformTrailingCorners:`, plus mixed edge+corner combinations — mix concentric and fixed corners in one shape |
| `.rect(corners:isUniform:)` and friends | Static `Shape` sugar mirroring each initializer |
| `Edge.Corner.Style` | `.fixed(_:)`, `.concentric`, `.concentric(minimum:)`; expressible by int/float literal (`corners: 12`); animatable |
| `RoundedRectangularShape` | Protocol for containers whose corners resolve concentrically (`Capsule` conforms); `corners(in:)` → `RoundedRectangularShapeCorners?` |
| `GeometryProxy.containerCornerInsets` | Insets of the container's corners, for manual layout near corners |
| `GeometryProxy.concentricCornerRadii` / `concentricCornerRadii(in:)` `OS27` | Read back the resolved concentric radii for a frame without drawing a shape — for custom drawing (`Canvas`), animations, or a surface a `Shape` can't express (the result is optional) |

There is no `.containerConcentric` corner style. Use `RoundedRectangle`/`Capsule` when the radius must not track the container; `ConcentricRectangle` supersedes `ContainerRelativeShape` (rounded-rect only) for concentric nesting.

---

## Slider Enhancements

Sliders support custom tick marks, constrained selection ranges, current value labels, and thumb visibility control.

### Slider Ticks

Core types: `SliderTick<V>`, `SliderTickContentForEach`, `SliderTickBuilder`

```swift
// Static ticks with labels
Slider(value: $value, in: 0...10) {
    Text("Rating")
} ticks: {
    SliderTick(0) { Text("Min") }
    SliderTick(5) { Text("Mid") }
    SliderTick(10) { Text("Max") }
}

// Dynamic ticks from collection
SliderTickContentForEach(stops, id: \.self) { value in
    SliderTick(value) { Text("\(Int(value))°").font(.caption2) }
}

// Step-based ticks (called for each step value)
Slider(value: $volume, in: 0...10, step: 2, label: { Text("Volume") }, tick: { value in
    SliderTick(value) { Text("\(Int(value))") }
})
```

**API constraint**: `SliderTickContentForEach` requires `Data.Element` to match `SliderTick<V>` value type. For custom structs, extract numeric values: `chapters.map(\.time)` then look up labels via `chapters.first(where: { $0.time == time })`.

### Full-Featured Slider

```swift
Slider(
    value: $rating, in: 0...100,
    neutralValue: 50,           // Starting point / center value
    enabledBounds: 20...80,     // Restrict selectable range
    label: { Text("Rating") },
    currentValueLabel: { Text("\(Int(rating))") },
    minimumValueLabel: { Text("0") },
    maximumValueLabel: { Text("100") },
    ticks: { SliderTick(50) { Text("Mid") } },
    onEditingChanged: { editing in print(editing ? "Started" : "Ended") }
)
```

### sliderThumbVisibility

`.sliderThumbVisibility(.hidden)` — Hide thumb for media progress indicators and minimal UI. Options: `.automatic`, `.visible`, `.hidden`. Always visible on watchOS.

---

## New View Modifiers

### safeAreaBar

Custom bars that inset the safe area and extend the scroll edge effect:

```swift
List { ForEach(1...20, id: \.self) { Text("\($0). Item") } }
    .safeAreaBar(edge: .bottom) {
        Text("Bottom Action Bar").padding(.vertical, 15)
    }
    .scrollEdgeEffectStyle(.soft, for: .bottom) // or .hard
```

Insets the safe area like `safeAreaInset`, and also extends the edge effect of the scroll views that inset affects, so the scroll edge effect (`.automatic` unless set to `.soft` or `.hard` with `scrollEdgeEffectStyle`) runs under the bar. A second overload takes a horizontal edge for side bars. Prefer it to `.overlay(alignment: .bottom)`, which leaves the last rows under the bar. Give the bar no background of its own; a `.bar` material paints a flat band over the edge effect. For ordinary actions, use `ToolbarItem(placement: .bottomBar)` inside a navigation container instead.

### Section Index (`sectionIndexLabel`, `listSectionIndexVisibility`)

The vertical strip of letters on a list's trailing edge that jumps to a section. `sectionIndexLabel(_:)` gives a `Section` its entry; `listSectionIndexVisibility(_:)` overrides whether the strip shows.

```swift
List(sections) { section in
    Section(section.title) {
        ForEach(section.rows) { row in
            RowView(row)
        }
    }
    .sectionIndexLabel(section.indexTitle)   // typically a single character
}
```

`sectionIndexLabel` must be attached to the **`Section`**, as above — it is implemented as a view trait, so putting it on a row or on the `List` silently does nothing, with no compiler error. Passing `nil` is legal and explicitly means "no label for this section", which is how you drop a section from the index when the title is computed.

**The index appears by default** as soon as any section carries an index label — `.listSectionIndexVisibility(.visible)` only forces it, `.hidden` suppresses it. Sections without a label are omitted from the index, which is the supported way to keep some sections out of it.

**To show a letter that has no content** (a full A–Z strip over sparse data), add an empty section that carries the index label and hide its header.

**Deriving the labels is where this actually goes wrong.** SwiftUI gives you the strip; choosing each section's letter is your code, and a naive `first.uppercased()` is an i18n bug:

- Diacritics land in the wrong bucket — fold first (`name.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: .current)`) so *Ángel* files under A rather than a catch-all.
- Non-Latin scripts break entirely. Japanese, Korean, Chinese, Greek and Cyrillic names all collapse into one bucket. The correct tool is UIKit's `UILocalizedIndexedCollation` — `currentCollation`, `sectionIndexTitles`, and `sectionForObject(_:collationStringSelector:)` — which produces kana sections for `ja`, jamo for `ko`, and so on. It needs an `@objc` sort-key on an `NSObject` subclass, so budget real time for it rather than assuming A–Z generalizes.
- If the data comes from `CNContactStore`, honor `CNContactsUserDefaults.shared().sortOrder` — users can choose First/Last, and ignoring it makes your sections disagree with every other app on the device.

| API | Availability |
|-----|--------------|
| `sectionIndexLabel(_:)` | All platforms |
| `listSectionIndexVisibility(_:)` | iOS, watchOS, visionOS — unavailable on macOS, tvOS |

Mind the asymmetry: `sectionIndexLabel` compiles on macOS and tvOS, but those platforms have no index to display it in, so the label is dead weight there.

**watchOS presents it differently** — instead of a persistent strip, the current section's index label appears beside the scroll indicator while the user turns the crown.

**HIG constraint** — do not put an index on a list whose rows carry trailing controls such as disclosure indicators. Both occupy the trailing edge and users cannot reliably hit one without the other. See axiom-design (skills/hig.md), "Should this list have a section index?".

The usual resolution is not to drop the `NavigationLink` but to hide its chevron — the row keeps pushing and keeps announcing as a link:

```swift
List(groups) { group in
    Section(group.letter) {
        ForEach(group.people) { person in
            NavigationLink(value: person) { Text(person.displayName) }
        }
    }
    .sectionIndexLabel(group.letter)
}
.navigationLinkIndicatorVisibility(.hidden)
```

### Section Margins (`listSectionMargins`)

```swift
Section("Recents") {
    ForEach(recents) { RowView($0) }
}
.listSectionMargins(.horizontal, nil)   // nil = system margins, explicitly
```

`listSectionMargins(_ edges: Edge.Set = .all, _ length: CGFloat?)`. Default margins derive from the list style, list section spacing, and the list's content margins; **this modifier overrides all of that completely** for the edges named, leaving other edges unchanged. For sections with headers or footers, the margins apply around those, not just the rows.

iOS and visionOS only — unavailable on macOS, tvOS and watchOS.

Unlike `.padding()`, `length` here has **no default**, so the argument is mandatory — but `nil` is a legal value and restores the system margins. Mandatory argument, not mandatory number. Reach for a real value only when the system's section margins are demonstrably wrong; see axiom-design (skills/hig.md), "What spacing, padding, or margin value should I use?".

### dataDetection OS27

`.dataDetection(_:options:)` makes detected data in a view's text content tappable — links, emails, phone numbers, postal addresses, calendar events, money, measurements, flight/shipment numbers, payment IDs. **iOS / watchOS / visionOS 27, and native macOS 27.3** — the macOS SDK has a `_DataDetection_SwiftUI` overlay, annotated `macOS 27.2`, but **macOS 27.2 doesn't ship it**: loading its install name fails with `no such file`. macOS 27.3 ships it, and the modifier renders there (measured through `ImageRenderer`; tapping not tested). Gate on `if #available(macOS 27.3, *)`, not the annotation's 27.2. A macOS deployment target of 27.2 links the overlay strongly (`LC_LOAD_DYLIB`; weakly at a 26.0 target, measured), so an app targeting exactly 27.2 that uses it won't launch on macOS 27.2 (dyld rejects a missing strong-linked library; not run on 27.2): target 27.3, or below 27.2 with the `#available` gate. **Mac Catalyst has no overlay** (`no such module '_DataDetection_SwiftUI'`), although the interface's `@available` names `macCatalyst 27.2`. Gate with `#if !targetEnvironment(macCatalyst) && !os(tvOS)`: `#available` can't exclude a platform. When deploying below 27 (macOS: below 27.2; a 27.2 target isn't viable, above), also wrap the call in `if #available(iOS 27, watchOS 27, visionOS 27, macOS 27.3, *)`. SwiftUI equivalent of UIKit's `UITextView.dataDetectorTypes`, backed by the semantic `DataDetector` engine (not legacy `NSDataDetector`).

```swift
// From the _DataDetection_SwiftUI cross-import overlay
Text(message).dataDetection()                              // .all
Text(message).dataDetection([.link, .phoneNumber, .calendarEvent])
```

`DataDetector.MatchType` (DataDetection): `.link`, `.emailAddress`, `.phoneNumber`, `.postalAddress`, `.calendarEvent`, `.moneyAmount`, `.measurement`, `.flightNumber`, `.shipmentTrackingNumber`, `.paymentIdentifier`, `.all`. `Options` supplies document date/timeZone/languageCode/region for relative parsing. For non-UI detection use `String.dataDetectorMatches(_:options:)` (async sequence of `DataDetector.Match`); in 27 the whole `Match` tree also gains `Codable`/`Hashable`.

### onOpenURL Enhancement

```swift
@Environment(\.openURL) var openURL
// openURL(url, prefersInApp: true) — Opens in SFSafariViewController-style in-app browser
// Default Link opens in Safari; prefersInApp keeps users in your app
```

### searchToolbarBehavior

See `skills/search-ref.md` for foundational `.searchable` APIs. For compact search on iOS and visionOS (`.minimize` is unavailable on macOS, tvOS and watchOS):

```swift
.searchable(text: $searchText)
.searchToolbarBehavior(.minimize)  // Compact button, expands on tap
```

Also: `.searchPresentationToolbarBehavior(.avoidHidingContent)` keeps title visible during search.

**Button roles, GlassButtonStyle, buttonSizing** — See Liquid Glass Design System section above.

### lineHeight

Sets the baseline-to-baseline distance between text lines. More intuitive than `.lineSpacing()` which measures bottom-of-line to top-of-next-line.

#### Presets

```swift
Text("Lorem ipsum...")
    .lineHeight(.loose)     // Increased spacing for open layouts
    .lineHeight(.tight)     // Reduced spacing for compact layouts
    .lineHeight(.normal)    // Constant height based on point size multiple
    .lineHeight(.variable)  // Uses font metrics for height calculation
```

#### Precise Control

```swift
// Scale proportionally to font size
Text("Scales with text size")
    .lineHeight(.multiple(factor: 2))

// Relative to point size with fixed increase
Text("Point-size relative")
    .lineHeight(.leading(increase: 30))

// Absolute fixed value — does NOT scale with Dynamic Type
Text("Fixed height")
    .lineHeight(.exact(points: 30))
```

#### AttributedString Support

```swift
var s = AttributedString("Paragraph\nwith multiple\nlines.")
s.lineHeight = .exact(points: 32)
s.lineHeight = .multiple(factor: 2.5)
s.lineHeight = .loose
```

#### Comparison with Existing APIs

| API | Measures |
|-----|----------|
| `.lineHeight()` | Baseline to baseline |
| `.lineSpacing()` | Bottom of line to top of next |
| `.font(.body.leading(.tight))` | Font-level leading preset |

**Cross-reference** `axiom-design (skills/typography-ref.md)` — Full typography system including Dynamic Type, tracking, and internationalization

---

## iPad Enhancements

### Menu Bar

#### Access common actions via swipe-down menu

```swift
.commands {
    TextEditingCommands() // Same API as macOS menu bar

    CommandGroup(after: .newItem) {
        Button("Add Note") {
            addNote()
        }
        .keyboardShortcut("n", modifiers: [.command, .shift])
    }
}
// Creates menu bar on iPad when people swipe down
```

### Resizable Windows

#### Fluid resizing on iPad

```swift
// MIGRATION REQUIRED:
// Remove deprecated property list key in iPadOS 26:
// UIRequiresFullScreen (entire key deprecated, all values)

// For split view navigation, system automatically shows/hides columns
// based on available space during resize
NavigationSplitView {
    Sidebar()
} detail: {
    Detail()
}
// Adapts to resizing automatically
```

---

## macOS Window Enhancements

### Synchronized Window Resize Animations

```swift
.windowResizeAnchor(.topLeading) // macOS only — a View modifier, not a Scene one

// SwiftUI now synchronizes animation between content view size changes
// and window resizing - great for preserving continuity when switching tabs
```

---

## Performance Improvements

### List Performance (macOS Focus)

#### Massive gains for large lists

- **6x faster loading** for lists of 100,000+ items on macOS
- **Up to 16x faster updates** for the same lists
- Even bigger gains for larger lists
- Improvements benefit all platforms (iOS, iPadOS, watchOS)

```swift
List(trips) { trip in // 100k+ items
    TripRow(trip: trip)
}
// Loads 6x faster, updates up to 16x faster on macOS
```

### Scrolling Performance

#### Reduced dropped frames

SwiftUI has improved scheduling of user interface updates on iOS and macOS. This improves responsiveness and lets SwiftUI do even more work to prepare for upcoming frames. All in all, it reduces the chance of your app dropping a frame while scrolling quickly at high frame rates.

### Nested ScrollViews with Lazy Stacks

#### Photo carousels and multi-axis scrolling

```swift
ScrollView(.horizontal) {
    LazyHStack {
        ForEach(photoSets) { photoSet in
            ScrollView(.vertical) {
                LazyVStack {
                    ForEach(photoSet.photos) { photo in
                        PhotoView(photo: photo)
                    }
                }
            }
        }
    }
}
// Nested scrollviews now properly delay loading with lazy stacks
// Great for building photo carousels
```

### SwiftUI Performance Instrument

#### New profiling tool in Xcode

Available lanes:
- **Long view body updates** — Identify expensive body computations
- **Platform view updates** — Track UIKit/AppKit bridging performance
- Other performance problem areas

**Cross-reference** skills/swiftui-performance.md — Master the SwiftUI Instrument

---

## Swift Concurrency Integration

### Compile-Time Data Race Safety

```swift
@Observable
class TripStore {
    var trips: [Trip] = []

    func loadTrips() async {
        trips = await TripService.fetchTrips()
        // Swift 6 verifies data race safety at compile time
    }
}
```

**Benefits** Find bugs in concurrent code before they affect your app

**Cross-reference** axiom-concurrency — Swift 6 strict concurrency patterns

---

## @Animatable Macro

### Overview

Simplifies custom animations by automatically synthesizing `animatableData` property.

#### Before (@Animatable macro)

```swift
struct HikingRouteShape: Shape {
    var startPoint: CGPoint
    var endPoint: CGPoint
    var elevation: Double
    var drawingDirection: Bool // Don't want to animate this

    // Tedious manual animatableData declaration
    var animatableData: AnimatablePair<CGPoint.AnimatableData,
                        AnimatablePair<Double, CGPoint.AnimatableData>> {
        get {
            AnimatablePair(startPoint.animatableData,
                          AnimatablePair(elevation, endPoint.animatableData))
        }
        set {
            startPoint.animatableData = newValue.first
            elevation = newValue.second.first
            endPoint.animatableData = newValue.second.second
        }
    }
}
```

#### After (@Animatable macro)

```swift
@Animatable
struct HikingRouteShape: Shape {
    var startPoint: CGPoint
    var endPoint: CGPoint
    var elevation: Double

    @AnimatableIgnored
    var drawingDirection: Bool // Excluded from animation

    // animatableData automatically synthesized!
}
```

#### Key benefits
- Delete manual `animatableData` property
- Use `@AnimatableIgnored` for properties to exclude
- SwiftUI automatically synthesizes animation data

**Cross-reference** SwiftUI Animation (swiftui-animation-ref skill) — Comprehensive animation guide covering VectorArithmetic, Animatable protocol, @Animatable macro, animation types, Transaction system, and performance optimization

---

## 3D Spatial Layout (visionOS)

### Alignment3D

#### Depth-based layout

```swift
struct SunPositionView: View {
    @State private var timeOfDay: Double = 12.0

    var body: some View {
        HikingRouteView()
            .spatialOverlay(alignment: sunAlignment) {
                SunView()
            }
    }

    var sunAlignment: Alignment3D {
        // Align sun in 3D space based on time of day
        Alignment3D(
            horizontal: .center,
            vertical: .top,
            depth: .back
        )
    }
}
```

`Alignment3D` is not an `Alignment`, so it cannot be passed to `.overlay(alignment:)`. Depth-aware placement goes through `.spatialOverlay(alignment:content:)`, which takes an `Alignment3D` and is visionOS-only.

### Manipulable Modifier

#### Interactive 3D objects

```swift
Model3D(named: "WaterBottle")
    .manipulable() // People can pick up and move the object
```

### Surface Snapping APIs

```swift
@Environment(\.surfaceSnappingInfo) var snappingInfo: SurfaceSnappingInfo

var body: some View {
    VStackLayout().depthAlignment(.center) {
        Model3D(named: "waterBottle")
            .manipulable()

        Pedestal()
            .opacity(snappingInfo.classification == .table ? 1.0 : 0.0)
    }
}
```

---

## Scene Bridging

### Overview

Scene bridging allows your UIKit and AppKit lifecycle apps to interoperate with SwiftUI scenes. Apps can use it to open SwiftUI-only scene types or use SwiftUI-exclusive features right from UIKit or AppKit code.

### Supported Scene Types

#### From UIKit/AppKit apps, you can now use

- `MenuBarExtra` (macOS)
- `ImmersiveSpace` (visionOS)
- `RemoteImmersiveSpace` (macOS → Vision Pro)
- `AssistiveAccess` (iOS)

### Scene Modifiers

Works with scene modifiers like:
- `.windowStyle()`
- `.immersiveEnvironmentBehavior()`

### RemoteImmersiveSpace

#### Mac app renders stereo content on Vision Pro

```swift
// In your macOS app
@main
struct MyMacApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }

        RemoteImmersiveSpace(id: "stereoView") {
            // Render stereo content on Apple Vision Pro
            // Uses CompositorServices
        }
    }
}
```

#### Features
- Mac app renders stereo content on Vision Pro
- Hover effects and input events supported
- Uses CompositorServices and Metal

### AssistiveAccess Scene

#### Special mode for users with cognitive disabilities

```swift
@main
struct MyApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }

        AssistiveAccess {
            SimplifiedUI() // UI shown when iPhone is in Assistive Access mode
        }
    }
}
```

---

## AppKit Integration Enhancements

### SwiftUI Sheets in AppKit

```swift
// Show SwiftUI view in AppKit sheet
let hostingController = NSHostingController(rootView: SwiftUISettingsView())
presentAsSheet(hostingController)
// Great for incremental SwiftUI adoption
```

### NSGestureRecognizerRepresentable

```swift
// Bridge AppKit gestures to SwiftUI
struct AppKitPanGesture: NSGestureRecognizerRepresentable {
    func makeNSGestureRecognizer(context: Context) -> NSPanGestureRecognizer {
        NSPanGestureRecognizer()
    }

    func updateNSGestureRecognizer(_ recognizer: NSPanGestureRecognizer, context: Context) {
        // Update configuration
    }
}
```

### NSHostingView in Interface Builder

NSHostingView can now be used directly in Interface Builder for gradual SwiftUI adoption.

---

## RealityKit Integration

### Observable Entities

```swift
@Observable
class RealityEntity {
    var position: SIMD3<Float>
    var rotation: simd_quatf
}

struct MyView: View {
    @State private var entity = RealityEntity()

    var body: some View {
        // SwiftUI views automatically observe changes
        Text("Position: \(entity.position.x)")
    }
}
```

### PresentationComponent

Present SwiftUI popovers, alerts, and sheets directly from RealityKit entities.

```swift
// Present SwiftUI popovers from RealityKit entities
let popover = Entity()
mapEntity.addChild(popover)
popover.components[PresentationComponent.self] = PresentationComponent(
    isPresented: $popoverPresented,
    configuration: .popover(arrowEdge: .bottom),
    content: DetailsView()
)
```

### Additional Improvements

- `ViewAttachmentComponent` — add SwiftUI views to entities
- `GestureComponent` — entity touch and gesture responsiveness
- Enhanced coordinate conversion API
- Synchronizing animations, binding to components
- New sizing behaviors for RealityView

---

## WebView & WebPage

WebKit adds SwiftUI-native `WebView` and `WebPage`. **Platforms**: not watchOS/tvOS. tvOS has no `WKWebView` at all; for script evaluation there use JavaScriptCore (see `axiom-swift (skills/tvos.md)`).

`WebView(url:)` (takes `URL?`) displays a page; `WebView(page)` with a `WebPage` (`@Observable`; `title` is a non-optional `String`, `url` is `URL?`) gives you state and control:

```swift
import WebKit

struct InAppBrowser: View {
    let articleURL: URL
    @State private var page = WebPage()

    var body: some View {
        VStack {
            Text(page.isLoading ? "Loading…" : page.title)

            WebView(page)
                .onAppear {
                    if page.url == nil { page.load(articleURL) }
                }

            HStack {
                Button("Back") {
                    if let item = page.backForwardList.backList.last { page.load(item) }
                }
                .disabled(page.backForwardList.backList.isEmpty)
                Button("Forward") {
                    if let item = page.backForwardList.forwardList.first { page.load(item) }
                }
                .disabled(page.backForwardList.forwardList.isEmpty)
            }
        }
    }
}
```

**Keep the buttons in a view that also reads `isLoading`.** Before WebKit 27.3, changes to `backForwardList` aren't observed (184634983, fixed in Safari 27.3). Measured on the iOS 26.5 simulator: the list is right whenever it's read, but a view that reads only `backForwardList` never re-renders, so its Back button stays disabled. This sample stays current there because the same body also reads `page.isLoading`; reading `page.url` instead lagged one navigation. On the iOS 27.3 simulator, a list-only view updates too. macOS 26 should get the fix with the Safari 27.3 update (release notes; not measured).

### WebView view modifiers

Ten modifiers ship in this family. Nine of them are available on iOS, macOS, and visionOS (not watchOS or tvOS); the tenth, `webViewContextMenu(menu:)`, is macOS-only.

| Modifier | Argument |
|---|---|
| `webViewScrollPosition(_:)` | `Binding<ScrollPosition>` — read/restore scroll offset |
| `webViewOnScrollGeometryChange(for:of:action:)` | observes the internal scroll view's `ScrollGeometry` |
| `webViewScrollInputBehavior(_:for:)` | `ScrollInputBehavior` + `ScrollInputKind` — **visionOS-only in practice**, see below |
| `webViewContentBackground(_:)` | `Visibility` — whether the web content paints its own background |
| `webViewBackForwardNavigationGestures(_:)` | `.automatic` / `.enabled` / `.disabled` |
| `webViewMagnificationGestures(_:)` | `.automatic` / `.enabled` / `.disabled` |
| `webViewLinkPreviews(_:)` | `.automatic` / `.enabled` / `.disabled` |
| `webViewElementFullscreenBehavior(_:)` | `.automatic` / `.enabled` / `.disabled` |
| `webViewTextSelection(_:)` | any `TextSelectability` |
| `webViewContextMenu(menu:)` | `ViewBuilder` closure over the activated element info — macOS only |

**These modifiers carry no doc comments in the SDK.** Signatures and availability are verifiable; Apple's stated semantics are not. Treat behavioral claims below as ranked suspects to test, not as guarantees.

#### `webViewScrollInputBehavior` is visionOS-only in practice

It compiles on iOS and macOS, but every `ScrollInputKind` value is unavailable there (`handGestureShortcut` is watchOS-only; `look` and `look(axes:)` are visionOS-only), so nothing can be passed. It is not the fix for an iOS or macOS scrolling problem.

#### WebView inside NavigationStack

A `WebView` owns an internal scroll view, and a navigation container computes safe-area insets so content scrolls under the bar. Those two facts collide, and the collisions look like "scrolling is broken."

- **`.ignoresSafeArea()` is the first thing to remove.** It is correct for a full-bleed presentation and wrong inside a `NavigationStack` with a toolbar — it discards the insets the stack just computed, and the internal scroll view's content inset is what suffers.
- **Bar looks wrong rather than scrolling?** Try `webViewContentBackground(.hidden)`. If the web content paints an opaque background there is nothing for the bar material or scroll-edge effect to sample.
- **Diagnose with `webViewOnScrollGeometryChange`** rather than guessing. It reports the real `ScrollGeometry`, which turns "feels wrong" into whether `contentInsets` is off by exactly the bar height.

**On iOS, toolbar requires a navigation container.** `.toolbar` and `.navigationTitle` render into a `NavigationStack` / `NavigationSplitView` (or a sheet with its own stack). Outside one they silently do nothing — so toolbar chrome around a `WebView` means accepting the stack's inset management, not avoiding it.

#### Form-submission hook + navigation tweaks OS27

`WebPage.NavigationDeciding` gains `willSubmit(formInfo:) async` (default no-op), observing form submissions: `WebPage.FormInfo` carries `targetFrame` / `sourceFrame` (`FrameInfo`), `submissionURL`, `httpMethod`, and `formValues: [String: String]`. `WebPage.NavigationPreferences` adds `alternateRequest: URLRequest?`, `overrideReferrer: String?`, `isGlobalPrivacyControlEnabled: Bool`, and `allowsJSHandleCreationInPageWorld: Bool`. iOS, macOS, and visionOS 27.

### WebPage is not WKWebView

Models routinely write `WKWebView` API, or plausible inventions, against `WebPage`. None of these exist:

| Written | Real API |
|---|---|
| `page.goBack()`, `goForward()`, `canGoBack`, `canGoForward` | `page.load(item)` with `backForwardList.backList.last` / `forwardList.first`; disable on `backList.isEmpty` / `forwardList.isEmpty` |
| `page.loadFileURL(_:allowingReadAccessTo:)` | none; serve local files through a `URLSchemeHandler` (below) |
| `page.navigationDecider = …`, `.webViewNavigationDecider(…)` | pass it to `WebPage(configuration:navigationDecider:)` |
| `WebPage(configuration: WKWebViewConfiguration)` | `WebPage.Configuration`, a value type copied at init, so assigning its fields later does nothing; its `userContentController` is a shared object, so scripts and handlers added to it later do apply. `WebPage` has no `configuration` property |
| `decidePolicyFor(navigationAction:preferences:)` | `decidePolicy(for:preferences:)`; the wrong name compiles silently (below) |
| `WebPage.NavigationDecision` | returns `WKNavigationActionPolicy` / `WKNavigationResponsePolicy` |
| `NavigationAction.targetFrame` | `NavigationAction.target` (`FrameInfo?`) |
| `response.isForMainFrame`, `response.canShowMIMEType` | only `response.response` and `response.canShowMimeType` |
| `URLSchemeHandler.transactions(for:)` | `reply(for:)` |
| `page.userContentController` | `config.userContentController.add(_:contentWorld:name:)`, in your script's `.world(name:)`, not `.page`: a handler is callable from every frame in its world (`addScriptMessageHandler(_:contentWorld:name:)` is the `WKScriptMessageHandlerWithReply` form); the controller retains the handler strongly, so the handler holds the page or its owner only `weak` |
| `page.evaluateJavaScript(_:)` | `callJavaScript(_:arguments:in:contentWorld:)`; the string is a function body, so `return` the value (`"document.title"` returns `nil`); pass values as `arguments`, never interpolated |

**A misnamed decider method fails silently.** Every `NavigationDeciding` requirement has a default, so a near-miss name (`decidePolicyFor(navigationAction:preferences:)`, a dropped `inout`) compiles with no warning and is never called; the default allows the navigation, so an allowlist or new-window handler in it does nothing. Log from the decider once and confirm it fires. `WKNavigationDelegate` near-misses usually warn "nearly matches optional requirement"; treat that warning as a defect. Prefer `func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy` over the `decisionHandler:` form (no handler to forget or call twice), and implement it or the `preferences:` variant, not both: with the `preferences:` variant present, the other is never called.

**New-window links.** `WebPage` has no new-window API. A `target="_blank"` link reaches the decider with `action.target == nil`, and returning `.allow` does nothing; the page stays where it was. Load the request in place or open it externally, and return `.cancel`. Make the decider a class with a `weak` page: the page keeps its own copy of a struct decider, so setting `page` after init never reaches it, and the page retains its decider, so a strong back-reference leaks both.

```swift
import SwiftUI
import UniformTypeIdentifiers
import WebKit

@MainActor final class PortalDecider: WebPage.NavigationDeciding {
    weak var page: WebPage?
    let allowedHosts: Set<String>
    let openExternally: (URL) -> Void

    init(allowedHosts: Set<String>, openExternally: @escaping (URL) -> Void) {
        self.allowedHosts = allowedHosts
        self.openExternally = openExternally
    }

    func decidePolicy(for action: WebPage.NavigationAction,
                      preferences: inout WebPage.NavigationPreferences) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        guard url.scheme == "https", let host = url.host(), allowedHosts.contains(host) else {
            if action.target?.isMainFrame ?? true, action.navigationType == .linkActivated,
               url.scheme == "https" { openExternally(url) }
            return .cancel
        }
        if action.target == nil {
            page?.load(action.request)
            return .cancel
        }
        return .allow
    }
}

@MainActor func makePortalPage(store: WKWebsiteDataStore, helperJS: String,
                               openExternally: @escaping (URL) -> Void) -> WebPage {
    var config = WebPage.Configuration()
    config.websiteDataStore = store
    config.userContentController.addUserScript(WKUserScript(
        source: helperJS, injectionTime: .atDocumentStart, forMainFrameOnly: true,
        in: .world(name: "helper")))
    let decider = PortalDecider(allowedHosts: ["portal.example.com"], openExternally: openExternally)
    let page = WebPage(configuration: config, navigationDecider: decider)
    decider.page = page
    return page
}

nonisolated struct LocalFolderHandler: URLSchemeHandler {
    let root: URL

    func reply(for request: URLRequest) -> AsyncThrowingStream<URLSchemeTaskResult, any Error> {
        let root = root.standardizedFileURL.resolvingSymlinksInPath()
        return AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    guard let url = request.url else { throw URLError(.badURL) }
                    let file = root.appending(path: url.path(percentEncoded: false))
                        .standardizedFileURL.resolvingSymlinksInPath()
                    guard file.pathComponents.starts(with: root.pathComponents) else {
                        throw URLError(.noPermissionsToReadFile)
                    }
                    let data = try Data(contentsOf: file)
                    let mime = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
                    continuation.yield(.response(URLResponse(url: url, mimeType: mime,
                                                             expectedContentLength: data.count, textEncodingName: "utf-8")))
                    continuation.yield(.data(data))
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}

@MainActor func makeManualPage(folder: URL) -> WebPage {
    var config = WebPage.Configuration()
    config.urlSchemeHandlers[URLScheme("manual")!] = LocalFolderHandler(root: folder)
    config.websiteDataStore = .nonPersistent()
    let page = WebPage(configuration: config)
    page.load(URL(string: "manual://local/index.html")!)
    return page
}
```

- **The decider also sees subframes.** An off-list iframe (payment, CAPTCHA, SSO) is cancelled, and so is a hostless `about:blank`/`about:srcdoc` frame: add the host, or return `.allow` first when `action.target?.isMainFrame == false`. Non-`https` links (`mailto:`, `tel:`) are cancelled too; widen the scheme check if the site uses them.
- **Gating on `.linkActivated` keeps redirects and `location` assignments from opening Safari, but not a script-synthesized `click()`**, which also arrives as `.linkActivated`. `NavigationAction` has no user-gesture flag.
- **Sign-out** with a per-user `WKWebsiteDataStore(forIdentifier: userID)`: release every `WebPage` and `WebView` using the store (WebKit requires it before removal), then `await store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)` so the data is gone even if removal fails, and `try await WKWebsiteDataStore.remove(forIdentifier: userID)`.
- **Relative paths** (`css/`, `images/`) in the manual resolve against `manual://local/` and come back through the handler. `URLScheme(_:)` is failable and rejects schemes WebKit already handles.
- **JavaScript into the helper's world**: `page.callJavaScript(body, arguments: [...], contentWorld: .world(name: "helper"))`.

---

## TextEditor with AttributedString

### Overview

SwiftUI's new support for rich text editing is great for experiences like commenting on photos. TextView now supports AttributedString!

**Note** The WWDC transcript uses "TextView" as editorial language. The actual SwiftUI API is `TextEditor` which now supports `AttributedString` binding for rich text editing.

#### Plain Text vs Rich Text

- **For plain text**: Prefer `TextField("Label", text: $text, axis: .vertical)` over `TextEditor` — supports placeholder text, consistent styling, and automatic vertical expansion
- **For rich text**: Use `TextEditor` with `AttributedString` binding — `TextField` does not support `AttributedString`

### Rich Text Editing

```swift
struct CommentView: View {
    @State private var comment = AttributedString("Enter your comment")

    var body: some View {
        TextEditor(text: $comment)
            // Built-in text formatting controls included
            // Users can apply bold, italic, underline, etc.
    }
}
```

#### Features
- Built-in text formatting controls (bold, italic, underline, colors, etc.)
- Binding to `AttributedString` preserves formatting
- Automatic toolbar with formatting options

### Advanced AttributedString Features

#### Customization options
- Paragraph styles
- Attribute transformations
- Constrain which attributes users can apply

**Cross-reference** axiom-integration — AttributedString for Apple Intelligence Use Model action

---

## Drag and Drop Enhancements OS27

Container-based dragging is `iOS 27.0` / `visionOS 27.0` / `macOS 26.0` — unavailable on tvOS and watchOS.

### Multiple Item Dragging

#### Drag multiple items based on selection

```swift
struct PhotoGrid: View {
    @State private var selectedPhotos: [Photo.ID] = []

    var body: some View {
        ScrollView {
            LazyVGrid(columns: gridColumns) {
                ForEach(model.photos) { photo in
                    view(photo: photo)
                        .draggable(containerItemID: photo.id)
                }
            }
        }
        .dragContainer(for: Photo.self) { draggedIDs in
            photos(ids: draggedIDs)
        }
        .dragContainerSelection(selectedPhotos)
    }
}
```

**Key APIs**:
- `.draggable(containerItemID:containerNamespace:)` marks each item as part of a drag container (namespace defaults to `nil`)
- `.dragContainer(for:in:)` provides the typed items lazily when a drop occurs; the payload closure receives the dragged item IDs
- `.dragContainerSelection(_:containerNamespace:)` supplies the current selection — it is a separate modifier, not a `dragContainer` argument

### DragConfiguration (macOS)

#### Customize supported operations

```swift
.dragConfiguration(DragConfiguration(allowMove: false, allowDelete: true))
```

`DragConfiguration(allowMove:allowDelete:)` is macOS-only — iOS and visionOS mark it `unavailable`, and the only initializer there is `DragConfiguration(allowMove:)`. `allowDelete` is what makes the `.delete` drop operation reachable, and `.delete` is macOS-only for the same reason.

### Observing Drag Events

```swift
.onDragSessionUpdated { session in
    let ids = session.draggedItemIDs(for: Photo.ID.self)
    if session.phase == .ended(.delete) {   // macOS only
        trash(ids)
        deletePhotos(ids)
    }
}
```

The other operations `.ended(_:)` can carry — `.cancel`, `.forbidden`, `.copy`, `.move` — are available everywhere the modifier is, so the same closure works on iOS against those.

### Drag Preview Formations (macOS)

```swift
.dragPreviewsFormation(.stack) // Items stack nicely on top of one another

// Other formations: .default, .pile, .list, .none
// (there is no .grid formation)
```

Neither `dragPreviewsFormation(_:)` nor `DragDropPreviewsFormation` exists on iOS.

Combine `.dragContainer`, `.dragConfiguration` and `.onDragSessionUpdated` on the same scroll view for a complete multi-item drag experience; `.dragPreviewsFormation` adds the macOS-only preview arrangement.

---

## 3D Charts

### Overview

Swift Charts supports three-dimensional plotting with `Chart3D`. Key components: `Chart3D` (container), `SurfacePlot` (continuous surfaces), `Chart3DPose` (camera control), and the `Chart3DSurfaceStyle` protocol (surface appearance, implemented by `BasicChart3DSurfaceStyle`).

### Chart3D Container

```swift
import Charts

Chart3D {
    SurfacePlot(x: "x", y: "y", z: "z") { x, z in
        sin(x) * cos(z)
    }
    .foregroundStyle(Gradient(colors: [.orange, .pink]))
}
.chartXScale(domain: -3...3)
.chartYScale(domain: -3...3)
.chartZScale(domain: -3...3)
```

`Chart3D` also accepts data collections:

```swift
Chart3D(dataPoints) { point in
    // 3D mark for each data point
}
```

### SurfacePlot

Renders continuous surfaces from a mathematical function of x and z — `y = f(x, z)`. The closure receives the two inputs and returns the plotted y value.

```swift
SurfacePlot(x: "X Axis", y: "Y Axis", z: "Z Axis") { x, z in
    sin(sqrt(x * x + z * z))
}
```

#### Surface Styling

```swift
SurfacePlot(x: "X", y: "Y", z: "Z") { x, z in sin(x) * cos(z) }
    .foregroundStyle(.blue)                        // Solid color
    .roughness(0.3)                                // 0 = smooth, 1 = rough

// Height-based coloring (color maps to the returned y value)
    .foregroundStyle(.heightBased(yRange: -1.0...1.0))

// Custom gradient mapped to height
    .foregroundStyle(.heightBased(
        Gradient(colors: [.blue, .green, .yellow, .red]),
        yRange: -1.0...1.0
    ))
```

Available surface styles: `.heightBased` (color by the returned y value), `.normalBased` (color by surface normal direction).

#### Multiple Surfaces

```swift
Chart3D {
    SurfacePlot(x: "X", y: "Y", z: "Z") { x, z in sin(x) * cos(z) }
    SurfacePlot(x: "X", y: "Y", z: "Z") { x, z in cos(x) * sin(z) + 2 }
}
```

### Chart3DPose (Camera Control)

Controls the viewing angle. Pass as value for static positioning, or bind for interactive rotation.

```swift
@State private var chartPose: Chart3DPose = .default

Chart3D { /* ... */ }
    .chart3DPose(chartPose)      // Static — read-only
    .chart3DPose($chartPose)     // Binding — enables drag-to-rotate
```

Predefined poses: `.default`, `.front`, `.back`, `.top`, `.bottom`, `.left`, `.right`

Custom pose with specific angles:

```swift
Chart3DPose(azimuth: .degrees(45), inclination: .degrees(30))
```

Animate between poses:

```swift
Button("Top View") { withAnimation { chartPose = .top } }
```

### Chart3DCameraProjection

Controls how 3D depth is projected to 2D.

```swift
Chart3D { /* ... */ }
    .chart3DCameraProjection(.perspective)    // Objects shrink with distance
    .chart3DCameraProjection(.orthographic)   // Objects maintain size regardless of depth
    .chart3DCameraProjection(.automatic)      // System decides
```

### Z-Axis Modifiers

All existing chart axis modifiers have z-axis equivalents:
- `.chartZScale(domain:)` — Set z-axis range
- `.chartZAxis(.visible)` — Z-axis visibility; `.chartZAxis { }` supplies custom labels and grid lines

---

## Widgets & Controls

### Controls on watchOS and macOS

#### watchOS

```swift
struct FavoriteLocationControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "FavoriteLocation") {
            ControlWidgetButton(action: MarkFavoriteIntent()) {
                Label("Mark Favorite", systemImage: "star")
            }
        }
    }
}
// Access from watch face or Shortcuts
```

#### macOS

Controls now appear in Control Center on Mac.

### Widgets on visionOS

#### Level of detail customization

```swift
struct CountdownWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "Countdown") { entry in
            CountdownView(entry: entry)
        }
    }
}

struct PhotoCountdownView: View {
    @Environment(\.levelOfDetail) var levelOfDetail: LevelOfDetail

    var body: some View {
        switch levelOfDetail {
        case .default:
            RecentPhotosView() // Full detail when close
        case .simplified:
            CountdownView()   // Simplified when further away
        default:
            CountdownView()
        }
    }
}
```

### Widgets on CarPlay

#### Live Activities on CarPlay

Live Activities now appear on CarPlay displays for glanceable information while driving.

### Additional Widget Features

- Push-based updating API
- New relevance APIs for watchOS

---

## Migration Checklist

### Deprecated APIs

#### ❌ Remove in iPadOS 26
```xml
<key>UIRequiresFullScreen</key>
<!-- Entire property list key is deprecated (all values) -->
```

Apps must support resizable windows on iPad.

### Automatic Adoptions (Recompile Only)

✅ Liquid Glass design for navigation, tab bars, toolbars
✅ Bottom-aligned search on iPhone
✅ List performance improvements (6x loading and up to 16x updating for 100,000+ items on macOS)
✅ Scrolling performance improvements
✅ System controls (toggles, pickers, sliders) new appearance
✅ Bordered buttons default to capsule shape
✅ Updated control heights (slightly taller on macOS)
✅ Monochrome icon rendering in toolbars
✅ Menus: icons on leading edge, consistent across iOS and macOS
✅ Sheets morph out of dialogs automatically
✅ Scroll edge blur/fade under system toolbars

### Audit Items (Remove Old Customizations)

⚠️ Remove `presentationBackground` from sheets (let Liquid Glass material shine)
⚠️ Remove extra backgrounds/darkening effects behind toolbar areas
⚠️ Remove hard-coded control heights (use automatic sizing)
⚠️ Update section headers to title-style capitalization (no longer auto-uppercased)

### Manual Adoptions (Code Changes)

🔧 Toolbar spacers (`.fixed`)
🔧 Tinted prominent buttons in toolbars
🔧 Glass effect for custom views (`.glassEffect()`)
🔧 `glassEffectID` for morphing transitions between glass elements
🔧 `GlassEffectContainer` for multiple nearby glass elements
🔧 `sharedBackgroundVisibility(.hidden)` to remove toolbar item from group background
🔧 Sheet morphing from buttons (`.navigationTransition(.zoom(sourceID:in:))`)
🔧 Compact search toolbar (`.searchToolbarBehavior(.minimize)`, iOS and visionOS only)
🔧 Extra large control size (`.controlSize(.extraLarge)`)
🔧 Concentric rectangle shape (`ConcentricRectangle`)
🔧 iPad menu bar (`.commands`)
🔧 Window resize anchor (`.windowResizeAnchor()`, macOS-only View modifier)
🔧 @Animatable macro for custom shapes/modifiers
🔧 WebView for web content
🔧 TextEditor with AttributedString binding
🔧 Slider ticks (`SliderTick`, `SliderTickContentForEach`)
🔧 Slider thumb visibility (`.sliderThumbVisibility()`)
🔧 Safe area bars with blur (`.safeAreaBar()` + `.scrollEdgeEffectStyle()`)
🔧 In-app URL opening (`openURL(url, prefersInApp: true)`)
🔧 Close and confirm button roles (`Button(role: .close)`)
🔧 Glass button styles (`.glass`/`.glassProminent`; the `GlassButtonStyle(_:)` init is iOS 26.1+)
🔧 Button sizing control (`.buttonSizing()`)
🔧 Toolbar morphing transitions (per-view `.toolbar {}` inside NavigationStack)
🔧 DefaultToolbarItem for system components in toolbars
🔧 Stable toolbar items (`toolbar(id:)` with matched IDs across screens)
🔧 User-customizable toolbars (`toolbar(id:)` with `CustomizableToolbarContent`)
🔧 Line height control (`.lineHeight()` — baseline-to-baseline distance)
🔧 Tab bar minimization (`.tabBarMinimizeBehavior(.onScrollDown)`)
🔧 Tab view bottom accessory (`.tabViewBottomAccessory(isEnabled:content:)` — iOS 26.1+)

---

## Best Practices

- **Performance**: Profile with new SwiftUI Instrument; use lazy stacks in nested ScrollViews; trust automatic list performance improvements
- **Liquid Glass**: Recompile and test first; use toolbar spacers; attach `.toolbar {}` to individual views (not NavigationStack); remove `presentationBackground` from sheets; use `GlassEffectContainer` for nearby glass elements
- **Layout**: `.padding()` and `.safeAreaPadding()` frame content identically, but `.safeAreaPadding` reports its length as safe area to descendants, so shape-style backgrounds bleed through it. Both move a `ScrollView`'s indicator in; `.contentMargins(_:_:for: .scrollContent)` keeps it at the edge. Use `.ignoresSafeArea()` only when you want content at the edge. See `skills/layout-ref.md` for the measured comparison
- **Rich Text**: Bind `AttributedString` to `TextEditor`; constrain attributes for your UX
- **Spatial (visionOS)**: Use `Alignment3D` for depth; `.manipulable()` only where it makes sense

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Old design still showing | Check Info.plist for `UIDesignRequiresCompatibility` (it keeps the old design on OS 26), then clean build (Shift-Cmd-K) and rebuild |
| Search remains at top on iPhone | Place `.searchable` on `NavigationSplitView`, not on `List` directly |
| @Animatable "Cannot automatically synthesize 'animatableData'" | Each stored `var` must conform to `Animatable` or `VectorArithmetic`, or be marked `@AnimatableIgnored`. A `let` is skipped with no diagnostic, so it never animates. `@State` fails even when marked (`produced an unexpected getter`): keep the state in a parent or child view, or write `animatableData` by hand. `CGPoint`/`CGSize`/`CGRect`/`Angle` are `Animatable`, not `VectorArithmetic` — marking them ignored is not the fix |
| Rich text formatting lost in TextEditor | Bind `AttributedString`, not `String` |
| Drag delete not working | Enable `.dragConfiguration(allowDelete: true)` AND observe `.onDragSessionUpdated` — macOS only; iOS has no `.delete` drop operation |
| SliderTickContentForEach won't compile | Iterate over numeric values (`chapters.map(\.time)`), not custom structs — see Slider section |
| Toolbar not morphing during navigation | Move `.toolbar {}` from NavigationStack to each view inside it — see Liquid Glass section |
| `.toolbarBackground` for `.tabBar` ignored | It has no effect on the iPhone's floating tab bar, on the TabView or on a tab's content. Use `.toolbarColorScheme(_:for: .tabBar)` on each tab's content (on the TabView it does nothing) and `.tint(_:)` on the TabView for the selected item. (Separate from the wrong-glass-variant cold-start bug, which no modifier fixes — see `axiom-design (skills/liquid-glass.md)` Known iOS 26 Limitations.) |

---

## Resources

**WWDC**: 2025-256, 2025-278 (What's new in widgets), 2025-231 (Meet WebKit for SwiftUI), 2025-306 (Optimize SwiftUI performance with Instruments), 2025-323 (Build a SwiftUI app with the new design), 2025-313 (Bring Swift Charts to the third dimension), 2025-280 (Cook up a rich text experience in SwiftUI with AttributedString)

**Docs**: /swiftui, /swiftui/defaulttoolbaritem, /swiftui/toolbarspacer, /swiftui/searchtoolbarbehavior, /swiftui/view/toolbar(id:content:), /swiftui/view/tabbarminimizebehavior(_:), /swiftui/view/tabviewbottomaccessory(isenabled:content:), /swiftui/slider, /swiftui/slidertick, /swiftui/slidertickcontentforeach, /webkit, /foundation/attributedstring, /charts, /charts/chart3d, /charts/surfaceplot, /charts/chart3dpose, /charts/chart3dcameraprojection, /charts/chart3dsurfacestyle, /realitykit/presentationcomponent, /swiftui/view/sectionindexlabel(_:), /swiftui/view/listsectionindexvisibility(_:), /swiftui/view/listsectionmargins(_:_:)

**Skills**: skills/swiftui-performance.md, axiom-design (skills/liquid-glass.md), axiom-design (skills/hig.md), axiom-concurrency, axiom-integration, skills/search-ref.md

---

**Primary source** WWDC 2025-256 "What's new in SwiftUI". Additional content from 2025-323 (Build a SwiftUI app with the new design), 2025-231 (Meet WebKit for SwiftUI), and Apple documentation.
