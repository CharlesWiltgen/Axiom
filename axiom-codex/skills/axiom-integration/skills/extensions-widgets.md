
# Extensions & Widgets — Discipline

## Core Philosophy

> "Widgets are not mini apps. They're glanceable views into your app's data, rendered at strategic moments and displayed by the system. Extensions run in sandboxed environments with limited memory and execution time."

**Mental model**: Think of widgets as **archived snapshots** on a timeline, not live views. Your widget doesn't "run" continuously — it renders, gets archived, and the system displays the snapshot.

**Extension sandboxing**: Extensions have:
- Limited memory (Apple publishes no widget memory figure; the system terminates an extension that exceeds its limit)
- No network access in widget views (fetch in TimelineProvider only)
- Separate bundle container from main app
- Require App Groups for data sharing

## When to Use This Skill

✅ **Use this skill when**:
- Implementing any widget (Home Screen, Lock Screen, StandBy, Control Center)
- Debugging why widgets show stale data
- Widget not appearing in gallery
- Interactive buttons not responding
- Control Center control is unresponsive
- Sharing data between app and widget/extension

> **Live Activities moved.** Dynamic Island, ActivityKit lifecycle, push/broadcast updates, and push-to-start now live in `skills/live-activities.md` (+ `skills/live-activities-ref.md`). They share a widget extension with widgets, which is why setup details (App Groups, the extension target) still apply here.

❌ **Do NOT use this skill for**:
- Pure App Intents implementation (see `skills/app-intents-ref.md`)
- SwiftUI layout questions (use **axiom-swiftui** layout reference)
- Performance profiling (use **axiom-swiftui** performance reference)
- General debugging (use **axiom-build**)

## Related Skills

- `skills/extensions-widgets-ref.md` — Comprehensive API reference
- `skills/live-activities.md` — Live Activities & Dynamic Island (extracted from this skill)
- `skills/app-intents-ref.md` — App Intents for interactive widgets
- `axiom-concurrency` — Async patterns for data fetching
- `axiom-data` — Using SwiftData with App Groups

## Example Prompts

#### 1. "My widget isn't updating"
→ This skill covers timeline policies, refresh budgets, manual reload, and App Groups configuration

#### 2. "How do I share data between app and widget?"
→ This skill explains App Groups entitlement, shared UserDefaults, and container URLs

#### 3. "Widget shows old data even after I update the app"
→ This skill covers container paths, UserDefaults suite names, and WidgetCenter reload

#### 4. "Live Activity won't start / update / dismiss"
→ See `skills/live-activities.md` — Live Activities have their own skill now

#### 5. "Control Center control takes forever to respond"
→ This skill covers async ValueProvider patterns and optimistic UI

#### 6. "Interactive widget button does nothing"
→ This skill covers App Intent perform() implementation and WidgetCenter reload

---

# Red Flags / Anti-Patterns

## Pattern 1: Network Calls in Widget View

### Symptom
- Widget renders but shows no data
- No error is logged — the fetch in the view never runs, so the view renders its placeholder (or nothing) and the timeline is produced without the data
- Widget appears blank intermittently

### ❌ BAD Code

```swift
struct MyWidgetView: View {
    @State private var data: String?

    var body: some View {
        VStack {
            if let data = data {
                Text(data)
            }
        }
        .onAppear {
            // ❌ WRONG — Network in widget view
            Task {
                let (data, _) = try await URLSession.shared.data(from: apiURL)
                self.data = String(data: data, encoding: .utf8)
            }
        }
    }
}
```

**Why it fails**: Widget views are rendered, archived, and reused. Network calls in views are unreliable and may not execute.

### ✅ GOOD Code

```swift
// Main app — prefetch and save
func updateWidgetData() async throws {
    let data = try await fetchFromAPI()
    let shared = UserDefaults(suiteName: "group.com.myapp")!
    shared.set(data, forKey: "widgetData")

    WidgetCenter.shared.reloadAllTimelines()
}

// Widget TimelineProvider — read from shared storage
struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> SimpleEntry { SimpleEntry(date: Date(), data: "--") }

    func getSnapshot(in context: Context, completion: @escaping (SimpleEntry) -> ()) {
        completion(SimpleEntry(date: Date(), data: "Sample"))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SimpleEntry>) -> ()) {
        let shared = UserDefaults(suiteName: "group.com.myapp")!
        let data = shared.string(forKey: "widgetData") ?? "No data"

        let entry = SimpleEntry(date: Date(), data: data)
        let timeline = Timeline(entries: [entry], policy: .atEnd)
        completion(timeline)
    }
}
```

**Pattern**: Fetch data in main app, save to shared storage, read in widget.

**Can TimelineProvider make network requests?**

Yes, but with important caveats:

```swift
struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> SimpleEntry { SimpleEntry(date: Date(), data: "--") }

    func getSnapshot(in context: Context, completion: @escaping (SimpleEntry) -> ()) {
        completion(SimpleEntry(date: Date(), data: "Sample"))
    }

    // @Sendable lets the Task capture completion under Swift 6
    func getTimeline(in context: Context, completion: @escaping @Sendable (Timeline<SimpleEntry>) -> ()) {
        Task {
            // ✅ Network requests ARE allowed here. Always call completion, even on failure.
            let data = (try? await fetchFromAPI()) ?? cachedValue()
            let entry = SimpleEntry(date: Date(), data: data)
            completion(Timeline(entries: [entry], policy: .after(Date(timeIntervalSinceNow: 30 * 60))))
        }
    }

    private func cachedValue() -> String {
        UserDefaults(suiteName: "group.com.myapp")?.string(forKey: "widgetData") ?? "No data"
    }
}
```

**Constraints**:
- **No published timeout** - Apple states no time budget for `getTimeline()`; the documented minimum cadence is ~5 minutes between entries, so cache expensive work in the main app rather than doing it in the provider
- **An inline request may not finish** - The system can halt the extension first. Apple recommends a background `URLSession` request instead; its events arrive in the widget extension through `.onBackgroundURLSessionEvents(matching:_:)` on the widget configuration
- **Battery cost** - Every timeline reload uses battery
- **Not guaranteed** - May fail on poor connections

**Best practice**: Prefetch in main app (faster, more reliable), use TimelineProvider network as fallback only.

---

## Pattern 2: Missing App Groups

### Symptom
- Widget always shows placeholder or default values
- Changes in main app don't reflect in widget
- UserDefaults reads return nil in widget

### ❌ BAD Code

```swift
// Main app
UserDefaults.standard.set("Updated", forKey: "myKey")

// Widget extension
let value = UserDefaults.standard.string(forKey: "myKey") // Returns nil!
```

**Why it fails**: `UserDefaults.standard` accesses different containers in app vs. extension.

### ✅ GOOD Code

```swift
// 1. Enable App Groups entitlement in BOTH targets:
//    - Main app target: Signing & Capabilities → + App Groups → "group.com.myapp"
//    - Widget extension target: Same group identifier

// 2. Main app
let shared = UserDefaults(suiteName: "group.com.myapp")!
shared.set("Updated", forKey: "myKey")

// 3. Widget extension
let shared = UserDefaults(suiteName: "group.com.myapp")!
let value = shared.string(forKey: "myKey") // Returns "Updated"
```

**Verification**:
```swift
let containerURL = FileManager.default.containerURL(
    forSecurityApplicationGroupIdentifier: "group.com.myapp"
)
print("Shared container: \(containerURL?.path ?? "MISSING")")
// Should print path, not "MISSING"
```

---

## Pattern 3: Over-Refreshing (Budget Exhaustion)

**Cost**: Poor user experience, battery drain, widgets stop updating

### Symptom
- Widget updates frequently at first, then stops
- No "budget exhausted" message is logged — the reloads simply stop counting, and ChronoCore's budget decisions appear only as routine log lines (`Reload requested for <kind> as budgeted: 0 for reason: <reason>`)
- Widget becomes stale after a few hours

### ❌ BAD Code

```swift
func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> ()) {
    var entries: [SimpleEntry] = []

    // ❌ WRONG — 60 entries at 1-minute intervals
    for minuteOffset in 0..<60 {
        let date = Calendar.current.date(byAdding: .minute, value: minuteOffset, to: Date())!
        entries.append(SimpleEntry(date: date, data: "Data"))
    }

    let timeline = Timeline(entries: entries, policy: .atEnd)
    completion(timeline)
}
```

**Why it's bad**: This is *fake* freshness, and the budget reasoning is subtler than it looks. All 60 entries come from one fetch, so they show the **same** stale value — entries are pre-rendered snapshots, not refetch points, and only **reloads** (each `getTimeline()` call) count against the 40-70/day budget. With `.atEnd`, this timeline is actually ~1 reload/hour (within budget), though Apple asks for entries at least about 5 minutes apart. The real trap is the next instinct: making the value *actually* update every minute with a policy of `.after` one minute from now. That asks for ~1,440 reloads/day against a budget of 40-70, and WidgetKit enforces a minimum interval between reloads, so most of them never happen. A reload date a minute or so away works only for very narrow windows of time, and it starves the widget of reloads later.

### ✅ GOOD Code

```swift
func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> ()) {
    var entries: [SimpleEntry] = []

    // ✅ CORRECT — 8 entries at 15-minute intervals (2 hours coverage)
    for offset in 0..<8 {
        let date = Calendar.current.date(byAdding: .minute, value: offset * 15, to: Date())!
        entries.append(SimpleEntry(date: date, data: getData()))
    }

    let timeline = Timeline(entries: entries, policy: .atEnd)
    completion(timeline)
}
```

**Guidelines**:
- For steady updates, plan on a reload every 15-60 minutes. A widget the user views often can manage about every 15-30 minutes across waking hours
- For time-sensitive data (stocks, sports), spend the budget in bursts: a sports widget can sit idle, then reload often before, during and after a game. Every 5-15 minutes is fine inside such a window (a rule of thumb), but not all day: it uses up the 40-70 in hours. Only a reload brings a new value, and entries belong at least about 5 minutes apart
- Use `.atEnd` when the timeline is a series of entries that stay accurate to the end. Use `.after(date)` for data that changes unpredictably (stocks, weather, news), with a date before the current entries go stale
- Let system decide optimal refresh based on user engagement

---

## Pattern 4: Blocking Main Thread in Controls

**Cost**: Control Center control unresponsive, poor UX

### Symptom
- Tapping control in Control Center shows spinner for seconds
- Control seems "stuck" or frozen
- No immediate visual feedback

### ❌ BAD Code

```swift
struct ThermostatControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "Thermostat") {
            ControlWidgetButton(action: GetTemperatureIntent()) {
                // ❌ WRONG — Synchronous fetch blocks UI
                let temp = HomeManager.shared.currentTemperature() // Blocking call
                Label("\(temp)°", systemImage: "thermometer")
            }
        }
    }
}
```

**Why it's bad**: Button renders on main thread. Blocking network/database calls freeze UI.

### ✅ GOOD Code

```swift
struct ThermostatProvider: ControlValueProvider {
    func currentValue() async throws -> ThermostatValue {
        // ✅ CORRECT — Async fetch, non-blocking
        let temp = try await HomeManager.shared.fetchTemperature()
        return ThermostatValue(temperature: temp)
    }

    var previewValue: ThermostatValue {
        ThermostatValue(temperature: 72) // Shown only in the controls gallery
    }
}

struct ThermostatValue {
    var temperature: Int
}

struct ThermostatControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "Thermostat", provider: ThermostatProvider()) { value in
            ControlWidgetButton(action: AdjustTemperatureIntent()) {
                Label("\(value.temperature)°", systemImage: "thermometer")
            }
        }
    }
}
```

**Pattern**: Use `ControlValueProvider` for async data. `previewValue` is what the controls gallery shows, not a loading fallback; if the live source is slow, return a cached value from `currentValue()`.

---

## Pattern 5: Widget Not Appearing in Gallery

### Symptom
- Widget builds successfully
- No errors in console
- Widget doesn't appear in widget picker/gallery
- Can't add to Home Screen

### Common causes

1. The app hasn't been launched since it was installed. Its widgets appear in the gallery only after the first launch.
2. The widget isn't listed in the extension's `WidgetBundle`. An extension has one `@main`, so a second widget must go in the bundle.
3. `supportedFamilies(_:)` lists only families the placement doesn't offer, such as accessory families when you look in the Home Screen gallery.
4. The extension isn't embedded in the app: check the app target's "Embed Foundation Extensions" build phase and the target dependency.
5. The extension's deployment target is higher than the device's OS version.

Omitting `supportedFamilies(_:)` doesn't hide a widget (Xcode's own template omits it), but declare it so users are offered only the sizes you designed. Leave the extension's "Skip Install" = YES, the setting for anything embedded in an app; NO can turn your app archive into a generic one (TN3110).

### ✅ GOOD Code

```swift
@main
struct MyWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MyWidget", provider: Provider()) { entry in
            MyWidgetView(entry: entry)
        }
        .configurationDisplayName("My Widget")
        .description("Shows data")
        .supportedFamilies([.systemSmall, .systemMedium]) // ✅ Only sizes you designed
    }
}
```

---

# Decision Tree

```
Widget/Extension Issue?
│
├─ Widget not appearing in gallery?
│  ├─ Launch the app once after installing it
│  ├─ Check WidgetBundle registered in @main
│  ├─ Verify supportedFamilies() includes intended families
│  └─ Clean build folder, restart Xcode
│
├─ Widget not refreshing?
│  ├─ Timeline policy set to .never?
│  │  ├─ Time/data-driven widget? → Change to .atEnd or .after(date)
│  │  └─ Intent-driven (interactive) widget? → .never is correct;
│  │     system auto-reloads after perform(), app reloads on data change
│  ├─ Budget exhausted? (too frequent reloads)
│  │  └─ Increase interval between reloads (15-60 min); keep faster
│  │     reloads to short windows, such as a live game
│  └─ Manual reload
│     └─ WidgetCenter.shared.reloadAllTimelines()
│
├─ Widget shows empty/old data?
│  ├─ App Groups configured in BOTH targets?
│  │  ├─ No → Add "App Groups" entitlement
│  │  └─ Yes → Verify same group ID
│  ├─ Using UserDefaults.standard?
│  │  └─ Change to UserDefaults(suiteName: "group.com.myapp")
│  └─ Shared container path correct?
│     └─ Print containerURL, verify not nil
│
├─ Interactive button not working?
│  ├─ App Intent perform() returns value?
│  │  └─ Must return IntentResult
│  ├─ perform() updates shared data?
│  │  └─ Update App Group storage
│  └─ Manually calling WidgetCenter for the tapped widget?
│     └─ Not needed — system auto-reloads this widget after perform()
│        returns. Manual reload is for app-driven changes / OTHER kinds.
│
├─ Live Activity issue (start/update/dismiss, Dynamic Island, push, watch)?
│  └─ See skills/live-activities.md
│
└─ Control Center control unresponsive?
   ├─ Async operation blocking UI?
   │  └─ Use ControlValueProvider with async currentValue()
   └─ Slow source? Return a cached value from currentValue()
```

---

# Mandatory First Steps

Before debugging any widget or extension issue, complete this checklist:

## Widget Debugging Checklist

- ☐ **App Groups enabled** in BOTH main app AND extension targets
  ```bash
  # Verify entitlements
  codesign -d --entitlements - /path/to/YourApp.app
  # Should show com.apple.security.application-groups
  ```

- ☐ **Widget in Widget Gallery** (not just on Home Screen)
  - Long-press Home Screen → + button → Find your widget
  - Verify it appears with correct name and description

- ☐ **Console logs** for timeline errors
  ```bash
  # Xcode Console
  # Filter: "widget" OR "timeline"
  # Look for: "Reload failed." (ChronoCore) and budget decisions of the form
  #           "Reload requested for <kind> as budgeted: 0 for reason: <reason>"
  ```

- ☐ **Manual reload test**
  ```swift
  WidgetCenter.shared.reloadAllTimelines()
  ```
  - If this fixes it → problem is timeline policy or refresh budget

- ☐ **Shared container accessible**
  ```swift
  let container = FileManager.default.containerURL(
      forSecurityApplicationGroupIdentifier: "group.com.myapp"
  )
  print("Container: \(container?.path ?? "NIL")")
  // Must print valid path, not "NIL"
  ```

> For Live Activity debugging (4KB check, authorization, pushType, dismissal), see `skills/live-activities.md`.

## Control Center Widget Checklist

- ☐ **ControlValueProvider for async data**
- ☐ **currentValue() returns quickly, from a cache if the source is slow** (`previewValue` is only for the controls gallery)
- ☐ **App Intent perform() is async**
- ☐ **No blocking network/database calls in views**

---

# Pressure Scenarios

## Scenario 1: "Widget shows wrong data in production"

### Situation
- App released to App Store
- Users report widget displaying incorrect/stale information
- Works fine in development

### Pressure Signals
- 🚨 **App Store reviews** — 1-star reviews mentioning broken widget
- ⏰ **Time pressure** — Need hotfix ASAP
- 👔 **Executive visibility** — Management asking for status updates

### Rationalization Traps (DO NOT)

1. *"Just force a timeline reload more often"*
   - **Why it fails**: Exhausts budget, makes problem worse

2. *"The widget worked in testing"*
   - **Why it fails**: Development vs. production App Groups mismatch

3. *"Users should just restart their phone"*
   - **Why it fails**: Not a fix, damages reputation

### MANDATORY Systematic Fix

#### Step 1: Verify App Groups

```swift
// Add logging to BOTH app and widget (print shows only while Xcode is attached; use Logger for production builds)
let group = "group.com.myapp.production" // Must match exactly
let container = FileManager.default.containerURL(
    forSecurityApplicationGroupIdentifier: group
)

print("[\(Bundle.main.bundleIdentifier ?? "?")] Container: \(container?.path ?? "NIL")")

// Log EVERY read/write
let shared = UserDefaults(suiteName: group)!
print("Writing key 'lastUpdate' = \(Date())")
shared.set(Date(), forKey: "lastUpdate")
```

**Verify**: Run app, then widget. Both should print SAME container path.

#### Step 2: Check Container Paths

```bash
# Console.app → select the device → Start streaming
# Filter: your Logger subsystem, or the app and widget extension process names
# Look for: container path mismatches (Device Hub's diagnostic reports hold crash logs, not these messages)
```

Common issues:
- App uses `group.com.myapp.dev`
- Widget uses `group.com.myapp.production`
- **Fix**: Ensure EXACT same group ID in both .entitlements files

#### Step 3: Add Version Stamp

```swift
// Main app — stamp every write
struct WidgetData: Codable {
    var value: String
    var timestamp: Date
    var appVersion: String
}

let data = WidgetData(
    value: "Latest",
    timestamp: Date(),
    appVersion: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
)
shared.set(try JSONEncoder().encode(data), forKey: "widgetData")

// Widget — verify version
if let data = shared.data(forKey: "widgetData"),
   let decoded = try? JSONDecoder().decode(WidgetData.self, from: data) {
    print("Widget reading data from app version: \(decoded.appVersion)")
}
```

#### Step 4: Force Reload on App Launch

```swift
// UIWindowSceneDelegate (applicationDidBecomeActive isn't called under the scene lifecycle).
// In a SwiftUI App, do the same in .onChange(of: scenePhase) when the phase becomes .active.
func sceneDidBecomeActive(_ scene: UIScene) {
    WidgetCenter.shared.reloadAllTimelines()
}
```

### Communication Template

**To stakeholders**:
```
Status: Investigating widget data sync issue

Root cause: App Groups configuration mismatch between app and widget extension in production build

Fix: Updated both targets to use identical group identifier, added logging to prevent recurrence

Timeline: Hotfix submitted to App Review (typically 90% of submissions reviewed in under 48 hours)

Workaround for users: Force-quit app and relaunch (triggers widget refresh)
```

---

## Scenario 2: "Control Center control is slow"

### Situation
- Smart home control for lights
- Tapping control in Control Center takes 3-5 seconds to respond
- Users expect instant feedback

### MANDATORY Fix: Optimistic UI + Async Value Provider

#### Problem Code

```swift
struct LightControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "Light") {
            ControlWidgetToggle(
                "Light",
                isOn: LightManager.shared.isOn, // ❌ Blocking fetch
                action: ToggleLightIntent()
            ) { isOn in
                Label(isOn ? "On" : "Off", systemImage: "lightbulb.fill")
            }
        }
    }
}
```

#### Fixed Code

```swift
// 1. Value Provider for async state
struct LightProvider: ControlValueProvider {
    func currentValue() async throws -> LightValue {
        // Instant: last known state. The app keeps it fresh and calls
        // ControlCenter.shared.reloadControls(ofKind: "Light") when it changes.
        let shared = UserDefaults(suiteName: "group.com.myapp")!
        if let isOn = shared.object(forKey: "lastKnownLightState") as? Bool {
            return LightValue(isOn: isOn)
        }
        // Nothing cached yet: async fetch from HomeKit/server
        return LightValue(isOn: try await HomeManager.shared.fetchLightState())
    }

    // Shown only before the control is added (controls gallery): the off state
    var previewValue: LightValue { LightValue(isOn: false) }
}

struct LightValue {
    var isOn: Bool
}

// 2. Optimistic Intent — a toggle's action MUST be a SetValueIntent (ValueType == Bool)
struct ToggleLightIntent: SetValueIntent {
    static let title: LocalizedStringResource = "Toggle Light"

    @Parameter var value: Bool   // The new on/off state the system passes in

    func perform() async throws -> some IntentResult {
        // Immediately update cache (optimistic)
        let shared = UserDefaults(suiteName: "group.com.myapp")!
        shared.set(value, forKey: "lastKnownLightState")

        // Then update actual device (async); undo the cache if that fails
        do {
            try await HomeManager.shared.setLight(isOn: value)
        } catch {
            shared.set(!value, forKey: "lastKnownLightState")
            throw error
        }

        return .result()
    }
}

// 3. Control with provider
struct LightControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "Light", provider: LightProvider()) { value in
            ControlWidgetToggle(
                "Light",
                isOn: value.isOn,
                action: ToggleLightIntent()
            ) { isOn in
                Label(isOn ? "On" : "Off", systemImage: "lightbulb.fill")
            }
            .tint(.yellow)   // Controls ignore .tint on the label; set it on the template
        }
    }
}
```

**Result**: The control renders from cached state without waiting on the network. The system asks for `currentValue()` again when `perform()` returns, so finish every save before returning.

---

# Final Checklist

Before shipping widgets:

## Pre-Release
- ☐ App Groups entitlement in BOTH targets (app + extension)
- ☐ Shared UserDefaults uses `suiteName` (not `.standard`)
- ☐ `.containerBackground(for: .widget)` on every widget view (without it a development build shows a warning in place of the widget's content; a nonremovable background loses StandBy / iPad Lock Screen placement)
- ☐ Timeline entries ≥ 5 minutes apart (Apple's documented minimum spacing; entries don't use the reload budget)
- ☐ No network calls in widget views (only in TimelineProvider)
- ☐ Control Center controls use ControlValueProvider for async data
- ☐ Tested on actual device (not just simulator) — **Required because**:
  - WidgetKit push notifications are a server→APNs flow keyed to a per-install token obtained via `WidgetPushHandler` — Apple budgets them and "delivers them opportunistically", which no local injection reproduces. (Plain app notifications *can* be simulated: `xcrun simctl push <device> <bundle-id> payload.apns`)
  - App Groups container paths differ (simulator vs device)
  - Background refresh behavior different
- ☐ Tested all supported widget families
- ☐ Verified widget appears in Widget Gallery

## Post-Release Monitoring
- ☐ Monitor widget reload cadence — ChronoCore logs budget decisions as `Reload requested for <kind> as budgeted: 0 for reason: <reason>`; there is no "budget exhausted" message to grep for
- ☐ Track widget data staleness in analytics
- ☐ Watch App Store reviews for widget-related complaints
- ☐ Log App Group container access for debugging

## Common Failure Modes
- Missing App Groups → Widget shows default data
- Wrong group ID → App and widget can't communicate
- Over-refreshing → Widget stops updating after hours
- Network in view → Widget renders blank
- Blocking main thread → Unresponsive controls

---

**Remember**: Widgets are NOT mini apps. They're glanceable snapshots rendered by the system. Extensions run in sandboxed environments with strict resource limits. Follow the patterns in this skill to avoid the failure modes above.

---

## Resources

**WWDC**: 2021-10048

**Skills**: skills/extensions-widgets-ref.md, skills/push-notifications.md, skills/push-notifications-ref.md, skills/background-processing.md
