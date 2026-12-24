
# SwiftUI Navigation API Reference

## Overview

SwiftUI's navigation APIs provide data-driven, programmatic navigation that scales from simple stacks to complex multi-column layouts, with Tab/Sidebar unification and Liquid Glass navigation chrome.

#### Key capabilities
- **Data-driven navigation** NavigationPath represents stack state, enabling programmatic push/pop and deep linking
- **Multi-column layouts** NavigationSplitView adapts automatically (3-column on iPad → single stack on iPhone)
- **State restoration** Codable NavigationPath + SceneStorage for persistence across app launches
- **Tab integration** Per-tab NavigationStack with state preservation on tab switch
- **Liquid Glass** Automatic glass navigation bars, sidebars, and toolbars

#### When to use vs UIKit
- **SwiftUI navigation** New apps, multiplatform, simpler navigation flows → Use NavigationStack/SplitView
- **UINavigationController** Complex coordinator patterns, legacy code, specific UIKit features → Consider UIKit

#### Related Skills
- Use `skills/nav.md` for anti-patterns, decision trees, pressure scenarios
- Use `skills/nav-diag.md` for systematic troubleshooting of navigation issues

---

## When to Use This Skill

Use this skill when:
- **Implementing navigation APIs** NavigationStack, NavigationSplitView, NavigationPath, Tab+Navigation
- **Deep linking or state restoration** URL routing, Codable NavigationPath, SceneStorage
- **Adopting Liquid Glass navigation features** Liquid Glass navigation, bottom-aligned search, tab bar minimization
- **Choosing navigation architecture** Stack vs SplitView vs coordinator patterns

---

## NavigationView (Deprecated)

NavigationView is soft-deprecated — the SDK carries `deprecated: 100000.0`, so there is no deprecation version and no compiler diagnostic. Use NavigationStack (single-column push/pop) or NavigationSplitView (multi-column) exclusively in new code. Key improvements: single NavigationPath replaces per-link `isActive` bindings, value-based type safety, built-in Codable state restoration. See "Migrating to new navigation types" documentation.

---

## NavigationStack Complete Reference

NavigationStack represents a push-pop interface like Settings on iPhone or System Settings on macOS.

### 1.1 Creating NavigationStack

#### Basic NavigationStack

```swift
NavigationStack {
    List(Category.allCases) { category in
        NavigationLink(category.name, value: category)
    }
    .navigationTitle("Categories")
    .navigationDestination(for: Category.self) { category in
        CategoryDetail(category: category)
    }
}
```

#### With Path Binding (WWDC 2022, 6:05)

```swift
struct PushableStack: View {
    @State private var path: [Recipe] = []
    @StateObject private var dataModel = DataModel()

    var body: some View {
        NavigationStack(path: $path) {
            List(Category.allCases) { category in
                Section(category.localizedName) {
                    ForEach(dataModel.recipes(in: category)) { recipe in
                        NavigationLink(recipe.name, value: recipe)
                    }
                }
            }
            .navigationTitle("Categories")
            .navigationDestination(for: Recipe.self) { recipe in
                RecipeDetail(recipe: recipe)
            }
        }
        .environmentObject(dataModel)
    }
}
```

Path binding + value-presenting NavigationLink + `navigationDestination(for:)` form the core data-driven navigation pattern.

### 1.2 NavigationLink (Value-Based)

#### Value-presenting NavigationLink

```swift
// Correct: Value-based
NavigationLink(recipe.name, value: recipe)

// Correct: With custom label
NavigationLink(value: recipe) {
    RecipeTile(recipe: recipe)
}

// Not deprecated — but no path value, so it can't be driven programmatically
NavigationLink(recipe.name) {
    RecipeDetail(recipe: recipe)  // Don't use in new code
}
```

#### How NavigationLink works with NavigationStack

1. NavigationStack maintains a `path` collection
2. Tapping a value-presenting link appends the value to the path
3. NavigationStack maps `navigationDestination` modifiers over path values
4. Views are pushed onto the stack based on destination mappings

### 1.3 navigationDestination Modifier

#### Single Type

```swift
.navigationDestination(for: Recipe.self) { recipe in
    RecipeDetail(recipe: recipe)
}
```

#### Multiple Types

```swift
NavigationStack(path: $path) {
    RootView()
        .navigationDestination(for: Recipe.self) { recipe in
            RecipeDetail(recipe: recipe)
        }
        .navigationDestination(for: Category.self) { category in
            CategoryList(category: category)
        }
        .navigationDestination(for: Chef.self) { chef in
            ChefProfile(chef: chef)
        }
}
```

#### Navigation Anti-Patterns

- **Avoid mixing `NavigationLink(destination:)` into a stack you drive with a path** — the two compose, but view-destination pushes never appear in `path`, and pushing a value while one is on the stack pops every view destination first
- **Register `navigationDestination(for:)` once per data type** — duplicates cause the wrong view to appear. SwiftUI logs `A navigationDestination for "Type" was declared earlier on the stack. Only the destination declared closest to the root view of the stack will be used.`

#### Placement rules
- Place `navigationDestination` outside lazy containers (not inside ForEach)
- Place near related NavigationLinks for code organization
- Must be inside NavigationStack hierarchy

```swift
// Correct: Outside lazy container
ScrollView {
    LazyVGrid(columns: columns) {
        ForEach(recipes) { recipe in
            NavigationLink(value: recipe) {
                RecipeTile(recipe: recipe)
            }
        }
    }
}
.navigationDestination(for: Recipe.self) { recipe in
    RecipeDetail(recipe: recipe)
}

// Wrong: Inside ForEach (may not be loaded)
ForEach(recipes) { recipe in
    NavigationLink(value: recipe) { RecipeTile(recipe: recipe) }
        .navigationDestination(for: Recipe.self) { r in  // Don't do this
            RecipeDetail(recipe: r)
        }
}
```

### 1.4 NavigationPath

NavigationPath is a type-erased collection for heterogeneous navigation stacks.

#### Typed Array vs NavigationPath

```swift
// Typed array: All values same type
@State private var path: [Recipe] = []

// NavigationPath: Mixed types
@State private var path = NavigationPath()
```

#### NavigationPath Operations

```swift
// Append value
path.append(recipe)

// Pop to previous
path.removeLast()

// Pop to root
path.removeLast(path.count)
// or
path = NavigationPath()

// Check count
if path.count > 0 { ... }

// Deep link: Set multiple values
path.append(category)
path.append(recipe)
```

#### Codable Support

```swift
// path.codable is nil unless every value in the path is Codable
@State private var path = NavigationPath()

// Encode
let data = try JSONEncoder().encode(path.codable)

// Decode
let codableRep = try JSONDecoder().decode(NavigationPath.CodableRepresentation.self, from: data)
path = NavigationPath(codableRep)
```

---

## NavigationSplitView Complete Reference

NavigationSplitView creates multi-column layouts that adapt to device size.

### 2.1 Two-Column Layout

#### Basic Two-Column

```swift
struct TwoColumns: View {
    @State private var selectedCategory: Category?

    var body: some View {
        NavigationSplitView {
            List(Category.allCases, selection: $selectedCategory) { category in
                NavigationLink(category.localizedName, value: category)
            }
            .navigationTitle("Categories")
        } detail: {
            if let selectedCategory {
                CategoryView(category: selectedCategory)
            } else {
                Text("Select a category")
            }
        }
    }
}
```

### 2.2 Three-Column Layout (WWDC 2022, 10:40)

Add a `content:` closure between sidebar and detail for a middle column:

```swift
NavigationSplitView {
    List(Category.allCases, selection: $selectedCategory) { category in
        NavigationLink(category.localizedName, value: category)
    }
} content: {
    List(dataModel.recipes(in: selectedCategory), selection: $selectedRecipe) { recipe in
        NavigationLink(recipe.name, value: recipe)
    }
} detail: {
    RecipeDetail(recipe: selectedRecipe)
}
```

### 2.3 NavigationSplitView with NavigationStack

Place a `NavigationStack(path:)` inside the detail column for grid-to-detail drill-down while preserving sidebar selection:

```swift
NavigationSplitView {
    List(Category.allCases, selection: $selectedCategory) { ... }
} detail: {
    NavigationStack(path: $path) {
        RecipeGrid(category: selectedCategory)
            .navigationDestination(for: Recipe.self) { recipe in
                RecipeDetail(recipe: recipe)
            }
    }
}
```

Changing `selectedCategory` empties `path`, so code that sets both in one update loses the push. For deep links, see `skills/nav.md` Pattern 3.

### 2.4 Column Visibility

```swift
@State private var columnVisibility: NavigationSplitViewVisibility = .all

NavigationSplitView(columnVisibility: $columnVisibility) {
    Sidebar()
} content: {
    Content()
} detail: {
    Detail()
}

// Programmatically control visibility
columnVisibility = .detailOnly  // Hide sidebar and content
columnVisibility = .all          // Show all columns
columnVisibility = .automatic    // System decides
```

### 2.5 Automatic Adaptation

NavigationSplitView automatically adapts:
- **iPad landscape** All columns visible (depending on configuration)
- **iPad portrait/Slide Over** Collapses to overlay or single column
- **iPhone** Single navigation stack
- **Apple Watch/TV** Single navigation stack

Selection changes automatically translate to push/pop on iPhone.

### 2.6 Liquid Glass Sidebar (WWDC 2025, 323)

```swift
NavigationSplitView {
    List { ... }
} detail: {
    ZStack {
        // On the background view in the detail column, not on the split view
        HeroImage()
            .backgroundExtensionEffect()  // Mirrors and blurs content outside safe area
    }
}
// Sidebar automatically gets Liquid Glass appearance on iPad/macOS
```

---

## Deep Linking and URL Routing

### 3.1 Deep Link Pattern

Use `.onOpenURL` to receive URLs, parse with `URLComponents`, then manipulate `NavigationPath`:

```swift
.onOpenURL { url in
    guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
          let host = components.host else { return }
    path.removeLast(path.count)  // Pop to root first
    // Parse host/path to determine destination, then path.append(value)
}
```

For multi-step deep links (`myapp://category/desserts/recipe/apple-pie`), walk the host and then the path components — the first element of a custom-scheme URL is its authority, not a path component — and append each resolved value to build the full navigation stack.

For comprehensive deep linking examples, error diagnosis, and testing workflows, see `skills/nav-diag.md` (Pattern 3).

---

## State Restoration

### 4.1 Complete State Restoration (WWDC 2022, 18:12)

```swift
struct UseSceneStorage: View {
    @State private var navModel = NavigationModel()
    @SceneStorage("navigation") private var data: Data?
    @StateObject private var dataModel = DataModel()

    var body: some View {
        NavigationSplitView {
            List(Category.allCases, selection: $navModel.selectedCategory) { category in
                NavigationLink(category.localizedName, value: category)
            }
            .navigationTitle("Categories")
        } detail: {
            NavigationStack(path: $navModel.recipePath) {
                RecipeGrid(category: navModel.selectedCategory)
            }
        }
        .task {
            // Restore on appear
            if let data = data {
                navModel.jsonData = data
                // Restoring the selection makes the list empty the path, so set the path again after that
                let restoredCategory = navModel.selectedCategory
                let restoredPath = navModel.recipePath
                try? await Task.sleep(for: .milliseconds(100))
                // Skip this if a tap or a deep link navigated during the pause
                if navModel.selectedCategory == restoredCategory, navModel.recipePath.isEmpty {
                    navModel.recipePath = restoredPath
                }
            }
        }
        .onChange(of: navModel.selectedCategory) {
            data = navModel.jsonData
        }
        .onChange(of: navModel.recipePath) {
            data = navModel.jsonData
        }
        .environmentObject(dataModel)
    }
}
```

### 4.2 Codable NavigationModel

```swift
@MainActor @Observable
class NavigationModel: @MainActor Codable {
    var selectedCategory: Category?
    var recipePath: [Recipe] = []

    enum CodingKeys: String, CodingKey {
        case selectedCategory
        case recipePathIds  // Store IDs, not full objects
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encodeIfPresent(selectedCategory, forKey: .selectedCategory)
        try container.encode(recipePath.map(\.id), forKey: .recipePathIds)
    }

    init() {}

    required init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.selectedCategory = try container.decodeIfPresent(Category.self, forKey: .selectedCategory)
        let recipePathIds = try container.decode([Recipe.ID].self, forKey: .recipePathIds)
        self.recipePath = recipePathIds.compactMap { DataModel.shared[$0] } // Discard deleted items
    }

    var jsonData: Data? {
        get { try? JSONEncoder().encode(self) }
        set {
            guard let data = newValue,
                  let model = try? JSONDecoder().decode(NavigationModel.self, from: data)
            else { return }
            selectedCategory = model.selectedCategory
            recipePath = model.recipePath
        }
    }
}
```

Store IDs (not full model objects) and use `compactMap` to handle deleted items gracefully. The `jsonData` computed property bridges to `SceneStorage` as shown in 4.1.

A `@MainActor` type cannot satisfy `Codable`'s nonisolated requirements while its properties stay isolated — isolate the conformance (`: @MainActor Codable`) or move encoding into a nonisolated DTO struct. Marking the requirements `nonisolated` alone does not work, because their bodies then cannot reach the isolated properties.

---

## Tab + Navigation Integration

### 5.1 Tab Syntax (WWDC 2024, 4:27)

```swift
TabView {
    Tab("Watch Now", systemImage: "play") {
        WatchNowView()
    }
    Tab("Library", systemImage: "books.vertical") {
        LibraryView()
    }
    Tab(role: .search) {
        NavigationStack {
            SearchView()
                .navigationTitle("Search")
        }
    }
}
.searchable(text: $searchText)
.tabViewSearchActivation(.searchTabSelection)
```

**Search tab placement — two valid patterns**: Either put `.searchable()` on the `TabView` (Pattern A, shown above — this is Apple's own `tabViewSearchActivation(_:)` doc example) OR put it on the `NavigationStack` *inside* the search-role `Tab` (Pattern B — what nilcoalescing / Natalia Panferova and most community examples show):

```swift
// Pattern B: searchable inside the search tab
Tab(role: .search) {
    NavigationStack {
        SearchView()
            .navigationTitle("Search")
    }
    .searchable(text: $searchText)   // on the NavigationStack, inside the Tab
}
```

Both are correct and shippable; **neither is "wrong", leaks, nor mis-scopes.** In both, the search-role tab's contents must be wrapped in `NavigationStack` for the field to render, and on iPhone the tab morphs into the search field; on iOS 27 only with `.tabViewSearchActivation(.searchTabSelection)`, so keep that modifier on the `TabView` in Pattern B too.

**What `.tabViewSearchActivation(.searchTabSelection)` actually does**: it controls search *activation timing*, not tab scoping. Per Apple, "by default, search is only activated and deactivated by the user" (they tap the field); `.searchTabSelection` instead activates search when the user *selects* the search tab. On iOS 26 it's optional: without it the tab still becomes a field, not yet focused. **On iPhone with iOS 27, add it**: without it the search tab sits among the ordinary tabs and its field stays hidden until the person pulls the list down. Omitting it does **not** spread search across tabs. The "applies to all tabs, resetting search state as the selected tab changes" behavior (from the `TabRole.search` docs) is the fallback for when **no** tab has the `.search` role at all — once a search-role tab exists, search is scoped to it with `.searchable` in *either* position.

For foundational `.searchable` patterns (suggestions, scopes, tokens, programmatic control), see `skills/search-ref.md`.

### 5.2 TabView with NavigationStack Per Tab

```swift
TabView {
    Tab("Home", systemImage: "house") {
        NavigationStack {
            HomeView()
                .navigationDestination(for: Item.self) { item in
                    ItemDetail(item: item)
                }
        }
    }
    Tab("Settings", systemImage: "gear") {
        NavigationStack {
            SettingsView()
        }
    }
}
```

Each tab has its own NavigationStack to preserve navigation state when switching tabs.

### 5.3 Sidebar-Adaptable TabView (WWDC 2024, 6:41)

```swift
TabView {
    Tab("Watch Now", systemImage: "play") {
        WatchNowView()
    }
    Tab("Library", systemImage: "books.vertical") {
        LibraryView()
    }
    TabSection("Collections") {
        Tab("Cinematic Shots", systemImage: "list.and.film") {
            CinematicShotsView()
        }
        Tab("Forest Life", systemImage: "list.and.film") {
            ForestLifeView()
        }
    }
    TabSection("Animations") {
        // More tabs...
    }
    Tab(role: .search) {
        SearchView()
    }
}
.tabViewStyle(.sidebarAdaptable)
.tabViewSearchActivation(.searchTabSelection)
```

`TabSection` creates sidebar groups. `.sidebarAdaptable` enables sidebar on iPad, tab bar on iPhone. The `.search` role gives the search tab special placement; on iPhone with iOS 27 that takes `.tabViewSearchActivation(.searchTabSelection)` (5.1). That modifier is iOS and macOS only; in code shared with tvOS or visionOS, put `#if os(iOS) || os(macOS)` around it.

### 5.4 Tab Customization (WWDC 2024, 10:45)

```swift
@AppStorage("MyTabViewCustomization")
private var customization: TabViewCustomization
@State private var selection: AppTab = .watchNow  // your enum: Hashable

TabView(selection: $selection) {
    Tab("Watch Now", systemImage: "play", value: .watchNow) {
        WatchNowView()
    }
    .customizationID("Tab.watchNow")
    .customizationBehavior(.disabled, for: .sidebar, .tabBar)  // Can't be hidden

    Tab("Optional Tab", systemImage: "star", value: .optional) {
        OptionalView()
    }
    .customizationID("Tab.optional")
    .defaultVisibility(.hidden, for: .tabBar)  // Hidden by default
}
.tabViewCustomization($customization)
```

### 5.5 Tab Context Menus

Use `.contextMenu(menuItems:)` on a `Tab` to add a context menu to its sidebar representation (e.g., right-click on Mac, long-press on iPad sidebar).

```swift
Tab("Currently Reading", systemImage: "book") {
    CurrentBooksList()
}
.contextMenu {
    Button {
        pinnedTabs.insert(.reading)
    } label: {
        Label("Pin", systemImage: "pin")
    }
    Button {
        showShareSheet = true
    } label: {
        Label("Share", systemImage: "square.and.arrow.up")
    }
}
```

Return an empty closure to deactivate the context menu conditionally:

```swift
.contextMenu {
    if canPin {
        Button("Pin", systemImage: "pin") { pin() }
    }
}
```

#### iPhone Tab Bar Long-Press

`.contextMenu` on `Tab` only applies to the sidebar representation (iPad/Mac). iPhone tab bar context menus require UIKit interop (adding `UILongPressGestureRecognizer` to `UITabBar` via Introspect or a `UITabBarController` subclass). See `axiom-uikit (skills/uikit-bridging.md)` for UIKit interop patterns.

**Caveat**: Relies on private `UITabBarButton` subviews — fragile across iOS versions, not a public API guarantee.

### 5.6 Programmatic Tab Visibility

Use `.hidden(_:)` to show/hide tabs based on app state while preserving their navigation state.

#### State-Driven Tab Visibility

```swift
Tab("Libraries", systemImage: "square.stack") { LibrariesView() }
    .hidden(context == .browse)  // Hide based on app state
```

Apply `.hidden(condition)` to each tab. Tabs hidden this way preserve their navigation state (unlike conditional `if` rendering which destroys and recreates them).

#### State Preservation

**Key difference**: `.hidden(_:)` preserves tab state, conditional rendering does not.

```swift
// ✅ State preserved when hidden
Tab("Settings", systemImage: "gear") {
    SettingsView()  // Navigation stack preserved
}
.hidden(!showSettings)

// ❌ State lost when condition changes
if showSettings {
    Tab("Settings", systemImage: "gear") {
        SettingsView()  // Navigation stack recreated
    }
}
```

#### Common Patterns

```swift
Tab("Beta Features", systemImage: "flask") { BetaView() }
    .hidden(!UserDefaults.standard.bool(forKey: "enableBetaFeatures"))
```

Same pattern applies to authentication state, purchase status, and debug builds — bind `.hidden()` to any boolean condition.

#### Changing Tabs and Selection Together

When a change hides the selected tab, move `selection` to a visible tab in the same update:

```swift
Button("Switch to Browse") {
    context = .browse
    selection = .tracks  // Switch to first visible tab
}
```

Tabs appear and disappear at once; `withAnimation` doesn't animate them (measured on iPhone with iOS 26.5 and 27.3, and on iPad with 27.3).

### 5.7 Liquid Glass Tab Features (WWDC 2025, 256)

```swift
// Tab bar minimization on scroll
TabView { ... }
    .tabBarMinimizeBehavior(.onScrollDown)

// Bottom accessory view (always visible)
TabView { ... }
    .tabViewBottomAccessory {
        PlaybackControls()
    }

// Dynamic visibility (recommended for mini-players)
// ⚠️ Requires iOS 26.1+ (not 26.0)
TabView { ... }
    .tabViewBottomAccessory(isEnabled: showMiniPlayer) {
        MiniPlayerView()
            .transition(.opacity)
    }
// isEnabled: true = shows accessory
// isEnabled: false = hides AND removes reserved space

// Search tab with dedicated search field (Pattern A: searchable on the TabView)
TabView {
    // ...other tabs...
    Tab(role: .search) {
        NavigationStack {
            SearchView()
                .navigationTitle("Search")
        }
    }
}
.searchable(text: $searchText)
.tabViewSearchActivation(.searchTabSelection)
// Pattern A (above) = Apple's tabViewSearchActivation doc example.
// Pattern B (equally valid, nilcoalescing/community): put .searchable on the
//   NavigationStack INSIDE the .search Tab instead; keep .tabViewSearchActivation.
// NavigationStack wrapper required in BOTH.
// .tabViewSearchActivation(.searchTabSelection): search activates when the tab is selected.
//   Optional on iOS 26; on iOS 27 an iPhone needs it to morph the tab into the field. Not tab scoping.
// The "search applies to ALL tabs, resetting on tab change" behavior happens only when
//   NO tab has the .search role — NOT from omitting .tabViewSearchActivation.
```

**iOS 26.0 morph gotcha** (not reproduced on 26.5 or 27.3): `.onGeometryChange { ... }` *anywhere* in the TabView's subtree (on the body containing TabView, on TabView itself, or on any tab's content) can break the `.search` role's morph on the **first** activation. Subsequent activations work. `.introspect(.navigationStack)` on the search tab also broke search-tab behavior in swiftui-introspect before 1.6.0, 26.3.0 and 27.2.0 (siteline/swiftui-introspect #499). Workaround: read width via `GeometryReader` *above* the TabView, or scope `.onGeometryChange` to a sibling outside the TabView's coordinate space. See `skills/nav-diag.md` Pattern 4e for full diagnosis and fixes.

#### Dynamic Bottom Accessory

The accessory can switch on `activeTab` for per-tab content, though Apple's usage (Music mini-player) keeps it global. Read `@Environment(\.tabViewBottomAccessoryPlacement)` to adapt layout: `.expanded` when above the tab bar (full controls) vs `.inline` when inline with the minimized tab bar (compact). The enum has exactly these two cases — there is no `.bar` case.

Reserve `tabViewBottomAccessory` for cross-tab content (playback, status). For tab-specific actions, prefer floating glass buttons within the tab's content view.

### 5.8 Tab API Quick Reference

| Modifier | Target | iOS | Purpose |
|----------|--------|-----|---------|
| `Tab(_:systemImage:value:content:)` | — | — | New tab syntax with selection value |
| `Tab(role: .search)` | — | — | Semantic search tab with morph behavior |
| `TabSection(_:content:)` | — | — | Group tabs in sidebar view |
| `.contextMenu(menuItems:)` | Tab | — | Add context menu to tab's sidebar representation |
| `.customizationID(_:)` | Tab | — | Enable user customization |
| `.customizationBehavior(_:for:)` | Tab | — | Control hide/reorder permissions |
| `.defaultVisibility(_:for:)` | Tab | — | Set initial visibility state |
| `.hidden(_:)` | Tab | — | Programmatic visibility with state preservation |
| `.tabViewStyle(.sidebarAdaptable)` | TabView | — | Sidebar on iPad, tabs on iPhone |
| `.tabViewCustomization($binding)` | TabView | — | Persist user tab arrangement |
| `.tabViewSearchActivation(_:)` | TabView | — | Control search *activation timing* in the `.search` tab (`.searchTabSelection` = activate on tab selection). Needed for the morph on iPhone with iOS 27; not tab scoping |
| `.tabBarMinimizeBehavior(_:)` | TabView | — | Auto-hide on scroll |
| `.tabViewBottomAccessory(isEnabled:content:)` | TabView | 26.1+ | Show or hide the accessory above the tab bar (inline when the bar is minimized) |
| `Tab(role: .prominent)` | — | 27+ | Prominent semantic tab role (OS27); joins `.search` |

### 5.9 Prominent Tab Role — `.prominent` (OS27)

The 27 cycle adds a second semantic `TabRole`, `.prominent`, alongside `.search`. Pass it to any `Tab(role:)` initializer:

```swift
TabView {
    Tab("Home", systemImage: "house") { HomeView() }
    Tab("Now Playing", systemImage: "play.circle", role: .prominent) {
        NowPlayingView()
    }
}
```

`.prominent` marks a tab for elevated system treatment (`@available(anyAppleOS 27.0)` — all platforms). Per the SDK's doc comment, it "provides prominent visual treatment to one of the tabs in supported tab bars": only one tab can receive it, and when no tab is `.prominent`, a `.search` tab may get the treatment by default. Like `.search`, it's a *role* you pass to `Tab(role:)`, not a style modifier.

---

## Liquid Glass Navigation Features

### 6.1 Liquid Glass Navigation (WWDC 2025, 323)

Automatic adoption, no code changes:
- Navigation bars become Liquid Glass
- Sidebars float above content with glass effect
- Tab bars float with new compact appearance
- Toolbars get automatic grouping

### 6.2 Background Extension Effect

```swift
NavigationSplitView {
    Sidebar()
} detail: {
    HeroImage()
        .backgroundExtensionEffect()  // Content extends behind sidebar
}
```

### 6.3 Bottom-Aligned Search (WWDC 2025, 256)

**Foundational search APIs** For `.searchable`, `isSearching`, suggestions, scopes, tokens, and programmatic control, see `skills/search-ref.md`. This section covers bottom-aligned refinement only.

```swift
NavigationSplitView {
    Sidebar()
} detail: {
    DetailView()
}
.searchable(text: $query, prompt: "What are you looking for?")
// Automatically bottom-aligned on iPhone, top-trailing on iPad
```

### 6.4 Scroll Edge Effect

```swift
// Automatic blur effect when content scrolls under toolbar
// Remove any custom darkening backgrounds - they interfere

// For dense UIs, adjust sharpness
ScrollView { ... }
    .scrollEdgeEffectStyle(.soft, for: .top)  // styles: .automatic, .hard, .soft (the `for:` edges argument is required)
```

### 6.5 Sheet Presentations with Zoom Transition

Sheets can morph directly out of the buttons that present them. Make the presenting toolbar item a source for a navigation zoom transition, and mark the sheet content as the destination:

```swift
@Namespace private var namespace

// Sheet morphs out of presenting button
.toolbar {
    ToolbarItem {
        Button("Settings") { showSettings = true }
            .matchedTransitionSource(id: "settings", in: namespace)
    }
}
.sheet(isPresented: $showSettings) {
    SettingsView()
        .navigationTransition(.zoom(sourceID: "settings", in: namespace))
}
```

Other presentations also flow smoothly out of Liquid Glass controls — menus, alerts, and popovers. Dialogs automatically morph out of the buttons that present them without additional code.

**Audit tip**: If you've used `presentationBackground` to apply custom backgrounds to sheets, consider removing it and let the new Liquid Glass sheet material shine. Partial height sheets are now inset with glass background by default.

### 6.6 Toolbar Morphing Transitions

SwiftUI automatically morphs toolbars during NavigationStack push/pop when each destination view declares its own `.toolbar {}`. Items with matching `toolbar(id:)` and `ToolbarItem(id:)` IDs stay still during the transition when both bars hold the same items; when another item comes or goes, a matching item can blur too.

**Key rule**: Attach `.toolbar {}` to individual views inside NavigationStack, not to NavigationStack itself, where the items don't appear.

See `skills/26-ref.md` skill for complete toolbar morphing API including DefaultToolbarItem, `toolbar(id:)` stable items, ToolbarSpacer patterns, and troubleshooting.

### 6.7 Cross-Fade Navigation Transition — `.crossFade` (OS27)

A new `NavigationTransition` that cross-fades between the appearing and disappearing views instead of sliding or zooming. Apply it the same way as `.zoom` (section 6.5):

```swift
.sheet(isPresented: $showDetail) {
    DetailView()
        .navigationTransition(.crossFade)
}
```

`@available(anyAppleOS 27, *) @available(macOS, unavailable)` — `OS27` except macOS, where the transition is unavailable. (`anyAppleOS` requires the Swift 6.4 toolchain; see `axiom-swift (skills/swift-modern.md)`.) If you share view code with a Mac target, gate it with `if #available` or fall back to the default transition there.

### 6.8 Custom navigation transitions are not authorable

`NavigationTransition` ships only three concrete transitions — `.zoom`, `.crossFade`, and `.automatic`. The protocol is public, but its sole requirement is an SPI method (`_outputs(for:)` taking underscored types), so you cannot meaningfully conform your own type — there is no public custom navigation transition as of the 27 SDK. For a bespoke push/pop effect, drive the animation yourself instead: `matchedTransitionSource`/`matchedGeometryEffect`, `.transition`, `keyframeAnimator`, or `visualEffect`/shader modifiers.

---

## Router/Coordinator Patterns

### 7.1 When to Use Coordinators

#### Use coordinators when
- Navigation logic is complex with conditional flows
- Testing navigation in isolation
- Sharing navigation logic across multiple screens
- UIKit interop with heavy navigation requirements

#### Use built-in navigation when
- Simple linear or hierarchical navigation
- State restoration is primary concern
- Fewer than 5-10 navigation destinations
- No need for navigation unit testing

### 7.2 Simple Router Pattern

```swift
// Route enum defines all possible destinations
enum AppRoute: Hashable {
    case home
    case category(Category)
    case recipe(Recipe)
    case settings
}

// Router class manages navigation
@Observable
@MainActor
class Router {
    var path = NavigationPath()

    func navigate(to route: AppRoute) {
        path.append(route)
    }

    func popToRoot() {
        path.removeLast(path.count)
    }

    func pop() {
        if !path.isEmpty {
            path.removeLast()
        }
    }
}

// Usage in views
struct ContentView: View {
    @State private var router = Router()

    var body: some View {
        NavigationStack(path: $router.path) {
            HomeView()
                .navigationDestination(for: AppRoute.self) { route in
                    switch route {
                    case .home:
                        HomeView()
                    case .category(let category):
                        CategoryView(category: category)
                    case .recipe(let recipe):
                        RecipeDetail(recipe: recipe)
                    case .settings:
                        SettingsView()
                    }
                }
        }
        .environment(router)
    }
}

// In child views
struct RecipeCard: View {
    let recipe: Recipe
    @Environment(Router.self) private var router

    var body: some View {
        Button(recipe.name) {
            router.navigate(to: .recipe(recipe))
        }
    }
}
```

### 7.3 Coordinator Pattern with Protocol

For larger apps, extract a `Coordinator` protocol with `associatedtype Route: Hashable` and `var path: NavigationPath`. Each feature area gets its own coordinator conformance with domain-specific routes and convenience methods (e.g., `showRecipeOfTheDay()` that resets path and navigates).

### 7.4 Testing Navigation

```swift
// Router is easily testable; the tests share its main-actor isolation
@MainActor
func testNavigateToRecipe() {
    let router = Router()
    let recipe = Recipe(name: "Apple Pie")

    router.navigate(to: .recipe(recipe))

    XCTAssertEqual(router.path.count, 1)
}

@MainActor
func testPopToRoot() {
    let router = Router()
    router.navigate(to: .category(.desserts))
    router.navigate(to: .recipe(Recipe(name: "Apple Pie")))

    router.popToRoot()

    XCTAssertTrue(router.path.isEmpty)
}
```

---

## Testing Checklist

- [ ] Deep links navigate correctly from cold start AND while running
- [ ] Pop to root clears entire stack
- [ ] State restores on app relaunch (SceneStorage key unique per scene)
- [ ] Deleted items handled gracefully in restoration (compactMap)
- [ ] NavigationSplitView collapses correctly on iPhone (selection pushes)
- [ ] Liquid Glass appearance, bottom-aligned search, tab bar minimization

---

## API Quick Reference

### NavigationStack

```swift
NavigationStack { content }
NavigationStack(path: $path) { content }
```

### NavigationSplitView

```swift
NavigationSplitView { sidebar } detail: { detail }
NavigationSplitView { sidebar } content: { content } detail: { detail }
NavigationSplitView(columnVisibility: $visibility) { ... }
```

### NavigationLink

```swift
NavigationLink(title, value: value)
NavigationLink(value: value) { label }
```

### NavigationPath

```swift
path.append(value)
path.removeLast()
path.removeLast(path.count)
path.count
path.codable  // For encoding
NavigationPath(codableRepresentation)  // For decoding
```

### Modifiers

```swift
.navigationTitle("Title")
.navigationDestination(for: Type.self) { value in View }
.searchable(text: $query)
.tabViewStyle(.sidebarAdaptable)
.tabBarMinimizeBehavior(.onScrollDown)
.backgroundExtensionEffect()
```

---

## Resources

**WWDC**: 2022-10054, 2024-10147, 2025-256, 2025-323 (Build a SwiftUI app with the new design), 2026-269

**Docs**: /swiftui/tabrole/search, /swiftui/tabrole/prominent, /swiftui/view/tabbarminimizebehavior(_:), /swiftui/view/tabviewbottomaccessory(isenabled:content:), /swiftui/view/tabviewsearchactivation(_:), /swiftui/navigationtransition/crossfade

**Skills**: skills/nav.md, skills/nav-diag.md, skills/26-ref.md, axiom-design (skills/liquid-glass.md), skills/search-ref.md
