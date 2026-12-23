
# Live Activities (ActivityKit) — Discipline

Live Activities show glanceable, persistent, current-state information about an ongoing event on the Lock Screen, in the Dynamic Island, and in StandBy — plus, automatically, the Apple Watch Smart Stack (one modifier adds a custom layout), CarPlay and the Mac menu bar, and — from Mac apps themselves — the Mac's Dynamic Island. They are built *in* a widget extension (they share WidgetKit rendering), but the runtime lifecycle is driven by **ActivityKit** from your app and your server.

## Core mental model

A Live Activity has two halves:
- **Static `ActivityAttributes`** — set once at start, never change (order number, team names).
- **Dynamic `ContentState`** — the changing data (score, ETA), delivered via `update(_:)` or a push payload.

A Live Activity's views only *render* what they receive. They run in a sandbox with no network or location access. Every change must arrive through ActivityKit (local `update`) or a push notification.

## When to Use This Skill

- Starting, updating, or ending a Live Activity (delivery, rideshare, sports, workouts, flights)
- Designing the `ActivityAttributes` / `ContentState` split
- Choosing an update mechanism: local, per-activity push, push-to-start, or broadcast
- Hitting the 4KB limit, authorization failures, or "zombie" activities that won't dismiss
- Building Dynamic Island presentations or adding interactivity (App Intents)
- Surfacing a Live Activity on Apple Watch, CarPlay, or the Mac menu bar
- Starting a Live Activity from a Mac app (Dynamic Island on a Mac with Dynamic Island, menu bar elsewhere)

For static/timeline widgets and Control Center controls, use `skills/extensions-widgets.md` instead. For APNs auth, payload mechanics, and token management, see `skills/push-notifications.md`/`-ref.md`. For AlarmKit (which renders alarms/timers *as* Live Activities), see `skills/alarmkit-ref.md`.

## System Requirements

Native Mac Live Activities (started by a Mac app) need macOS 27.3 / Mac Catalyst 27.3 (Xcode 27.3 SDK). Apple Watch Smart Stack surfacing needs the paired watch on watchOS 11 or later. Dynamic Island is hardware-specific (iPhone 14 Pro and later, but not iPhone 14, 14 Plus, 16e or 17e; some Macs); Live Activities still render on the Lock Screen on every supported device. `NSSupportsLiveActivities` must be `YES` in the app target's Info.plist — without it, nothing starts. visionOS has no Live Activities (no ActivityKit in its SDK); a compatible iPad/iPhone app running there gets a failed request.

## Critical Gotchas

| Gotcha | Why it bites | Fix |
|--------|--------------|-----|
| `ContentState` uses a custom Codable strategy | Custom JSON encoding/decoding strategies (key or date strategies) work on-device, but the system decodes push payloads with the default strategies, so pushes **silently fail to decode** | Encode `ContentState` with default strategies; custom `CodingKeys` are fine when the server sends exactly those keys |
| `ActivityAttributes` + `ContentState` > 4KB | `Activity.request` throws `ActivityAuthorizationError.attributesTooLarge`; `update` has the same limit but can't throw, so check the size yourself | Store IDs/references, use asset-catalog images, keep state minimal |
| Activity never dismisses | An activity runs until you call `end(_:dismissalPolicy:)`, but the system ends it automatically after **8 hours** and immediately removes it from the Dynamic Island | Always `end` with an explicit policy when the event completes |
| Live Activity view tries to fetch data | Unlike a widget, a Live Activity can't access the network or receive location updates | Deliver every change via `update` or push |
| `Activity.request` from the background | `Activity.request` needs the app in the foreground unless the start comes from an App Intent that adopts `LiveActivityIntent`; a server push-to-start never calls `Activity.request` at all | Start in the foreground, start from a `LiveActivityIntent`, or start remotely with push-to-start |

## Authorization and starting

Always check authorization first. `Activity.request` is **throwing, not async**; `update`/`end` are async.

```swift
import ActivityKit

guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

let attributes = PizzaDeliveryAttributes(orderNumber: "12345", pizzaType: "Pepperoni")
let initial = PizzaDeliveryAttributes.ContentState(status: .preparing,
                                                   eta: .now.addingTimeInterval(1800))

let activity = try Activity.request(
    attributes: attributes,
    content: ActivityContent(state: initial, staleDate: nil),
    pushType: nil          // nil = local updates; .token = per-activity push; .channel(id) = broadcast
)
```

See `skills/live-activities-ref.md` for the full `ActivityAttributes`/`ContentState` definition and error catalog.

## Lifecycle

`ActivityState` has five states: `.pending` (scheduled to start at a specified date but not started yet), `.active`, `.stale` (past its `staleDate`, still visible), `.ended` (finished, still visible until dismissed), `.dismissed` (removed). Observe them with `activity.activityStateUpdates`.

End with an explicit dismissal policy:
- `.immediate` — transient events (timer done, song finished)
- `.default` — most activities (lingers ~4 hours showing the completed state)
- `.after(date)` — a known end time (meeting ends, flight lands)

```swift
await activity.end(ActivityContent(state: finalState, staleDate: nil),
                   dismissalPolicy: .default)
```

Set a `staleDate` for when your data becomes too old to trust: `context.isStale` turns `true`, and your view must show that the data is outdated (the system adds no indicator). Set a `relevanceScore` to rank your app's concurrent activities: the highest one shows in the Dynamic Island, and the score orders them on the Lock Screen.

## Updating — local first, push second

Push needs a server that signs APNs requests and tracks tokens. The Push Notifications capability itself needs no Apple approval: add it in Signing & Capabilities. Ship local updates first and add push when the server is ready, so the launch doesn't wait on backend work.

**Phase 1 — local (no server, no push capability).** Call `await activity.update(_:)` whenever your app has fresh data (foreground, pull-to-refresh). Acceptable for v1.

**Phase 2 — per-activity push (`.token`).** Each activity has a unique push token; send it to your server and push updates to APNs. Right when each viewer needs *different* data (your delivery, your ride).

```swift
for await token in activity.pushTokenUpdates {   // tokens rotate — always use the latest
    let hex = token.map { String(format: "%02x", $0) }.joined()
    await sendToServer(activityID: activity.id, token: hex)
}
```

**Phase 3 — push-to-start.** Start an activity from a push without the app running. Observe the static `pushToStartTokenUpdates` sequence, send that token to your server, and push with `event: "start"`.

```swift
for await token in Activity<PizzaDeliveryAttributes>.pushToStartTokenUpdates {
    let hex = token.map { String(format: "%02x", $0) }.joined()
    await sendStartTokenToServer(hex)
}
```

## Broadcast push channels

When *many* people watch the *same* event (a game, a flight), don't manage thousands of tokens. Create a **channel** (a base64 channel ID); every activity subscribes; one push to the channel fans out to all subscribers via APNs.

1. Enable the **broadcast** capability in the developer portal (Push Notifications → broadcast toggle).
2. Create a channel — Push Notifications Console (Channels → New Channel) for testing, or your server via the APNs channel-management API in production. Pick a storage policy: **No Storage** (only currently-connected devices; higher publishing budget) or **Most Recent Message** (stores the latest deferred message per device).
3. Subscribe by passing the channel ID as the push type:

```swift
let activity = try Activity.request(
    attributes: attributes,
    content: ActivityContent(state: initial, staleDate: nil),
    pushType: .channel(channelID)   // channelID fetched from your server for this event
)
```

4. Send one broadcast push on the channel; APNs delivers to everyone.

Channel lifecycle is **independent** of the activities — a channel ID stays valid with zero subscribers. The number of active channels is limited, so delete channels you no longer need via the channel-management API (e.g. when the game ends). You cannot *start* an activity via broadcast — push-to-start uses per-app tokens, not channels.

## Frequent updates budget

Standard push updates run against a system-imposed hourly budget — Apple publishes no figure for it, and exceeding it gets your updates throttled rather than rejected. For genuinely live data (sports, stocks):

- Add `NSSupportsLiveActivitiesFrequentUpdates` = `YES` to Info.plist.
- Check `ActivityAuthorizationInfo().frequentPushesEnabled` before relying on it (users can disable it).
- Use `apns-priority: 10` for immediate, budget-counting delivery; `apns-priority: 5` for low-priority updates that don't count against the budget.

Don't promise "instant" — push delivery is asynchronous, APNs makes no timing guarantee, and the budget exists to protect battery. Position as "near real-time".

## Interactivity

Buttons and toggles inside a Live Activity must use `Button(intent:)` / `Toggle(isOn:intent:)` with an app intent — not closures. Conform the intent to `LiveActivityIntent` and add it to the app target: the system then runs `perform()` in the app's process, where it can call `update(_:)` on the activity (a plain `AppIntent` runs in the widget extension). Changing shared state alone doesn't change the activity. Buttons and toggles do nothing in CarPlay. See `skills/app-intents-ref.md` for the intent definition.

## Other surfaces

- Apple Watch Smart Stack shows the activity **automatically** (compact leading and trailing views); `.supplementalActivityFamilies([.small])` on your `ActivityConfiguration` opts in to a custom layout, used on the watch and in CarPlay
- CarPlay and the Mac menu bar (macOS Tahoe 26+) surface a paired iPhone's Live Activity **automatically** — no code or modifier
- **Mac apps' own Live Activities** — see below.

Adapt layout with `@Environment(\.activityFamily)` and simplify for Always On Display via `@Environment(\.isLuminanceReduced)`.

### Native Mac Live Activities

From tech talk 111467. Mac apps can start Live Activities themselves, not just mirror an iPhone's. **The Xcode 27.3 SDK ships it**: ActivityKit's current API (`Activity`, `ActivityAttributes`, `ActivityContent`, `ActivityAuthorizationInfo`, push tokens and channels) and WidgetKit's `ActivityConfiguration`, `DynamicIsland` and `ActivityViewContext` are `macOS 27.3, macCatalyst 27.3`. The deprecated `contentState:` API (`request(attributes:contentState:pushType:)`, `update(using:)`, `contentState`) stays unavailable on the Mac.

Gate shared code with both Mac platforms. Mac Catalyst needs its own `macCatalyst 27.3` entry, or a Catalyst build with a deployment target below 27.3 fails with "only available in Mac Catalyst 27.3 or newer":

```swift
@available(macOS 27.3, macCatalyst 27.3, *)
func startDelivery(_ attributes: PizzaDeliveryAttributes,
                   _ initial: PizzaDeliveryAttributes.ContentState) throws -> Activity<PizzaDeliveryAttributes>? {
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return nil }
    return try Activity.request(attributes: attributes,
                                content: ActivityContent(state: initial, staleDate: nil))
}
```

- **Same code.** A universal app's existing Live Activity runs on the Mac unchanged; a Mac-only app adopts the same `ActivityAttributes` / `ActivityConfiguration` / `Activity` API.
- **Where it shows.** The Dynamic Island along the top edge of a Mac with Dynamic Island; the menu bar on other Macs and displays. It mixes with the system's own (timers, Now Playing, calls).
- **Views.** The `ActivityConfiguration` content closure (the Lock Screen view on iPhone) is the **expanded menu-bar view** on the Mac. The `dynamicIsland` closure's `compactLeading`/`compactTrailing`/`minimal` and expanded regions work as on iPhone.
- **Expansion.** An activity expands only when the user clicks or taps it, or when an update carries an alert. Only one is expanded at a time, so alert only for high-priority updates or ones that need a response.
- **Starting it.** On a local event, at a scheduled time, or by push. It works with the Mac's background tasks and user agents.
- **Dismissal.** Users can hide or end an activity by swiping or from its context menu, so it can disappear before your `end`.
- **Sandboxed apps work on macOS 27.3.** The app sandbox profile allows the lookup of `com.apple.sessionservices`, the Live Activities service: measured twice, a sandboxed app (every Mac App Store app) with no temporary exception started, updated, and ended an activity (API states; on-screen presentation not observed). Don't ship a `temporary-exception.mach-lookup` entitlement for it. The same app launched hidden (`open -g -j`, once) got `ActivityAuthorizationError.visibility`: the foreground rule for `Activity.request` holds on the Mac (`LiveActivityIntent` and push-to-start starts untested there). Mac Catalyst untested.


## Common Mistakes

- Custom `Codable` strategy on `ContentState` — works locally, silently fails to decode pushes.
- Never calling `end(_:dismissalPolicy:)` → activities linger for hours (negative reviews).
- Embedding image `Data` or unbounded arrays in `ContentState` → blows the 4KB limit.
- Promising "real-time"/"instant" to stakeholders — it's near-real-time with a battery-protecting budget.
- Using broadcast push to *start* an activity — broadcast updates only; use push-to-start tokens.
- Fetching data inside the widget view — deliver it via `update`/push.

## Debugging Checklist

- ☐ `NSSupportsLiveActivities` = `YES` in the app Info.plist
- ☐ `ActivityAuthorizationInfo().areActivitiesEnabled` is `true`
- ☐ `ActivityAttributes` + `ContentState` encode to < 4KB (`try JSONEncoder().encode(...).count`)
- ☐ `ContentState` uses default JSON strategies (no custom key or date strategies), and the server's `content-state` keys match its `CodingKeys`, so pushes decode
- ☐ `pushType` matches your server integration (`nil`/`.token`/`.channel`)
- ☐ Every `end` specifies a dismissal policy
- ☐ For frequent updates: `NSSupportsLiveActivitiesFrequentUpdates` set and `frequentPushesEnabled` checked
- ☐ `Date` values in the pushed `content-state` are seconds since 2001, not Unix time (`skills/live-activities-ref.md` Part 6)
- ☐ Push verified on a device or in the Simulator (Apple silicon or T2 Mac) by sending to `api.sandbox.push.apple.com` with the activity's push token. `xcrun simctl push` handles only app notifications, not Live Activity pushes

## Resources

**WWDC**: 2023-10184, 2023-10194, 2023-10185, 2024-10069, 2024-10068, 2025-216, 2025-230

**Tech Talks**: 111467

**Docs**: /activitykit, /activitykit/activity, /activitykit/activityattributes, /activitykit/activitycontent, /widgetkit/activityconfiguration, /widgetkit/dynamicisland

**Skills**: skills/live-activities-ref.md, axiom-macos (skills/touch.md), skills/extensions-widgets.md (static/timeline widgets, Control Center), skills/push-notifications.md (APNs setup), skills/alarmkit-ref.md (alarms/timers as Live Activities), axiom-watchos (Smart Stack)
