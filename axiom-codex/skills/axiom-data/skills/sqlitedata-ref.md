
# SQLiteData Advanced Reference

## Overview

Advanced query patterns and schema composition techniques for [SQLiteData](https://github.com/pointfreeco/sqlite-data) by Point-Free. Built on [GRDB](https://github.com/groue/GRDB.swift) and [StructuredQueries](https://github.com/pointfreeco/swift-structured-queries).

**For core patterns** (CRUD, CloudKit setup, @Table basics), see the `skills/sqlitedata.md` discipline skill.

**This reference covers** advanced querying, schema composition, views, and custom aggregates.

**Framework** SQLiteData 1.12+

---

## Column Groups and Schema Composition

SQLiteData provides powerful tools for composing schema types, enabling reuse, better organization, and single-table inheritance patterns.

### Column Groups

Group related columns into reusable types with `@Selection`:

```swift
// Define a reusable column group
@Selection
struct Timestamps {
    let createdAt: Date
    let updatedAt: Date?
}

// Use in multiple tables
@Table
nonisolated struct RemindersList: Identifiable {
    let id: UUID
    var title = ""
    let timestamps: Timestamps  // Embedded column group
}

@Table
nonisolated struct Reminder: Identifiable {
    let id: UUID
    var title = ""
    var isCompleted = false
    let timestamps: Timestamps  // Same group, reused
}
```

**Important:** SQLite has no concept of grouped columns. Flatten all groupings in your CREATE TABLE:

```sql
CREATE TABLE "remindersLists" (
    "id" TEXT PRIMARY KEY NOT NULL ON CONFLICT REPLACE DEFAULT (uuid()),
    "title" TEXT NOT NULL DEFAULT '',
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT
) STRICT
```

#### Querying Column Groups

Access fields inside groups with dot syntax:

```swift
// Query a field inside the group
let old = try RemindersList
    .where { $0.timestamps.createdAt <= cutoffDate }
    .fetchAll(db)

// Compare entire group (flattens to tuple in SQL)
let query = RemindersList
    .where {
        $0.timestamps <= Timestamps(createdAt: date1, updatedAt: date2)
    }
```

#### Nesting Groups in @Selection

Use column groups in custom query results:

```swift
@Selection
struct Row {
    let reminderTitle: String
    let listTitle: String
    let timestamps: Timestamps  // Nested group
}

let results = try Reminder
    .join(RemindersList.all) { $0.remindersListID.eq($1.id) }
    .select {
        Row.Columns(
            reminderTitle: $0.title,
            listTitle: $1.title,
            timestamps: $0.timestamps  // Pass entire group
        )
    }
    .fetchAll(db)
```

### Single-Table Inheritance with Enums

Model polymorphic data using `@CasePathable @Selection` enums — a value-type alternative to class inheritance:

**Prerequisite: the `CasePaths` package trait.** Without it, `@Selection` on an enum does not compile (`'@Selection' can only be applied to enum types when the 'CasePaths' package trait is enabled`) and the enum is not representable as a column:

```diff
 .package(
   url: "https://github.com/pointfreeco/sqlite-data",
   from: "1.12.0",
+  traits: ["CasePaths"]
 ),
```

On toolchains earlier than Swift 6.3 the trait also needs `swift-case-paths` declared explicitly in your `Package.swift` — a SwiftPM bug that drops dependencies introduced by a trait.

```swift
import CasePaths

@Table
nonisolated struct Attachment: Identifiable {
    let id: UUID
    let kind: Kind

    @CasePathable @Selection
    enum Kind {
        case link(URL)
        case note(String)
        case image(URL)
    }
}
```

**Note:** `@CasePathable` comes from Point-Free's [CasePaths](https://github.com/pointfreeco/swift-case-paths) library and is optional — the package trait is what is required, and upstream's own enum example carries no attribute. Add it when you also want case paths (`\.link`, `\.note`) for the cases.

#### SQL Schema for Enum Tables

Flatten all cases into nullable columns:

```sql
CREATE TABLE "attachments" (
    "id" TEXT PRIMARY KEY NOT NULL ON CONFLICT REPLACE DEFAULT (uuid()),
    "link" TEXT,
    "note" TEXT,
    "image" TEXT
) STRICT
```

#### Querying Enum Tables

```swift
// Fetch all — decoding determines which case
let attachments = try Attachment.all.fetchAll(db)

// Filter by case
let images = try Attachment
    .where { $0.kind.image.isNot(nil) }
    .fetchAll(db)
```

#### Inserting Enum Values

```swift
try Attachment.insert {
    Attachment.Draft(kind: .note("Hello world!"))
}
.execute(db)
// Inserts: (id, NULL, 'Hello world!', NULL)
```

#### Updating Enum Values

```swift
try Attachment.find(id).update {
    $0.kind = .link(URL(string: "https://example.com")!)
}
.execute(db)
// Sets link column, NULLs note and image columns
```

### Complex Enum Cases with Grouped Columns

Enum cases can hold structured data using nested `@Selection` types:

```swift
@Table
nonisolated struct Attachment: Identifiable {
    let id: UUID
    let kind: Kind

    @CasePathable @Selection
    enum Kind {
        case link(URL)
        case note(String)
        case image(Attachment.Image)  // Fully qualify nested types
    }

    @Selection
    struct Image {
        var caption = ""
        var url: URL
    }
}
```

SQL schema flattens all nested fields:

```sql
CREATE TABLE "attachments" (
    "id" TEXT PRIMARY KEY NOT NULL ON CONFLICT REPLACE DEFAULT (uuid()),
    "link" TEXT,
    "note" TEXT,
    "caption" TEXT,
    "url" TEXT
) STRICT
```

### Passing Rows to Database Functions

With column groups, `@DatabaseFunction` can accept entire table rows:

```swift
@DatabaseFunction
func isPastDue(reminder: Reminder) -> Bool {
    !reminder.isCompleted && reminder.dueDate < Date()
}

// Use in queries — columns are flattened/reconstituted automatically
let pastDue = try Reminder
    .where { $isPastDue(reminder: $0) }
    .fetchAll(db)
```

### Column Groups vs SwiftData Inheritance

| Approach | SQLiteData | SwiftData |
|----------|-----------|-----------|
| Type | Value types (enums/structs) | Reference types (classes) |
| Exhaustivity | Compiler-enforced switch | Runtime type checking |
| Verbosity | Concise enum cases | Verbose class hierarchy |
| Inheritance | Single-table via enum | @Model class inheritance |
| Reusable columns | `@Selection` groups | `Codable` struct property |

**SwiftData equivalent (more verbose):**
```swift
@Model class Attachment {
    var isActive: Bool
    init(isActive: Bool = false) { self.isActive = isActive }
}

@available(iOS 26, *)
@Model class Link: Attachment {
    var url: URL
    init(url: URL, isActive: Bool = false) {
        self.url = url
        super.init(isActive: isActive)
    }
}

// And `Note` and `Image`, each repeating that shape
```

`@Model` requires an explicit initialiser, and a subclass additionally needs its own `@available` annotation whatever the deployment target: without one, the macro fails with "A PersistentModel Subclass is required to have platform availability specified". Each subclass init must accept and forward every parent property to `super.init`.

---

## Query Composition

Build reusable scopes as static properties/methods:

```swift
extension Item {
    static let active = Item.where { !$0.isArchived && !$0.isDeleted }
    static let inStock = Item.where(\.isInStock)

    static func createdAfter(_ date: Date) -> Where<Item> {
        Item.where { $0.createdAt > date }
    }
}

// Chain scopes
let results = try Item.active.inStock.order(by: \.title).fetchAll(db)

// Use as base for @FetchAll
@FetchAll(Item.active) var items
```

Extend `Where<Item>` to add composable filters:

```swift
extension Where<Item> {
    func matching(_ search: String) -> Where<Item> {
        self.where { $0.title.like("%\(search)%") || $0.notes.like("%\(search)%") }
    }
}
let results = try Item.inStock.matching(searchText).fetchAll(db)
```

---

## Custom Fetch Requests with @Fetch

Use `@Fetch` when you need multiple pieces of data in a single read transaction (use `@FetchAll`/`@FetchOne` for a single query, joins included):

```swift
struct DashboardRequest: FetchKeyRequest {
    struct Value: Sendable {
        var totalItems = 0
        var activeItems: [Item] = []
        var categories: [Category] = []
    }

    func fetch(_ db: Database) throws -> Value {
        try Value(
            totalItems: Item.count().fetchOne(db) ?? 0,
            activeItems: Item.where { !$0.isArchived }.order { $0.updatedAt.desc() }.limit(10).fetchAll(db),
            categories: Category.order(by: \.name).fetchAll(db)
        )
    }
}

// `@Fetch` has no `wrappedValue` default, so the property needs one
@Fetch(DashboardRequest()) var dashboard = DashboardRequest.Value()
```

Dynamic loading with `.load()`:

```swift
@Fetch var results = SearchRequest.Value()

.task(id: query) {
    try? await $results.load(SearchRequest(query: query), animation: .default)
}
```

Key benefits: atomic reads, automatic observation, type-safe results.

---

## Advanced Query Patterns

### String Functions

| Function | Usage | SQL |
|----------|-------|-----|
| `upper()` / `lower()` | `$0.title.upper()` | UPPER/LOWER |
| `trim()` / `ltrim()` / `rtrim()` | `$0.title.trim()` | TRIM |
| `substr(start, len)` | `$0.title.substr(1, 3)` (1-based: starting at 0 returns one character fewer) | SUBSTR |
| `replace(old, new)` | `$0.title.replace("old", "new")` | REPLACE |
| `length()` | `$0.title.length()` | LENGTH |
| `instr(search)` | `$0.title.instr("search") > 0` | INSTR |
| `like(pattern)` | `$0.title.like("%phone%")` | LIKE |
| ~~`hasPrefix`/`hasSuffix`/`contains`~~ | Deprecated — use `like("Max%")` / `like("%Max")` / `like("%Max%")` | LIKE |
| `collate(.nocase)` | `$0.title.collate(.nocase).eq(#bind("X"))` | COLLATE |

### Null Handling

```swift
// Coalesce — first non-null value. Every operand but the last must be optional,
// so `firstName` is `String?` here too
let name = try User.select { $0.nickname ?? $0.firstName ?? "Anonymous" }.fetchAll(db)

// Null checks
let withDue = try Reminder.where { $0.dueDate.isNot(nil) }.fetchAll(db)
let noDue = try Reminder.where { $0.dueDate.is(nil) }.fetchAll(db)

// Null-safe ordering
let sorted = try Item.order { $0.priority.desc(nulls: .last) }.fetchAll(db)

// nullif — collapse a sentinel to NULL (inverse of coalesce)
let cleaned = try User.select { $0.nickname.nullif("") }.fetchAll(db)
```

### Dates and Times

Call a date column as a function to apply SQLite date modifiers, rather than computing bounds in Swift and binding them:

```swift
// Everything since the start of the day, 7 days ago
Reminder.where { $0.createdAt > .now(.startOfDay.days(-7)) }

// Normalize to the start of the month
Reminder.select { $0.dueDate(.startOfMonth) }
```

`DateTimeModifier` chains: `years(_:)`, `months(_:)`, `days(_:)`, `hours(_:)`, `minutes(_:)`, `seconds(_:)`, `milliseconds(_:)`, `weekday(_:)`, `startOfDay`, `startOfMonth`, `startOfYear`. The current date is a *separate* expression, `.now`, which takes the same modifiers — `.now(.days(-7))` — and is what you compare a column against. `years(_:_:)` / `months(_:_:)` also take an `Overflow` argument.

Extract components without a round trip through `Date`:

**A non-optional `Date` column is required for both forms.** `callAsFunction` and the component accessors (`year`, `month`, `weekday`, …) are declared on non-optional date columns; for a nullable `Date?` column, `$0.dueDate(.startOfMonth)` and `$0.dueDate.year` do not resolve.

```swift
Reminder.where { $0.dueDate.year.eq(2026) && $0.dueDate.month.eq(1) }
Reminder.group { $0.createdAt.weekday }
Reminder.select { $0.createdAt.strftime("%Y-W%W") }
```

Accessors: `year`, `month`, `day`, `hour`, `minute`, `second`, `weekday`, `dayOfYear`, each `QueryExpression<Int>`; `fractionalSecond` is `QueryExpression<Double>`; `strftime(_:)` returns `QueryExpression<String?>`.

**Storage-aware.** The emitted SQL follows the column's representation — a column stored as `unixepoch` gets `unixepoch(…, 'unixepoch', '1 months')` where an ISO-8601 text column gets `datetime(…, '1 months', 'subsec')`. You write the same Swift either way.

**Why this beats Swift-side math.** Bounds computed in Swift bind a fixed instant, so a long-lived `ValueObservation` or a cached statement keeps comparing against the moment the query was built. Expressing the boundary in SQL re-evaluates it per execution.

### Range and Set Membership

```swift
// IN (set or subquery)
let selected = try Item.where { $0.id.in(selectedIds) }.fetchAll(db)
let inActive = try Item.where { $0.categoryID.in(
    Category.where(\.isActive).select(\.id)
)}.fetchAll(db)

// NOT IN
let excluded = try Item.where { !$0.id.in(excludedIds) }.fetchAll(db)

// BETWEEN (or Swift range syntax)
let midRange = try Item.where { $0.price.between(10, and: 100) }.fetchAll(db)
```

### Pagination

```swift
// Offset-based
let items = try Item.order(by: \.createdAt).limit(20).offset(page * 20).fetchAll(db)

// Cursor-based (more efficient for deep pages)
let items = try Item.where { $0.id > lastSeenId }.order(by: \.id).limit(20).fetchAll(db)
```

### Distinct Results

```swift
let categories = try Item.select(\.category).distinct().fetchAll(db)
```

---

## RETURNING Clause

Fetch generated values from INSERT, UPDATE, or DELETE operations:

```swift
// Insert and get auto-generated ID
let newId = try Item.insert { Item.Draft(title: "New Item") }
    .returning(\.id).fetchOne(db)

// Update and return new values
let updates = try Item.find(id).update { $0.count += 1 }
    .returning { ($0.id, $0.count) }.fetchOne(db)

// Capture deleted records before removal
let deleted = try Item.where { $0.isArchived }.delete()
    .returning(\.self).fetchAll(db)
```

Use RETURNING to avoid a second query for auto-generated IDs, audit deletions, or verify updates.

---

## Joins

### Join Types

```swift
// INNER JOIN — only matching rows
let items = try Item.join(Category.all) { $0.categoryID.eq($1.id) }.fetchAll(db)

// LEFT JOIN — all from left, matching from right (nullable)
let items = try Item.leftJoin(Category.all) { $0.categoryID.eq($1.id) }
    .select { ($0, $1) }  // (Item, Category?)
    .fetchAll(db)
```

Also available: `.rightJoin()` (all from right) and `.fullJoin()` (all from both).

Multi-table joins chain naturally:

```swift
extension Reminder {
    static let withTags = group(by: \.id)
        .leftJoin(ReminderTag.all) { $0.id.eq($1.reminderID) }
        .leftJoin(Tag.all) { $1.tagID.eq($2.primaryKey) }
}
```

### Self-Joins with TableAlias

```swift
enum ManagerAlias: AliasName {}

let employeesWithManagers = try Employee
    .leftJoin(Employee.all.as(ManagerAlias.self)) { $0.managerID.eq($1.id) }
    .select { ($0.name, $1.name) }   // (employee, manager)
    .fetchAll(db)
```

`TableAlias` is the generic struct the alias *name* is handed to; the name itself is an `AliasName` enum. A labelled tuple is not a `QueryExpression` — for named columns declare a `@Selection` result type and select into it with `Row.Columns(…)`.

---

## Aliasing a Built Statement

`TableAlias` names a table up front. `select.as(_:)` renames a statement *after* it is built — the way to join against a derived or table-valued subquery. The alias is an `AliasName` enum, and the joined side exposes `jsonEach`'s own `key` / `value` columns, not the element's fields:

```swift
enum Approach: AliasName {}

Trip.join(Trip.approach.jsonEach().as(Approach.self)) {
    $0.id.eq($1.value.jsonExtract(\.tripID))
}
```

## Case Expressions

```swift
// Simple case — map values
let labels = try Item.select {
    Case($0.priority).when(1, then: "Low").when(2, then: "Medium")
        .when(3, then: "High").else("Unknown")
}.fetchAll(db)

// Searched case — boolean conditions
let status = try Order.select {
    Case().when($0.shippedAt.isNot(nil), then: "Shipped")
        .when($0.paidAt.isNot(nil), then: "Paid").else("Unknown")
}.fetchAll(db)

// Case in updates (toggle pattern)
try Reminder.find(id).update {
    $0.status = Case($0.status)
        .when(#bind(.incomplete), then: #bind(.completing))
        .when(#bind(.completing), then: #bind(.completed))
        .else(#bind(.incomplete))
}.execute(db)
```

---

## Literal Row Sets with `Values`

`Values` builds a real SQL `VALUES (…), (…)` clause — a literal set of rows you can select from, join against, or use to seed a CTE, without a temporary table:

```swift
Select(Values { (1, "Hello", true); (2, "Goodbye", false) }).where { $2 }
// SELECT "column1", "column2", "column3"
// FROM (VALUES (1, 'Hello', 1), (2, 'Goodbye', 0)) WHERE ("column3")
```

Columns are auto-named `"column1"…"columnN"`. Rows of `@Selection` or `@Table` values alias those back to the real column names, which is what makes a wrapped `Values` a convenient CTE seed.

It lives in `StructuredQueriesSQLiteCore`. Note the name changed meaning: before StructuredQueries 0.38, `Values(…)` was a `StructuredQueriesCore` helper emitting a plain `SELECT`; that spelling is now a deprecated free function renamed to `Select(_:)`.

## Common Table Expressions (CTEs)

### Non-Recursive CTEs

```swift
// A CTE is a @Selection type — a "virtual table" you select into, then query by name
@Selection
struct ExpensiveItem {
    let id: Item.ID
}

let expensiveItems = try With {
    Item.where { $0.price > 1000 }
        .select { ExpensiveItem.Columns(id: $0.id) }
} query: {
    ExpensiveItem.order(by: \.id).limit(10)
}.fetchAll(db)

// Multiple CTEs — the builder closure takes them all; `query:` takes none
@Selection
struct HighValueCustomer {
    let id: Customer.ID
    let name: String
}

@Selection
struct RecentOrder {
    let id: Order.ID
    let customerID: Customer.ID
    let total: Double
}

let report = try With {
    Customer.where { $0.totalSpent > 10000 }
        .select { HighValueCustomer.Columns(id: $0.id, name: $0.name) }

    Order.where { $0.createdAt > lastMonth }
        .select { RecentOrder.Columns(id: $0.id, customerID: $0.customerID, total: $0.total) }
} query: {
    HighValueCustomer
        .join(RecentOrder.all) { $0.id.eq($1.customerID) }
        .select { ($0.name, $1.total) }
}.fetchAll(db)
```

Use CTEs to break complex queries into readable parts, reuse subqueries, or improve query plans.

### Recursive CTEs

Query hierarchical data (trees, org charts, threaded comments):

```swift
@Table
nonisolated struct Category: Identifiable {
    let id: UUID
    var name = ""
    var parentID: UUID?  // Self-referential
}

@Selection
struct CategoryTree {
    let id: Category.ID
    let name: String
    let parentID: Category.ID?
}

// Get all descendants of a root category
let allDescendants = try With {
    Category.where { $0.id.eq(#bind(rootCategoryId)) }   // Base case
        .select { CategoryTree.Columns(id: $0.id, name: $0.name, parentID: $0.parentID) }
        .union(
            all: true,
            Category.all                                 // Recursive case: join back into the CTE by name
                .join(CategoryTree.all) { $0.parentID.eq($1.id) }
                .select { category, _ in
                    CategoryTree.Columns(
                        id: category.id,
                        name: category.name,
                        parentID: category.parentID
                    )
                }
        )
} query: {
    CategoryTree.order(by: \.name)
}.fetchAll(db)
```

Reverse the join condition (`$0.id.eq($1.parentID)`) to walk up the tree instead of down.

---

## Full-Text Search (FTS5)

**For FTS5 fundamentals — tokenizer choice, Unicode normalization, external-content sync, ranking math, prefix indexes, the `MATCH` operator semantics — see `sqlite-fts-ref.md`. This section covers only the SQLiteData query-builder surface.**

### Unicode normalization (critical)

Text can arrive as NFC or NFD, and Swift compares the two as equal. The default `unicode61` tokenizer matches both forms of most Latin text, but they miss each other silently in letters with two diacritics, such as Vietnamese "ệ" (`remove_diacritics 2` covers Vietnamese), with `trigram` (used below), with `remove_diacritics 0`, and in non-Latin letters that decompose (Cyrillic й, Greek ή, kana ガ, Hangul). Apply `String.precomposedStringWithCanonicalMapping` (NFC) before indexing AND before querying. For ligature equivalence ("ﬁ" U+FB01 ↔ "fi") use `precomposedStringWithCompatibilityMapping` (NFKC). For language-specific transliteration ("Müller" ↔ "Mueller") use `String.applyingTransform(...)`. See `sqlite-fts-ref.md` §4 for the full discipline.

The SQLiteData query builder applies parameter binding for values (safe against SQL injection in normal queries) but the table-level `$0.match(query)` does **not** escape FTS5 syntax operators (`AND`/`OR`/`NOT`, `"`, `*`). Sanitize operators in user input or construct an explicit FTS5 pattern string first. The column form, `$0.title.match(query)`, does quote its input, so it matches the text as one phrase and operators have no effect.

### Declaring an FTS5 table

```swift
@Table
struct ReminderText: FTS5 {
    let rowid: Int
    let title: String
    let notes: String
    let tags: String
}

// Create FTS table in migration
try #sql(
    """
    CREATE VIRTUAL TABLE "reminderTexts" USING fts5(
        "title", "notes", "tags",
        tokenize = 'trigram'
    )
    """
)
.execute(db)
```

### Query API

```swift
// Highlight search terms
let results = try ItemText.where { $0.match(query) }
    .select { ($0.rowid, $0.title.highlight("<b>", "</b>")) }.fetchAll(db)

// Snippets with context (1...64 tokens is the valid range — larger clamps to 64, 0 and negatives are undocumented; 32 is a good default)
let snippets = try ItemText.where { $0.match(query) }
    .select { $0.description.snippet("<b>", "</b>", "...", 32) }.fetchAll(db)

// BM25 relevance ranking — LOWER bm25 = better match, so default ascending order is correct
let ranked = try ItemText.where { $0.match(query) }
    .order { $0.bm25() }.fetchAll(db)
```

**Critical:** lower bm25 is better. Do not append `.desc()` to `.bm25()` — that puts the worst matches first. The default ascending order is what you want.

---

## Aggregation

### String and JSON Aggregation

```swift
// groupConcat — comma-separated tags per item
let itemsWithTags = try Item.group(by: \.id)
    .leftJoin(ItemTag.all) { $0.id.eq($1.itemID) }
    .leftJoin(Tag.all) { $1.tagID.eq($2.id) }
    .select { ($0.title, $2.name.groupConcat(", ")) }
    .fetchAll(db)
// ("iPhone", "electronics, mobile, apple")

// jsonGroupArray — aggregate into JSON array
let itemsJson = try Store.group(by: \.id)
    .leftJoin(Item.all) { $0.id.eq($1.storeID) }
    .select { ($0.name, $1.title.jsonGroupArray()) }
    .fetchAll(db)
```

Options: `.groupConcat(distinct: true)`, `.groupConcat(order: $0.title.asc())`, `.jsonGroupArray(filter: $1.isActive ?? false)` (after a `leftJoin` the joined columns are optional, and `filter:` needs a `Bool`), and `$0.jsonObject()` on a `Codable` `@Selection`/`@Table` value, which builds a JSON object from its columns (`jsonObject()` takes no arguments).

For storing a Codable value in a JSON column (`@Column(as: [T].JSONRepresentation.self)`), extracting fields, and indexing them, see `sql-json-ref.md`.

### Conditional Aggregation

All aggregate functions accept a `filter:` parameter:

```swift
let stats = try Item.select {
    Stats.Columns(
        total: $0.count(),
        activeCount: $0.count(filter: $0.isActive),
        avgActivePrice: $0.price.avg(filter: $0.isActive),
        totalRevenue: $0.revenue.sum(filter: $0.status.eq(#bind(.completed)))
    )
}.fetchOne(db)
```

### HAVING Clause

`.where()` filters rows before grouping; `.having()` filters groups after aggregation:

```swift
let frequentCustomers = try Customer.group(by: \.id)
    .leftJoin(Order.all) { $0.id.eq($1.customerID) }
    .having { $1.count() > 5 }
    .select { ($0.name, $1.count()) }
    .fetchAll(db)
```

---

## Schema Creation with #sql Macro

The `#sql` macro enables type-safe raw SQL for schema creation and migrations.

### CREATE TABLE

```swift
migrator.registerMigration("Create initial tables") { db in
    try #sql("""
        CREATE TABLE "items" (
            "id" TEXT PRIMARY KEY NOT NULL ON CONFLICT REPLACE DEFAULT (uuid()),
            "title" TEXT NOT NULL DEFAULT '',
            "isInStock" INTEGER NOT NULL DEFAULT 1,
            "price" REAL NOT NULL DEFAULT 0.0,
            "createdAt" TEXT NOT NULL DEFAULT (datetime('now'))
        ) STRICT
        """).execute(db)
}
```

`ON CONFLICT REPLACE` on `id` is what lets an insert omit it — a `Draft` with no id binds `NULL`, which SQLite replaces with the column's `DEFAULT (uuid())`.

### Parameter Interpolation

- `\(bind: value)` → Automatically escaped (safe for user input). String values interpolated bare still bind, but warn — `appendInterpolation(_:)` is deprecated in favour of this spelling
- `\(raw: value)` → Inserted literally (only for identifiers you control)
- **Never** use `\(raw: userInput)` — SQL injection vulnerability

### Other DDL

```swift
// CREATE INDEX (with optional WHERE for partial indexes)
try #sql("""
    CREATE INDEX "idx_items_search" ON "items" ("title") WHERE "isArchived" = 0
    """).execute(db)

// CREATE TRIGGER
try #sql("""
    CREATE TRIGGER "update_timestamp" AFTER UPDATE ON "items"
    BEGIN UPDATE "items" SET "updatedAt" = datetime('now') WHERE "id" = NEW."id"; END
    """).execute(db)

// ALTER TABLE
try #sql("""
    ALTER TABLE "items" ADD COLUMN "notes" TEXT NOT NULL DEFAULT ''
    """).execute(db)
```

Use `#sql` for DDL (CREATE, ALTER, indexes, triggers). Use the query builder for regular CRUD.

### Foreign Key Relationships

```swift
migrator.registerMigration("Create tables with foreign keys") { db in
    try #sql("""
        CREATE TABLE "itemCategories" (
            "itemID" TEXT NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
            "categoryID" TEXT NOT NULL REFERENCES "categories"("id") ON DELETE CASCADE,
            PRIMARY KEY ("itemID", "categoryID")
        ) STRICT
        """).execute(db)
}
```

**Foreign keys are already on.** GRDB enables them for every connection — `Configuration.foreignKeysEnabled` defaults to `true` — so SQLiteData enforces `REFERENCES` and `ON DELETE CASCADE` with no setup. SQLite's own default is *off*, which matters only where GRDB is not the one opening the connection: a hand-built configuration that set `foreignKeysEnabled = false`, or the `sqlite3` CLI, where the pragma is per-connection.

```swift
var configuration = Configuration()
configuration.prepareDatabase { db in
    try db.execute(sql: "PRAGMA foreign_keys = ON")   // no-op with GRDB's default
}
```

### Transaction Context for Batch Operations

Wrap batch operations in explicit transactions for atomicity and performance:

```swift
try database.write { db in
    // All operations share one transaction
    for item in items {
        try Item.insert { Item.Draft(title: item.title) }.execute(db)
    }
}
// Commits once on success, rolls back entirely on failure
```

The `database.write { }` block is already a transaction. For read-heavy batch analysis, use `database.read { }` which provides a consistent snapshot.

---

## Database Views

### @Selection for Custom Query Results

`@Selection` generates a `.Columns` type for compile-time verified query results:

```swift
@Selection
struct ReminderWithList: Identifiable {
    var id: Reminder.ID { reminder.id }
    let reminder: Reminder
    let remindersList: RemindersList
}

@FetchAll(
    Reminder.join(RemindersList.all) { $0.remindersListID.eq($1.id) }
        .select { ReminderWithList.Columns(reminder: $0, remindersList: $1) }
)
var reminders: [ReminderWithList]
```

Also works for aggregate queries — see the Conditional Aggregation section above.

### Temporary Views

For reusable complex queries, combine `@Table` with `createTemporaryView`:

```swift
@Table
private struct ReminderWithList {
    let reminderTitle: String
    let remindersListTitle: String
}

try database.write { db in
    try ReminderWithList.createTemporaryView(
        as: Reminder.join(RemindersList.all) { $0.remindersListID.eq($1.id) }
            .select { ReminderWithList.Columns(reminderTitle: $0.title, remindersListTitle: $1.title) }
    ).execute(db)
}

// Query like a table — join complexity hidden
let results = try ReminderWithList.order { ($0.remindersListTitle, $0.reminderTitle) }.fetchAll(db)
```

Temporary views exist for the connection lifetime. For persistent views, use `#sql("CREATE VIEW ...")` in migrations.

To make views writable, add `createTemporaryTrigger(insteadOf: .insert { ... })` to reroute operations to underlying tables.

---

## Custom Aggregate Functions

Write complex aggregation in Swift with `@DatabaseFunction`, avoiding contorted SQL subqueries:

```swift
// 1. Define — takes Sequence<T?>, returns aggregate result
@DatabaseFunction
func mode(priority priorities: some Sequence<Reminder.Priority?>) -> Reminder.Priority? {
    var occurrences: [Reminder.Priority: Int] = [:]
    for priority in priorities {
        guard let priority else { continue }
        occurrences[priority, default: 0] += 1
    }
    return occurrences.max { $0.value < $1.value }?.key
}

// 2. Register
configuration.prepareDatabase { db in db.add(function: $mode) }

// 3. Use in queries
let results = try RemindersList.group(by: \.id)
    .leftJoin(Reminder.all) { $0.id.eq($1.remindersListID) }
    .select { ($0.title, $mode(priority: $1.priority)) }
    .fetchAll(db)
```

Common uses: mode, median, weighted average, custom filtering. Functions run in Swift (not SQLite's C engine), so use built-in aggregates (`count`, `sum`, `avg`, `min`, `max`) when possible.

---

## Custom Collations (v1.12.0+)

A collation decides how SQLite compares and orders TEXT — for `ORDER BY`, `=`, `<`, `GROUP BY`, and `DISTINCT`. SQLite ships three (`BINARY`, `NOCASE`, `RTRIM`), all byte-oriented, so Unicode-equivalent strings that differ in bytes sort apart and compare unequal. `"café"` written pre-composed (U+00E9) and decomposed (U+0065 U+0301) are the same string to Swift and two different strings to SQLite.

SQLiteData installs a `canonical` collation that orders text by Unicode Canonical Equivalence, matching Swift's own `String` comparison:

```swift
Reminder.order { $0.title.collate(.canonical) }
```

**`defaultDatabase(path:configuration:)` registers it for you** via `configuration.prepareDatabase`. GRDB's `prepareDatabase` appends rather than replaces, so your own preparation closure — an SQLCipher passphrase, a custom function — still runs. On a hand-built `DatabaseQueue`/`DatabasePool`, register it yourself:

```swift
configuration.prepareDatabase { db in db.add(collation: .canonical) }
```

`Database.remove(collation:)` unregisters one.

Define your own with `@DatabaseCollation` (from StructuredQueries), the same shape as `@DatabaseFunction`:

```swift
@DatabaseCollation
func localized(_ lhs: String, _ rhs: String) -> CollationOrder {
    CollationOrder(lhs.localizedCompare(rhs))
}

configuration.prepareDatabase { db in db.add(collation: $localized) }
let sorted = try Reminder.order { $0.title.collate($localized) }.fetchAll(db)
```

`CollationOrder` is `.ascending` / `.same` / `.descending`, constructible from any `Comparable` pair or a `ComparisonResult`.

**Collations are not indexes.** An index built under one collation cannot serve a query using another — `CREATE INDEX … ON reminder(title)` is a `BINARY` index and will not satisfy `ORDER BY title COLLATE canonical`. Declare the collation on the index too (`CREATE INDEX … ON reminder(title COLLATE canonical)`), or SQLite sorts every row itself (`USE TEMP B-TREE FOR ORDER BY`). Verify with `EXPLAIN QUERY PLAN`; see `skills/grdb-performance.md` §5.

**This is comparison, not search.** FTS5 matching is tokenizer-driven and unaffected by collation — normalize input on both the index and query paths instead. See `skills/sqlite-fts-ref.md`.

---

## Batch Upsert Performance

For high-volume sync, execute one GRDB cached statement in a loop instead of the type-safe API:

```swift
func batchUpsert(_ items: [Item], in db: Database) throws {
    let statement = try db.cachedStatement(sql: """
        INSERT INTO items (id, name, libraryID, remoteID, updatedAt)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(libraryID, remoteID) DO UPDATE SET
            name = excluded.name, updatedAt = excluded.updatedAt
        WHERE excluded.updatedAt >= items.updatedAt
        """)
    for item in items {
        // GRDB binds a UUID as a 16-byte blob, but SQLiteData stores lowercase text.
        // Convert every UUID column, libraryID and remoteID included if they are UUIDs
        try statement.execute(arguments: [
            item.id.uuidString.lowercased(), item.name, item.libraryID, item.remoteID, item.updatedAt
        ])
    }
}
```

For even higher throughput, build multi-row VALUES clauses. Query the variable limit at runtime: `sqlite3_limit(db.sqliteConnection, SQLITE_LIMIT_VARIABLE_NUMBER, -1)`.

| Pattern | Speed | Trade-off |
|---------|------------|-----------|
| Type-safe upsert | Slowest: renders its SQL on every call (the prepared statement is still cached) | Best DX, compile-time checks |
| Cached statement | Faster: only binds and steps per row | Good balance |
| Multi-row VALUES | Fastest: fewer statement executions | Most complex |

Measure with your own schema before leaving the type-safe API.

---

## Miscellaneous Advanced Patterns

### Database Triggers

```swift
try database.write { db in
    try Reminder.createTemporaryTrigger(
        after: .insert { new in
            Reminder
                .find(new.id)
                .update {
                    $0.position = Reminder.select { ($0.position.max() ?? -1) + 1 }
                }
        }
    )
    .execute(db)
}
```

#### Triggers under CloudKit sync

A trigger fires for **every** write to its table — including writes the `SyncEngine` makes when pulling records from CloudKit. Left unguarded, the trigger above renumbers `position` on every synced insert, fighting the values arriving from other devices.

Gate on `SyncEngine.$isSynchronizing`, a database function the sync engine installs on the connection. It returns true when the current write originates from the sync engine:

```swift
try Reminder.createTemporaryTrigger(
    after: .insert { new in
        Reminder.find(new.id).update {
            $0.position = Reminder.select { ($0.position.max() ?? -1) + 1 }
        }
    } when: { _ in
        !SyncEngine.$isSynchronizing
    }
)
.execute(db)
```

Use the projected `$isSynchronizing`, not the bare `SyncEngine.isSynchronizing`. The bare form is evaluated once at trigger *creation* and reports an issue telling you so; the projection is the SQL expression evaluated at trigger *execution*. In raw SQL, interpolate it into the `WHEN` clause: `FOR EACH ROW WHEN NOT \(SyncEngine.$isSynchronizing)`.

**Not every trigger wants the guard.** The question is whether the trigger derives data that CloudKit already carries:

| Trigger's job | Guard? | Why |
|---|---|---|
| Maintain a value that syncs (`position`, `updatedAt`) | Yes — `!$isSynchronizing` | The synced record already holds the authoritative value; recomputing it locally overwrites the peer's |
| Maintain a purely local index (FTS5 shadow table, cached counts) | No — run always | The index is local and must reflect every row change, whoever wrote it |

`SyncEngine.isSynchronizingChanges()` is the older spelling and is deprecated in favor of `$isSynchronizing`.

### Custom Update Logic

```swift
extension Updates<Reminder> {
    mutating func toggleStatus() {
        self.status = Case(self.status)
            .when(#bind(.incomplete), then: #bind(.completing))
            .else(#bind(.incomplete))
    }
}

// Usage
try Reminder.find(reminder.id).update { $0.toggleStatus() }.execute(db)
```

### Enum Support

```swift
enum Priority: Int, QueryBindable {
    case low = 1
    case medium = 2
    case high = 3
}

enum Status: Int, QueryBindable {
    case incomplete = 0
    case completing = 1
    case completed = 2
}

@Table
nonisolated struct Reminder: Identifiable {
    let id: UUID
    var priority: Priority?
    var status: Status = .incomplete
}
```

### Compound Selects

```swift
// UNION (deduplicated), UNION ALL (keep duplicates)
let all = try Customer.select(\.email).union(Supplier.select(\.email)).fetchAll(db)

// INTERSECT (in both), EXCEPT (in first but not second)
let shared = try Customer.select(\.email).intersect(Supplier.select(\.email)).fetchAll(db)
```

---

## Resources

**GitHub**: pointfreeco/sqlite-data, pointfreeco/swift-structured-queries, groue/GRDB.swift

**Skills**: axiom-data (skills/sqlitedata.md), axiom-data (skills/sqlitedata-migration.md), axiom-data (skills/database-migration.md), axiom-data (skills/grdb.md)

---

**Framework:** SQLiteData 1.12+ (StructuredQueries 0.39.1+, GRDB 7.6+)
