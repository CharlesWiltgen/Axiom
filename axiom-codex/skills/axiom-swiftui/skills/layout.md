
# SwiftUI Adaptive Layout

## Overview

Discipline-enforcing skill for building layouts that respond to available space rather than device assumptions. Covers tool selection, size class limitations, iPad free-form windows, and common anti-patterns.

**Core principle:** Your layout should work correctly if Apple ships a new device tomorrow, or if iPadOS adds a new multitasking mode next year. Respond to your container, not your assumptions about the device.

## When to Use This Skill

- "How do I make this layout work on iPad and iPhone?"
- "Should I use GeometryReader or ViewThatFits?"
- "My layout breaks in Split View / Stage Manager"
- "Size classes aren't giving me what I need"
- "Designer wants different layout for portrait vs landscape"
- "Preparing app for iPad window resizing"

## Decision Tree

```
"I need my layout to adapt..."
│
├─ TO AVAILABLE SPACE (container-driven)
│   │
│   ├─ "Pick best-fitting variant"
│   │   → ViewThatFits
│   │
│   ├─ "Animated switch between H↔V"
│   │   → AnyLayout + condition
│   │
│   ├─ "Read size for calculations"
│   │   → onGeometryChange
│   │
│   └─ "Custom layout algorithm"
│       → Layout protocol
│
├─ TO PLATFORM TRAITS
│   │
│   ├─ "Compact vs Regular width"
│   │   → horizontalSizeClass (⚠️ iPad limitations)
│   │
│   ├─ "Accessibility text size"
│   │   → dynamicTypeSize.isAccessibilitySize
│   │
│   └─ "Platform differences"
│       → #if os() / Environment
│
└─ TO WINDOW SHAPE (aspect ratio)
    │
    ├─ "Portrait vs Landscape semantics"
    │   → Geometry + custom threshold
    │
    ├─ "Auto show/hide columns"
    │   → NavigationSplitView (adapts automatically)
    │
    └─ "Window lifecycle"
        → @Environment(\.scenePhase)
```

## Tool Selection

### Quick Decision

```
Do you need a calculated value (width, height)?
├─ YES → onGeometryChange
└─ NO → Do you need animated transitions?
         ├─ YES → AnyLayout + condition
         └─ NO → ViewThatFits
```

### When to Use Each Tool

| I need to... | Use this | Not this |
|-------------|----------|----------|
| Pick between 2-3 layout variants | `ViewThatFits` | `if size > X` |
| Switch H↔V with animation | `AnyLayout` | Conditional HStack/VStack |
| Read container size | `onGeometryChange` | `GeometryReader` |
| Adapt to accessibility text | `dynamicTypeSize` | Fixed breakpoints |
| Detect compact width | `horizontalSizeClass` | `UIDevice.idiom` |
| Detect narrow window on iPad | Geometry + threshold | Size class alone |
| Hide/show sidebar | `NavigationSplitView` | Manual column logic |
| Custom layout algorithm | `Layout` protocol | Nested GeometryReaders |

---

## Pattern 1: ViewThatFits

**Use when:** You have 2-3 layout variants and want SwiftUI to pick the first that fits.

```swift
ViewThatFits {
    // First choice: horizontal
    HStack {
        Image(systemName: "star")
        Text("Favorite")
        Spacer()
        Button("Add") { }
    }

    // Fallback: vertical
    VStack {
        HStack {
            Image(systemName: "star")
            Text("Favorite")
        }
        Button("Add") { }
    }
}
```

**Limitation:** ViewThatFits doesn't expose which variant was chosen. If you need that state for other views, use AnyLayout instead.

---

## Pattern 2: AnyLayout for Animated Switching

**Use when:** You need animated transitions between layouts, or need to know current layout state.

```swift
struct AdaptiveStack<Content: View>: View {
    @Environment(\.horizontalSizeClass) var sizeClass

    let content: Content

    var layout: AnyLayout {
        sizeClass == .compact
            ? AnyLayout(VStackLayout(spacing: 12))
            : AnyLayout(HStackLayout(spacing: 20))
    }

    var body: some View {
        layout {
            content
        }
        .animation(.default, value: sizeClass)
    }
}
```

#### For Dynamic Type

(Switching layout on `dynamicTypeSize` is layout. Verifying the result at accessibility sizes is axiom-accessibility.)

```swift
@Environment(\.dynamicTypeSize) var dynamicTypeSize

var layout: AnyLayout {
    dynamicTypeSize.isAccessibilitySize
        ? AnyLayout(VStackLayout())
        : AnyLayout(HStackLayout())
}
```

---

## Pattern 3: onGeometryChange (Preferred for Geometry)

**Use when:** You need actual dimensions for calculations. Preferred over GeometryReader.

```swift
struct ResponsiveGrid: View {
    @State private var columnCount = 2

    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: columnCount)) {
            ForEach(items) { item in
                ItemView(item: item)
            }
        }
        .onGeometryChange(for: Int.self) { proxy in
            max(1, Int(proxy.size.width / 150))
        } action: { newCount in
            columnCount = newCount
        }
    }
}
```

#### For aspect ratio detection (iPad "orientation")

```swift
struct WindowShapeReader: View {
    @State private var isWide = true

    var body: some View {
        content
            .onGeometryChange(for: Bool.self) { proxy in
                proxy.size.width > proxy.size.height * 1.2
            } action: { newValue in
                isWide = newValue
            }
    }
}
```

---

## Pattern 4: GeometryReader (When Necessary)

**Use when:** You need geometry during the layout phase (not just as a side effect).

```swift
// ✅ CORRECT: Constrained GeometryReader
VStack {
    GeometryReader { geo in
        Text("Width: \(geo.size.width)")
    }
    .frame(height: 44)  // MUST constrain!

    Button("Next") { }
}

// ❌ WRONG: Unconstrained
VStack {
    GeometryReader { geo in
        Text("Width: \(geo.size.width)")
    }
    // No intrinsic size: it takes the space the stack has left. Against a
    // sibling that is also flexible, the two split the space evenly.
    Button("Next") { }
}
```

---

## Pattern 5: ScrollView Fallback for Non-Shrinkable Content

**Use when:** Content has a real minimum size — a form, a button stack, fixed-size artwork — and the window can shrink below it. At 27 every window can: clipping the confirm button off-screen is a resize bug, not an edge case.

```swift
ViewThatFits(in: .vertical) {
    CheckoutForm()                    // fits when the window is tall enough
    ScrollView { CheckoutForm() }     // fallback: same content, scrollable
}
```

The `ScrollView` variant must come **last** — when nothing fits, `ViewThatFits` displays the *last* child, so a ScrollView in first place leaves the user with the clipped, unscrollable form. Measured with `ViewThatFits(in: .vertical)`, 300-point content in a 200×100 frame: ScrollView-first displayed the fixed branch, ScrollView-last displayed the ScrollView. The ScrollView does not always "fit" — in a 200×400 frame, where the fixed form fits, ScrollView-first displayed the ScrollView, the first child that fits, as documented. When the fixed variant fits, you keep non-scrolling behavior (Spacer-based centering, no bounce).

If the content should simply always scroll, skip `ViewThatFits`:

```swift
ScrollView { CheckoutForm() }
    .scrollBounceBehavior(.basedOnSize)   // no bounce while everything fits
```

**State does not carry across the flip:** the two `CheckoutForm`s are separate views, each with its own `@State`, so what the user typed into one isn't in the other. Measured on iOS 27.3: the first branch kept its state across repeated flips, but the `ScrollView` branch came back with fresh state every time, as did both children of an `if`/`else`. Keep drafts and focus in the model (see State Survives the Transition below).

---

## Pattern 6: Readable Width for Text Columns

**Use when:** A text column is constrained to the window edges — in a wide window it becomes an unreadable 1,200-point line. SwiftUI has no `readableContentGuide`; this is the worked equivalent:

```swift
ScrollView {
    ArticleBody()
        .frame(maxWidth: 680, alignment: .leading)  // cap the column
        .frame(maxWidth: .infinity)                 // center the capped column
        .padding(.horizontal)
}
```

The two-frame idiom is the whole trick: the inner frame caps line length, the outer frame re-expands to claim the window width so the column centers instead of hugging the leading edge.

Larger type earns a wider column — scale the cap with Dynamic Type instead of hardcoding:

```swift
@ScaledMetric(relativeTo: .body) private var readableWidth: CGFloat = 680
```

UIKit's `readableContentGuide` does all of this automatically, including the Dynamic Type response — see axiom-uikit (skills/adaptive-layout.md). Apply the cap to *text columns*, not to grids or media, which should keep using the full width.

---

## Size Class Truth Table (iPad)

| Configuration | Horizontal | Vertical |
|--------------|------------|----------|
| Full screen portrait | `.regular` | `.regular` |
| Full screen landscape | `.regular` | `.regular` |
| 2/3 Split View, landscape | `.regular` | `.regular` |
| 2/3 Split View, portrait | `.compact` | `.regular` |
| 1/2 Split View, landscape | `.regular` on 12.9- and 13-inch, `.compact` on 11-inch and smaller | `.regular` |
| 1/3 Split View | `.compact` | `.regular` |
| Slide Over | `.compact` | `.regular` |
| With keyboard | (unchanged) | (unchanged) |

**Key insight:** An iPad app can be horizontally `.compact` at half the screen, or at two thirds in portrait, not just at a third or in Slide Over. For finer control, use geometry.

## Size Class Truth Table (iPhone Duo)

| Display | Horizontal | Vertical |
|---|---|---|
| Outer, portrait | `.compact` | `.regular` |
| Outer, landscape | `.compact` | `.compact` |
| Inner, full screen | `.regular` | `.regular` |
| Inner, one half of Split View | `.compact` | `.regular` |

Opening the device moves the app to the inner display mid-session: horizontal becomes `.regular`, and vertical does too if the outer display was in landscape — adapt, and keep state. Apple's talks left the Split View half unstated; measured on the 27.1 Duo simulator it reports `.compact` width, like the outer display — read it from the environment rather than inferring `.regular` from the display. Full guidance: skills/iphone-duo.md.

---

## iPad Free-Form Windows

### What Applies

- Windows resize freely by dragging; there are no fixed Split View sizes
- `UIRequiresFullScreen` is **deprecated**
- iPad has a menu bar, populated via `.commands`
- `NavigationSplitView` adapts its column visibility automatically

### Apple's Guideline

> "Resizing an app should not permanently alter its layout. Be opportunistic about reverting back to the starting state whenever possible."

**Translation:** Don't save layout state based on window size. When window returns to original size, layout should too.

### NavigationSplitView Auto-Adaptation

```swift
// Columns automatically show/hide with the available width
NavigationSplitView {
    Sidebar()
} content: {
    ContentList()
} detail: {
    DetailView()
}
// No manual columnVisibility management needed
```

### Migration Checklist

- [ ] Remove `UIRequiresFullScreen` from Info.plist
- [ ] Test at arbitrary window sizes (not just 33/50/66%)
- [ ] Verify layout doesn't "stick" after resize
- [ ] Add menu bar commands for common actions
- [ ] Test Window Controls don't overlap toolbar items

---

## State Survives the Transition

Apple's guideline above is about *layout* reverting; the same bar applies to *state*. A resize or a stack↔split adaptation must not cost the user their place — scroll position, selection, focus, a half-typed draft, playing media. State survives when two things are true:

1. **It lives in your model, not in the view tree.** Anything held in `@State` inside a view that only exists in one layout branch dies when the branch switches.
2. **View identity is preserved across the change.** `if wide { HStack {...} } else { VStack {...} }` destroys and recreates the children — with their scroll positions, focus, and in-flight text — even if your model is intact. Use `AnyLayout` (see Pattern 2 above; the `swiftui-layout-auditor` flags this as identity loss).

#### Where each kind of state lives

| State | Mechanism that survives adaptation |
|-------|-----------------------------------|
| Navigation path / detail selection | selection + path bindings in your model — `NavigationSplitView` translates selection to push/pop when it collapses to compact width (skills/nav-ref.md 2.5) |
| Scroll position | `scrollPosition(id:)` binding you own (skills/containers-ref.md) |
| Table sort | `sortOrder` binding in your model; per-window Table state such as column customization persists via `@SceneStorage` — see axiom-macos (skills/swiftui-differences.md) |
| Search text / filters | the `searchable(text:)` binding and filter state in your model, not recreated per layout branch (skills/search-ref.md) |
| Expanded outline nodes | per-node `isExpanded` bindings — derive them from an expansion `Set` in your model (skills/containers-ref.md) |
| Inspector / sheet visibility | one `isPresented` binding driving whichever container the size class picks (skills/presentations.md) |
| Editing drafts | draft text in the model; a `TextField`'s un-bound view-local state dies with view identity |
| Media playback | the player object owned by the model — a player created in a view body is recreated on every re-render, and even a `@State`-held player dies when identity changes |
| Focus | `@FocusState` resets when the focused view's identity changes — one more reason to switch layout, not view trees |

The pattern behind every row is the audit question to ask of any adaptive screen: **"if this window were resized right now, which of the user's context would I still have?"** Anything whose only copy lives in a size-class-conditional view branch is the wrong answer.

#### The two-state-trees trap

```swift
// ❌ Separate "phone UI" and "pad UI" each owning state
if hSize == .compact {
    PhoneBrowser()     // its own @State: selection, scroll, search
} else {
    PadBrowser()       // a second, unrelated copy
}
// Crossing the size-class boundary abandons everything the user was doing.

// ✅ One model, two renderings
BrowserView(model: model)   // selection/scroll/search live in model;
                            // the view varies layout inside, identity intact
```

---

## Anti-Patterns

### ❌ Device Orientation Observer

```swift
// ❌ WRONG: Reports device, not window
NotificationCenter.default.addObserver(
    forName: UIDevice.orientationDidChangeNotification, ...
)

let orientation = UIDevice.current.orientation
if orientation.isLandscape { ... }
```

**Why it fails:** Reports physical device orientation, not window shape. Wrong in Split View, Stage Manager, iOS 26.

**Fix:** Use `onGeometryChange` to read actual window dimensions.

### ❌ Screen Bounds

```swift
// ❌ WRONG: Returns full screen, not your window
let width = UIScreen.main.bounds.width
if width > 700 { useWideLayout() }
```

**Why it fails:** In multitasking, your app may have only half or a third of the screen, or a window the user has resized to any width.

**Fix:** Read your view's actual container size.

### ❌ Device Model Checks

```swift
// ❌ WRONG: Breaks on new devices, wrong in multitasking
if UIDevice.current.userInterfaceIdiom == .pad {
    useWideLayout()
}
```

**Why it fails:** iPad in 1/3 Split View is narrower than iPhone 14 Pro Max landscape.

**Fix:** Respond to available space, not device identity.

### ❌ Unconstrained GeometryReader

```swift
// ❌ WRONG: no intrinsic size, so it takes the stack's leftover space
VStack {
    GeometryReader { geo in
        Text("Size: \(geo.size)")
    }
    Button("Next") { }
}
```

**Fix:** Constrain with `.frame()` or use `onGeometryChange`. The reader starves a sibling only when the sibling is flexible too — measured in a 300-point stack, a 40-point sibling kept its 40 points beside a reader at 260, while a flexible sibling beside a reader split 150/150.

### ❌ Size Class as Orientation Proxy

```swift
// ❌ WRONG: a full-screen iPad is .regular in both orientations
var isLandscape: Bool {
    horizontalSizeClass == .regular  // True in portrait too on a full-screen iPad!
}
```

**Fix:** Calculate from actual geometry if you need aspect ratio.

### ❌ Inject `.regular` to Fake iPad on a Wide iPhone

```swift
// ❌ WRONG: tries to make a wide iPhone window behave like iPad
content
    .environment(\.horizontalSizeClass, isWide ? .regular : .compact)
```

**Why it fails:** A wide window already reports `.regular` on its own. At 27 a resizable iPhone window (iPhone Mirroring, iPhone-only on iPad) keeps the `.phone` idiom, but its size classes follow the window (skills/layout-ref.md, Size Class Follows the Window — measured in the simulator's resize session, physical iPhone Mirroring, and an iPhone-only app on a physical iPad). At best an injected value matches the real trait; wherever it doesn't, the subtree and the scene disagree. With your own threshold, the subtree and the scene switch at different widths. With a fixed `.regular`, a narrow window keeps it, and a `.sidebarAdaptable` `TabView` with `.defaultTabBarPlacement(.sidebar)` then hides its tabs behind a collapsed sidebar at 402 points (measured on the iOS 27.0 simulator).

**Fix:** Read the real `horizontalSizeClass` for roomy-vs-constrained decisions, and let the system place the sidebar. Use geometry only for breakpoints finer than size class.

```swift
// ✅ The system picks tab bar or sidebar from the real size class and available space
var body: some View {
    let tabs = TabView {
        Tab("Summary", systemImage: "heart") { SummaryView() }
        Tab("Browse", systemImage: "square.grid.2x2") { BrowseView() }
    }
    .tabViewStyle(.sidebarAdaptable)

    if #available(iOS 27, *) {            // defaultTabBarPlacement is iOS 27
        tabs.defaultTabBarPlacement(.sidebar)
    } else {
        tabs
    }
}
```

Regular width doesn't guarantee a visible sidebar. Measured: a tab bar at 402 points and a sidebar at 1000 in the simulator's iPhone resize session; for an iPhone-only app on a physical iPad, a tab bar at 375 points and, at 683 points and `.regular`, the sidebar collapsed behind a toggle. When UI depends on the sidebar, read `@Environment(\.isTabViewSidebarAvailable)` (iOS 27) inside the tab content instead of the size class; Apple's doc comment says it reports a sidebar that "is (or can become) visible". For iPad apps the modifier has no effect; use `defaultAdaptableTabBarPlacement(_:)` (skills/iphone-duo.md).

---

## Pressure Scenarios

### "Designer wants iPhone-specific layout"

**Temptation:** `if UIDevice.current.userInterfaceIdiom == .phone`

**Response:** "I'll implement these as 'compact' and 'regular' layouts that switch based on available space. The iPhone layout will appear on iPad when the window is narrow. This future-proofs us for Stage Manager and free-form window resizing."

### "Just use GeometryReader, it's fine"

**Temptation:** Wrap everything in GeometryReader.

**Response:** "GeometryReader has known layout side effects — it expands greedily. `onGeometryChange` reads the same data without affecting layout."

### "Size classes worked before"

**Temptation:** Force everything through size class.

**Response:** "Size classes are coarse. A full-screen iPad is `.regular` in both orientations. I'll use size class for broad categories and geometry for precise thresholds."

### "We don't support iPad multitasking"

**Temptation:** `UIRequiresFullScreen = true`

**Response:** "Apple deprecated full-screen-only in iOS 26. Even without active Split View support, the app can't break when resized. Space-based layout costs the same."

### "The iPhone window is wide now — just force regular size class so it looks like iPad"

**Temptation:** `.environment(\.horizontalSizeClass, .regular)` on the root.

**Response:** "A wide resizable iPhone window already reports `.regular` — size classes follow the window even though the idiom stays `.phone`. Forcing `.regular` on the root keeps it when the window narrows, and a sidebar-adaptable `TabView` set to prefer a sidebar then hides its tabs. I'll adopt `.sidebarAdaptable` with `.defaultTabBarPlacement(.sidebar)` so the system shows the sidebar when there's room, and use geometry only for finer breakpoints."

---

## Resources

**WWDC**: 2025-208, 2024-10074, 2022-10056, 2026-278

**Skills**: skills/layout-ref.md, skills/debugging.md, axiom-design (skills/liquid-glass.md), axiom-uikit (skills/uikit-modernization.md), axiom-uikit (skills/adaptive-layout.md)
