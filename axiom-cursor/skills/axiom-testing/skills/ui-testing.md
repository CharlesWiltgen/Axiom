## Cursor MCP Tool Boundary

The `xclog`, `axsym`, and `xcprof` examples below are reference syntax, not executable commands for Cursor. Map each subcommand to the same-named MCP tool—for example, `xclog launch` to `axiom_xclog_launch`, `axsym crash` to `axiom_axsym_crash`, and `xcprof record` to `axiom_xcprof_record`—and preserve its arguments as structured fields. Do not run a bare helper binary. If a required MCP tool is unavailable, stop and report that the Axiom MCP integration is missing; do not fall back to a same-named executable.

## Cursor UI Tool Availability

In Cursor, use the native `axui` launcher from a separate Axiom repository checkout at `<axiom-checkout>/.claude-plugin/plugins/axiom/tools/axui`. The Cursor plugin does not bundle it, and there is no Axiom MCP wrapper. Keep the launcher and adjacent archive parts together. Verify the launcher is executable and run its absolute path with `--help`. Substitute that verified absolute path in the examples. Do not use the cached `axiom-cursor/` plugin directory as the checkout root. If the launcher is unavailable, stop UI automation and report the checkout requirement. Do not substitute AXe.


# UI Testing

## Overview

Wait for conditions, not arbitrary timeouts. **Core principle** Flaky tests come from guessing how long operations take. Condition-based waiting eliminates race conditions.

**NEW in WWDC 2025**: Recording UI Automation allows you to record interactions, replay across devices/languages, and review video recordings of test runs.

## Example Prompts

These are real questions developers ask that this skill is designed to answer:

#### 1. "My UI tests pass locally on my Mac but fail in CI. How do I make them more reliable?"
→ The skill shows condition-based waiting patterns that work across devices/speeds, eliminating CI timing differences

#### 2. "My tests use sleep(2) and sleep(5) but they're still flaky. How do I replace arbitrary timeouts with real conditions?"
→ The skill demonstrates waitForExistence, XCTestExpectation, and polling patterns for data loads, network requests, and animations

#### 3. "I just recorded a test using Xcode's Recording UI Automation. How do I review the video and debug failures?"
→ The skill covers Video Debugging workflows to analyze recordings and find the exact step where tests fail

#### 4. "My test is failing on iPad but passing on iPhone. How do I write tests that work across all device sizes?"
→ The skill explains multi-factor testing strategies and device-independent predicates for robust cross-device testing

#### 5. "I want to write tests that are not flaky. What are the critical patterns I need to know?"
→ The skill provides condition-based waiting templates, accessibility-first patterns, and the decision tree for reliable test architecture

---

## Red Flags — Test Reliability Issues

If you see ANY of these, suspect timing issues:
- Tests pass locally, fail in CI (timing differences)
- Tests sometimes pass, sometimes fail (race conditions)
- Tests use `sleep()` or `Thread.sleep()` (arbitrary delays)
- Tests fail with "UI element not found" then pass on retry
- Long test runs (waiting for worst-case scenarios)

## Quick Decision Tree

```
Test failing?
├─ Element not found?
│  └─ Use waitForExistence(timeout:) not sleep()
├─ Passes locally, fails CI?
│  └─ Replace sleep() with condition polling
├─ Animation causing issues?
│  └─ Wait for animation completion, don't disable
└─ Network request timing?
   └─ Use XCTestExpectation or waitForExistence
```

## Core Pattern: Condition-Based Waiting

**❌ WRONG (Arbitrary Timeout)**:
```swift
func testButtonAppears() {
    app.buttons["Login"].tap()
    sleep(2)  // ❌ Guessing it takes 2 seconds
    XCTAssertTrue(app.buttons["Dashboard"].exists)
}
```

**✅ CORRECT (Wait for Condition)**:
```swift
func testButtonAppears() {
    app.buttons["Login"].tap()
    let dashboard = app.buttons["Dashboard"]
    XCTAssertTrue(dashboard.waitForExistence(timeout: 5))
}
```

## Common UI Testing Patterns

### Pattern 1: Waiting for Elements

```swift
// Wait for element to appear (XCUI types are main-actor isolated, so the helper is too)
@MainActor
func waitForElement(_ element: XCUIElement, timeout: TimeInterval = 5) -> Bool {
    return element.waitForExistence(timeout: timeout)
}

// Usage
XCTAssertTrue(waitForElement(app.buttons["Submit"]))
```

### Pattern 2: Waiting for Element to Disappear

```swift
@MainActor
func waitForElementToDisappear(_ element: XCUIElement, timeout: TimeInterval = 5) -> Bool {
    let predicate = NSPredicate(format: "exists == false")
    let expectation = XCTNSPredicateExpectation(predicate: predicate, object: element)
    let result = XCTWaiter().wait(for: [expectation], timeout: timeout)
    return result == .completed
}

// Usage
XCTAssertTrue(waitForElementToDisappear(app.activityIndicators["Loading"]))
```

### Pattern 3: Waiting for Specific State

```swift
@MainActor
func waitForButton(_ button: XCUIElement, toBeEnabled enabled: Bool, timeout: TimeInterval = 5) -> Bool {
    let predicate = NSPredicate(format: "isEnabled == %@", NSNumber(value: enabled))
    let expectation = XCTNSPredicateExpectation(predicate: predicate, object: button)
    let result = XCTWaiter().wait(for: [expectation], timeout: timeout)
    return result == .completed
}

// Usage
let submitButton = app.buttons["Submit"]
XCTAssertTrue(waitForButton(submitButton, toBeEnabled: true))
submitButton.tap()
```

### Pattern 4: Accessibility Identifiers

**Set in app**:
```swift
Button("Submit") {
    // action
}
.accessibilityIdentifier("submitButton")
```

**Use in tests**:
```swift
func testSubmitButton() {
    let submitButton = app.buttons["submitButton"]  // Uses identifier, not label
    XCTAssertTrue(submitButton.waitForExistence(timeout: 5))
    submitButton.tap()
}
```

**Why**: Accessibility identifiers don't change with localization, remain stable across UI updates.

### Pattern 5: Network Request Delays

```swift
func testDataLoads() {
    app.buttons["Refresh"].tap()

    // Wait for loading indicator to disappear
    let loadingIndicator = app.activityIndicators["Loading"]
    XCTAssertTrue(waitForElementToDisappear(loadingIndicator, timeout: 10))

    // Now verify data loaded
    XCTAssertTrue(app.cells.count > 0)
}
```

### Pattern 6: Animation Handling

```swift
func testAnimatedTransition() {
    app.buttons["Next"].tap()

    // Wait for destination view to appear
    let destinationView = app.otherElements["DestinationView"]
    XCTAssertTrue(destinationView.waitForExistence(timeout: 2))

    // Do NOT add a fixed sleep to "let the animation settle." XCUITest
    // auto-waits for an element to become hittable before interacting, so the
    // next action already waits for the right condition. If you must assert
    // mid-transition, wait on a real post-animation element, never a delay.
    let primaryButton = app.buttons["Primary"]
    XCTAssertTrue(primaryButton.waitForExistence(timeout: 2))
}
```

### Pattern 7: Driving VoiceOver `OS27`

XCTest gained a first-party VoiceOver driver: `XCUIDevice.shared.voiceOverService` (iOS / macOS / tvOS / watchOS / visionOS 27, `@MainActor`). Instead of asserting that a label *exists*, you move the VoiceOver cursor and read back what it actually speaks.

```swift
let service = XCUIDevice.shared.voiceOverService
try service.enable()
defer { try? service.disable() }

let focused = try service.moveForward()
XCTAssertEqual(focused.utterance, "Submit, button")
XCTAssertEqual(try service.currentSpeech().utterance, "Submit, button")
```

| API | Notes |
|-----|-------|
| `enable()` / `disable()` / `isEnabled` | `enable()` / `disable()` throw; `isEnabled` is a plain `Bool`. Turn VoiceOver on for the test and off afterwards |
| `XCUIVoiceOverService.Error` | `.failedToStart`, `.notRunning`, `.noSpeech`, `.failedToStop` — useful when diagnosing a flaky run |
| `moveForward()` / `moveBackward()` | Move the cursor; returns the `XCUIVoiceOverService.Output` for the newly focused element |
| `currentSpeech()` | Re-read the focused element without moving |
| `moveIn()` / `moveOut()` | Enter or leave a container — **iOS and macOS only**, unavailable on tvOS/watchOS/visionOS |
| `XCUIVoiceOverService.Output.utterance` | The spoken string |

This is the assertion that catches an accessible-looking UI that reads badly: a control with a label but no trait speaks as "Submit" rather than "Submit, button", and an assertion that the label merely exists passes either way.

It runs on iOS 27 simulators, not only on devices, but a freshly booted simulator can stay silent: `currentSpeech()` throws `.noSpeech`, and moves fail with `AXVoiceOverAutomationErrorDomain` error 3, a different domain from `XCUIVoiceOverService.Error`. On 27.2 this cleared after about 6 minutes (two runs); on 27.3, waiting has not been shown to clear it. Gate the first assertion on a nonempty `currentSpeech()` with a bounded deadline, and skip or fail with a clear message if none arrives. A fixed sleep is not a readiness check.

Utterances are localized speech. Unlike Pattern 4's identifiers, the string *is* what's under test, so run these tests on a fixed locale rather than applying the hardcoded-label rule below.

Driving VoiceOver and asserting on what it says is covered here. What it *should* say (labels, traits, hints, reading order) is axiom-accessibility (skills/accessibility-diag.md).

### Pattern 8: Testing App Intents through the system `OS27`

AppIntentsTesting runs the app's intents out of process from a UI test, through the same App Intents stack as Siri and Shortcuts, and reads back their results.

```swift
let definitions = IntentDefinitions(bundleIdentifier: "com.example.calendar")
let created = try await definitions.intents["CreateEventIntent"]
    .makeIntent(title: "Sprint Planning", calendar: "Work")
    .run()
let title: String = try created.value.title
XCTAssertEqual(title, "Sprint Planning")
```

It works only from a UI Testing Bundle; in a unit-test bundle every call fails with `transportCancelled`. Launch the app in `setUp`, because after a reinstall the system serves stale intent metadata until the app launches. Reset data with a test-only intent (`#if DEBUG`, `isDiscoverable = false`): hidden intents are still reachable by name. For parameters, the error table, and Swift Testing, see axiom-integration (`skills/app-intents-ref.md`, AppIntentsTesting).

## Testing Checklist

### Before Writing Tests
- [ ] Use accessibility identifiers for all interactive elements
- [ ] Avoid hardcoded labels (use identifiers instead)
- [ ] Plan for network delays and animations
- [ ] Choose appropriate timeouts (2s UI, 10s network)

### When Writing Tests
- [ ] Use `waitForExistence()` not `sleep()`
- [ ] Use predicates for complex conditions
- [ ] Test both success and failure paths
- [ ] Make tests independent (can run in any order)

### After Writing Tests
- [ ] Run tests 10 times locally (catch flakiness)
- [ ] Run tests on slowest supported device
- [ ] Run tests in CI environment
- [ ] Check test duration (if >30s per test, optimize)

## Xcode UI Testing Tips

### Launch Arguments for Testing

```swift
func testExample() {
    let app = XCUIApplication()
    app.launchArguments = ["UI-Testing"]
    app.launch()
}
```

In app code:
```swift
if ProcessInfo.processInfo.arguments.contains("UI-Testing") {
    // Use mock data, skip onboarding, etc.
}
```

### Faster Test Execution

```swift
override func setUpWithError() throws {
    continueAfterFailure = false  // Stop on first failure
}
```

### Debugging Failing Tests

```swift
func testExample() {
    addUIInterruptionMonitor(withDescription: "Alert") { alert in
        alert.buttons["OK"].tap()
        return true
    }

    // Print element hierarchy
    print(app.debugDescription)
}
```

On a physical device, `The test runner failed to initialize for UI testing. (Underlying Error: Timed out while enabling automation mode.)` before any test likely means the device is waiting for approval: ask the developer to unlock it, approve automation when prompted, and check Settings > Developer > Enable UI Automation, then rerun. Don't change the tests. An approval doesn't reliably carry over: a rebuilt test runner can need approval again on the same OS, so an unattended run can't count on an earlier one.

## Common Mistakes

### ❌ Using sleep() for Everything
```swift
sleep(5)  // ❌ Wastes time if operation completes in 1s
```

### ❌ Not Handling Animations
```swift
app.buttons["Next"].tap()
XCTAssertTrue(app.buttons["Back"].exists)  // ❌ May fail during animation
```

### ❌ Hardcoded Text Labels
```swift
app.buttons["Submit"].tap()  // ❌ Breaks with localization
```

### ❌ Tests Depend on Each Other
```swift
// ❌ Test 2 assumes Test 1 ran first
func test1_Login() { /* ... */ }
func test2_ViewDashboard() { /* assumes logged in */ }
```

### ❌ No Timeout Strategy
```swift
element.waitForExistence(timeout: 100)  // ❌ Too long
element.waitForExistence(timeout: 0.1)  // ❌ Too short
```

**Use appropriate timeouts** (rules of thumb; raise them to suit your slowest CI machine):
- UI animations: 2-3 seconds
- Network requests: 10 seconds
- Complex operations: 30 seconds max

## Real-World Impact

**Before** (using sleep()): every run waits for the worst case, and a run slower than your guess still fails.

**After** (condition-based waiting): each wait ends as soon as the condition holds, and fails only at the timeout.

**Key insight** Tests finish faster AND are more reliable when waiting for actual conditions instead of guessing times.

---

## Recording UI Automation

### Overview

Record, replay, and review UI automation tests with video recordings.

**Three Phases**:
1. **Record** — Capture interactions (taps, swipes, hardware button presses) as Swift code
2. **Replay** — Run across multiple devices, languages, regions, orientations
3. **Review** — Watch video recordings, analyze failures, view UI element overlays

**Supported Platforms**: iOS, iPadOS, macOS, watchOS, tvOS, visionOS (Designed for iPad)

### How UI Automation Works

**Key Principles**:
- UI automation interacts with your app **as a person does** using gestures and hardware events
- Runs **completely independently** from your app (app models/data not directly accessible)
- Uses **accessibility framework** as underlying technology
- Tells OS which gestures to perform, then waits for completion **synchronously** one at a time

**Actions include**:
- Launching your app
- Interacting with buttons and navigation
- Setting system state (Dark Mode, localization, etc.)
- Setting simulated location

### Accessibility is the Foundation

**Critical Understanding**: Accessibility provides information directly to UI automation.

What accessibility sees:
- Element types (button, text, image, etc.)
- Labels (visible text)
- Values (current state for checkboxes, etc.)
- Frames (element positions)
- **Identifiers** (accessibility identifiers — NOT localized)

**Best Practice**: Great accessibility experience = great UI automation experience.

### Preparing Your App for Recording

#### Step 1: Add Accessibility Identifiers

**SwiftUI**:
```swift
Button("Submit") {
    // action
}
.accessibilityIdentifier("submitButton")

// Make identifiers specific to instance
List(landmarks) { landmark in
    LandmarkRow(landmark)
        .accessibilityIdentifier("landmark-\(landmark.id)")
}
```

**UIKit**:
```swift
let button = UIButton()
button.accessibilityIdentifier = "submitButton"

// Use index for table cells
cell.accessibilityIdentifier = "cell-\(indexPath.row)"
```

**Good identifiers are**:
- ✅ Unique within entire app
- ✅ Descriptive of element contents
- ✅ Static (don't react to content changes)
- ✅ Not localized (same across languages)

**Why identifiers matter**:
- Titles/descriptions may change, identifiers remain stable
- Work across localized strings
- Uniquely identify elements with dynamic content

**Pro Tip**: Use Xcode coding assistant to add identifiers:
```
Prompt: "Add accessibility identifiers to the relevant parts of this view"
```

#### Step 2: Review Accessibility with Accessibility Inspector

**Launch Accessibility Inspector**:
- Xcode menu → Open Developer Tool → Accessibility Inspector
- Or: Launch from Spotlight

**Features**:
1. **Element Inspector** — List accessibility values for any view
2. **Property details** — Click property name for documentation
3. **Platform support** — Works on all Apple platforms

**What to check**:
- Elements have labels
- Interactive elements have types (button, not just text)
- Values set for stateful elements (checkboxes, toggles)
- Identifiers set for elements with dynamic/localized content

#### Step 3: Add UI Testing Target

1. Open project settings in Xcode
2. Click "+" below targets list
3. Select **UI Testing Bundle**
4. Click Finish

**Result**: New UI test folder with template tests added to project.

### Recording Interactions

#### Starting a Recording

1. Open UI test source file
2. **Popover appears** explaining how to start recording (first time only)
3. Click **"Start Recording"** button in editor gutter
4. Xcode builds and launches app in Simulator/device

**During Recording**:
- Interact with app normally (taps, swipes, text entry, etc.)
- Code representing interactions appears in source editor in real-time
- Recording updates as you type (e.g., text field entries)

**Stopping Recording**:
- Click **"Stop Run"** button in Xcode

#### Example Recording Session

```swift
func testCreateAustralianCollection() {
    let app = XCUIApplication()
    app.launch()

    // Tap "Collections" tab (recorded automatically)
    app.tabBars.buttons["Collections"].tap()

    // Tap "+" to add new collection
    app.navigationBars.buttons["Add"].tap()

    // Tap "Edit" button
    app.buttons["Edit"].tap()

    // Type collection name
    app.textFields.firstMatch.tap()
    app.textFields.firstMatch.typeText("Max's Australian Adventure")

    // Tap "Edit Landmarks"
    app.buttons["Edit Landmarks"].tap()

    // Add landmarks
    app.tables.cells.containing(.staticText, identifier:"Great Barrier Reef").buttons["Add"].tap()
    app.tables.cells.containing(.staticText, identifier:"Uluru").buttons["Add"].tap()

    // Tap checkmark to save
    app.navigationBars.buttons["Done"].tap()
}
```

#### Reviewing Recorded Code

After recording, **review and adjust queries**:

**Multiple Options**: Each line has dropdown showing alternative ways to address element.

**Selection Recommendations**:
1. **For localized strings** (text, button labels): Choose accessibility identifier if available
2. **For deeply nested views**: Choose shortest query (stays resilient as app changes)
3. **For dynamic content** (timestamps, temperature): Use generic query or identifier

**Example**:
```swift
// Recorded options for text field:
app.textFields["Collection Name"]              // ❌ Breaks if label localizes
app.textFields["collectionNameField"]          // ✅ Uses identifier
app.textFields.element(boundBy: 0)             // ✅ Position-based
app.textFields.firstMatch                      // ✅ Generic, shortest
```

**Choose shortest, most stable query** for your needs.

### Adding Validations

After recording, **add assertions** to verify expected behavior:

#### Wait for Existence

```swift
// Validate collection created
let collection = app.buttons["Max's Australian Adventure"]
XCTAssertTrue(collection.waitForExistence(timeout: 5))
```

#### Wait for Property Changes

```swift
// Wait for button to become enabled (first arg is a key path, not a literal)
let submitButton = app.buttons["Submit"]
XCTAssertTrue(submitButton.wait(for: \.isEnabled, toEqual: true, timeout: 5))
```

#### Combine with XCTAssert

```swift
// Fail test if element doesn't appear
let landmark = app.staticTexts["Great Barrier Reef"]
XCTAssertTrue(landmark.waitForExistence(timeout: 5), "Landmark should appear in collection")
```

### Advanced Automation APIs

#### Setup Device State

```swift
import XCTest
import CoreLocation  // XCUILocation wraps CLLocation

@MainActor  // XCUIApplication is @MainActor-isolated; a stored default value needs the isolation
final class DeviceStateUITests: XCTestCase {
    private let app = XCUIApplication()  // instance property, shared across tests

    // The async setUp() override takes the class's @MainActor isolation; a synchronous
    // setUpWithError() override stays nonisolated and warns on every XCUI call.
    override func setUp() async throws {
        // Device orientation
        XCUIDevice.shared.orientation = .landscapeLeft

        // Device appearance is a device setting, not an app launch argument:
        // "-UIUserInterfaceStyle" lands in the argument domain and UIKit ignores it.
        // Set it outside the test — `xcrun simctl ui <udid> appearance dark`
        // (devicectl: `device settings appearance`). XCUIDevice.shared.appearance
        // works in-test but lands asynchronously, so it races the launch below.

        app.launch()

        // Simulate location — a settable property on the running device,
        // NOT a launch argument. There is no `-SimulatedLocation` argument.
        XCUIDevice.shared.location = XCUILocation(
            location: CLLocation(latitude: 37.7749, longitude: -122.4194)
        )
    }
}
```

#### Launch Arguments & Environment

```swift
func testWithMockData() {
    let app = XCUIApplication()

    // Pass arguments to app
    app.launchArguments = ["-UI-Testing", "-UseMockData"]

    // Set environment variables
    app.launchEnvironment = ["API_URL": "https://mock.api.com"]

    app.launch()
}
```

In app code:
```swift
if ProcessInfo.processInfo.arguments.contains("-UI-Testing") {
    // Use mock data, skip onboarding
}
```

#### Custom URL Schemes

```swift
// Launch the target app to a specific URL (instance method)
let app = XCUIApplication()
app.open(URL(string: "myapp://landmark/123")!)

// Open a URL with the system's default app, via XCUISystem on XCUIDevice
XCUIDevice.shared.system.open(URL(string: "https://example.com")!)
```

#### Accessibility Audits in Tests

```swift
func testAccessibility() throws {
    let app = XCUIApplication()
    app.launch()

    // Perform accessibility audit
    try app.performAccessibilityAudit()
}
```

### Test Plans for Multiple Configurations

**Test Plans** let you:
- Include/exclude individual tests
- Set system settings (language, region, simulated location)
- Configure test properties (timeouts, repetitions, parallelization)
- Associate with schemes for specific build settings

#### Creating Test Plan

1. Create new or use existing test plan
2. Add/remove tests on first screen
3. Switch to **Configurations** tab

#### Adding Multiple Languages

```
Configurations:
├─ English
├─ German (longer strings)
├─ Arabic (right-to-left)
└─ Hebrew (right-to-left)
```

**Each locale** = separate configuration in test plan.

**Settings**:
- Focused for specific locale
- Shared across all configurations

#### Video & Screenshot Capture

**In Configurations tab**:
- **Automatic Screen Capture**: "On, and delete if test succeeds", "On, and keep all", or Off
- **Preferred Capture Format**: video or screenshots

**Defaults**: Videos/screenshots kept only for failing runs (for review).

**"On, and keep all" use cases**:
- Documentation
- Tutorials
- Marketing materials

### Replaying Tests in Xcode Cloud

**Xcode Cloud** = built-in service for:
- Building app
- Running tests
- Uploading to App Store
- All in cloud without using team devices

**Workflow configuration**:
- Same test plan used locally
- Runs on multiple devices and configurations
- Videos/results available in App Store Connect

**Viewing Results**:
- Xcode: Xcode Cloud section
- App Store Connect: Xcode Cloud section
- See build info, logs, failure descriptions, video recordings

**Team Access**: Entire team can see run history and download results/videos.

### Reviewing Test Results with Videos

#### Accessing Test Report

1. Click **Test** button in Xcode
2. Double-click failing run to see video + description

**Features**:
- **Runs dropdown** — Switch between video recordings of different configurations (languages, devices)
- **Save video** — Secondary click → Save
- **Play/pause** — Video playback with UI interaction overlays
- **Timeline dots** — UI interactions shown as dots on timeline
- **Jump to failure** — Click failure diamond on timeline

#### UI Element Overlay at Failure

**At moment of failure**:
- Click timeline failure point
- **Overlay shows all UI elements** present on screen
- Click any element to see code recommendations for addressing it
- **Show All** — See alternative examples

**Workflow**:
1. Identify what was actually present (vs what test expected)
2. Click element to get query code
3. Secondary click → Copy code
4. **View Source** → Go directly to test
5. Paste corrected code

**Example**:
```swift
// Test expected:
let button = app.buttons["Max's Australian Adventure"]

// But overlay shows it's actually text, not button:
let text = app.staticTexts["Max's Australian Adventure"] // ✅ Correct
```

#### Running Test in Different Language

Click test diamond → Select configuration (e.g., Arabic) → Watch automation run in right-to-left layout.

**Validates**: Same automation works across languages/layouts.

### Recording UI Automation Checklist

#### Before Recording
- [ ] Add accessibility identifiers to interactive elements
- [ ] Review app with Accessibility Inspector
- [ ] Add UI Testing Bundle target to project
- [ ] Plan workflow to record (user journey)

#### During Recording
- [ ] Interact naturally with app
- [ ] Record complete user journeys (not individual taps)
- [ ] Check code generates as you interact
- [ ] Stop recording when workflow complete

#### After Recording
- [ ] Review recorded code options (dropdown on each line)
- [ ] Choose stable queries (identifiers > labels)
- [ ] Add validations (waitForExistence, XCTAssert)
- [ ] Add setup code (device state, launch arguments)
- [ ] Run test to verify it passes

#### Test Plan Configuration
- [ ] Create/update test plan
- [ ] Add multiple language configurations
- [ ] Include right-to-left languages (Arabic, Hebrew)
- [ ] Configure video/screenshot capture settings
- [ ] Set appropriate timeouts for network tests

#### Running & Reviewing
- [ ] Run test locally across configurations
- [ ] Review video recordings for failures
- [ ] Use UI element overlay to debug failures
- [ ] Run in Xcode Cloud for team visibility
- [ ] Download and share videos if needed

## Network Conditioning in Tests

### Overview

UI tests can pass on fast networks but fail on 3G/LTE. **Network Link Conditioner** simulates real-world network conditions to catch timing-sensitive crashes.

**Critical scenarios**:
- ❌ iPad Pro over Wi-Fi (fast) → pass
- ❌ iPad Pro over 3G (slow) → crash
- ✅ Test both to catch device-specific failures

### How conditioning actually works

Network Link Conditioner (NLC) is a **host-level macOS System Settings pane**. There is **no `XCUIApplication` launch argument, launch environment, or `simctl`/`devicectl` subcommand** that selects a profile — you enable conditioning *around* the test run, not from inside the test. Apple provides no such switch, and an unrecognized one is silently ignored; a `-NetworkProfile` argument works only when the app reads it (the `URLProtocol` harness below).

**Critical caveat** NLC throttles the **entire Mac**. The Simulator shares the host network stack, so it inherits whatever NLC is doing — but conditioning cannot be scoped to one simulator or one app. SSH, package fetches, and everything else are throttled too while it runs.

```dot
digraph nlc {
  "Where do tests run?" [shape=diamond];
  "Where do tests run?" -> "NLC pane or dnctl/pfctl" [label="simulator (whole Mac)"];
  "Where do tests run?" -> "Settings > Developer > NLC" [label="physical device"];
  "Where do tests run?" -> "RocketSim Network Speed Control" [label="need sim-only isolation"];
}
```

**1. NLC pane (manual; simulator + host)** — install via *Xcode → Open Developer Tool → More Developer Tools* → download "Additional Tools for Xcode" → install the package from the **Hardware** folder. Then *System Settings → Network Link Conditioner*, pick a profile (3G, Edge, LTE, DSL, 100% Loss, High Latency DNS, Very Bad Network), Start, run tests, Stop.

**2. `dnctl`/`pfctl` (scriptable; CI)** — NLC shapes traffic with pf `dummynet` pipes (observed on macOS 27.3); drive the same mechanism yourself. It needs `sudo` and throttles the whole host except loopback (same caveat). On someone's own Mac, ask first and hand them the blocks to run: an assistant's shell can't answer a `sudo` password prompt. Stop the NLC pane first (running both at once is untested). The blocks carry no `#` comments on purpose: interactive zsh, the macOS default, passes `#` and the words after it as arguments unless `interactivecomments` is set.

**Check** — run this and read the output before setting anything up:
```bash
sudo pfctl -s dummynet | grep -c 'dummynet-anchor "com.apple/\*"'
sudo dnctl pipe show 61001 61002 2>/dev/null | wc -l
curl -s -o /dev/null -w '%{time_connect}\n' https://www.apple.com/
```
If `sudo` printed an error instead of asking for a password (it has no terminal to ask in), nothing was checked, whatever the counts say: run the block in a terminal. Otherwise the first line must print `1`; if not, the host's ruleset has no `com.apple/*` dummynet anchor and the rules below would never run. The second must print `0`: pipes 61001/61002 are free (`dnctl pipe N config` silently reconfigures a pipe that is already in use). The third is the unthrottled connect time.

**Build before throttling**, so package resolution and downloads run at full speed (under this profile, 300 KB took 4–7 s in testing):
```bash
xcodebuild build-for-testing -scheme MyApp -destination 'generic/platform=iOS Simulator'
```

**Throttle** (3G-like: 780 Kbit/s down, 330 Kbit/s up, 100 ms each way):
```bash
sudo dnctl pipe 61001 config bw 780Kbit/s delay 100
sudo dnctl pipe 61002 config bw 330Kbit/s delay 100
printf 'no dummynet quick on lo0 all\ndummynet in quick all pipe 61001\ndummynet out quick all pipe 61002\n' | sudo pfctl -a com.apple/axiom-nlc -f -
sudo pfctl -E 2>&1 | sed -n 's/^Token : //p' > "$HOME/.axiom-nlc.token"
cat "$HOME/.axiom-nlc.token"
curl -s -o /dev/null -w '%{time_connect}\n' https://www.apple.com/
```
Run it once: a second run takes another pf reference that teardown never releases. `cat` must print a number: your own pf enable reference. The connect time must be several tenths of a second above the unthrottled one (0.021 s became 0.346 s, measured); if it isn't, nothing is throttled, so tear down and stop.

**Test**, then **tear down** (safe in a new shell, or after a crash):
```bash
xcodebuild test-without-building -scheme MyApp -destination 'platform=iOS Simulator,name=iPhone 18 Pro'
```
```bash
printf '' | sudo pfctl -a com.apple/axiom-nlc -f -
sudo pfctl -X "$(cat "$HOME/.axiom-nlc.token")"
sudo dnctl pipe delete 61001 61002
rm -f "$HOME/.axiom-nlc.token"
```
`pfctl -X` prints `disable request successful. N more pf enable reference(s) remaining, pf still enabled.` when something else on the Mac also enabled pf (measured): pf stays on for it. If the token file is lost, `sudo pfctl -s References` lists every pf enable reference; one taken by `pfctl -E` shows the process name `pfctl`. Release it with `sudo pfctl -X <token>` only when nothing else on the machine uses `pfctl -E`, and never release `pfd`'s.

- **`quick` is required.** Without it the rules matched and counted packets, but dummynet didn't delay them (measured in this anchor on macOS 27.3).
- **Never load the main ruleset (`pfctl -f -` without `-a`, or with an empty `-a ""`) and never run `pfctl -d`.** The live ruleset can hold rules `/etc/pf.conf` lacks (here, Internet Sharing's `com.apple.internet-sharing` anchor, which isolates VM networks), and other processes such as `pfd` may hold pf enabled. Replacing the ruleset drops those rules, and `/etc/pf.conf` doesn't restore them; `-d` disables pf and revokes every other holder's reference. That is why every line names the anchor and the token lives in a file, not a shell variable.
- **Delete only your own pipes.** `dnctl -q flush` deletes every pipe, including NLC's.
- Expected noise: `pfctl` prints `No ALTQ support in kernel` and `ALTQ related functions disabled`, and `pfctl -a … -f -` warns that `-f` "could result in flushing of rules present in the main ruleset"; with `-a` it replaces only that anchor. An empty `axiom-nlc` anchor remains after teardown with no effect, and is gone at reboot.

**3. Physical device** — *Settings → Developer → Network Link Conditioner* (the Developer menu appears once the device has connected to Xcode). Built in, no install, and it conditions only that device.

**4. Simulator-only isolation** — to throttle just the Simulator without touching the rest of the Mac, RocketSim's Network Speed Control (third-party) scopes throttling to the Simulator app.

Because conditioning is external, the **test code itself stays normal** — it just needs realistic timeouts for the slow profile.

### No-sudo, automatable conditioning (app-layer `URLProtocol`)

Methods 1–4 condition the network *outside* the app (host kernel or a GUI). For **automated / CI / agent-driven** testing with **no sudo and no GUI**, condition *inside* the app: register a custom `URLProtocol` on the `URLSession` that injects latency (optional jitter), a byte-rate cap (low bitrate), and deterministic or probabilistic failures, either into a canned response or into the real one it fetches.

Trade-off: app-layer sees only this app's `URLSession` traffic (not third-party SDKs or raw sockets) and needs a test hook — but no sudo, no host change, and deterministic with a canned `body` (`jitter`/`failureRate` opt into controlled randomness). **It's the right default for unit/integration tests.**

It models *application-observable* network behavior (how fast bytes arrive, whether a request fails) — not transport-layer packet loss, jitter shape, or retransmit dynamics, which sit below `URLProtocol`. For packet-level fidelity, use the OS-level (`dnctl`) paths; toxiproxy adds connection-level latency and bandwidth. Mocker (WeTransfer) and OHHTTPStubs wrap this if you'd rather not hand-roll it.

```swift
import Foundation
import os
import Synchronization

/// Injects network conditions — latency (+ jitter), a byte-rate cap (low bitrate),
/// and hard or probabilistic failures. With a `body`, serves that canned response;
/// with an empty `body`, fetches the real response and throttles it. No sudo, in-process.
/// Every client call and delay runs on the thread that called startLoading, through its
/// run loop and never by sleeping: URLSession started all custom protocols on one shared
/// thread when measured, so a sleep would serialize concurrent requests and hold off stopLoading.
nonisolated final class ThrottlingURLProtocol: URLProtocol, @unchecked Sendable {  // per-request state lives on clientThread, set before any hop
    struct Conditions: Sendable {
        var latency: TimeInterval = 0       // seconds before the canned first byte, or before the real request is sent
        var jitter: TimeInterval = 0        // ± random seconds added to latency
        var bytesPerSecond: Int? = nil      // nil = unlimited (throughput cap)
        var failure: URLError.Code? = nil   // failure code (default .networkConnectionLost when only a rate is set)
        var failureRate: Double = 0         // 0...1 chance of failing this request; a failure code alone = always fail
        var body = Data()                   // canned body; empty = fetch the real response
        var statusCode = 200                // canned responses only
    }
    /// Set before the first request: by a test, or by the app at startup.
    static let conditions = Mutex(Conditions())

    private static let passThroughKey = "ThrottlingURLProtocol.passThrough"
    private static let log = Logger(subsystem: "ThrottlingURLProtocol", category: "request")  // proof it's active
    private static let upstream: URLSession = {           // like URLSession.shared's cookies, but never cached
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = .shared
        config.urlCache = nil
        return URLSession(configuration: config)
    }()

    private var clientThread = Thread.current
    private var modes: [RunLoop.Mode] = [.default]
    private var stopped = false
    private var upstreamTask: URLSessionDataTask?
    private var c = Conditions()
    private var body = Data()
    private var offset = 0

    private final class Fetched: NSObject {
        let response: URLResponse?, data: Data, error: Error?
        init(_ response: URLResponse?, _ data: Data?, _ error: Error?) {
            self.response = response; self.data = data ?? Data(); self.error = error
        }
    }

    override class func canInit(with request: URLRequest) -> Bool {
        guard let scheme = request.url?.scheme?.lowercased(), scheme == "http" || scheme == "https" else { return false }
        return property(forKey: passThroughKey, in: request) == nil    // never claim our own upstream fetch
    }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        clientThread = Thread.current
        let mode = RunLoop.current.currentMode ?? .default
        modes = mode == .default ? [.default] : [mode, .default]
        c = Self.conditions.withLock { $0 }
        // host + path only (a query can carry tokens), plus the conditions read for this request
        Self.log.notice("""
            handling \(self.request.url?.host ?? "", privacy: .public)\(self.request.url?.path ?? "", privacy: .public) \
            latency=\(self.c.latency) bps=\(self.c.bytesPerSecond ?? 0) failureRate=\(self.c.failureRate) \
            failure=\(self.c.failure?.rawValue ?? 0) canned=\(!self.c.body.isEmpty)
            """)
        let delay = max(0, c.latency + (c.jitter > 0 ? Double.random(in: -c.jitter...c.jitter) : 0))
        perform(#selector(begin), with: nil, afterDelay: delay, inModes: modes)
    }

    override func stopLoading() {
        stopped = true
        NSObject.cancelPreviousPerformRequests(withTarget: self)
        upstreamTask?.cancel()
    }

    @objc private func begin() {
        guard !stopped else { return }
        // A failure code alone = always fail; a failureRate rolls per request (flaky).
        let rate = c.failureRate > 0 ? c.failureRate : (c.failure != nil ? 1.0 : 0.0)
        if rate > 0, Double.random(in: 0..<1) < rate {
            client?.urlProtocol(self, didFailWithError: URLError(c.failure ?? .networkConnectionLost)); return
        }
        guard c.body.isEmpty else {
            guard let url = request.url,
                  let response = HTTPURLResponse(url: url, statusCode: c.statusCode, httpVersion: "HTTP/1.1", headerFields: nil)
            else { client?.urlProtocol(self, didFailWithError: URLError(.badURL)); return }
            start(response, c.body); return
        }
        let inner = (request as NSURLRequest).mutableCopy() as! NSMutableURLRequest
        URLProtocol.setProperty(true, forKey: Self.passThroughKey, in: inner)
        let modeNames = modes.map(\.rawValue)
        upstreamTask = Self.upstream.dataTask(with: inner as URLRequest) { [self] data, response, error in
            perform(#selector(fetched(_:)), on: clientThread, with: Fetched(response, data, error),
                    waitUntilDone: false, modes: modeNames)       // clientThread is set before resume()
        }
        upstreamTask?.resume()
    }

    @objc private func fetched(_ f: Fetched) {
        guard !stopped else { return }
        guard let response = f.response, f.error == nil else {
            client?.urlProtocol(self, didFailWithError: f.error ?? URLError(.badServerResponse)); return
        }
        start(response, f.data)
    }

    private func start(_ response: URLResponse, _ data: Data) {
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        body = data
        offset = 0
        step()
    }

    @objc private func step() {                          // drip to simulate low bitrate
        guard !stopped else { return }
        guard let rate = c.bytesPerSecond, rate > 0 else {
            client?.urlProtocol(self, didLoad: body)
            client?.urlProtocolDidFinishLoading(self); return
        }
        guard offset < body.count else { client?.urlProtocolDidFinishLoading(self); return }
        let chunk = Data(body.dropFirst(offset).prefix(max(rate / 10, 1)))
        offset += chunk.count
        client?.urlProtocol(self, didLoad: chunk)
        perform(#selector(step), with: nil, afterDelay: Double(chunk.count) / Double(rate), inModes: modes)
    }
}
```

Named profiles, from NLC's presets (NLC quotes bits/s; this harness is bytes/s, so ÷8). `latency` is NLC's downlink plus uplink delay, one round trip, added once per request (before the real request is sent, in pass-through). A new HTTPS connection under NLC costs several round trips, so treat it as a floor; jitter is the harness's addition, and the uplink rate isn't modelled:
```swift
nonisolated extension ThrottlingURLProtocol.Conditions {   // usable from nonisolated test code when the app module defaults to MainActor
    static let edge    = Self(latency: 0.84, jitter: 0.1,  bytesPerSecond:    30_000)  // 240 kbps, 400 + 440 ms
    static let threeG  = Self(latency: 0.2,  jitter: 0.05, bytesPerSecond:    97_500)  // 780 kbps, 100 + 100 ms (method 2's values)
    static let lte     = Self(latency: 0.115, bytesPerSecond: 6_250_000)              // 50 Mbps, 50 + 65 ms
    static let flaky   = Self(failureRate: 0.3)                                       // 30% of requests drop
    static let offline = Self(failure: .notConnectedToInternet)
}
```

**Unit / integration tests** — inject directly, no app hook:
```swift
let config = URLSessionConfiguration.ephemeral
config.protocolClasses = [ThrottlingURLProtocol.self]
ThrottlingURLProtocol.conditions.withLock {
    $0 = .init(latency: 0.8, bytesPerSecond: 20_000, body: Data(#"{"ok":true}"#.utf8))
}
let session = URLSession(configuration: config)   // inject into code under test
```

**UI tests** — the harness lives in the app process, so gate it behind a launch argument the app reads at startup. The named profiles set no `body`, so the app's real requests are fetched and throttled; set a `body` to stub instead. Traffic outside the app's own `URLSession`s (SDKs with their own sessions, raw sockets) needs the OS-level paths (1–2), or the proxy below when its endpoint is configurable.
```swift
app.launchArguments += ["-NetworkProfile", "edge"]; app.launch()   // in the test

// app startup, test builds only (launch arguments land in UserDefaults):
let networkProfile: ThrottlingURLProtocol.Conditions? = {
    guard let name = UserDefaults.standard.string(forKey: "NetworkProfile") else { return nil }
    let profiles: [String: ThrottlingURLProtocol.Conditions] =
        ["edge": .edge, "3g": .threeG, "lte": .lte, "flaky": .flaky, "offline": .offline]
    assert(profiles[name] != nil, "unknown -NetworkProfile \(name)")
    return profiles[name]
}()
if let networkProfile {
    ThrottlingURLProtocol.conditions.withLock { $0 = networkProfile }
    URLProtocol.registerClass(ThrottlingURLProtocol.self)   // reaches URLSession.shared only
}

// wherever the app builds its own session from a configuration:
if networkProfile != nil {
    config.protocolClasses = [ThrottlingURLProtocol.self] + (config.protocolClasses ?? [])
}
```
Each request the harness handles is logged to subsystem `ThrottlingURLProtocol` as `handling <host><path> latency=… bps=… failureRate=… failure=… canned=…` (no query string, which can carry tokens), so you can confirm a launch was conditioned. Launch fresh, note the PID `simctl launch` prints, and read only that process's entries: `xcrun simctl spawn <udid> log show --start "<time before launch>" --predicate 'subsystem == "ThrottlingURLProtocol" AND processID == <pid>'` (measured in an iOS 27.3 simulator). For unit tests on the Mac, call `/usr/bin/log` by path: zsh's `log` builtin shadows it. `URLProtocol.registerClass` reaches `URLSession.shared` but not sessions built from `.default` or `.ephemeral` configurations (measured on macOS 27.3); those need the class in `protocolClasses`, and background sessions ignore `protocolClasses`. Pass-through fetches on its own session: the app session's delegate (redirect policy, authentication and server-trust challenges) and URL cache are bypassed, cookies are read from and written to `HTTPCookieStorage.shared` whatever storage the app session uses, and the whole real body arrives before the drip starts, so streaming responses don't stream. The app session's `httpAdditionalHeaders` and upload bodies (`upload(for:from:)`, `upload(for:fromFile:)`) arrive intact (measured on macOS 27.3). Only `http`/`https` requests are claimed. Injected failures happen before the request is sent, so "the server processed it but the response was lost" is never simulated.

### Proxy-level conditioning (toxiproxy) — optional, not bundled

When you must condition traffic the app's own `URLSession` doesn't own (an SDK or raw socket whose endpoint you can configure), or need connection-level behavior the in-app harness doesn't model (connection setup, upload throughput), route it through [toxiproxy](https://github.com/Shopify/toxiproxy) — a TCP proxy whose "toxics" inject latency, bandwidth caps, and timeouts. **Axiom does not ship it; it is an optional dependency you install.** Skills/agents reaching for it MUST first check and, if absent, say the proxy path is unavailable and fall back to the `URLProtocol` harness above if the app includes it (otherwise report that it needs adding) — never silently skip.

**Set up** the proxy, with no toxics yet:
```bash
if command -v toxiproxy-server &> /dev/null && command -v toxiproxy-cli &> /dev/null; then
  toxiproxy-cli list > /dev/null 2>&1 || { toxiproxy-server >| "$HOME/.axiom-toxiproxy.log" 2>&1 & echo $! >| "$HOME/.axiom-toxiproxy.pid"; }
  for i in 1 2 3 4 5 6 7 8 9 10; do toxiproxy-cli list > /dev/null 2>&1 && break; sleep 0.5; done
  toxiproxy-cli list > /dev/null 2>&1 || echo "toxiproxy-server did not start; see $HOME/.axiom-toxiproxy.log"
  toxiproxy-cli delete axiom_api > /dev/null 2>&1
  toxiproxy-cli create --listen localhost:26443 --upstream api.example.com:443 axiom_api
else
  echo "toxiproxy NOT installed - proxy conditioning unavailable until you install it."
  echo "  Install: brew install toxiproxy"
  echo "  Docs:    https://github.com/Shopify/toxiproxy  ·  https://formulae.brew.sh/formula/toxiproxy"
  echo "  Fallback: the in-process URLProtocol harness above, if the app includes it."
fi
```
toxiproxy relays only connections made to its listen address: replace `api.example.com:443` with the real host and port (`:80` or the backend's own port for plain HTTP) and point the app's (or SDK's) base URL at `localhost:26443`. A physical device can't reach `localhost` on the Mac, and the listener above binds only `127.0.0.1`: listen on `0.0.0.0:26443` instead (this exposes the proxy to the LAN) and use the Mac's LAN address. **Before adding toxics, make one request through the proxy and confirm the expected response**; if it fails, the proxy path doesn't work for this app (see the HTTPS caveat), and any slowness you measure later means nothing.

**Throttle:**
```bash
toxiproxy-cli toxic add -t latency -a latency=400 -a jitter=100 axiom_api
toxiproxy-cli toxic add -t bandwidth -a rate=30 axiom_api
toxiproxy-cli toxic add -t bandwidth -a rate=10 --upstream axiom_api
```
Flags go before the proxy name: `toxiproxy-cli` stops reading flags at the first plain argument, so `toxic add api -t …` fails with "Required argument 'type' was empty". `rate` is in KB/s. Toxics apply downstream (server to client) unless added with `--upstream`, so the second bandwidth toxic is what slows uploads. To change values, rerun the setup (it deletes `axiom_api`, toxics included), then this block. Before reporting a throttled result, confirm `toxiproxy-cli inspect axiom_api` lists the toxics and that the app's own connections go through the proxy: `lsof -nP -a -p <app-pid> -iTCP:26443` (`-a` is required; without it `lsof` matches any process or port).

**Tear down**, stopping the server only if the setup started it:
```bash
toxiproxy-cli delete axiom_api
P=$(cat "$HOME/.axiom-toxiproxy.pid" 2>/dev/null); ps -p "$P" -o command= 2>/dev/null | grep -q toxiproxy-server && { kill "$P"; while kill -0 "$P" 2>/dev/null; do sleep 0.2; done; }
rm -f "$HOME/.axiom-toxiproxy.pid"
```
Run one setup at a time per machine: the proxy name, port and PID file are shared, so a second concurrent run replaces the first run's proxy, and its teardown can stop the first run's server. The blocks carry no `#` comments, which interactive zsh would pass as arguments.

**HTTPS caveat:** toxiproxy forwards raw TCP, so it throttles encrypted bytes without MITM. But with the app pointed at `https://localhost:26443`, the TLS handshake and `Host` header carry `localhost`: default certificate validation fails, and a trust override isn't enough for CDN-fronted or virtual-hosted APIs, which can reject or misroute a request for the wrong host name (measured: HTTP 403 from one CDN). A root CA doesn't help either, because toxiproxy relays the real certificate. Clean cases are a plain-HTTP test backend, or a test backend you control that answers for the name the app connects to. For app traffic, prefer the `URLProtocol` path — no proxy, no certificate problem.

### Real-World Example: Photo Upload with Network Throttling

**❌ Without Network Conditioning**:
```swift
func testPhotoUpload() {
    app.buttons["Upload Photo"].tap()

    // Passes locally (fast network)
    XCTAssertTrue(app.staticTexts["Upload complete"].waitForExistence(timeout: 5))
}
// ✅ Passes locally, ❌ FAILS on 3G with timeout
```

**✅ With Network Conditioning**:
```swift
func testPhotoUploadOn3G() {
    let app = XCUIApplication()
    // Network Link Conditioner running (3G profile)
    app.launch()

    app.buttons["Upload Photo"].tap()

    // Increase timeout for 3G
    XCTAssertTrue(app.staticTexts["Upload complete"].waitForExistence(timeout: 30))

    // Verify no crash occurred (a crashed app is no longer running, and shows no alert)
    XCTAssertEqual(app.state, .runningForeground, "App should not crash on 3G")
}
```

**Key differences**:
- Longer timeout (30s instead of 5s)
- Check for crashes
- Run on slowest expected network

---

## Multi-Factor Testing: Device Size + Network Speed

### The Problem

Tests can pass on device A but fail on device B due to layout differences + network delays. **Multi-factor testing** catches these combinations.

**Common failure patterns**:
- ✅ iPhone 14 Pro (compact, fast network)
- ❌ iPad Pro 12.9 (large, 3G network) → crashes
- ✅ iPhone 15 (compact, LTE)
- ❌ iPhone 12 (older GPU, 3G) → timeout

### Running the same tests across devices

**Device is not a test-plan setting** — you select it with `-destination` at `xcodebuild` time (or in the scheme). Run one test plan against several destinations to cover the device matrix. **Network is not a test-plan setting either** — condition it externally (NLC or `dnctl`, above) for the run, or pass a launch argument to the in-app `URLProtocol` harness (a test plan configuration can supply its value; see the CI section below).

A test plan *configuration* varies launch arguments, environment variables, localization (language/region), simulated location, sanitizers, and code coverage — not device, not network.

**Device matrix via destinations** (device names: `xcrun simctl list devicetypes`):
```bash
for dest in \
  'platform=iOS Simulator,name=iPhone 18 Pro' \
  'platform=iOS Simulator,name=iPad Pro 13-inch (M5)' ; do
  xcodebuild test -scheme MyApp -testPlan UITests -destination "$dest"
done
```

To add a slow-network dimension, build first and throttle only the test run: `build-for-testing`, then NLC or method 2, then `test-without-building` (CI version below). ⚠️ Throttle the large device too, so layout differences and network delays get tested together.

### Programmatic Device-Specific Testing

```swift
import XCTest
import UIKit

@MainActor  // XCUIApplication is @MainActor-isolated; a stored default value needs the isolation
final class MultiFactorUITests: XCTestCase {
    private let app = XCUIApplication()

    private var deviceModel: String { UIDevice.current.model }

    // Larger/slower devices need longer waits — scale the timeout, never sleep.
    private var loadTimeout: TimeInterval {
        switch deviceModel {
        case "iPad" where app.windows.firstMatch.frame.width > 1000: return 30  // wide window: 13-inch iPad in portrait, any full-screen iPad in landscape
        case "iPhone": return 10
        default: return 15
        }
    }

    override func setUp() async throws {  // async override is @MainActor here; setUpWithError() is not
        continueAfterFailure = false
        app.launch()
    }

    func testListLoadingAcrossDevices() {
        app.buttons["Refresh"].tap()

        // Wait on a real condition with the device-scaled timeout. `count`
        // alone is read eagerly and would race the load.
        let firstCell = app.tables.cells.firstMatch
        XCTAssertTrue(
            firstCell.waitForExistence(timeout: loadTimeout),
            "List should load on \(deviceModel)"
        )

        // Still running (a crash terminates the app; it shows no alert)
        XCTAssertEqual(app.state, .runningForeground)
    }
}
```

### Real-World Example: iPad Pro + 3G Crash

**Scenario**: App works on iPhone 14, crashes on iPad Pro over 3G.

**Why it crashes**:
1. iPad Pro has larger layout (landscape)
2. 3G network is slow (latency 100ms+)
3. Images don't load in time, layout engine crashes
4. Single-device testing misses this combo

**Test that catches it**:
```swift
func testLargeLayoutOn3G() {
    let app = XCUIApplication()
    // Running with Network Link Conditioner on 3G profile
    app.launch()

    // iPad Pro: Large grid of images
    app.buttons["Browse"].tap()

    // Wait longer for images on slow network
    let firstImage = app.images["photoGrid-0"]
    XCTAssertTrue(
        firstImage.waitForExistence(timeout: 20),
        "First image must load on slow network"
    )

    // Verify grid loaded without crash
    // matching(_:) takes an NSPredicate (matching(identifier:) takes a String)
    let loadedCount = app.images.matching(NSPredicate(format: "identifier BEGINSWITH 'photoGrid'")).count
    XCTAssertGreaterThan(loadedCount, 5, "Multiple images should load on 3G")

    // Still running (no crash)
    XCTAssertEqual(app.state, .runningForeground, "App should not crash on large device + slow network")
}
```

### Running Multi-Factor Tests in CI

`xcodebuild` tests every `-destination` you pass in one run, several simulators at once (`-maximum-concurrent-test-simulator-destinations` caps it), but always on **whatever network the host currently has**. In GitHub Actions, run method 2 as separate steps and restore the network in an `if: always()` step. That step runs after a failure, a cancel or a timeout (not after a force-cancel, a lost runner or a host crash); a shell `trap` is less reliable, because bash defers it until the running `xcodebuild` exits and a cancelled job is killed first.
```yaml
- name: Build for testing
  run: xcodebuild build-for-testing -scheme MyApp -testPlan UITests -destination 'generic/platform=iOS Simulator'
- name: Throttle network (3G-like)
  run: |
    sudo -n true || { echo 'needs passwordless sudo for pfctl and dnctl'; exit 1; }
    sudo pfctl -s dummynet | grep -q 'dummynet-anchor "com.apple/\*"' || { echo 'no com.apple/* dummynet anchor: throttling would do nothing'; exit 1; }
    [ -z "$(sudo dnctl pipe show 61001 61002 2>/dev/null)" ] || { echo 'pipe 61001 or 61002 already in use'; exit 1; }
    curl -s -o /dev/null https://www.apple.com/ || true
    base=$(curl -s -o /dev/null -w '%{time_connect}' https://www.apple.com/)
    touch "$RUNNER_TEMP/axiom-nlc.owned"
    sudo dnctl pipe 61001 config bw 780Kbit/s delay 100
    sudo dnctl pipe 61002 config bw 330Kbit/s delay 100
    printf 'no dummynet quick on lo0 all\ndummynet in quick all pipe 61001\ndummynet out quick all pipe 61002\n' | sudo pfctl -a com.apple/axiom-nlc -f -
    sudo pfctl -E 2>&1 | sed -n 's/^Token : //p' > "$RUNNER_TEMP/axiom-nlc.token"
    [ -s "$RUNNER_TEMP/axiom-nlc.token" ] || { echo 'no pf enable token captured'; exit 1; }
    slow=$(curl -s -o /dev/null -w '%{time_connect}' https://www.apple.com/)
    awk -v b="$base" -v s="$slow" 'BEGIN { exit !(s > b + 0.15) }' || { echo "not throttled: connect ${base}s -> ${slow}s"; exit 1; }
- name: UI tests (throttled)
  run: |
    xcodebuild test-without-building -scheme MyApp -testPlan UITests \
      -destination 'platform=iOS Simulator,name=iPhone 18 Pro' \
      -destination 'platform=iOS Simulator,name=iPad Pro 13-inch (M5)'
- name: Restore network
  if: always()
  run: |
    [ -e "$RUNNER_TEMP/axiom-nlc.owned" ] || exit 0
    printf '' | sudo pfctl -a com.apple/axiom-nlc -f - || echo '::warning::pf anchor flush failed'
    if [ -s "$RUNNER_TEMP/axiom-nlc.token" ]; then sudo pfctl -X "$(cat "$RUNNER_TEMP/axiom-nlc.token")" || echo '::warning::pf token release failed'; fi
    sudo dnctl pipe delete 61001 61002 || echo '::warning::dnctl pipe delete failed'
    rm -f "$RUNNER_TEMP/axiom-nlc.owned" "$RUNNER_TEMP/axiom-nlc.token"
```
The `.owned` marker keeps the restore step from deleting pipes this job never configured (another job's, when the in-use check stopped it). The first `curl` warms DNS so both timings measure the connection. Throttling is machine-wide: every job on that Mac runs throttled meanwhile, so give throttled jobs a dedicated self-hosted runner (a `concurrency:` group covers only one repository). Put artifact uploads after Restore. CI needs passwordless `sudo` for `pfctl` and `dnctl`: GitHub-hosted macOS runners have it; on a self-hosted runner without a sudoers entry, the throttle step stops at its first line. If the in-use check fails on a self-hosted runner, a missed restore left the host throttled: run method 2's teardown there, taking the token from `sudo pfctl -s References`. Verified on macOS 27.3; on other versions the anchor and throttling checks stop the step instead of running unthrottled.

**Result**: Catch device-specific + slow-network crashes before App Store submission. Hosted CI that disallows `sudo` (e.g. Xcode Cloud) can't shape the network this way — add a test plan configuration that sets an environment variable, have the UI test forward it only when set (`if let p = ProcessInfo.processInfo.environment["NETWORK_PROFILE"] { app.launchArguments += ["-NetworkProfile", p] }`), and let the `URLProtocol` harness above throttle the app's own requests to the real backend (not traffic outside its `URLSession`s), condition on a physical device, or drop the network dimension there.

---

## Testing Resizable Apps

At 27 every window resizes continuously — iPhone included — so the test matrix is **dimensions and transitions, not device models**. A device list covers points; resizing sweeps the space between them.

### The dimension matrix

Cover at minimum: narrow portrait-shaped, narrow landscape-shaped, very short and wide, tall and narrow, regular-width squarish, full-window, and a small floating window — plus the *transitions* between them while scrolling, editing text, playing media, and with a presentation up (state must survive; the per-state-type mechanisms live in axiom-swiftui (skills/layout.md, State Survives the Transition)).

### What automates, what doesn't

| Dimension | Path |
|---|---|
| Localization length + RTL | launch arguments (below) — fully automatable in XCUITest |
| Dynamic Type sizes | `setup.accessibilityOverrides` in an axui simulator session. Verify the setting and its restoration. See axiom-tools (skills/axui-ref.md) |
| Orientation | `XCUIDevice.shared.orientation` in tests |
| Continuous free resize | Use `axui resize sweep` on a supported simulator (`OS27`) for effective geometry, scoped screenshots and assertions. Older runtimes use device and orientation fixtures. Reach for `devicectl device appResize` for raw control or Device Hub resize mode for manual exploration. See axiom-tools (skills/axui-ref.md) |
| Multi-window | no direct XCUITest API — exercise through the UI (drag out a second window) or verify per-scene state isolation in unit tests of the model |
| iPhone Mirroring | real hardware only — Apple's guidance is to validate on actual Mirroring after simulator iteration (WWDC 2026-278); the Mirroring-specific behaviors to check (indirect-input translation, companion-auth fallback) are in axiom-uikit (skills/uikit-modernization.md) |

### RTL and pseudolocalization launch arguments

All Apple-documented; pass per scheme (Options tab: App Language pseudolanguages) or per test:

```swift
let app = XCUIApplication()
app.launchArguments += ["-NSDoubleLocalizedStrings", "YES"]      // double-length strings
app.launchArguments += ["-AppleTextDirection", "YES",
                        "-NSForceRightToLeftWritingDirection", "YES"]  // forced RTL
app.launchArguments += ["-AppleLanguages", "(ar)", "-AppleLocale", "ar_SA"]  // real locale
app.launch()
```

`-NSShowNonLocalizedStrings YES` surfaces untranslated keys; `-NSShowNonLocalizableStrings YES` surfaces hardcoded ones. Run the layout-critical flows once double-length and once RTL — a layout that breaks only when German strings run longer, often by about a third, is a real regression a device-model matrix never catches.

---

## Simulator control from CI: devicectl

`devicectl` drives simulators and physical devices through one `-d <udid>` interface with a stable `--json-output`, so the same script drives a real iPhone in the dev loop and a simulator in CI with no branching. **Parse `--json-output <path>`, never stdout** — devicectl guarantees the JSON file is stable across releases; its stdout is not. CI order is unchanged at the front: simctl or `xcodebuild` boots the sim → devicectl configures it → run tests.

The full reference — the tool map (Device Hub / devicectl / simctl / axui vs the Xcode-bound mcpbridge), the devicectl-vs-simctl division of labor, the verified simulator-capable subcommand matrix, and the `CoreDeviceError 1001` "device-only on a sim" cases — lives in `axiom-tools (skills/device-control-ref.md)`. A typical test use is Face ID:

### Face ID in CI (verified end-to-end on a simulator)

simctl has **no** biometric command. devicectl makes it a CI primitive:

```bash
SIM=$(xcrun simctl list devices booted | grep -Eo '[0-9A-F-]{36}' | head -1)

xcrun devicectl device settings biometrics -d "$SIM" --enable    # enroll
xcrun devicectl device simulate biometrics -d "$SIM" --success   # match (use --failure for the reject path)
# … run the XCUITest that asserts the unlocked state …
xcrun devicectl device settings biometrics -d "$SIM" --disable   # restore
```

The flags are `--success` / `--failure` (mutually exclusive) — **not** `--match`.

For the in-test (in-process) counterpart to this out-of-process control — `XCUIDevice.shared.orientation` / `.location` set inside the test — see [Setup Device State](#setup-device-state) above. devicectl configures the sim *around* the run; XCUIDevice configures it *from inside* the run.

---

## Debugging Crashes Revealed by UI Tests

### Overview

UI tests sometimes reveal crashes that don't happen in manual testing. **Key insight** Automated tests run faster, interact with app differently, and can expose concurrency/timing bugs.

**When crashes happen**:
- ❌ Manual testing: Can't reproduce (works when you run it)
- ✅ UI Test: Crashes every time (automated repetition finds race condition)

### Recognizing Test-Revealed Crashes

**Signs in test output**:
```
Failing test: testPhotoUpload
MyApp crashed in -[PhotoViewController reloadPhotos:]
```

**Video shows**: App visibly crashes (black screen, immediate termination).

### Systematic Debugging Approach

#### Step 1: Capture Crash Details

**Enable detailed logging**:
```swift
@MainActor override func setUp() async throws {  // XCUI is main-actor isolated
    let app = XCUIApplication()

    // Enable all logging (configure via launchEnvironment before launch())
    app.launchEnvironment = [
        "OS_ACTIVITY_MODE": "debug"
    ]

    app.launch()
}
```

#### Step 2: Reproduce Locally

```swift
func testReproduceCrash() {
    let app = XCUIApplication()
    app.launch()

    // Run exact sequence that causes crash
    app.buttons["Browse"].tap()
    app.buttons["Photo Album"].tap()
    app.buttons["Select All"].tap()
    app.buttons["Upload"].tap()

    // Should crash here
    let uploadButton = app.buttons["Upload"]
    XCTAssertFalse(uploadButton.exists, "App crashed (expected)")

    // Don't assert - just let it crash and read logs
}
```

**Run test with Console logs visible**:
- Xcode: View → Debug Area → Activate Console
- Watch for exception messages

#### Step 3: Analyze Crash Logs

**Locations**:
1. Xcode Console (real-time, less detail)
2. `~/Library/Logs/DiagnosticReports/*.ips` (full crash reports on current macOS)
3. Device Settings → Privacy & Security → Analytics & Improvements → Analytics Data

For parsing and symbolicating `.ips`/MetricKit/`.crash` reports, use Axiom's `axsym` tool or the crash-analyzer agent instead of reading them by hand.

**Look for**:
- Thread that crashed
- Exception type (EXC_BAD_ACCESS, EXC_CRASH, etc.)
- Stack trace showing which method crashed

**Example crash log**:
```
Exception Type: EXC_BAD_ACCESS (SIGSEGV)
Exception Codes: KERN_INVALID_ADDRESS at 0x0000000000000000
Thread 0 Crashed:
0  MyApp    0x0001a234 -[PhotoViewController reloadPhotos:] + 234
1  MyApp    0x0001a123 -[PhotoViewController viewDidLoad] + 180
```

**This tells us**:
- Crash in `PhotoViewController.reloadPhotos(_:)`
- Likely null pointer dereference
- Called from `viewDidLoad`

#### Step 4: Connection to Swift Concurrency Issues

**When the app crashes during a UI test, read its crash log and check early for a concurrency bug in the app** (not specific to UI testing). Reference related skills:

```swift
// ✅ CORRECT: UIViewController is already @MainActor-isolated, so a Task
// started in viewDidLoad runs on the main actor and resumes there after the
// await — no per-property @MainActor and no MainActor.run hop needed. There is
// no race here. A real violation is a nonisolated entry point that touches the
// same state — the compiler rejects it ("main actor-isolated instance method
// 'reloadPhotos()' cannot be called from outside of the actor").
class PhotoViewController: UIViewController {
    var photos: [Photo] = []

    override func viewDidLoad() {
        super.viewDidLoad()

        Task {
            let newPhotos = await fetchPhotos()  // suspends, resumes on MainActor
            self.photos = newPhotos
            reloadPhotos()  // ✅ Safe — still on the main actor
        }
    }
}
```

**For deep crash analysis**: See `axiom-concurrency` (swift-concurrency reference) for @MainActor patterns and `axiom-performance (skills/memory-debugging.md)` skill for thread-safety issues.

#### Step 5: Add Crash-Prevention Tests

**After fixing**:
```swift
func testPhotosLoadWithoutCrash() {
    let app = XCUIApplication()
    app.launch()

    // Rapid fire interactions that previously caused crash
    app.buttons["Browse"].tap()
    app.buttons["Photo Album"].tap()

    // Load should complete without crash
    let photoGrid = app.otherElements["photoGrid"]
    XCTAssertTrue(photoGrid.waitForExistence(timeout: 10))

    // Still running (no crash)
    XCTAssertEqual(app.state, .runningForeground)
}
```

#### Step 6: Stress Test to Verify Fix

```swift
func testPhotosLoadUnderStress() {
    let app = XCUIApplication()
    app.launch()

    // Repeat the crash-causing action multiple times
    for iteration in 0..<10 {
        app.buttons["Browse"].tap()

        // Wait for load
        let grid = app.otherElements["photoGrid"]
        XCTAssertTrue(grid.waitForExistence(timeout: 10), "Iteration \(iteration)")

        // Go back
        app.navigationBars.buttons["Back"].tap()
        app.buttons["Refresh"].tap()
    }

    // Completed without crash — assert a real end state, not `true`
    XCTAssertTrue(app.otherElements["photoGrid"].exists, "Grid should survive 10 navigation cycles")
    XCTAssertEqual(app.state, .runningForeground, "App still running after stress loop")
}
```

### Prevention Checklist

#### Before releasing
- [ ] Run UI tests on slowest network (3G)
- [ ] Run on largest device (iPad Pro)
- [ ] Run on the oldest device your deployment target supports
- [ ] Record video of test runs (saves debugging time)
- [ ] Check for crashes in logs
- [ ] Run stress tests (10x repeated actions)
- [ ] Verify UI-state mutations run on the main actor
- [ ] Check for race conditions in async code

---

## Resources

**WWDC**: 2025-344, 2024-10179, 2023-10278, 2023-10175, 2023-10035, 2022-110361

**Docs**: /xctest, /xcuiautomation/recording-ui-automation-for-testing, /xctest/xctwaiter, /accessibility/delivering_an_exceptional_accessibility_experience, /accessibility/performing-accessibility-testing-for-your-app

**Note**: This skill focuses on reliability patterns and Recording UI Automation. For TDD workflow, see superpowers:test-driven-development.
