
# Screen Capture — ScreenCaptureKit on iOS/iPadOS `OS27`

`import ScreenCaptureKit` — capture the screen (or your own app) as a live video + audio stream, record it to a file, or buffer recent content for instant-replay clips. **New on iOS 27, iPadOS 27, tvOS 27, visionOS 27**; already baseline on macOS. This is the modern replacement for ReplayKit-style capture.

> **The iOS model is NOT the macOS model.** On macOS you enumerate `SCShareableContent` (displays/windows/apps) and build an `SCContentFilter` programmatically. **On iOS/iPadOS none of that exists** — `SCShareableContent`, `SCDisplay`, `SCWindow`, `SCRunningApplication`, and every `SCContentFilter` initializer are `API_UNAVAILABLE(ios)`. You get a filter **only** from the system **`SCContentSharingPicker`** (user-driven, privacy-preserving). Writing iOS capture from the macOS mental model will not compile.

## When to Use

- Record or live-stream the iPad/iPhone screen — screen recording in your app, screen sharing, broadcasting
- Capture **just your own app's** content (in-app capture) with optional camera/mic overlays
- Buffer the last ~15 s for instant-replay clips

Not the same as:
- **`ImageRenderer`** (SwiftUI) — rasterizes a view *you* define to a static image/`CGImage`. It only renders your own view tree; it cannot capture the live screen or other apps. Use it for a snapshot of your own UI, not screen recording.
- **ReplayKit** (`RPScreenRecorder`, `RPSystemBroadcastPickerView`, broadcast upload extensions) — the pre-27 path, deprecated in the 27 SDKs in favor of ScreenCaptureKit (`SCContentSharingPicker` replaces the broadcast picker). Streaming and mirroring no longer need a broadcast extension; keep ReplayKit only behind an availability check for earlier OS versions.

## The iOS flow

You drive the system picker, receive an `SCContentFilter`, then create and start an `SCStream`.

```swift
import ScreenCaptureKit
import AVFoundation

@available(iOS 27, *)
final class ScreenCapture: NSObject, SCContentSharingPickerObserver, SCStreamDelegate, SCStreamOutput {
    private var stream: SCStream?
    // Serial, never .global(): a concurrent queue can run sample callbacks at the same time
    private let sampleQueue = DispatchQueue(label: "screen-capture.samples")

    func start() {
        let picker = SCContentSharingPicker.shared
        guard picker.isAvailable else { return }   // screen recording allowed on this device?
        picker.add(self)                            // NOTE: Swift name is add(_:), not addObserver
        picker.isActive = true                      // required for the system UI to appear
        var pickerConfig = SCContentSharingPickerConfiguration()
        pickerConfig.showsMicrophoneControl = true  // default false hides the microphone control
        picker.defaultConfiguration = pickerConfig  // set before presenting
        picker.presentForCurrentApplication()       // in-app capture; or picker.present() for the general picker
    }

    // The user's choice arrives here as a ready-to-use filter.
    func contentSharingPicker(_ picker: SCContentSharingPicker,
                              didUpdateWith filter: SCContentFilter, for stream: SCStream?) {
        begin(with: filter)
    }
    func contentSharingPicker(_ p: SCContentSharingPicker, didCancelFor s: SCStream?) {}
    func contentSharingPickerStartDidFailWithError(_ error: any Error) {}

    func begin(with filter: SCContentFilter) {
        let config = SCStreamConfiguration()
        config.width = 1080
        config.height = 1920
        config.capturesAudio = true                 // system audio; the mic is a separate .microphone output

        let stream = SCStream(filter: filter, configuration: config, delegate: self)
        do {
            // Option A — raw frames as CMSampleBuffers:
            try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: sampleQueue)
            try stream.addStreamOutput(self, type: .audio, sampleHandlerQueue: sampleQueue)
            if filter.isMicrophoneEnabled {         // the user's choice in the picker's microphone control
                try stream.addStreamOutput(self, type: .microphone, sampleHandlerQueue: sampleQueue)
            }
            stream.startCapture { error in /* SCStreamError, or nil once capturing */ }
            self.stream = stream
        } catch { /* SCStreamError */ }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sb: CMSampleBuffer, of type: SCStreamOutputType) {
        // type is .screen / .audio / .microphone
    }
    func stream(_ stream: SCStream, didStopWithError error: any Error) {}
}
```

`SCContentSharingPicker` essentials: `.shared` (singleton), `.isAvailable`, `.isActive` (must be `true`), `.add(_:)` / `.remove(_:)`, `.present()` (not tvOS), `.presentForCurrentApplication()` (iOS/visionOS/tvOS — captures only your app), `.present(using:)` for a `SCShareableContentStyle`. Config knobs: `SCContentSharingPickerConfiguration.showsMicrophoneControl` (iOS/visionOS) and `.showsCameraControl` (iOS, in-app only) — the macOS mode/exclusion options (`allowedPickerModes`, `excludedWindowIDs`, …) are macOS-only.

**Usage description**: Apple's ScreenCaptureKit overview asks for `NSScreenCaptureUsageDescription` in `Info.plist`, saying why your app records the screen. Add `NSCameraUsageDescription` too if you overlay the camera, and `NSMicrophoneUsageDescription` if you record the microphone.

**Background capture** needs the **Screen Capture** background mode in Signing & Capabilities (`screen-capture` in `UIBackgroundModes`; iOS, iPadOS and visionOS). Without it, the stream stops with `SCStreamError.missingBackgroundMode`. Apple's sample also declares `audio` and activates a `.playAndRecord` session so the microphone keeps producing samples in the background.

## Output options (add to the `SCStream`)

| Output | API | Notes |
|---|---|---|
| Raw frames | `addStreamOutput(_:type:sampleHandlerQueue:)` + `SCStreamOutput` | `CMSampleBuffer`s; `SCStreamOutputType` = `.screen` / `.audio` / `.microphone` (not tvOS) |
| Record to file | `addRecordingOutput(_:)` with `SCRecordingOutput(configuration:delegate:)` | `SCRecordingOutputConfiguration.outputURL` (+ `videoCodecType` default H.264, `outputFileType` default MPEG-4). Add **before** `startCapture` to catch the first frame |
| Instant-replay clips | `addClipBufferingOutput(_:)` | rolling ~15 s buffer; export recent clips. Stream must be capturing first |
| Camera video effects | `addVideoEffectOutput(_:)` / `removeVideoEffectOutput(_:)`, both `throws`, with `SCVideoEffectOutput(cameraDevice:)` | **iOS-only**, and only on **in-app** capture (`presentForCurrentApplication`); otherwise `SCStreamError.notSupported`. Lifecycle arrives on `SCStreamDelegate` as three optional callbacks — `outputVideoEffectDidStart(for:)`, `outputVideoEffectDidStop(for:)`, and `outputVideoEffectDidFail(for:withError:)`; without the last one a failed effect is silent |

Record-to-file sketch:

```swift
let cfg = SCRecordingOutputConfiguration()
cfg.outputURL = url                 // e.g. .mp4
cfg.outputFileType = .mp4
let rec = SCRecordingOutput(configuration: cfg, delegate: self)  // SCRecordingOutputDelegate
try stream.addRecordingOutput(rec)  // before startCapture
```

## What's macOS-only (do NOT reach for these on iOS)

`SCShareableContent` and `SCDisplay`/`SCWindow`/`SCRunningApplication` (content enumeration); all `SCContentFilter` initializers; `SCScreenshotManager` (programmatic screenshots); mid-stream `updateConfiguration(_:)` / `updateContentFilter(_:)`; and `SCStreamConfiguration.minimumFrameInterval` / `.pixelFormat` (on iOS and tvOS, `width`/`height` default to the content's native resolution and are capped there; visionOS has neither). `SCVideoEffectOutput` is the inverse: **iOS-only**.

## Resources

**Docs**: /screencapturekit, /screencapturekit/sccontentsharingpicker, /screencapturekit/scstream

**Skills**: camera-capture, now-playing, avfoundation-ref
