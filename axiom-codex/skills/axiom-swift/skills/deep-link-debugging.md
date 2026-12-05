
# Deep Link Debugging

## When to Use This Skill

Use when:
- Adding debug-only deep links for simulator testing
- Enabling automated navigation to specific screens for screenshot/testing
- Integrating with `simulator-tester` agent or `axiom-validate-screenshots`
- Need to navigate programmatically without production deep link implementation
- Testing navigation flows without manual tapping

**Do NOT use for**:
- Production deep linking (use `axiom-swiftui` navigation reference instead)
- Universal links or App Clips
- Complex routing architectures

**`$UDID` in every command below** is the target simulator's UDID from `xcrun simctl list devices` (add `booted` to list only running ones). Never the literal `booted`: with several simulators up, it silently targets one of them. The first `openurl` on each simulator needs the scheme approved — see **First Run Approval**.

## Example Prompts

#### 1. "Claude Code can't navigate to specific screens for testing"
→ Add debug-only URL scheme to enable `xcrun simctl openurl` navigation (one-time approval per simulator — see **First Run Approval**)

#### 2. "I want to take screenshots of different screens automatically"
→ Create debug deep links for each screen, callable from simulator

#### 3. "Automated testing needs to set up specific app states"
→ Add debug links that navigate AND configure state

---

## Red Flags — When You Need Debug Deep Links

If you're experiencing ANY of these, add debug deep links:

**Testing friction**:
- ❌ "I have to manually tap through 5 screens to test this feature"
- ❌ "Screenshot capture can't show the screen I need to debug"
- ❌ "Automated tests can't reach the error state without complex setup"

**Debugging inefficiency**:
- ❌ "I make a fix, rebuild, manually navigate, check — takes 3 minutes per iteration"
- ❌ "Can't visually verify fixes because Claude Code can't navigate there"

**Solution**: Add debug deep links that let you (and Claude Code) jump directly to any screen with any state configuration.

---

## Implementation

### Pattern 1: Basic Debug URL Scheme (SwiftUI)

Add a debug-only URL scheme that routes to screens.

```swift
import SwiftUI

struct MyApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
                #if DEBUG
                .onOpenURL { url in
                    handleDebugURL(url)
                }
                #endif
        }
    }

    #if DEBUG
    private func handleDebugURL(_ url: URL) {
        guard url.scheme == "debug" else { return }

        // Route based on host
        switch url.host {
        case "settings":
            // Navigate to settings
            NotificationCenter.default.post(
                name: .navigateToSettings,
                object: nil
            )

        case "profile":
            // Navigate to profile
            let userID = url.queryItems?["id"] ?? "current"
            NotificationCenter.default.post(
                name: .navigateToProfile,
                object: userID
            )

        case "reset":
            // Reset app to initial state
            resetApp()

        default:
            print("⚠️ Unknown debug URL: \(url)")
        }
    }
    #endif
}

#if DEBUG
extension Notification.Name {
    static let navigateToSettings = Notification.Name("navigateToSettings")
    static let navigateToProfile = Notification.Name("navigateToProfile")
}

extension URL {
    var queryItems: [String: String]? {
        guard let components = URLComponents(url: self, resolvingAgainstBaseURL: false),
              let items = components.queryItems else {
            return nil
        }
        return Dictionary(
            items.map { ($0.name, $0.value ?? "") },
            uniquingKeysWith: { _, last in last }
        )
    }
}
#endif
```

**Usage**:
```bash
# From simulator
xcrun simctl openurl $UDID "debug://settings"
xcrun simctl openurl $UDID "debug://profile?id=123"
xcrun simctl openurl $UDID "debug://reset"
```

**First run**: the first `openurl` for a scheme raises an `Open in "<YourApp>"?` alert and delivers nothing until you accept it — see **First Run Approval**.

---

### Pattern 2: NavigationPath Integration

Integrate debug deep links with NavigationStack for robust navigation.

```swift
import SwiftUI

@MainActor
class DebugRouter: ObservableObject {
    @Published var path = NavigationPath()

    #if DEBUG
    func handleDebugURL(_ url: URL) {
        guard url.scheme == "debug" else { return }

        switch url.host {
        case "settings":
            path.append(Destination.settings)

        case "recipe":
            if let id = url.queryItems?["id"], let recipeID = Int(id) {
                path.append(Destination.recipe(id: recipeID))
            }

        case "recipe-edit":
            if let id = url.queryItems?["id"], let recipeID = Int(id) {
                // Navigate to recipe, then to edit
                path.append(Destination.recipe(id: recipeID))
                path.append(Destination.recipeEdit(id: recipeID))
            }

        case "reset":
            path = NavigationPath() // Pop to root

        default:
            print("⚠️ Unknown debug URL: \(url)")
        }
    }
    #endif
}

struct ContentView: View {
    @StateObject private var router = DebugRouter()

    var body: some View {
        NavigationStack(path: $router.path) {
            HomeView()
                .navigationDestination(for: Destination.self) { destination in
                    destinationView(for: destination)
                }
        }
        #if DEBUG
        .onOpenURL { url in
            router.handleDebugURL(url)
        }
        #endif
    }

    @ViewBuilder
    private func destinationView(for destination: Destination) -> some View {
        switch destination {
        case .settings:
            SettingsView()
        case .recipe(let id):
            RecipeDetailView(recipeID: id)
        case .recipeEdit(let id):
            RecipeEditView(recipeID: id)
        }
    }
}

enum Destination: Hashable {
    case settings
    case recipe(id: Int)
    case recipeEdit(id: Int)
}
```

**Usage**:
```bash
# Navigate to settings
xcrun simctl openurl $UDID "debug://settings"

# Navigate to recipe #42
xcrun simctl openurl $UDID "debug://recipe?id=42"

# Navigate to recipe #42 edit screen
xcrun simctl openurl $UDID "debug://recipe-edit?id=42"

# Pop to root
xcrun simctl openurl $UDID "debug://reset"
```

---

### Pattern 3: State Configuration Links

Debug links that both navigate AND configure state.

```swift
#if DEBUG
extension DebugRouter {
    // Extra state-configuring routes. Pattern 2 already declares `handleDebugURL`,
    // so keep this under its own name and call it from the same onOpenURL handler.
    func handleStateDebugURL(_ url: URL) {
        guard url.scheme == "debug" else { return }

        switch url.host {
        case "login":
            // Show login screen
            path.append(Destination.login)

        case "login-error":
            // Show login screen WITH error state
            path.append(Destination.login)
            // Trigger error state
            NotificationCenter.default.post(
                name: .showLoginError,
                object: "Invalid credentials"
            )

        case "recipe-empty":
            // Show recipe list in empty state
            UserDefaults.standard.set(true, forKey: "debug_emptyRecipeList")
            path.append(Destination.recipes)

        case "recipe-error":
            // Show recipe list with network error
            UserDefaults.standard.set(true, forKey: "debug_networkError")
            path.append(Destination.recipes)

        default:
            print("⚠️ Unknown debug URL: \(url)")
        }
    }
}
#endif
```

**Usage**:
```bash
# Test login error state
xcrun simctl openurl $UDID "debug://login-error"

# Test empty recipe list
xcrun simctl openurl $UDID "debug://recipe-empty"

# Test network error handling
xcrun simctl openurl $UDID "debug://recipe-error"
```

---

### Pattern 4: Register the Scheme in Debug Configurations Only

Keep `debug` out of the Info.plist file that release builds use, and give each Debug configuration a copy that adds it. A release build then cannot carry the scheme, whatever its configuration is called.

**Step 1**: The base file is whatever **Info.plist File** (`INFOPLIST_FILE`) the target already uses; create one (`URLTypes.plist`) if it has none. It lists only your production schemes, or has no `CFBundleURLTypes`.

**Step 2**: Copy it to a Debug file (`Info-Debug.plist`) and add the `debug` entry: append its `<dict>` to the copy's existing `CFBundleURLTypes` array, or add the whole key inside the top-level `<dict>` if there is none. The copy's key then reads:

```xml
<key>CFBundleURLTypes</key>
<array>
    <dict>
        <key>CFBundleURLSchemes</key>
        <array>
            <string>myapp</string>
        </array>
        <key>CFBundleURLName</key>
        <string>com.example.myapp</string>
    </dict>
    <dict>
        <key>CFBundleURLSchemes</key>
        <array>
            <string>debug</string>
        </array>
        <key>CFBundleURLName</key>
        <string>com.example.debug</string>
    </dict>
</array>
```

**Step 3**: In the target's build settings, override **Info.plist File** to the Debug file for Debug and every other Debug configuration (Debug-Staging, …); the other configurations keep the base file. Keep both files out of Copy Bundle Resources.

With `GENERATE_INFOPLIST_FILE = YES` (the default for new targets), Xcode merges the file into the generated Info.plist, so it holds only the keys Xcode doesn't generate. With `GENERATE_INFOPLIST_FILE = NO` the Debug file is a full copy; keep everything but the debug entry identical in both.

**Verify** a Release build: `plutil -extract CFBundleURLTypes json -o - "<built .app>/Info.plist"` must not list `debug` ("No value at that key path" also passes: the app has no URL types).

**Don't strip the scheme with a Run Script phase.** With user script sandboxing on (the default for new targets), `PlistBuddy` is denied writing the built Info.plist; `2>/dev/null || true` hides the denial, so the scheme ships. With sandboxing off, `Delete :CFBundleURLTypes:0` removes whichever entry is first, which can be your production scheme. Avoid `INFOPLIST_PREPROCESS` with `#ifdef` too: the preprocessor cuts any unquoted `//`, so a value such as `<string>https://example.com</string>` becomes `<string>https:` and the build fails (the DOCTYPE URL survives because it is quoted).

---

## Integration with Simulator Testing

### First Run Approval

`simctl openurl` does not deliver the URL until the scheme has been approved once on that simulator. On a fresh simulator — or after reinstalling the app — the first openurl raises a system alert reading `Open in "<YourApp>"?` with **Cancel** and **Open**.

While that alert is up, `xcrun simctl openurl` still exits 0, the app receives nothing, and any screenshot taken in that window captures the alert instead of your screen. Tap **Open** once by hand (approval persists per scheme on that device), or pre-approve the scheme after installing and before launching the app:

```bash
# Pre-approve the debug scheme (run once per simulator, after installing the app, before launching it)
UDID=<simulator-udid>
APPROVALS=~/Library/Developer/CoreSimulator/Devices/$UDID/data/Library/Preferences/com.apple.launchservices.schemeapproval.plist
/usr/libexec/PlistBuddy \
  -c "Add com.apple.CoreSimulator.CoreSimulatorBridge-->debug string com.example.YourApp" \
  "$APPROVALS"
```

Use your app's bundle identifier. Every `openurl` for that scheme then delivers immediately, with no alert.

### With `axiom-validate-screenshots` Command

```bash
# 1. Navigate to screen (first run: approve the scheme once — see First Run Approval)
xcrun simctl openurl $UDID "debug://settings"

# 2. Wait for navigation
sleep 1

# 3. Capture screenshot
/axiom:screenshot
```

### With `simulator-tester` Agent

Simply tell the agent:
- "Navigate to Settings and take a screenshot"
- "Open the recipe editor and verify the layout"
- "Go to the error state and show me what it looks like"

The agent will use your debug deep links to navigate. It drives them through `simctl openurl`, so the scheme must already be approved on the simulator it uses — an unapproved scheme makes its navigation silently do nothing (see **First Run Approval**).

---

## Mandatory First Steps

**ALWAYS complete these steps** before adding debug deep links:

### Step 1: Define Navigation Needs

List all screens you need to reach for testing:
```
- Settings screen
- Profile screen (with specific user ID)
- Recipe detail (with specific recipe ID)
- Error states (login error, network error, etc.)
- Empty states (no recipes, no favorites)
```

### Step 2: Choose URL Scheme Pattern

```
debug://screen-name              # Simple screen navigation
debug://screen-name?param=value  # Navigation with parameters
debug://state-name               # State configuration
```

### Step 3: Add URL Handler

Use `#if DEBUG` to ensure code is stripped from release builds.

### Step 4: Test Deep Links

```bash
# Boot by UDID (pick one from `xcrun simctl list devices available`)
xcrun simctl boot $UDID

# Install a Debug build (Release has no scheme and #if DEBUG removes the handler; `simctl launch` does not install)
xcrun simctl install $UDID path/to/YourApp.app

# First run on this simulator: pre-approve the debug scheme here, before launching,
# or the first openurl raises an alert and delivers nothing — see First Run Approval

# Launch app
xcrun simctl launch $UDID com.example.YourApp

# Test each deep link
xcrun simctl openurl $UDID "debug://settings"
xcrun simctl openurl $UDID "debug://profile?id=123"
```

---

## Common Mistakes

### ❌ WRONG — Hardcoding navigation in URL handler

```swift
#if DEBUG
func handleDebugURL(_ url: URL) {
    if url.host == "settings" {
        // ❌ WRONG — Creates tight coupling
        self.showingSettings = true
    }
}
#endif
```

**Problem**: URL handler now owns navigation logic, duplicating coordinator/router patterns.

**✅ RIGHT — Use existing navigation system**:
```swift
#if DEBUG
func handleDebugURL(_ url: URL) {
    if url.host == "settings" {
        // Use existing NavigationPath
        path.append(Destination.settings)
    }
}
#endif
```

---

### ❌ WRONG — Leaving debug code in production

```swift
// ❌ WRONG — No #if DEBUG
func handleDebugURL(_ url: URL) {
    // This ships to users!
}
```

**Problem**: Debug endpoints exposed in production. Security risk.

**✅ RIGHT — Wrap in #if DEBUG**:
```swift
#if DEBUG
func handleDebugURL(_ url: URL) {
    // Stripped from release builds
}
#endif
```

---

### ❌ WRONG — Using query parameters without validation

```swift
#if DEBUG
case "profile":
    let userID = Int(url.queryItems?["id"] ?? "0")! // ❌ Force unwrap
    path.append(Destination.profile(id: userID))
#endif
```

**Problem**: `?id=abc` traps — `Int` returns nil and the `!` crashes — while a missing `id` does not crash at all: `?? "0"` supplies `"0"`, so the link silently navigates to profile 0.

**✅ RIGHT — Validate parameters**:
```swift
#if DEBUG
case "profile":
    guard let idString = url.queryItems?["id"],
          let userID = Int(idString) else {
        print("⚠️ Invalid profile ID")
        return
    }
    path.append(Destination.profile(id: userID))
#endif
```

---

## Testing Checklist

Before using debug deep links in automated workflows:

- [ ] URL handler wrapped in `#if DEBUG`
- [ ] All deep links tested manually in simulator
- [ ] Parameters validated (don't force unwrap)
- [ ] Deep links integrate with existing navigation (don't duplicate logic)
- [ ] Scheme registered only in Debug configurations (per-configuration Info.plist File); a Release build's Info.plist has no `debug`
- [ ] Documented in README or comments for other developers
- [ ] Works with `axiom-validate-screenshots` command
- [ ] Works with `simulator-tester` agent

---

## Real-World Example

**Scenario**: You're debugging a recipe app layout issue in the editor screen.

**Before** (manual testing):
1. Build app → 30 seconds
2. Launch simulator
3. Tap "Recipes" → wait for load
4. Scroll to recipe #42
5. Tap to open detail
6. Tap "Edit"
7. Check if layout is fixed
8. Make change, rebuild → repeat from step 1
**Total**: 2-3 minutes per iteration

**After** (with debug deep links):
1. Build app → 30 seconds
2. Run: `xcrun simctl openurl $UDID "debug://recipe-edit?id=42"`
3. Run: `axiom-validate-screenshots`
4. Claude analyzes screenshot and confirms layout fix
5. Make change if needed, rebuild → repeat from step 2
**Total**: 45 seconds per iteration

**Time savings**: 60-75% faster iteration with visual verification

---

## Integration with Existing Navigation

### For Apps Using NavigationStack

Add debug URL handler that appends to existing NavigationPath:

```swift
router.path.append(Destination.fromDebugURL(url))
```

### For Apps Using Coordinator Pattern

Trigger coordinator methods from debug URL handler:

```swift
coordinator.navigate(to: .fromDebugURL(url))
```

### For Apps Using Custom Routing

Integrate with your router's navigation API:

```swift
AppRouter.shared.push(Screen.fromDebugURL(url))
```

**Key principle**: Debug deep links should USE existing navigation, not replace it.

---

## Advanced Patterns

### Pattern 5: Parameterized State Setup

```swift
#if DEBUG
case "test-scenario":
    // Parse complex test scenario from URL
    // Example: debug://test-scenario?user=premium&recipes=empty&network=slow

    if let userType = url.queryItems?["user"] {
        configureUser(type: userType) // "premium", "free", "trial"
    }

    if let recipesState = url.queryItems?["recipes"] {
        configureRecipes(state: recipesState) // "empty", "full", "error"
    }

    if let networkState = url.queryItems?["network"] {
        configureNetwork(state: networkState) // "fast", "slow", "offline"
    }

    // Now navigate
    path.append(Destination.recipes)
#endif
```

**Usage**:
```bash
# Test premium user with empty recipe list
xcrun simctl openurl $UDID "debug://test-scenario?user=premium&recipes=empty"

# Test slow network with error handling
xcrun simctl openurl $UDID "debug://test-scenario?network=slow&recipes=error"
```

---

### Pattern 6: Screenshot Automation Helper

Create a single URL that sets up AND captures state:

```swift
#if DEBUG
case "screenshot":
    // Parse screen and configuration
    guard let screen = url.queryItems?["screen"] else { return }

    // Configure state
    if let state = url.queryItems?["state"] {
        applyState(state)
    }

    // Navigate
    navigate(to: screen)

    // Post notification for external capture
    Task { @MainActor in
        try? await Task.sleep(for: .seconds(1))
        NotificationCenter.default.post(
            name: .readyForScreenshot,
            object: screen
        )
    }
#endif
```

**Usage**:
```bash
# Navigate to login screen with error state, wait, then screenshot
xcrun simctl openurl $UDID "debug://screenshot?screen=login&state=error"
sleep 2
xcrun simctl io $UDID screenshot login-error.png
```

---

## Related Skills

- `axiom-swiftui` (navigation reference) — Production deep linking and NavigationStack patterns
- `simulator-tester` — Automated simulator testing using debug deep links
- `axiom-build (skills/xcode-debugging.md)` — Environment-first debugging workflows

---

## Summary

Debug deep links enable:
- **Closed-loop debugging** with visual verification
- **60-75% faster iteration** on visual fixes
- **Automated testing** without manual navigation
- **Screenshot automation** for any app state

**Remember**:
1. Wrap ALL debug code in `#if DEBUG`
2. Register the URL scheme in Debug configurations only
3. Integrate with existing navigation, don't duplicate
4. Validate all parameters (no force unwraps)
5. Document for team members
