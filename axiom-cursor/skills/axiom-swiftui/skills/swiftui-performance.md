## Cursor MCP Tool Boundary

The `xclog`, `axsym`, and `xcprof` examples below are reference syntax, not executable commands for Cursor. Map each subcommand to the same-named MCP tool—for example, `xclog launch` to `axiom_xclog_launch`, `axsym crash` to `axiom_axsym_crash`, and `xcprof record` to `axiom_xcprof_record`—and preserve its arguments as structured fields. Do not run a bare helper binary. If a required MCP tool is unavailable, stop and report that the Axiom MCP integration is missing; do not fall back to a same-named executable.


# SwiftUI Performance Optimization

## When to Use This Skill

Use when:
- App feels less responsive (hitches, hangs, delayed scrolling)
- Animations pause or jump during execution
- Scrolling performance is poor
- Profiling reveals SwiftUI is the bottleneck
- View bodies are taking too long to run
- Views are updating more frequently than necessary
- Need to understand cause-and-effect of SwiftUI updates

## Example Prompts

These are real questions developers ask that this skill is designed to answer:

#### 1. "My app has janky scrolling and animations are stuttering. How do I figure out if SwiftUI is the cause?"
→ The skill shows how to use the SwiftUI Instrument to identify if SwiftUI is the bottleneck vs other layers

#### 2. "I'm using the new SwiftUI Instrument and I see orange/red bars showing long updates. How do I know what's causing them?"
→ The skill covers the Cause & Effect Graph patterns that show data flow through your app and which state changes trigger expensive updates

#### 3. "Some views are updating way too often even though their data hasn't changed. How do I find which views are the problem?"
→ The skill demonstrates unnecessary update detection with the visual timeline, and shows how view identity decides which views rebuild

#### 4. "I have large data structures and complex view hierarchies. How do I optimize them for SwiftUI performance?"
→ The skill covers performance patterns: breaking down view hierarchies, minimizing body complexity, and the before/during/after profiling checklist

#### 5. "We have a performance deadline and I need to understand what's slow in SwiftUI. What are the critical metrics?"
→ The skill provides the decision tree for prioritizing optimizations and understands pressure scenarios with professional guidance for trade-offs

---

## Overview

**Core Principle**: Ensure your view bodies update quickly and only when needed to achieve great SwiftUI performance.

**SwiftUI instrument**: Instruments' SwiftUI instrument provides comprehensive performance analysis with:
- Visual timeline of long updates (orange past 500 µs, red past 1000 µs)
- Cause & Effect Graph showing data flow through your app
- Integration with Time Profiler for CPU analysis
- Hangs and Hitches tracking

**Key Performance Problems**:
1. **Long View Body Updates** — View bodies taking too long to run
2. **Unnecessary View Updates** — Views updating when data hasn't actually changed

---

## Framework Performance Improvements

SwiftUI 26 includes major performance wins that benefit all apps automatically, with no code changes. These improvements work alongside the profiling tools to make SwiftUI faster out of the box.

**Source**: WWDC25 256 — What's new in SwiftUI.

### List Performance (macOS Focus)

#### Massive gains for large lists

- **6x faster loading** for lists of 100,000+ items on macOS
- **Up to 16x faster updates** for the same lists
- **Even bigger gains** for larger lists
- Improvements benefit **all platforms** (iOS, iPadOS, watchOS, not just macOS)

```swift
List(trips) { trip in // 100k+ items
    TripRow(trip: trip)
}
// Loads 6x faster, updates up to 16x faster on macOS
// All platforms benefit from performance improvements
```

#### Impact on your app
- Filtering and sorting operations complete faster
- Real-time updates to lists are more responsive
- Benefits apps like file browsers, contact lists, data tables

### Scrolling Performance

#### Reduced dropped frames during high-speed scrolling

SwiftUI has improved scheduling of user interface updates on iOS and macOS. This improves responsiveness and lets SwiftUI do even more work to prepare for upcoming frames. All in all, it reduces the chance of your app dropping a frame while scrolling quickly at high frame rates.

#### Key improvements
1. **Better frame scheduling** — SwiftUI gets more time to prepare for upcoming frames
2. **Improved responsiveness** — UI updates scheduled more efficiently
3. **Fewer dropped frames** — Especially during quick scrolling at 120Hz (ProMotion)

#### When you'll notice
- Scrolling through image-heavy content
- High frame rate devices (iPhone Pro, iPad Pro with ProMotion)
- Complex list rows with multiple views

### Nested ScrollViews with Lazy Stacks

#### Photo carousels and multi-axis scrolling now properly optimize

```swift
ScrollView(.horizontal) {
    LazyHStack {
        ForEach(photoSets) { photoSet in
            ScrollView(.vertical) {
                LazyVStack {
                    ForEach(photoSet.photos) { photo in
                        PhotoView(photo: photo)
                    }
                }
            }
        }
    }
}
// Nested scrollviews delay loading with lazy stacks
// Great for photo carousels, Netflix-style layouts, multi-axis content
```

Lazy stacks inside nested ScrollViews delay loading until content is about to appear, matching the behavior of single-level ScrollViews.

#### Use cases
- Photo galleries with horizontal/vertical scrolling
- Netflix-style category rows
- Multi-dimensional data browsers
- Image carousels with vertical detail scrolling

### SwiftUI Performance Instrument Enhancements

#### SwiftUI instrument lanes

The SwiftUI instrument includes dedicated lanes for:

1. **Long View Body Updates** — Identify expensive body computations
2. **Platform View Updates** — Track UIKit/AppKit bridging performance (Long Representable Updates)
3. **Other Long Updates** — All other types of long SwiftUI work

These lanes are covered in detail in the next section.

### Performance Improvement Summary

#### Automatic wins (no code changes)
- ✅ 6x faster list loading (100k+ items, macOS)
- ✅ Up to 16x faster list updates (macOS)
- ✅ Reduced dropped frames during scrolling
- ✅ Improved frame scheduling on iOS/macOS
- ✅ Nested ScrollView lazy loading optimization

**Cross-reference** SwiftUI 26 Features (`skills/26-ref.md`) — Comprehensive guide to all iOS 26 SwiftUI changes

---

## Lazy Container Memory Changed in the 27 Cycle

Through iOS 26, a lazy container keeps a row's state after the row scrolls away, and frees it only when you scroll back over that region — so on the way down, footprint grows with rows *visited*, not rows visible. Measured over an 800-row scroll with 100 KB per row: **+95 MB on iOS 26.5, +1.5 MB on iOS 27.0**, same binary. `List` is no better on 26 (+88 MB), and it too releases only on the way back.

Three consequences when you are profiling:

- **Growing footprint while scrolling on iOS 26 is not a leak.** The memory is reachable and owned by the live container, so leak detection has nothing to report. Look for heavy payloads in per-row `@State`/`@StateObject`, not for retain cycles.
- **A list that "forgets" on iOS 27 is the same mechanism from the other side.** Row state is destroyed once the user scrolls a few screens away, so a bug filed as "our expanded rows collapse themselves" is an eviction symptom, not a state-management bug. It arrives without a rebuild — the same source linked against the 26.5 SDK evicts identically on the 27 runtime, so already-shipped binaries change behavior on OS update.

- **On 27, profile the peak, not the resting figure.** Eviction means rows are rebuilt on the way back, and the rebuild spike outruns sampling — a list measured on device peaked at several times its resting footprint while per-frame polling saw almost nothing. Numbers in `skills/layout-ref.md`; the call to read peak and headroom in `axiom-performance (skills/memory-debugging.md)`.

Full measurements, the eviction boundary, and the one fix that covers both cycles: `skills/layout-ref.md` — Lazy Container Gotchas.

---

## The SwiftUI Instrument

### Getting Started

**Requirements**:
- Update devices to latest OS releases (support for recording SwiftUI traces)
- Build app in Release mode for accurate profiling
- Record on a physical device or a Mac. The iOS Simulator (Xcode 27.3) records no SwiftUI data, and the SwiftUI template fails there because its Hitches instrument is unsupported

**Launch**:
1. Open project in Xcode
2. Press **Command-I** to profile
3. Choose **SwiftUI template** from template chooser
4. Click Record button

### Headless: Record and Read It With xcprof

Without the Instruments window, `xcprof` records the SwiftUI template and reads its SwiftUI and Time Profiler tables into JSON (`axiom-tools (skills/xcprof-ref.md)`; MCP clients: `axiom_xcprof_record` with `template: "SwiftUI"`, `attach`, `timeLimit` and, for a device, `device`; then `axiom_xcprof_analyze`). The `performance-profiler` agent (`/axiom-profile`) runs these steps for you. The same limits apply: a Release build on a Mac or a physical device, never the Simulator. `SUPPORTED_PLATFORMS` in `xcodebuild -showBuildSettings -scheme <Scheme> -json` says which.

```bash
xcprof record --template SwiftUI --attach MyApp --time-limit 10s --no-prompt                       # Mac app
xcprof record --template SwiftUI --device "<name|udid>" --attach MyApp --time-limit 10s --no-prompt # device
xcprof analyze "<trace>" --json   # 1–2 min; give the command a timeout of at least 5 min
```

SwiftUI attributes only views created after the recording starts. Attached to a screen that's already built, every update records as `[unknown view: created before tracing started?]` and `swiftui` reads `partial` (measured on a Mac: 138,218 updates, none attributed). So start the recording, then open the slow screen so it's built fresh (push or present it; a tab or screen the app keeps alive stays unattributed, so launch with the recording instead) and repeat the slow interaction for the 10 s. Launching the app with the recording also works if the app keeps running past the time limit: one that exits first loses the SwiftUI data.

| `swiftui` field | Answers | Instruments equivalent |
|---|---|---|
| `views[]` by `total_ms`, with `updates`, `avg_us`, `max_us`, `long` | Which bodies cost the most in total, including cheap views that update thousands of times | View Body Updates summary (Long View Body Updates omits the cheap ones) |
| `views[].hot`, `framework_pct` | Which app functions each view's updates ran, by share of samples; `framework_pct` is the share with no app frame (SwiftUI, system, and your own frameworks that define no SwiftUI views and weren't passed to `--user-binary`) | Time Profiler over the update (Problem 1) |
| `views[].no_output` | Updates that changed nothing downstream | — |
| `views[].causes`, `sources[]` with `changes`, `per_s`, `body_ms`, `fan_out`, `views` | Which state change drove the updates, and how many bodies each change re-ran | Show Causes, Cause & Effect Graph (Problem 2) |

Reading it:
- `swiftui` `partial` with no `swiftui` section → read its `note`. Empty table: nothing was captured (Simulator, or the launched app exited), so re-record; it never means "SwiftUI did no work". No app view update attributed, with updates from views created before recording: start recording, then open the screen. Export failed or timed out: the data is in the trace, so re-run `analyze` with more time or record less. Rows for another pid: attach to the app's own process.
- `fan_out` close to the number of rows on screen → one change re-runs every row: a broad dependency (Problem 2). A low `fan_out` doesn't rule this out, since `changes` counts changes that re-ran nothing: check the source's `body_updates` and `views`.
- `no_output` close to `updates` → the body re-runs although its output never changes. One cause, seen in a probe at 245 of 246 updates: an `ObservableObject` whose `@Published` property changes while the view doesn't read it. Migrate to `@Observable` or narrow the dependency.
- `hot` names an `@Observable` class's `access(keyPath:)` → the body reads a tracked property many times. In one probe, 75% of an expensive body's time came from reading a property inside a loop. Read it once into a local. An optimized build can inline it into `body.getter`, so its absence rules nothing out.
- High `framework_pct` and no dominant app function → the time is in code outside your app binary, usually SwiftUI's own work for that view: make it update less often (`sources`) or build less. If the app's non-view code lives in its own dynamic frameworks, re-run `analyze` with `--user-binary` first.
- `hot` names start with `0x` → an unsymbolicated device build: pass `--dsym`. Few `hot_samples` → a rough split (Time Profiler sampled every 100 µs on the measured Mac and iPad, about 10 samples per millisecond of updates).
- `app_body_ms` small next to `hangs.total_ms` or the interaction, and no note counts updates from views created before recording → your view bodies aren't the cost. (If a note does, those views' time is missing: re-record with the screen opened after the recording starts.) Check `user_frames` for where the time went. SwiftUI's own layout and rendering aren't in `app_body_ms`, so open the trace and check Update Groups and Hitches before concluding the problem is outside SwiftUI (When SwiftUI Isn't the Problem).
- Not reported: hitches, and where in your code a state change happened (the graph's node backtraces). Open the trace (`open "<trace>"`) for those.
- Verify a fix by recording the same interaction again and comparing the view's `updates` and `total_ms` and its source's `fan_out`. `xcprof compare` doesn't diff the SwiftUI section.

### Template Contents

The SwiftUI template includes four instruments:

1. **SwiftUI** — Identifies performance issues in SwiftUI code (OS 26 and later on every platform)
2. **Time Profiler** — Shows CPU work samples over time
3. **Hangs** — Tracks an unresponsive main thread
4. **Hitches** — Tracks frames that miss their deadline

Xcode 27.3 removed the older View Body and View Properties instruments; use SwiftUI instead.

### SwiftUI Instrument Track Lanes

#### Lane 1: Update Groups
- Shows when SwiftUI is actively doing work
- **Empty during CPU spikes?** → Problem likely outside SwiftUI

#### Lane 2: Long View Body Updates
- Highlights when `body` property takes too long
- **Most common performance issue** — start here
- Flags only updates over 500 µs. A body that runs thousands of times at a few microseconds each never appears in the Long View Body Updates summary, yet its count × average duration can still cost the main thread more than one red bar. Check the full View Body Updates summary for counts too

#### Lane 3: Long Representable Updates
- Identifies slow UIViewRepresentable/NSViewRepresentable updates
- UIKit/AppKit integration performance

#### Lane 4: Other Long Updates
- All other types of long SwiftUI work

### Color-Coding System

Bar color encodes **how long an update ran**, not a probability of trouble. Apple's thresholds for the Long View Body Updates lane: orange lines for view body calculations longer than 500 microseconds, red for calculations longer than 1000 microseconds (`/xcode/understanding-and-improving-swiftui-performance`).

Duration is still the priority order. One millisecond is roughly a sixteenth of a 60 Hz frame (16.7 ms) and an eighth of a 120 Hz frame, spent on a single view, and the longer an update runs the more likely it is to miss the commit deadline. Start at the longest red bars.

**Note**: A long update does not always become a hitch — that depends on the device and on what else ran in the same frame. The color tells you how long the update took, and duration is what puts a hitch in reach.

---

## Understanding the Render Loop

### Normal Frame Rendering

```
Frame 1:
├─ Handle events (touches, key presses)
├─ Update UI (run view bodies)
│  └─ Complete before frame deadline ✅
├─ Hand off to system
└─ System renders → Visible on screen

Frame 2:
├─ Handle events
├─ Update UI
│  └─ Complete before frame deadline ✅
├─ Hand off to system
└─ System renders → Visible on screen
```

**Result**: Smooth, fluid animations

### Frame with Hitch (Long View Body)

```
Frame 1:
├─ Handle events
├─ Update UI
│  └─ ONE VIEW BODY TOO SLOW
│  └─ Runs past frame deadline ❌
├─ Miss deadline
└─ Previous frame stays visible (HITCH)

Frame 2: (Delayed)
├─ Handle events (delayed by 1 frame)
├─ Update UI
├─ Hand off to system
└─ System renders → Finally visible

Result: Previous frame visible for 2+ frames = animation stutter
```

### Frame with Hitch (Too Many Updates)

```
Frame 1:
├─ Handle events
├─ Update UI
│  ├─ Update 1 (fast)
│  ├─ Update 2 (fast)
│  ├─ Update 3 (fast)
│  ├─ ... (100 more fast updates)
│  └─ Total time exceeds deadline ❌
├─ Miss deadline
└─ Previous frame stays visible (HITCH)
```

**Result**: Many small updates add up to miss deadline

**Key Insight**: View body runtime matters because missing frame deadlines causes hitches, making animations less fluid.

**Docs**: /xcode/understanding-hitches-in-your-app

---

## Problem 1: Long View Body Updates

### Identifying Long Updates

1. **Record trace** in Instruments with SwiftUI template
2. **Look at Long View Body Updates lane** — any orange/red bars?
3. **Expand SwiftUI track** to see subtracks
4. **Select View Body Updates subtrack**
5. **Filter to long updates**:
   - Detail pane → Dropdown → Choose "Long View Body Updates summary"

### Analyzing with Time Profiler

Headless, the view's `hot` and `framework_pct` already answer this (see Headless: Record and Read It With xcprof).

**Workflow**:
1. Find long update in Long View Body Updates summary
2. Hover over view name → Click arrow → "Show Updates"
3. Right-click on long update → "Set Inspection Range and Zoom"
4. **Switch to Time Profiler instrument track**

**What you see**:
- Call stacks for samples recorded during view body execution
- Time spent in each frame (leftmost column)
- Your view body nested in deep SwiftUI call stack

**Finding the bottleneck**:
1. Option-click to expand main thread call stack
2. Command-F to search for your view name (e.g., "LandmarkListItemView")
3. Identify expensive operations in time column

### Common Expensive Operations

#### Formatter Work in View Body (Very Expensive)

**❌ WRONG - Creating formatters in view body**:
```swift
struct LandmarkListItemView: View {
    let landmark: Landmark
    @State private var userLocation: CLLocation

    var distance: String {
        // ❌ Creating formatters every time body runs
        let numberFormatter = NumberFormatter()
        numberFormatter.maximumFractionDigits = 1

        let measurementFormatter = MeasurementFormatter()
        measurementFormatter.numberFormatter = numberFormatter

        let meters = userLocation.distance(from: landmark.location)
        let measurement = Measurement(value: meters, unit: UnitLength.meters)
        return measurementFormatter.string(from: measurement)
    }

    var body: some View {
        HStack {
            Text(landmark.name)
            Text(distance) // Calls expensive distance property
        }
    }
}
```

**Why it's slow**:
- Both formatters are built, configured, and used on every pass, on the main thread
- Allocating a bare formatter is cheap (sub-microsecond); configuring a fresh one and formatting with it is not — the body above measures ~135 µs per call (macOS 27, `-O`), and the `string(from:)` call is the largest single share
- Rows multiply it: 100 rows × ~0.14 ms ≈ 14 ms per update, most of a 60 Hz frame
- Caching the formatted strings takes the call out of the body entirely

**✅ CORRECT - Cache formatters centrally**:
```swift
@Observable
class LocationFinder {
    private let formatter: MeasurementFormatter
    private let landmarks: [Landmark]
    private var distanceCache: [Landmark.ID: String] = [:]

    init(landmarks: [Landmark]) {
        self.landmarks = landmarks

        // Create formatters ONCE during initialization
        let numberFormatter = NumberFormatter()
        numberFormatter.maximumFractionDigits = 1

        self.formatter = MeasurementFormatter()
        self.formatter.numberFormatter = numberFormatter
    }

    func didUpdateLocations(_ locations: [CLLocation]) {
        guard let location = locations.last else { return }
        updateDistances(from: location)
    }

    private func updateDistances(from location: CLLocation) {
        for landmark in landmarks {
            let meters = location.distance(from: landmark.location)
            let measurement = Measurement(value: meters, unit: UnitLength.meters)
            distanceCache[landmark.id] = formatter.string(from: measurement)
        }
    }

    func distanceString(for landmarkID: Landmark.ID) -> String {
        distanceCache[landmarkID] ?? "Unknown"
    }
}

struct LandmarkListItemView: View {
    let landmark: Landmark
    @Environment(LocationFinder.self) private var locationFinder

    var body: some View {
        HStack {
            Text(landmark.name)
            Text(locationFinder.distanceString(for: landmark.id)) // ✅ Fast lookup
        }
    }
}
```

**Benefits**:
- Formatters created once, reused for all landmarks
- Strings pre-calculated when location changes
- View body just reads cached value (instant)
- Long view body updates eliminated

#### Other Expensive Operations

**Complex Calculations**:
```swift
// ❌ Don't calculate in view body
var body: some View {
    let result = expensiveAlgorithm(data) // Complex math, sorting, etc.
    Text("\(result)")
}

// ✅ Calculate in model, cache result
@Observable
class ViewModel {
    private(set) var result: Int = 0

    func updateData(_ data: [Int]) {
        result = expensiveAlgorithm(data) // Calculate once
    }
}
```

With SwiftData, sorting or filtering a `@Query` result in `body` is the same trap: pass `sort:` and `filter:` to `@Query` so the store does it, and when the filter depends on view state (search text), build `Query(filter:sort:)` in a child view's `init`.

**Network/File I/O**:
```swift
// ❌ NEVER do I/O in view body
var body: some View {
    let data = try? Data(contentsOf: fileURL) // ❌ Synchronous I/O
    // ...
}

// ✅ Load asynchronously, store in state
@State private var data: Data?

var body: some View {
    content // just read state
        .task { data = try? await loadData() }   // loadData: URLSession or @concurrent, else it runs on the main actor
}
```

**Image Processing**:
```swift
// ❌ Don't process images in view body
var body: some View {
    let thumbnail = image.preparingThumbnail(of: CGSize(width: 100, height: 100))
    Image(uiImage: thumbnail ?? image)
}

// ✅ Decode at display size off the main thread: the async variant creates the thumbnail on a background thread (Apple docs).
// `.task` runs on the main actor, and so does an async decode function of your own unless it is `@concurrent`: `async` alone is not background.
@State private var thumbnail: UIImage?

var body: some View {
    Group {
        if let thumbnail { Image(uiImage: thumbnail) } else { ProgressView() }
    }
    .task(id: image) {
        thumbnail = await image.byPreparingThumbnail(ofSize: CGSize(width: 100, height: 100))
    }
}
```

AppKit has no `UIImage`, and a file or `Data` needn't become one: ImageIO downsamples while decoding, on every platform. `@concurrent` is what takes it off the main actor.

```swift
import Foundation
import ImageIO

@concurrent
func thumbnail(at url: URL, maxPixelSize: Int) async -> CGImage? {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,   // honor EXIF orientation
        kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
}
// maxPixelSize is pixels: longest displayed side in points × displayScale. Data: CGImageSourceCreateWithData. Display: Image(decorative: cgImage, scale: displayScale). Untrusted bytes: axiom-media (skills/photo-library.md) allowlist.
```

**Shadows in Rows**:
```swift
// ❌ A shadow per drawn layer: VStack { Text; Text; Image } got 3 per row
rowContent.shadow(radius: 6)

// ✅ One per row, same outline (shadow of the composited content)
rowContent.compositingGroup().shadow(radius: 6)
// ✅ One per row, but a card look: the filled shape casts it
rowContent.background(RoundedRectangle(cornerRadius: 12).fill(.background).shadow(radius: 6))
```

Layer tree, iOS 27.3 simulator, in both `List` and `LazyVStack`: every shadow had a nil `shadowPath`, so Core Animation builds it from composited alpha. Apple says an explicit path "will usually improve rendering performance", and neither fix adds one. Only the count was measured, not frame time. Shadow cost is rendering, not `body` work, so it never appears in Long View Body Updates: check Hangs and Hitches before shipping either fix.

### Verifying the Fix

After implementing fix:

1. Record new trace in Instruments
2. Check Long View Body Updates summary
3. **Verify your view is gone from the list** (or significantly reduced)

Headless: record the same interaction with `xcprof` and compare the view's `updates`, `total_ms` and `long`.

**Note**: Updates at app launch may still be long (building initial view hierarchy) — this is normal and won't cause hitches during scrolling.

---

## Problem 2: Unnecessary View Updates

### Why Unnecessary Updates Matter

Even if individual updates are fast, **too many updates add up**:

```
100 fast updates × 0.2ms each = 20ms total
→ Misses 16.67ms frame deadline
→ Hitch
```

### Identifying Unnecessary Updates

**Scenario**: Tapping a favorite button on one item updates ALL items in a list.

**Expected**: Only the tapped item updates.
**Actual**: All visible items update.

**How to find**:
1. Record trace with user interaction in mind
2. Highlight relevant portion of timeline
3. Expand hierarchy in detail pane
4. **Count updates** — more than expected?

Headless: each view's `updates`, and in `sources` how many bodies each change re-ran (`fan_out`) and which views they were. Repeat a single tap several times during the recording so it dominates the counts; `--start-ms`/`--end-ms` narrow the window when you know when it happened, such as a hang's `start_ms`.

### Understanding SwiftUI's Data Model

SwiftUI uses **AttributeGraph** to define dependencies and avoid re-running views unnecessarily.

#### Attributes & Dependencies

```swift
struct OnOffView: View {
    @State private var isOn: Bool = false

    var body: some View {
        Text(isOn ? "On" : "Off")
    }
}
```

**What SwiftUI creates**:
1. **View attribute** — Stores view struct (recreated frequently)
2. **State storage** — Keeps `isOn` value (persists entire view lifetime)
3. **Signal attribute** — Tracks when state changes
4. **View body attribute** — Depends on state signal
5. **Text attributes** — Depend on view body

**When state changes**:
1. Create transaction (scheduled change for next frame)
2. Mark signal attribute as outdated
3. Walk dependency chain, marking dependent attributes as outdated (just set flag - fast)
4. Before rendering, update all outdated attributes
5. View body runs again, producing new Text struct
6. Continue updates until all needed attributes updated
7. Render frame

### The Cause & Effect Graph

**Purpose**: Visualize **what marked your view body as outdated**.

**Example graph**:
```
[Gesture] → [State Change] → [View Body Update]
               ↓
         [Other View Bodies]
```

**Node types**:
- **Blue nodes** — Objects defined by code in your app (gestures, state changes, view bodies)
- **Gray nodes** — Objects defined by the system
- **Arrows labeled "update"** — Caused update
- **Arrows labeled "creation"** — Caused view to appear

**Selecting nodes**:
- Click **State change node** → See backtrace of where value was updated
- Click **View body node** → See its details in the inspector; its incoming arrows show what caused the update

**Accessing graph**:
1. Detail pane → Expand hierarchy to find view
2. Hover over view name → Click arrow
3. Choose **"Show Causes"**

### Example: Favorites List Problem

**Problem**:
```swift
@Observable
class ModelData {
    var favoritesCollection = Collection() // Your model type; contains array of favorites

    func isFavorite(_ landmark: Landmark) -> Bool {
        favoritesCollection.landmarks.contains(landmark) // ❌ Depends on whole array
    }
}

struct LandmarkListItemView: View {
    let landmark: Landmark
    @Environment(ModelData.self) private var modelData

    var body: some View {
        HStack {
            Text(landmark.name)
            Button {
                modelData.toggleFavorite(landmark) // Modifies array
            } label: {
                Image(systemName: modelData.isFavorite(landmark) ? "heart.fill" : "heart")
            }
        }
    }
}
```

**What happens**:
1. Each view calls `isFavorite()`, accessing `favoritesCollection.landmarks` array
2. `@Observable` creates dependency: **Each view depends on entire array**
3. Tapping button calls `toggleFavorite()`, modifying array
4. **All views** marked as outdated (array changed)
5. **All view bodies run** (even though only one changed)

**Cause & Effect Graph shows**:
```
[Gesture] → [favoritesCollection.landmarks array change] → [All LandmarkListItemViews update]
```

**✅ Solution — Granular Dependencies**:
```swift
@Observable
class LandmarkViewModel {
    var isFavorite: Bool = false

    func toggleFavorite() {
        isFavorite.toggle()
    }
}

@Observable
class ModelData {
    private(set) var viewModels: [Landmark.ID: LandmarkViewModel] = [:]

    init(landmarks: [Landmark]) {
        for landmark in landmarks {
            viewModels[landmark.id] = LandmarkViewModel()
        }
    }

    func viewModel(for landmarkID: Landmark.ID) -> LandmarkViewModel? {
        viewModels[landmarkID]
    }
}

struct LandmarkListItemView: View {
    let landmark: Landmark
    @Environment(ModelData.self) private var modelData

    var body: some View {
        if let viewModel = modelData.viewModel(for: landmark.id) {
            HStack {
                Text(landmark.name)
                Button {
                    viewModel.toggleFavorite() // ✅ Only modifies this view model
                } label: {
                    Image(systemName: viewModel.isFavorite ? "heart.fill" : "heart")
                }
            }
        }
    }
}
```

**Result**:
- Each view depends **only on its own view model**
- Tapping button updates **only that view model**
- **Only one view body runs**

**Cause & Effect Graph shows**:
```
[Gesture] → [Single LandmarkViewModel change] → [Single LandmarkListItemView update]
```

### View Identity

Identity is what SwiftUI uses to decide whether a view is the *same* view between two updates. State, `onAppear`, and diffing all hang off it, so identity is not a knob you sprinkle on a hot view.

**Keep it stable**:
- Give `ForEach` one identity per element: an `Identifiable` element type, or a stable key path such as `id: \.id`. The `Identifiable` overload needs no `id:`, and neither does the `Range` overload when both bounds are integer literals (`ForEach(0..<10)`). `ForEach(0..<items.count)` compiles with the warning "non-constant range: argument must be an integer literal", because that overload doesn't track a range that changes: iterate the items, or pass an explicit `id:`.
- Identities that change whenever the data changes destroy and recreate the views that were meant to update — `id: \.self` over a struct whose fields change, or a `UUID()` computed in `body` and passed to `.id()`.
- An identity tied to position is the opposite mistake: with `ForEach(items.indices, id: \.self)` over a list that reorders, `@State` stays with the slot, not with the element that moved.

**What `.id()` does**:
- A constant `.id("stable-key")` changes nothing. The view re-runs its body exactly as often as the same view with no `.id()` at all.
- A changing `.id()` destroys the old view and creates a new one: `@State` is re-initialized, `onAppear` runs again, in-flight work restarts. That is what you want for a deliberate reset (a new document, a different player), and it is the cause of the "my view keeps losing its state" symptom class — not a cure for unnecessary updates.

When the Cause & Effect Graph shows one state change fanning out to many view bodies, the fix is a narrower dependency (Pattern 1, Pattern 2), not an `.id()`.

---

## Environment Updates

### How Environment Works

```swift
struct EnvironmentValues {
    // Dictionary-like value type
    var colorScheme: ColorScheme
    var locale: Locale
    // ... many more values
}
```

**Each view has dependency on entire EnvironmentValues struct** via `@Environment` property wrapper.

### What Happens on Environment Change

1. **Any environment value changes** (e.g., dark mode enabled)
2. **All views with `@Environment` dependency notified**
3. **Each view checks** if the specific value it reads changed
4. **If value changed** → View body runs
5. **If value didn't change** → SwiftUI skips running view body (already up-to-date)

**Cost**: Even when body doesn't run, there's still cost of checking for updates.

### Environment Update Nodes in Graph

Two types:

1. **External Environment** — App-level changes from outside SwiftUI (color scheme, accessibility settings)
2. **EnvironmentWriter** — Changes inside SwiftUI via `.environment()` modifier

**Example**:
```
View1 reads colorScheme:
[External Environment] → [View1 body runs] ✅

View2 reads locale (doesn't read colorScheme):
[External Environment] → [View2 body check] (body doesn't run - dimmed icon)
```

**Same update shows as multiple nodes**: Hover/click any node for same update → all highlight together.

### Environment Performance Warning

⚠️ **AVOID storing frequently-changing values in environment**:

```swift
// ❌ DON'T DO THIS
struct ContentView: View {
    @State private var scrollOffset: CGFloat = 0

    var body: some View {
        ScrollView {
            // Content
        }
        .environment(\.scrollOffset, scrollOffset) // ❌ Updates on every scroll frame
        .onPreferenceChange(ScrollOffsetKey.self) { offset in
            scrollOffset = offset
        }
    }
}
```

**Why it's bad**:
- Every change makes **each descendant that reads any environment value** check whether its value changed, and re-runs the bodies that read `scrollOffset`
- Scrolling = 60+ updates/second, so those checks repeat on every frame

**✅ Better approach**:
```swift
// Pass via parameter or @Observable model
struct ContentView: View {
    @State private var scrollViewModel = ScrollViewModel()

    var body: some View {
        ScrollView {
            ChildView(scrollViewModel: scrollViewModel) // Direct parameter
        }
    }
}
```

**Environment is great for**:
- Color scheme
- Locale
- Accessibility settings
- Other relatively stable values

---

## Performance Optimization Checklist

### Before Profiling
- [ ] Build in Release mode (Debug mode has overhead)
- [ ] Test on a real device or a Mac (the iOS Simulator records no SwiftUI data)
- [ ] Update device to latest OS (SwiftUI trace support)
- [ ] Identify specific slow interactions to profile

### During Profiling
- [ ] Use SwiftUI template in Instruments, or record it headless with `xcprof record --template SwiftUI`
- [ ] Focus on Long View Body Updates lane first
- [ ] Check Update Groups lane (empty = problem outside SwiftUI)
- [ ] Record realistic user workflows (not artificial scenarios)
- [ ] Keep profiling sessions short (easier to analyze)

### Analyzing Long View Body Updates
- [ ] Filter detail pane to "Long View Body Updates"
- [ ] Start with red updates, then orange
- [ ] Use Time Profiler to find expensive operations
- [ ] Look for formatter creation, calculations, I/O
- [ ] Check if work can be moved to model layer

### Analyzing Unnecessary Updates
- [ ] Count view body updates - more than expected? Rank by count × average duration, not by the long-updates summary, which omits cheap frequent updates
- [ ] Use Cause & Effect Graph to trace data flow
- [ ] Check for whole array/collection dependencies
- [ ] Verify each view depends only on relevant data
- [ ] Avoid frequently-changing environment values

### After Optimization
- [ ] Record new trace to verify improvements
- [ ] Compare before/after Long View Body Updates counts
- [ ] Test on slowest supported device
- [ ] Monitor in real-world usage
- [ ] Profile regularly during development

---

## Production Pressure: When Performance Issues Hit Live

### The Problem

When performance issues appear in production, you face competing pressures:
- **Engineering manager**: "Fix it ASAP"
- **VP of Product**: "Users have been complaining for hours"
- **Deployment window**: 6 hours left to submit a fix
- **Temptation**: Quick fix (add `.compositingGroup()`, disable animation, simplify view)

**The issue**: A quick fix based on a guess burns your deployment window. You ship something you cannot verify, and App Store review means you cannot take it back quickly.

### Red Flags — Resist These Pressure Tactics

If you hear ANY of these under deadline pressure, **STOP and use SwiftUI Instrument**:

- ❌ **"Just add .compositingGroup()"** – Without profiling, you don't know if this helps
- ❌ **"We can roll back if it doesn't work"** – There's no rollback: the old code ships again only as a new build through App Review, and Apple says at least 50% of submissions are reviewed within 24 hours and 90% within 48
- ❌ **"Other apps use this pattern"** – Doesn't mean it solves YOUR specific problem
- ❌ **"Users will accept degradation for now"** – Once shipped, you're committed until the next build clears review
- ❌ **"We don't have time to profile"** – You have less time if you guess wrong

### One SwiftUI Instrument Recording (25-Minute Protocol)

Under production pressure, one good diagnostic recording beats random fixes:

**Time Budget**:
- Build in Release mode: 5 min
- Launch and interact to trigger sluggishness: 3 min
- Record SwiftUI Instrument trace: 5 min
- Review Long View Body Updates lane: 5 min
- Check Cause & Effect Graph: 5 min
- Identify specific expensive view: 2 min

**Total**: 25 minutes to know EXACTLY what's slow

**Then**:
- Apply targeted fix (15-30 min)
- Test in Instruments again (5 min)
- Ship with confidence

**Total time**: 45-60 minutes for diagnosis + fix (25 min diagnostic, 15-30 min fix, 5 min re-verify), leaving the rest of the deployment window for edge case testing.

### Comparing Time Costs

#### Option A: Guess and Pray
- Time to implement: 30 min
- Time to submit: 20 min, plus an App Review
- Time to learn it failed: after users install it
- Total delay: a second fix and a second App Review
- User suffering: Continues through both reviews

#### Option B: One SwiftUI Instrument Recording
- Time to diagnose: 25 min
- Time to apply targeted fix: 20 min
- Time to verify: 5 min
- Time to submit: 20 min, plus an App Review
- Total time: 70 minutes of work
- User suffering: Stops after one review instead of two

**Time cost of being wrong**:
- A: a second review cycle + reputational damage + users suffering
- B: 70 minutes + you know the actual problem + confidence in the fix

### Real-World Example: Tab Transition Sluggishness

**Pressure scenario**:
- iOS 26 build shipped
- Users report "sluggish tab transitions"
- VP asking for updates every hour
- 6 hours until deployment window closes

**Bad approach** (Option A):
```
Junior suggests: "Add .compositingGroup() to TabView"
You: "Sure, let's try it"
Result: Ships without profiling
Outcome: Doesn't fix issue (compositing wasn't the problem)
Next: another fix, and another App Review
VP update: "Users still complaining"
```

**Good approach** (Option B):
```
"Running one SwiftUI Instrument recording of tab transition"
[25 minutes later]
"SwiftUI Instrument shows Long View Body Updates in ProductGridView during transition.
Cause & Effect Graph shows ProductList rebuilding entire grid unnecessarily.
Applying the dependency fix - per-item view models instead of one shared collection"
[25 minutes to implement and test]
"Submitted at 70 minutes. Verified with Instruments. Tab transitions now smooth."
```

### When to Accept the Pressure (And Still be Right)

Sometimes managers are right to push for speed. Accept the pressure IF:

- [ ] You've run ONE SwiftUI Instrument recording (25 minutes)
- [ ] You know what specific view/operation is expensive
- [ ] You have a targeted fix, not a guess
- [ ] You've verified the fix in Instruments before shipping
- [ ] You're shipping WITH profiling data, not hoping it works

**Document your decision**:
```
Slack to VP + team:

"Completed diagnostic: ProductGridView rebuilding unnecessarily during
tab transitions (confirmed in SwiftUI Instrument, Long View Body Updates).
Applied the dependency fix. Verified in Instruments - the grid no longer
rebuilds on tab transitions.
Deploying now."
```

This shows:
- You diagnosed (not guessed)
- You solved the right problem
- You verified the fix
- You're shipping with confidence

### If You Still Get It Wrong After Profiling

**Honest admission**:
```
"SwiftUI Instrument showed ProductGridView was the bottleneck.
Applied the dependency fix, but performance didn't improve as expected.
Root cause is deeper than expected. Requiring architectural change.
Shipping animation disable (.transaction { $0.animation = nil } on TabView) as mitigation.
Proper fix queued for next release cycle."
```

This is different from guessing:
- You have **evidence** of the root cause
- You **understand** why the quick fix didn't work
- You're **buying time** with a known mitigation
- You're **committed** to proper fix next cycle

### Decision Framework Under Pressure

#### Before shipping ANY fix

| Question | Answer Yes? | Action |
|----------|-------------|--------|
| Have you run SwiftUI Instrument? | No | STOP - 25 min diagnostic |
| Do you know which view is expensive? | No | STOP - review Cause & Effect Graph |
| Can you explain in one sentence why the fix helps? | No | STOP - you're guessing |
| Have you verified the fix in Instruments? | No | STOP - test before shipping |
| Did you consider simpler explanations? | No | STOP - check documentation first |

**Answer YES to all five** → Ship with confidence

---

## Common Patterns & Solutions

### Pattern 1: List Item Dependencies

**Problem**: Updating one item updates entire list

**Solution**: Per-item view models with granular dependencies

```swift
// ❌ Shared dependency
@Observable
class ListViewModel {
    var items: [Item] = [] // All views depend on whole array
}

// ✅ Granular dependencies
@Observable
class ListViewModel {
    private(set) var itemViewModels: [Item.ID: ItemViewModel] = [:]
}

@Observable
class ItemViewModel {
    var item: Item // Each view depends only on its item

    init(item: Item) { self.item = item }
}
```

`item` is still one dependency: changing any field of a struct-valued property invalidates every view that reads any of its fields. Give frequently changing fields (progress, playback state) their own properties.

### Pattern 2: Computed Properties in View Bodies

**Problem**: Expensive computation runs every render

**Solution**: Move to model, cache result

```swift
// ❌ Compute in view
struct MyView: View {
    let data: [Int]

    var body: some View {
        Text("\(data.sorted().last ?? 0)") // Sorts every render
    }
}

// ✅ Compute in model
@Observable
class ViewModel {
    var data: [Int] = [] {
        didSet {
            maxValue = data.max() ?? 0 // Compute once when data changes
        }
    }
    private(set) var maxValue: Int = 0
}

struct MyView: View {
    @Environment(ViewModel.self) private var viewModel

    var body: some View {
        Text("\(viewModel.maxValue)") // Just read cached value
    }
}
```

**Swift 6.4 fast path**: when the invalidation check itself compares a large CoW collection with `==` on every update, `isTriviallyIdentical(to:)` (SE-0494) can answer "unchanged?" in O(1) — but `false` means "no information", not "changed", and fresh-built inputs make it a pessimization. Adoption conditions and the trap: `axiom-swift` (skills/swift-modern.md).

### Pattern 3: Formatter Reuse

**Problem**: Creating formatters repeatedly

**Solution**: Create once, reuse

```swift
// ❌ Create every time
var body: some View {
    let formatter = DateFormatter()
    formatter.dateStyle = .short
    return Text(formatter.string(from: date))
}

// ✅ Reuse formatter
class Formatters {
    static let shortDate: DateFormatter = {
        let f = DateFormatter()
        f.dateStyle = .short
        return f
    }()
}

var body: some View {
    Text(Formatters.shortDate.string(from: date))
}
```

### Pattern 4: Environment for Stable Values Only

**Problem**: Rapidly-changing environment values

**Solution**: Use direct parameters or models

```swift
// ❌ Frequently changing in environment
.environment(\.scrollPosition, scrollPosition) // 60+ updates/second

// ✅ Direct parameter or model
ChildView(scrollPosition: scrollPosition)
```

---

## Debugging Performance Issues

### Step-by-Step Process

1. **Reproduce issue** — Identify specific slow interaction
2. **Profile with Instruments** — SwiftUI template, or headless with `xcprof` (see Headless: Record and Read It With xcprof)
3. **Check Update Groups lane** — SwiftUI doing work when slow?
4. **Identify problem type**:
   - Long View Body Updates? → Section on Long Updates
   - Too many updates? → Section on Unnecessary Updates
5. **Use Time Profiler** for long updates (find expensive operation)
6. **Use Cause & Effect Graph** for unnecessary updates (find dependency issue)
7. **Implement fix**
8. **Verify with new trace**

### When SwiftUI Isn't the Problem

#### Update Groups lane empty during performance issue?

Problem likely elsewhere:
- Network requests
- Background processing
- Image loading
- Database queries
- Third-party frameworks

**Docs**: /xcode/understanding-hangs-in-your-app, /xcode/improving-your-app-s-performance

---

## Real-World Impact

#### Example: Landmarks App (from WWDC 2025)

**Before optimization**:
- Every favorite button tap updated ALL visible landmark views
- Each view recreated formatters for distance calculation
- Scrolling felt janky

**After optimization**:
- Only the tapped view updates, because each row depends on its own view model
- Formatters are created once, and distance strings are computed once per location change, then read from the cache
- The same interaction no longer shows long view body updates in the trace

**Improvements**:
- Two favorite taps now produce two view body updates, instead of updating every visible row
- The formatter work leaves the view body: the ~135 µs per-row create-and-format call is replaced by a dictionary lookup

---

## Resources

**WWDC**: 2025-256 (lists and scrolling), 2025-306 (SwiftUI instrument)

**Docs**: /xcode/understanding-hitches-in-your-app, /xcode/understanding-hangs-in-your-app, /xcode/improving-your-app-s-performance, /xcode/understanding-and-improving-swiftui-performance

**Skills**: skills/debugging-diag.md, skills/debugging.md, axiom-tools (skills/xcprof-ref.md), axiom-performance (skills/memory-debugging.md), axiom-build (skills/xcode-debugging.md)

---

## Key Takeaways

1. **Fast view bodies** — Keep them quick so SwiftUI has time to get UI on screen without delay
2. **Update only when needed** — Design data flow to update views only when necessary
3. **Careful with environment** — Don't store frequently-changing values
4. **Profile early and often** — Use Instruments during development, not just when problems arise
5. **Greatest takeaway**: **Ensure your view bodies update quickly and only when needed to achieve great SwiftUI performance**
