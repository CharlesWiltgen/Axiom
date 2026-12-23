
# CarPlay HIG & Design Discipline

Authoritative design rules for CarPlay apps. Covers app category selection, Apple's 7 Universal Guidelines plus category-specific rules, driver distraction framing, and widgets, Live Activities, CarPlay Ultra, and multitouch.

## Overview

**CarPlay is stricter than iOS HIG.** The iPhone HIG is a set of recommendations. CarPlay apps need an entitlement that Apple grants only after reviewing your request against the criteria for the app category, and the Developer Guide states its rules as "must".

**Templates, not custom UI.** CarPlay apps don't draw their own controls. They pick from a fixed set of templates and supply data. iOS renders the UI onto the vehicle's display. Exception: navigation apps draw a map in the base view — and *only* a map.

**Driver distraction is the framing principle.** "CarPlay is designed for drivers to use while they're driving" (CarPlay HIG). Every rule in this document exists to keep eyes on the road.

**Time cost**: 5-15 minutes for category selection + guideline review. 30-60 minutes if you need to redo a design that breaks its category's rules.

## When to Use This Skill

- Choosing which CarPlay app category applies to your app
- Requesting a CarPlay entitlement (Apple reviews the request before granting it)
- Designing any CarPlay screen, flow, or notification
- Adding widgets or Live Activities to CarPlay
- Responding to Apple feedback on CarPlay design
- Reviewing a CarPlay implementation for HIG compliance
- Supporting CarPlay Ultra (every Ultra vehicle has multitouch, which navigation apps can handle)

## System Requirements

- From iOS 26.4: voice-based conversational apps and the updated voice control template
- `iOS27`: video apps

---

## Red Flags — Anti-Rationalization

These thoughts mean STOP — you're about to violate a CarPlay rule:

| Thought | Reality | Source |
|---|---|---|
| "I'll just show a one-time setup screen in CarPlay" | **"All CarPlay flows must be possible without interacting with iPhone."** Your app must be fully configured on iPhone before CarPlay use — the HIG's framing is "If your app requires setup on iPhone, make sure people perform it before the vehicle is in motion." | Dev Guide p.5 (#3) + HIG |
| "I'll show the message body — it's useful info" | **"Never show the content of messages, texts, or emails on the CarPlay screen."** Sender + group name in title/subtitle only. | Dev Guide p.5 (#6), p.28 |
| "I'll direct users to finish this on iPhone" | **"Never instruct people to pick up their iPhone to perform a task."** You can state an error condition, but not in words that ask people to use their iPhone. | HIG + Dev Guide p.5 (#2), 2017 Audio Guide p.18 |
| "I'll add a settings screen to tweak playback behavior" | **"Don't include features in CarPlay that aren't related to the primary task (e.g. unrelated settings, maintenance features, etc.)."** | Dev Guide p.5 (#4) |
| "I'll show lyrics below the Now Playing album art" | **"Never show song lyrics on the CarPlay screen."** (Audio apps only.) | Dev Guide p.5 (audio additional rule) |
| "I'll use a custom view for the selected route" | **"The base view must be used exclusively to draw a map. Do not draw windows, alerts, panels, overlays, or user interface elements in the base view."** All UI goes through templates. | Dev Guide p.7 (nav #2) |
| "I'll auto-play audio as soon as CarPlay connects" | **"In general, avoid beginning playback automatically unless your app's purpose is to play a single source of audio, or your app is resuming previously interrupted audio."** | HIG + 2017 Audio Guide p.17 |
| "We can add gamified challenges for long trips" | **"No gaming or social networking."** Every flow must also be "meaningful to use while driving". | Dev Guide p.5 (#4, #5) |
| "I'll use the Now Playing template to show our restaurant menu" | **"Use templates for their intended purpose, and only populate templates with the specified information types …"** | Dev Guide p.5 (#7) |
| "CarPlay apps are just iOS apps on a second screen" | They are not. Templates are rendered by iOS, not your app. Your app supplies data; iOS handles layout, input hardware abstraction, and screen resolution. | Dev Guide p.12, p.15 |

---

## The 7 Universal Guidelines

These apply to **every** CarPlay app, regardless of category. Apple labels them "Guidelines for all CarPlay apps" in the Developer Guide, and adds separate "Additional guidelines" per category (see per-category sections below). Source: *CarPlay Developer Guide*, Oct 2026, p.5.

1. **Primary purpose.** "Your CarPlay app must be designed primarily to provide the specified feature (for example, CarPlay audio apps must be designed primarily to provide audio playback services, CarPlay parking apps must be designed primarily to provide parking services, etc.)."

2. **Never direct to iPhone.** "Never instruct people to pick up their iPhone to perform a task. If there is an error condition, such as a required log in, you can let them know about the condition so they can take action when safe. However, alerts or messages must not include wording that asks people to manipulate their iPhone."

3. **All flows possible in CarPlay.** "All CarPlay flows must be possible without interacting with iPhone."

4. **Relevant to driving.** "All CarPlay flows must be meaningful to use while driving. Don't include features in CarPlay that aren't related to the primary task (e.g. unrelated settings, maintenance features, etc.)."

5. **No gaming or social networking.**

6. **No message content.** "Never show the content of messages, texts, or emails on the CarPlay screen."

7. **Templates as intended.** "Use templates for their intended purpose, and only populate templates with the specified information types (for example, a list template must be used to present a list for selection, album artwork in the now playing screen must be used to show an album cover, etc.)."

Apple separately defines "Additional guidelines" per category (see per-category sections below). Audio apps add the no-lyrics rule and, if they also play video, an AirPlay rule; navigation adds its own 9 rules.

---

## App Category Selection

CarPlay has **11 app categories**, each with a distinct entitlement and design rulebook. Pick exactly one. The guide's only exception for combining categories is EV charging plus fueling (p.4, p.14). An audio app may still offer "a mixture of audio and video playback services" (p.4). WWDC26-212 (2:19) goes further: if your content suits both, include both the audio and video entitlements. The guide's entitlement table (p.14) doesn't list that pair as combinable, so confirm it with Apple in your entitlement request.

The guide does not cover CarPlay automaker apps — "a specific category of app published by automakers" — so they are not counted here.

### Decision Tree

```dot
digraph carplay_category {
    start [shape=ellipse label="What does your app do?"];
    q1 [shape=diamond label="Plays audio\n(music, podcast, radio)?"];
    q2 [shape=diamond label="Navigation with\nturn-by-turn?"];
    q3 [shape=diamond label="Messaging or\nVoIP calling?"];
    q4 [shape=diamond label="Find/pay for\nEV charging?"];
    q5 [shape=diamond label="Find/pay for\ngasoline?"];
    q6 [shape=diamond label="Find/pay for\nparking?"];
    q7 [shape=diamond label="Drive-thru or\nQSR food order?"];
    q8 [shape=diamond label="Dispatch, routing,\nemergency services?"];
    q9 [shape=diamond label="Task that helps with\nthe drive (NOT a finder)?"];
    q10 [shape=diamond label="Voice-first\nconversational AI?"];
    q11 [shape=diamond label="Video playback\n(movies, TV, streaming)?"];

    audio [shape=box label="Audio\n(carplay-audio)"];
    nav [shape=box label="Navigation\n(carplay-maps)"];
    comm [shape=box label="Communication\n(carplay-communication)"];
    ev [shape=box label="EV Charging\n(carplay-charging)"];
    fuel [shape=box label="Fueling\n(carplay-fueling)"];
    park [shape=box label="Parking\n(carplay-parking)"];
    qsr [shape=box label="Quick Food Ordering\n(carplay-quick-ordering)"];
    safety [shape=box label="Public Safety\n(carplay-public-safety)"];
    driving [shape=box label="Driving Task\n(carplay-driving-task)"];
    voice [shape=box label="Voice Conversational\n(iOS 26.4, carplay-voice-based-conversation)"];
    video [shape=box label="Video\n(iOS 27, carplay-video)"];
    none [shape=octagon label="NOT eligible\nfor a CarPlay app"];

    start -> q1;
    q1 -> audio [label="yes"];
    q1 -> q2 [label="no"];
    q2 -> nav [label="yes"];
    q2 -> q3 [label="no"];
    q3 -> comm [label="yes"];
    q3 -> q4 [label="no"];
    q4 -> ev [label="yes"];
    q4 -> q5 [label="no"];
    q5 -> fuel [label="yes"];
    q5 -> q6 [label="no"];
    q6 -> park [label="yes"];
    q6 -> q7 [label="no"];
    q7 -> qsr [label="yes"];
    q7 -> q8 [label="no"];
    q8 -> safety [label="yes"];
    q8 -> q9 [label="no"];
    q9 -> driving [label="yes"];
    q9 -> q10 [label="no"];
    q10 -> voice [label="yes"];
    q10 -> q11 [label="no"];
    q11 -> video [label="yes"];
    q11 -> none [label="no"];
}
```

### Category Matrix

| Category | Entitlement | Needs | Template depth | Primary use |
|---|---|---|---|---|
| Audio | `com.apple.developer.carplay-audio` | — | 5 | Music, podcasts, audiobooks, radio |
| Communication | `com.apple.developer.carplay-communication` | — | 5 | SiriKit messaging or VoIP calling |
| Driving task | `com.apple.developer.carplay-driving-task` | — | 2 before iOS 26.4; 3 from iOS 26.4 | Tasks that *help with* the drive itself |
| EV charging | `com.apple.developer.carplay-charging` | — | 5 | Find/pay for charging sessions |
| Fueling | `com.apple.developer.carplay-fueling` | — | 3 | Find/pay for gasoline |
| Navigation | `com.apple.developer.carplay-maps` | — | 5 | Turn-by-turn directions |
| Parking | `com.apple.developer.carplay-parking` | — | 5 | Find/pay for parking |
| Public safety | `com.apple.developer.carplay-public-safety` | — | 5 | Dispatch, routing, vehicle/location search |
| Quick food ordering | `com.apple.developer.carplay-quick-ordering` | — | 2 before iOS 26.4; 3 from iOS 26.4 | Drive-thru / pickup QSR only |
| Video | `com.apple.developer.carplay-video` | `iOS27` | 5 | Video playback, AirPlay video streaming |
| Voice-based conversational | `com.apple.developer.carplay-voice-based-conversation` | from iOS 26.4 | 3 | Voice-first conversational AI |

*— = available at the OS 26 floor.* *Source: Developer Guide p.14, p.15; the video depth comes from the `CPInterfaceController.pushTemplate(_:animated:completion:)` doc comment, since the guide omits video.*

### Entitlement request flow

"To request a CarPlay app entitlement, go to http://developer.apple.com/carplay and provide information about your app, including the category of entitlement that you are requesting. You also need to agree to the CarPlay Entitlement Addendum. Apple will review your request. If your app meets the criteria for the CarPlay app category, Apple will assign a CarPlay app entitlement to your Apple Developer account and notify you." (Dev Guide p.13)

**Implication:** Apple reads your app description and judges whether it actually fits the category. A finder-style app doesn't fit "driving task" (p.6 rules it out), so check your app against the category rules below before you apply.

---

## Per-Category Design Rules

Each subsection lists Apple's published rules verbatim where possible. Source: *Developer Guide* pp.5-8.

### Audio apps

- Use CarPlay framework; the older MediaPlayer-only path (`com.apple.developer.playable-content`) is deprecated (Dev Guide p.68).
- **Never show song lyrics on the CarPlay screen.**
- "Audio apps that also provide video playback services in CarPlay must support AirPlay video streaming" (Dev Guide p.5).
- Don't open an audio session until ready to play — "People expect FM radio to continue to play until they explicitly choose to play an audio stream in your app" (Dev Guide p.30).
- "In general, avoid beginning playback automatically unless your app's purpose is to play a single source of audio, or your app is resuming previously interrupted audio" (HIG).
- "When necessary, automatically adjust audio levels, but don't change the overall volume" (HIG).
- Provide a navigable hierarchy of audio content: stations, albums, artists, titles.
- Ensure the app works when iPhone is locked: no access to `NSFileProtectionComplete` files or certain Keychain items (Dev Guide p.30), and so none to SQLite databases opened with `SQLITE_OPEN_FILEPROTECTION_COMPLETE`, which gives the database file that protection class (2017 Audio Guide p.19).

### Communication apps (SiriKit Messaging or VoIP Calling)

- Must provide **short-form text messaging**, VoIP calling, or both. Email is not short-form text messaging and is not permitted (Dev Guide p.6).
- **Text messaging requires all three SiriKit intents**: `INSendMessageIntent`, `INSearchForMessagesIntent`, `INSetMessageAttributeIntent` (Dev Guide p.6).
- **VoIP calling** must use CallKit and support `INStartCallIntent` (Dev Guide p.6).
- Notification content: "must only include information such as the sender and group name in the title and subtitle. **The contents of the message must never be shown in CarPlay**" (Dev Guide p.28).
- Entitlement: `com.apple.developer.carplay-communication`. The older `com.apple.developer.carplay-messaging` and `com.apple.developer.carplay-calling` entitlements are deprecated (Dev Guide p.68).

### Driving task apps

- "Tasks must actually *help* with the drive, not just be tasks that are done while driving" (Dev Guide p.6).
- Must use the provided templates — no custom maps or real-time video.
- **Do not show CarPlay UI for tasks unrelated to driving** (account setup, detailed settings).
- **Refresh rate caps**: UI data items no more than every 10 seconds; points of interest no more than every 60 seconds (Dev Guide p.6).
- "Do not create POI (point of interest) apps that are focused on finding locations on a map. Driving tasks apps must be primarily designed to accomplish tasks and are not intended to be location finders (for example, store finders)" (Dev Guide p.6).
- "Use cases outside of the vehicle environment are not permitted."

### EV charging / Fueling / Parking

Shared rules (Dev Guide p.6):
- "Must provide meaningful functionality relevant to driving (for example, your app can't just be a list of [EV chargers / fueling stations / parking locations])."
- "When showing locations on a map, do not expose locations other than [the category]."

EV charging and fueling entitlements may be combined in a single app (Dev Guide p.14).

### Public safety apps

- "Your app must be designed primarily to assist public safety organizations (firefighters, law enforcement, and ambulance) in the performance of their responsibilities such as dispatch, routing, and vehicle and location search" (Dev Guide p.7).

### Navigation apps (turn-by-turn directions)

Nine rules, all load-bearing. Source: *Developer Guide* p.7.

1. Must provide turn-by-turn directions with upcoming maneuvers.
2. **Base view must be used exclusively to draw a map.** Do not draw windows, alerts, panels, overlays, or UI elements. "For example, don't draw lane guidance information in the base view. Instead, draw lane guidance information as a secondary maneuver using the provided template."
3. Use each provided template for its intended purpose (maneuver images represent maneuvers only).
4. Must provide a way to enter panning mode — if panning is supported, include a pan button in the map template, since drag gestures aren't available in all vehicles.
5. Touch gestures only for their intended purpose (pan, zoom, pitch, rotate).
6. Immediately terminate route guidance when the vehicle's native system starts guidance (respond to `mapTemplateDidCancelNavigation`).
7. Correctly handle audio: voice prompts must mix with the vehicle's audio, and you must not needlessly activate sessions when no audio plays.
8. Map must be appropriate in each supported country.
9. "Be open and responsive to feedback. Apple may contact you in the event that Apple or automakers have input to design or functionality."

For the implementation layer (CPMapTemplate, CPNavigationSession, instrument cluster/HUD metadata, multitouch), see the separate `carplay-navigation-ref` skill.

### Quick food ordering apps

- Must be Quick Service Restaurant (QSR) apps "designed primarily for driving-oriented food orders (for example, drive thru, pick up) when in CarPlay and are not intended to be general retail apps (for example, supermarkets, curbside pickup)" (Dev Guide p.7).
- "Provide meaningful functionality relevant to driving …"
- **Simplified ordering only. Don't show a full menu.** Recent orders or favorites limited to 12 items each.
- Map locations must expose QSR locations only.

### Video apps `iOS27`

Source: *CarPlay Developer Guide*, Oct 2026, p.8.

- "Video apps must be designed primarily to provide video playback services."
- "Video apps must support AirPlay video streaming."

### Voice-based conversational apps — from iOS 26.4

- "Voice-based conversational apps must have a primary modality of voice upon launch; and after launch, appropriately respond to questions or requests and perform actions" (Dev Guide p.8).
- "Only hold an audio session open when voice features are actively being used."
- "Optimize for voice interaction in the driving environment (for example, don't show text or imagery in response to queries)."

---

## Widgets & Live Activities in CarPlay

Source: *Developer Guide* p.10-11, *WWDC25-216* @ 2:14 (widgets) and 5:07 (Live Activities).

### Widgets

- Support the `.systemSmall` family: `.supportedFamilies([.systemSmall])` (Dev Guide p.10).
- If your widget is unsuitable for the car, mark it disfavored: `.disfavoredLocations([.carPlay], for: [.systemSmall])` (Dev Guide p.10). "People can still choose to show your widget but interaction will be disabled."

**Disfavor your widget** when (Dev Guide p.5):
- It's a game or requires extensive interaction (more than ~6 taps/refreshes)
- It relies on data protection class A or B (generally non-functional because iPhone is locked)
- Its primary purpose is to launch your app on iPhone, and your app isn't a CarPlay app

Your app does **not** need to be a CarPlay app to support widgets. Widgets in CarPlay launch your app — but only if your app is *also* a CarPlay app. Use `widgetURL` or `Link`.

### Live Activities

- Live Activities are supported in CarPlay and CarPlay Ultra (Dev Guide p.11).
- Support the `.small` activity family: `.supplementalActivityFamilies([.small])`.
- If you don't support `.small`, CarPlay falls back to the compact leading + compact trailing views from your Dynamic Island configuration.
- Your app does **not** need to be a CarPlay app to support Live Activities.

### CarPlay Ultra

"CarPlay Ultra builds on the capabilities of CarPlay and provides the ultimate in-car experience by deeply integrating with the vehicle" (Dev Guide p.3). Any vehicle that supports CarPlay Ultra supports multitouch — design for multitouch input in navigation apps (see navigation-ref skill).

---

## Layout, Color & Assets (cross-category)

Source: CarPlay HIG (developer.apple.com/design/human-interface-guidelines/carplay).

### Layout

- Support resolutions **748×456** through **1920×720**; test portrait up to 900×1200 (Dev Guide p.62).
- "In general, place the most important content and controls in the upper half of the screen."
- "Don't clutter the screen with nonessential details and unnecessary visual embellishments."

### Color

- Use a limited palette coordinated with your app logo.
- Test under varied real-world lighting (direct sun, night, tunnel).
- Support both light and dark appearances — CarPlay signals via `contentStyle` / `contentStyleDidChange` (Dev Guide p.36).
- Ensure inclusive color usage (not the sole information channel).

### Icons

- Supply @2x and @3x assets.
- Icon sizes: **120×120** and **180×180 px**.
- Mirror your iPhone app icon design.
- **Don't use black for the icon's background.**

### Per-template asset sizes

| Element | Max points | 3x pixels | 2x pixels |
|---|---|---|---|
| Contact action button | 50×50 | 150×150 | 100×100 |
| Grid icon | 40×40 | 120×120 | 80×80 |
| Now playing action button | 20×20 | 60×60 | 40×40 |
| Tab bar icon | 24×24 | 72×72 | 48×48 |
| First maneuver symbol (1-line) | 50×50 | 150×150 | 100×100 |
| Dashboard junction image | 140×100 | 420×300 | 280×200 |

*Source: Developer Guide p.29, p.40.*

For tab bar icons, prefer SF Symbols for seamless integration with the system font.

---

## Error Handling & iPhone-Locked State

From HIG, *Developer Guide* p.30, and *CarPlay Audio App Programming Guide* (Mar 2017) p.19:

- **Report errors in CarPlay, not on the connected iPhone.** Populate the item list or present an alert within CarPlay with a localized error description.
- **"Never direct people to pick up their iPhone to read or resolve an error."** "Never lock people out of CarPlay because the connected iPhone requires input." "If people must resolve a problem on the connected iPhone, let them do so after the vehicle stops." (HIG)
- CarPlay is typically used while iPhone is locked. Test this path. You won't be able to access:
  - Files saved with `NSFileProtectionComplete`, or closed files saved with `NSFileProtectionCompleteUnlessOpen` (one opened while unlocked stays readable)
  - Keychain items with `kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly`, `kSecAttrAccessibleWhenUnlocked`, or `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`
  - SQLite databases opened with `SQLITE_OPEN_FILEPROTECTION_COMPLETE`, or with `…COMPLETEUNLESSOPEN` unless the connection was opened while unlocked (the flags give the database file the matching protection class)

---

## Notifications in CarPlay

Source: *Developer Guide* p.28.

- Supported in: communication, EV charging, parking, public safety, and driving task apps.
- **Not** supported in audio, navigation (route guidance uses the CarPlay framework directly, not UNNotification), quick food ordering, fueling, video, or voice-based conversational apps.
- Request authorization with the `.carPlay` option:

```swift
let options: UNAuthorizationOptions = [.badge, .sound, .alert, .carPlay]
UNUserNotificationCenter.current().requestAuthorization(options: options) { granted, error in
    // Enable or disable features based on authorization
}
```

- Create a notification category with `UNNotificationCategoryOptions.allowInCarPlay`.
- Users can show/hide your app's notifications in Settings — disable related features gracefully if the driver declines.
- "Notifications should be used sparingly in CarPlay and must be reserved for important tasks required while driving" (Dev Guide p.28).
- Communication apps: notifications must include sender/group name only, never message body.

---

## Expert Review Checklist

Before requesting the CarPlay entitlement or shipping, run through:

### Category fit
- [ ] My app fits exactly one CarPlay category (or EV+fueling combined, or audio+video entitlements per WWDC26-212, confirmed with Apple)
- [ ] My app is *primarily* designed for that category's purpose (not tacking CarPlay onto an unrelated app)
- [ ] I've read the category-specific rules for my category
- [ ] My app launches and is fully usable without any iPhone interaction

### Universal guidelines
- [ ] No gaming, no social networking, no unrelated settings
- [ ] No message/email/text body ever shown on the CarPlay screen
- [ ] No lyrics (audio apps)
- [ ] AirPlay video streaming supported (video apps, and audio apps that also play video)
- [ ] No prompts directing the user to iPhone — not in UI, not in errors
- [ ] Recording features disabled while CarPlay is active (except navigation and voice-based conversational apps, and then only with the voice control template showing)
- [ ] Templates used only for their intended purpose

### Layout and assets
- [ ] @2x AND @3x icons supplied (120×120, 180×180)
- [ ] Light AND dark appearances tested
- [ ] Tested at 748×456, 800×480, 1920×720, 900×1200 (portrait)
- [ ] Icon background is not black
- [ ] Critical content is in the upper half

### Error and locked-state
- [ ] Errors surface in CarPlay with a localized message
- [ ] No error message references iPhone
- [ ] Tested with iPhone locked (files, keychain, SQLite paths)

### Widgets, Live Activities, multitouch (if applicable)
- [ ] Widget supports `.systemSmall` or is marked `.disfavoredLocations([.carPlay])`
- [ ] Live Activity supports `.small` activity family (or falls back to Dynamic Island)
- [ ] Navigation app handles multitouch callbacks on `CPMapTemplate`

---

## Common Mistakes

| Mistake | Why it fails | Fix |
|---|---|---|
| Shoehorning a finder app into "driving task" | Driving task apps are for tasks that *help with* the drive, not location finders | Pick the correct category (parking/fueling/EV/QSR) or no CarPlay support |
| Building a custom UI with overlays on the map | "The base view must be used exclusively to draw a map." | Use templates (list, alert, navigation alert) for all non-map UI |
| Showing a setup/login screen on CarPlay launch | All flows must be possible without iPhone interaction | Require iPhone setup before first use; gracefully disable features in CarPlay with a CarPlay-native message |
| Auto-playing audio on connect | "Avoid beginning playback automatically unless your app's purpose is to play a single source of audio, or your app is resuming previously interrupted audio" | Wait for the user to select content, unless you are resuming interrupted audio or your app plays a single source |
| Notification body contains message text | "The contents of the message must never be shown in CarPlay" | Title = sender name, subtitle = group name (if applicable), body empty |
| Widget endlessly refreshes in CarPlay | Widgets that need more than about 6 taps/refreshes should be disfavored | `.disfavoredLocations([.carPlay], for: [.systemSmall])` |
| Letting users adjust playback audio via absolute volume | "Automatically adjust audio levels, but don't change the overall volume" | Use audio session mixing and ducking; let the car own overall volume |
| Forgetting to terminate route guidance on native system start | Navigation rule #6 | Handle `mapTemplateDidCancelNavigation`; end session immediately |

---

## Testing Your CarPlay App

- **CarPlay Simulator** — closest match to real-vehicle behavior. Supports screen-size configuration, light/dark content style, and instrument cluster (navigation apps). Two ways to open it:
  - **Built into Xcode** — open Device Hub, connect and select the iPhone, then choose **CarPlay Simulator** from the **Device** menu. It ships inside Xcode as a DeviceKit plugin (`CarPlaySimulator.devicekitplugin`), so there is nothing to download.
  - **Standalone Mac app** — download the *Additional Tools for Xcode* package from More Downloads (developer.apple.com/download/all); CarPlay Simulator is in the Hardware folder.

  **Both need a physical iPhone and neither can drive a booted simulator.** Verified structurally (the Xcode 27.3 plugin and standalone app 4.0): both link `MobileDevice.framework` and not CoreSimulator, the plugin skips simulators outright (*"Ignoring device that is a simulator"*), and editing the CarPlay configuration first asks you to *"connect iPhone to the Mac … with a USB cable"*. The Xcode 27.3 release notes list the cable as a known issue: Device Hub's CarPlay support needs the iPhone on USB, not paired over the network, and the iOS Simulator is not supported for CarPlay. This is a scheduling constraint, not a detail: these are the only CarPlay simulation paths, so a device-free testing session cannot happen. Confirm hardware is available before planning one.
- **No device-free CarPlay display** — neither Device Hub nor `simctl` offers one (verified structurally). The `com.apple.iphonesimulator CarPlayExtraOptions` default found in older notes does nothing: `defaults write` never validates key names, so it exits 0 while nothing reads the key. Do not treat exit 0 as evidence.
- **Real vehicle or aftermarket head unit** — required for what only a car shows: the vehicle's own audio interruptions (such as FM radio), Siri in the car, and the car's own instrument cluster hardware. With an aftermarket head unit, choose one with wireless CarPlay so the iPhone can stay cabled to Xcode (Dev Guide p.9).

For navigation-specific testing (cluster configurations, HUD metadata, screen sizes at 748×456 up to 1920×720), see `carplay-navigation-ref.md`. For the CarPlay audio testing loop, see `now-playing-carplay.md`. Source: *Developer Guide* p.9, pp.62-63.

---

## Resources

**Primary sources (Apple):**

| Source | Location |
|---|---|
| CarPlay HIG | developer.apple.com/design/human-interface-guidelines/carplay |
| CarPlay Developer Guide (Oct 2026) | developer.apple.com/download/files/CarPlay-Developer-Guide.pdf |
| CarPlay Audio App Programming Guide (Mar 2017) | developer.apple.com/carplay/documentation/CarPlay-Audio-App-Programming-Guide.pdf |
| CarPlay for developers (entitlement request) | developer.apple.com/carplay |

**WWDC sessions:**

- **WWDC25-216** "Turbocharge your app for CarPlay" — widgets, Live Activities, CarPlay Ultra, multitouch
- **WWDC22-10016** "Get more mileage out of your app with CarPlay" — fueling and driving task categories, CarPlay Simulator
- **WWDC20-10635** "Accelerate your app with CarPlay" — framework coverage, audio, communication
- **WWDC18-213** "CarPlay Audio and Navigation Apps" — audio architecture, maneuver model, right-hand-drive / dark mode adaptation
- **WWDC17-719** "Enabling Your App for CarPlay" — foundational design rules

**Related Axiom skills:**

- `now-playing-carplay.md` — CPNowPlayingTemplate customization (API mechanics)
- `carplay-templates-ref.md` — per-template reference
- `carplay-navigation-ref.md` — navigation-specific (base view, instrument cluster, HUD, multitouch)
- `avfoundation-ref.md` — AVAudioSession configuration for voice prompts
- `/skill axiom-integration` — App Intents and SiriKit integration for voice-first flows
- `/skill axiom-design` — general HIG principles (typography, color, Liquid Glass)

**Driver-distraction guidelines (background, not cited by Apple's guide):**

- NHTSA *Visual-Manual Driver Distraction Guidelines for In-Vehicle Electronic Devices* — the 2-second glance / 12-second total-task rule
- Alliance of Automobile Manufacturers *Driver Focus-Telematics Guidelines*
- ISO 15005 — ergonomic aspects of transport information and control systems: dialogue management principles
