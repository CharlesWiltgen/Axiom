
# CarPlay Navigation Reference

Reference for CarPlay turn-by-turn navigation apps — base view rules, route guidance lifecycle, map template specifics, CarPlay Dashboard, instrument cluster, HUD metadata, voice prompts, multitouch, and testing.

**Start with `carplay-hig.md`** for the 9 navigation-app design rules (base-view restriction, audio handling, native-nav cancellation, etc.). This file documents the navigation framework and APIs.

## Overview

Navigation apps have more capabilities than any other CarPlay category:

- **Base view** for drawing maps
- **CarPlay Dashboard** second map
- **Instrument cluster** map display
- **HUD metadata** for maneuver display in head-up displays and smaller cluster screens
- **Multitouch gestures**

This additional surface area carries additional rules. Start with the base-view-is-for-maps-only rule (Dev Guide p.7 rule #2).

## Supported Displays

Source: *CarPlay Developer Guide*, Oct 2026, p.35.

- Map in the center display; a second map in CarPlay Dashboard or the instrument cluster display; upcoming maneuvers shared with the vehicle (cluster and HUD metadata); touch gestures
- From iOS 26.4: share the destination, and share the route, with the vehicle
- `iOS27`: map panels

"Support these capabilities for a seamless experience in all vehicle configurations."

## Base View

Source: *Developer Guide* p.36, reinforced at p.7 (Guidelines rule #2).

**Rule:** "The base view must be used exclusively to draw a map, and cannot be used to draw alerts, overlays, or other UI elements. All UI elements that appear on the screen, including the navigation bar and map buttons, must be implemented using other templates."

- Your app won't receive direct tap or drag events in the base view — the map template routes input.
- Draw on different aspect ratios, resolutions, and light/dark modes.
- Read the current mode via `contentStyle` on your `CPTemplateApplicationScene`.
- React to mode changes in the scene delegate's `contentStyleDidChange(_:)`.
- Observe the **safe area** — the portion of the map not obscured by buttons.

## Startup

Source: *Developer Guide* p.43.

### Application scene manifest

Navigation apps declare two CarPlay scenes — one for the main window, one for the CarPlay Dashboard — plus (optionally) instrument cluster.

```xml
<key>UIApplicationSceneManifest</key>
<dict>
    <!-- Declare support for CarPlay Dashboard. -->
    <key>CPSupportsDashboardNavigationScene</key>
    <true/>
    <!-- Declare support for instrument cluster displays. -->
    <key>CPSupportsInstrumentClusterNavigationScene</key>
    <true/>
    <!-- Declare support for multiple scenes. -->
    <key>UIApplicationSupportsMultipleScenes</key>
    <true/>
    <key>UISceneConfigurations</key>
    <dict>
        <!-- Device scenes -->
        <key>UIWindowSceneSessionRoleApplication</key>
        <array>
            <dict>
                <key>UISceneClassName</key><string>UIWindowScene</string>
                <key>UISceneConfigurationName</key><string>Phone</string>
                <key>UISceneDelegateClassName</key><string>MyAppWindowSceneDelegate</string>
            </dict>
        </array>
        <!-- Main CarPlay scene -->
        <key>CPTemplateApplicationSceneSessionRoleApplication</key>
        <array>
            <dict>
                <key>UISceneClassName</key><string>CPTemplateApplicationScene</string>
                <key>UISceneConfigurationName</key><string>CarPlay</string>
                <key>UISceneDelegateClassName</key><string>MyAppCarPlaySceneDelegate</string>
            </dict>
        </array>
        <!-- CarPlay Dashboard scene -->
        <key>CPTemplateApplicationDashboardSceneSessionRoleApplication</key>
        <array>
            <dict>
                <key>UISceneClassName</key><string>CPTemplateApplicationDashboardScene</string>
                <key>UISceneConfigurationName</key><string>CarPlay-Dashboard</string>
                <key>UISceneDelegateClassName</key><string>MyAppCarPlayDashboardSceneDelegate</string>
            </dict>
        </array>
        <!-- Instrument cluster scene -->
        <key>CPTemplateApplicationInstrumentClusterSceneSessionRoleApplication</key>
        <array>
            <dict>
                <key>UISceneClassName</key><string>CPTemplateApplicationInstrumentClusterScene</string>
                <key>UISceneConfigurationName</key><string>CarPlay-Instrument-Cluster</string>
                <key>UISceneDelegateClassName</key><string>MyAppCarPlayInstrumentClusterSceneDelegate</string>
            </dict>
        </array>
    </dict>
</dict>
```

Source: *Developer Guide* p.64-65.

### Scene delegate lifecycle

```swift
// Main CarPlay scene
func templateApplicationScene(
    _ scene: CPTemplateApplicationScene,
    didConnect interfaceController: CPInterfaceController,
    to window: CPWindow
) {
    self.interfaceController = interfaceController
    self.carWindow = window

    // Create map view controller and assign as window root
    let rootViewController = MapRootViewController()
    window.rootViewController = rootViewController

    // Create map template and set as root template
    let mapTemplate = createRootMapTemplate()
    interfaceController.setRootTemplate(mapTemplate, animated: false, completion: nil)
}
```

Retain references to both the `CPInterfaceController` and the `CPWindow` for the duration of the CarPlay session. Source: *Developer Guide* p.43.

### Initial map template buttons

"Create a default set of navigation bar buttons and map buttons and assign them to the root map template. Specify navigation bar buttons by setting up the `leadingNavigationBarButtons` and `trailingNavigationBarButtons` arrays. Specify map buttons by setting up the `mapButtons` array."

"If your CarPlay navigation app supports panning, one of the buttons you create must be a pan button that lets people enter panning mode. The pan button is essential in vehicles that don't support panning via the touch screen."

## Route Guidance Lifecycle

Source: *Developer Guide* p.44.

```dot
digraph routeguidance {
    start [label="Start" shape=ellipse];
    select [label="Select destination" shape=box];
    preview [label="Preview" shape=box];
    choose [label="Choose route and\nstart guidance" shape=box];
    view [label="View trip info\n+ upcoming maneuvers" shape=box];
    end [label="End guidance" shape=box];
    reroute [label="Re-route\n(segments form\nfrom iOS 26.4)" shape=box];

    start -> select;
    select -> preview;
    preview -> choose;
    choose -> view;
    view -> end;
    view -> reroute;
    reroute -> view;
}
```

### Select destination

"Use `CPInterfaceController` to present templates that allow people to specify a destination. To present a new template, use `pushTemplate` with a supported `CPTemplate` class such as `CPGridTemplate`, `CPListTemplate`, `CPSearchTemplate`, or `CPVoiceControlTemplate`."

"You may present multiple templates in succession to support hierarchical selection. For example, you can show a list template that includes list items which lead to additional sublists when selected. Be sure to set `showsDisclosureIndicator` to `true` for list items that support hierarchical browsing, and push a new list template when the list item is selected. **Hierarchical selections must never exceed five levels of depth.**"

Source: *Developer Guide* p.45.

### Preview

"After the driver has selected a destination and you are ready to show trip previews, use `CPMapTemplate.showTripPreviews` to provide an array of up to **12 `CPTrip` objects**."

- Each `CPTrip` represents a journey: origin, destination, up to 3 route choices, and estimates for remaining time and distance.
- Use `CPRouteChoice` for each route. "Your descriptions for each route are provided as arrays of variable length strings in descending order of length (longest string first). CarPlay will display the longest string that fits in the available space on the screen."
- Always provide travel estimates via `CPMapTemplate.updateEstimates(_:for:)` and update them when remaining time or distance changes.
- You can customize the names of the start, overview, and additional-routes buttons in the trip preview panel.

Source: *Developer Guide* p.45.

### Trip preview panel

Displays up to 12 potential destinations. "The trip preview panel is typically the result of a destination search. When a trip is being previewed, show a visual representation of that trip in your base view." (p.38)

### Route choice panel

Displays potential routes for a trip. "Each route should have a clear description. For example, a summary and optional description for a route could be 'Via I-280 South' and 'Traffic is light.'" (p.38)

### Map panels `iOS27`

On iOS 27 navigation apps gain **map panels** — overlay panels you drive independently of the map, pushed onto a panel stack over `CPMapTemplate`. They generalize the trip-preview and route-choice panels above into a composable, scrollable UI built from sections of typed items. The older `showTripPreviews`/route-choice path above still works; map panels are the iOS 27 way to build richer, multi-section trip UI. iOS-only (unavailable tvOS/macOS/watchOS).

```swift
let section = CPMapPanelSection(title: "Routes", items: [
    CPMapPanelItem(trip: trip) { item, done in /* selected */ done() },
    CPMapPanelItem(routeChoice: choice) { item, done in done() },
    CPMapPanelItem(routeDetails: [detail]) { item, done in done() },
    CPMapPanelItem(chargingStationConnection: connection) { item, done in done() },
    CPMapPanelItem(mapTemplateWaypoint: waypoint, image: nil) { item, done in done() },
])
let panel = CPMapPanel(
    title: "Trip",
    sections: [section],
    buttonConfiguration: CPMapPanelButtonConfiguration(
        primaryAction: goButton, secondaryButton: nil, travelEstimates: estimates))
panel.delegate = self                            // CPMapPanel.Delegate: panelDidShow(_:) / panelDidHide(_:)

mapTemplate.showPanel(panel) { success, error in }   // or pushPanel(_:completion:) onto the stack
// mapTemplate.popPanel(completion:) / mapTemplate.hidePanel(completion:)
```

- `CPMapPanel` (a `CPPanel`) holds `sections` of `CPMapPanelSection`, each with `CPMapPanelItem`s, plus an optional `CPMapPanelButtonConfiguration` for the bottom action (e.g. "Go" / "End"), which can carry `travelEstimates` and an optional `secondaryButton` (`CPButton`, which may be configured with an image).
- `CPMapPanelItem` (a `CPPanelItem`) is built from a `CPTrip`, `CPTravelEstimates`, `CPRouteChoice`, an array of `CPRouteDetail`, a `CPChargingStationConnection`, a `CPMapTemplateWaypoint` (+ optional image), grid buttons (`init(gridButtons:)`), or a plain `CPListItem`. All except the grid-button and list-item forms take a selection handler, `(item, completion)`; call the completion when you finish.
- `CPMultiStopCardConfiguration` (title, optional image, up to two text buttons) sets up the multi-stop card, which CarPlay presents itself; it isn't a `CPMapPanel` you pass to `showPanel`. Return it from the `CPMapTemplateDelegate` method `multiStopCardConfigurationForMapTemplate(_:)` (async; the completion-handler form is `mapTemplate(_:didRequestMultiStopCardConfigurationWithCompletion:)`), which CarPlay calls when the driver taps the ETA tray.

**Waypoints in a multi-stop trip** — the stops the driver can edit are `CPNavigationWaypoint`
(iOS 26.4); the panel-item `CPMapTemplateWaypoint` above wraps one together with its travel estimates.
On `iOS27`, `CPMapTemplateDelegate` asks whether to offer the feature at all via
`mapTemplateShouldProvideMultiStopRouting(_:)`, and reports edits via
`mapTemplate(_:didRequestToRemove:)` (the ObjC selector is `didRequestToRemoveWaypoint:` — Swift
drops the noun) and `mapTemplate(_:didRequestToRemoveDestination:)` (which keeps it). Reroute in
response to either. `iOS27` also deprecates the waypoint's `name` and `address` in favor of
`nameVariants` and `addressVariants` (both `[String]`, read-only). Pass them to the waypoint's
initializer, most preferred first, instead of truncating a single string yourself.

**EV charging** `iOS27` — `CPChargingStationConnection` describes a charger a vehicle can route to: a `connector` (`CPChargingStationConnectionConnector` — `.ccs1`/`.ccs2`/`.j1772`/`.chaDeMo`/`.mennekes`/`.gbtDC`/`.gbtAC`/`.nacsDC`/`.nacsAC`), a `voltage` (`Measurement<UnitElectricPotentialDifference>`), and a `power` (`Measurement<UnitPower>`). Surface it as a `CPMapPanelItem` so the driver can pick a charging stop; an EV can also ask to add a charging stop while you share your route (see *Share route with the vehicle* below).

Source: WWDC26-212; CarPlay SDK headers (iOS 27.0).

### Choose route and start guidance

```swift
// selectedPreviewFor: — driver picked a different route; update base view
// startedTrip: — driver confirmed; start guidance
func mapTemplate(_ mapTemplate: CPMapTemplate, startedTrip trip: CPTrip, using routeChoice: CPRouteChoice) {
    mapTemplate.hideTripPreviews()

    let session = mapTemplate.startNavigationSession(for: trip)
    // While calculating initial maneuvers, set pause state so CarPlay displays the correct state
    session.pauseTrip(for: .loading, description: nil)

    // Update nav bar and map buttons for in-guidance state
    mapTemplate.leadingNavigationBarButtons = endGuidanceButtons
}
```

Source: *Developer Guide* p.46.

### View trip information and upcoming maneuvers

During turn-by-turn guidance, update `upcomingManeuvers` with information on upcoming turns. Each `CPManeuver` can include:

- **Symbol** (`symbolImage`) — a `UIImage` with light and dark variants. It replaces `symbolSet` and its `CPImageSet`, deprecated since iOS 13, which the guide still names. Shown in the route guidance card and related notifications.
- **Instruction** (`instructionVariants`) — array of strings in **descending length order** (longest first). CarPlay picks the longest that fits. Example: `["Turn Right on Solar Circle", "Turn Right on Solar Cir.", "Turn Right"]`.
- **Attributed instruction** (`attributedInstructionVariants`) — optional, supports embedded images (e.g. a highway shield). "Note that other text attributes including text size and fonts will be ignored. If you provide `attributedInstructionVariants`, always provide text-only `instructionVariants` since CarPlay vehicles may not always support attributed strings."
- **Metadata** — maneuverType, maneuverState, junctionType, trafficSide, and lane guidance for display in the instrument cluster or HUD (see below).

"Add as many maneuvers as possible to `upcomingManeuvers`. At minimum, your app must maintain at least one upcoming turn in the `maneuvers` array at all times, and in cases where there are two maneuvers in quick succession, provide a second maneuver which may be shown on the screen simultaneously."

If you provide a second maneuver, customize its appearance via `CPManeuverDisplayStyle` returned by `CPMapTemplateDelegate`. The display style only applies to the second maneuver.

Source: *Developer Guide* p.47.

### Lane guidance (via the second maneuver)

"If your app provides lane guidance information, you must use the second maneuver to show lane guidance. Create a second maneuver containing `symbolSet` with dark and light images that occupy the full width of the guidance panel (**maximum size 120pt × 18pt**), provide an empty array for `instructionVariants`, and in the `CPMapTemplateDelegate`, return a symbol style of `CPManeuverDisplayStyleSymbolOnly` for the maneuver."

Source: *Developer Guide* p.48. The guide is written against the Objective-C API; in Swift that constant is spelled `.symbolOnly`, and in place of the deprecated `symbolSet` you set `symbolImage`.

### Estimate updates

- Use `CPNavigationSession.updateEstimates(_:for:)` to update estimates for each maneuver.
- Use `CPMapTemplate.updateEstimates(_:for:)` to update overall trip estimates.
- "Only update estimates when significant changes occur, such as when the number of remaining minutes changes."

### Navigation alerts

```swift
let alert = CPNavigationAlert(
    titleVariants: ["Heavy traffic ahead", "Traffic ahead"],
    subtitleVariants: ["Alternate route available, arrives 10 min earlier", "Alternate 10 min faster"],
    image: trafficImage,
    primaryAction: CPAlertAction(title: "Re-route", style: .default, handler: { _ in }),
    secondaryAction: CPAlertAction(title: "Continue", style: .cancel, handler: { _ in }),
    duration: 30.0  // 0 for no auto-dismiss
)
mapTemplate.present(navigationAlert: alert, animated: true)
```

"Navigation alerts can be configured to automatically disappear after a fixed interval. They may also be shown as a notification, even when your app is not in the foreground."

Alerts support longer subtitle text, no action buttons (simple close), and action buttons with custom colors.

Source: *Developer Guide* p.41, p.48.

#### Avatar alerts and an action array `iOS27`

27 adds a second initializer that replaces the fixed primary/secondary pair with an `actions` array
and splits imagery into two roles — an `avatarImage` (who the alert is about: a rider, a contact)
and an `alert` image (what it is about):

```swift
let alert = CPNavigationAlert(
    titleVariants: ["Rider is waiting", "Rider waiting"],
    subtitleVariants: ["Arrive in 2 min"],
    avatarImage: riderPhoto,
    alert: nil,
    actions: [CPAlertAction(title: "Message", style: .default) { _ in }],
    duration: 30.0
)
alert.showsCloseButton = false  // defaults to true
mapTemplate.present(navigationAlert: alert, animated: true)
```

**The Swift label is `alert:`, not `alertImage:`.** The ObjC selector is
`initWithTitleVariants:subtitleVariants:avatarImage:alertImage:actions:duration:`, but the Swift
name drops the `Image` suffix on that one parameter only — `avatarImage:` keeps it. Writing
`alertImage:` in Swift fails with *"has been renamed to
`init(titleVariants:subtitleVariants:avatarImage:alert:actions:duration:)`"*.

`showsCloseButton` defaults to `true`. Set it to `false` to hide the button; with an empty `actions`
array the button shows regardless. Read the limits from the class properties rather than hardcoding
them: `CPNavigationAlert.maximumActionsCount` (extra actions are dropped),
`.maximumAvatarImageSize` and `.maximumAlertImageSize`.

### End guidance

"When route guidance is paused, canceled, or finished, call the appropriate method in `CPNavigationSession`. In some cases, CarPlay route guidance may be canceled by the system. For example, if the car's native navigation system starts route guidance, CarPlay route guidance automatically terminates. In this case, your delegate will receive `mapTemplateDidCancelNavigation` and you should end route guidance immediately."

Source: *Developer Guide* p.49, reinforcing navigation rule #6 on p.7.

### Re-route (segments form from iOS 26.4)

"When route guidance is paused you can return to an active guidance state by using the `CPNavigationSession` method `resumeTrip(updatedRouteSegments:currentSegment:rerouteReason:)`." That method is iOS 26.4.

The earlier form, `resumeTrip(updatedRouteInformation:)` with a `CPRouteInformation` object, is **deprecated as of iOS 26.4** — keep it only for deployments that still target 26.0 through 26.3. iOS 27 adds `resumeNavigation(updatedTrip:…)` for when the destination itself changes (see *Reroute with a replacement trip* below).

Source: *Developer Guide* p.49.

### Share destination with the vehicle — from iOS 26.4

Lets the driver hand your trip's destination to the vehicle's built-in navigation. Set
`hasShareableDestination = true` on the `CPTrip`; if the vehicle can accept a destination, a share
button appears during route selection, followed by a confirmation alert. CarPlay sends the trip's
`destinationWaypoint` (name, address, coordinates), not the deprecated `destination` map item.
`CPMapTemplateDelegate` reports the outcome:

| Callback | When |
|---|---|
| `mapTemplate(_:willShareDestinationFor:)` | the destination is about to be sent |
| `mapTemplate(_:didShareDestinationFor:)` | the vehicle accepted it |
| `mapTemplate(_:didFailToShareDestinationFor:error:)` | the vehicle could not use it |

Source: *CarPlay Developer Guide*, Oct 2026, p.60.

### Share route with the vehicle — from iOS 26.4

Vehicles with driver-assistance or EV routing features work best when they know your route: they
may offer lane guidance, match their own route to yours, or give feedback based on charge state.

- Opt in by returning `true` from `mapTemplateShouldProvideRouteSharing(_:)`. Per trip,
  `CPTrip.routeSegmentsAvailableForRegion` (default `true`) turns it off where it isn't available,
  such as an unsupported region.
- Fill the session's `routeSegments` in chronological order with `addRouteSegments(_:)`, and keep
  `currentSegment` current as the trip progresses. A `CPRouteSegment` is one leg: origin,
  destination, coordinates, maneuvers, and lane guidance.
- To change the route, `pauseTrip(for:description:)`, then
  `resumeTrip(updatedRouteSegments:currentSegment:rerouteReason:)` with the new segments.
- `mapTemplate(_:didReceiveUpdatedRouteSource:)` reports how the vehicle is using your destination
  and route (`CPRouteSource`).

**Vehicle-initiated waypoints.** While navigating, a vehicle can ask to add a stop, such as an EV
adding a charger: `mapTemplate(_:didRequestToInsert:into:completion:)` delivers a
`CPNavigationWaypoint` and the segment. Call the completion with updated `CPTravelEstimates` to use
the default UI, then watch `mapTemplate(_:waypoint:accepted:forSegment:)`; leave it uncalled to show
your own UI. Once the stop is accepted, pause the trip and resume it with segments that include it.
When not navigating, the request arrives as `mapTemplate(_:didReceiveRequestForDestination:)`: show
a trip preview for that destination.

Source: *CarPlay Developer Guide*, Oct 2026, p.61.

#### Route-sharing state `iOS27`

`CPNavigationSession` reports whether the vehicle supports route sharing and whether a vehicle
feature is using it:

| Property | Meaning |
|---|---|
| `isRouteSharingSupported` | the vehicle can consume a shared route at all |
| `isRouteSharingEnabled` | a vehicle feature relying on the built-in route is currently on |

Enablement is **driven by the system, not by you** — observe
`mapTemplate(_:didUpdateRouteSharingEnabled:)` rather than polling:

```swift
func mapTemplate(_ mapTemplate: CPMapTemplate, didUpdateRouteSharingEnabled enabled: Bool) {
    // true: a vehicle feature that relies on the built-in navigation route is on. false: none is.
}
```

Check `isRouteSharingSupported` before surfacing any route-sharing UI.

### Reroute with a replacement trip `iOS27`

`resumeTrip` resumes the *existing* trip (the segments form above, or its deprecated 17.4 form). 27
adds a form that swaps in a new trip and states why, so the system can distinguish a missed turn from
a mandated detour:

```swift
session.resumeNavigation(
    updatedTrip: newTrip,
    routeSegments: segments,
    currentSegment: current,
    rerouteReason: .missedTurn
)
```

`CPRerouteReason` (iOS 26.4): `.unknown`, `.alternateRoute`, `.mandated`, `.missedTurn`, `.offline`,
`.waypointModified`.

### Options panel on an active session `iOS27`

`CPNavigationSession.optionsPanel` takes a `CPMapPanel` (see "Map panels" above). CarPlay shows it
when the driver taps the ellipsis button on the travel estimates:

```swift
session.optionsPanel = CPMapPanel(title: "Options", sections: [section], buttonConfiguration: nil)
```

## Multitouch

Source: *Developer Guide* p.50, *WWDC25-216*.

"Many vehicles support touch gestures to zoom, pitch, and rotate maps. If a vehicle supports touch gestures in CarPlay, drivers can also interact with your navigation app."

`CPMapTemplate` receives callbacks for multitouch gestures:

- **Zoom**: pinch to zoom, double tap (zoom in), two-finger double tap (zoom out).
- **Pitch**: two-finger slide up, two-finger slide down.
- **Rotate**: two-finger clockwise rotate, two-finger counterclockwise rotate.

Respect the HIG: "Touch gestures must only be used for their intended purpose on the map (pan, zoom, pitch, and rotate)." (*Developer Guide* p.7 navigation rule #5).

## Keyboard and List Restrictions

Source: *Developer Guide* p.51.

"Some cars limit keyboard use and the lengths of lists while driving. iOS automatically disables the keyboard and reduces list lengths when the car indicates it should do so. However, if your app needs to adjust other user interface elements in response to these changes, you can receive notifications when the limits change."

```swift
final class CarLimits: NSObject, CPSessionConfigurationDelegate {
    private var sessionConfiguration: CPSessionConfiguration?

    func start() {
        sessionConfiguration = CPSessionConfiguration(delegate: self)
    }

    func sessionConfiguration(
        _ sessionConfiguration: CPSessionConfiguration,
        limitedUserInterfacesChanged limitedUserInterfaces: CPLimitableUserInterface
    ) {
        if limitedUserInterfaces.contains(.keyboard) {
            // Disable keyboard icon, show alternative affordance
        }
        if limitedUserInterfaces.contains(.lists) {
            // Shorter list expected — prioritize most-relevant items
        }
    }
}
```

## Voice Prompts

Source: *Developer Guide* p.52-53, and *Developer Guide* p.7 navigation rule #7 ("Correctly handle audio").

### Audio session configuration

CarPlay navigation apps must use this configuration when playing voice prompts:

1. Set the audio session category to `AVAudioSession.Category.playback`.
2. Set the audio session mode to `AVAudioSession.Mode.voicePrompt`.
3. Set the audio session category options to `[.interruptSpokenAudioAndMixWithOthers, .duckOthers]`.

```swift
try AVAudioSession.sharedInstance().setCategory(
    .playback,
    mode: .voicePrompt,
    options: [.interruptSpokenAudioAndMixWithOthers, .duckOthers]
)
```

- Voice prompts play over a separate channel and mix with car audio sources including FM radio.
- `interruptSpokenAudioAndMixWithOthers` pauses spoken-audio apps (podcasts, audiobooks) and mixes with music apps.
- `duckOthers` lowers the volume of other audio while your prompt plays.

### Activate and deactivate

"Keep your audio session deactivated until you are ready to play a voice prompt. Call `setActive` with `true` only when a voice prompt is ready to play. You may keep the audio session active for short durations if you know that multiple audio prompts are going to be played in rapid succession. However, while your `AVAudioSession` is active, music apps will remain ducked, and apps with spoken audio will remain paused. Don't hold on to the active state for more than few seconds if audio prompts are not playing."

"When you are done playing a voice prompt, call `setActive` with `false` to allow other audio to resume."

### Prompt style

"In some cases it doesn't make sense to play a voice prompt. For example, the driver may be on a phone call or in the middle of using Siri."

Check `AVAudioSession.promptStyle` before playing each voice prompt:

| Prompt style | Action |
|---|---|
| `.none` | Don't play any sound |
| `.short` | Play a tone |
| `.normal` | Play a full spoken prompt |

## Second Map in CarPlay Dashboard or Instrument Cluster

Source: *Developer Guide* p.54-55.

"People using your navigation app want to see important information, even when your app is not the foreground app in CarPlay."

### Dashboard

- `CPTemplateApplicationDashboardScene` subclass of `UIScene`.
- `CPDashboardController` manages the dashboard; `CPDashboardButton` for in-card buttons.
- Two buttons can appear in the guidance card area when not actively navigating — drivers interact via dashboard buttons as well as within your main app interface.

### Instrument cluster

- `CPTemplateApplicationInstrumentClusterScene` subclass of `UIScene`.
- `CPInstrumentClusterController` manages the cluster display.
- Some cars may allow the driver to zoom in and out — respond in your delegate.
- If your app includes a compass or speed limit, the corresponding delegate will tell your app whether it's appropriate to draw them.

### Drawing guidelines

"When drawing maps in the instrument cluster, you must follow these guidelines:

- Draw a minimal version of your map with minimal clutter
- Show a detailed view of the upcoming route, not an overview
- Ensure the current heading is facing up (the top of the screen)"

Observe safe areas and light/dark mode (via `contentStyle` on the cluster scene, observed through `contentStyleDidChange(_:)`). The view area may be partially obscured — override `viewSafeAreaInsetsDidChange` and use `safeAreaLayoutGuide` to keep important content visible.

## Metadata in Instrument Cluster or HUD

Source: *Developer Guide* p.56-59. "Metadata can include maneuver state, maneuver type (e.g. 'turn right', 'make a U-turn'), junction type, and lane guidance information."

### Declaring support

```swift
func mapTemplateShouldProvideNavigationMetadata(_ mapTemplate: CPMapTemplate) -> Bool {
    return true
}
```

### Providing maneuvers

Supply multiple maneuvers including maneuver type and lane guidance when route guidance starts. Use `CPNavigationSession.add(_:)` with an array of `CPManeuver` (and again with an array of `CPLaneGuidance`).

"Provide as many maneuvers as possible to support vehicles that display multiple maneuvers in the instrument cluster or HUD, and to improve performance. Additional maneuvers can be added during route guidance."

### Maneuver state machine

"Set the current road name, and update the maneuver state which indicates progress within a maneuver. When approaching a maneuver, the maneuver state should transition from `continue` → `initial` → `prepare` → `execute` → `continue`."

| State | Description |
|---|---|
| `continue` | Continue along this route until next maneuver |
| `initial` | Maneuver is in the near future |
| `prepare` | Maneuver is in the immediate future |
| `execute` | In maneuver |

### Required maneuver properties

- `maneuverType`
- `junctionType`
- `trafficSide`

"Note that maneuver metadata supplements the `symbol` and `instruction` which is used on the CarPlay screen." The metadata drives what instrument clusters and HUDs render; the symbol/instruction drive the main CarPlay screen.

### Lane guidance

Use `CPLaneGuidance` and `CPLane` to provide lane guidance metadata for the vehicle. Lane guidance metadata **supplements** showing lane guidance via `symbolImage` on the CarPlay screen — you typically do both.

### Maneuver type enum (full values)

`arriveAtDestination`, `arriveAtDestinationLeft`, `arriveAtDestinationRight`, `arriveEndOfDirections`, `arriveEndOfNavigation`, `changeFerry`, `changeHighway`, `changeHighwayLeft`, `changeHighwayRight`, `enterRoundabout`, `enter_Ferry`, `exitFerry`, `exitRoundabout`, `followRoad`, `highwayOffRampLeft`, `highwayOffRampRight`, `keepLeft` (compare `slightLeftTurn`), `keepRight` (compare `slightRightTurn`), `leftTurn` (angle -45° to -135°), `leftTurnAtEnd`, `noTurn` (default), `offRamp` (leave highway), `onRamp` (merge onto highway), `rightTurn` (angle 45° to 135°), `rightTurnAtEnd`, `roundaboutExit1`…`roundaboutExit19`, `sharpLeftTurn` (angle -135° to -180°), `sharpRightTurn` (angle 135° to 180°), `slightLeftTurn`, `slightRightTurn`, `startRoute`, `startRouteWithUTurn`, `straightAhead` (road name change implied), `uTurn`, `uTurnAtRoundabout`, `uTurnWhenPossible`.

### Junction type, traffic side, lane angles and status

| Junction type | |
|---|---|
| `intersection` | Single intersection with junction elements representing roads coming to a common point |
| `roundabout` | Roundabout with junction elements representing roads exiting the roundabout |

| Traffic side | |
|---|---|
| `right` | Right (or anti-clockwise for roundabouts) |
| `left` | Left (or clockwise for roundabouts) |

Lane angles specify angles (or a single angle) between -180° and +180°. Lane status:

| Lane status | |
|---|---|
| `notGood` | The vehicle should not take this lane |
| `good` | The vehicle can take this lane, but may need to move lanes again before upcoming maneuvers |
| `preferred` | The vehicle should take this lane to be in the best position for upcoming maneuvers |

Source: *Developer Guide* p.59.

## Maneuver Symbol Asset Sizes

Source: *Developer Guide* p.40. Provide variants for light and dark interfaces.

| Element | Max points | 3x pixels | 2x pixels |
|---|---|---|---|
| First maneuver symbol (one line) | 50 × 50 | 150 × 150 | 100 × 100 |
| First maneuver symbol (two lines) | 120 × 50 | 360 × 150 | 240 × 100 |
| Second maneuver symbol (symbol + instructions) | 18 × 18 | 54 × 54 | 36 × 36 |
| Second symbol (symbol only, lane guidance) | 120 × 18 | 360 × 54 | 240 × 36 |
| CarPlay Dashboard junction image | 140 × 100 | 420 × 300 | 280 × 200 |

### Dashboard variants

By default `symbolImage` defines what appears in both your app and the CarPlay Dashboard. If you need a different treatment for the Dashboard, also specify `dashboardSymbolImage` — CarPlay uses that variant when rendering in Dashboard. The same pattern applies to `junctionImage` / `dashboardJunctionImage` and `instructionVariants` / `dashboardInstructionVariants`. For notification banners, use `notificationSymbolImage` and `notificationInstructionVariants`.

## Testing Your Navigation App

Source: *Developer Guide* p.62-63. Test different display configurations to ensure your map drawing code works correctly. CarPlay supports landscape and portrait and scales from 2x at low resolutions to 3x at high resolutions.

### Recommended screen sizes

| Config | Size | Scale |
|---|---|---|
| Minimum (smallest CarPlay screen) | 748 × 456 px | 2.0 |
| Standard (typical default) | 800 × 480 px | 2.0 |
| High resolution (larger screens) | 1920 × 720 px | 3.0 |
| Portrait | 900 × 1200 px | 3.0 |

These sizes are presets in CarPlay Simulator.

### Recommended instrument cluster configurations

| Config | Scale | Size | Safe Area Origin | Safe Area Size |
|---|---|---|---|---|
| Minimum | 3x | 300 × 200 | 0, 0 | 300 × 200 |
| Basic | 2x | 640 × 480 | 0, 0 | 640 × 480 |
| Widescreen (wide safe area) | 3x | 1920 × 720 | 420, 0 | 1080 × 720 |
| Widescreen (small safe area) | 2x | 1920 × 720 | 640, 120 | 640 × 480 |

CarPlay Simulator has two cluster presets, **Standard Instrument Cluster** and **Widescreen Instrument Cluster**. For the sizes above, select the current vehicle configuration, choose **Manage…** to edit one, and specify the cluster's physical dimensions, view area, safe area, and safe area origin.

### Testing metadata

In CarPlay Simulator, start an active navigation session, click **Navigation** to view the next upcoming maneuver, then **Show More** to see the full sequence and lane guidance details.

## Common Mistakes

| Mistake | Why it fails | Fix |
|---|---|---|
| Drawing a route summary card inside the base view | Base view is map-only (Developer Guide navigation rule #2) | Use the map template's nav bar + panels, or push a list/information template |
| Omitting text-only `instructionVariants` when using `attributedInstructionVariants` | Not all CarPlay vehicles support attributed strings | Always provide both |
| Providing `instructionVariants` in random order | CarPlay picks the longest that fits — requires descending-length order | Sort longest-first |
| Using `traitCollection` for screen scale | Returns iPhone scale, not car scale | Use `carTraitCollection` |
| Not responding to `mapTemplateDidCancelNavigation` | Rule #6: must immediately terminate route guidance when native system takes over | Implement the delegate method; call `CPNavigationSession.cancelTrip()` |
| Holding audio session active between voice prompts | Keeps music ducked/spoken-audio paused even when not speaking | Only `setActive(YES)` when about to play; `setActive(NO)` immediately after |
| Skipping the HUD metadata because you already draw instructions on screen | Cluster/HUD renders from metadata, not from your screen drawing | Provide maneuver metadata via `mapTemplateShouldProvideNavigationMetadata` + add maneuvers/lanes |
| Overlaying extra UI on the instrument cluster | Cluster guidelines: minimal clutter, upcoming route only, heading up | Trim aggressively; no overview maps in the cluster |
| Testing only at 800×480@2x | Missing bugs at portrait, high-res, and cluster sizes | Test all four screen sizes + at least 2 cluster configs |
| Forgetting scene manifest for Dashboard/Cluster | Scenes never created; second map never appears | Add `CPSupportsDashboardNavigationScene` and `CPSupportsInstrumentClusterNavigationScene` to `UIApplicationSceneManifest` |

## Resources

**Primary source**: *CarPlay Developer Guide*, Oct 2026, pp.35-65.

**Related Axiom skills:**

- `carplay-hig.md` — 9 navigation-app design rules; driver-distraction framing (**start here**)
- `carplay-templates-ref.md` — all template APIs
- `avfoundation-ref.md` — `AVAudioSession` configuration details

**WWDC:**

- WWDC26-212 "Rev up your CarPlay app" — iOS 27 map panels (CPMapPanel/CPMapPanelItem/CPMapPanelSection), route details, EV charging connections
- WWDC25-216 "Turbocharge your app for CarPlay" — multitouch, CarPlay Ultra
- WWDC22-10016 "Get more mileage out of your app with CarPlay" — instrument cluster maps, CarPlay Simulator
- **WWDC20-10635** "Accelerate your app with CarPlay" — Dashboard
- WWDC18-213 "CarPlay Audio and Navigation Apps" — CPManeuver, CPTrip, CPNavigationSession origins
