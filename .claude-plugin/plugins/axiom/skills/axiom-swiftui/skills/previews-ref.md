
# SwiftUI Previews — API Reference

Comprehensive API reference for SwiftUI preview construction. For discipline guidance (performance rules, when to use, environment setup patterns), see `skills/previews.md`.

## Overview

This reference covers:

- **`#Preview` macro** — Basic form, named previews, traits, widget previews, Live Activity previews
- **`@Previewable` macro** — Inline dynamic properties
- **`PreviewModifier` protocol** — Shared expensive context across previews
- **`PreviewTrait`** — `.landscapeLeft`, `.sizeThatFitsLayout`, `.fixedLayout(width:height:)`, `.modifier(_:)`
- **Canvas modes** — Live, Resizable, Selectable, Variants
- **Variant Mode** — What it auto-varies and when to use
- **Development Assets** — Preview-only resources without bundle bloat
- **Known issues** — preview-target gotchas

---

## `#Preview` Macro

The entry point for all previews. Defined at the **top level of a source file** — not nested inside a type or function.

### Basic Form

```swift
#Preview {
    ContentView()
}
```

Works for SwiftUI views, UIKit `UIView` / `UIViewController`, and AppKit `NSView` / `NSViewController`. Apple ships the same macro shape across platforms; the return type adapts.

**UIKit:**

```swift
#Preview {
    let vc = WeatherViewController()
    vc.title = "Current Weather"
    return vc
}

#Preview {
    let view = WeatherView()
    view.icon = UIImage(systemName: "sun.max.fill")
    return view
}
```

**AppKit:**

```swift
#Preview {
    let vc = WeatherViewController()
    vc.title = "Current Weather"
    return vc
}
```

### Named Preview

The first positional argument is an optional `String` name. The name appears as the tab label when multiple previews exist in one file.

```swift
#Preview("Light mode") {
    ContentView()
}

#Preview("Dark mode") {
    ContentView()
        .preferredColorScheme(.dark)
}
```

### Traits — Variadic

After the name, the macro takes a variadic list of `PreviewTrait<Preview.ViewTraits>` values. Order does not matter.

```swift
#Preview("2x2 Grid", traits: .landscapeLeft) {
    CollageView(layout: .twoByTwoGrid)
}

#Preview("Sized", traits: .sizeThatFitsLayout) {
    Badge(text: "NEW")
}

#Preview("Fixed canvas", traits: .fixedLayout(width: 320, height: 200)) {
    InspectorPanel()
}

// Combining traits — both apply
#Preview("Multi-trait", traits: .landscapeLeft, .modifier(SampleData())) {
    ContentView()
}
```

### Signatures

For reference — `SwiftUI` declares the view forms and `WidgetKit` the widget and Live Activity forms (`UIKit` and `AppKit` declare the view and view-controller equivalents):

```swift
// SwiftUI views, body returns View
#Preview(_ name: String? = nil, body: @escaping () -> some View)

#Preview(_ name: String? = nil,
         traits: PreviewTrait<Preview.ViewTraits>...,
         body: @escaping () -> some View)

// One preview per argument, shown as a grid (Xcode 27; a macOS target needs macOS 27)
#Preview<T>(_ name: String? = nil,
         traits: PreviewTrait<Preview.ViewTraits>...,
         arguments: [T],
         body: @escaping (T) -> some View)

// Widget timeline-provider variant
#Preview(_ name: String? = nil,
         as family: WidgetFamily,
         widget: @escaping () -> some Widget,
         timelineProvider: @escaping () -> some TimelineProvider)

// Widget specific entries (result builder over TimelineEntry)
#Preview<Widget>(_ name: String? = nil,
         as family: WidgetFamily,
         widget: @escaping () -> Widget,
         @PreviewTimelineBuilder timeline: () -> [some TimelineEntry])

// Live Activity widget (result builder over ContentState)
#Preview<Widget, Attributes>(_ name: String? = nil,
         as viewKind: ActivityPreviewViewKind,
         using attributes: Attributes,
         widget: @escaping () -> Widget,
         @PreviewActivityBuilder<Attributes> contentStates: () -> [Attributes.ContentState])
```

Signatures are simplified — the actual macro definitions use platform conditionals and result-builder attributes, and the builder forms constrain their generic parameters (`Widget: Widget`, `Attributes: ActivityAttributes`). `timeline:` and `contentStates:` are result builders, so you list entries / states as statements without `return` or array literal. The Live Activity form is the odd one: it takes the attributes *type* as a generic parameter (to parameterize the builder) and an *instance* in `using attributes:`.

#### About `Preview.ViewTraits`

`PreviewTrait<Preview.ViewTraits>` is the parameterized type used for view-preview traits. `Preview.ViewTraits` is the only trait family in the SDK, and it covers orientation, sizing and modifiers. The widget and Live Activity forms take no `traits:` argument.

---

## Widget Previews

Widgets get dedicated `#Preview` forms because they need a timeline. The widget form takes the widget family as the first non-name argument, the widget closure as `widget:`, and either a `timelineProvider:` or an inline `timeline:`. Don't preview widgets on a Mac run destination: Xcode 27.3's release notes say "macOS widget previews now fail with a clear error."

### TimelineProvider Preview

```swift
#Preview(as: .systemSmall) {
    FrameWidget()
} timelineProvider: {
    RandomCollageProvider()
}
```

Useful when you want previews to exercise the real provider's snapshot/timeline logic.

### Specific Timeline Entries

```swift
#Preview(as: .systemSmall) {
    FrameWidget()
} timeline: {
    FrameEntry(date: .now,                                  photo: .sample1)
    FrameEntry(date: Date.now.addingTimeInterval(60),       photo: .sample2)
    FrameEntry(date: Date.now.addingTimeInterval(120),      photo: .sample3)
}
```

The `timeline:` closure uses a result-builder syntax — list entries as statements, not as an array literal. Best for visual iteration: bypass the provider entirely and supply the entries you want to render.

### Live Activity Preview

```swift
#Preview(as: .content, using: PizzaAttributes(pizzaName: "Margherita")) {
    PizzaActivityWidget()
} contentStates: {
    PizzaAttributes.ContentState(status: .baking,     minutesRemaining: 8)
    PizzaAttributes.ContentState(status: .ready,      minutesRemaining: 0)
    PizzaAttributes.ContentState(status: .delivering, minutesRemaining: 3)
}
```

`as:` takes an `ActivityPreviewViewKind`, not the attributes — `.content` for the Lock Screen / banner presentation, or `.dynamicIsland(.compact)` / `.minimal` / `.expanded` for the island. The attributes instance goes in `using attributes:`. `contentStates:` is a result-builder closure; list `ContentState` values as statements. The canvas lets you scrub through them.

---

## `@Previewable` Macro

Tags a dynamic-property declaration at the root of a `#Preview` body so it works inline without a wrapper view.

### Declaration

```swift
@attached(peer) macro Previewable()
```

### Usage — Eliminates Wrapper-View Boilerplate

**Without `@Previewable`** (wrapper view):

```swift
#Preview {
    struct Wrapper: View {
        @State private var isOn = true
        var body: some View {
            Toggle("Show all songs", isOn: $isOn)
        }
    }
    return Wrapper()
}
```

**With `@Previewable`:**

```swift
#Preview {
    @Previewable @State var isOn = true
    Toggle("Show all songs", isOn: $isOn)
}
```

### Composes with Any `DynamicProperty`

`@State`, `@Bindable`, `@Environment`, `@FocusState`, `@SceneStorage`, `@Query`, and any custom `DynamicProperty` wrapper — all work with `@Previewable`. A bare `@Previewable @Binding var` doesn't compile, because nothing supplies its projected value. To pass a binding to a child, tag a `@State` and use `$` as usual:

```swift
#Preview {
    @Previewable @State var value = 0
    ChildView(count: $value)
}
```

### Constraints

- **Must be at root scope** inside the `#Preview` body closure. Not in nested `if`, `for`, or function bodies.
- **Must come first**, before any other statement in the body: "'@Previewable' items must be at the beginning of the preview block".
- **Compile-time error** if used outside `#Preview`. Apple: "It is an error to use `@Previewable` outside of a `#Preview` body closure."
- **SwiftUI only.** Apple: "`Previewable()` is a SwiftUI-only macro and doesn't apply to UIKit or AppKit previews."

### What `#Preview` Generates Under the Hood

Per Apple's documentation: "tagged declarations become properties on the view, and all remaining statements form the view's body." Without the tag, the `@State` variable stays a local and the macro warns: "'@State' used inline will not work unless tagged with '@Previewable'". The tag is the opt-in.

---

## `PreviewModifier` Protocol

Apple's official answer for sharing expensive preview setup across multiple previews.

### Protocol Definition

```swift
@MainActor protocol PreviewModifier {
    associatedtype Context = Void   // omit makeSharedContext() when there is no context
    associatedtype Body: View
    typealias Content = PreviewModifierContent

    @MainActor static func makeSharedContext() async throws -> Context
    @MainActor func body(content: Content, context: Context) -> Body
}
```

The protocol is `@MainActor`. `Content` is a type alias for `PreviewModifierContent` — a type-erased preview body that you apply your shared context to. Concrete implementations may declare `makeSharedContext()` as synchronous `throws` if no async work is required (Swift allows satisfying an `async throws` requirement with a non-`async` method).

### Usage — Three Steps

1. **Define a struct conforming to `PreviewModifier`.** Pick a meaningful `Context` type (often your app's `@Observable` model or a SwiftData `ModelContainer`).
2. **Implement `static func makeSharedContext() async throws -> Context`.** This runs *once* across all previews using the modifier; cache result is shared.
3. **Implement `func body(content: Content, context: Context) -> some View`.** Inject the context into the previewed content.

### Canonical Example — `@Observable` Shared State

```swift
@Observable
class AppState {
    var expensiveObject = "Some expensive object"
}

struct SampleData: PreviewModifier {
    static func makeSharedContext() async throws -> AppState {
        let state = AppState()
        state.expensiveObject = "An expensive object to reuse in previews"
        return state
    }

    func body(content: Content, context: AppState) -> some View {
        content.environment(context)
    }
}

#Preview(traits: .modifier(SampleData())) {
    ComplexView()
}
```

`ComplexView` here is a SwiftUI view that does `@Environment(AppState.self) var appState`. Multiple `#Preview` calls with the same modifier share one `AppState` instance.

### Canonical Example — SwiftData `ModelContainer`

Apple's `PreviewModifier` documentation features this SwiftData variant:

```swift
import SwiftData

struct SampleData: PreviewModifier {
    static func makeSharedContext() throws -> ModelContainer {
        let container = try ModelContainer(for: Snack.self)
        container.mainContext.insert(Snack.potatoChips)
        return container
    }

    func body(content: Content, context: ModelContainer) -> some View {
        content.modelContainer(context)
    }
}

#Preview(traits: .modifier(SampleData())) {
    @Previewable @Query var snacks: [Snack]
    return SnackView(snack: snacks.first!)
}
```

Notes on this form:
- `makeSharedContext()` may drop `async` if no async work is needed — Swift's protocol-satisfaction rules allow a sync `throws` method to satisfy an `async throws` requirement.
- `@Previewable @Query` reads from the container the modifier supplied — the modifier and `@Query` cooperate via the same `ModelContainer`.
- The force-unwrap in `snacks.first!` is acceptable in a preview because the modifier inserted `Snack.potatoChips`; in production code, handle empty cases explicitly.

### `makeSharedContext()` is `async throws`

The context can come from async or failing setup (loading sample JSON from a bundle, opening a SwiftData container, doing one-time prefetch). If your setup is synchronous, just return:

```swift
static func makeSharedContext() async throws -> AppState {
    let state = AppState()
    state.products = Product.previewCatalog
    return state
}
```

If your setup genuinely needs async work, do it:

```swift
static func makeSharedContext() async throws -> Catalog {
    let url = Bundle.main.url(forResource: "catalog", withExtension: "json")!
    let (data, _) = try await URLSession.shared.data(from: url)   // file URLs work too
    return try JSONDecoder().decode(Catalog.self, from: data)
}
```

### Apply Via `.modifier(_:)` Trait

```swift
#Preview(traits: .modifier(SampleData())) { ... }

// Multi-trait
#Preview("RTL with seeded data",
         traits: .modifier(SampleData()), .landscapeLeft) {
    ContentView()
        .environment(\.layoutDirection, .rightToLeft)
}
```

The modifier is a `PreviewTrait`, so it composes with `.landscapeLeft`, `.sizeThatFitsLayout`, `.fixedLayout(width:height:)`, etc.

---

## `PreviewTrait` Quick Reference

`PreviewTrait<Preview.ViewTraits>` is the type Apple uses for the variadic `traits:` parameter. Constructed via static members.

| Trait | Effect |
|---|---|
| `.landscapeLeft` | Start preview in landscape-left orientation |
| `.landscapeRight` | Start preview in landscape-right orientation |
| `.portrait` | Force portrait |
| `.portraitUpsideDown` | Upside-down portrait |
| `.sizeThatFitsLayout` | Canvas sizes to the view's ideal size (no device frame) |
| `.fixedLayout(width:height:)` | Canvas sized to fixed dimensions |
| `.modifier(_:)` | Apply a `PreviewModifier` to the preview |
| `.assistiveAccess` | Assistive Access visual style (iOS and iPadOS; no effect elsewhere) |

The macro ignores traits that don't apply to the current context: `.portrait` does nothing in a visionOS preview.

For *device-level* options that aren't in the trait list (specific device model, dark mode, Dynamic Type size), use the canvas Device Settings popover instead — those aren't expressed as code traits.

### When to Use Code Traits vs Canvas Settings

| Goal | Use |
|---|---|
| Default orientation per preview | `traits: .landscapeLeft` |
| One-off canvas sizing | `traits: .sizeThatFitsLayout` |
| Reusable shared state | `traits: .modifier(MyModifier())` |
| Specific device model | Canvas → Preview Device dropdown |
| Try every Dynamic Type size | Canvas → Variants → Dynamic Type Variants |
| Light + Dark side-by-side | Canvas → Variants → Color Scheme Variants |

---

## Canvas Modes

The preview canvas has four modes, switched via buttons in the lower-left corner of the canvas.

### Live Mode (default)

- Default for new previews
- View behaves like a real app: animations, control logic, text entry, async work all execute
- Use for: testing interaction, animation, loading-state cycles

### Resizable Mode (Xcode 27)

- Drag a handle on any side of the preview, or type dimensions at the bottom of the canvas, to render at an arbitrary size
- iOS previews; use for: breakpoints and size-class transitions without switching devices

### Selectable Mode

- Snapshot of the view; UI is selectable
- Double-click an element → Xcode highlights the corresponding source code line
- Use for: visual inspection, finding what code drives a specific element

### Variants Mode

- Auto-generates multiple instances of the view varying one canvas device setting
- Menu options in Xcode 27.3 (per `interacting-with-previews-in-the-canvas`): **Display**, **Color Scheme**, **Contrast**, **Control Borders**, **Orientation**, **Dynamic Type** Variants. Display fans out a device's screens, such as the outer and inner displays of iPhone Duo
- Layout direction isn't a variant. For right-to-left, set `.environment(\.layoutDirection, .rightToLeft)` in code, or choose a right-to-left localization in Device Settings
- Use for: design-system audits — see every variant at once without writing N named previews

Pick which device setting to fan out from the bottom of the canvas. Selecting "Color Scheme Variants" generates Light + Dark side-by-side; "Dynamic Type Variants" generates the full size range including AX1–AX5.

---

## Device Settings Popover

The canvas Device Settings panel (icon at the bottom of the canvas) provides toggles that adjust the *current* preview render:

- **Color Scheme** — Light / Dark
- **Orientation** — Portrait / Landscape Left / Landscape Right / Portrait Upside Down
- **Dynamic Type** — slider across sizes including AX1–AX5
- **Contrast** — standard / increased, and **Control Borders** — shown / hidden (Xcode 27)
- **Language** — one of the project's localizations (Xcode 27; hidden when the project has only one)

Reduce Motion and Reduce Transparency aren't among the canvas settings Apple lists; test those in the simulator or on a device.

Combine Variants Mode with Device Settings to constrain the matrix (e.g. "all Dynamic Type sizes BUT only in Dark mode"). Apple: "To reproduce interface issues, try turning on a combination of variant and device settings."

---

## Preview Device Selection

Use the **Preview Device** pop-up at the bottom of the canvas to pick a specific device (iPhone 17 Pro, iPad Pro 13-inch, etc.) for rendering. This swaps the canvas frame to match the device.

The canvas dropdown replaces the old `.previewDevice("iPhone 14")` view modifier, which a `#Preview` ignores with a warning.

---

## Development Assets

Resources you want available *only* in previews and development builds, without shipping in the App Store binary.

### Setup

1. Select the project folder in the Project navigator
2. Select the target
3. In the **General** tab, scroll to **Development Assets**
4. Click **+** in the lower-left
5. Select the items to add and click **Add**

The files and folders you add (the `DEVELOPMENT_ASSET_PATHS` build setting) are part of development builds, and "Archive and install builds will exclude this content", so they never reach an App Store submission. Code that ships must not refer to them. Use it for:

- Sample JSON / catalog files for `PreviewModifier` contexts
- High-resolution placeholder images for design previews
- Large fixtures that would bloat the binary

App Store binary size is not affected.

---

## Coding Intelligence — "Generate a Preview"

Xcode's coding intelligence can synthesize a `#Preview` for selected view code. Open the coding tools popover — select view code and click the coding assistant button in the gutter, Control-click a symbol and choose Show Coding Tools, or press ⌥⌘0 — and click Generate a Preview.

Generated previews are starting points — most need a sample-data factory before they're useful.

---

## Library Targets — `XCPreviewAgent`

A preview needs an executable to run in. Previews picks the first app (or widget) **in the active scheme** that depends on the file's target, so a view in a framework or Swift Package still runs inside your app while the app's scheme is active. Only when the active scheme has no such app does Xcode supply one, a process called `XCPreviewAgent` that loads your library (WWDC 2023-10252). Crash reports referencing `XCPreviewAgent` are *your* crash — the agent is a thin shell that loads your code.

This is why the Five Performance Rules (see `skills/previews.md`) pair Swift Package isolation with a scheme for the package: with that scheme active, Xcode builds the package and its dependencies, not the app and its full dependency graph.

---

## Xcode Library Items — `LibraryContentProvider`

To list custom views and modifiers in Xcode's Library (`+`), declare any type conforming to `LibraryContentProvider` (DeveloperToolsSupport); Xcode harvests every provider in the project as you edit. No registration step.

```swift
import SwiftUI
import DeveloperToolsSupport

struct BadgeLibrary: LibraryContentProvider {
    var views: [LibraryItem] {
        LibraryItem(Text("New").font(.caption), title: "Badge", category: .control)
    }
    func modifiers(base: Text) -> [LibraryItem] {
        LibraryItem(base.bold().foregroundStyle(.red), title: "Alert Text")
    }
}
```

---

## Known Issues

### Framework or package target: "Cannot preview in this file. Failed to launch"

When previewing a file in a framework or package target, Xcode sometimes reports "Cannot preview in this file. Failed to launch" — even though the file compiles fine.

**Workaround**: In the active scheme selector, change the run target from the framework/package target to the *app target*. Previews then run in your app instead of `XCPreviewAgent`, which also gives them the app's entitlements and Info.plist keys, at the cost of building the app.

### Cache corruption

If a preview was working and now refuses to load with no clear error: cache corruption is the most likely cause. The fix sequence — Refresh Canvas (⌥⌘P) → Restart Xcode → delete this project's DerivedData folder (not all of DerivedData; scoped script in axiom-build `build-debugging`) → rebuild — is the same as for any preview crash. Full diagnostic decision tree lives in `skills/debugging.md` Preview Crashes section.

### `@Previewable` outside `#Preview` is a compile error

If you see "'@Previewable' can only be used in a SwiftUI #Preview body closure", you've tagged a declaration outside any `#Preview` body — usually a stored property of a view or model type. Move it to `#Preview` root scope. (Nested inside a `#Preview`, the error is "'@Previewable' items must be at root scope in the preview block".) A `@Previewable` local inside an ordinary function body is worse than an error: the compiler doesn't expand the macro there at all, so the tag compiles silently and does nothing.

### `#if ENABLE_PREVIEWS` never fires

Xcode doesn't pass `ENABLE_PREVIEWS` as a Swift compile flag in preview mode, so `#if ENABLE_PREVIEWS` guards in older code silently never fire. If you need to detect preview context, use the runtime check:

```swift
if ProcessInfo.processInfo.environment["XCODE_RUNNING_FOR_PREVIEWS"] == "1" {
    // preview-only path
}
```

`XCODE_RUNNING_FOR_PREVIEWS` is an environment variable, set to the string `"1"` in the running preview process, so it can't drive `#if`. It is community-established, not an official Apple API.

---

## Migration: `PreviewProvider` → `#Preview`

Older codebases use the `PreviewProvider` protocol. It still works, but it is deprecated — `@available(anyAppleOS, deprecated: 27.0, message: "Use #Preview instead.")` — along with the whole `preview*` view-modifier family (`previewLayout`, `previewDevice`, `previewDisplayName`, `previewContext`, `previewInterfaceOrientation`). Don't rely on warnings to find it: at an iOS 27 deployment target, Xcode 27.3 warns only about `previewLayout`, `previewDevice` and `previewDisplayName`. A `PreviewProvider` conformance and `previewInterfaceOrientation` compile silently, so search the project for `PreviewProvider`. The official documentation already directs new code to `#Preview`: "You can use this protocol to define a preview manually, but you typically use a preview macro like `Preview(_:body:)` instead."

### Mapping

| `PreviewProvider` | `#Preview` |
|---|---|
| `struct ContentView_Previews: PreviewProvider { static var previews: some View { ... } }` | `#Preview { ContentView() }` |
| `.previewDisplayName("Light")` | `#Preview("Light") { ... }` |
| `.previewLayout(.sizeThatFits)` | `#Preview(traits: .sizeThatFitsLayout) { ... }` |
| `.previewLayout(.fixed(width: 320, height: 200))` | `#Preview(traits: .fixedLayout(width: 320, height: 200)) { ... }` |
| `.previewDevice("iPhone 14")` | Canvas → Preview Device dropdown (no code equivalent) |
| `Group { Preview1; Preview2 }` for multi-variant | Multiple `#Preview("Name") { ... }` blocks |

### Before / After

```swift
// Legacy
struct ProductCard_Previews: PreviewProvider {
    static var previews: some View {
        Group {
            ProductCard(product: .sample)
                .previewLayout(.sizeThatFits)
                .previewDisplayName("Default")

            ProductCard(product: .sample)
                .preferredColorScheme(.dark)
                .previewLayout(.sizeThatFits)
                .previewDisplayName("Dark")
        }
    }
}

// Modern
#Preview("Default", traits: .sizeThatFitsLayout) {
    ProductCard(product: .sample)
}

#Preview("Dark", traits: .sizeThatFitsLayout) {
    ProductCard(product: .sample)
        .preferredColorScheme(.dark)
}
```

Migration is safe in either direction during the same Xcode session — `PreviewProvider` and `#Preview` co-exist. Existing `PreviewProvider` code keeps working, but it is deprecated, so migrate files as you touch them.

---

## Cross-References

- **Discipline guidance** (the five performance rules, environment patterns, when not to use): `skills/previews.md`
- **Preview crashes** (cannot find in scope, fatal error, cache corruption): `skills/debugging.md` Preview Crashes Decision Tree
- **Runtime performance** (not preview perf): `skills/swiftui-performance.md`
- **Design-system variant audits** (Dynamic Type, RTL, contrast): `axiom-accessibility`
- **SwiftData previews** (`ModelContainer` setup): `axiom-data`

---

## Resources

**WWDC**: 2023-10252, 2024-10144, 2020-10149

**Docs**: /xcode/adding-previews-to-your-interface-files, /xcode/interacting-with-previews-in-the-canvas, /swiftui/preview(_:body:), /swiftui/preview(_:traits:_:body:), /swiftui/previewable(), /swiftui/previewmodifier, /swiftui/previewmodifier/makesharedcontext(), /developertoolssupport/previewtrait, /developertoolssupport/librarycontentprovider

**Skills**: skills/previews.md, skills/debugging.md, skills/swiftui-performance.md, axiom-accessibility, axiom-data
