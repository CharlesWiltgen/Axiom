
# SwiftUI Toolbars

## When to Use This Skill

Use when:
- Adding action buttons to a navigation bar, bottom bar, or window toolbar
- Choosing between `ToolbarItem`, `ToolbarItemGroup`, and `ToolbarSpacer`
- Selecting the right `ToolbarItemPlacement` for an action
- Building a customizable toolbar (user can rearrange items)
- Setting toolbar visibility, background, or color scheme
- Adopting `ToolbarSpacer` for visual breaks
- Adding a navigation subtitle, or custom views in the navigation bar's title and subtitle areas
- Migrating from deprecated `.navigationBarLeading` / `.navigationBarTrailing`
- Debugging missing or misplaced toolbar items
- Requesting code review of toolbar implementation before shipping

#### Related Skills
- Use `skills/nav.md` for the surrounding NavigationStack/NavigationSplitView the toolbar attaches to
- Use axiom-macos (skills/windows.md) for `windowToolbarStyle` and window-toolbar interactions
- Use axiom-macos (skills/menus-and-commands.md) for menu bar commands and keyboard shortcuts
- Use axiom-design (skills/liquid-glass.md) for toolbar Liquid Glass styling

## Example Prompts

#### 1. "How do I add a Save button to my navigation bar?"
→ The skill shows `.toolbar { ToolbarItem(placement: .primaryAction) { ... } }` and explains why `.primaryAction` is preferred over `.topBarTrailing` for cross-platform behavior.

#### 2. "My toolbar items aren't showing up."
→ The skill covers the most common cause: `.toolbar` must be inside a navigation container (NavigationStack, NavigationSplitView, or sheet's nav). Standalone Views ignore `.toolbar`.

#### 3. "Should I use ToolbarItem or ToolbarItemGroup?"
→ Decision tree: ToolbarItemGroup for tightly-related actions sharing one placement; separate ToolbarItems when you want independent placements or per-item visibility logic.

#### 4. "How do I make my toolbar customizable so users can rearrange items?"
→ Pattern using `.toolbar(id: "...")` + `customizationBehavior` + `ToolbarSpacer(.flexible)`.

#### 5. "Should I still use .navigationBarLeading?"
→ Use `.topBarLeading` (the replacement, which also compiles on watchOS; neither exists on macOS). Same for `.navigationBarTrailing` → `.topBarTrailing`. The old names are soft-deprecated (`deprecated: 100000.0`), so the compiler doesn't warn; don't wait for a warning to migrate.

---

## Red Flags — Anti-Patterns to Prevent

| Symptom | Cause | Fix |
|---|---|---|
| Toolbar items don't appear | `.toolbar` on a View not inside NavigationStack/SplitView | Move `.toolbar` to the navigation container's content, or wrap in `NavigationStack` |
| Customization sheet has nothing to customize | Used `.toolbar { }` instead of `.toolbar(id:)` | Switch to `.toolbar(id:)` and give each `ToolbarItem` an `id:` |
| "…requires that 'Spacer' conform to 'ToolbarContent'" compile error | `Spacer()` placed between separate `ToolbarItem`s | Use `ToolbarSpacer(.fixed)` or `ToolbarSpacer(.flexible)` (iOS and macOS only); on visionOS, tvOS and watchOS put `Spacer()` inside a `ToolbarItemGroup` |
| Two `.primaryAction` items render side by side in the trailing group | iOS HIG: one primary action per surface | Demote one to `.secondaryAction` or `.topBarTrailing` (not on macOS) |
| Toolbar items flicker when state changes | Conditional `if` inside `.toolbar` rebuilds the whole toolbar | Use `.disabled()` / `.opacity()` modifiers on stable items instead |
| Bottom bar doesn't appear on iOS | `.bottomBar` requires `.toolbar(.visible, for: .bottomBar)` or items present | Verify visibility AND content; bottom bar hides when empty |
| Toolbar background ignores custom material | Set `.background` on a child View | Use `.toolbarBackground(.regularMaterial, for: .navigationBar)` instead |
| Search field shoved into a `ToolbarItem` (a `TextField` in the bar) | Search is not toolbar content | Use `.searchable` on the nav container — see Pattern 10 |
| Customizable item looks broken in the Edit Toolbar sheet | Text-only or icon-only `Button` | Give every customizable item a `Label` (text + SF Symbol) — see Pattern 6 |

---

## Quick Decision Tree

```dot
digraph toolbars {
    start [shape=ellipse label="Need to add toolbar items"];
    inNav [shape=diamond label="Inside NavigationStack/SplitView?"];
    addNav [shape=box label="Wrap in NavigationStack first"];
    purpose [shape=diamond label="What kind of action?"];
    primary [shape=box label="ToolbarItem(.primaryAction)"];
    confirm [shape=box label="ToolbarItem(.confirmationAction)"];
    cancel [shape=box label="ToolbarItem(.cancellationAction)"];
    destructive [shape=box label="ToolbarItem(.destructiveAction)"];
    leading [shape=box label="ToolbarItem(.topBarLeading)"];
    trailing [shape=box label="ToolbarItem(.topBarTrailing)"];
    bottom [shape=box label="ToolbarItemGroup(.bottomBar)"];
    custom [shape=diamond label="User-customizable?"];
    customYes [shape=box label="toolbar(id:) + ToolbarItem(id:)\n+ ToolbarSpacer for breaks"];

    start -> inNav;
    inNav -> addNav [label="no"];
    inNav -> purpose [label="yes"];
    purpose -> primary [label="main create/save action"];
    purpose -> confirm [label="confirm a sheet"];
    purpose -> cancel [label="cancel a sheet"];
    purpose -> destructive [label="delete/destroy"];
    purpose -> leading [label="back/menu (iOS top-left)"];
    purpose -> trailing [label="secondary action (iOS top-right)"];
    purpose -> bottom [label="3+ peer actions on iOS"];
    purpose -> custom;
    custom -> customYes [label="yes"];
}
```

---

## Pattern 1: Basic Toolbar with Primary Action

The most common case — a single Save / Done / Add button.

```swift
NavigationStack {
    Form {
        TextField("Title", text: $title)
    }
    .navigationTitle("New Task")
    .toolbar {
        ToolbarItem(placement: .primaryAction) {
            Button("Save") { save() }
                .disabled(title.isEmpty)
        }
    }
}
```

**Why `.primaryAction`** Cross-platform — appears top-trailing on iOS, primary toolbar slot on macOS, beneath the navigation bar on watchOS (revealed by scrolling). Avoids platform branching.

---

## Pattern 2: Confirmation / Cancellation in a Sheet

Standard pair for modal sheets. iOS uses these placements specifically — they get bolded styling and the right keyboard hookups.

```swift
.sheet(isPresented: $showingEditor) {
    NavigationStack {
        EditorView(item: $editing)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { showingEditor = false }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        commit(editing)
                        showingEditor = false
                    }
                    .disabled(!editing.isValid)
                }
            }
    }
}
```

**Gotcha** Don't use `.topBarLeading` / `.topBarTrailing` here — you lose the platform-correct emphasis (bolded "Done" on iOS), and neither compiles on macOS, where `.confirmationAction` gets default-button styling.

### HIG rules for sheet buttons

Apple's HIG codified the following rules for sheet button placement (updated 2026-03-24):

| Rule | Why |
|------|-----|
| Always pair a confirmation button with Cancel or Back | A solo Done implies completing the task is the only way out — feels restrictive or misleading. |
| Don't show Cancel, Done, and Back together | Too many dismiss/commit affordances confuse the exit path. Pick the pair the step needs. |
| iOS / iPadOS: Cancel leading, Done trailing | `.cancellationAction` and `.confirmationAction` produce this automatically — don't override with `.topBarLeading` / `.topBarTrailing`. |
| watchOS: prefer SF Symbols for action labels | Brief glance-and-tap interactions; text labels read poorly at watch sizes. |

**Practical implication** The pattern above is already correct for iOS/iPadOS/macOS. The rule to internalize is *don't ship a sheet with only a Done button* — either add Cancel, or use a Back button if the sheet is mid-flow.

---

## Pattern 3: Multiple Independent Items (separate ToolbarItems)

Use separate `ToolbarItem`s when each needs different placement or independent visibility logic.

```swift
.toolbar {
    ToolbarItem(placement: .topBarLeading) {
        Button { showFilters.toggle() } label: {
            Label("Filter", systemImage: "line.3.horizontal.decrease.circle")
        }
    }
    ToolbarItem(placement: .principal) {
        Picker("View", selection: $sortMode) {
            Text("Date").tag(SortMode.date)
            Text("Name").tag(SortMode.name)
        }
        .pickerStyle(.segmented)
    }
    ToolbarItem(placement: .primaryAction) {
        Button { create() } label: {
            Image(systemName: "plus")
        }
    }
}
```

---

## Pattern 4: Grouped Items (ToolbarItemGroup)

Use `ToolbarItemGroup` when 2+ items share placement AND should be treated as a unit (e.g., they appear/disappear together, share customization behavior).

```swift
.toolbar {
    ToolbarItemGroup(placement: .bottomBar) {
        Button { share() } label: { Image(systemName: "square.and.arrow.up") }
        Spacer()
        Button { archive() } label: { Image(systemName: "archivebox") }
        Spacer()
        Button { delete() } label: { Image(systemName: "trash") }
            .tint(.red)
    }
}
```

**Note** Inside a `ToolbarItemGroup`, regular `Spacer()` works for layout. Outside the group (between separate ToolbarItems), use `ToolbarSpacer` instead — see Pattern 5.

---

## Pattern 5: Visual Breaks with ToolbarSpacer (iOS and macOS only)

`ToolbarSpacer` creates visual gaps between separate `ToolbarItem`s and integrates with the customization system. Two variants: `.fixed` (consistent gap) and `.flexible` (expands).

```swift
.toolbar(id: "main") {
    ToolbarItem(id: "tag", placement: .primaryAction) {
        TagButton()
    }
    ToolbarSpacer(.fixed)
    ToolbarItem(id: "share", placement: .primaryAction) {
        ShareButton()
    }
    ToolbarSpacer(.flexible)
    ToolbarItem(id: "more", placement: .primaryAction) {
        MoreButton()
    }
}
```

**Why not regular Spacer** A `Spacer()` between separate `ToolbarItem`s doesn't compile: `Spacer` is a `View`, not `ToolbarContent`, and toolbar layout isn't an HStack. `ToolbarSpacer` is the toolbar-aware equivalent and is also customizable (users can add/remove instances).

**visionOS, tvOS and watchOS fallback** `ToolbarSpacer` is unavailable there. Group items into `ToolbarItemGroup` and use regular `Spacer()` inside the group.

---

## Pattern 6: Customizable Toolbars (`.toolbar(id:)`)

Lets users rearrange, add, and remove toolbar items via a customization sheet. Requires unique `id:` on the toolbar AND every item.

```swift
.toolbar(id: "browser") {
    ToolbarItem(id: "back", placement: .navigation) {
        Button { goBack() } label: { Image(systemName: "chevron.left") }
    }
    .customizationBehavior(.disabled)  // Always present, not removable

    ToolbarItem(id: "share", placement: .secondaryAction) {
        ShareLink(item: currentURL)
    }

    ToolbarItem(id: "bookmarks", placement: .secondaryAction) {
        Button { showBookmarks() } label: { Image(systemName: "book") }
    }
    .defaultCustomization(.hidden)  // Available but hidden by default
}
```

**Customization behaviors:**
- `.default` — user can move, hide, show
- `.disabled` — locked in place
- `.reorderable` — can be moved but not hidden

**Where customization appears**
- iPadOS and macOS: Edit Toolbar menu — the customization UI is system-provided; there is no API to present it yourself
- What each item may do is set by `.customizationBehavior(_:)` and `.defaultCustomization(_:options:)`

**Give every customizable item a `Label` (text + SF Symbol), not a text-only or icon-only `Button`** — the customization sheet and overflow menu render the label, and a bare title or lone glyph reads as broken there.

**Customization affordance is strongest on iPadOS / macOS.** On iPhone the system reordering UI is limited; if "long-press to rearrange/hide" is a hard iPhone requirement, drive a `ForEach` of toolbar items from a persisted order array instead of relying on `.toolbar(id:)` alone.

---

## Pattern 7: ToolbarRole for Three-Column Layouts

`.toolbarRole(.editor)` reorganizes toolbar items for editor-style apps (Mail, Notes) — moves items into the document area's toolbar instead of the sidebar's.

```swift
NavigationSplitView {
    SidebarView()
} content: {
    ListView()
} detail: {
    EditorView()
        .toolbar { editorActions }
        .toolbarRole(.editor)  // Items attach to detail column on iPad/Mac
}
```

Without `.toolbarRole(.editor)`, the items appear in the leftmost visible column — usually wrong for editor apps.

### Separate bars for stacked NavigationStacks — from iOS 27.3

A `NavigationStack` inside a `NavigationSplitView` column lets its toolbar content flow up into the split view's bar, so two stacked stacks in one detail column share one toolbar. `.toolbarContainerBehavior(.local)` makes a container render its children's toolbar content as its own distinct bar. Applied to the split view itself, it applies to each column's stack. The modifier and `.automatic` exist on every platform from 27.3, but `.local` is iOS only (UIKit's equivalent is `UINavigationController.barContainerBehavior = .local`).

```swift
@available(iOS 27.3, *)
struct StackedDetail: View {
    var body: some View {
        VStack {
            NavigationStack {
                Text("Top")
                    .toolbar { ToolbarItem(placement: .bottomBar) { Button("Undo") {} } }
            }
            .toolbarContainerBehavior(.local)
            NavigationStack {
                Text("Bottom")
                    .toolbar { ToolbarItem(placement: .bottomBar) { Button("Favorite") {} } }
            }
            .toolbarContainerBehavior(.local)
        }
    }
}
```

---

## Pattern 8: Visibility, Background, Color Scheme

Control toolbar appearance per-bar. The `for:` parameter targets a specific bar (`.navigationBar`, `.bottomBar`, `.tabBar`).

```swift
ContentView()
    // Show or hide a bar
    .toolbarVisibility(.visible, for: .bottomBar)
    .toolbarVisibility(.hidden, for: .navigationBar)

    // Background material/color
    .toolbarBackground(.regularMaterial, for: .navigationBar)
    .toolbarBackgroundVisibility(.visible, for: .navigationBar)

    // Color scheme (e.g., dark toolbar on light app)
    .toolbarColorScheme(.dark, for: .navigationBar)
```

**Liquid Glass note** Liquid Glass changes how toolbar backgrounds render. See axiom-design (skills/liquid-glass.md) before customizing background materials.

---

## Pattern 9: macOS-Specific — windowToolbarStyle

On macOS, the toolbar attaches to a window. The window's toolbar style (`unified`, `expanded`, `unifiedCompact`) is set on the Scene, not the View.

```swift
WindowGroup {
    ContentView()
}
.windowToolbarStyle(.unified)  // Title and toolbar inline (default for many apps)
```

**Style choices**
- `.expanded` — title bar above toolbar (classic macOS look)
- `.unified` — title and toolbar inline (most modern apps)
- `.unifiedCompact` — compact inline toolbar

**For full macOS toolbar/window integration** see axiom-macos (skills/windows.md), which covers Window vs WindowGroup, MenuBarExtra, and toolbar style choice rationale.

---

## Pattern 10: Search in the Toolbar

A search field is **not** a `ToolbarItem` — never put a `TextField` (or a custom search box) into `.toolbar`. Use `.searchable`, which the system positions correctly relative to the nav bar / Liquid Glass and wires up for free.

```swift
NavigationStack {
    List { /* … */ }
        .navigationTitle("Articles")
        .searchable(text: $query, prompt: "Search articles")
}
```

- **Default placement** Let the system decide — `.searchable(text:)` is bottom-aligned above the home indicator on iPhone. See `skills/search-ref.md` for the per-platform table.
- **Force it into the bar** `.searchable(text: $query, placement: .toolbar)` when you specifically want it in the toolbar region.
- **Collapsing search** `.searchToolbarBehavior(.minimize)` gives the search *button* that expands into a field — the modern bar pattern.
- Like `.toolbar`, `.searchable` only works inside a navigation container (same prerequisite as Pattern 1's missing-`NavigationStack` trap).

For multi-token search, scopes, suggestions, and programmatic control, see axiom-swiftui (skills/search-ref.md) — that file owns the full `.searchable` story. For tab-bar and `NavigationSplitView` search placement, see skills/nav-ref.md. This pattern only covers the toolbar-placement decision.

---

## Pattern 11: Toolbar Overflow & Visibility Priority (OS27)

The 27 release cycle adds explicit control over how toolbar items collapse into the overflow ("…") menu when space is tight. Three pieces work together — rank which items survive longest, pin items that must never collapse, and declare items that always live in the menu.

### `.visibilityPriority(_:)` — rank which items overflow first — OS27 (macOS 26.1)

When the toolbar runs out of room, items move into the overflow menu. Lower-priority items move first, keeping higher-priority items visible longer as the window shrinks.

```swift
.toolbar {
    ToolbarItem(placement: .primaryAction) {
        Button("Record") { record() }
    }
    .visibilityPriority(.high)        // stays in the bar longest

    ToolbarItem(placement: .secondaryAction) {
        Button("Filter") { filter() }
    }
    .visibilityPriority(.low)         // first to collapse into overflow
}
```

`ToolbarItemVisibilityPriority` has three presets — `.automatic` (default; system decides), `.low`, `.high` — plus `init(lowerThan:)` / `init(higherThan:)` for custom rankings between them. Applies to `ToolbarContent` and `CustomizableToolbarContent`. macOS adopted this one early, at 26.1; everything else is 27.

### `ToolbarOverflowMenu` — items that always live in the overflow menu — iOS27/visionOS27

For actions you want *permanently* in the "…" menu regardless of available space, customization, or toolbar mode, declare them inside a `ToolbarOverflowMenu`:

```swift
.toolbar {
    ToolbarOverflowMenu {
        Button("Export…") { export() }
        Button("Print…") { printDoc() }
    }
}
```

It places "actions that are always placed in the toolbar's overflow menu, regardless of the toolbar mode, platform, or customizability." On iOS and visionOS the content appears in the navigation bar's overflow menu rather than directly in the bar. macOS, tvOS, and watchOS don't have it — gate with `if #available(iOS 27, visionOS 27, *)`.

### `.topBarPinnedTrailing` — a placement that resists overflow — iOS27/visionOS27

A trailing placement that pins the item to the trailing edge so it resists collapsing into the overflow menu — it only relocates when search is active and there genuinely isn't room. Use it for the one critical control that must stay reachable (unlike `.topBarTrailing`, which can overflow under pressure).

```swift
.toolbar {
    ToolbarItem(placement: .topBarPinnedTrailing) {
        Button { startCall() } label: { Image(systemName: "phone") }
    }
}
```

iOS and visionOS only; on those, "top bar" is the navigation bar.

**How the three fit together** Rank ordinary items with `.visibilityPriority`, reserve `.topBarPinnedTrailing` for the one control that must never leave the bar, and use `ToolbarOverflowMenu` for actions that belong in the menu from the start.

**Overflowed items need names** An item that collapses into the overflow menu renders as a menu row. Build items with `Label` (or set `accessibilityLabel`) — an icon-only `Image` button that was legible in the bar becomes a nameless menu row, and VoiceOver falls back to the SF Symbol's derived name at best. Any item that *can* overflow must carry text.

**iPhone Duo** The same priorities govern the vertical bar along the side of iPhone Duo, which overflows most on the outer display in landscape — see skills/iphone-duo.md (Vertical Bars).

---

## Pattern 12: Bar Minimization on Scroll (OS27)

Navigation and bottom bars can minimize as the user scrolls — the SwiftUI counterpart of UIKit's `UINavigationItem.navigationBarMinimization` (`UIBarMinimization`; see axiom-uikit (skills/uikit-modernization.md)). Three modifiers, each scoped by `ToolbarPlacement`:

```swift
NavigationStack {
    List(articles) { ArticleRow($0) }
        .navigationTitle("Reader")
}
.toolbarMinimizationBehavior(.onScrollDown, for: .navigationBar)
.toolbarMinimizationSafeAreaAdjustment(.enabled, for: .navigationBar)
.toolbarMinimizationRestoration(.atScrollEdge, for: .navigationBar)
```

| Modifier | Values | Controls |
|---|---|---|
| `toolbarMinimizationBehavior` | `.automatic`, `.onScrollDown`, `.onScrollUp`, `.never` | whether/when the bar minimizes |
| `toolbarMinimizationSafeAreaAdjustment` | `.automatic`, `.enabled`, `.disabled` | whether the content safe area tracks the minimized bar |
| `toolbarMinimizationRestoration` | `.automatic`, `.atScrollEdge` | when the full bar returns |

All three are `@available(anyAppleOS 27, *)`. The tab bar has its own earlier peer: `.tabBarMinimizeBehavior(.onScrollDown)`. Use `.never` for screens where the bar carries state the user must always see; use the safe-area adjustment when content should reclaim the freed space rather than leave a gap.

---

## Pattern 13: EditButton and editMode

`EditButton` toggles the environment's `editMode` binding; `List` reacts by enabling its `onDelete`/`onMove` affordances:

```swift
NavigationStack {
    List {
        ForEach(items) { ItemRow($0) }
            .onDelete { items.remove(atOffsets: $0) }
            .onMove { items.move(fromOffsets: $0, toOffset: $1) }
    }
    .toolbar { EditButton() }
}
```

Custom views participate by reading the same binding:

```swift
@Environment(\.editMode) private var editMode

var body: some View {
    if editMode?.wrappedValue.isEditing == true {
        DeleteBadge()
    }
}
```

- `EditButton` is unavailable on macOS, tvOS, and watchOS (visionOS inherits iOS availability). Edit mode is a touch idiom — a modal "now you may rearrange" state. On the Mac, expose the same operations directly: context menus, drag to reorder, the Delete key, and menu commands (axiom-macos (skills/menus-and-commands.md)).
- In a resizable/desktop-class context (iPad pointer, iOS app on Mac), keep `EditButton` for touch users but don't make it the *only* path — swipe-to-delete plus a context-menu Delete covers both idioms.
- Titled `EditButton` labels ("Edit"/"Done") are system-provided and localize for free.

---

## Pattern 14: Navigation Subtitles

A subtitle carries short status or context for the screen: an unread count, the active filter, when data last refreshed. `.navigationSubtitle(_:)` is the text path; four toolbar placements swap in your own view for the title or subtitle.

```swift
NavigationStack {
    MailboxList()
        .navigationTitle("Inbox")
        .navigationSubtitle("\(unreadCount) Unread")
        .toolbar {
            ToolbarItem(placement: .largeSubtitle) {
                Button("Filter: \(filter.name)") { showFilters = true }
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
}
```

| Placement | Shows while the title is | Takes precedence over |
|---|---|---|
| `.title` | inline | `navigationTitle` |
| `.subtitle` | inline | `navigationSubtitle` |
| `.largeTitle` | large (out-of-line) | `navigationTitle` |
| `.largeSubtitle` | large (out-of-line) | `navigationSubtitle` |

Verified on iPhone, iOS 26.5 and 27.0:
- **Collapse** — `navigationSubtitle` text follows the title into the inline bar. `.largeSubtitle` content disappears on collapse and the inline bar shows `navigationSubtitle` (or a `.subtitle` item). Put status that must survive scrolling in `navigationSubtitle`; use `.largeSubtitle` for controls that belong at the top of the content.
- **Alignment** — `.largeSubtitle` content is centered by default, unlike the leading system subtitle under a large title. Add `.frame(maxWidth: .infinity, alignment: .leading)`.
- **Styling** — `.subtitle` and `.largeSubtitle` content is not restyled to match the system subtitle; plain `Text` renders at body size. Set `.font` and `.foregroundStyle` yourself.

Rules:
- Keep `.navigationTitle` set when a `.title` or `.largeTitle` item replaces it; the system uses it as the accessibility label when navigating back.
- On iPadOS, sidebar and inspector titles default to inline in regular width, so `.largeSubtitle` content does not appear there. Use `.subtitle`, or request `.toolbarTitleDisplayMode(.large)`.
- The four placements are iOS, iPadOS, and Mac Catalyst only. `navigationSubtitle` exists on iPhone, iPad, Mac Catalyst, and macOS (axiom-macos (skills/windows.md)); neither exists on tvOS, watchOS, or visionOS.
- Subtitles need the new design: nothing renders in the compatibility mode `UIDesignRequiresCompatibility` requests. The key applies on iOS 26.x, and on iOS 27 only for apps still built with the 26 SDK (axiom-design (skills/liquid-glass.md)). An app without the key needs no fallback. A 27-SDK app that keeps the key uses `navigationSubtitle` only under `#available(iOS 27, *)` and the fallback on 26.x; a 26-SDK app with the key uses the fallback on every OS. The fallback is a `.principal` stack:

```swift
extension View {
    @ViewBuilder
    func inboxTitle(unread: Int) -> some View {
        if #available(iOS 27, *) {
            navigationTitle("Inbox")
                .navigationSubtitle("\(unread) Unread")
        } else {
            navigationTitle("Inbox")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .principal) {
                        VStack {
                            Text("Inbox").font(.headline)
                            Text("\(unread) Unread").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
        }
    }
}
```

UIKit peers (`UINavigationItem.subtitle`, `largeSubtitleView`, and their appearance gotchas) are in axiom-uikit (skills/uikit-modernization.md).

### Title alignment — from iOS 27.2

The bar picks a leading or centered title from context. `.toolbarTitleAlignment(_:)` overrides it (`.automatic`, `.leading`, `.center`); `.center` never falls back to the default alignment (UIKit documents the same case: a centered title that doesn't fit shifts toward the leading edge, then truncates). A custom `.title`-placement item reads `@Environment(\.toolbarTitleAlignment)` to match what the bar resolved (`.automatic` means not resolved).

```swift
@available(iOS 27.2, *)
struct LibraryScreen: View {
    var body: some View {
        NavigationStack {
            AlbumList()
                .navigationTitle("Library")
                .toolbarTitleAlignment(.center)
                .toolbar { ToolbarItem(placement: .title) { AlbumTitle() } }
        }
    }
}

@available(iOS 27.2, *)
struct AlbumTitle: View {
    @Environment(\.toolbarTitleAlignment) private var alignment

    var body: some View {
        VStack(alignment: alignment == .center ? .center : .leading) {
            Text("Library").font(.headline)
            Text("128 Albums").font(.caption)
        }
    }
}
```

The `ToolbarTitleAlignment` type and the environment value exist on every platform at 27.2, but the modifier is iOS-only. Shared code compiles against the type and fails on the modifier; gate the modifier with `#if os(iOS)`. UIKit peer: `navigationItem.titleAlignment` in axiom-uikit (skills/uikit-modernization.md).

---

## ToolbarItemPlacement Reference

Use this table to pick the right placement. When in doubt, prefer semantic placements (`.primaryAction`, `.confirmationAction`) over positional ones (`.topBarTrailing`) — semantic placements adapt across platforms. `n/a` means unavailable: the code doesn't compile there.

| Placement | iOS | iPadOS | macOS | When to Use |
|---|---|---|---|---|
| `.automatic` | ✓ | ✓ | ✓ | Let SwiftUI decide based on context |
| `.primaryAction` | top-trailing | top-trailing | toolbar | The single most important action (Save, Done, Add) |
| `.secondaryAction` | overflow menu | overflow menu | toolbar | Less prominent actions; collapses on small screens |
| `.confirmationAction` | top-trailing (bold) | top-trailing (bold) | default button | Sheet's confirm button — gets bold styling + Return key |
| `.cancellationAction` | top-leading | top-leading | cancel button | Sheet's cancel button — gets Esc key |
| `.destructiveAction` | top-trailing | top-trailing | sheet's leading edge, cautionary styling | Delete/destroy actions |
| `.navigation` | back area | back area | navigation slot | Custom back/forward items |
| `.topBarLeading` | top-leading | top-leading | n/a | Filters, menus, drawers |
| `.topBarTrailing` | top-trailing | top-trailing | n/a | Secondary actions when not using `.primaryAction` |
| `.topBarPinnedTrailing` (iOS27/visionOS27) | top-trailing, pinned | top-trailing, pinned | n/a | The one critical trailing action that must resist overflow — see Pattern 11 |
| `.bottomBar` | bottom bar | bottom bar | n/a | iOS-style action bars (3+ peer actions) |
| `.principal` | center of nav bar | center | center | Segmented controls; for a custom title prefer `.title` |
| `.title` | inline title area | inline title area | n/a | Custom inline title view — Pattern 14 |
| `.largeTitle` | large title area | large title area | n/a | Custom large-title view, shown only while the title is large — Pattern 14 |
| `.largeSubtitle` | under the large title | under the large title | n/a | A control or rich status under the large title; hidden once inline — Pattern 14 |
| `.subtitle` | inline subtitle | inline subtitle | n/a | Custom inline subtitle view — Pattern 14 |
| `.status` | center of bottom bar | center of bottom bar | center of toolbar | Informational status, not an action (sync indicators, etc.) |
| `.keyboard` | above keyboard | above keyboard | Touch Bar | Input accessory items |
| `.bottomOrnament` | n/a | n/a | n/a (visionOS) | visionOS bottom ornament |

**Deprecated** `.navigationBarLeading` → use `.topBarLeading`. `.navigationBarTrailing` → use `.topBarTrailing`. The new names also compile on watchOS; neither pair is available on macOS, so use a semantic placement there.

---

## Anti-Patterns (DO NOT DO THIS)

### ❌ Standalone view with `.toolbar`

```swift
// Toolbar items will silently disappear
struct DetailView: View {
    var body: some View {
        VStack { Text("Hello") }
            .toolbar {
                ToolbarItem { Button("Save") {} }
            }
    }
}
```

**Why** Toolbar requires a navigation container (NavigationStack, NavigationSplitView, sheet's nav, or NavigationLink destination). Standalone views render the toolbar to nowhere.

**Fix** Either wrap the view in a `NavigationStack` at the call site, or move the `.toolbar` to where the navigation container lives.

### ❌ Conditional `.toolbar` content

```swift
.toolbar {
    if isEditing {
        ToolbarItem { Button("Done") { isEditing = false } }
    } else {
        ToolbarItem { Button("Edit") { isEditing = true } }
    }
}
```

**Why** Conditional toolbar items rebuild the entire toolbar on state change → flicker, animation glitches, dropped first responders.

**Fix** Single stable item with conditional label/action:
```swift
.toolbar {
    ToolbarItem(placement: .primaryAction) {
        Button(isEditing ? "Done" : "Edit") { isEditing.toggle() }
    }
}
```

### ❌ Two primary actions

```swift
.toolbar {
    ToolbarItem(placement: .primaryAction) { Button("Save") {} }
    ToolbarItem(placement: .primaryAction) { Button("Share") {} }  // Wrong
}
```

**Why** Apple HIG mandates one primary action per surface. SwiftUI may collapse the second into overflow on iOS, or lay them out unpredictably.

**Fix** Demote secondary actions to `.secondaryAction`, `.topBarTrailing` (not on macOS), or move to a menu under the primary action.

### ❌ Regular Spacer between separate ToolbarItems

```swift
.toolbar {
    ToolbarItem { LeftButton() }
    Spacer()  // error: … requires that 'Spacer' conform to 'ToolbarContent'
    ToolbarItem { RightButton() }
}
```

**Why** Toolbar content is `ToolbarContent`, not a `View` stack. `Spacer()` is only valid inside a `ToolbarItem` or `ToolbarItemGroup`, whose content is a view.

**Fix** On iOS and macOS use `ToolbarSpacer(.flexible)`. On visionOS, tvOS and watchOS group both items in a `ToolbarItemGroup` (where Spacer works) or use placements to force separation.

### ❌ Forgetting `.toolbar(id:)` for customization

```swift
// User opens "Customize Toolbar..." → empty sheet
.toolbar {
    ToolbarItem(id: "share") { ShareButton() }  // id: ignored without toolbar(id:)
}
```

**Why** `id:` on individual `ToolbarItem`s only takes effect when the parent uses `.toolbar(id:)`. Otherwise customization is disabled entirely.

**Fix** `.toolbar(id: "main") { ToolbarItem(id: "share") { ... } }`.

---

## Code Review Checklist

Before merging toolbar code:

- [ ] All `.toolbar` modifiers are inside (or attached to) a navigation container
- [ ] No deprecated `.navigationBarLeading` / `.navigationBarTrailing` (use `.topBarLeading` / `.topBarTrailing`)
- [ ] Sheet confirm/cancel use `.confirmationAction` / `.cancellationAction` (not topBar placements)
- [ ] At most one `.primaryAction` per surface
- [ ] No conditional `if` inside `.toolbar` — use stable items with conditional label/action
- [ ] If using `Spacer()` between toolbar items, it's inside a `ToolbarItemGroup` (or replaced with `ToolbarSpacer` on iOS and macOS)
- [ ] Customizable toolbars use `.toolbar(id:)` AND every `ToolbarItem` has an `id:`
- [ ] Bottom bar items use `.bottomBar` placement (iOS, tvOS, watchOS — not on macOS)
- [ ] Editor-style three-column layouts use `.toolbarRole(.editor)`
- [ ] Toolbars reviewed against axiom-design (skills/liquid-glass.md) for background-material changes
- [ ] macOS apps set `windowToolbarStyle` on the Scene (see axiom-macos (skills/windows.md))
- [ ] OS27: `ToolbarOverflowMenu` / `.topBarPinnedTrailing` usage gated with `if #available(iOS 27, visionOS 27, *)` (both are iOS/visionOS-only)
- [ ] Subtitles: scroll-surviving status in `navigationSubtitle`, `.largeSubtitle` content leading-aligned, and a fallback for apps that keep `UIDesignRequiresCompatibility` (Pattern 14)

---

## Troubleshooting Quick Reference

| Symptom | Most Likely Cause |
|---|---|
| Toolbar items invisible | Not inside navigation container |
| Customization sheet empty | Missing `.toolbar(id:)` on parent |
| `ToolbarSpacer` not recognized | Building for visionOS, tvOS or watchOS — it is unavailable there; use `ToolbarItemGroup` + Spacer fallback |
| Items flicker on state change | Conditional `if` inside `.toolbar` |
| Bottom bar empty | No items OR `.toolbar(.hidden, for: .bottomBar)` somewhere upstream |
| Toolbar background ignores material | Set on a child View; use `.toolbarBackground(_:for:)` |
| Items reorder unexpectedly on macOS | User customized — use `.customizationBehavior(.disabled)` to lock |
| Item collapses into overflow too eagerly | Default/low visibility priority — raise with `.visibilityPriority(.high)` or `.topBarPinnedTrailing` (OS27, Pattern 11) |
| `navigationSubtitle` doesn't show | App sets `UIDesignRequiresCompatibility` (iOS 26.x, or iOS 27 in a 26-SDK build); or a `.subtitle` item replaces it inline, or a `.largeSubtitle` item replaces it while the title is large (Pattern 14) |
| `.largeSubtitle` content vanishes on scroll | By design — it shows only while the title is large; keep status in `navigationSubtitle` |
| `.largeSubtitle` content is centered | Default — add `.frame(maxWidth: .infinity, alignment: .leading)` |

---

## Resources

**WWDC**: 2020-10146, 2021-10054, 2022-10054, 2024-10148, 2025-219, 2025-284, 2026-269

**Docs**: /swiftui/toolbar(content:), /swiftui/toolbaritem, /swiftui/toolbaritemgroup, /swiftui/toolbarspacer, /swiftui/toolbaritemplacement, /swiftui/toolbaritemplacement/topbarpinnedtrailing, /swiftui/toolbaritemplacement/title, /swiftui/toolbaritemplacement/subtitle, /swiftui/toolbaritemplacement/largetitle, /swiftui/toolbaritemplacement/largesubtitle, /swiftui/view/navigationsubtitle(_:), /swiftui/toolbarrole, /swiftui/customizabletoolbarcontent, /swiftui/toolbaroverflowmenu, /swiftui/toolbaritemvisibilitypriority, /swiftui/view/toolbarminimizationbehavior(_:for:), /swiftui/editbutton, /swiftui/editmode

**Skills**: axiom-swiftui (skills/nav.md), axiom-macos (skills/windows.md), axiom-macos (skills/menus-and-commands.md), axiom-design (skills/liquid-glass.md), axiom-uikit (skills/uikit-modernization.md)
