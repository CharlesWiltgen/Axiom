
# Haptics & Audio Feedback

Comprehensive guide to implementing haptic feedback on iOS.

## Overview

Haptic feedback provides tactile confirmation of user actions and system events. When designed thoughtfully using the Causality-Harmony-Utility framework, haptics transform interfaces from functional to delightful.

This skill covers both simple haptics (`UIFeedbackGenerator`) and advanced custom patterns (`Core Haptics`), with real-world examples and audio-haptic synchronization techniques.

## When to Use This Skill

- Adding haptic feedback to user interactions
- Choosing between UIFeedbackGenerator and Core Haptics
- Designing audio-haptic experiences that feel unified
- Creating custom haptic patterns with AHAP files
- Synchronizing haptics with animations and audio
- Debugging haptic issues (simulator vs device)
- Optimizing haptic performance and battery impact

## System Requirements

- Core Haptics hardware support (check `CHHapticEngine.capabilitiesForHardware().supportsHaptics`)
- iPad and Apple Vision Pro have no built-in haptic hardware. On iPad, a feedback generator can still drive Apple Pencil Pro or a supporting trackpad, so attach it to a view and pass the location: `UIImpactFeedbackGenerator(style:view:)` and `impactOccurred(at:)`
- **Physical device required** - haptics cannot be felt in Simulator

---

## Part 1: Design Principles (WWDC 2021/10278)

Apple's audio and haptic design teams established three core principles for multimodal feedback:

### Causality - Make it obvious what caused the feedback

**Problem**: User can't tell what triggered the haptic
**Solution**: Haptic timing must match the visual/interaction moment

**Example from WWDC**:
- Ball hits wall → sound and haptic fire at the collision
- Rolling texture haptic plays only while the textured background is visible

**Code pattern**:
```swift
// ✅ Immediate feedback on touch
@objc func buttonTapped() {
    let generator = UIImpactFeedbackGenerator(style: .medium)
    generator.impactOccurred()  // Fire immediately
    performAction()
}

// ❌ Delayed feedback loses causality
@objc func buttonTapped() {
    performAction()
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
        let generator = UIImpactFeedbackGenerator(style: .medium)
        generator.impactOccurred()  // Too late!
    }
}
```

### Harmony - Senses work best when coherent

**Problem**: Visual, audio, and haptic don't match
**Solution**: All three senses should feel like a unified experience

**Example from WWDC**:
- Small ball → feels small and sounds small
- Large ball → feels and sounds heavier, as if it has more mass
- Shield transformation → continuous haptic + progressive audio

**Key insight**: A large object should **feel** heavy, **sound** low and resonant, and **look** substantial. All three senses reinforce the same experience.

### Utility - Provide clear value

**Problem**: Haptics used everywhere "just because we can"
**Solution**: Reserve haptics for significant moments that benefit the user

**When to use haptics**:
- ✅ Confirming an important action (payment completed)
- ✅ Alerting to critical events (low battery)
- ✅ Providing continuous feedback (scrubbing slider)
- ✅ Enhancing delight (app launch flourish)

**When NOT to use haptics**:
- ❌ Every single tap (overwhelming)
- ❌ Scrolling through long lists (tiresome when it plays constantly)
- ❌ Background events user can't see (confusing)
- ❌ Decorative animations (no value)

---

## Part 2: UIFeedbackGenerator (Simple Haptics)

For most apps, `UIFeedbackGenerator` provides simple haptic types without custom patterns (`UICanvasFeedbackGenerator` adds snapping and path-completion feedback).

### UIImpactFeedbackGenerator

Physical collision or impact sensation.

**Styles** (`.light`/`.medium`/`.heavy` describe the size of the colliding elements; `.rigid`/`.soft` describe how much they give):
- `.light` - Small, light elements
- `.medium` - Moderately sized elements
- `.heavy` - Large, heavy elements
- `.rigid` - Little compression or elasticity
- `.soft` - A lot of compression or elasticity

**Usage pattern**:
```swift
class MyViewController: UIViewController {
    let impactGenerator = UIImpactFeedbackGenerator(style: .medium)

    @objc func userTouchedDown() {
        // Prepare just before the impact: the Taptic Engine idles again within seconds
        impactGenerator.prepare()
    }

    @objc func userDidTap() {
        impactGenerator.impactOccurred()
    }
}
```

**Intensity variation**:
```swift
// intensity: 0.0 (lightest) to 1.0 (strongest)
impactGenerator.impactOccurred(intensity: 0.5)
```

**Common use cases**:
- A view snapping into place
- A dragged element colliding with an edge or another element
- Taps on a custom control, when the tap has a physical effect on screen

### UISelectionFeedbackGenerator

Movement through a series of discrete values in a **custom** control. Standard switches, sliders and pickers already play system haptics on supported iPhones, so don't add your own to them.

**Usage**:
```swift
class SwatchPickerController: UIViewController {
    let selectionGenerator = UISelectionFeedbackGenerator()

    var selectedSwatch = 0 {
        didSet {
            if selectedSwatch != oldValue { selectionGenerator.selectionChanged() }
        }
    }
}
```

**Common use cases**:
- Custom pickers and dials
- Step-through interfaces

### UINotificationFeedbackGenerator

System-level success/warning/error feedback.

**Types**:
- `.success` - Task completed successfully
- `.warning` - Task produced a warning
- `.error` - Task failed

**Usage**:
```swift
let notificationGenerator = UINotificationFeedbackGenerator()

func submitForm() {
    // Validate form
    if isValid {
        notificationGenerator.notificationOccurred(.success)
        saveData()
    } else {
        notificationGenerator.notificationOccurred(.error)
        showValidationErrors()
    }
}
```

**Best practice**: Match haptic type to user outcome
- ✅ Payment succeeds → `.success`
- ✅ Form validation fails → `.error`
- ✅ Approaching storage limit → `.warning`

### Performance: prepare()

Call `prepare()` before the haptic to reduce latency:

```swift
// ✅ Good - prepare before user action
@IBAction func buttonTouchDown(_ sender: UIButton) {
    impactGenerator.prepare()  // User's finger is down
}

@IBAction func buttonTouchUpInside(_ sender: UIButton) {
    impactGenerator.impactOccurred()  // Immediate haptic
}

// ❌ Bad - unprepared haptic may lag
@IBAction func buttonTapped(_ sender: UIButton) {
    let generator = UIImpactFeedbackGenerator()
    generator.impactOccurred()  // Unprepared: higher latency
}
```

**Prepare timing**: The Taptic Engine stays prepared for a short period (typically seconds) after `prepare()`, and goes idle once feedback fires; call `prepare()` again if more feedback is imminent. Calling `prepare()` immediately before the feedback, with no time in between, does not improve latency.

---

## Part 3: Core Haptics (Custom Haptics)

For apps needing custom patterns, `Core Haptics` provides full control over haptic waveforms.

### Four Fundamental Elements

1. **Engine** (`CHHapticEngine`) - Link to the phone's actuator
2. **Player** (`CHHapticPatternPlayer`) - Playback control
3. **Pattern** (`CHHapticPattern`) - Collection of events over time
4. **Events** (`CHHapticEvent`) - Building blocks specifying the experience

### CHHapticEngine Lifecycle

```swift
import CoreHaptics

@MainActor
final class HapticManager {
    var engine: CHHapticEngine?

    func initializeHaptics() {
        // Check device support
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else {
            print("Device doesn't support haptics")
            return
        }

        do {
            // Create engine
            engine = try CHHapticEngine()

            // Both handlers are called off the main thread. Without @Sendable they are
            // treated as @MainActor, so touching state here races with no diagnostic.
            engine?.stoppedHandler = { @Sendable [weak self] reason in
                Task { @MainActor in self?.engineStopped(reason) }
            }

            // Handle reset (media server failure)
            engine?.resetHandler = { @Sendable [weak self] in
                Task { @MainActor in
                    self?.restartEngine()
                    // A reset preserves CHHapticPattern objects, but not custom
                    // audio resources or pattern players: rebuild those here
                    self?.reloadResourcesAndPlayers()
                }
            }

            // Start engine
            try engine?.start()

        } catch {
            print("Failed to create haptic engine: \(error)")
        }
    }

    /// Not called when you stop the engine yourself with stop(completionHandler:).
    func engineStopped(_ reason: CHHapticEngine.StoppedReason) {
        switch reason {
        case .audioSessionInterrupt, .applicationSuspended, .idleTimeout:
            // The cause may still be in effect, or nothing is playing:
            // call start() again just before the next playback
            break
        case .systemError:
            restartEngine()
        default:
            break
        }
    }

    func restartEngine() {
        do {
            try engine?.start()
        } catch {
            print("Failed to restart engine: \(error)")
        }
    }

    /// Re-register custom audio resources and recreate pattern players.
    /// Patterns survive a media-services reset; resources and players do not.
    func reloadResourcesAndPlayers() {
        // registerAudioResource(_:options:) for each custom audio file, then
        // makePlayer(with:) / makeAdvancedPlayer(with:) for each pattern.
    }
}
```

**Critical**: Always set `stoppedHandler` and `resetHandler` to handle system interruptions.

### CHHapticEvent Types

#### Transient Events

Short, discrete feedback (like a tap).

```swift
let intensity = CHHapticEventParameter(
    parameterID: .hapticIntensity,
    value: 1.0  // 0.0 to 1.0
)

let sharpness = CHHapticEventParameter(
    parameterID: .hapticSharpness,
    value: 0.5  // 0.0 (dull) to 1.0 (sharp)
)

let event = CHHapticEvent(
    eventType: .hapticTransient,
    parameters: [intensity, sharpness],
    relativeTime: 0.0  // Seconds from pattern start
)
```

**Parameters**:
- `hapticIntensity`: Strength (0.0 = the weakest the system supports, not silence; 1.0 = the strongest)
- `hapticSharpness`: Character (0.0 = round and organic, 1.0 = crisp and precise)

#### Continuous Events

Sustained feedback over time (like a ringtone's vibration). One event lasts at most 30 seconds.

```swift
let intensity = CHHapticEventParameter(
    parameterID: .hapticIntensity,
    value: 0.8
)

let sharpness = CHHapticEventParameter(
    parameterID: .hapticSharpness,
    value: 0.3
)

let event = CHHapticEvent(
    eventType: .hapticContinuous,
    parameters: [intensity, sharpness],
    relativeTime: 0.0,
    duration: 2.0  // Seconds
)
```

**Use cases**:
- Rolling texture as object moves
- Motor running
- Charging progress
- Long press feedback

### Creating and Playing Patterns

```swift
func playCustomPattern() {
    // Create events
    let tap1 = CHHapticEvent(
        eventType: .hapticTransient,
        parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: 0.5),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.5)
        ],
        relativeTime: 0.0
    )

    let tap2 = CHHapticEvent(
        eventType: .hapticTransient,
        parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: 0.7),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.7)
        ],
        relativeTime: 0.3
    )

    let tap3 = CHHapticEvent(
        eventType: .hapticTransient,
        parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: 1.0),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: 1.0)
        ],
        relativeTime: 0.6
    )

    do {
        // Create pattern from events
        let pattern = try CHHapticPattern(
            events: [tap1, tap2, tap3],
            parameters: []
        )

        // Create player
        let player = try engine?.makePlayer(with: pattern)

        // Play
        try player?.start(atTime: CHHapticTimeImmediate)

    } catch {
        print("Failed to play pattern: \(error)")
    }
}
```

### CHHapticAdvancedPatternPlayer - Looping

For continuous feedback (rolling textures, motors), use advanced player:

```swift
// Keep a reference: a looping player runs until you stop it
var texturePlayer: CHHapticAdvancedPatternPlayer?

func startRollingTexture() {
    let event = CHHapticEvent(
        eventType: .hapticContinuous,
        parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: 0.4),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.2)
        ],
        relativeTime: 0.0,
        duration: 0.5
    )

    do {
        let pattern = try CHHapticPattern(events: [event], parameters: [])

        // Use advanced player for looping
        let player = try engine?.makeAdvancedPlayer(with: pattern)
        player?.loopEnabled = true
        try player?.start(atTime: CHHapticTimeImmediate)
        texturePlayer = player

        // Update intensity dynamically based on ball speed
        updateTextureIntensity(player: player)

    } catch {
        print("Failed to start texture: \(error)")
    }
}

func stopRollingTexture() {
    try? texturePlayer?.stop(atTime: CHHapticTimeImmediate)
    texturePlayer = nil
}

func updateTextureIntensity(player: CHHapticAdvancedPatternPlayer?) {
    let newIntensity = calculateIntensityFromBallSpeed()

    let intensityParam = CHHapticDynamicParameter(
        parameterID: .hapticIntensityControl,
        value: newIntensity,
        relativeTime: 0
    )

    try? player?.sendParameters([intensityParam], atTime: CHHapticTimeImmediate)
}
```

**Key difference**: `CHHapticPatternPlayer` plays once, `CHHapticAdvancedPatternPlayer` adds looping, pause/resume, seeking, playback-rate control and a completion handler (dynamic parameter updates are available on both players).

---

## Part 4: AHAP Files (Apple Haptic Audio Pattern)

AHAP (Apple Haptic Audio Pattern) files are JSON files combining haptic events and audio.

### Basic AHAP Structure

```json
{
  "Version": 1.0,
  "Pattern": [
    {
      "Event": {
        "Time": 0.0,
        "EventType": "HapticTransient",
        "EventParameters": [
          {
            "ParameterID": "HapticIntensity",
            "ParameterValue": 1.0
          },
          {
            "ParameterID": "HapticSharpness",
            "ParameterValue": 0.5
          }
        ]
      }
    }
  ]
}
```

### Adding Audio to AHAP

```json
{
  "Version": 1.0,
  "Pattern": [
    {
      "Event": {
        "Time": 0.0,
        "EventType": "AudioCustom",
        "EventParameters": [
          {
            "ParameterID": "AudioVolume",
            "ParameterValue": 0.8
          }
        ],
        "EventWaveformPath": "ShieldA.wav"
      }
    },
    {
      "Event": {
        "Time": 0.0,
        "EventType": "HapticContinuous",
        "EventDuration": 0.5,
        "EventParameters": [
          {
            "ParameterID": "HapticIntensity",
            "ParameterValue": 0.6
          }
        ]
      }
    }
  ]
}
```

### Loading AHAP Files

```swift
func loadAHAPPattern(named name: String) -> CHHapticPattern? {
    guard let url = Bundle.main.url(forResource: name, withExtension: "ahap") else {
        print("AHAP file not found")
        return nil
    }

    do {
        return try CHHapticPattern(contentsOf: url)
    } catch {
        print("Failed to load AHAP: \(error)")
        return nil
    }
}

// Usage
if let pattern = loadAHAPPattern(named: "ShieldTransient") {
    let player = try? engine?.makePlayer(with: pattern)
    try? player?.start(atTime: CHHapticTimeImmediate)
}
```

### Design Workflow (WWDC Example)

1. **Create visual animation** (e.g., shield transformation, 500ms)
2. **Design audio** (convey energy gain and robustness)
3. **Design haptic** (feel the transformation)
4. **Test harmony** - Do all three senses work together?
5. **Iterate** - Swap AHAP assets until coherent
6. **Implement** - Update code to use final assets

**Example iteration**: Shield initially used 3 transient pulses (haptic) + progressive continuous sound (audio) → no harmony. Solution: Switch to continuous haptic + ShieldA.wav audio → unified experience.

---

## Part 5: Audio-Haptic Synchronization

### Matching Animation Timing

```swift
class ViewController: UIViewController {
    let animationDuration: TimeInterval = 0.5

    func performShieldTransformation() {
        // Start haptic/audio simultaneously with animation
        playShieldPattern()

        UIView.animate(withDuration: animationDuration) {
            self.shieldView.transform = CGAffineTransform(scaleX: 1.2, y: 1.2)
            self.shieldView.alpha = 0.8
        }
    }

    func playShieldPattern() {
        if let pattern = loadAHAPPattern(named: "ShieldContinuous") {
            let player = try? engine?.makePlayer(with: pattern)
            try? player?.start(atTime: CHHapticTimeImmediate)
        }
    }
}
```

**Critical**: Fire haptic at the exact moment the visual change occurs, not before or after.

### Coordinating with Audio

For tight sync, put the sound in the pattern itself, as an `AudioCustom` event in the AHAP file or through `registerAudioResource(_:options:)`: Core Haptics then plays both. When the sound must come from an `AVAudioPlayer`, the two clocks don't correlate, so give each an equal offset from its own current time. That is close, not sample-accurate.

```swift
import AVFoundation
import CoreHaptics

@MainActor
final class AudioHapticCoordinator {
    let audioPlayer: AVAudioPlayer
    let hapticEngine: CHHapticEngine

    init(audioPlayer: AVAudioPlayer, hapticEngine: CHHapticEngine) {
        self.audioPlayer = audioPlayer
        self.hapticEngine = hapticEngine
    }

    func play(_ pattern: CHHapticPattern) throws {
        // Do the slow work first, then schedule both a moment ahead
        audioPlayer.prepareToPlay()
        try hapticEngine.start()
        let player = try hapticEngine.makePlayer(with: pattern)

        let lead = 0.05
        audioPlayer.play(atTime: audioPlayer.deviceCurrentTime + lead)
        try player.start(atTime: hapticEngine.currentTime + lead)

        // Register after starting: with no active player the handler runs immediately.
        // @Sendable because it runs off the main thread, where a @MainActor closure traps
        hapticEngine.notifyWhenPlayersFinished { @Sendable _ in .stopEngine }
    }
}
```

---

## Part 6: Common Patterns

### Button Tap

```swift
class HapticButton: UIButton {
    let impactGenerator = UIImpactFeedbackGenerator(style: .medium)

    override init(frame: CGRect) {
        super.init(frame: frame)
        configureHaptics()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        configureHaptics()
    }

    private func configureHaptics() {
        // .touchUpInside, not touchesEnded: a finger that slides off triggers nothing
        addAction(UIAction { [weak self] _ in self?.impactGenerator.prepare() }, for: .touchDown)
        addAction(UIAction { [weak self] _ in self?.impactGenerator.impactOccurred() }, for: .touchUpInside)
    }
}
```

### Slider Scrubbing

`UISlider` already plays system haptics. Subclass it like this only to add your own detents along the track.

```swift
class HapticSlider: UISlider {
    let selectionGenerator = UISelectionFeedbackGenerator()
    var lastValue: Float = 0

    override init(frame: CGRect) {
        super.init(frame: frame)
        addTarget(self, action: #selector(valueChanged), for: .valueChanged)
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        addTarget(self, action: #selector(valueChanged), for: .valueChanged)
    }

    @objc func valueChanged() {
        let threshold: Float = 0.1

        if abs(value - lastValue) >= threshold {
            selectionGenerator.selectionChanged()
            lastValue = value
        }
    }
}
```

### Pull-to-Refresh

```swift
class PullToRefreshController: UIViewController, UIScrollViewDelegate {
    let impactGenerator = UIImpactFeedbackGenerator(style: .medium)
    var isRefreshing = false  // set back to false when the refresh ends

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        let threshold: CGFloat = -100
        let offset = scrollView.contentOffset.y

        if offset <= threshold && !isRefreshing {
            impactGenerator.impactOccurred()
            isRefreshing = true
            beginRefresh()
        }
    }
}
```

### Success/Error Feedback

```swift
func handleServerResponse(_ result: Result<Data, Error>) {
    let notificationGenerator = UINotificationFeedbackGenerator()

    switch result {
    case .success:
        notificationGenerator.notificationOccurred(.success)
        showSuccessMessage()
    case .failure:
        notificationGenerator.notificationOccurred(.error)
        showErrorAlert()
    }
}
```

---

## Part 7: Testing & Debugging

### Simulator Limitations

**Haptics DO NOT work in Simulator**: it has no haptic interface. Always test on a physical iPhone (Core Haptics needs iPhone 8 or later).

### Device Testing Checklist

- [ ] Test with System Haptics off in Settings → Sounds & Haptics
- [ ] Test with Low Power Mode enabled
- [ ] Test during incoming call (engine may stop)
- [ ] Test with audio playing in background
- [ ] Test with different intensity/sharpness values
- [ ] Verify battery impact (Instruments Power Profiler)

### Debug Logging

```swift
func playHaptic() {
    #if DEBUG
    // The engine has no isRunning property; a stopped one makes start(atTime:) throw engineNotRunning
    print("🔔 Playing haptic - engine: \(engine == nil ? "missing" : "created")")
    #endif

    do {
        let player = try engine?.makePlayer(with: pattern)
        try player?.start(atTime: CHHapticTimeImmediate)

        #if DEBUG
        print("✅ Haptic started successfully")
        #endif
    } catch {
        #if DEBUG
        print("❌ Haptic failed: \(error.localizedDescription)")
        #endif
    }
}
```

---

## Troubleshooting

### Engine fails to start

**Symptom**: `CHHapticEngine.start()` throws error

**Causes**: read the `CHHapticError.Code`
1. `.notSupported` - no haptic hardware (`CHHapticEngine()` itself throws this on such devices)
2. `.operationNotPermitted` - not allowed in the current state
3. `.insufficientPower` - blocked by power restrictions
4. `.engineStartTimeout`, `.serverInitFailed`, `.serverInterrupted` - the haptic server didn't respond; retry later

The list is not exhaustive: Core Haptics can also return audio unit error codes.

**Solution**:
```swift
func safelyStartEngine() {
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else {
        print("Device doesn't support haptics")
        return
    }

    do {
        try engine?.start()
    } catch {
        print("Engine start failed: \(error)")
        // Fall back to UIFeedbackGenerator
        useFallbackHaptics()
    }
}
```

### Haptics not felt

**Symptom**: Code runs but no haptic felt on device

**Debug steps**:
1. Check Settings → Sounds & Haptics → System Haptics is ON
2. Retry with Low Power Mode off, to rule out a power restriction
3. Verify `CHHapticEngine.capabilitiesForHardware().supportsHaptics` is true
4. Check that intensity is not clamped at 0 — Core Haptics values are normalized 0.0–1.0, so a low value is a legitimate mix decision, not a bug
5. Test with UIFeedbackGenerator to isolate Core Haptics vs system issue
6. Check that the phone isn't silenced; Apple's WWDC21-10278 setup asks for this when running its audio-haptic sample

### Audio out of sync with haptics

**Symptom**: Audio plays but haptic delayed or vice versa

**Causes**:
1. Generator or engine not ready: `prepare()` a feedback generator, or `start()` a `CHHapticEngine`, ahead of the event
2. Audio/haptic started at different times
3. Heavy main thread work blocking playback

**Solution**:
```swift
// ✅ Get both ready ahead of the event, for example on touch down
func prepareCoordinated() {
    impactGenerator.prepare()
    audioPlayer.prepareToPlay()
}

func playCoordinated() {
    audioPlayer.play()
    impactGenerator.impactOccurred()
}
```

For custom patterns, see Coordinating with Audio above.

### Audio file errors with AHAP

**Symptom**: AHAP pattern fails to load or play

**Causes**: read the `CHHapticError.Code`
1. `.fileNotFound` - `EventWaveformPath` doesn't resolve to a file in the app bundle
2. `.invalidAudioResource` - the event references an audio resource that isn't valid
3. `.resourceNotAvailable` - a limit on available resources was reached

**Solution**: Check the file name and its target membership first. If the limit is the problem, trim the audio or reuse fewer files; Apple publishes no size or length figure.

---

## Resources

**WWDC**: 2021-10278, 2019-520, 2019-223

**Docs**: /corehaptics, /corehaptics/chhapticengine

**Skills**: axiom-swiftui, axiom-testing, axiom-accessibility
