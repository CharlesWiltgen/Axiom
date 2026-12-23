---
name: haptics
description: Use when implementing haptic feedback, Core Haptics patterns, audio-haptic synchronization, or debugging haptic issues - covers UIFeedbackGenerator, CHHapticEngine, AHAP patterns, and Apple's Causality-Harmony-Utility design principles
skill_type: reference
version: 1.0
---

# Haptics & Audio Feedback

Comprehensive guide to implementing haptic feedback on iOS with Core Haptics and UIFeedbackGenerator. Based on WWDC 2021 session 10278 (Practice audio haptic design).

## Overview

This reference covers haptic feedback implementation from simple patterns to advanced audio-haptic synchronization:

- **Design Principles** – Causality, Harmony, Utility framework from WWDC 2021
- **UIFeedbackGenerator** – Simple haptic feedback for common interactions
- **Core Haptics** – Custom haptic patterns and audio-haptic synchronization
- **AHAP Files** – Apple Haptic Audio Pattern JSON format
- **Testing & Debugging** – Simulator limitations and device-specific behavior

## System Requirements

**Simulator Limitation**: Haptics only work on physical devices. Always test on hardware.

---

## Design Principles (WWDC 2021/10278)

### Causality — What caused the feedback?

Haptic feedback should have a clear relationship to what triggered it.

**Good**: Button tap generates haptic when finger touches screen
**Poor**: Haptic triggered half a second after interaction

### Harmony — Senses work together

Combine visual, audio, and haptic feedback that reinforce each other.

**Good**: Sound + haptic for success confirmation
**Poor**: Haptic alone with no visual/audio context

### Utility — Provide clear value

Haptics should enhance understanding or provide information the user needs.

**Good**: Different haptic patterns for success vs error
**Poor**: Same haptic for everything

---

## Quick Start

### Simple Haptics with UIFeedbackGenerator

For basic interactions, use `UIFeedbackGenerator`:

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

### Custom Haptics with Core Haptics

For complex patterns and audio-haptic synchronization:

```swift
import CoreHaptics

var engine: CHHapticEngine?

func initializeHaptics() {
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else {
        return
    }

    do {
        engine = try CHHapticEngine()
        try engine?.start()
    } catch {
        print("Failed to create haptic engine: \(error)")
    }
}
```

---

## Common Patterns

### Button Tap
```swift
let impactGenerator = UIImpactFeedbackGenerator(style: .medium)
impactGenerator.impactOccurred()
```

### Selection Change (Custom Controls)

Standard pickers, switches and sliders already play system haptics, so add this only to controls you build yourself.

```swift
let selectionGenerator = UISelectionFeedbackGenerator()
selectionGenerator.selectionChanged()
```

### Success/Error/Warning
```swift
let notificationGenerator = UINotificationFeedbackGenerator()
notificationGenerator.notificationOccurred(.success)  // or .error, .warning
```

---

## When to Use Core Haptics

Use **Core Haptics** when you need:

1. **Custom haptic patterns** beyond basic impact/selection/notification
2. **Audio-haptic synchronization** for games or creative apps
3. **Looping haptic patterns** for continuous feedback
4. **Fine control** over intensity, sharpness, and timing

Otherwise, stick with **UIFeedbackGenerator** for simplicity.

---

## Troubleshooting

### Haptics not working

**Check**: Are you testing on a physical device?
- Simulator doesn't support haptics
- iPad has no Taptic Engine; check `CHHapticEngine.capabilitiesForHardware().supportsHaptics` rather than the device model

**Check**: Are system haptics turned on?
- Look in Settings → Sounds & Haptics → System Haptics

**Check**: Is the phone silenced?
- Turn silent mode off and retry; Apple asks for this when running its WWDC21 audio-haptic sample

### Engine fails to start

**Solution**: Handle engine stopped/reset events:

```swift
// Both handlers are called off the main thread, so hop to the main actor
engine?.stoppedHandler = { @Sendable [weak self] reason in
    Task { @MainActor in
        // For interruptions, suspension and idle timeouts, call start() again
        // just before the next playback instead
        if reason == .systemError { self?.restartEngine() }
    }
}

// After a reset, also recreate players and re-register custom audio
engine?.resetHandler = { @Sendable [weak self] in
    Task { @MainActor in self?.restartEngine() }
}
```

### Haptics feel weak or inconsistent

**Check**: Did you call `prepare()` before triggering?
- Call `prepare()` shortly before the expected use — the Taptic Engine stays prepared for a short period (typically seconds), so call it again if more feedback is imminent
- Reduces latency and ensures consistent response

---

## WWDC Sessions

- [Practice audio haptic design (2021/10278)](https://developer.apple.com/videos/play/wwdc2021/10278/) – Causality-Harmony-Utility principles
- [Introducing Core Haptics (2019/520)](https://developer.apple.com/videos/play/wwdc2019/520/) – CHHapticEngine architecture
- [Expanding the Sensory Experience (2019/223)](https://developer.apple.com/videos/play/wwdc2019/223/) – Audio-haptic design

## Related Skills

- **haptics** – Complete reference with AHAP patterns, advanced Core Haptics, audio synchronization

## Related Documentation

- [Core Haptics Framework](https://developer.apple.com/documentation/corehaptics)
- [UIFeedbackGenerator](https://developer.apple.com/documentation/uikit/uifeedbackgenerator)
- [Human Interface Guidelines — Playing Haptics](https://developer.apple.com/design/human-interface-guidelines/playing-haptics)
