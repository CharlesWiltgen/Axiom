
# SwiftUI Navigation Diagnostics

## Overview

**Core principle** Most navigation problems stem from path state management errors, view identity issues, or placement mistakes—not SwiftUI defects.

SwiftUI's navigation system handles complex navigation patterns reliably. If your navigation is failing, not responding, or behaving unexpectedly, the issue is almost always in how you're managing navigation state, not the framework itself.

This skill provides systematic diagnostics to identify root causes in minutes, not hours.

## Red Flags — Suspect Navigation Issue

If you see ANY of these, suspect a code issue, not framework breakage:

- Navigation tap does nothing (link present but doesn't push)
- Back button pops to wrong screen or root
- Deep link opens app but shows wrong screen
- Navigation state lost when switching tabs
- Navigation state lost when app backgrounds
- Same NavigationLink pushes twice
- Navigation animation stuck or janky
- Pushed screen shows only a yellow warning triangle

- ❌ **FORBIDDEN** "SwiftUI navigation is broken, let's wrap UINavigationController"
  - NavigationStack is used by Apple's own apps
  - Wrapping UIKit adds complexity and loses SwiftUI state management benefits
  - UIKit interop has its own edge cases you'll spend weeks discovering
  - Your issue is almost certainly path management, not framework defect

**Critical distinction** NavigationStack behavior is deterministic. If it's not working, you're modifying state incorrectly, have view identity issues, or navigationDestination is misplaced.

## Mandatory First Steps

**ALWAYS run these checks FIRST** (before changing code):

```swift
// 1. Add NavigationPath logging
NavigationStack(path: $path) {
    RootView()
        .onChange(of: path.count) { oldCount, newCount in
            print("📍 Path changed: \(oldCount) → \(newCount)")
            // If this never fires, link isn't modifying path
            // If it fires unexpectedly, something else modifies path
        }
}

// 2. Check navigationDestination is visible
// Put temporary print in destination closure
.navigationDestination(for: Recipe.self) { recipe in
    let _ = print("🔗 Destination for Recipe: \(recipe.name)")
    RecipeDetail(recipe: recipe)
}
// If this never prints, destination isn't being evaluated

// 3. Check NavigationLink is inside NavigationStack
// Visual inspection: Trace from NavigationLink up view hierarchy
// Must hit NavigationStack, not another container first

// 4. Check path state location
// @State must be in stable view (not recreated each render)
// Must be @State, @StateObject, or @Observable — not local variable

// 5. Test basic case in isolation
// Create minimal reproduction
NavigationStack {
    NavigationLink("Test", value: "test")
        .navigationDestination(for: String.self) { str in
            Text("Pushed: \(str)")
        }
}
// If this works, problem is in your specific setup
```

#### What this tells you

| Observation | Diagnosis | Next Step |
|-------------|-----------|-----------|
| onChange never fires on tap | NavigationLink not in NavigationStack hierarchy, or no matching navigationDestination visible to it. The console message says which | Pattern 1a (outside), 1b (lazy container) or 1c (type) |
| onChange fires but only a yellow warning triangle appears | Value added with `path.append` has no matching navigationDestination | Pattern 5b |
| onChange fires, view pushes, then immediate pop | View identity issue or path modification | Pattern 2a |
| Path changes unexpectedly (not from tap) | External code modifying path | Pattern 2a |
| Deep link received but nothing is pushed | Handler returned before `path.append` (its data hasn't loaded), or wrong thread | Pattern 3a, 2d |
| State lost on tab switch | NavigationStack shared across tabs | Pattern 4a |
| Works first time, fails on return | View recreation issue | Pattern 2a |

#### MANDATORY INTERPRETATION

Before changing ANY code, identify ONE of these:

1. If link tap does nothing AND no onChange → Link outside NavigationStack, or no matching navigationDestination visible to it (read the console message, then check hierarchy, placement and type)
2. If onChange fires but the screen is only a yellow warning triangle → Appended value has no matching navigationDestination (check registration)
3. If pushes then immediately pops → View identity change or path reset (check @State location)
4. If deep link fails → Handler returned before appending because its data hasn't loaded, or MainActor issue (check thread)
5. If crash → Force unwrap on path decode or off-main path mutation (a missing type registration doesn't crash: the pushed screen shows a yellow warning triangle)

#### If diagnostics are contradictory or unclear
- STOP. Do NOT proceed to patterns yet
- Add print statements at every path modification point
- Create minimal reproduction case
- Test with String values first (simplest case)

## Decision Tree

Use this to reach the correct diagnostic pattern in 2 minutes:

```
Navigation problem?
├─ Navigation tap does nothing?
│  ├─ NavigationLink inside NavigationStack?
│  │  ├─ No → Pattern 1a (Link outside Stack)
│  │  └─ Yes → Check navigationDestination
│  │
│  ├─ navigationDestination registered?
│  │  ├─ Inside lazy container? → Pattern 1b (Lazy Loading)
│  │  ├─ Type mismatch? → Pattern 1c (Type Registration)
│  │  └─ Blocked by sheet/popover? → Pattern 1a (Link in a different stack)
│  │
│  └─ Using view-based link?
│     └─ → Pushes, but adds no path value (nav-ref 1.2)
│
├─ Pushed screen shows only a yellow warning triangle?
│  └─ → Pattern 5b (Missing Destination)
│
├─ Unexpected pop back?
│  ├─ Immediate pop after push?
│  │  ├─ View body recreating path? → Pattern 2a (Path Recreation)
│  │  ├─ @State in wrong view? → Pattern 2a (State Location)
│  │  └─ ForEach id changing? → Pattern 2a (Identity Change)
│  │
│  └─ Pop when shouldn't?
│     ├─ External code calling removeLast? → Pattern 2a (Unexpected Modification)
│     ├─ Task cancelled? → See axiom-concurrency (skills/swift-concurrency.md) (Task cancellation)
│     └─ MainActor issue? → Pattern 2d (Threading)
│
├─ Deep link not working?
│  ├─ URL not received?
│  │  ├─ onOpenURL not called? → Check URL scheme in Info.plist
│  │  └─ Universal Links issue? → Check apple-app-site-association
│  │
│  ├─ URL received, path not updated?
│  │  ├─ path.append not on MainActor? → Pattern 2d (Threading)
│  │  └─ Handler returned early, data not loaded yet? → Pattern 3a (Cold Start)
│  │
│  └─ Path updated, wrong screen shown?
│     ├─ Wrong path order? → Pattern 3c (Path Construction)
│     ├─ Wrong type appended? → Pattern 3c (Type Mismatch)
│     └─ Item not found? → Resolve IDs against current data; skip missing items
│
├─ State lost?
│  ├─ Lost on tab switch?
│  │  ├─ Shared NavigationStack? → Pattern 4a (Shared State)
│  │  └─ Tab recreation? → Pattern 4a (Tab Identity)
│  │
│  ├─ Lost on background/foreground?
│  │  ├─ No SceneStorage? → Pattern 4b (No Persistence)
│  │  └─ Decode failure? → Pattern 5c (Decode Error)
│  │
│  └─ Lost on rotation/size change?
│     └─ → Pattern 6a (Layout Recreation)
│
├─ Search tab morph not animating on first selection (iOS 26.0)?
│  └─ → Pattern 4e (Tab(role: .search) morph broken by layout observer in subtree)
│
├─ NavigationSplitView issue?
│  ├─ Sidebar not visible on iPad?
│  │  ├─ columnVisibility not set? → Pattern 6a (Column Visibility)
│  │  └─ Compact size class? → Pattern 6a (Automatic Adaptation)
│  │
│  ├─ Detail shows blank on iPad?
│  │  ├─ No default detail view? → Pattern 6b (Missing Detail)
│  │  └─ Selection binding nil? → Pattern 6b (Selection State)
│  │
│  ├─ Works on iPhone, broken on iPad?
│  │  └─ → Pattern 6c (Platform Adaptation)
│  │
│  └─ Deep link or restored state selects the sidebar item but doesn't push the detail?
│     └─ → Pattern 6d (Path Emptied by the Selection Change)
│
└─ Crash?
   ├─ EXC_BAD_ACCESS in navigation code?
   │  └─ → Pattern 2d (Off-main path mutation)
   │
   └─ Decode failure on restore?
      └─ → Pattern 5c (Restoration Crash)
```

## Pattern Selection Rules (MANDATORY)

Before proceeding to a pattern:

1. **Navigation tap does nothing** → Add onChange logging FIRST, then Pattern 1
2. **Unexpected pop** → Find WHAT is modifying path (logging), then Pattern 2
3. **Deep link fails** → Verify URL received (print in onOpenURL), then Pattern 3
4. **State lost** → Identify WHEN lost (tab switch vs background), then Pattern 4
5. **Crash** → Get full stack trace, then Pattern 5c (decode on restore) or 2d (off-main path mutation)

#### Apply ONE pattern at a time
- Implement the fix from one pattern
- Test thoroughly
- Only if issue persists, try next pattern
- DO NOT apply multiple patterns simultaneously (can't isolate cause)

#### FORBIDDEN
- Guessing at solutions without diagnostics
- Changing multiple things at once
- Wrapping with UINavigationController "because SwiftUI is broken"
- Adding delays/DispatchQueue.main.async without understanding why
- Switching to view-based NavigationLink "to avoid path issues"

---

## Diagnostic Patterns

### Pattern 1a: NavigationLink Outside NavigationStack

**Time cost** 5-10 minutes

#### Symptom
- Tapping NavigationLink does nothing
- No navigation occurs and nothing crashes. Check the console: SwiftUI's message for this case is "NavigationLink presenting a value must appear inside a NavigationStack, NavigationSplitView, or List with selection. Link will be disabled." If it says "…no matching navigationDestination declaration visible from the location of the link…" instead, the link can't find a destination (Pattern 1c)
- onChange(of: path) never fires

#### Diagnosis
```swift
// Check view hierarchy — NavigationLink must be INSIDE NavigationStack

// ❌ WRONG — Link outside stack
struct ContentView: View {
    var body: some View {
        VStack {
            NavigationLink("Go", value: "test")  // Outside stack!
            NavigationStack {
                Text("Root")
            }
        }
    }
}

// Check: Add background color to NavigationStack
NavigationStack {
    Color.red  // If link is on red, it's inside
}
```

#### Fix
```swift
// ✅ CORRECT — Link inside stack
struct ContentView: View {
    var body: some View {
        NavigationStack {
            VStack {
                NavigationLink("Go", value: "test")  // Inside stack
                Text("Root")
            }
            .navigationDestination(for: String.self) { str in
                Text("Pushed: \(str)")
            }
        }
    }
}
```

#### Verification
- Tap link, navigation occurs
- onChange(of: path) fires when tapped

---

### Pattern 1b: navigationDestination in Lazy Container

**Time cost** 10-15 minutes

#### Symptom
- NavigationLink tap does nothing OR works intermittently
- `path.append` of the same type can show only a yellow warning triangle (Pattern 5b)
- SwiftUI logs a runtime warning naming the modifier and type ("There's a misplaced `navigationDestination(for:destination:)` modifier for type …") and explaining that lazy containers like `List` and `LazyVStack` create child views only when needed. Search the console for "misplaced"

#### Diagnosis
```swift
// ❌ WRONG — Destination inside lazy container (may not be loaded)
ScrollView {
    LazyVStack {
        ForEach(items) { item in
            NavigationLink(item.name, value: item)
                .navigationDestination(for: Item.self) { item in
                    ItemDetail(item: item)  // May not be evaluated!
                }
        }
    }
}
```

#### Fix
```swift
// ✅ CORRECT — Destination outside lazy container
ScrollView {
    LazyVStack {
        ForEach(items) { item in
            NavigationLink(item.name, value: item)
        }
    }
}
.navigationDestination(for: Item.self) { item in
    ItemDetail(item: item)  // Always available
}
```

#### Verification
- Add print in destination closure — should always print on navigation
- Works regardless of scroll position

---

### Pattern 1c: Type Registration Mismatch

**Time cost** 10 minutes

#### Symptom
- Navigation tap does nothing
- No matching navigationDestination for the value type
- May work for some links, not others

#### Diagnosis
```swift
// Check: Value type must EXACTLY match destination type

// Link uses Recipe
NavigationLink(recipe.name, value: recipe)  // value is Recipe

// Destination registered for... Recipe.ID?
.navigationDestination(for: Recipe.ID.self) { id in  // ❌ Wrong type!
    RecipeDetail(id: id)
}
```

#### Fix
```swift
// Match types exactly
NavigationLink(recipe.name, value: recipe)  // Recipe

.navigationDestination(for: Recipe.self) { recipe in  // ✅ Recipe
    RecipeDetail(recipe: recipe)
}

// OR change link to use ID
NavigationLink(recipe.name, value: recipe.id)  // Recipe.ID

.navigationDestination(for: Recipe.ID.self) { id in  // ✅ Recipe.ID
    RecipeDetail(id: id)
}
```

#### Verification
- Print type in destination: `print(type(of: value))`
- Types must match exactly (no inheritance)

---

### Pattern 2a: NavigationPath Recreated Every Render

**Time cost** 15-20 minutes

#### Symptom
- Navigation pushes then immediately pops back
- Appears to "flash" the destination view
- Works once, then fails, or fails immediately

#### Diagnosis
```swift
// ❌ WRONG — Path created in view body (reset every render)
struct ContentView: View {
    var body: some View {
        let path = NavigationPath()  // Recreated every time!
        NavigationStack(path: .constant(path)) {
            // ...
        }
    }
}

// ❌ WRONG — @State in child view that gets recreated
struct ParentView: View {
    @State var showChild = true
    var body: some View {
        if showChild {
            ChildView()  // Recreated when showChild toggles
        }
    }
}

struct ChildView: View {
    @State var path = NavigationPath()  // Lost when ChildView recreated
    // ...
}
```

#### Fix
```swift
// ✅ CORRECT — @State at stable level
struct ContentView: View {
    @State private var path = NavigationPath()  // Persists across renders

    var body: some View {
        NavigationStack(path: $path) {
            RootView()
        }
    }
}

// ✅ CORRECT — @StateObject for ObservableObject
struct ContentView: View {
    @StateObject private var navModel = NavigationModel()

    var body: some View {
        NavigationStack(path: $navModel.path) {
            RootView()
        }
    }
}
```

#### Verification
- Add onChange logging — path should not reset unexpectedly
- Navigate, wait, path.count stays stable

---

### Pattern 2d: Path Modified Off MainActor

**Time cost** 10-15 minutes

#### Symptom
- Navigation works sometimes, fails others
- In Swift 6 mode without Approachable Concurrency, "risks causing data races" errors where a view calls the router; Swift 5 mode reports nothing unless Strict Concurrency Checking is Complete
- Unexpected pops or state corruption

#### Diagnosis
```swift
// ❌ WRONG — No @MainActor on the class, so its async method runs off the main actor
// unless the target's default isolation is MainActor, or it enables NonisolatedNonsendingByDefault
// (part of Approachable Concurrency), which keeps the method on its caller's actor
@Observable
class Router {
    var path = NavigationPath()

    func loadAndNavigate() async {
        let recipe = await fetchRecipe()
        path.append(recipe)  // ⚠️ Not on MainActor!
    }
}

// Check: Search for path.append, path.removeLast in types without @MainActor.
// Methods of a View, and a plain Task {} inside them, are already on the main actor.
```

#### Fix
```swift
// ✅ CORRECT — Isolate the whole class; its async methods stay on the main actor
@Observable
@MainActor
class Router {
    var path = NavigationPath()

    func navigate(to value: any Hashable) {
        path.append(value)
    }

    func loadAndNavigate() async {
        let recipe = await fetchRecipe()
        path.append(recipe)  // ✅ MainActor isolated
    }
}
```

From work that is already off the main actor, hop with `await router.navigate(to: recipe)`.

#### Verification
- No Swift 6 concurrency errors
- Navigation consistent regardless of timing

---

### Pattern 3a: Deep Link Lost on Cold Start

**Time cost** 15-20 minutes

#### Symptom
- Deep link URL received (onOpenURL fires)
- Nothing is pushed
- Works when app is in foreground, fails from cold start

#### Diagnosis
The stack isn't the problem. The path is state, so a value appended before `NavigationStack` exists is pushed when the stack appears (measured on iOS 26.5 and 27.3). Don't add an `isReady` flag set in `onAppear`. Log every early return in the handler, and anything that replaces the path at launch, such as state restoration.

```swift
// ❌ WRONG — On a cold start the store is still empty, so the guard drops the link
.onOpenURL { url in
    guard let recipe = store.recipe(for: url) else { return }
    path.append(recipe)
}
```

#### Fix
```swift
// ✅ CORRECT — Keep the link until its data has loaded
@State private var pendingDeepLink: URL?

var body: some View {
    NavigationStack(path: $path) {
        RootView()
    }
    .onOpenURL { url in
        pendingDeepLink = url
        openPendingDeepLink()
    }
    .task {
        await store.load()
        openPendingDeepLink()
    }
}

func openPendingDeepLink() {
    guard store.isLoaded, let url = pendingDeepLink else { return }
    pendingDeepLink = nil
    guard let recipe = store.recipe(for: url) else { return }  // Unknown ID: tell the user
    path.append(recipe)
}
```

The same queue works for a link that must wait for sign-in.

#### Verification
- Test deep link from cold start (app killed)
- Test deep link when app in background
- Test deep link when app in foreground

---

### Pattern 3c: Deep Link Path Construction Order

**Time cost** 10-15 minutes

#### Symptom
- Deep link navigates but to wrong screen
- Shows intermediate screen instead of final destination
- Path appears correct but wrong view displayed

#### Diagnosis
```swift
// ❌ WRONG — Wrong order (child before parent)
// URL: myapp://category/desserts/recipe/apple-pie
func handleDeepLink(_ url: URL) {
    path.append(recipe)    // Recipe pushed first
    path.append(category)  // Category pushed second — WRONG ORDER
}
// User sees Category screen, not Recipe screen
```

#### Fix
```swift
// ✅ CORRECT — Parent before child
func handleDeepLink(_ url: URL) {
    path.removeLast(path.count)  // Clear existing

    // Build hierarchy: parent → child
    path.append(category)  // First: Category
    path.append(recipe)    // Second: Recipe (shows this screen)
}

// For complex paths, build the path directly
var newPath = NavigationPath()
// Parse URL segments...
newPath.append(category)
newPath.append(subcategory)
newPath.append(item)

// Then apply
path = newPath
```

#### Verification
- Print path after construction
- Final item in path should be the destination screen

---

### Pattern 4a: Shared NavigationStack Across Tabs

**Time cost** 15-20 minutes

#### Symptom
- Navigate in Tab A, switch to Tab B
- Return to Tab A — navigation state lost (back at root)
- Or: Navigation from Tab A appears in Tab B

#### Diagnosis
```swift
// ❌ WRONG — Single NavigationStack wrapping TabView
NavigationStack(path: $path) {
    TabView {
        Tab("Home", systemImage: "house") { HomeView() }
        Tab("Settings", systemImage: "gear") { SettingsView() }
    }
}
// All tabs share same navigation — state mixed/lost

// ❌ WRONG — Same @State used across tabs
@State var path = NavigationPath()  // Shared
TabView {
    Tab("Home", systemImage: "house") {
        NavigationStack(path: $path) { ... }  // Uses shared path
    }
    Tab("Settings", systemImage: "gear") {
        NavigationStack(path: $path) { ... }  // Same path!
    }
}
```

#### Fix
```swift
// ✅ CORRECT — Each tab has own NavigationStack
TabView {
    Tab("Home", systemImage: "house") {
        NavigationStack {  // Own stack
            HomeView()
                .navigationDestination(for: HomeItem.self) { ... }
        }
    }
    Tab("Settings", systemImage: "gear") {
        NavigationStack {  // Own stack
            SettingsView()
                .navigationDestination(for: SettingItem.self) { ... }
        }
    }
}

// For per-tab path tracking:
struct HomeTab: View {
    @State private var path = NavigationPath()  // Tab-specific

    var body: some View {
        NavigationStack(path: $path) {
            HomeView()
        }
    }
}
```

#### Verification
- Navigate in Tab A, switch tabs, return — state preserved
- Each tab maintains independent navigation history

---

### Pattern 4b: No State Persistence on Background

**Time cost** 15-20 minutes

#### Symptom
- Navigate to screen, background app
- Kill app or wait for system to terminate
- Relaunch — navigation state lost (back at root)

#### Diagnosis
```swift
// ❌ WRONG — No persistence mechanism
@State private var path = NavigationPath()
// Path lost when app terminates
```

#### Fix
```swift
// ✅ CORRECT — Use SceneStorage + Codable
struct ContentView: View {
    @StateObject private var navModel = NavigationModel()
    @SceneStorage("navigation") private var savedData: Data?

    var body: some View {
        NavigationStack(path: $navModel.path) {
            RootView()
        }
        .task {
            // Restore on appear
            if let data = savedData {
                navModel.restore(from: data)
            }
            // Save on changes. Without the buffer, two changes in one turn crash the app
            for await _ in navModel.objectWillChange
                .buffer(size: 1, prefetch: .byRequest, whenFull: .dropOldest).values {
                savedData = navModel.encoded()
            }
        }
    }
}

@MainActor
class NavigationModel: ObservableObject {
    @Published var path = NavigationPath()

    func encoded() -> Data? {
        guard let codable = path.codable else { return nil }
        return try? JSONEncoder().encode(codable)
    }

    func restore(from data: Data) {
        guard let codable = try? JSONDecoder().decode(
            NavigationPath.CodableRepresentation.self,
            from: data
        ) else { return }
        path = NavigationPath(codable)
    }
}
```

#### Verification
- Navigate deep, background app
- Kill app via Xcode
- Relaunch — state restored

---

### Pattern 4e: Tab(role: .search) Morph Broken on First Activation (iOS 26.0)

**Time cost** 30-60 minutes (bisection-driven without this pattern)

**Scope** Reproduced on iOS 26.0, not on 26.5 or 27.3, where the code below morphs correctly. Apply the fix only if you see the symptom.

#### Symptom
- On the **first** activation of the search-role tab, the search field renders as a *separate top bar* (legacy `.navigationBarDrawer` placement) instead of morphing up from the tab icon
- The circular search-role icon still appears in the tab bar — so the visible failure is "two search affordances" (broken top bar + intact tab icon), not "no search at all"
- The bug is subtle: easy to mistake for intended top-placement behavior if you aren't expecting the bottom-aligned morph
- **Subsequent** activations of the search tab render correctly (bottom-aligned morph from the tab icon)
- Other tab behavior (selection, content swap) is unaffected
- No error or warning in the console
- Reproducible in the simulator

#### Diagnosis
```swift
// ❌ WRONG — .onGeometryChange anywhere in the TabView's subtree
struct ContentView: View {
    @State private var windowWidth: CGFloat = 0

    var body: some View {
        TabView {
            Tab("Home", systemImage: "house") { HomeView() }
            Tab(role: .search) {
                NavigationStack { SearchView() }
            }
        }
        .searchable(text: $query)
        .tabViewSearchActivation(.searchTabSelection)
        .onGeometryChange(for: CGFloat.self) { proxy in
            proxy.size.width
        } action: { width in
            windowWidth = width  // ← state write breaks the search-tab morph
        }
    }
}
// Any state write triggered by .onGeometryChange anywhere in the TabView's
// subtree — on the body containing TabView, on TabView itself, or on any
// tab's content — causes a re-render during initial layout that the
// .search role's morph integration cannot recover from on first activation.
```

#### Fix
```swift
// ✅ CORRECT — Read width from a non-TabView source, OR scope the
// observer outside the TabView's coordinate space entirely.

// Option A: GeometryReader at the scene root, above the TabView
struct ContentView: View {
    var body: some View {
        GeometryReader { proxy in
            TabView {
                Tab("Home", systemImage: "house") {
                    HomeView()
                        .environment(\.windowWidth, proxy.size.width)
                }
                Tab(role: .search) {
                    NavigationStack { SearchView() }
                }
            }
            .searchable(text: $query)
            .tabViewSearchActivation(.searchTabSelection)
        }
    }
}

// Option B: Move the observer onto a sibling outside the TabView
struct AppShell: View {
    @State private var windowWidth: CGFloat = 0
    var body: some View {
        ZStack {
            ContentView()  // TabView lives here, untouched
            Color.clear
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: {
                    windowWidth = $0  // safe — outside the TabView subtree
                }
        }
    }
}

// Option C (recommended for one-time reads): Seed @State once at launch.
// If you only need the width to gate tab inclusion / structural decisions,
// read it from the scene at init time instead of subscribing to a layout
// observer. This is a structural decision, not continuous layout adaptation.
struct ContentView: View {
    @State private var windowWidth: CGFloat = {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first?.effectiveGeometry.coordinateSpace.bounds.width ?? 0
    }()

    var body: some View {
        TabView {
            Tab("Home", systemImage: "house") { HomeView() }
            if windowWidth >= 768 {
                Tab("Extras", systemImage: "ellipsis") { ExtrasView() }
            }
            Tab(role: .search) {
                NavigationStack { SearchView() }
            }
        }
        .searchable(text: $query)
        .tabViewSearchActivation(.searchTabSelection)
    }
}
// No layout observer, no per-frame state write, morph integration unaffected.
// Trade-off: width is captured once, won't track multitasking resize.
```

**Rule of thumb** Don't write observable state from `.onGeometryChange` for any value the TabView's structure depends on. If the read can be done once at launch, use Option C. If the value must track resize, push the observer outside the TabView's coordinate space (Option A or B).

#### Why This Happens
Likely cause, not confirmed by Apple: the `.search` role's morph is a system-owned matched-geometry choreography anchored to the TabView's coordinate space. `.onGeometryChange` fires its action during the initial layout pass, and the resulting `@State` write triggers a TabView re-render *while the morph integration is initializing*. The integration caches state from that first pass and cannot recover, so the search field never replaces the tab bar. Subsequent tab activations succeed because the cached state is then valid.

A different trigger with a similar symptom: `.introspect(.navigationStack)` on the search tab's `NavigationStack` broke search-tab behavior on iOS 26 ([siteline/swiftui-introspect #499](https://github.com/siteline/swiftui-introspect/issues/499)). Releases 1.6.0, 26.3.0 and 27.2.0 stopped inserting child view controllers, which was the cause. No FB number is published for the exact `.onGeometryChange` variant; the bisection was first reported by an Axiom user 2026-05-18.

#### Verification
- Comment out the `.onGeometryChange` (or move it outside the TabView's subtree)
- First-tap search tab → search field morphs in
- Retest on each iOS release you support before treating this as permanent

#### Adjacent Anti-Patterns
Avoid these inside a `Tab(role: .search)` TabView's subtree:
- `.onGeometryChange(...) { action that writes @State }`, if you support iOS 26.0
- `.introspect(.navigationStack, on: .iOS(.v26))` on the search tab with swiftui-introspect older than 1.6.0, 26.3.0 or 27.2.0

---

### Pattern 5b: Missing navigationDestination Registration

**Time cost** 10-15 minutes

#### Symptom
- `path.append` of an unregistered type pushes a screen showing only a yellow warning triangle, with no crash
- A `NavigationLink(value:)` for an unregistered type does nothing, and SwiftUI logs "A NavigationLink is presenting a value of type … but there is no matching navigationDestination declaration visible from the location of the link. The link cannot be activated."
- Happens when pushing certain types

#### Diagnosis
```swift
// Every type pushed on path needs a destination

// You push Recipe
path.append(recipe)  // Recipe type

// But only registered Category
.navigationDestination(for: Category.self) { ... }
// No destination for Recipe!
```

#### Fix
```swift
// Register ALL types you might push
NavigationStack(path: $path) {
    RootView()
        .navigationDestination(for: Category.self) { category in
            CategoryView(category: category)
        }
        .navigationDestination(for: Recipe.self) { recipe in
            RecipeDetail(recipe: recipe)
        }
        .navigationDestination(for: Chef.self) { chef in
            ChefProfile(chef: chef)
        }
}

// Or use enum route type for single registration
enum AppRoute: Hashable {
    case category(Category)
    case recipe(Recipe)
    case chef(Chef)
}

.navigationDestination(for: AppRoute.self) { route in
    switch route {
    case .category(let cat): CategoryView(category: cat)
    case .recipe(let recipe): RecipeDetail(recipe: recipe)
    case .chef(let chef): ChefProfile(chef: chef)
    }
}
```

#### Verification
- List all types you push on path
- Verify each has matching navigationDestination

---

### Pattern 5c: State Restoration Decode Crash

**Time cost** 15-20 minutes

#### Symptom
- Crash on app launch
- Stack trace shows JSON decode failure
- Happens after app update or data model change

#### Diagnosis
```swift
// ❌ WRONG — Force unwrap decode
func restore(from data: Data) {
    let codable = try! JSONDecoder().decode(  // 💥 Crashes!
        NavigationPath.CodableRepresentation.self,
        from: data
    )
    path = NavigationPath(codable)
}

// Crash reasons:
// - Saved path contains type that no longer exists
// - Codable encoding changed between versions
// - Saved item was deleted
```

#### Fix
```swift
// ✅ CORRECT — Graceful decode with fallback
func restore(from data: Data) {
    do {
        let codable = try JSONDecoder().decode(
            NavigationPath.CodableRepresentation.self,
            from: data
        )
        path = NavigationPath(codable)
    } catch {
        print("Navigation restore failed: \(error)")
        path = NavigationPath()  // Start fresh
        // Optionally clear bad saved data
    }
}

// ✅ BETTER — Store IDs, resolve to objects
class NavigationModel: ObservableObject, Codable {
    var selectedIds: [String] = []  // Store IDs

    func resolvedPath(dataModel: DataModel) -> NavigationPath {
        var path = NavigationPath()
        for id in selectedIds {
            if let item = dataModel.item(withId: id) {
                path.append(item)
            }
            // Missing items silently skipped
        }
        return path
    }
}
```

#### Verification
- Delete saved state, launch app — no crash
- Simulate bad data — graceful fallback
- Change data model, launch — handles mismatch

---

## Production Crisis Scenario

### Context: Navigation Randomly Breaks After iOS Update

#### Situation
- A new major iOS release ships on Tuesday
- By Wednesday, support tickets surge: "navigation broken"
- 20% of users report tapping links does nothing
- Some users report navigation "resets randomly"
- CTO asks: "What's the ETA on a fix?"

#### Pressure signals
- 🚨 **Production issue** 20% of users affected
- ⏰ **Time pressure** "Users are leaving bad reviews"
- 👔 **Executive visibility** CTO personally tracking
- 📱 **Platform change** New iOS version

#### Rationalization traps (DO NOT fall into these)

1. *"It's an iOS bug, wait for Apple to fix"*
   - If 80% of users work fine, it's not iOS
   - Apple's apps use same NavigationStack
   - Your code has an edge case exposed by iOS changes

2. *"Let's wrap UINavigationController"*
   - 2-3 week rewrite
   - Lose SwiftUI state management
   - UIKit has its own changes in the new release
   - Doesn't address root cause

3. *"Add retry logic for navigation"*
   - Navigation is synchronous — retries don't help
   - Masks symptom, doesn't fix cause
   - Makes debugging harder

4. *"Roll back to the previous app version"*
   - Can't control user iOS version
   - The App Store version must run on the new iOS
   - Doesn't fix the issue

#### MANDATORY Diagnostic Protocol

You have 2 hours to provide CTO with:
1. Root cause
2. Fix timeline
3. Workaround for affected users

#### Step 1: Identify Pattern (30 minutes)

```swift
// Release build with diagnostic logging (only the logging is conditional)
NavigationStack(path: $path) {
    // ...
}
#if DEBUG || DIAGNOSTIC
.onChange(of: path.count) { old, new in
    Analytics.log("nav_path_change", ["old": old, "new": new])
}
#endif

// Check analytics for:
// - path.count going to 0 unexpectedly → Path recreation
// - path.count increasing but users see a yellow triangle → Appended value has no destination
// - No path changes at all → Link outside the stack, or no matching destination visible to it
```

#### Step 2: Cross-Reference with the Release's Changes (15 minutes)

```swift
// OS changes that expose latent navigation bugs:
// 1. Different update and lifecycle timing
// 2. Changes to view identity in TabView

// Most common post-update issue:
// Code that worked by accident now fails

// Check: Any path modifications in async methods of a type without @MainActor?
// Swift 5 mode reports nothing unless Strict Concurrency Checking is Complete; Swift 6 mode
// rejects it. (Default isolation of MainActor makes it safe.)
class DeepLinkHandler: ObservableObject {
    @Published var path = NavigationPath()

    func open() {
        Task {
            let result = await fetch()
            path.append(result)  // ⚠️ Off-main mutation; new timing exposes it
        }
    }
}
```

#### Step 3: Apply Targeted Fix (30 minutes)

```swift
// Root cause found: NavigationPath modified from async context
// The previous OS's timing hid the race; the new release exposes it

// ❌ Old code (worked by accident on the previous release)
@Observable
class Router {
    var path = NavigationPath()

    func loadAndNavigate() async {
        let recipe = await fetchRecipe()
        path.append(recipe)  // Race condition when this runs off the main actor (Pattern 2d)
    }
}

// ✅ Fix: Isolate the class to the main actor
@Observable
@MainActor
class Router {
    var path = NavigationPath()

    func loadAndNavigate() async {
        let recipe = await fetchRecipe()
        path.append(recipe)  // ✅ Safe
    }
}
```

#### Step 4: Validate and Deploy (45 minutes)

```swift
// 1. Test on the previous iOS release — still works
// 2. Test on the new iOS release — now works
// 3. Test all navigation paths
// 4. Submit expedited review

// Expedited review justification:
// "Critical bug fix for new-iOS compatibility affecting 20% of users"
```

#### Professional Communication Templates

#### To CTO (45 minutes after starting)
```
Root cause identified: Navigation code wasn't properly isolated
to the main thread. The new iOS release's timing exposes the race.

Fix: Add @MainActor annotation to navigation code.
Already tested on the previous iOS release (no regression) and the new one (fixes issue).

Timeline:
- Fix ready: Now
- QA validation: 1 hour
- App Store submission: Today
- Available to users: after App Review (expedited review requested; Apple typically reviews at least 90% of submissions in under 48 hours)

Workaround for affected users: Force quit and relaunch app
often clears the issue temporarily.
```

#### To Engineering Team
```
Post-Update Navigation Fix

Root cause: NavigationPath modifications in async contexts
without @MainActor isolation, a race the new release's timing exposes.

Fix applied:
- Added @MainActor to Router class
- Updated all path.append/removeLast calls to be MainActor-isolated
- Added Swift 6 concurrency checking to catch future issues

Files changed: Router.swift, ContentView.swift, DeepLinkHandler.swift

Testing needed:
- All navigation flows
- Deep links from cold start
- Tab switching with navigation state
- Background/foreground with navigation state
```

---

## Pattern 6: NavigationSplitView Platform Issues

**Time cost** 10-20 minutes

NavigationSplitView adapts automatically between compact (iPhone) and regular (iPad) size classes. Most issues arise because developers test only on iPhone, where it collapses to a NavigationStack.

### Pattern 6a: Sidebar/Column Not Visible

#### Symptom
- Sidebar doesn't appear on iPad
- App shows detail view only, no way to navigate back
- Works fine on iPhone (collapses to single column)

#### Diagnosis
```swift
// Check 1: Is columnVisibility controlling visibility?
@State private var columnVisibility: NavigationSplitViewVisibility = .all

NavigationSplitView(columnVisibility: $columnVisibility) {
    // sidebar
} detail: {
    // detail
}

// Check 2: Are you in compact size class? (iPhone or iPad slide-over)
// In compact, NavigationSplitView collapses to NavigationStack automatically
// The sidebar becomes the root of the stack
```

#### Fix
- Bind `columnVisibility` to control initial state (`.all`, `.doubleColumn`, `.detailOnly`)
- Test on iPad in full screen AND slide-over (compact)
- Use `navigationSplitViewStyle(.balanced)` or `.prominentDetail` to control column proportions

### Pattern 6b: Blank Detail View on iPad

#### Symptom
- iPad launches to blank right panel
- Sidebar shows list but detail area is empty
- iPhone works fine (no detail visible until selection)

#### Fix — Provide Default Detail
```swift
NavigationSplitView {
    List(items, selection: $selectedItem) { item in
        Text(item.name)
    }
} detail: {
    if let selectedItem {
        ItemDetailView(item: selectedItem)
    } else {
        ContentUnavailableView("Select an Item",
            systemImage: "sidebar.left",
            description: Text("Choose an item from the sidebar"))
    }
}
```

**Key insight**: iPad shows the detail column immediately on launch. Without a default view, it's blank. iPhone doesn't show this because it starts on the sidebar.

### Pattern 6c: Platform Adaptation Issues

#### Symptom
- Navigation works on one platform, broken on another
- List selection behaves differently on iPhone vs iPad

#### Diagnosis
NavigationSplitView uses different navigation models per size class:
- **Regular** (iPad full screen): Side-by-side columns, selection drives detail
- **Compact** (iPhone, iPad slide-over): Collapses to NavigationStack, selection pushes

```swift
// ✅ CORRECT — the sidebar link's value type matches the List selection (Item.ID);
// the destination serves Item links inside the detail stack
NavigationSplitView {
    List(items, selection: $selectedID) { item in
        NavigationLink(item.name, value: item.id)
    }
} detail: {
    NavigationStack {
        DetailView(id: selectedID)
            .navigationDestination(for: Item.self) { item in
                ItemDetail(item: item)
            }
    }
}

// ❌ WRONG — link value type differs from the List selection type and has no
// navigationDestination(for:) visible to it: SwiftUI logs "The link cannot be activated."
```

A link in an earlier column sets the view the detail stack displays over its root; a link in the same column pushes. Value-presenting links and `List(selection:)` are the supported pairing — the mistake is an unregistered value type, not the link itself.

**Test on both iPhone AND iPad before shipping.** Most NavigationSplitView bugs are platform-specific.

### Pattern 6d: Path Emptied by the Selection Change

#### Symptom
- A deep link, notification or restored state selects the right sidebar item, but the detail stack stays at its root
- The path is empty right after your code set it
- The same link works when that sidebar item is already selected

#### Cause
When the selection of a `List(selection:)` sidebar changes, SwiftUI empties the path of the `NavigationStack` in the detail column. A path set in the same update is lost, whichever is set first.

#### Fix
Set the selection, let that update finish, then set the path. `skills/nav.md` Pattern 3 has the code for deep links; `skills/nav-ref.md` 4.1 has it for state restoration.

---

## Quick Reference Table

| Symptom | Likely Cause | First Check | Pattern | Fix Time |
|---------|--------------|-------------|---------|----------|
| Link tap does nothing | Link outside stack, or no matching destination | Console message, then view hierarchy | 1a-1c | 5-15 min |
| Intermittent navigation failure | Destination in lazy container | Destination placement | 1b | 10-15 min |
| Works for some types, not others | Type mismatch | Print type(of:) | 1c | 10 min |
| Push then immediate pop | Path recreated | @State location | 2a | 15-20 min |
| Random unexpected pops | External path modification | Add logging | 2a | 15-20 min |
| Works from a view, fails from a type without @MainActor | Threading issue | Check @MainActor | 2d | 10-15 min |
| Deep link doesn't navigate | Not on MainActor | Thread check | 2d | 15-20 min |
| Deep link from cold start fails | Handler needs data that hasn't loaded | Log the handler's early returns | 3a | 15-20 min |
| Deep link shows wrong screen | Path order wrong | Print path contents | 3c | 10-15 min |
| State lost on tab switch | Shared NavigationStack | Check Tab structure | 4a | 15-20 min |
| State lost on background | No persistence | Add SceneStorage | 4b | 20-25 min |
| Crash on launch (decode) | Force unwrap decode | Error handling | 5c | 15-20 min |
| Pushed screen shows a yellow warning triangle (no crash) | Missing registration | List all types | 5b | 10-15 min |
| Sidebar missing on iPad | columnVisibility | Check binding | 6a | 10-15 min |
| Blank detail on iPad | No default detail | Add ContentUnavailableView | 6b | 10 min |
| Works iPhone, broken iPad | Platform adaptation | Test both size classes | 6c | 15-20 min |

---

## Common Mistakes

### Mistake 1: Putting navigationDestination Inside ForEach

**Problem** Destination not loaded when needed (lazy evaluation).

**Why it fails** LazyVStack/ForEach don't evaluate all children. Destination may not exist when link is tapped.

#### Fix
```swift
// Move destination OUTSIDE lazy container
List {
    ForEach(items) { item in
        NavigationLink(item.name, value: item)
    }
}
.navigationDestination(for: Item.self) { item in
    ItemDetail(item: item)
}
```

### Mistake 2: Using NavigationView

**Problem** NavigationView is soft-deprecated — no deprecation version, no compiler diagnostic.

**Why it fails** No NavigationPath support, can't programmatically navigate or deep link reliably.

#### Fix
- Replace `NavigationView` with `NavigationStack` or `NavigationSplitView`
- Use value-based `NavigationLink(title, value:)` instead of view-based

### Mistake 3: Creating NavigationPath in computed property

**Problem** Path reset every access.

**Why it fails** `var body` is called repeatedly. Creating path there means it's reset constantly.

#### Fix
```swift
// Use @State, not computed
@State private var path = NavigationPath()  // ✅ Persists

// NOT
var path: NavigationPath { NavigationPath() }  // ❌ Reset every time
```

### Mistake 4: Not Handling Decode Errors in Restoration

**Problem** Crash when saved navigation data is invalid.

**Why it fails** Data model changes, items deleted, encoding format changes between app versions.

#### Fix
- Always use `try?` or `do/catch` for decode
- Provide fallback (empty path)
- Consider storing IDs and resolving to objects

### Mistake 5: Assuming a Deep Link's Data Is Loaded

**Problem** Deep link on cold start fails.

**Why it fails** `onOpenURL` fires before the app's data has loaded, so the lookup returns nil and the handler gives up. The `NavigationStack` doesn't need to exist yet.

#### Fix
- Queue the URL
- Process it when the data it needs has loaded (Pattern 3a)

---

## Cross-References

### For Preventive Patterns

**skills/nav.md** — Discipline-enforcing anti-patterns:
- Red Flags: NavigationView, view-based links, path in body
- Pattern 1a-7: Correct implementation patterns
- Pressure Scenarios: How to handle architecture pressure

### For API Reference

**skills/nav-ref.md** — Complete API documentation:
- NavigationStack, NavigationSplitView, NavigationPath full API
- WWDC code examples with timestamps
- Router/Coordinator patterns with testing
- Liquid Glass navigation features (bottom search, tab bar minimization)

### For Related Issues

**axiom-concurrency** (skills/swift-concurrency.md) — If MainActor issues:
- Pattern 8: MainActor for UI Code
- Async/await with UI updates
- Task cancellation handling
