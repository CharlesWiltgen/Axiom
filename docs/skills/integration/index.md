# Apple Intelligence & Integration

Skills for connecting your app to the rest of the system: Apple Intelligence and Siri, widgets and notifications, media, payments, networking, and location. Each entry below links to a page that explains what the skill covers and the questions it answers.

```mermaid
flowchart LR
    classDef router fill:#6f42c1,stroke:#5a32a3,color:#fff
    classDef discipline fill:#d4edda,stroke:#28a745,color:#1b4332
    classDef reference fill:#cce5ff,stroke:#0d6efd,color:#003366

    axiom_ai["axiom-ai router"]:::router
    axiom_integration["axiom-integration router"]:::router
    axiom_media["axiom-media router"]:::router
    axiom_payments["axiom-payments router"]:::router
    axiom_networking["axiom-networking router"]:::router
    axiom_location["axiom-location router"]:::router
    axiom_other["axiom-swift and axiom-apple-docs routers"]:::router

    subgraph ai_sg["Apple Intelligence"]
        foundation_models["foundation-models"]:::discipline
        fm_guardrails["foundation-models-guardrails"]:::discipline
        fm_adapters["foundation-models-adapters"]:::discipline
        fm_evaluations["foundation-models-evaluations"]:::discipline
        suggested_actions["suggested-actions"]:::discipline
    end
    axiom_ai --> ai_sg

    subgraph integration_sg["System experiences"]
        app_intents["app-intents"]:::discipline
        app_intents_ref["app-intents-ref"]:::reference
        siri_ai["siri-ai"]:::discipline
        siri_audio["siri-audio"]:::discipline
        siri_video["siri-video"]:::discipline
        siri_notes_reminders["siri-notes-reminders"]:::discipline
        app_discoverability["app-discoverability"]:::discipline
        extensions_widgets["extensions-widgets"]:::discipline
        live_activities["live-activities"]:::discipline
        push_notifications["push-notifications"]:::discipline
        local_push["local-push-connectivity"]:::discipline
        background_processing["background-processing"]:::discipline
        background_assets["background-assets"]:::discipline
        callkit["callkit-livecommunicationkit"]:::discipline
        accessorysetupkit["accessorysetupkit"]:::discipline
        eventkit_contacts["eventkit and contacts"]:::discipline
        weatherkit["weatherkit"]:::discipline
        shareplay["shareplay"]:::discipline
        localization["localization"]:::discipline
        privacy_ux["privacy-ux"]:::discipline
        in_app_purchases["in-app-purchases"]:::discipline
    end
    axiom_integration --> integration_sg

    subgraph media_sg["Media"]
        camera_capture["camera-capture"]:::discipline
        photo_library["photo-library"]:::discipline
        now_playing["now-playing"]:::discipline
        shazamkit["shazamkit"]:::discipline
        shareplay_playback["shareplay-playback"]:::discipline
        system_media_routing["system-media-routing"]:::discipline
        music_library["music-library"]:::discipline
        music_understanding["music-understanding"]:::discipline
        media_intelligence["media-intelligence"]:::discipline
        screen_capture["screen-capture"]:::discipline
        dockkit["dockkit"]:::discipline
        carplay_hig["carplay-hig"]:::discipline
        haptics["haptics"]:::reference
    end
    axiom_media --> media_sg

    subgraph payments_sg["Payments"]
        apple_pay_vs_iap["apple-pay-vs-iap"]:::discipline
        apple_pay["apple-pay"]:::discipline
        apple_pay_web["apple-pay-web"]:::discipline
        tap_to_pay["tap-to-pay"]:::discipline
        wallet_passes["wallet-passes"]:::discipline
        wallet_orders["wallet-orders"]:::discipline
    end
    axiom_payments --> payments_sg

    subgraph networking_sg["Networking"]
        networking["networking"]:::discipline
        networking_legacy["networking-legacy"]:::discipline
    end
    axiom_networking --> networking_sg

    subgraph location_sg["Location"]
        core_location["core-location"]:::discipline
        mapkit["mapkit"]:::discipline
    end
    axiom_location --> location_sg

    subgraph other_sg["Platforms and Apple docs"]
        tvos["tvos"]:::discipline
        apple_docs["apple-docs"]:::discipline
        apple_docs_research["apple-docs-research"]:::discipline
    end
    axiom_other --> other_sg
```

## Apple Intelligence and Siri

### [Foundation Models](./foundation-models)

On-device AI with Apple's Foundation Models framework:
- **`LanguageModelSession`** – Text generation and conversations
- **`@Generable`** – Structured output with Swift types
- **Streaming** – Progressive response display
- **Tool calling** – Letting the model call your code

**When to use:** Implementing on-device AI features, generating structured output, or debugging context overflow

**Requirements:** A device that supports Apple Intelligence, a supported region, and, on OS 26, Apple Intelligence turned on in Settings

### [Foundation Models Guardrails](./foundation-models-guardrails)

Deciding whether a Foundation Models feature keeps Apple's default content guardrails or relaxes them for transforming text the user already has, and showing that the choice is safe.

**When to use:** A legitimate prompt is refused with a guardrail violation, or you're considering `permissiveContentTransformations`

### [Foundation Models Custom Adapters](./foundation-models-adapters)

Training a custom adapter with Apple's Adapter Training Toolkit, shipping it through Background Assets, and loading it at runtime, with a fallback to the base model.

**When to use:** Prompting, `@Generable`, and tool calling have each been tried and the base model still isn't specific enough for your app

### [Evaluation-Driven Development](./foundation-models-evaluations)

Measuring whether a generative feature actually got better, when the same input produces different output on every run.

**When to use:** Changing a prompt, schema, tool, or model and needing to know whether quality improved, or building a regression suite for an AI feature

### [Suggested Actions](./suggested-actions)

A drop-in SwiftUI view that shows Apple Intelligence suggested actions for a message in a chat or email app, generated on-device.

**When to use:** Showing system-suggested actions inline for incoming messages

**Requirements:** iOS, iPadOS, macOS, Mac Catalyst, or visionOS 27+

### [App Intents: Traps That Compile](./app-intents)

App Intents code that builds cleanly and then fails when the system runs it:
- **Cold launches** – `@Dependency` values that don't exist yet when Siri starts your app
- **Re-running `perform()`** – Why an intent can charge twice, and where confirmations go
- **Results and errors** – Values the system can't see and errors Siri shows as generic
- **Saved shortcuts** – Entity identifiers and enum values that must never change

**When to use:** Writing or reviewing any App Intent, or before adding Siri AI support

### [App Intents Reference](/reference/app-intents-ref)

A reference for the App Intents framework, which exposes your app's actions and content to:
- **Siri and Apple Intelligence** – Voice commands and intelligent automation
- **Shortcuts** – User-created workflows and automations
- **Spotlight** – System-wide search
- **Focus filters** – Context-aware content filtering
- **Widgets and Live Activities** – Interactive system UI

It covers the three building blocks (`AppIntent`, `AppEntity`, `AppEnum`), parameter summaries, entity queries, background and foreground execution, authentication policies, `IndexedEntity`, and Mac automations.

**When to use:** Exposing app functionality to system experiences, adding Shortcuts support, or debugging intent resolution failures

### [Siri AI: Custom Actions and Content](./siri-ai)

Bringing your app's own actions and content to Siri AI, the Apple Intelligence version of Siri (the 27.3 Siri AI Developer Preview):
- **Tool intents** – `@AppIntent(.tool)` lets Siri call any intent, not only ones that fit a schema domain
- **Generable entities** – Values Siri writes itself from a request, like a flight search or a study plan
- **Entity properties** – Descriptions Siri reads, and properties hidden from it
- **App Skills** – Task guidance in a `Skills.skillsbundle`, checked at build time
- **Testing** – `sirimetadataanalyzer`, and SiriEvaluations through [siri-evaluations-ref](/reference/siri-evaluations-ref)

**When to use:** Making an app work with Siri AI, or debugging a tool Siri doesn't call or fills in wrongly

**Requirements:** iOS, iPadOS, macOS, or visionOS 27.3+ on a device with Apple Intelligence

### [Siri for Audio Apps](./siri-audio)

Making "play X in MyApp" work with every kind of Siri:
- **Audio schema domain** – Song, album, artist, playlist, podcast, audiobook, radio, and other audio entities, plus the `playAudio` intent
- **Search resolution** – An `IntentValueQuery` over `AudioSearch` that survives Siri's phrasing
- **SiriKit media** – `INPlayMediaIntent` for classic Siri (no Siri AI), with its authorization rules
- **Now Playing commands** – How "pause", "next", and "what song is this?" reach your app
- **Diagnostics** – "I can't play that", "hasn't added support for that with Siri", and cold-start failures

**When to use:** Adding Siri playback, liking, or add-to-playlist to a music, podcast, audiobook, or radio app, or debugging Siri requests that don't play

**Requirements:** iOS, iPadOS, macOS, or visionOS 27+ (Audio schemas)

### [Siri for Video Apps](./siri-video)

Making "play X in MyApp", trailers, and the watch list work with Siri AI:
- **Video schema domain** – Movie, TV show, season, episode, and creator-video entities, plus the play, trailer, and watch-list intents
- **Findable titles** – A searchable query everywhere, and Spotlight indexing except on tvOS, whose SDK has none
- **The search query** – The `VideoSearch` query Apple describes, which doesn't compile for Mac Catalyst
- **Shared targets** – One file for iOS, tvOS, and visionOS that stays out of native macOS and watchOS

**When to use:** Adding Siri playback, trailers, or a watch list to a video, streaming, or TV app, or checking why a play request seems to do nothing

**Requirements:** iOS, iPadOS, tvOS, or visionOS 27.3+ on a device with Apple Intelligence

### [Siri for Notes, Lists, and Reminders Apps](./siri-notes-reminders)

Moving a notes, list, or to-do app off the SiriKit Lists and Notes intents that iOS 27 deprecates:
- **Notes and Reminders schema domains** – The schemas Siri AI uses, and how each old SiriKit intent maps to them
- **What to keep** – The SiriKit Intents extension for Apple Watch, iOS 26 users, and classic Siri, and where App Shortcuts fit
- **Build failures** – Required parameters, file content types, and return values the new schemas demand

**When to use:** Seeing SiriKit Lists or Notes deprecation warnings, or adding "create a reminder" or "add to my note" to your app

**Requirements:** iOS, iPadOS, macOS, or visionOS 27+ (Notes and Reminders schemas); iOS and watchOS (SiriKit Lists and Notes, deprecated)

### [App Discoverability](./app-discoverability)

Feeding the system metadata through App Intents, App Shortcuts, Core Spotlight, and `NSUserActivity` so it can surface your app in context.

**When to use:** Making your app appear in Spotlight results and Siri suggestions, or adding an app action to the Action Button

## System Experiences

### [Extensions & Widgets](./extensions-widgets)

Home Screen, Lock Screen, and StandBy widgets, and Control Center controls:
- **Timelines** – Timeline providers, reload budgets, and timeline policies
- **Data sharing** – App Groups between your app and its widget extension
- **Interactive widgets** – App Intent actions, and when the system reloads the widget for you
- **Controls** – `ControlValueProvider` for controls that respond instantly

**When to use:** Implementing widgets or Control Center controls, or debugging a widget that shows stale data or never appears in the gallery

### [Live Activities](./live-activities)

Live Activities on the Lock Screen, in the Dynamic Island, and in StandBy, with ActivityKit and push updates.

**When to use:** Starting, updating, or ending a Live Activity, building Dynamic Island presentations, or choosing between local, push, push-to-start, and broadcast updates

### [Push Notifications](./push-notifications)

Remote and local notifications:
- **Permission flow** – Standard, provisional, and contextual timing
- **Token management** – The APNs device token life cycle and server sync
- **Payload design** – Alert, silent, localized, and custom data
- **Rich notifications** – Service extensions and media attachments
- **Communication notifications** – Avatars and Focus integration
- **Live Activity push** – Starting, updating, and ending Live Activities remotely, including broadcast push

**When to use:** Setting up APNs, designing notification payloads, implementing actionable or rich notifications, or debugging delivery

### [Local Push Connectivity](./local-push-connectivity)

Delivering calls, Push to Talk, and messages on networks where APNs can't reach the device, such as cruise ships, hospitals, and firewalled industrial sites.

**When to use:** Receiving VoIP calls or messages on a network with no internet access

**Requirements:** iOS, iPadOS, Mac Catalyst, or visionOS, and a Network Extension entitlement Apple grants only for networks APNs can't reach

### [Background Processing](./background-processing)

`BGTaskScheduler` implementation and debugging:
- **`BGAppRefreshTask`** – Keeping content fresh (about 30 seconds)
- **`BGProcessingTask`** – Maintenance work (overnight, while charging)
- **`BGContinuedProcessingTask`** – Continuing work the user started
- **Debugging** – "Task never runs" decision trees and LLDB commands

**When to use:** Implementing background tasks, debugging execution issues, or understanding scheduling factors

### [Background Assets](./background-assets)

Delivering content larger than your app bundle as Apple-hosted or server-hosted asset packs, with system-managed downloads.

**When to use:** Shipping level packs, ML models, Foundation Models adapters, or other content that isn't needed at first launch

### [CallKit & LiveCommunicationKit](./callkit-livecommunicationkit)

Connecting a VoIP app to the system call UI: the incoming-call screen, the Lock Screen, Recents, and audio routing.

**When to use:** Building a calling app, wiring VoIP push notifications to the call UI, or fixing call audio that's silent or routed wrong

### [AccessorySetupKit](./accessorysetupkit)

Pairing Bluetooth and Wi-Fi accessories through a one-tap system picker, without asking for broad Bluetooth permission.

**When to use:** Setting up a wearable, sensor, smart-home device, or other hardware accessory from your app

**Requirements:** iOS or iPadOS

### [EventKit & Contacts](./eventkit-contacts)

Calendar events, reminders, and contacts, built around EventKit's access levels and limited contacts access.

**When to use:** Adding events or reminders, reading contacts, or choosing the narrowest access your feature needs

### [WeatherKit](./weatherkit)

Current conditions, forecasts, severe-weather alerts, and historical averages from the Apple Weather service, including the attribution App Review requires.

**When to use:** Showing weather in your app, or choosing between the Swift API and the REST API

### [SharePlay](./shareplay)

`GroupActivities` sessions shared through FaceTime and Messages:
- **Session life cycle** – Activities, activation, joining, and teardown
- **Distributed state** – Messenger for commands, journal for files
- **Swift 6 isolation** – `GroupSession` is not `Sendable`, and observation is Combine-only
- **Late joiners** – Catching up someone who arrives mid-session

**When to use:** Any shared, synchronized experience between people already on a FaceTime or Messages call

See the [SharePlay overview](/SharePlay) for the map across all three SharePlay pages, or go straight to the [GroupActivities reference](/reference/shareplay-ref).

### [Localization](./localization)

String Catalogs, type-safe string symbols, plurals, and right-to-left layouts.

**When to use:** Localizing your app or supporting more languages

### [Privacy UX](./privacy-ux)

Privacy manifests, just-in-time permission requests, and App Tracking Transparency.

**When to use:** Designing permission flows or preparing privacy manifests for App Review

## Media

### [Camera Capture](./camera-capture)

`AVCaptureSession` patterns for a custom camera UI:
- **Session setup** – Inputs, outputs, and presets
- **Photo capture** – Trading quality against speed
- **Video recording** – Movie file output with audio
- **Rotation and life cycle** – `RotationCoordinator`, interruptions, and a responsive capture pipeline

**When to use:** Building a custom camera instead of the system picker

### [Photo Library](./photo-library)

Privacy-first photo picking and library access:
- **`PhotosPicker`** – The SwiftUI photo picker
- **`PHPickerViewController`** – The UIKit photo picker
- **Limited access** – Handling a library the user shared only part of
- **Saving and observing** – Writing to the camera roll and reacting to library changes

**When to use:** Letting users pick photos, saving photos or videos, or working with limited library access

### [Now Playing](./now-playing)

Lock Screen and Control Center playback info for audio and video apps:
- **Info display** – Title, artist, and artwork, including animated artwork
- **Remote commands** – Play, pause, and skip controls
- **`MPNowPlayingSession`** – Automatic publishing with the MediaPlayer APIs
- **NowPlaying framework** – The Swift-native alternative in the 27 releases

**When to use:** Building an audio or video app that needs Lock Screen controls and Now Playing display

### [ShazamKit](./shazamkit)

Audio recognition and custom audio matching:
- **Song identification** – Recognizing songs from the Shazam catalog with `SHManagedSession`
- **Custom catalogs** – Matching against your own audio (podcasts, TV, lessons)
- **Second-screen sync** – Timed media items for content synchronized to audio
- **Library management** – `SHLibrary` for reading, adding, and removing recognized songs
- **Signature generation** – From an `AVAsset`, from audio buffers, or with the Shazam CLI at scale

**When to use:** Adding song recognition, building audio-synced experiences, creating custom audio catalogs, or managing the user's Shazam library

### [SharePlay Coordinated Playback](./shareplay-playback)

AVFoundation playback coordination for shared media:
- **Clock agreement** – `hostClockTime` rather than broadcasting positions
- **Custom engines** – Adapting a non-`AVPlayer` engine via `AVDelegatingPlaybackCoordinator`
- **Suspensions** – Interruptions, stalls, and scrubbing without desyncing the group

**When to use:** Audio or video that must stay in sync across every participant

### [System Media Routing](./system-media-routing)

Casting playback to non-AirPlay devices, such as Chromecast and DLNA targets, through the system device picker.

**When to use:** Supporting casting without bundling each vendor's SDK

**Requirements:** iOS 27+

### [Music Library](./music-library)

Reading the user's Apple Music library with MusicKit and MediaPlayer, which list different contents with different identifiers.

**When to use:** Listing songs, albums, artists, or playlists, building a local index, or deciding which identifier to persist

### [Music Understanding](./music-understanding)

On-device musical analysis: beats, sections, key, tempo, instrument activity, and loudness.

**When to use:** Syncing visuals or edits to a song, or organizing music by tempo or key

**Requirements:** iOS, iPadOS, macOS, watchOS, tvOS, or visionOS 27+

### [Media Intelligence](/skills/computer-vision/media-intelligence)

On-device face grouping across a photo library, and highlight and key-frame analysis for video.

**When to use:** Building a People view in a photo manager, or picking thumbnails and highlights from a video

**Requirements:** iOS, iPadOS, macOS, tvOS, or visionOS 27+

### [Screen Capture](./screen-capture)

ScreenCaptureKit for recording or streaming the screen or your own app, and for instant-replay clips.

**When to use:** Adding screen recording, screen sharing, broadcasting, or in-app capture

**Requirements:** iOS, iPadOS, tvOS, or visionOS 27+ (macOS has its own, older ScreenCaptureKit model)

### [DockKit](./dockkit)

Driving motorized stands and gimbals that pan and tilt to keep subjects in frame.

**When to use:** Customizing subject framing, controlling the motors directly, or tracking subjects with your own model

**Requirements:** iOS, iPadOS, Mac Catalyst, or macOS

### [CarPlay HIG](./carplay-hig)

Apple's design rules for CarPlay apps, from choosing an app category and requesting the entitlement to designing each screen.

**When to use:** Deciding whether your app belongs on CarPlay, requesting the entitlement, or designing a CarPlay screen

### [Haptics](/reference/haptics)

`UIFeedbackGenerator` and Core Haptics for tactile feedback.

**When to use:** Adding haptic feedback or designing custom haptic patterns

## Payments

### [In-App Purchases](./in-app-purchases)

StoreKit 2 for consumables, non-consumables, and subscriptions:
- **Testing first** – A `.storekit` configuration before any purchase code
- **Transaction handling** – Purchase flow, verification, and the `Transaction.updates` listener
- **Subscription management** – Status, grace periods, and billing retry

**When to use:** Adding purchases or subscriptions, or restoring purchases

### [Apple Pay vs In-App Purchase](./apple-pay-vs-iap)

Choosing the payment method App Review expects: in-app purchase for digital content, Apple Pay for physical goods and services.

**When to use:** Starting any payment integration, or recovering from an App Store rejection over payment method

### [Apple Pay](./apple-pay)

Native Apple Pay: merchant ID and certificate setup, payment requests, and the authorization flow.

**When to use:** Adding Apple Pay to an app for physical goods or services

### [Apple Pay on the Web](./apple-pay-web)

Apple Pay on websites, with domain verification and server-side merchant validation.

**When to use:** Adding Apple Pay to a website with Apple Pay JS or the Payment Request API

### [Tap to Pay on iPhone](./tap-to-pay)

Accepting contactless card payments on iPhone with `ProximityReader` and a payment service provider.

**When to use:** Adding card acceptance to a point-of-sale app

### [Wallet Passes](./wallet-passes)

Building, signing, distributing, and updating Apple Wallet passes.

**When to use:** Creating boarding passes, event tickets, coupons, loyalty cards, or store cards

### [Wallet Orders](./wallet-orders)

Order tracking in Apple Wallet after a purchase.

**When to use:** Showing fulfillment and delivery status in Wallet after checkout

## Networking and Location

### [Networking](./networking)

Network.framework patterns for custom protocols:
- **`NWConnection`** – The completion-handler API
- **`NetworkConnection`** – The async/await API
- **TLV framing** – Message boundaries
- **Service discovery** – Bonjour and Wi-Fi Aware

**When to use:** Building UDP, TCP, or QUIC connections, peer-to-peer features, or custom protocols. For HTTP and WebSocket traffic, use URLSession.

### [Networking (Legacy)](./networking-legacy)

`NWConnection` completion-handler patterns: TLS connections, UDP batching, `NWListener`, and `NWBrowser`.

**When to use:** Maintaining `NWConnection` code that hasn't moved to async/await

### [Core Location](./core-location)

Implementation patterns for location services:
- **Authorization strategy** – When In Use or Always, and upgrading over time
- **Monitoring approach** – `CLLocationUpdate`, `CLMonitor`, or significant-change
- **Background location** – `CLBackgroundActivitySession` and relaunch recovery
- **Geofencing** – The 20-condition limit and minimum radius

**When to use:** Implementing location features, choosing an authorization strategy, debugging background location, or geofencing

### [MapKit](./mapkit)

Map implementation patterns for SwiftUI and UIKit:
- **SwiftUI `Map` or `MKMapView`** – A decision tree based on your requirements
- **Annotation strategy** – Direct, clustered, or server-side, by annotation count
- **Search and directions** – `MKLocalSearch`, `MKLocalSearchCompleter`, and `MKDirections`
- **8 anti-patterns** – Common mistakes and their consequences

**When to use:** Adding maps, annotations, search, or directions, or debugging map issues

## Platforms and Apple Documentation

### [tvOS](./tvos)

tvOS app development: the focus engine, purgeable storage, Siri Remote input, and platform differences from iOS.

**When to use:** Building a tvOS app, adapting an iOS app for Apple TV, or implementing focus behavior

### [Apple Documentation Access](./apple-docs)

Apple's own for-LLM markdown documentation, bundled inside Xcode:
- **20 framework guides** – Liquid Glass, Foundation Models, Swift Charts 3D, SwiftData, concurrency, and more
- **Swift compiler diagnostics** – Official explanations of compiler errors, with code fixes
- **Always current** – Read from the Xcode you've switched to, so the docs update with Xcode

**When to use:** Getting authoritative API details, Swift compiler error explanations, or official code examples

**Requirements:** Xcode installed locally

### [Apple Docs Research](./apple-docs-research)

Where to look when the bundled guides don't cover a question: the SDK's own declarations, Apple's documentation through sosumi.ai, and WWDC session transcripts.

**When to use:** Checking an API's exact declaration or availability, or getting a WWDC session's transcript or code

## See Also

- [Apple App Intents documentation](https://developer.apple.com/documentation/appintents)
- [WWDC 2025-260: Develop for Shortcuts and Spotlight with App Intents](https://developer.apple.com/videos/play/wwdc2025/260/)
- [Human Interface Guidelines: Siri](https://developer.apple.com/design/human-interface-guidelines/siri)
