
# Live Activities (ActivityKit) — API Reference

Comprehensive API reference for ActivityKit Live Activities, Dynamic Island, push/broadcast updates, and cross-device surfaces. For the discipline (gotchas, decision-making, debugging), see `skills/live-activities.md`.

## Key Terminology

- **ActivityAttributes** — Protocol your type adopts. Holds static data + a nested `ContentState`.
- **ContentState** — `Codable & Hashable` struct of dynamic data; the part that changes. Must keep total payload under 4KB.
- **ActivityContent** — Wrapper around a `ContentState` value plus `staleDate` and `relevanceScore`.
- **Activity** — Runtime handle returned by `Activity.request`.
- **ActivityState** — `.pending`, `.active`, `.stale`, `.ended`, `.dismissed`.
- **Dynamic Island** — Compact, minimal, and expanded layouts on iPhone 14 Pro and later (not iPhone 14, 14 Plus, 16e or 17e) and on Macs that have one.
- **Push type** — `nil` (local), `.token` (per-activity push), `.channel(String)` (broadcast).
- **Channel** — APNs broadcast target; one push reaches all subscribed activities.

---

# Part 1: Defining a Live Activity

```swift
import ActivityKit

struct PizzaDeliveryAttributes: ActivityAttributes {
    // Dynamic data — updated throughout the lifecycle. Default Codable only.
    struct ContentState: Codable, Hashable {
        var status: DeliveryStatus
        var eta: Date
        var driverName: String?
    }
    // Static data — set once at start, never changes
    var orderNumber: String
    var pizzaType: String
}
```

Total encoded size of `ActivityAttributes` + `ContentState` must stay under **4KB**. Store IDs and asset-catalog image names, not `Data` blobs.

---

# Part 2: Authorization, Start, Update, End

```swift
// Authorization (synchronous property)
let info = ActivityAuthorizationInfo()
guard info.areActivitiesEnabled else { return }

// Start — throwing, NOT async
let activity = try Activity.request(
    attributes: PizzaDeliveryAttributes(orderNumber: "12345", pizzaType: "Pepperoni"),
    content: ActivityContent(state: initialState, staleDate: nil),
    pushType: nil
)

// Update — async
await activity.update(
    ActivityContent(state: newState, staleDate: .now.addingTimeInterval(60), relevanceScore: 100.0)
)

// Update with an alert banner
await activity.update(newContent, alertConfiguration: AlertConfiguration(
    title: "Pizza is here!", body: "Your pizza has arrived", sound: .default))

// End — async, with dismissal policy
await activity.end(ActivityContent(state: finalState, staleDate: nil), dismissalPolicy: .default)
```

## Finding active activities

```swift
for activity in Activity<PizzaDeliveryAttributes>.activities {
    // restore handles after relaunch
}
```

## Dismissal policies

- `.immediate` — remove now
- `.default` — linger ~4 hours showing the final state
- `.after(Date)` — remove at that time, or four hours after the activity ends, whichever comes first (the date is clamped to a four-hour window)

## Errors from `Activity.request`

All are `ActivityAuthorizationError` cases:

- `.denied` — the person turned off Live Activities for the app
- `.attributesTooLarge` — exceeds the 4KB limit
- `.targetMaximumExceeded` / `.globalMaximumExceeded` — the app's or the device's concurrent limit is reached (Apple publishes no number; scheduled activities count too)
- `.visibility` — requested while the app was in the background

Always guard on `areActivitiesEnabled` and wrap `request` in `do/catch`.

---

# Part 3: Async observation sequences

```swift
// Content updates
for await content in activity.contentUpdates { /* content.state */ }

// State transitions
for await state in activity.activityStateUpdates {
    if state == .ended || state == .dismissed { /* clean up stored id */ }
}

// Per-activity push token (rotates — always use the latest)
for await token in activity.pushTokenUpdates {
    await send(token.map { String(format: "%02x", $0) }.joined())
}

// Push-to-start token (static)
for await token in Activity<PizzaDeliveryAttributes>.pushToStartTokenUpdates {
    await sendStartToken(token.map { String(format: "%02x", $0) }.joined())
}
```

---

# Part 4: ActivityConfiguration (widget extension)

Declared in the widget extension's `@main` bundle. Provides the Lock Screen view and the Dynamic Island.

```swift
struct PizzaLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: PizzaDeliveryAttributes.self) { context in
            // Lock Screen / banner presentation
            PizzaLockScreenView(context: context)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Image(systemName: "bicycle") }
                DynamicIslandExpandedRegion(.trailing) { Text(context.state.eta, style: .timer) }
                DynamicIslandExpandedRegion(.center) { Text(context.state.driverName ?? "") }
                DynamicIslandExpandedRegion(.bottom) {
                    Button(intent: CancelOrderIntent()) { Label("Cancel", systemImage: "xmark") }
                }
            } compactLeading: {
                Image(systemName: "bicycle")
            } compactTrailing: {
                Text(context.state.eta, style: .timer).frame(width: 40)
            } minimal: {
                Image(systemName: "bicycle").foregroundStyle(.tint)
            }
        }
        .supplementalActivityFamilies([.small])   // opt in to a custom Apple Watch and CarPlay layout
    }
}
```

`ActivityViewContext` exposes `activityID`, `attributes`, `state`, and `isStale` to your views.

---

# Part 5: Dynamic Island layout

Four regions:

| Region | Shown when |
|--------|-----------|
| `compactLeading` / `compactTrailing` | One Live Activity is active; on iPhone 18 Pro, also two at once, at reduced width |
| `expanded` (via `DynamicIslandExpandedRegion`) | User touches and holds the island; briefly, when an update carries an alert |
| `minimal` | Two+ concurrent activities from different apps (devices other than iPhone 18 Pro) |

Expanded sub-regions: `.leading`, `.trailing`, `.center`, `.bottom`. Modifiers on `DynamicIsland`: `keylineTint(_:)`, `contentMargins(_:_:for:)`, `widgetURL(_:)`.

Design (WWDC 2023-10194): nest content concentrically inside the rounded shape (`Circle()` / `RoundedRectangle`, never sharp `Rectangle()`); prefer spring motion to linear. Animations in a Live Activity last at most two seconds.

**Adapt to a narrow island — `\.isDynamicIslandLimitedInWidth` (`iOS27`)** A `Bool` `EnvironmentValue` (iOS 27; macOS and Mac Catalyst 27.3) that is `true` when the Dynamic Island renders with limited horizontal space: iPhone in landscape, iPhone Duo, or iPhone 18 Pro with two or more active Live Activities. It applies to the `compactLeading`, `compactTrailing`, and `minimal` views. Read it and trim content/spacing instead of letting the compact view clip:

```swift
struct CompactTrailing: View {
    let eta: String
    @Environment(\.isDynamicIslandLimitedInWidth) private var isNarrow
    var body: some View {
        Text(eta).font(isNarrow ? .caption2 : .caption)
    }
}
```

---

# Part 6: Push update payloads

Per-activity and broadcast updates use the same payload shape. APNs headers for a per-activity push (Part 7 covers broadcast):

- `apns-push-type: liveactivity`
- `apns-topic: <bundleID>.push-type.liveactivity`
- `apns-priority: 10` (immediate, counts against budget; the default) or `5` (low priority, budget-exempt)

```json
{
  "aps": {
    "timestamp": 1633046400,
    "event": "update",
    "content-state": { "status": "onTheWay", "eta": 654739500 },
    "stale-date": 1633046800,
    "relevance-score": 100,
    "alert": { "title": "On the way", "body": "Your driver is nearby" }
  }
}
```

**Two epochs in one payload.** The `aps` dates (`timestamp`, `stale-date`, `dismissal-date`) are seconds since 1970. A `Date` inside `content-state` or `attributes` is decoded with the default strategy, so it is seconds since **2001**: Unix time minus 978307200. Send Unix time there and `eta` lands 31 years late with no error. To avoid the conversion, declare the property as a `Double` of Unix seconds and build the `Date` in the view.

`event` is `"update"`, `"end"`, or `"start"` (push-to-start). With `"end"`, add `dismissal-date` to control when the ended activity leaves the Lock Screen (within four hours; a past date removes it at once). A push-to-start payload must set `event: "start"` and include `alert`, `attributes-type`, and `attributes`. Optionally, add `input-push-token: 1` to receive a fresh per-activity push token back, or `input-push-channel: <channelID>` so the started activity receives its updates on a broadcast channel.

---

# Part 7: Broadcast push channels

Reach a large audience watching one event with a single push.

1. Enable the **broadcast** capability (developer portal → Push Notifications).
2. Create a channel (Push Notifications Console for testing, or APNs channel-management API in production). Choose a storage policy:
   - **No Storage** — delivered only to currently-connected devices; higher publishing budget.
   - **Most Recent Message** — stores the latest deferred message per device.
   The channel ID is base64, randomly generated per channel.
3. Subscribe by starting the activity with `pushType: .channel(channelID)`.
4. Send one broadcast push to the channel; APNs fans out to all subscribers. Broadcast pushes POST to `/4/broadcasts/apps/<bundleID>` and route via the `apns-channel-id: <channelID>` header (with `apns-push-type: liveactivity`, `apns-priority` and `apns-expiration`, all required) instead of a per-device token and `apns-topic`. On a No Storage channel `apns-expiration` must be `0`, or APNs rejects the push.

Channel lifecycle is independent of activities — a channel ID stays valid with zero subscribers. Active channels are limited (10,000 per app in each environment); delete unused ones via the channel-management API. Broadcast cannot **start** activities (updates only); use push-to-start tokens for that. Production servers send both channel-management and broadcast requests directly to APNs using the same cert/token auth as standard APNs.

---

# Part 8: Frequent updates

- Info.plist: `NSSupportsLiveActivitiesFrequentUpdates` = `YES`
- Runtime gate: `ActivityAuthorizationInfo().frequentPushesEnabled` (user-toggleable)
- Use `apns-priority: 5` for high-volume, non-urgent updates to stay within budget; `10` for urgent.

---

# Part 9: Cross-device surfaces

## Apple Watch

A paired Apple Watch shows the activity in its Smart Stack by default, combining the compact leading and trailing views. `.supplementalActivityFamilies([.small])` on `ActivityConfiguration` opts in to a custom watch layout; adapt it with `@Environment(\.activityFamily)` (`.small` on the watch). Simplify for Always On Display via `@Environment(\.isLuminanceReduced)`. Local and push updates both sync to the watch, within a budget similar to the iPhone's; they may lag when the watch has no good connection to a nearby iPhone or a shared Wi-Fi network, and start, end and alerting updates are sent first.

## CarPlay and Mac menu bar (automatic)

CarPlay and the macOS Tahoe 26+ menu bar surface a paired iPhone's Live Activity automatically — no modifier or code. CarPlay uses the `.small` layout when you provide one and the compact leading and trailing views otherwise; buttons and toggles do nothing there.

## Mac apps (native)

Tech talk 111467: Mac apps can start their own Live Activities. The Xcode 27.3 SDK ships ActivityKit and WidgetKit's Live Activity API for `macOS 27.3, macCatalyst 27.3` (gate with `@available(macOS 27.3, macCatalyst 27.3, *)`); the deprecated `contentState:` API stays unavailable on the Mac. They appear in the Dynamic Island on a Mac with Dynamic Island and in the menu bar elsewhere. The `ActivityConfiguration` content closure becomes the expanded menu-bar view, and the `dynamicIsland` closures are unchanged. Universal apps need no changes. Updates (`update(_:alertConfiguration:)`), App Intent buttons, and `end(_:dismissalPolicy:)` work as on iOS. A **sandboxed** app can start one on macOS 27.3 (measured), from the foreground. Discipline: `skills/live-activities.md` (Native Mac Live Activities).

---

# Part 10: AlarmKit

AlarmKit renders alarms/timers *as* Live Activities. `AlarmPresentation` customizes the alert/countdown/paused appearances; `AlarmManager` schedules alarms with `LiveActivityIntent` parameters for stop/secondary actions; `AlarmPresentationState` feeds countdown progress back to the view. See `skills/alarmkit-ref.md`.

---

## Resources

**WWDC**: 2023-10184, 2023-10194, 2023-10185, 2024-10069, 2024-10068, 2025-230, 2026-223

**Tech Talks**: 111467

**Docs**: /activitykit, /activitykit/activity, /activitykit/activityattributes, /activitykit/activitycontent, /activitykit/activityauthorizationinfo, /widgetkit/activityconfiguration, /widgetkit/dynamicisland, /swiftui/environmentvalues/isdynamicislandlimitedinwidth

**Skills**: skills/live-activities.md, skills/extensions-widgets-ref.md (static/timeline widgets, Control Center), skills/push-notifications-ref.md (APNs payloads), skills/alarmkit-ref.md
