
# Background Processing Reference

Complete API reference for iOS background execution, with code examples from WWDC sessions.

**Related skills**: `skills/background-processing.md` (decision trees, patterns), `skills/background-processing-diag.md` (troubleshooting)

---

## Part 1: BGTaskScheduler Registration

### Info.plist Configuration

```xml
<!-- Required: List all task identifiers -->
<key>BGTaskSchedulerPermittedIdentifiers</key>
<array>
    <string>com.yourapp.refresh</string>
    <string>com.yourapp.maintenance</string>
    <!-- Wildcard for continued processing tasks; the prefix must start with your bundle ID -->
    <string>com.yourapp.export.*</string>
</array>

<!-- Required: Enable background modes -->
<key>UIBackgroundModes</key>
<array>
    <!-- For BGAppRefreshTask -->
    <string>fetch</string>
    <!-- For BGProcessingTask -->
    <string>processing</string>
</array>
```

### Register Handler

```swift
import BackgroundTasks

func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
) -> Bool {

    // Register BEFORE returning from didFinishLaunching
    BGTaskScheduler.shared.register(
        forTaskWithIdentifier: "com.yourapp.refresh",
        using: .main  // This closure is @MainActor (it's formed in an app delegate method)
    ) { task in
        self.handleAppRefresh(task: task as! BGAppRefreshTask)
    }

    BGTaskScheduler.shared.register(
        forTaskWithIdentifier: "com.yourapp.maintenance",
        using: .main
    ) { task in
        self.handleMaintenance(task: task as! BGProcessingTask)
    }

    return true
}
```

**Parameters**:
- `forTaskWithIdentifier`: Must match Info.plist exactly (case-sensitive)
- `using`: DispatchQueue for handler callback; nil = the system creates a serial background queue. In the Swift 6 language mode, a closure formed in a `@MainActor` method traps when a background queue calls it, so pass `.main` there or form the closure in a `nonisolated` context. With `.main` the handler runs on the main thread, and a `Task` it starts from `@MainActor` code stays on the main actor: set the expiration handler, start a `Task`, and have it await a `@concurrent` function for heavy work
- `launchHandler`: Called when task is launched; receives BGTask subclass

### Registration Timing

From WWDC 2019-707:
> "You do this by registering a launch handler **before your application finishes launching**"

Register in:
- ✅ `application(_:didFinishLaunchingWithOptions:)` before `return true`
- ❌ Not in viewDidLoad, button handlers, or async callbacks

---

## Part 2: BGAppRefreshTask

### Purpose

Keep app content fresh throughout the day. System launches app based on **user usage patterns**.

### Runtime

~30 seconds (same as legacy background fetch)

### Scheduling

```swift
func scheduleAppRefresh() {
    let request = BGAppRefreshTaskRequest(identifier: "com.yourapp.refresh")

    // earliestBeginDate = MINIMUM delay (not exact time)
    // System decides actual time based on usage patterns
    request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)

    do {
        try BGTaskScheduler.shared.submit(request)
    } catch BGTaskScheduler.Error.notPermitted {
        // Missing UIBackgroundModes entry, identifier not in
        // BGTaskSchedulerPermittedIdentifiers, or user denied background launches
    } catch BGTaskScheduler.Error.tooManyPendingTaskRequests {
        // Over the limit: 1 refresh and 10 processing requests pending in total
    } catch BGTaskScheduler.Error.unavailable {
        // Background App Refresh off in Settings, or running in Simulator
    } catch {
        print("Schedule failed: \(error)")
    }
}

// Schedule when the scene enters background (UIWindowSceneDelegate; applicationDidEnterBackground(_:)
// is deprecated and never called once scenes are adopted; in SwiftUI, use scenePhase == .background)
func sceneDidEnterBackground(_ scene: UIScene) {
    scheduleAppRefresh()
}
```

#### Async submission OS27

The 27 SDKs add an asynchronous submit and deprecate the synchronous `submit(_:)` ("Use -submitTaskRequest:completionHandler: (Swift: submitTaskRequest(_:completionHandler:), or 'try await submitTaskRequest(_:)') to capture all error conditions"):

```swift
@concurrent func submitAppRefresh() async throws {
    let request = BGAppRefreshTaskRequest(identifier: "com.yourapp.refresh")
    request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
    try await BGTaskScheduler.shared.submitTaskRequest(request)
}
```

The same `BGTaskScheduler.Error` cases apply — including the 26-era `immediateRunIneligible` ("immediate run not eligible due to system conditions"), which Apple's header lists among the errors the new method reports. iOS / tvOS 27 (`submitTaskRequest(_:completionHandler:)` is `API_UNAVAILABLE(watchos)`). The completion handler may be invoked on an arbitrary queue after an arbitrary delay, and Apple's header says not to call `submitTaskRequest` itself from the main thread or performance-critical contexts. `await` alone doesn't satisfy that: from a `@MainActor` method (an app delegate's, say) the call still starts on the main thread. So does one inside a plain `nonisolated` async function called from there when Approachable Concurrency is on, the default in new Xcode projects. `@concurrent` moves it off.

### Handler

```swift
@preconcurrency import BackgroundTasks  // BGTask is not Sendable-annotated

func handleAppRefresh(task: BGAppRefreshTask) {
    // 1. Set expiration handler FIRST. @Sendable: it can be called on a background queue
    task.expirationHandler = { @Sendable [weak self] in
        Task { @MainActor in self?.currentOperation?.cancel() }
    }

    // 2. Schedule NEXT refresh (continuous pattern)
    scheduleAppRefresh()

    // 3. Perform work
    let operation = fetchLatestContentOperation()
    currentOperation = operation

    operation.completionBlock = {
        // 4. Signal completion (REQUIRED)
        task.setTaskCompleted(success: !operation.isCancelled)
    }

    operationQueue.addOperation(operation)
}
```

### BGAppRefreshTaskRequest Properties

| Property | Type | Description |
|----------|------|-------------|
| `identifier` | String | Must match Info.plist |
| `earliestBeginDate` | Date? | Minimum delay before execution |

---

## Part 3: BGProcessingTask

### Purpose

Deferrable maintenance work (database cleanup, ML training, backups). Runs at **system-friendly times**, only while the device is idle: typically overnight when charging. The system terminates it when the user starts using the device.

### Runtime

Several minutes (significantly longer than refresh tasks)

### Scheduling with Constraints

```swift
func scheduleMaintenanceIfNeeded() {
    // Only schedule if work is needed
    guard Date().timeIntervalSince(lastMaintenanceDate) > 7 * 24 * 3600 else {
        return
    }

    let request = BGProcessingTaskRequest(identifier: "com.yourapp.maintenance")

    // CRITICAL for CPU-intensive work
    request.requiresExternalPower = true

    // Optional: Need network for cloud sync
    request.requiresNetworkConnectivity = true

    // earliestBeginDate is a floor, not a schedule: the system will not start
    // sooner, and attempts to fulfil the request within the next two days as long
    // as the user has used your app within the past week
    // request.earliestBeginDate = ...

    do {
        try BGTaskScheduler.shared.submit(request)
    } catch {
        print("Schedule failed: \(error)")
    }
}
```

### Handler with Progress Checkpointing

```swift
@preconcurrency import BackgroundTasks  // BGTask is not Sendable-annotated

func handleMaintenance(task: BGProcessingTask) {
    let work = Task {
        var finished = 0
        for item in workItems {
            guard !Task.isCancelled else { break }  // Expired — the last checkpoint stands

            await processItem(item)
            finished += 1
            saveProgress()  // Checkpoint after each item
        }

        task.setTaskCompleted(success: finished == workItems.count)
    }

    task.expirationHandler = { @Sendable in work.cancel() }
}
```

### BGProcessingTaskRequest Properties

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `identifier` | String | — | Must match Info.plist |
| `earliestBeginDate` | Date? | nil | Minimum delay |
| `requiresNetworkConnectivity` | Bool | false | Wait for network |
| `requiresExternalPower` | Bool | false | Wait for charging |

### CPU Monitor Disabling

> "For the first time ever, we're giving you the ability to turn that off for the duration of your processing task so you can take full advantage of the hardware while the device is plugged in."

When `requiresExternalPower = true`, CPU Monitor (which normally terminates CPU-heavy background apps) is disabled.

---

## Part 4: BGContinuedProcessingTask

### Purpose

Continue **user-initiated work** after app backgrounds, with system UI showing progress. From WWDC 2025-227. `BGContinuedProcessingTask`, `BGContinuedProcessingTaskRequest`, its `SubmissionStrategy` and `Resources` are all `API_UNAVAILABLE(watchos)` (and unavailable on macOS, tvOS, visionOS and Mac Catalyst) — including in the 27 SDKs, which do not extend them to the watch.

**NOT for**: Automatic tasks, maintenance, syncing — user must explicitly initiate.

### Use Cases

- Photo/video export
- Publishing content
- Updating connected accessories
- File compression

### Info.plist (Wildcard Pattern)

```xml
<key>BGTaskSchedulerPermittedIdentifiers</key>
<array>
    <!-- Wildcard for dynamic suffix; the prefix must start with your bundle ID -->
    <string>com.yourapp.export.*</string>
</array>
```

### Dynamic Registration

Unlike other tasks, register **when user initiates action**, with a new suffix for each job (registering the same identifier twice kills the app):

```swift
func userTappedExportButton() {
    let identifier = "com.yourapp.export.\(UUID().uuidString)"

    // Register dynamically
    BGTaskScheduler.shared.register(
        forTaskWithIdentifier: identifier,
        using: .main
    ) { task in
        let continuedTask = task as! BGContinuedProcessingTask
        self.handleExport(task: continuedTask)
    }

    // Submit immediately
    submitExportRequest(identifier: identifier)
}
```

### Submission with Progress UI

```swift
func submitExportRequest(identifier: String) {
    let request = BGContinuedProcessingTaskRequest(
        identifier: identifier,
        title: "Exporting Photos",           // Shown in system UI
        subtitle: "0 of 100 photos complete"  // Shown in system UI
    )

    // Strategy: .fail = reject if can't start now; .queue = queue (default)
    request.strategy = .fail

    do {
        try BGTaskScheduler.shared.submit(request)
    } catch {
        // Show error — can't run in background now
        showError("Cannot export in background right now")
    }
}
```

### Handler with Mandatory Progress Reporting

```swift
@preconcurrency import BackgroundTasks  // BGTask is not Sendable-annotated

func handleExport(task: BGContinuedProcessingTask) {
    // MANDATORY: Report progress
    // Tasks with no progress updates are AUTO-EXPIRED
    task.progress.totalUnitCount = Int64(photos.count)
    task.progress.completedUnitCount = 0

    let work = Task {
        var finished = 0
        for photo in photos {
            guard !Task.isCancelled else { break }

            await exportPhoto(photo)
            finished += 1

            // Update progress — system displays to user
            task.progress.completedUnitCount = Int64(finished)
        }

        task.setTaskCompleted(success: finished == photos.count)
    }

    // Also called when the user cancels from the system UI
    task.expirationHandler = { @Sendable in work.cancel() }
}
```

If the user closes the app in the app switcher, the system cancels its running tasks and the app gets no indication of it.

### BGContinuedProcessingTaskRequest Properties

| Property | Type | Description |
|----------|------|-------------|
| `identifier` | String | With wildcard, can have dynamic suffix |
| `title` | String | Shown in system progress UI |
| `subtitle` | String | Shown in system progress UI |
| `strategy` | SubmissionStrategy | `.fail` or `.queue` (default) |
| `requiredResources` | Resources | `.gpu` for background GPU work (default: none) |

`earliestBeginDate` is ignored for this request type.

### Strategy Options

```swift
// .fail — Reject if can't start immediately
request.strategy = .fail

// .queue — Queue if can't start (default)
// Task may run later
```

### GPU Access

Background GPU work needs the `com.apple.developer.background-tasks.continued-processing.gpu` entitlement (without it the submission is rejected), a device that supports it, and a request that asks for it:

```swift
// Check if GPU available for background task
let supportedResources = BGTaskScheduler.supportedResources
if supportedResources.contains(.gpu) {
    request.requiredResources = .gpu
}
```

### Neural Engine Access `OS27`

Any Neural Engine work while the app is in the background, inside a continued processing task or not, needs the `com.apple.developer.background-tasks.continued-processing.inference` entitlement (Core ML, Core AI, MPS Graph). Apple doesn't say what happens without it, so don't count on a CPU fallback. See axiom-ai (skills/coreml-deployment.md).

---

## Part 5: beginBackgroundTask

### Purpose

Finish critical work (~30 seconds) when app transitions to background. For state saving, completing uploads. For work a user action starts, call it when the work starts rather than on entering the background, which shortens the time before suspension (WWDC 2019-707).

### Basic Pattern

```swift
var backgroundTaskID: UIBackgroundTaskIdentifier = .invalid

// UIWindowSceneDelegate (applicationDidEnterBackground(_:) is deprecated and never called once
// scenes are adopted); the SwiftUI equivalent follows below.
func sceneDidEnterBackground(_ scene: UIScene) {
    backgroundTaskID = UIApplication.shared.beginBackgroundTask(withName: "Save State") {
        // Expiration handler — clean up immediately
        self.saveProgress()
        UIApplication.shared.endBackgroundTask(self.backgroundTaskID)
        self.backgroundTaskID = .invalid
    }

    // Do critical work
    saveEssentialState { [weak self] in
        guard let self = self,
              self.backgroundTaskID != .invalid else { return }

        // End task AS SOON AS work completes
        UIApplication.shared.endBackgroundTask(self.backgroundTaskID)
        self.backgroundTaskID = .invalid
    }
}
```

### Key Points

- Call `endBackgroundTask` immediately when done — don't wait for expiration
- Failing to end may cause system to terminate app
- ~30 seconds max, not guaranteed
- Use for finalization, not ongoing work

### SwiftUI / SceneDelegate

```swift
.onChange(of: scenePhase) { _, newPhase in
    if newPhase == .background {
        startBackgroundTask()
    }
}
```

---

## Part 6: Background URLSession

### Purpose

Large downloads/uploads that continue **even after the system terminates the app**. Work handed off to system daemon. If the user force-quits the app, the system cancels the session's transfers and doesn't relaunch the app; transfers can begin again only after the user opens it.

### Configuration

```swift
lazy var backgroundSession: URLSession = {
    let config = URLSessionConfiguration.background(
        withIdentifier: "com.yourapp.downloads"
    )

    // App relaunched when task completes
    config.sessionSendsLaunchEvents = true

    // System chooses optimal time (WiFi, charging)
    config.isDiscretionary = true

    // Timeout for requests (not the download itself)
    config.timeoutIntervalForRequest = 60

    return URLSession(configuration: config, delegate: self, delegateQueue: nil)
}()
```

### Starting Download

```swift
func downloadFile(from url: URL) {
    let task = backgroundSession.downloadTask(with: url)
    task.resume()
    // Work continues if the system suspends or terminates the app
}
```

### AppDelegate Handler

```swift
var backgroundSessionCompletionHandler: (() -> Void)?

func application(
    _ application: UIApplication,
    handleEventsForBackgroundURLSession identifier: String,
    completionHandler: @escaping () -> Void
) {
    // Store — call after all events processed
    backgroundSessionCompletionHandler = completionHandler

    // After a relaunch, recreate the session with the same identifier (here by touching the
    // lazy property), or its delegate methods are never called
    _ = backgroundSession
}
```

### URLSessionDelegate Implementation

```swift
// nonisolated: a nil delegateQueue calls these on a background queue, and app delegates are @MainActor
extension AppDelegate: URLSessionDelegate, URLSessionDownloadDelegate {

    nonisolated func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didFinishDownloadingTo location: URL
    ) {
        // MUST move file immediately — temp location deleted after return
        let destination = getDestinationURL(for: downloadTask)
        try? FileManager.default.moveItem(at: location, to: destination)
    }

    nonisolated func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        // All events processed — call stored completion handler
        DispatchQueue.main.async {
            self.backgroundSessionCompletionHandler?()
            self.backgroundSessionCompletionHandler = nil
        }
    }
}
```

### Configuration Properties

| Property | Default | Description |
|----------|---------|-------------|
| `sessionSendsLaunchEvents` | true | Relaunch app on completion |
| `isDiscretionary` | false | Wait for optimal conditions |
| `allowsCellularAccess` | true | Allow cellular network |
| `allowsExpensiveNetworkAccess` | true | Allow expensive networks |
| `allowsConstrainedNetworkAccess` | true | Allow Low Data Mode |

---

## Part 7: Testing Background Tasks

Test on a device. Simulator doesn't support background processing (`submit` throws `.unavailable`), and "The debug functions work only on devices."

### LLDB Debugging Commands

These are private functions: use them only in the debugger, because referencing them in an app you submit is cause for App Store rejection. Pause the app after a successful `submit`, then execute:

```lldb
// Trigger task launch
e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"com.yourapp.refresh"]

// Trigger task expiration
e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateExpirationForTaskWithIdentifier:@"com.yourapp.refresh"]
```

### Testing Workflow

1. Set one breakpoint after the `submit` call and one in the task handler
2. Run on a device and send the app to the background, so the first breakpoint pauses it
3. Execute simulate launch command (it launches only a request that's pending)
4. Resume — the handler breakpoint should hit
5. While paused in the handler, execute simulate expiration and resume — the expiration handler should run

### Console Logging

Filter Console.app:

```
subsystem:com.apple.BackgroundTasks
```

### getPendingTaskRequests

Check what's scheduled:

```swift
BGTaskScheduler.shared.getPendingTaskRequests { requests in
    for request in requests {
        print("Pending: \(request.identifier)")
        print("  Earliest: \(request.earliestBeginDate ?? Date())")
    }
}
```

---

## Part 8: Throttling & System Constraints

### The 7 Scheduling Factors

| Factor | How to Check | Impact |
|--------|--------------|--------|
| Critically Low Battery | Battery very low (no threshold published) | Discretionary work paused |
| Low Power Mode | `ProcessInfo.isLowPowerModeEnabled` | Limited activity |
| App Usage | User opens app frequently? | Higher priority; gates background pushes too |
| App Switcher | Not swiped away? | Swiped = no background |
| Background App Refresh | `backgroundRefreshStatus` | Off = no refresh, processing, or background-push launches; `submit` throws |
| System Budgets | Many recent launches? | Budget depletes, refills daily |
| Rate Limiting | Requests too frequent? | System spaces launches |

### Checking Constraints

```swift
// Low Power Mode
if ProcessInfo.processInfo.isLowPowerModeEnabled {
    // Reduce background work
}

// Listen for changes. Store the AnyCancellable: releasing it ends the subscription
powerStateObserver = NotificationCenter.default.publisher(for: .NSProcessInfoPowerStateDidChange)
    .sink { _ in
        // Adapt behavior
    }

// Background App Refresh status
switch UIApplication.shared.backgroundRefreshStatus {
case .available:
    break  // Can schedule tasks
case .denied:
    break  // User disabled — prompt in Settings
case .restricted:
    break  // MDM or parental controls — cannot enable
@unknown default:
    break
}
```

### Thermal State

```swift
switch ProcessInfo.processInfo.thermalState {
case .nominal:
    break  // Normal operation
case .fair:
    break  // Reduce intensive work
case .serious:
    break  // Minimize all background activity
case .critical:
    break  // Stop non-essential work immediately
@unknown default:
    break
}

thermalStateObserver = NotificationCenter.default.publisher(for: ProcessInfo.thermalStateDidChangeNotification)
    .sink { _ in
        // Respond to thermal changes
    }
```

---

## Part 9: Push Notifications for Background

### Silent Push Payload

```json
{
    "aps": {
        "content-available": 1
    },
    "custom-data": "your-payload"
}
```

### APNs Headers

```
apns-push-type: background
apns-priority: 5   // Always 5 for this push type; 10 is an error
```

### Handler

```swift
func application(
    _ application: UIApplication,
    didReceiveRemoteNotification userInfo: [AnyHashable: Any],
    fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
) {
    guard userInfo["aps"] as? [String: Any] != nil else {
        completionHandler(.noData)
        return
    }

    Task {
        do {
            let hasNewData = try await fetchLatestData()
            completionHandler(hasNewData ? .newData : .noData)
        } catch {
            completionHandler(.failed)
        }
    }
}
```

### Rate Limiting Behavior

> "The number of background notifications allowed by the system depends on current conditions, but don't try to send more than two or three per hour."

Silent pushes are rate-limited — the system may delay delivery and may throttle it when the total becomes excessive, and Apple advises against sending more than two or three per hour. Don't expect launch on every push.

### App Usage Gates Background Pushes

Background pushes "will not be delivered to the app at all if the user has not launched the app for a while" (Apple DTS, 2024). This supersedes WWDC 2020-10063's "does not gate background pushes based on app usage". The Background App Refresh switch and force-quit gate them too.

---

## Part 10: SwiftUI Integration

### backgroundTask Modifier

```swift
@main
struct MyApp: App {
    @Environment(\.scenePhase) var scenePhase

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase == .background {
                scheduleAppRefresh()
            }
        }
        // App refresh handler
        .backgroundTask(.appRefresh("com.yourapp.refresh")) {
            scheduleAppRefresh()  // Schedule next (a nonisolated function; anything main-actor isolated needs `await`)
            await fetchLatestContent()
            // Task completes when closure returns (no setTaskCompleted needed)
        }
        // Background URLSession handler
        .backgroundTask(.urlSession("com.yourapp.downloads")) {
            await processDownloadedFiles()
        }
    }
}
```

### Cancellation with Swift Concurrency

```swift
.backgroundTask(.appRefresh("com.yourapp.refresh")) {
    await withTaskCancellationHandler {
        // Normal work. The modifier's closure can't throw, so handle errors here
        do { try await fetchData() } catch { logger.error("Refresh failed: \(error)") }
    } onCancel: {
        // Called when task expires
        // Keep lightweight — runs synchronously
    }
}
```

### Background URLSession with SwiftUI

```swift
.backgroundTask(.urlSession("com.yourapp.weather")) {
    // Called when background URLSession completes
    // Handle completed downloads
}
```

---

## Quick Reference

### Task Types

| Type | Runtime | API | Use Case |
|------|---------|-----|----------|
| BGAppRefreshTask | ~30s | submit(BGAppRefreshTaskRequest) | Fresh content |
| BGProcessingTask | Minutes | submit(BGProcessingTaskRequest) | Maintenance |
| BGContinuedProcessingTask | Extended | submit(BGContinuedProcessingTaskRequest) | User-initiated |
| beginBackgroundTask | ~30s | beginBackgroundTask(withName:) | State saving |
| Background URLSession | As needed | URLSessionConfiguration.background | Downloads |
| Silent Push | ~30s | didReceiveRemoteNotification | Server trigger |

### Required Info.plist

```xml
<key>BGTaskSchedulerPermittedIdentifiers</key>
<array>
    <string>your.identifiers.here</string>
</array>

<key>UIBackgroundModes</key>
<array>
    <string>fetch</string>      <!-- BGAppRefreshTask -->
    <string>processing</string> <!-- BGProcessingTask -->
</array>
```

### LLDB Commands

```lldb
// Launch
e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"ID"]

// Expire
e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateExpirationForTaskWithIdentifier:@"ID"]
```

---

## Resources

**WWDC**: 2019-707, 2020-10063, 2022-10142, 2023-10170, 2025-227

**Docs**: /backgroundtasks, /backgroundtasks/bgtaskscheduler, /foundation/urlsessionconfiguration

**Skills**: skills/background-processing.md, skills/background-processing-diag.md

---

**Platforms**: not macOS or watchOS; BGContinuedProcessingTask is iOS only (not Mac Catalyst or visionOS)
