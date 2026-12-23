
# App Discoverability

## Overview

**Core principle** Feed the system metadata across multiple APIs, let the system decide when to surface your app.

iOS surfaces apps in Spotlight, Siri suggestions, and system experiences based on metadata you provide through App Intents, App Shortcuts, Core Spotlight, and NSUserActivity. The system learns from actual usage and puts frequently-used actions first. No single API is sufficient—comprehensive discoverability requires a multi-API strategy.

**Key insight** Your App Shortcuts start in the order you list them; once people use them, the system moves the most-used ones up. Apple doesn't document hiding an unused one. Provide clear, action-oriented metadata and list your most useful shortcut first.

---

## When to Use This Skill

Use this skill when:
- Making your app appear in Spotlight search results
- Enabling Siri to suggest your app in relevant contexts
- Adding app actions to Action Button (iPhone/Apple Watch Ultra)
- Making app content discoverable system-wide
- Planning discoverability architecture before implementation
- Troubleshooting "why isn't my app being suggested?"

Do NOT use this skill when:
- You need detailed API reference (use app-intents-ref, skills/app-shortcuts-ref.md, skills/core-spotlight-ref.md)
- You're implementing a specific API (use the reference skills)
- You just want to add a single App Intent (use app-intents-ref)

---

## The 6-Step Discoverability Strategy

Work in this order: actions first, then their surfaces, then content, then the screens people return to.

### Step 1: Add App Intents

App Intents power Spotlight search, Siri requests, and Shortcut suggestions. **Without App Intents your app's actions are not suggested** — content can still surface through Core Spotlight and `NSUserActivity`, but there is no verb for the system to offer.

```swift
struct OrderCoffeeIntent: AppIntent {
    static let title: LocalizedStringResource = "Order Coffee"
    static let description = IntentDescription("Orders coffee for pickup")

    @Parameter(title: "Coffee Type")
    var coffeeType: CoffeeType

    @Parameter(title: "Size")
    var size: CoffeeSize

    // ProvidesDialog: an undeclared dialog compiles but isn't exported
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await CoffeeService.shared.order(type: coffeeType, size: size)
        return .result(dialog: "Your \(size) \(coffeeType) is ordered")
    }
}
```

**Why this matters** App Intents are the foundation. Everything else builds on them.

See: **app-intents-ref** for complete API reference

---

### Step 2: Add App Shortcuts with Suggested Phrases

App Shortcuts make your intents **instantly available** after install. No configuration required.

```swift
struct CoffeeAppShortcuts: AppShortcutsProvider {
    @AppShortcutsBuilder
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: OrderCoffeeIntent(),
            phrases: [
                "Order coffee in \(.applicationName)",
                "Get my usual coffee from \(.applicationName)"
            ],
            shortTitle: "Order Coffee",
            systemImageName: "cup.and.saucer.fill"
        )
    }

    static let shortcutTileColor: ShortcutTileColor = .tangerine
}
```

**Why this matters** Without App Shortcuts, users must manually configure shortcuts. With them, your actions appear immediately in Siri, Spotlight and the Shortcuts app, and become assignable to the Action Button and Control Center. One exception: adding any tool intent makes them unavailable to Siri where the Siri AI Developer Preview is active (`skills/app-shortcuts-ref.md`). Apple's guidelines list App Shortcuts as unsupported on macOS and tvOS; on a Mac, Spotlight and Shortcuts show the app intents themselves.

**Critical** Supply `phrases:` with `\(.applicationName)` — the system indexes them semantically and proposes them in Spotlight action suggestions and Siri, and the app name in the phrase is what disambiguates your app from others. There is no separate `suggestedPhrase` API.

See: **app-shortcuts-ref** for phrase patterns and best practices

---

### Step 3: Expose Searchable Content via Core Spotlight

Index content that matters. **The system will surface items that match user queries.**

```swift
import CoreSpotlight
import UniformTypeIdentifiers

func indexOrder(_ order: Order) {
    let attributes = CSSearchableItemAttributeSet(contentType: .item)
    attributes.title = order.coffeeName
    attributes.contentDescription = "Order from \(order.date.formatted())"
    attributes.keywords = ["coffee", "order", order.coffeeName]

    let item = CSSearchableItem(
        uniqueIdentifier: order.id.uuidString,
        domainIdentifier: "orders",
        attributeSet: attributes
    )

    // A named index: Apple says to use default() only for prototyping and testing
    CSSearchableIndex(name: "content").indexSearchableItems([item]) { error in
        if let error = error {
            print("Indexing error: \(error)")
        }
    }
}
```

**Why this matters** Core Spotlight makes your app's content searchable. When users search for "latte" in Spotlight, your app's orders appear.

**Index only what matters** Don't index everything. Focus on user-facing content (orders, documents, notes, etc.).

See: **core-spotlight-ref** for batching, deletion patterns, and best practices

---

### Step 4: Use NSUserActivity for High-Value Screens

Describe important screens with a current activity, and connect it to the entity on screen.

```swift
import AppIntents
import CoreSpotlight
import UIKit

final class OrderViewController: UIViewController {
    func viewOrder(_ order: Order) {
        let activity = NSUserActivity(activityType: "com.coffeeapp.viewOrder")
        activity.title = order.coffeeName
        activity.isEligibleForSearch = true      // leave false if you index OrderEntity in Spotlight
        activity.isEligibleForPrediction = true  // leave false if you donate App Intents
        activity.persistentIdentifier = order.id.uuidString

        // Connect to App Intents — EntityIdentifier, not a raw String
        activity.appEntityIdentifier = EntityIdentifier(for: OrderEntity.self, identifier: order.id)

        // Provide rich metadata
        let attributes = CSSearchableItemAttributeSet(contentType: .item)
        attributes.contentDescription = "Your \(order.coffeeName) order"
        attributes.thumbnailData = order.imageData
        activity.contentAttributeSet = attributes

        // Keep a strong reference: a search-eligible activity must outlive this method
        userActivity = activity
        activity.becomeCurrent()
    }
}
```

**The eligibility flags are for apps without the App Intents equivalent.** Apple says to set `isEligibleForSearch` to `false` when you already index the content as `AppEntity` types, and `isEligibleForPrediction` to `false` when you already donate App Intents. Either way, keep the activity current with `appEntityIdentifier` set. `isEligibleForPrediction` is unavailable on macOS and tvOS.

**Attach it per UI framework** `userActivity` is a `UIResponder` property, so it exists on a view controller and not on a SwiftUI `View`, which uses a modifier that builds the activity itself.

```swift
// UIKit
self.userActivity = activity

// SwiftUI
Text(order.coffeeName)
    .userActivity("com.coffeeapp.viewOrder") { activity in
        activity.title = order.coffeeName
        activity.isEligibleForSearch = true
    }
```

**Why this matters** A search-eligible activity appears in Spotlight results, and a prediction-eligible one can be suggested in places like Spotlight and the Lock Screen.

**Critical** Only mark screens that users would want to return to. Not settings, not onboarding, not error states.

See: **core-spotlight-ref** for eligibility patterns and activity continuation

---

### Step 5: Provide Correct Intent Metadata

Clear descriptions and titles are critical because **the system displays them directly**: the title throughout the system, the description in the Shortcuts app, and the parameter summary in the Shortcuts editor and Spotlight on Mac.

#### ❌ DON'T: Generic or unclear
```swift
static let title: LocalizedStringResource = "Do Thing"
static let description = IntentDescription("Performs action")
```

#### ✅ DO: Specific, action-oriented
```swift
static let title: LocalizedStringResource = "Order Coffee"
static let description = IntentDescription("Orders coffee for pickup")
```

**Parameter summaries must be natural language:**

```swift
static var parameterSummary: some ParameterSummary {
    Summary("Order \(\.$size) \(\.$coffeeType)")
}
// Shortcuts editor and Spotlight on Mac: "Order Large Latte"
```

Name every required parameter that has no default value in the summary, or Spotlight on Mac doesn't show the intent.

**Why this matters** Poor metadata means users won't understand what your intent does, so they won't run it, and usage is what moves a shortcut up.

---

### Step 6: Usage-Based Ordering

**Your declaration order decides how App Shortcuts first appear in Spotlight and the Shortcuts app. Once people use them, the system prioritizes the most-used ones.**

The reordering is automatic. What you control:
1. **Discoverability** — Make it easy to find (Steps 1-5)
2. **Utility** — Make it worth using (design good intents)
3. **Promotion** — Show users available shortcuts (SiriTipView, not on macOS)
4. **Donation** — Donate the matching intent when people act in your app's own UI, which feeds Siri Suggestions (`skills/app-intents.md`, Donations)

```swift
// Promote your shortcuts in-app
SiriTipView(intent: OrderCoffeeIntent(), isVisible: $showTip)
    .siriTipViewStyle(.dark)
```

**Why this matters** Even perfect metadata won't help if users don't know shortcuts exist. Educate users in your app's UI.

See: **app-shortcuts-ref** for SiriTipView and ShortcutsLink patterns

---

## Decision Tree: Which API for Which Use Case

```
┌─ Need to expose app functionality? ────────────────────────────────┐
│                                                                      │
│  ┌─ YES → App Intents (AppIntent protocol)                         │
│  │        └─ Want instant availability without user setup?         │
│  │           └─ YES → App Shortcuts (AppShortcutsProvider)         │
│  │                                                                  │
│  └─ NO → Exposing app CONTENT (not actions)?                       │
│           │                                                         │
│           ├─ User-initiated activity (viewing screen)?             │
│           │  └─ YES → NSUserActivity (isEligibleForSearch only if  │
│           │           you don't index the entity)                  │
│           │                                                         │
│           └─ Indexing all content (documents, orders, notes)?      │
│              └─ YES → Core Spotlight (CSSearchableItem)            │
│                                                                     │
│  ┌─ Already using App Intents?                                     │
│  │  └─ Want automatic Spotlight search for entities?               │
│  │     └─ YES → IndexedEntity protocol                             │
│  │                                                                  │
│  └─ Want to connect screen to App Intent entity?                   │
│     └─ YES → NSUserActivity.appEntityIdentifier                    │
└──────────────────────────────────────────────────────────────────┘
```

### Quick Reference Table

| Use Case | API | Example |
|----------|-----|---------|
| Expose action to Siri/Shortcuts | `AppIntent` | "Order coffee" |
| Make action available instantly | `AppShortcut` | Appear in Spotlight immediately |
| Index all app content | `CSSearchableItem` | All coffee orders searchable |
| Mark current screen important | `NSUserActivity` | User viewing order detail |
| Auto-generate Find actions | `IndexedEntity` with `indexingKey` on its properties, donated to Spotlight | "Find orders where..." |
| Link screen to App Intent | `appEntityIdentifier` | Siri knows which order is on screen |

---

## Quick Implementation Pattern

For minimal viable discoverability:

### 1. Define 1-3 Core App Intents
```swift
// Your app's most valuable actions
struct OrderCoffeeIntent: AppIntent { /* ... */ }
struct ReorderLastIntent: AppIntent { /* ... */ }
struct ViewOrdersIntent: AppIntent { /* ... */ }
```

### 2. Create AppShortcutsProvider
```swift
struct CoffeeAppShortcuts: AppShortcutsProvider {
    @AppShortcutsBuilder
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: OrderCoffeeIntent(),
            phrases: ["Order coffee in \(.applicationName)"],
            shortTitle: "Order",
            systemImageName: "cup.and.saucer.fill"
        )
        // Add 2-3 more shortcuts
    }
}
```

### 3. Index Top-Level Content
```swift
// Index most recent/important content only
func indexRecentOrders() async throws {
    let recentOrders = try await OrderService.shared.recent(limit: 20)
    let items = recentOrders.map { createSearchableItem(from: $0) }
    try await CSSearchableIndex(name: "content").indexSearchableItems(items)
}
```

### 4. Add NSUserActivity to Detail Screens
```swift
// In a UIViewController (a SwiftUI View uses the .userActivity modifier instead)
let activity = NSUserActivity(activityType: "com.app.viewOrder")
activity.title = order.coffeeName
activity.isEligibleForSearch = true  // leave false if you index the entity
activity.becomeCurrent()
self.userActivity = activity
```

### 5. Test in Spotlight and Shortcuts
- Open Shortcuts app → Search for your app → Verify shortcuts appear
- Search Spotlight → Search for your content → Verify results
- Invoke Siri → "Order coffee in [YourApp]" → Verify works

---

## Batch Indexing for Large Content Libraries

When you index a large library, index in batches from background work rather than at launch:

```swift
func indexAllContent() async throws {
    let allItems = try await ContentService.shared.all()
    let batchSize = 100  // tune to your payload sizes
    let index = CSSearchableIndex(name: "content")

    for batch in stride(from: 0, to: allItems.count, by: batchSize) {
        let slice = Array(allItems[batch..<min(batch + batchSize, allItems.count)])
        let searchableItems = slice.map { createSearchableItem(from: $0) }

        // Waits until the index has journaled this batch; on an error, retry it
        try await index.indexSearchableItems(searchableItems)
    }
}
```

**Best practices**:
- Index in batches during background processing, not at launch
- Use `domainIdentifier` to group content for efficient bulk deletion
- Re-index incrementally when content changes (don't re-index everything)
- Use the same named index for adds, updates and deletes; keep `default()` for prototyping and testing
- To resume after a crash, use batch mode and store client state (under 250 bytes) that says where to continue. Batching is unsupported on the index `default()` returns:

```swift
let index = CSSearchableIndex(name: "content")
index.beginBatch()
// indexSearchableItems(_:completionHandler:) calls
index.endBatch(withClientState: Data()) { error in
    if let error { print("Batch end error: \(error)") }
}
```

## Spotlight Debugging

When indexed content doesn't appear in Spotlight:

### Verification Checklist

1. **Check indexing succeeded** — Add completion handler logging to `indexSearchableItems`
2. **Wait for processing** — indexing is asynchronous: the system processes items after `indexSearchableItems` returns, so confirm with a query instead of assuming immediate searchability
3. **Check Settings** — Settings → Search → [Your App] → Show App in Search must be on
4. **Check `contentType`** — Use the type that matches the item, or `.item` for general content

### Common Indexing Mistakes

| Problem | Cause | Fix |
|---------|-------|-----|
| Content not appearing | Missing `title` attribute | Always set `attributeSet.title` |
| Item not found by a likely search term | The term isn't in any attribute | Add it to the `keywords` array |
| Low ranking | Little engagement, or no ranking signal | Set `rankingHint` (0–100, relative to your app's other items); people opening your results raises ranking too |
| Stale results | Not deleting removed items | Call `deleteSearchableItems(withIdentifiers:)` |
| Duplicate results | Unstable unique identifiers | Use persistent IDs (UUID, database primary key) |
| Quota exceeded (`CSIndexError.quotaExceeded`) | Indexing too many items | Limit to user-relevant content (recent, favorited) |

### Testing Spotlight Indexing

```swift
// Search programmatically to verify: titles that start with "My Item", ignoring case
let context = CSSearchQueryContext()
context.fetchAttributes = ["title"]
let query = CSSearchQuery(queryString: "title == 'My Item*'c", queryContext: context)
for try await result in query.results {
    print("Found \(result.item.attributeSet.title ?? "untitled")")
}
```

The wildcard goes inside the quotes and modifiers such as `c` go after them. `fetchLastClientState` doesn't verify indexing: it returns only the state you stored with batch mode.

---

## Anti-Patterns (What NOT to Do)

### ❌ ANTI-PATTERN 1: Implementing just App Intents without App Shortcuts

**Problem** Your intents are still actions in the Shortcuts app, but no ready-made shortcut appears in Spotlight or answers to a Siri phrase until someone builds one.

**Fix** Always create AppShortcutsProvider with suggested phrases.

---

### ❌ ANTI-PATTERN 2: Indexing everything in Core Spotlight

**Problem** The index has a per-app quota (Apple publishes no number), and search works best on content the person cares about or interacts with directly.

```swift
// ❌ BAD: Index all 10,000 orders
let allOrders = try await OrderService.shared.all()
```

**Fix** Index selectively—recent items, favorites, frequently accessed.

```swift
// ✅ GOOD: Index recent orders only
let recentOrders = try await OrderService.shared.recent(limit: 50)
```

---

### ❌ ANTI-PATTERN 3: Generic intent titles and descriptions

**Problem** The system displays these directly. Generic text confuses users.

```swift
// ❌ BAD
static let title: LocalizedStringResource = "Action"
static let description = IntentDescription("Does something")
```

**Fix** Use specific, action-oriented language.

```swift
// ✅ GOOD
static let title: LocalizedStringResource = "Order Coffee"
static let description = IntentDescription("Orders your favorite coffee for pickup")
```

---

### ❌ ANTI-PATTERN 4: Not educating users about shortcuts

**Problem** Perfect implementation means nothing if users don't know it exists.

**Fix** Use `SiriTipView` to promote shortcuts in your app's UI.

```swift
// Show tip after user places order
SiriTipView(intent: ReorderLastIntent(), isVisible: $showTip)
```

---

### ❌ ANTI-PATTERN 5: Marking every screen as eligible for search

**Problem** People get suggestions and search results for screens they'd never look for.

```swift
// ❌ BAD: Settings screen marked for prediction
activity.isEligibleForPrediction = true // Don't predict Settings!
```

**Fix** Only mark screens users would want to return to (content, not chrome).

```swift
// ✅ GOOD: Mark content screens only
if order != nil {
    activity.isEligibleForPrediction = true
}
```

---

### ❌ ANTI-PATTERN 6: Forgetting to connect NSUserActivity to App Intents

**Problem** NSUserActivity and App Intents remain siloed. Lost integration opportunities.

**Fix** Use `appEntityIdentifier` to connect them.

```swift
// ✅ GOOD: Connect activity to App Intent entity
func connect(_ order: Order, to activity: NSUserActivity) {
    activity.appEntityIdentifier = EntityIdentifier(for: OrderEntity.self, identifier: order.id)
}
```

---

## Code Review Checklist

When reviewing discoverability implementation, verify:

**App Intents:**
- [ ] Intents have clear, action-oriented titles
- [ ] Descriptions explain what the intent does
- [ ] Parameter summaries use natural language phrasing
- [ ] `isDiscoverable = true` for public intents

**App Shortcuts:**
- [ ] AppShortcutsProvider is implemented
- [ ] Suggested phrases include `\(.applicationName)`
- [ ] Phrases are short and action-oriented
- [ ] ShortcutTileColor matches app branding
- [ ] Two to five core intents have shortcuts (ten shortcuts is the hard limit)

**Core Spotlight:**
- [ ] Only valuable content is indexed (not everything)
- [ ] Unique identifiers are stable and persistent
- [ ] Domain identifiers group related content
- [ ] Attributes include title, description, keywords
- [ ] Deletion logic exists (when content removed)

**NSUserActivity:**
- [ ] Only high-value screens marked eligible, and only where App Intents donations or indexed entities don't already cover them
- [ ] Something holds a strong reference to the activity
- [ ] `becomeCurrent()` called when screen appears
- [ ] `resignCurrent()` called when screen disappears
- [ ] `appEntityIdentifier` connects to App Intent entities
- [ ] `contentAttributeSet` provides rich metadata

**User Education:**
- [ ] SiriTipView used to promote shortcuts
- [ ] ShortcutsLink available in settings/help
- [ ] Onboarding mentions Siri/Spotlight support

**Testing:**
- [ ] Shortcuts appear in Shortcuts app
- [ ] Siri recognizes suggested phrases
- [ ] Spotlight returns app content
- [ ] Activity continuation works (tap Spotlight result)

---

## Related Skills

- **app-intents-ref** — Complete App Intents API reference
- **app-shortcuts-ref** — App Shortcuts implementation guide
- **core-spotlight-ref** — Core Spotlight and NSUserActivity reference

---

## Resources

**WWDC**: 2022-10170, 2023-10102, 2025-260, 2025-275

**Docs**: /appintents/acceleratingappinteractionswithappintents, /appintents/making-app-entities-available-in-spotlight, /corespotlight

**Skills**: skills/app-intents-ref.md, skills/app-shortcuts-ref.md, skills/core-spotlight-ref.md

---

**Remember** Discoverability isn't one API—it's a strategy. Feed the system metadata across App Intents, App Shortcuts, Core Spotlight, and NSUserActivity. Let iOS decide when to surface your app based on context and user behavior.
