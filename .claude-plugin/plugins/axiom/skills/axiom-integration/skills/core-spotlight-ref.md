
# Core Spotlight & NSUserActivity Reference

## Overview

Comprehensive guide to Core Spotlight framework and NSUserActivity for making app content discoverable in Spotlight search, enabling Siri predictions, and supporting Handoff. Core Spotlight directly indexes app content while NSUserActivity captures user engagement for prediction.

**Key distinction** Core Spotlight = indexing all app content; NSUserActivity = marking current user activity for prediction/handoff.

---

## When to Use This Skill

Use this skill when:
- Indexing app content (documents, notes, orders, messages) for Spotlight
- Giving a `LanguageModelSession` grounded search over your app's index (`SpotlightSearchTool`)
- Using NSUserActivity for Handoff or Siri predictions
- Choosing between CSSearchableItem, IndexedEntity, and NSUserActivity
- Implementing activity continuation from Spotlight results
- Batch indexing for performance
- Deleting indexed content
- Debugging Spotlight search not finding app content
- Integrating NSUserActivity with App Intents (appEntityIdentifier)

Do NOT use this skill for:
- App Shortcuts implementation (use app-shortcuts-ref)
- App Intents basics (use app-intents-ref)
- Overall discoverability strategy (use app-discoverability)

---

## Related Skills

- **app-intents-ref** — App Intents framework including IndexedEntity
- **app-discoverability** — Strategic guide for making apps discoverable
- **app-shortcuts-ref** — App Shortcuts for instant availability

---

## When to Use Each API

| Use Case | Approach | Example |
|----------|----------|---------|
| User viewing specific screen | `NSUserActivity` | User opened order details |
| Index all app content | `CSSearchableItem` | All 500 orders searchable |
| App Intents entity search | `IndexedEntity` | "Find orders where..." |
| Handoff between devices | `NSUserActivity` | Continue editing note on Mac |
| Background content indexing | `CSSearchableItem` batch | Index documents on launch |

**Apple guidance** Use NSUserActivity for user-initiated activities (screens currently visible), not as a general indexing mechanism. For comprehensive content indexing, use Core Spotlight's CSSearchableItem.

---

## Core Spotlight (CSSearchableItem)

The index stays on device and private to the device owner: never sent to Apple, never synced to the person's other devices — index on each device. Your app owns indexing and upkeep, either while running or from an index extension (`CSIndexExtensionRequestHandler`) the system calls on demand.

**Create a named index.** `CSSearchableIndex.default()` doesn't protect data or support batch updates, so Apple limits it to prototyping and testing. In production use `CSSearchableIndex(name:)` or `CSSearchableIndex(name:protectionClass:)`, with the same name wherever you add, update or delete an item.

**macOS: Spotlight File Import extensions (`CSImportExtension`) do nothing**, though the SDK declares the class on macOS and it compiles. To expose custom file types to Spotlight on macOS, write a Spotlight importer plugin (`.mdimporter`).

### Creating Searchable Items

```swift
import CoreSpotlight
import UniformTypeIdentifiers

func indexOrder(_ order: Order) {
    // 1. Create attribute set with metadata
    let attributes = CSSearchableItemAttributeSet(contentType: .item)
    attributes.title = order.coffeeName
    attributes.contentDescription = "Ordered on \(order.date.formatted())"
    attributes.keywords = ["coffee", "order", order.coffeeName.lowercased()]
    attributes.thumbnailData = order.imageData

    // Optional: Add location
    attributes.latitude = NSNumber(value: order.location.coordinate.latitude)
    attributes.longitude = NSNumber(value: order.location.coordinate.longitude)

    // Optional: Add rating
    attributes.rating = NSNumber(value: order.rating)

    // 2. Create searchable item
    let item = CSSearchableItem(
        uniqueIdentifier: order.id.uuidString,        // Stable ID
        domainIdentifier: "orders",                   // Grouping
        attributeSet: attributes
    )

    // Optional: Set expiration
    item.expirationDate = Date().addingTimeInterval(60 * 60 * 24 * 365)  // 1 year

    // 3. Index the item
    CSSearchableIndex(name: "MainAppIndex").indexSearchableItems([item]) { error in
        if let error = error {
            print("Indexing error: \(error.localizedDescription)")
        }
    }
}
```

---

### Key Properties

#### uniqueIdentifier
**Purpose** Stable, persistent ID unique to this item within your app.

```swift
uniqueIdentifier: order.id.uuidString
```

**Requirements:**
- Must be stable (same item = same identifier)
- Used for updates and deletion
- Scoped to your app

---

#### domainIdentifier
**Purpose** Groups related items for bulk operations.

```swift
domainIdentifier: "orders"
```

**Use cases:**
- Delete all items in a domain
- Organize by type (orders, documents, messages)
- Batch operations

**Pattern:**
```swift
// Index with domains
item1.domainIdentifier = "orders"
item2.domainIdentifier = "documents"

// Delete entire domain
CSSearchableIndex(name: "MainAppIndex").deleteSearchableItems(
    withDomainIdentifiers: ["orders"]
) { error in }
```

---

### CSSearchableItemAttributeSet

Metadata describing the searchable content.

```swift
let attributes = CSSearchableItemAttributeSet(contentType: .item)

// What the result shows (nothing here is enforced, but always set a title)
attributes.title = "Order #1234"
attributes.displayName = "Coffee Order"

// Highly recommended
attributes.contentDescription = "Medium latte with oat milk"
attributes.keywords = ["coffee", "latte", "order"]
attributes.thumbnailData = imageData

// Optional but valuable
attributes.contentCreationDate = Date()
attributes.contentModificationDate = Date()
attributes.rating = NSNumber(value: 5)
attributes.comment = "My favorite order"
```

#### Common Attributes

| Attribute | Purpose | Example |
|-----------|---------|---------|
| `title` | Primary title | "Coffee Order #1234" |
| `displayName` | User-visible name | "Morning Latte" |
| `contentDescription` | Description text | "Medium latte with oat milk" |
| `keywords` | Search terms | ["coffee", "latte"] |
| `thumbnailData` | Preview image | JPEG/PNG data |
| `contentCreationDate` | When created | Date() |
| `contentModificationDate` | Last modified | Date() |
| `rating` | Star rating | NSNumber(value: 5) |
| `latitude` / `longitude` | Location | NSNumber(value: 37.7749) |

#### Document-Specific Attributes

```swift
// For document types
// contentType on the attribute set is the UTI string (only the initializer takes a UTType)
attributes.contentType = UTType.pdf.identifier
attributes.creator = "John Doe"
attributes.pageCount = 10
attributes.fileSize = 1024000
attributes.path = "/path/to/document.pdf"
```

#### Message-Specific Attributes

```swift
// For messages
attributes.recipientEmailAddresses = ["jane@example.com"]
attributes.recipientNames = ["Jane Doe"]
attributes.authorNames = ["John Doe"]
attributes.subject = "Meeting notes"
```

---

### Batch Indexing for Performance

#### ❌ DON'T: Index items one at a time
```swift
// Bad: 100 index operations
for order in orders {
    CSSearchableIndex(name: "MainAppIndex").indexSearchableItems([order.asSearchableItem()]) { _ in }
}
```

#### ✅ DO: Batch index operations
```swift
// Good: 1 index operation
let items = orders.map { $0.asSearchableItem() }
let count = items.count

CSSearchableIndex(name: "MainAppIndex").indexSearchableItems(items) { error in
    if let error = error {
        print("Batch indexing error: \(error)")
    } else {
        print("Indexed \(count) items")
    }
}
```

---

### Deletion Patterns

#### Delete by Identifier
```swift
let identifiers = ["order-1", "order-2", "order-3"]

CSSearchableIndex(name: "MainAppIndex").deleteSearchableItems(
    withIdentifiers: identifiers
) { error in
    if let error = error {
        print("Deletion error: \(error)")
    }
}
```

#### Delete by Domain
```swift
// Delete all items in "orders" domain
CSSearchableIndex(name: "MainAppIndex").deleteSearchableItems(
    withDomainIdentifiers: ["orders"]
) { error in }
```

#### Delete All
```swift
// Nuclear option: delete everything
CSSearchableIndex(name: "MainAppIndex").deleteAllSearchableItems { error in
    if let error = error {
        print("Failed to delete all: \(error)")
    }
}
```

**When to delete:**
- User deletes content
- Content expires
- User logs out
- App reset/reinstall

---

### App Entity Integration (App Intents)

#### Create from App Entity
```swift
import AppIntents

struct OrderEntity: AppEntity, IndexedEntity {
    var id: UUID

    @Property(title: "Coffee", indexingKey: \.title)
    var coffeeName: String

    @Property(title: "Date", indexingKey: \.contentCreationDate)
    var orderDate: Date

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Order"
    static let defaultQuery = OrderEntityQuery()

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(coffeeName)", subtitle: "Order from \(orderDate.formatted())")
    }

    // @Property wraps these in EntityProperty, so the synthesized memberwise
    // initializer takes wrapper values — declare an explicit init for plain values
    init(id: UUID, coffeeName: String, orderDate: Date) {
        self.id = id
        self.coffeeName = coffeeName
        self.orderDate = orderDate
    }
}

struct OrderEntityQuery: EntityQuery {
    func entities(for identifiers: [UUID]) async throws -> [OrderEntity] {
        // orderStore.entities(for:): your app's persistence lookup
        []
    }
}

// Create searchable item from entity
let order = OrderEntity(id: UUID(), coffeeName: "Latte", orderDate: Date())
let item = CSSearchableItem(appEntity: order)
CSSearchableIndex(name: "MainAppIndex").indexSearchableItems([item])
```

**Note** `IndexedEntity` supplies no `defaultQuery` — declare one, as above. If you donate entities with `indexAppEntities(_:priority:)`, adopt `IndexedEntityQuery` (`OS27`, not watchOS/tvOS) to answer the system's reindex requests for them. Requests for other items go to your `CSSearchableIndexDelegate`.

#### Associate Entity with Existing Item
```swift
let attributes = CSSearchableItemAttributeSet(contentType: .item)
attributes.title = "Order #1234"

let item = CSSearchableItem(
    uniqueIdentifier: "order-1234",
    domainIdentifier: "orders",
    attributeSet: attributes
)

// Associate with App Intent entity
item.associateAppEntity(orderEntity)
```

**Benefits:**
- Automatic "Find" actions in Shortcuts, for an `IndexedEntity` whose properties declare an `indexingKey` or `customIndexingKey`
- Spotlight search returns entities directly
- App Intents integration

---

### Semantic Search Attributes — SearchableItemAttribute OS27

Spotlight's semantic search predates 27. The 27 cycle adds `SpotlightSearchTool` (next section), which lets a **language model** search the index. Its search sources carry `fetchAttributes: [SearchableItemAttribute]` naming which fields the system retrieves from matching items and hands to the model as context.

`SearchableItemAttribute` is a `RawRepresentable` typed key (iOS / iPadOS / macOS / visionOS, not tvOS / watchOS) that mirrors the `CSSearchableItemAttributeSet` fields you already index — `.title`, `.displayName`, `.alternateNames`, `.keywords`, `.contentDescription`, `.textContent`, `.contentType`, `.thumbnailURL`, plus container, document (`.pageCount`, `.fileSize`), and ranking (`.rankingHint`) attributes.

**Index rich, accurate attributes first** (the `CSSearchableItemAttributeSet` patterns above) — semantic search is only as good as the indexed metadata it reads. See WWDC 2026-246.

---

## SpotlightSearchTool — LLM Search OS27

`SpotlightSearchTool` adopts the Foundation Models `Tool` protocol so a `LanguageModelSession` can directly search your app's Core Spotlight index for grounded, contextual response generation. Available on iOS, iPadOS, macOS, and visionOS (not tvOS / watchOS). It lives in the **cross-import overlay** — import both frameworks and the types appear:

```swift
import CoreSpotlight
import FoundationModels

// Searches your app's Core Spotlight index. The default guide (.complete) is too
// large for the on-device model's context, so give that model a focused one.
let tool = SpotlightSearchTool(
    configuration: .init(sources: [.coreSpotlight], guide: .init(level: .focused(.items)))
)

let session = LanguageModelSession(
    tools: [tool],
    instructions: "Answer questions about the user's hikes."
)
let response = try await session.respond(to: "What hikes have I gone on?")
```

**Prerequisite**: your app already donates searchable items to Core Spotlight (or indexed entities for Apple Intelligence). The model generates a query, Spotlight executes it and returns a description of the result set, and the model reasons over that output for its final response. For a given response the model may call the tool more than once.

### Configuration and Sources

```swift
// Search file paths in your app's sandbox instead of the item index
let fileTool = SpotlightSearchTool(
    configuration: .init(sources: [.files])
)
```

`SpotlightSearchTool.Configuration` carries `sources: [SearchSource]`, `guide: Guide?`, `contactResolver: (any ContactResolver)?`, `customStages: [any CustomStage]`, and `maximumResponseSize: Int?` (UTF-8 characters of tool output per call; `nil` picks a default from the guide). `SearchSource` factories: `.coreSpotlight` / `.coreSpotlight(CoreSpotlightSource)` and `.files` / `.files(FileSource)`. `CoreSpotlightSource` takes a `searchableIndexDelegate` and `fetchAttributes: [SearchableItemAttribute]`; `FileSource` adds `scopes: [URL]` (empty searches all indexed volumes). Both carry `maximumResultCount: Int?`. The default configuration is `.init(sources: [.coreSpotlight])`.

### Recovering Full Items via the Index Delegate

Some indexed metadata (text content, HTML) is stored in a compact representation that's searchable but not recoverable in model-readable form. The tool recovers complete items through `CSSearchableIndexDelegate`'s `searchableItems(forIdentifiers:)` (the async import of the delegate method — not new in 27). This is also the right hook to attach extra attributes the model should reason about but that you don't donate for search:

```swift
class IndexDelegate: NSObject, CSSearchableIndexDelegate {
    func searchableItems(forIdentifiers identifiers: [String]) async -> [CSSearchableItem] {
        // store / makeSearchableItem(from:): your app's persistence and item mapping
        let entries = await store.fetchEntries(ids: identifiers)
        return entries.map { makeSearchableItem(from: $0) }
    }
    // ... existing reindex methods
}
```

### Streaming Results for UI

Session responses give you a concise description over the result set (assistant-style UI). For list-style display, read results from the tool itself — `searchResults` is an async sequence of `SearchReply` batches:

```swift
var currentToken: SpotlightSearchTool.SearchReply.QueryToken?

for await reply in tool.searchResults {
    if reply.queryToken != currentToken {
        // New query — start a new display section
        currentToken = reply.queryToken
    }
    switch reply.content {
    case .items(let searchItems):
        display(searchItems)
    default:
        break
    }
}
```

`SearchReply` carries `content`, an optional LLM-generated `label` describing the content, `queryToken` / `stageToken` (Hashable tokens — use `queryToken` to detect when the model issued a new query and the UI should refresh), and `status` (`.partial` / `.complete`). `Content` cases: `.items([SearchableItem])`, `.groupedItems([SearchableItemAttribute: [SearchableItem]])`, `.scoredItems([ScoredSearchableItem])`, `.count(SearchCount)`, `.table(SearchResultsTable)`, `.statistic(SearchStatistic)`, `.text(SearchTextResult)`.

### Guidance Profiles

The tool exposes its entire search-capability guidance to the model by default, which exceeds the on-device model's context. Keep `.complete` for larger models and scope it for the on-device one:

```swift
let profile = SpotlightSearchTool.GuidanceProfile(
    textMatch: true,
    dates: true,
    people: false,
    attributes: [.title, .completionDate]
)
let tool = SpotlightSearchTool(
    configuration: .init(guide: .init(level: .dynamic(profile)))
)

// The on-device model needs focused guidance
let focusedTool = SpotlightSearchTool(
    configuration: .init(guide: .init(level: .focused(.items)))
)
```

`Guide(level:format:)` — `GuidanceLevel` is `.complete` (default), `.focused(ContentDomain)`, or `.dynamic(GuidanceProfile)`; `FormatLevel` is `.structured` (default) or `.compact`. `GuidanceProfile` fields: `textMatch` / `similarityMatch` / `numericMatch` / `dates` / `people` / `contentType` (all `Bool?`) plus an exact `attributes` whitelist. `ContentDomain` values: `.audio`, `.calendar`, `.communications`, `.documents`, `.items`, `.visualMedia` — each with a configurable variant taking per-field attribute lists.

### Reference Resolution (ContactResolver)

For prompts that reference the user ("hikes I went on with my partner"), provide identity metadata the tool can match against the index:

```swift
struct MyContactResolver: ContactResolver {
    func userIdentity() -> ResolvedContact {
        var contact = ResolvedContact(displayName: "Jane Doe")
        contact.emailAddresses = ["jane@example.com"]
        contact.names = ["Jane", "JD"]
        return contact
    }
}
```

`ResolvedContact` fields: `displayName`, `names`, `nameComponents: [PersonNameComponents]`, `emailAddresses`, `phoneNumbers`. Wire it through the configuration — `SpotlightSearchTool(configuration: .init(contactResolver: MyContactResolver()))` (the tool's `configuration` is a `let`; there is no settable property on the tool).

### Custom Pipeline Stages

For complex requests (counts, tables, averages over large result sets), the model can request a **pipeline search** — index queries plus computation stages — instead of tallying results in context. Apps register their own stages. `CustomStage` is `Generable`, so the model generates a stage instance on demand, with `@Guide` properties informing generation:

```swift
@Generable
struct HappinessStage: CustomStage {
    static let name = "happiness"
    static let description = "Scores hikes by how happy the author was"
    static let inputTypes: [SearchPipelineDataType] = [.items]
    static let outputType: SearchPipelineDataType = .scoredItems

    @Guide(description: "Minimum happiness score (0.0-1.0) to include in results")
    var threshold: Double?

    func execute(items: [SearchableItem]) async throws -> SearchPipelineData {
        // score(for:): your sentiment/rating logic
        let scored = items.compactMap { item -> ScoredSearchableItem? in
            let value = score(for: item.item)
            if let threshold, value < threshold { return nil }
            return ScoredSearchableItem(item: item, score: value)
        }
        return SearchPipelineData(payload: .scoredItems(scored))
    }
}

let tool = SpotlightSearchTool(
    configuration: .init(customStages: [HappinessStage()])
)
```

The protocol declares **typed `execute` overloads** — `execute(items:)`, `execute(scoredItems:)`, `execute(groupedItems:)`, `execute(count:)`, `execute(table:)`, `execute(statistic:value:)`, `execute(text:)` — implement the ones matching your declared `inputTypes` (the session's slideware shows a single `execute(on:)` that does not exist in the SDK). `SearchPipelineData.Payload` mirrors the reply content cases; stage outputs can flow back to your UI as `searchResults` replies with LLM-generated labels.

### Evaluating Responses

The new Evaluations framework (`import Evaluations`) builds end-to-end suites for tool-calling quality — datasets adopting `ModelSampleProtocol`, `TrajectoryExpectation`/`ToolExpectation` for expected tool calls, sample-generation APIs to expand seed data, and Swift Testing runs asserting metrics like result coverage. That framework (plus the Model Provider APIs for choosing models beyond `SystemLanguageModel`) is `axiom-ai` territory — see `axiom-ai` for Foundation Models sessions, tools, and evaluation.

---

## Protection Classes OS27

Spotlight indexes gain explicit data-protection visibility in 27 (iOS / iPadOS / macOS / visionOS):

- `CSSearchableIndex.protectionClass: FileProtectionType` (read-only; ObjC `NSFileProtectionType`) — the protection class the index was created with
- `CSSearchableIndexDescription` — a new `NSObject` describing an index, carrying an optional `protectionClass`
- `CSSearchableIndexDelegate` gains the async `searchableItems(forIdentifiers:protectionClass:)` (ObjC `searchableItemsForIdentifiers:protectionClass:searchableItemsHandler:`) — the existing 18.4 variant documents itself as fetching with the *default* protection class

---


## NSUserActivity

### Overview

NSUserActivity captures user engagement for:
- **Handoff** — Continue activity on another device
- **Spotlight search** — Index currently viewed content
- **Siri predictions** — Suggest returning to this screen
- **Quick Note** — Link notes to app content

---

### Eligibility Properties

```swift
let activity = NSUserActivity(activityType: "com.app.viewOrder")

// Enable Spotlight search
activity.isEligibleForSearch = true

// Enable Siri predictions
activity.isEligibleForPrediction = true

// Enable Handoff to other devices
activity.isEligibleForHandoff = true

// Contribute URL to global search (public content only)
activity.isEligibleForPublicIndexing = false
```

**The search and prediction flags are for apps without the App Intents equivalent.** Apple says to set `isEligibleForSearch` to `false` when you already index the content as `AppEntity` types, and `isEligibleForPrediction` to `false` when you already donate App Intents. `isEligibleForPrediction` is unavailable on macOS and tvOS.

**Privacy note** Only set `isEligibleForPublicIndexing = true` for publicly accessible content (e.g., blog posts with public URLs).

---

### Basic Pattern

```swift
func viewOrder(_ order: Order) {
    // 1. Create activity
    let activity = NSUserActivity(activityType: "com.coffeeapp.viewOrder")
    activity.title = order.coffeeName

    // 2. Set eligibility
    activity.isEligibleForSearch = true
    activity.isEligibleForPrediction = true

    // 3. Provide identifier for updates/deletion
    activity.persistentIdentifier = order.id.uuidString

    // 4. Provide rich metadata
    let attributes = CSSearchableItemAttributeSet(contentType: .item)
    attributes.title = order.coffeeName
    attributes.contentDescription = "Your \(order.coffeeName) order"
    attributes.thumbnailData = order.imageData
    activity.contentAttributeSet = attributes

    // 5. Mark as current
    activity.becomeCurrent()

    // 6. Store reference (important!)
    self.userActivity = activity
}
```

**Critical** Maintain strong reference to activity. It won't appear in search without one.

---

### becomeCurrent() and resignCurrent()

```swift
// UIKit pattern
class OrderDetailViewController: UIViewController {
    var currentActivity: NSUserActivity?

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)

        let activity = NSUserActivity(activityType: "com.app.viewOrder")
        activity.title = order.coffeeName
        activity.isEligibleForSearch = true
        activity.becomeCurrent()  // Mark as active

        self.currentActivity = activity
        self.userActivity = activity  // UIKit integration
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        currentActivity?.resignCurrent()  // Mark as inactive
    }
}
```

```swift
// SwiftUI pattern — use the .userActivity modifier; View has no userActivity
// property to assign, and SwiftUI manages currency for you
struct OrderDetailView: View {
    let order: Order

    var body: some View {
        VStack {
            Text(order.coffeeName)
        }
        .userActivity("com.app.viewOrder") { activity in
            activity.title = order.coffeeName
            activity.isEligibleForSearch = true
        }
    }
}
```

---

### App Intents Integration (appEntityIdentifier)

Connect NSUserActivity to App Intent entities.

```swift
func viewOrder(_ order: Order) {
    let activity = NSUserActivity(activityType: "com.app.viewOrder")
    activity.title = order.coffeeName
    activity.isEligibleForSearch = true      // leave false if you index OrderEntity in Spotlight
    activity.isEligibleForPrediction = true  // leave false if you donate App Intents

    // Connect to App Intent entity (EntityIdentifier comes from AppIntents;
    // OrderEntity is your AppEntity type — a raw String does not compile)
    activity.appEntityIdentifier = EntityIdentifier(for: OrderEntity.self, identifier: order.id)

    // Now Spotlight can surface this as an entity suggestion
    activity.becomeCurrent()
    self.userActivity = activity
}
```

**Benefits:**
- Siri suggests this order in relevant contexts
- App Intents can reference this activity
- Shortcuts integration

---

### On-Screen Content Tagging

**Pattern from WWDC** Tag currently visible content for Spotlight parameter suggestions.

```swift
func showEvent(_ event: Event) {
    let activity = NSUserActivity(activityType: "com.app.viewEvent")
    activity.persistentIdentifier = event.id.uuidString

    // Spotlight suggests this event for intent parameters
    activity.appEntityIdentifier = EntityIdentifier(for: EventEntity.self, identifier: event.id)

    activity.becomeCurrent()
    userActivity = activity
}
```

**Result** When users invoke intents requiring an event parameter, Spotlight suggests the currently visible event.

---

### Quick Note Integration (macOS/iOS)

For Quick Note linking, activities must:
1. Be the app's **current activity** (via `becomeCurrent()`)
2. Have a clear, concise `title` (nouns, not verbs)
3. Provide stable, consistent identifiers
4. Support navigation to linked content indefinitely
5. Gracefully handle missing content

```swift
let activity = NSUserActivity(activityType: "com.app.viewNote")
activity.title = note.title  // ✅ "Project Ideas" not ❌ "View Note"
activity.persistentIdentifier = note.id.uuidString
activity.targetContentIdentifier = note.id.uuidString
activity.becomeCurrent()
```

---

### Activity Continuation (Handling Spotlight Taps)

When users tap Spotlight results, handle continuation:

#### UIKit
```swift
// SceneDelegate — the app is already running
func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    guard userActivity.activityType == "com.app.viewOrder" else { return }

    // Extract identifier
    if let identifier = userActivity.persistentIdentifier,
       let orderID = UUID(uuidString: identifier) {
        // Navigate to order
        navigateToOrder(orderID)
    }
}

// SceneDelegate — the tap launched the app
func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
) {
    for userActivity in connectionOptions.userActivities {
        self.scene(scene, continue: userActivity)
    }
}
```

`application(_:continue:restorationHandler:)` on the app delegate is deprecated in 26 in favor of these.

#### SwiftUI
```swift
@main
struct CoffeeApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
                .onContinueUserActivity("com.app.viewOrder") { userActivity in
                    if let identifier = userActivity.persistentIdentifier,
                       let orderID = UUID(uuidString: identifier) {
                        // Navigate to order
                        navigateToOrder(orderID)
                    }
                }
        }
    }
}
```

#### Searchable Item Continuation
```swift
// When continuing from CSSearchableItem
func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    if userActivity.activityType == CSSearchableItemActionType {
        // Get identifier from Core Spotlight item
        if let identifier = userActivity.userInfo?[CSSearchableItemActivityIdentifier] as? String {
            // Navigate based on identifier
            navigateToItem(identifier)
        }
    }
}
```

---

### Deletion APIs

#### Delete All Saved Activities
```swift
NSUserActivity.deleteAllSavedUserActivities { }
```

#### Delete Specific Activities
```swift
let identifiers = ["order-1", "order-2"]

NSUserActivity.deleteSavedUserActivities(
    withPersistentIdentifiers: identifiers
) { }
```

**When to delete:**
- User deletes content
- User logs out
- Content no longer accessible

---

## NSUserActivity vs CSSearchableItem

| Aspect | NSUserActivity | CSSearchableItem |
|--------|---------------|------------------|
| **Purpose** | Current user activity | Indexing all content |
| **When to use** | User viewing a screen | Background content indexing |
| **Scope** | One item at a time | Batch operations |
| **Handoff** | Supported | Not supported |
| **Prediction** | Supported | Not supported |
| **Search** | Limited | Full Spotlight integration |
| **Example** | User viewing order detail | Index all 500 orders |

**Recommended** Use both:
- NSUserActivity for screens currently visible
- CSSearchableItem for comprehensive content indexing

---

## Testing & Debugging

### Verify Indexed Items

#### Using Spotlight
1. Open Spotlight (swipe down on Home Screen)
2. Search for indexed content keywords
3. Verify your app's results appear
4. Tap result → Verify navigation works

#### Using a Query
```swift
// Queries your app's own index, so it separates "not indexed" from "not shown in Spotlight"
let context = CSSearchQueryContext()
context.fetchAttributes = ["title"]

let query = CSSearchQuery(queryString: "title == \"*latte*\"cd", queryContext: context)
for try await result in query.results {
    print("Indexed: \(result.item.uniqueIdentifier)")
}
```

---

### Common Issues

#### Items not appearing in Spotlight
- Indexing is asynchronous — the completion handler fires once the data is journaled, so check its error rather than waiting out a fixed delay
- For results that come from an `NSUserActivity`, verify `isEligibleForSearch = true`
- Check Settings → Search → [App] → Show Content in Search (indexed items) and Show App in Search
- Restart device
- Check console for indexing errors

#### Activity not triggering Handoff
- Verify `isEligibleForHandoff = true`
- Ensure both devices signed into same iCloud account
- Check Bluetooth and Wi-Fi enabled on both devices
- Verify activityType is reverse DNS (com.company.app.action)

#### Continuation not working
- Verify `scene(_:continue:)` is implemented, and `scene(_:willConnectTo:options:)` handles `connectionOptions.userActivities` for a cold launch
- Check activityType matches exactly, and is listed under `NSUserActivityTypes` in Info.plist
- Ensure persistentIdentifier is set
- Test with debugger to verify method is called

---

## Best Practices

### 1. Selective Indexing

#### ❌ DON'T: Index everything
```swift
// Bad: Index all 10,000 items
let allItems = try await ItemService.shared.all()
```

#### ✅ DO: Index selectively
```swift
// Good: Index recent/important items
let recentItems = try await ItemService.shared.recent(limit: 100)
let favoriteItems = try await ItemService.shared.favorites()
```

**Why** Performance, quota limits, user experience.

---

### 2. Use Domain Identifiers

#### ❌ DON'T: Rely only on unique identifiers
```swift
// Hard to delete all orders
CSSearchableIndex(name: "MainAppIndex").deleteSearchableItems(withIdentifiers: allOrderIDs)
```

#### ✅ DO: Group with domains
```swift
// Easy to delete all orders
CSSearchableIndex(name: "MainAppIndex").deleteSearchableItems(withDomainIdentifiers: ["orders"])
```

---

### 3. Set Expiration Dates

**Default** An item with no explicit `expirationDate` expires **one month** after indexing.

#### ❌ DON'T: Leave long-lived content on the one-month default
```swift
// Bad: no expirationDate — the item silently drops out of search after a month
let item = CSSearchableItem(/* ... */)
```

#### ✅ DO: Set an expiration that matches the content's lifetime
```swift
// Good: Expire after 1 year
item.expirationDate = Date().addingTimeInterval(60 * 60 * 24 * 365)
```

---

### 4. Provide Rich Metadata

#### ❌ DON'T: Minimal metadata
```swift
attributes.title = "Item"
```

#### ✅ DO: Rich, searchable metadata
```swift
attributes.title = "Medium Latte Order"
attributes.contentDescription = "Ordered on December 12, 2025"
attributes.keywords = ["coffee", "latte", "order", "medium"]
attributes.thumbnailData = imageData
```

---

### 5. Handle Missing Content Gracefully

```swift
func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    guard let identifier = userActivity.persistentIdentifier else { return }

    // The delegate method is synchronous — hop into a Task for async loading
    Task { @MainActor in
        if let item = try? await ItemService.shared.fetch(id: identifier) {
            navigate(to: item)
        } else {
            // Content deleted or unavailable
            showAlert("This content is no longer available")

            // Delete activity from search
            NSUserActivity.deleteSavedUserActivities(
                withPersistentIdentifiers: [identifier]
            ) { }
        }
    }
}
```

---

## Complete Example

### Comprehensive Integration

```swift
import AppIntents
import CoreSpotlight
import SwiftUI
import UIKit
import UniformTypeIdentifiers

final class OrderManager: Sendable {

    static let shared = OrderManager()

    private var index: CSSearchableIndex { CSSearchableIndex(name: "MainAppIndex") }

    // MARK: - Core Spotlight Indexing

    func indexOrder(_ order: Order) {
        let attributes = CSSearchableItemAttributeSet(contentType: .item)
        attributes.title = order.coffeeName
        attributes.contentDescription = "Order from \(order.date.formatted())"
        attributes.keywords = ["coffee", "order", order.coffeeName.lowercased()]
        attributes.thumbnailData = order.thumbnailImageData
        attributes.contentCreationDate = order.date
        attributes.rating = NSNumber(value: order.rating)

        let item = CSSearchableItem(
            uniqueIdentifier: order.id.uuidString,
            domainIdentifier: "orders",
            attributeSet: attributes
        )

        item.expirationDate = Date().addingTimeInterval(60 * 60 * 24 * 365)

        index.indexSearchableItems([item]) { error in
            if let error = error {
                print("Indexing error: \(error)")
            }
        }
    }

    func deleteOrder(_ orderID: UUID) {
        // Delete from Core Spotlight
        index.deleteSearchableItems(
            withIdentifiers: [orderID.uuidString]
        )

        // Delete NSUserActivity
        NSUserActivity.deleteSavedUserActivities(
            withPersistentIdentifiers: [orderID.uuidString]
        ) { }
    }

    func deleteAllOrders() {
        index.deleteSearchableItems(
            withDomainIdentifiers: ["orders"]
        )
    }

    // MARK: - NSUserActivity for Current Screen

    func createActivityForOrder(_ order: Order) -> NSUserActivity {
        let activity = NSUserActivity(activityType: "com.coffeeapp.viewOrder")
        activity.title = order.coffeeName
        activity.isEligibleForSearch = true      // leave false if you index OrderEntity in Spotlight
        activity.isEligibleForPrediction = true  // leave false if you donate App Intents
        activity.persistentIdentifier = order.id.uuidString

        // Connect to App Intents
        activity.appEntityIdentifier = EntityIdentifier(for: OrderEntity.self, identifier: order.id)

        // Rich metadata
        let attributes = CSSearchableItemAttributeSet(contentType: .item)
        attributes.title = order.coffeeName
        attributes.contentDescription = "Your \(order.coffeeName) order"
        attributes.thumbnailData = order.thumbnailImageData
        activity.contentAttributeSet = attributes

        return activity
    }
}

// UIKit view controller
class OrderDetailViewController: UIViewController {
    var order: Order!
    var currentActivity: NSUserActivity?

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)

        currentActivity = OrderManager.shared.createActivityForOrder(order)
        currentActivity?.becomeCurrent()
        self.userActivity = currentActivity
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        currentActivity?.resignCurrent()
    }
}

// SwiftUI view
struct OrderDetailView: View {
    let order: Order

    var body: some View {
        VStack {
            Text(order.coffeeName)
                .font(.largeTitle)

            Text("Ordered on \(order.date.formatted())")
                .foregroundStyle(.secondary)
        }
        .userActivity("com.coffeeapp.viewOrder") { activity in
            activity.title = order.coffeeName
            activity.isEligibleForSearch = true      // leave false if you index OrderEntity in Spotlight
            activity.isEligibleForPrediction = true  // leave false if you donate App Intents
            activity.persistentIdentifier = order.id.uuidString
            activity.appEntityIdentifier = EntityIdentifier(for: OrderEntity.self, identifier: order.id)

            let attributes = CSSearchableItemAttributeSet(contentType: .item)
            attributes.title = order.coffeeName
            attributes.contentDescription = "Your \(order.coffeeName) order"
            activity.contentAttributeSet = attributes
        }
    }
}
```

---

## Resources

**WWDC**: 2025-260, 2015-709, 2026-246

**Docs**: /corespotlight, /corespotlight/cssearchableitem, /corespotlight/searchableitemattribute, /corespotlight/spotlightsearchtool, /foundation/nsuseractivity

**Skills**: skills/app-intents-ref.md, skills/app-discoverability.md, skills/app-shortcuts-ref.md, axiom-ai (Foundation Models, Evaluations)

---

**Remember** Core Spotlight indexes all your app's content; NSUserActivity marks what the user is currently doing. Use CSSearchableItem for batch indexing, NSUserActivity for active screens, and connect them to App Intents with appEntityIdentifier for comprehensive discoverability.
