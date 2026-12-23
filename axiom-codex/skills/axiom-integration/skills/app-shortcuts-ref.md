
# App Shortcuts Reference

## Overview

Comprehensive guide to App Shortcuts framework for making your app's actions instantly available in Siri, Spotlight, Action Button, Control Center, and other system experiences. App Shortcuts are pre-configured App Intents that work immediately after app install—no user setup required.

**Platforms**: iOS, iPadOS, watchOS, visionOS. Apple's Human Interface Guidelines list App Shortcuts as unsupported on macOS and tvOS, although `AppShortcutsProvider` compiles there. On a Mac, the app intents themselves appear in Spotlight and the Shortcuts app.

**Key distinction** App Intents are the actions; App Shortcuts are the pre-configured "surface" that makes those actions instantly discoverable system-wide.

---

## When to Use This Skill

Use this skill when:
- Implementing AppShortcutsProvider for your app
- Adding suggested phrases for Siri invocation
- Configuring instant Spotlight availability
- Creating parameterized shortcuts (skip Siri clarification)
- Using NegativeAppShortcutPhrase to prevent false positives
- Promoting shortcuts with SiriTipView
- Updating shortcuts dynamically with updateAppShortcutParameters()
- Debugging shortcuts not appearing in Shortcuts app or Spotlight
- Choosing between App Intents and App Shortcuts

Do NOT use this skill for:
- General App Intents implementation (use app-intents-ref)
- Core Spotlight indexing (use core-spotlight-ref)
- Overall discoverability strategy (use app-discoverability)

---

## Related Skills

- **app-intents-ref** — Complete App Intents implementation reference
- **app-discoverability** — Strategic guide for making apps discoverable
- **core-spotlight-ref** — Core Spotlight and NSUserActivity integration

---

## App Shortcuts vs App Intents

| Aspect | App Intent | App Shortcut |
|--------|-----------|--------------|
| **Discovery** | Must be found in Shortcuts app | Instantly available after install |
| **Configuration** | User configures in Shortcuts | Pre-configured by developer |
| **Siri activation** | Through a shortcut the user builds and names, or a Siri AI schema or tool intent (`skills/siri-ai.md`) | Works immediately with provided phrases, unless the app has a tool intent (see Where App Shortcuts Appear) |
| **Spotlight** | Discoverable while `isDiscoverable` is true (the default); donations and `IndexedEntity` add content results | Appears automatically |
| **Action button** | Only through a shortcut the user builds | Can be assigned immediately |

**When to use App Shortcuts** For your app's most common tasks. Where an app schema domain covers the action, Apple recommends adopting the schema first and using App Shortcuts for what schemas don't cover (`skills/app-schemas-ref.md`).

---

## Core Concepts

### AppShortcutsProvider Protocol

**One provider** An app can have at most one type conforming to `AppShortcutsProvider`; a second one compiles, then fails the build at metadata export (`Only 1 'AppIntents.AppShortcutsProvider' conformance is allowed`).

```swift
struct MyAppShortcuts: AppShortcutsProvider {
    // Required: Define your shortcuts
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: StartMeditationIntent(),
            phrases: ["Start meditation in \(.applicationName)"],
            shortTitle: "Meditate",
            systemImageName: "figure.mind.and.body"
        )
    }

    // Optional: Branding color. Must be a literal case
    static let shortcutTileColor: ShortcutTileColor = .teal

    // Optional: Negative phrases
    static var negativePhrases: NegativeAppShortcutPhrases {
        NegativeAppShortcutPhrases(phrases: ["Stop meditation"])
    }

    // The framework already provides updateAppShortcutParameters(): call it
    // when parameter options change. Never declare or override it.
}
```

**The build reads the provider without running it.** The metadata export step extracts its constant values, so `appShortcuts` must be a list of literal `AppShortcut(…)` calls in the builder. A loop or a bare `print` doesn't compile. Building the array in a constant and returning it compiles, then fails the build with `Expected an 'AppShortcut' initialization call`, exporting no App Intents metadata at all. A `print` before `return [AppShortcut(…)]` is worse: the build succeeds and exports no shortcuts.

---

### AppShortcut Structure

Associates an `AppIntent` with spoken phrases and metadata.

```swift
AppShortcut(
    intent: StartMeditationIntent(),
    phrases: [
        "Start meditation in \(.applicationName)",
        "Begin mindfulness with \(.applicationName)"
    ],
    shortTitle: "Meditate",
    systemImageName: "figure.mind.and.body"
)
```

**Components:**
- `intent` — The App Intent to execute
- `phrases` — Spoken/typed phrases for Siri/Spotlight
- `shortTitle` — Short label for Shortcuts app tiles
- `systemImageName` — SF Symbol for visual representation

---

### AppShortcutPhrase (Suggested Phrases)

**String interpolation** Phrases use `\(.applicationName)` to dynamically include your app's name.

```swift
phrases: [
    "Start meditation in \(.applicationName)",
    "Meditate with \(.applicationName)"
]
```

**User sees in Siri/Spotlight:**
- "Start meditation in Calm"
- "Meditate with Calm"

**Why this matters** The system matches these phrases by meaning, not by exact string: similar wording also invokes the intent, because the system indexes phrases semantically. Every phrase needs `\(.applicationName)`: without it, the build fails (`Every App Shortcut utterance should contain '${applicationName}'`). A phrase can also interpolate one parameter's key path (see Dynamic Updates).

---

### @AppShortcutsBuilder

Result builder for defining shortcuts array.

```swift
@AppShortcutsBuilder
static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: OrderIntent(), /* ... */)
    AppShortcut(intent: ReorderIntent(), /* ... */)

    // Only `#available`-gated conditionals are allowed: `buildOptional` is
    // unavailable for any other condition.
    if #available(iOS 27, *) {
        AppShortcut(intent: CustomizeIntent(), /* ... */)
    }
}
```

**Result builder features:**
- `#available`-gated conditionals (a plain `if`/`else` or `for` does not compile)
- No loops and no arrays computed elsewhere: list each `AppShortcut` literally, or express a dynamic set through parameter options (see Dynamic Updates)

---

## Phrase Template Patterns

### Basic Phrases (No Parameters)

```swift
AppShortcut(
    intent: StartWorkoutIntent(),
    phrases: [
        "Start workout in \(.applicationName)",
        "Begin exercise with \(.applicationName)",
        "Work out in \(.applicationName)"
    ],
    shortTitle: "Start Workout",
    systemImageName: "figure.run"
)
```

**Benefits:**
- Simple, discoverable
- Works for all users
- No parameter ambiguity

**Use when** Intent has no required parameters or parameters have defaults.

---

### Preset Parameters (Skip Clarification)

Pre-configure intents with specific parameter values to skip Siri's clarification step. To let the person say the value instead, interpolate the parameter in the phrase (see Dynamic Updates).

```swift
// Intent with parameters
struct StartMeditationIntent: AppIntent {
    static let title: LocalizedStringResource = "Start Meditation"

    @Parameter(title: "Type")
    var meditationType: MeditationType?

    @Parameter(title: "Duration")
    var duration: Int?

    init() {}

    // @Parameter exposes no memberwise initializer, so declare one to let a
    // shortcut ship pre-set values.
    init(meditationType: MeditationType?, duration: Int?) {
        self.meditationType = meditationType
        self.duration = duration
    }

    func perform() async throws -> some IntentResult {
        // An optional parameter isn't prompted for: ask when you need it
        if meditationType == nil {
            meditationType = try await $meditationType.requestValue("Which type?")
        }
        // Start the session with meditationType and duration
        return .result()
    }
}

// In your AppShortcutsProvider: different parameter combinations
@AppShortcutsBuilder
static var appShortcuts: [AppShortcut] {
    // Generic version (perform() asks for what it needs)
    AppShortcut(
        intent: StartMeditationIntent(),
        phrases: ["Start meditation in \(.applicationName)"],
        shortTitle: "Meditate",
        systemImageName: "figure.mind.and.body"
    )

    // Specific versions (skip parameter step)
    AppShortcut(
        intent: StartMeditationIntent(
            meditationType: .mindfulness,
            duration: 10
        ),
        phrases: [
            "Start quick mindfulness in \(.applicationName)",
            "10 minute mindfulness in \(.applicationName)"
        ],
        shortTitle: "Quick Mindfulness",
        systemImageName: "brain.head.profile"
    )

    AppShortcut(
        intent: StartMeditationIntent(
            meditationType: .sleep,
            duration: 20
        ),
        phrases: [
            "Start sleep meditation in \(.applicationName)"
        ],
        shortTitle: "Sleep Meditation",
        systemImageName: "moon.stars.fill"
    )
}
```

**Benefits:**
- One-phrase completion (no follow-up questions)
- Better user experience for common use cases
- Spotlight shows specific shortcuts

**Trade-off** More shortcuts = more visual clutter in Shortcuts app. Balance common cases (two to five intents, ten shortcuts at most) vs flexibility (generic shortcut with parameters).

---

## NegativeAppShortcutPhrase

Train the system to NOT invoke your app for certain phrases.

```swift
struct MeditationAppShortcuts: AppShortcutsProvider {
    @AppShortcutsBuilder
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: StartMeditationIntent(),
            phrases: ["Start meditation in \(.applicationName)"],
            shortTitle: "Meditate",
            systemImageName: "figure.mind.and.body"
        )
    }

    // Prevent false positives
    static var negativePhrases: NegativeAppShortcutPhrases {
        NegativeAppShortcutPhrases(phrases: [
            "Stop meditation",
            "Cancel meditation",
            "End session"
        ])
    }
}
```

**When to use:**
- Phrases that sound similar to your shortcuts but mean the opposite
- Common phrases users might say that shouldn't trigger your app
- Disambiguation when multiple apps have similar capabilities

---

## Discovery UI Components

### SiriTipView — Promote Shortcuts In-App

Display the spoken phrase for a shortcut directly in your app's UI.

```swift
import AppIntents
import SwiftUI

struct OrderConfirmationView: View {
    @State private var showSiriTip = true

    var body: some View {
        VStack {
            Text("Order confirmed!")

            // Show Siri tip after successful order
            SiriTipView(intent: ReorderIntent(), isVisible: $showSiriTip)
                .siriTipViewStyle(.dark)
        }
    }
}
```

**Requirements:**
- Intent must be used in an AppShortcut (otherwise shows empty view)
- isVisible binding controls display state
- Not available on macOS or Mac Catalyst (`'SiriTipView' is unavailable in macOS`)

**Styles:**
- `.automatic` — Adapts to environment
- `.light` — Light background
- `.dark` — Dark background

**Best practice** Show after users complete actions, suggesting easier ways next time.

---

### ShortcutsLink — Link to Shortcuts App

Opens your app's page in the Shortcuts app, listing all available shortcuts. iOS, iPadOS and visionOS only.

```swift
import AppIntents
import SwiftUI

struct SettingsView: View {
    var body: some View {
        List {
            Section("Siri & Shortcuts") {
                ShortcutsLink()
                    .shortcutsLinkStyle(.automatic)
            }
        }
    }
}
```

**When to use:**
- Settings screen
- Help/Support section
- Onboarding flow

**Benefits** Single tap takes users to see all your app's shortcuts.

---

### ShortcutTileColor — Branding

Set the color for your shortcuts in the Shortcuts app.

```swift
struct CoffeeAppShortcuts: AppShortcutsProvider {
    static let shortcutTileColor: ShortcutTileColor = .tangerine

    @AppShortcutsBuilder
    static var appShortcuts: [AppShortcut] {
        // ...
    }
}
```

**Available colors:**
| Color | Use Case |
|-------|----------|
| `.blue` | Professional |
| `.tangerine` | Energy, food/beverage |
| `.purple` | Creative, meditation |
| `.teal` | Health, wellness |
| `.red` | Urgent, important |
| `.pink` | Lifestyle, social |
| `.navy` | Business, finance |
| `.yellow` | Productivity, notes |
| `.lime` | Fitness, outdoor |

Full list: `.blue`, `.grape`, `.grayBlue`, `.grayBrown`, `.grayGreen`, `.lightBlue`, `.lime`, `.navy`, `.orange`, `.pink`, `.purple`, `.red`, `.tangerine`, `.teal`, `.yellow`

**Choose color** that matches your app icon or brand identity. The use cases above are suggestions, not Apple guidance. If you set none, the exported metadata carries `.grayBrown`.

---

## Dynamic Updates

### updateAppShortcutParameters()

Call when parameter options change to refresh stored shortcuts.

```swift
struct StartSessionIntent: AppIntent {
    static let title: LocalizedStringResource = "Start Session"

    @Parameter(title: "Session")
    var session: Session

    func perform() async throws -> some IntentResult { .result() }
}

struct MeditationAppShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: StartSessionIntent(),
            phrases: [
                // Works before the first launch; Siri asks for the session
                "Start a session in \(.applicationName)",
                // The key path lets Siri fill the parameter from speech
                "Start \(\.$session) in \(.applicationName)"
            ],
            shortTitle: "Start Session",
            systemImageName: "figure.mind.and.body"
        )
    }
}

// In your app, whenever the parameter options change
extension MeditationData {
    func markAsFavorite(_ session: Session) {
        favoriteSessions.append(session)

        // Re-runs your entity query and refreshes the parameters the system stored
        MeditationAppShortcuts.updateAppShortcutParameters()
    }
}
```

**Phrase parameters**: at most one per phrase, and only a type with a known set of options: an `AppEnum`, an `AppEntity` whose query implements `suggestedEntities()` (without it, no parameterized phrases exist), or a `Bool` whose `@Parameter` has a `displayName:`. A `String`, a number or a plain `Bool` compiles, then fails the build (`'AppEntity' and 'AppEnum' are the only allowed types for '…'`); so does a second parameter (`A single phrase can only use a single parameter`). Entity phrases don't work until the app has launched and called `updateAppShortcutParameters()`, so always include a phrase without a parameter: a shortcut with none isn't shown before first launch.

**When to call:**
- At launch, so the first set of options is registered
- User adds/removes favorites
- Available options change
- App data structure updates

**Not automatic** The framework provides `updateAppShortcutParameters()`; you call it when the options behind a parameter change, and it re-runs your entity query to gather the new option list. Never override it with an empty body — that is the refresh.

---

## Complete Implementation Example

### Step 1: Define App Intents

```swift
import AppIntents

struct OrderCoffeeIntent: AppIntent {
    static let title: LocalizedStringResource = "Order Coffee"
    static let description = IntentDescription("Orders coffee for pickup")

    @Parameter(title: "Coffee Type")
    var coffeeType: CoffeeType

    @Parameter(title: "Size")
    var size: CoffeeSize

    @Parameter(title: "Customizations")
    var customizations: String?

    init() {}

    // @Parameter generates no memberwise initializer; declare one so a
    // preconfigured App Shortcut can ship values.
    init(coffeeType: CoffeeType, size: CoffeeSize, customizations: String? = nil) {
        self.coffeeType = coffeeType
        self.size = size
        self.customizations = customizations
    }

    static var parameterSummary: some ParameterSummary {
        Summary("Order \(\.$size) \(\.$coffeeType)") {
            \.$customizations
        }
    }

    // Declare what you return: undeclared results compile but aren't exported
    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await CoffeeService.shared.order(
            type: coffeeType,
            size: size,
            customizations: customizations
        )

        return .result(
            dialog: "Your \(size) \(coffeeType) is ordered for pickup"
        )
    }
}

struct ReorderLastIntent: AppIntent {
    static let title: LocalizedStringResource = "Reorder Last Coffee"
    static let description = IntentDescription("Reorders your most recent coffee")
    // Replaces the deprecated `openAppWhenRun`
    static let supportedModes: IntentModes = .background

    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let lastOrder = try await CoffeeService.shared.lastOrder() else {
            throw CoffeeError.noRecentOrders
        }

        try await CoffeeService.shared.reorder(lastOrder)

        return .result(
            dialog: "Reordering your \(lastOrder.coffeeName)"
        )
    }
}

enum CoffeeType: String, AppEnum {
    case latte, cappuccino, americano, espresso

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Coffee"
    static let caseDisplayRepresentations: [CoffeeType: DisplayRepresentation] = [
        .latte: "Latte",
        .cappuccino: "Cappuccino",
        .americano: "Americano",
        .espresso: "Espresso"
    ]
}

enum CoffeeSize: String, AppEnum {
    case small, medium, large

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Size"
    static let caseDisplayRepresentations: [CoffeeSize: DisplayRepresentation] = [
        .small: "Small",
        .medium: "Medium",
        .large: "Large"
    ]
}
```

---

### Step 2: Create AppShortcutsProvider

```swift
import AppIntents

struct CoffeeAppShortcuts: AppShortcutsProvider {

    @AppShortcutsBuilder
    static var appShortcuts: [AppShortcut] {
        // Generic order (will ask for parameters)
        AppShortcut(
            intent: OrderCoffeeIntent(),
            phrases: [
                "Order coffee in \(.applicationName)",
                "Get coffee from \(.applicationName)"
            ],
            shortTitle: "Order",
            systemImageName: "cup.and.saucer.fill"
        )

        // Common specific orders (skip parameter step)
        AppShortcut(
            intent: OrderCoffeeIntent(
                coffeeType: .latte,
                size: .medium
            ),
            phrases: [
                "Order my usual from \(.applicationName)",
                "Get my regular coffee from \(.applicationName)"
            ],
            shortTitle: "Usual Order",
            systemImageName: "star.fill"
        )

        // Reorder last
        AppShortcut(
            intent: ReorderLastIntent(),
            phrases: [
                "Reorder coffee from \(.applicationName)",
                "Order again from \(.applicationName)"
            ],
            shortTitle: "Reorder",
            systemImageName: "arrow.clockwise"
        )
    }

    // Branding
    static let shortcutTileColor: ShortcutTileColor = .tangerine

    // Prevent false positives
    static var negativePhrases: NegativeAppShortcutPhrases {
        NegativeAppShortcutPhrases(phrases: [
            "Cancel coffee order",
            "Stop coffee"
        ])
    }
}
```

---

### Step 3: Promote in UI

```swift
import SwiftUI
import AppIntents

struct OrderConfirmationView: View {
    @State private var showReorderTip = true

    var body: some View {
        VStack(spacing: 20) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 60))
                .foregroundStyle(.green)

            Text("Order Placed!")
                .font(.title)

            Text("Your coffee will be ready in 10 minutes")
                .foregroundStyle(.secondary)

            // Promote reorder shortcut
            if showReorderTip {
                SiriTipView(intent: ReorderLastIntent(), isVisible: $showReorderTip)
                    .siriTipViewStyle(.dark)
                    .padding(.top)
            }

            // Link to see all shortcuts
            Section {
                ShortcutsLink()
            } header: {
                Text("See all available shortcuts")
                    .font(.caption)
            }
        }
        .padding()
    }
}
```

---

## Where App Shortcuts Appear

Once implemented, your App Shortcuts are available in:

| Location | User Experience |
|----------|-----------------|
| **Siri** | Voice activation with provided phrases |
| **Spotlight** | Search for action or phrase → Instant execution |
| **Shortcuts app** | Pre-populated shortcuts, zero configuration |
| **Action Button** (iPhone 15 Pro or later, supported Apple Watch models) | Assignable to hardware button |
| **Control Center** | Add shortcuts as controls |
| **Lock Screen** | Siri suggestions |
| **Apple Pencil Pro** | Squeeze gesture assignment |

**Instant availability** Siri, Spotlight and the Shortcuts app use the shortcuts immediately after install with no user setup. The Action Button, Control Center and Apple Pencil Pro surfaces require the person to assign your shortcut first (for the Action Button: Settings → Action Button → Shortcut → Choose a Shortcut).

**Exception: tool intents** Adding any tool intent (`@AppIntent(.tool)`) makes the app's App Shortcuts unavailable to Siri where the Siri AI Developer Preview is active. They stay in Spotlight and on the Action Button, so don't remove them; make sure your tools cover what the phrases did (`skills/siri-ai.md`).

---

## Testing & Debugging

### Verify Shortcuts Appear in Shortcuts App

1. Build and run your app on device
2. Open Shortcuts app
3. Go to the shortcuts list (iPhone: the button in the upper-left corner; iPad: the sidebar)
4. Under App Shortcuts, tap your app's name
5. Verify shortcuts appear with correct titles and icons

**If shortcuts don't appear:**
- Confirm the build exported them (see Check the Built Metadata)
- Define the provider in the same target as the intents it uses. The app, an app extension, a Swift package or a library can hold it; a package or framework also needs an `AppIntentsPackage` that the app includes
- Don't set `isDiscoverable` to false on an intent a shortcut uses: the build fails with `App Intent '…' must be visible for App Shortcuts use`
- Rebuild, reinstall, then launch the app once. Until it launches, the system keeps serving the previous build's intent list; a minute of retries didn't refresh it
- Check console for AppShortcuts errors

---

### Test Siri Invocation

1. Invoke Siri
2. Say one of your suggested phrases
3. Verify Siri executes the intent

**Example**:
- You: "Order coffee in CoffeeApp"
- Siri asks for each missing required parameter in turn: the coffee type, then the size
- Siri: "Your medium latte is ordered for pickup"

To check phrase matching without a device, in any locale, use Xcode's **Product > App Shortcuts Preview**.

**If Siri doesn't recognize phrase:**
- Check whether the app has a tool intent (see Where App Shortcuts Appear)
- Check phrase includes `\(.applicationName)`
- Verify phrase is in appShortcuts array
- Try simpler phrases — brief and easy to say aloud
- Avoid complex grammar or rare words

**If the phrase falls through to a web or Maps result but tapping the shortcut works:** check whether the user declined the per-app "Turn on [App] shortcuts with Siri?" opt-in. That consent is TCC-backed and separate from SiriKit — App Shortcuts never need `INPreferences.requestSiriAuthorization`, and `INPreferences.siriAuthorizationStatus()` "checks the legacy SiriKit authorization status" (Apple DTS), so it reports `.authorized` regardless. No API reports the opt-in; don't gate UI on `siriAuthorizationStatus()`. One forum report (iOS 18.6 / watchOS 26.6): the per-app Siri setting on iOS restored voice invocation, and reinstalling the app did not reset the decision, though DTS expected deletion to clear it.

---

### Test Spotlight Discovery

1. Swipe down to open Spotlight
2. Type your app name or shortcut phrase
3. Verify shortcut appears in results
4. Tap to execute

**If shortcut doesn't appear in Spotlight:**
- Launch the app once: a shortcut whose phrases all have a parameter isn't shown before that
- Check Settings → Search → [Your App] → Show App in Search. For suggestions before typing, Settings → Search → Suggest App Shortcuts

---

### Check the Built Metadata

Don't log from inside `appShortcuts`: a `print` there fails the build or silently drops every shortcut (see AppShortcutsProvider Protocol). Read what the build exported instead:

```bash
jq -r '.autoShortcuts[] | .shortTitle.key, (.phraseTemplates[].key | "  \(.)")' \
  MyApp.app/Metadata.appintents/extract.actionsdata
```

Every shortcut is listed with its phrases, where `${applicationName}` stands for your app's name. If the file is missing, see `skills/app-intents.md` (Check the Built Metadata).

---

## Best Practices

### 1. Phrase Design

#### ❌ DON'T: Long, complex phrases
```swift
phrases: [
    "I would like to order a coffee from \(.applicationName) please"
]
```

#### ✅ DO: Short, natural phrases
```swift
phrases: [
    "Order coffee in \(.applicationName)",
    "Get coffee from \(.applicationName)"
]
```

**Guidelines:**
- Keep phrases brief and memorable — if it reads awkwardly aloud, it is too complicated
- Start with verb (Order, Start, Get, Show)
- Include `\(.applicationName)` for disambiguation
- Use natural language users would actually say

---

### 2. Shortcut Quantity

#### ❌ DON'T: Provide more than ten shortcuts
```swift
// Bad: Overwhelming, and an eleventh fails the build:
// "Found 11 App Shortcuts, but each app may have at most 10"
AppShortcut for every possible combination
```

#### ✅ DO: Focus on two to five core actions (the cap is ten)
```swift
// Good: Focused on common tasks
AppShortcut(intent: OrderIntent(), /* ... */)
AppShortcut(intent: ReorderIntent(), /* ... */)
AppShortcut(intent: ViewOrdersIntent(), /* ... */)
```

**Why** Each app can include up to 10 App Shortcuts, and Apple's guidance is "usually between two and five intents". Too many shortcuts creates clutter. Focus on high-value, frequently-used actions.

---

### 3. Parameter Combinations

#### ❌ DON'T: Parameterize every variant
```swift
// Bad: 12 shortcuts (3 sizes × 4 types) — past the ten-shortcut cap.
// A `for` loop doesn't compile in @AppShortcutsBuilder, and a list generated
// outside the builder fails metadata export.
for size in CoffeeSize.allCases {
    for type in CoffeeType.allCases {
        AppShortcut(intent: OrderIntent(type: type, size: size), /* ... */)
    }
}
```

#### ✅ DO: Provide generic + top 2-3 common cases
```swift
// Good: Generic + common specific cases
AppShortcut(intent: OrderIntent(), /* ... */)  // Generic
AppShortcut(intent: OrderIntent(type: .latte, size: .medium), /* ... */)  // Usual
AppShortcut(intent: OrderIntent(type: .espresso, size: .small), /* ... */)  // Quick
```

---

### 4. Short Titles

#### ❌ DON'T: Verbose or redundant
```swift
shortTitle: "Order Coffee from Coffee App"
```

#### ✅ DO: Concise and clear
```swift
shortTitle: "Order"
```

**Context** App name already appears in Shortcuts app, so no need to repeat.

---

### 5. System Images

#### ❌ DON'T: Use custom images
```swift
// Not supported
shortImage: UIImage(named: "custom")
```

#### ✅ DO: Use SF Symbols
```swift
systemImageName: "cup.and.saucer.fill"
```

**Why** SF Symbols scale properly, support dark mode, and integrate with system UI.

---

## Resources

**WWDC**: 2022-10170, 2022-10169, 2023-10102, 2025-260

**Docs**: /appintents/appshortcutsprovider, /appintents/appshortcut, /appintents/app-shortcuts, /design/human-interface-guidelines/app-shortcuts

**Skills**: skills/app-intents-ref.md, skills/app-discoverability.md, skills/core-spotlight-ref.md

---

**Remember** App Shortcuts make your app's functionality available as soon as it's installed. Define two to five core shortcuts with natural phrases, promote them in your UI with SiriTipView, and users can invoke them right away with Siri, Spotlight and the Shortcuts app, or assign them to the Action Button.
