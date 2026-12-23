
# Swift Testing

## Overview

Swift Testing is Apple's modern testing framework introduced at WWDC 2024. It uses Swift macros (`@Test`, `#expect`) instead of naming conventions, runs tests in parallel by default, and integrates seamlessly with Swift concurrency.

**Core principle**: Tests should be fast, reliable, and expressive. The fastest tests run without launching your app or simulator.

## The Speed Hierarchy

Tests run at dramatically different speeds depending on how they're configured. Fastest first:

| Configuration | Use Case |
|---------------|----------|
| `swift test` (Package) | Pure logic, models, algorithms |
| Host Application: None | Framework code, no UI dependencies |
| Bypass app launch | App target but skip initialization |
| Full app launch | UI tests, integration tests |

**Key insight**: Move testable logic into Swift Packages or frameworks, then test with `swift test` or "None" host application.

---

## Building Blocks

### @Test Functions

```swift
import Testing

@Test func videoHasCorrectMetadata() {
    let video = Video(named: "example.mp4")
    #expect(video.duration == 120)
}
```

**Key differences from XCTest**:
- No `test` prefix required — `@Test` attribute is explicit
- Can be global functions, not just methods in a class
- Supports `async`, `throws`, and actor isolation
- Each test runs on a fresh instance of its containing suite

### #expect and #require

```swift
// Basic expectation — test continues on failure
#expect(result == expected)
#expect(array.isEmpty)
#expect(numbers.contains(42))

// Required expectation — test stops on failure
let user = try #require(await fetchUser(id: 123))
#expect(user.name == "Alice")

// Unwrap optionals safely
let first = try #require(items.first)
#expect(first.isValid)
```

**Why #expect is better than XCTAssert**:
- Captures source code and sub-values automatically
- Single macro handles all operators (==, >, contains, etc.)
- No need for specialized assertions (XCTAssertEqual, XCTAssertNil, etc.)

### Error Testing

```swift
// Expect any error
#expect(throws: (any Error).self) {
    try dangerousOperation()
}

// Expect specific error type
#expect(throws: NetworkError.self) {
    try fetchData()
}

// Expect specific error value
#expect(throws: ValidationError.invalidEmail) {
    try validate(email: "not-an-email")
}

// Custom validation — #expect(throws:) returns the thrown error
let error = #expect(throws: NetworkError.self) {
    try process(data)
}
#expect(error?.statusCode == 404)
```

### @Suite Types

```swift
@Suite("Video Processing Tests")
struct VideoTests {
    let video = Video(named: "sample.mp4")  // Fresh instance per test

    @Test func hasCorrectDuration() {
        #expect(video.duration == 120)
    }

    @Test func hasCorrectResolution() {
        #expect(video.resolution == CGSize(width: 1920, height: 1080))
    }
}
```

**Key behaviors**:
- Structs preferred (value semantics, no accidental state sharing)
- Each `@Test` gets its own suite instance
- Use `init` for setup, `deinit` for teardown (needs a class, an actor, or a `~Copyable` struct)
- Nested suites supported for organization

---

## Traits

Traits customize test behavior:

```swift
// Display name
@Test("User can log in with valid credentials")
func loginWithValidCredentials() { }

// Disable with reason
@Test(.disabled("Waiting for backend fix"))
func brokenFeature() { }

// Conditional execution
@Test(.enabled(if: FeatureFlags.newUIEnabled))
func newUITest() { }

// Time limit
@Test(.timeLimit(.minutes(1)))
func longRunningTest() async { }

// Bug reference
@Test(.bug("https://github.com/org/repo/issues/123", "Flaky on CI"))
func sometimesFailingTest() { }

// OS version requirement
@available(iOS 27, *)
@Test func iOS27OnlyFeature() { }
```

### Evaluating a generative feature — `.evaluates` `OS27`

A model isn't a pure function, so `#expect(output == expected)` is the wrong shape for an AI feature — it fails on a synonym and passes on a fluent lie. The Evaluations framework plugs into Swift Testing as a trait: it runs your feature over a dataset, scores every output, and hands you an aggregate to assert on.

```swift
import Evaluations
import FoundationModels

@available(anyAppleOS 27, *)
@Test("Book tagging quality",
      .enabled(if: SystemLanguageModel.default.isAvailable),   // else every sample errors,
                                                               // nothing aggregates, and
                                                               // aggregateValue returns -1
      .evaluates(BookTaggingEvaluation()))
func bookTagging() async throws {
    let e = BookTaggingEvaluation()
    let result = EvaluationContext.current.result
    #expect(result.aggregateValue(.mean(of: e.tagCount)) >= 0.8)
}
```

The `.enabled(if:)` guard is not optional politeness. An unavailable model leaves nothing to aggregate, so `aggregateValue` returns its not-found sentinel, `-1`: this `>=` gate fails as if quality collapsed, and a `<=` ceiling gate (an error or refusal rate) would pass. Guard so the test skips instead.

`Evaluations.framework` is a Developer framework, so it links into the test target like Swift Testing itself. It doesn't exist for tvOS, and `SystemLanguageModel` is unavailable on watchOS, so this example builds for iOS, macOS, and visionOS. See axiom-ai (`skills/foundation-models-evaluations.md`) for the discipline and axiom-ai (`skills/foundation-models-evaluations-ref.md`) for the API.

### Tags for Organization

```swift
// Define tags
extension Tag {
    @Tag static var networking: Self
    @Tag static var performance: Self
    @Tag static var slow: Self
}

// Apply to tests
@Test(.tags(.networking, .slow))
func networkIntegrationTest() async { }

// Apply to entire suite
@Suite(.tags(.performance))
struct PerformanceTests {
    @Test func benchmarkSort() { }  // Inherits .performance tag
}
```

**Use tags to**:
- Run subsets of tests (filter by tag in Test Navigator)
- Exclude slow tests from quick feedback loops
- Group related tests across different files/suites

---

## Parameterized Testing

Transform repetitive tests into a single parameterized test:

```swift
// ❌ Before: Repetitive
@Test func vanillaHasNoNuts() {
    #expect(!IceCream.vanilla.containsNuts)
}
@Test func chocolateHasNoNuts() {
    #expect(!IceCream.chocolate.containsNuts)
}
@Test func almondHasNuts() {
    #expect(IceCream.almond.containsNuts)
}

// ✅ After: Parameterized
@Test(arguments: [IceCream.vanilla, .chocolate, .strawberry])
func flavorWithoutNuts(_ flavor: IceCream) {
    #expect(!flavor.containsNuts)
}

@Test(arguments: [IceCream.almond, .pistachio])
func flavorWithNuts(_ flavor: IceCream) {
    #expect(flavor.containsNuts)
}
```

### Two-Collection Parameterization

```swift
// Test all combinations (4 × 3 = 12 test cases)
@Test(arguments: [1, 2, 3, 4], ["a", "b", "c"])
func allCombinations(number: Int, letter: String) {
    // Tests: (1,"a"), (1,"b"), (1,"c"), (2,"a"), ...
}

// Test paired values only (3 test cases)
@Test(arguments: zip([1, 2, 3], ["one", "two", "three"]))
func pairedValues(number: Int, name: String) {
    // Tests: (1,"one"), (2,"two"), (3,"three")
}
```

### Benefits Over For-Loops

| For-Loop | Parameterized |
|----------|---------------|
| A thrown error or failed `#require` ends the loop | All arguments run |
| Unclear which value failed | Each argument shown separately |
| Sequential execution | Parallel execution |
| Can't re-run single case | Re-run individual arguments |

---

## Fast Tests: Architecture for Testability

### Strategy 1: Swift Package for Logic (Fastest)

Extract app logic into a Swift Package. Tests run with `swift test` instead of `xcodebuild test` — no simulator, no app launch. This is the key enabler for TDD in Claude Code hooks.

#### Step 1: Create Package.swift

Create the package directory alongside your `.xcodeproj`:

```swift
// MyAppCore/Package.swift
// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "MyAppCore",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [
        .library(name: "MyAppCore", targets: ["MyAppCore"]),
    ],
    targets: [
        .target(name: "MyAppCore"),
        .testTarget(name: "MyAppCoreTests", dependencies: ["MyAppCore"]),
    ]
)
```

#### Step 2: Link Package to App

Create an `.xcworkspace` containing both the app project and the package:
1. File → New → Workspace
2. Drag your `.xcodeproj` into the workspace
3. File → Add Package Dependencies → Add Local → select `MyAppCore/`
4. Add `MyAppCore` framework to your app target's "Frameworks, Libraries, and Embedded Content"

#### Step 3: Move Logic, Expose Root View

Move models, services, and view models into `MyAppCore/Sources/MyAppCore/`. Types used by the app must be `public`. Create a public root view that accepts dependencies via injection:

```swift
// In MyAppCore
public struct MyAppRootView: View {
    @State private var appState: AppStateController

    public init(modelContainer: ModelContainer) {
        _appState = State(initialValue: AppStateController(container: modelContainer))
    }

    public var body: some View { /* ... */ }
}
```

#### Step 4: Thin-Shell App.swift

The app target becomes a thin shell that imports the package and delegates (see `axiom-design (skills/app-composition.md)` for the full thin-shell principle):

```swift
import SwiftUI
import SwiftData
import MyAppCore

@main
struct MyApp: App {
    let container = try! ModelContainer(for: /* schemas */)

    var body: some Scene {
        WindowGroup {
            MyAppRootView(modelContainer: container)
        }
    }
}
```

#### What Stays vs What Moves

| Stays in App Target | Moves to Package |
|---------------------|------------------|
| `@main` App.swift (thin shell) | Models, view models, services |
| Asset catalogs, resources | Business logic, algorithms |
| Info.plist, entitlements | Navigation, state management |
| Launch screen | Utilities, extensions |

Tests use `@testable import MyAppCore` for internal access.

#### Running Tests

```bash
cd MyAppCore
swift test                              # All tests
swift test --filter MyAppCoreTests.UserTests  # Single suite
```

For project-level scripts separating unit from UI tests:

```bash
#!/bin/bash
# script/test
case "${1:-unit}" in
    unit) cd MyAppCore && swift test ;;
    ui)   xcodebuild test -workspace MyApp.xcworkspace \
            -scheme MyApp -only-testing:MyAppUITests \
            -destination 'platform=iOS Simulator,name=iPhone 18 Pro' ;;
esac
```

#### Progressive Extraction for Existing Projects

For apps that can't extract everything at once, move modules incrementally:

#### Phase 1: Leaf Modules First
Start with code that has no dependencies on the app target:
- Data models and DTOs
- Networking layer (API clients, request builders)
- Business logic and validation rules
- Utility extensions

#### Phase 2: Break Circular Dependencies
If package code needs to call back into app-owned types:
1. Define a protocol in the package (the package owns the abstraction)
2. Inject a conforming implementation from the app target at startup
3. Move the implementation into the package once all its dependencies are in the package

#### Phase 3: Maintain Both Test Targets
During transition, keep two test targets:
- `MyAppCoreTests` — runs with `swift test` (extracted logic)
- `MyAppTests` — runs with `xcodebuild test` (remaining app-level tests)

Gradually migrate tests from `MyAppTests` to `MyAppCoreTests` as you extract their source files.

**Goal**: Each extraction should leave the app building and all tests passing. Never extract more than one module boundary at a time.

### Strategy 2: Framework with No Host Application

For code that must stay in the app project:

1. **Create a framework target** (File → New → Target → Framework)
2. **Move model code** into the framework
3. **Make types public** that need external access
4. **Add imports** in files using the framework
5. **Set Host Application to "None"** in test target settings

```
Project Settings → Test Target → Testing
  Host Application: None  ← Key setting
  ☐ Allow testing Host Application APIs
```

### Strategy 3: Bypass SwiftUI App Launch

If you can't use a framework, bypass the app launch:

```swift
// Simple solution (no custom startup code)
@main
struct ProductionApp: App {
    var body: some Scene {
        WindowGroup {
            if !isRunningTests {
                ContentView()
            }
        }
    }

    private var isRunningTests: Bool {
        NSClassFromString("XCTestCase") != nil
    }
}
```

```swift
// Thorough solution (custom startup code)
@main
struct MainEntryPoint {
    static func main() {
        if NSClassFromString("XCTestCase") != nil {
            TestApp.main()  // Empty app for tests
        } else {
            ProductionApp.main()
        }
    }
}

struct TestApp: App {
    var body: some Scene {
        WindowGroup { }  // Empty
    }
}
```

---

## Async Testing

### Basic Async Tests

```swift
@Test func fetchUserReturnsData() async throws {
    let user = try await userService.fetch(id: 123)
    #expect(user.name == "Alice")
}
```

### Testing Callbacks with Continuations

```swift
// Convert completion handler to async
@Test func legacyAPIWorks() async throws {
    let result = try await withCheckedThrowingContinuation { continuation in
        legacyService.fetchData { result in
            continuation.resume(with: result)
        }
    }
    #expect(result.count > 0)
}
```

### Confirmations for Multiple Events

```swift
@Test func cookiesAreEaten() async {
    await confirmation("cookie eaten", expectedCount: 10) { confirm in
        let jar = CookieJar(count: 10)
        jar.onCookieEaten = { confirm() }
        await jar.eatAll()
    }
}

// Confirm something never happens
await confirmation(expectedCount: 0) { confirm in
    let cache = Cache()
    cache.onEviction = { confirm() }
    cache.store("small-item")  // Should not trigger eviction
}
```

### Reliable Async Testing with Concurrency Extras

**Problem**: A test that checks state mid-flight depends on when the spawned work runs.

```swift
// ❌ Fails every run: the Task inherits the main actor and can't start until the test suspends
@Test @MainActor func loadingStateChanges() async {
    let model = ViewModel()
    let task = Task { await model.loadData() }
    #expect(model.isLoading == true)  // Fails: loadData() hasn't started yet
    await task.value
}
```

**Solution**: Suspend before checking (`await Task.yield()`). When `loadData()` calls code that runs on the global executor (a `@concurrent` function, or a nonisolated async one without `NonisolatedNonsendingByDefault`), also wrap the test in `withMainSerialExecutor` from Point-Free's `swift-concurrency-extras`:

```swift
import ConcurrencyExtras

@Test @MainActor func loadingStateChanges() async {
    await withMainSerialExecutor {
        let model = ViewModel()
        let task = Task { await model.loadData() }
        await Task.yield()
        #expect(model.isLoading == true)  // Deterministic!
        await task.value
        #expect(model.isLoading == false)
    }
}
```

**Why it works**: `Task.yield()` gives the main-actor Task its first turn. `withMainSerialExecutor` enqueues jobs bound for the global executor on the main serial executor too, so they interleave with the test in one order. It does this by setting a process-wide runtime hook (Point-Free: "no scoping _guarantees_"), so any test running in parallel at the same moment is affected too: put tests that use it in a `.serialized` suite, and remember `.serialized` orders only that suite's own tests.

### Deterministic Time with TestClock

Use Point-Free's `swift-clocks` to control time in tests:

```swift
import Clocks

@MainActor
class FeatureModel: ObservableObject {
    @Published var count = 0
    let clock: any Clock<Duration>
    var timerTask: Task<Void, Error>?

    init(clock: any Clock<Duration>) {
        self.clock = clock
    }

    func startTimer() {
        timerTask = Task {
            while true {
                try await clock.sleep(for: .seconds(1))
                count += 1
            }
        }
    }
}

// Test with controlled time
@MainActor
@Test func timerIncrements() async {
    let clock = TestClock()
    let model = FeatureModel(clock: clock)

    model.startTimer()

    await clock.advance(by: .seconds(1))
    #expect(model.count == 1)

    await clock.advance(by: .seconds(4))
    #expect(model.count == 5)

    model.timerTask?.cancel()
}
```

**Clock types**:
- `TestClock` — Advance time manually, deterministic
- `ImmediateClock` — All sleeps return instantly (great for previews)
- `UnimplementedClock` — Fails if used (catch unexpected time dependencies)

---

## Parallel Testing

Swift Testing runs tests in parallel by default, as task-group tasks in one process — not XCTest's separate runner clones — so `static`/global state is shared by concurrently running tests. `.serialized` orders tests only within its own suite; that suite still runs in parallel with every other suite.

### When to Serialize

```swift
// Serialize tests in a suite that share external state
@Suite(.serialized)
struct DatabaseTests {
    @Test func createUser() { }
    @Test func deleteUser() { }  // Runs after createUser
}

// Serialize parameterized test cases
@Test(.serialized, arguments: [1, 2, 3])
func sequentialProcessing(value: Int) { }
```

### Hidden Dependencies

```swift
// ❌ Bug: Tests depend on execution order
@Suite struct CookieTests {
    nonisolated(unsafe) static var cookie: Cookie?

    @Test func bakeCookie() {
        Self.cookie = Cookie()  // Sets shared state
    }

    @Test func eatCookie() {
        #expect(Self.cookie != nil)  // Fails if runs first!
    }
}

// ✅ Fixed: Each test is independent
@Suite struct CookieTests {
    @Test func bakeCookie() {
        let cookie = Cookie()
        #expect(cookie.isBaked)
    }

    @Test func eatCookie() {
        let cookie = Cookie()
        cookie.eat()
        #expect(cookie.isEaten)
    }
}
```

**Random order** helps expose these bugs — fix them rather than serialize.

---

## Known Issues

Handle expected failures without noise:

```swift
@Test func featureUnderDevelopment() {
    withKnownIssue("Backend not ready yet") {
        try callUnfinishedAPI()
    }
}

// Conditional known issue
@Test func platformSpecificBug() throws {
    try withKnownIssue("Fails on iOS 26") {
        try reproduceEdgeCaseBug()
    } when: {
        ProcessInfo().operatingSystemVersion.majorVersion == 26
    }
}
```

**Better than .disabled because**:
- Test still compiles (catches syntax errors)
- You're notified when the issue is fixed
- Results show "expected failure" not "skipped"

---

## Recording Issues — Severity & Cancellation

Swift 6.3 (Xcode 26.4) toolchain APIs, with no OS availability gate.

**Non-fatal warnings** — `Issue.record(_:severity:)` records an issue that does **not** fail the test when `severity` is `.warning` (the default is `.error`). Flag something noteworthy without turning the run red:

```swift
@Test func importsLegacyFormat() throws {
    let result = try importer.load(legacyFixture)
    if result.usedFallbackParser {
        Issue.record("Fell back to the legacy parser", severity: .warning)  // logged; test still passes
    }
    #expect(result.records.count == 42)
}
```

`Issue.Severity` is `.warning` or `.error` (it's `Comparable`); an issue's `isFailure` is `false` for `.warning`. The old `Issue.record(_:sourceLocation:)` overload (no severity) is deprecated but disfavored, so an existing `Issue.record("…")` call resolves to the new overload (`.error`) and compiles without a warning; pass `severity:` only to record a warning.

**Cancel a test mid-run** — `Test.cancel(_:)` throws to stop the current test immediately (it returns `Never`). In a parameterized test, this cancels just the current argument's run when it genuinely can't proceed — reported as **cancelled**, not failed or skipped:

```swift
@Test(arguments: configs)
func runs(_ config: Config) throws {
    guard config.isSupportedHere else {
        try Test.cancel("\(config.name) isn't supported on this device")
    }
    // … real test …
}
```

Use cancellation only for "can't run here," not for assertions — a wrong result is still an `#expect` failure.

---

## Repeat Runs for Flaky Tests (Xcode 27)

`swift test` can repeat a run to catch or confirm flakiness — Swift Testing suites only, not XCTest:

```bash
# Repeat each test up to 10x until it FAILS (surface an intermittent failure)
swift test --maximum-repetitions 10 --repeat-until fail

# Repeat until everything PASSES; only the still-failing tests re-run each round
swift test --maximum-repetitions 10 --repeat-until pass
```

- `--repeat-until` takes `pass` or `fail`; with `pass`, already-passing tests are not repeated, so confirming a fix is fast.
- `--maximum-repetitions <n>` caps the rounds so a permanently-failing test can't loop forever.
- Pair with `.serialized` or `withMainSerialExecutor` (see Parallel Testing) when isolating an ordering-dependent flake.

---

## Migration from XCTest

### Comparison Table

| XCTest | Swift Testing |
|--------|---------------|
| `func testFoo()` | `@Test func foo()` |
| `XCTAssertEqual(a, b)` | `#expect(a == b)` |
| `XCTAssertNil(x)` | `#expect(x == nil)` |
| `XCTAssertThrowsError` | `#expect(throws:)` |
| `XCTUnwrap(x)` | `try #require(x)` |
| `class FooTests: XCTestCase` | `@Suite struct FooTests` |
| `setUp()` / `tearDown()` | `init` / `deinit` |
| `continueAfterFailure = false` | `#require` (per-expectation) |
| `addTeardownBlock` | `deinit` or defer |

### Keep Using XCTest For

- **Performance tests** (XCTMetric)
- **Objective-C tests**

UI tests can be Swift Testing tests too, with `XCUIAutomation` (release notes 95593221). `import Testing` and `import XCTest` in a UI Testing Bundle, mark the suite `@MainActor`, and call `XCUIApplication()` from `@Test` functions.

### Migration Tips

1. Both frameworks can coexist in the same target
2. Migrate incrementally, one test file at a time
3. Consolidate similar XCTests into parameterized Swift tests
4. Single-test XCTestCase → global `@Test` function
5. **Cross-framework assertions (Xcode 27 / Swift 6.4)** — calling `XCTAssert*` inside a `@Test` function, or `#expect`/`#require` inside an `XCTestCase`, always compiled, but the failures were dropped. The 27 toolchain reports them by default (Xcode 26.4 has this only as an experiment, off unless you set the variable below to `limited`). The `SWIFT_TESTING_XCTEST_INTEROP_MODE` environment variable picks how cross-framework issues are reported:

   | Mode | XCTest assertion in `@Test` | `#expect` in `XCTestCase` |
   |------|-----------------------------|---------------------------|
   | `none` | ignored | ignored |
   | `limited` | warning | keeps its severity |
   | `complete` | keeps its severity | keeps its severity |
   | `strict` | `fatalError` | keeps its severity |

   In Xcode, set it with the test plan's **Swift Testing and XCTest Interoperability Mode** option. A test plan created in Xcode 27 starts at Complete; one created earlier inherits Limited. For `swift test`, the default depends on the toolchain and the package's `swift-tools-version`: `none` on a toolchain below 6.4, `limited` on 6.4 with tools-version below 6.4, `complete` on 6.4 with tools-version 6.4 or later. Set `complete` so a failing `XCTAssert*` fails the test and migration can't silently drop coverage; `strict` reports XCTest-originated issues as a `fatalError`, which stops the run.

---

## Common Mistakes

### ❌ Mixing Assertion Styles

```swift
// Don't mix XCTest and Swift Testing in the same test
@Test func badExample() {
    XCTAssertEqual(1, 1)  // ⚠️ Compiles; in `limited` mode a *failing* XCTAssert* only warns
    #expect(1 == 1)       // ✅ Use this
}
```

**Why this is still ❌**: cross-framework assertions are a migration bridge, not a destination. A *passing* `XCTAssert*` inside a `@Test` is accepted silently, and a *failing* one is only a warning in `limited` mode (what test plans from before Xcode 27 inherit, and the `swift test` default on a 6.4 toolchain with an older `swift-tools-version`) — so a real regression can pass the run. See Migration Tips 5 for `complete` mode, which keeps it a failure.

### ❌ Using Classes for Suites

```swift
// ❌ Avoid: Reference semantics can cause shared state bugs
@Suite class VideoTests { }

// ✅ Prefer: Value semantics isolate each test
@Suite struct VideoTests { }
```

### ❌ Forgetting @MainActor

```swift
// ❌ Doesn't compile: the test isn't on the main actor
@Test func updateUI() async {
    viewModel.updateTitle("New")  // Compile error: updateTitle is main actor-isolated
}

// ✅ Isolate to main actor
@Test @MainActor func updateUI() async {
    viewModel.updateTitle("New")
}
```

### ❌ Over-Serializing

```swift
// ❌ Don't serialize just because tests use async
@Suite(.serialized) struct APITests { }  // Defeats parallelism

// ✅ Only serialize when tests truly share mutable state
```

### ❌ XCTestCase with Swift 6.2 MainActor Default

Swift 6.2's `SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor` (compiler flag `-default-isolation MainActor`; SwiftPM `.defaultIsolation(MainActor.self)`) breaks XCTestCase in the Swift 6 language mode:

```swift
// ❌ Error: Main actor-isolated initializer 'init()' has different
// actor isolation from nonisolated overridden declaration
final class PlaygroundTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
    }
}
```

**Solution**: Mark XCTestCase subclass as `nonisolated`:

```swift
// ✅ Works with MainActor default isolation
nonisolated final class PlaygroundTests: XCTestCase {
    @MainActor
    override func setUp() async throws {
        try await super.setUp()
    }

    @MainActor
    func testSomething() async {
        // Individual tests can be @MainActor
    }
}
```

**Don't re-add `@Test` here**: the macro rejects any function inside an `XCTestCase` subclass — `error: Attribute 'Test' cannot be applied to a function within class 'PlaygroundTests' because it is a subclass of 'XCTest', 'XCTestCase', or 'XCTestSuite'`. `testSomething` is an XCTest method; mark it `@MainActor` and leave it undecorated.

**Why**: XCTestCase is Objective-C, not annotated for Swift concurrency. Its initializers are `nonisolated`, causing conflicts with MainActor-isolated subclasses.

**Better solution**: Migrate to Swift Testing (`@Suite struct`) which handles isolation properly.

---

## Xcode Optimization for Fast Feedback

### Turn Off Parallel XCTest Execution

Swift Testing runs in parallel by default; XCTest parallelization adds overhead:

```
Test Plan → Options → Parallelization → "Swift Testing Only"
```

### Turn Off Test Debugger

Attaching the debugger adds time to every run:

```
Scheme → Edit Scheme → Test → Info → ☐ Debug executable
```

### Delete UI Test Templates

Xcode's default UI tests slow everything down. Remove them:
1. Delete UI test target (Project Settings → select target → -)
2. Delete UI test source folder

### Disable dSYM for Debug Builds

```
Build Settings → Debug Information Format
  Debug: DWARF
  Release: DWARF with dSYM File
```

### Check Build Scripts

Run Script phases that declare no outputs run on every build (Xcode warns about it). Always specify:
- Input Files / Input File Lists
- Output Files / Output File Lists

---

## Checklist

### Before Writing Tests
- [ ] Identify what can move to a Swift Package (pure logic)
- [ ] Set up framework target if package isn't viable
- [ ] Configure Host Application: None for test targets that import only frameworks or packages (tests that import the app target don't link without the host)

### Writing Tests
- [ ] Use `@Test` with clear display names
- [ ] Use `#expect` for all assertions
- [ ] Use `#require` to fail fast on preconditions
- [ ] Use parameterization for similar test cases
- [ ] Add `.tags()` for organization

### Async Tests
- [ ] Mark test functions `async` and use `await`
- [ ] Use `confirmation()` for callback-based code
- [ ] Consider `withMainSerialExecutor` for flaky tests

### Parallel Safety
- [ ] Avoid shared mutable state between tests
- [ ] Use fresh instances in each test
- [ ] Only use `.serialized` when absolutely necessary

---

## Resources

**WWDC**: 2024-10179, 2024-10195, 2026-262, 2026-267

**Docs**: /testing, /testing/migratingfromxctest, /testing/testing-asynchronous-code, /testing/parallelization, /testing/issue/severity-swift.enum

**GitHub**: pointfreeco/swift-concurrency-extras, pointfreeco/swift-clocks
