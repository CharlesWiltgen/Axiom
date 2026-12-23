
# Camera Capture API Reference

## Quick Reference

```swift
// SESSION SETUP
import AVFoundation

let session = AVCaptureSession()
let photoOutput = AVCapturePhotoOutput()
let sessionQueue = DispatchQueue(label: "camera.session")
guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else { return }

sessionQueue.async {
    session.beginConfiguration()
    session.sessionPreset = .photo

    if let input = try? AVCaptureDeviceInput(device: camera), session.canAddInput(input) {
        session.addInput(input)
    }
    if session.canAddOutput(photoOutput) {
        session.addOutput(photoOutput)
    }

    session.commitConfiguration()  // every beginConfiguration() needs one, on every path
    session.startRunning()
}

// CAPTURE PHOTO
let settings = AVCapturePhotoSettings()
settings.photoQualityPrioritization = .balanced
photoOutput.capturePhoto(with: settings, delegate: self)

// ROTATION
let coordinator = AVCaptureDevice.RotationCoordinator(device: camera, previewLayer: previewLayer)
previewLayer.connection?.videoRotationAngle = coordinator.videoRotationAngleForHorizonLevelPreview
```

---

## AVCaptureSession

Central coordinator for capture data flow.

### Session Presets

| Preset | Resolution | Use Case |
|--------|------------|----------|
| `.photo` | Optimal for photos | Photo capture |
| `.high` | High-quality video and audio (the default) | Video recording |
| `.medium` | Varies by device; bitrates suited to sharing over Wi-Fi | Lower storage |
| `.low` | Varies by device; bitrates suited to sharing over cellular | Minimal storage |
| `.vga640x480` | 640×480 | Fixed VGA |
| `.hd1280x720` | 720p | HD video |
| `.hd1920x1080` | 1080p | Full HD video |
| `.hd4K3840x2160` | 4K | Ultra HD video |
| `.inputPriority` | Use device format | Custom configuration |

### Session Configuration

```swift
// Batch configuration (atomic)
session.beginConfiguration()
defer { session.commitConfiguration() }

// Check preset support
if session.canSetSessionPreset(.hd4K3840x2160) {
    session.sessionPreset = .hd4K3840x2160
}

// Add input/output
if session.canAddInput(input) {
    session.addInput(input)
}

if session.canAddOutput(output) {
    session.addOutput(output)
}
```

### Session Lifecycle

```swift
// Start (ALWAYS on background queue)
sessionQueue.async {
    session.startRunning()  // Blocking call
}

// Stop
sessionQueue.async {
    session.stopRunning()
}

// Check state
session.isRunning      // true/false
session.isInterrupted  // true during phone calls, etc.
```

### Deferred Start

Postpones output initialization until after the first preview frame; that cut launch time roughly in half in Apple's demo app (WWDC 2026-303). Not on visionOS/watchOS.

```swift
session.beginConfiguration()
session.automaticallyRunsDeferredStart = true  // the default

let previewLayer = AVCaptureVideoPreviewLayer(session: session)
previewLayer.isDeferredStartEnabled = false    // preview must NOT be deferred

let photoOutput = AVCapturePhotoOutput()
session.addOutput(photoOutput)                 // photo and movie file outputs are deferred by default

let videoDataOutput = AVCaptureVideoDataOutput()
session.addOutput(videoDataOutput)             // other outputs are not: opt in if the first frame doesn't need them
if videoDataOutput.isDeferredStartSupported {  // setting true while unsupported raises NSInvalidArgumentException
    videoDataOutput.isDeferredStartEnabled = true
}

session.setDeferredStartDelegate(delegate, deferredStartDelegateCallbackQueue: sessionQueue)
session.commitConfiguration()
session.startRunning()
```

| API | Owner | Notes |
|-----|-------|-------|
| `isDeferredStartSupported` / `isDeferredStartEnabled` | `AVCaptureOutput`, `AVCaptureVideoPreviewLayer` | Defaults to `true` for photo and file outputs that support it (apps linked on iOS 26 or later), `false` for other outputs and the preview layer. Set before `commitConfiguration()` — changing later forces a lengthy reconfiguration |
| `automaticallyRunsDeferredStart` | `AVCaptureSession` | `true` = system picks the moment (shortly after preview appears). Setting `false` raises `NSInvalidArgumentException` if `isManualDeferredStartSupported` is `false` |
| `isManualDeferredStartSupported` | `AVCaptureSession` | Check before opting into manual mode |
| `runDeferredStartWhenNeeded()` | `AVCaptureSession` | Manual mode only (raises otherwise). Call after your first frame is presented, never from the main actor or main queue; once per configuration commit |
| `setDeferredStartDelegate(_:deferredStartDelegateCallbackQueue:)` | `AVCaptureSession` | Delegate gets `sessionWillRunDeferredStart(_:)` (create background resources here; it doesn't block, so deferred start may already be running) and `sessionDidRunDeferredStart(_:)` (all outputs ready) |

**Manual-mode trigger from a CAMetalLayer** — run deferred start after the first drawable is presented:

```swift
guard let drawable = layer.nextDrawable() else { return }
if !firstFramePresented {
    drawable.addPresentedHandler { _ in
        captureSession.runDeferredStartWhenNeeded()
    }
    firstFramePresented = true
}
```

### Session Cost and System Pressure

```swift
// After commitConfiguration(), before startRunning()
session.hardwareCost          // target <= 1.0; > 1.0 = configuration can't run
// A plain AVCaptureSession reports 0 unless it has 2+ video data outputs, or a movie file
// output plus a video data output. AVCaptureMultiCamSession always computes it.
// Contributors: camera count, active formats (1080p vs 4K), format max frame rate
// (cost assumes the format's max — set AVCaptureDeviceInput.videoMinFrameDurationOverride
// to the reciprocal of the frame rate you actually use), binned formats

// Multi-cam sessions also expose sustainability
multiCamSession.systemPressureCost  // > 1.0 = unsustainable (AVCaptureMultiCamSession)

// Adapt at runtime: KVO the device's pressure state
let obs = device.observe(\.systemPressureState, options: [.initial, .new]) { device, _ in
    // Reduce frame rate, throttle GPU/ANE work, minimize UI work as pressure rises
}
```

| `SystemPressureState.Factors` | Meaning |
|-------------------------------|---------|
| `.systemTemperature` | Whole system thermally elevated |
| `.peakPower` | Power demand exceeds battery capability |
| `.depthModuleTemperature` | Depth module hot — depth quality may degrade |
| `.cameraTemperature` | Camera module hot |
| `.batteryStress` `OS27` | Under current battery conditions the device will shut down within 30 seconds if system load is not reduced |

### Session Notifications

```swift
// Session started
NotificationCenter.default.addObserver(
    forName: AVCaptureSession.didStartRunningNotification,
    object: session, queue: .main) { _ in }

// Session stopped
NotificationCenter.default.addObserver(
    forName: AVCaptureSession.didStopRunningNotification,
    object: session, queue: .main) { _ in }

// Session interrupted (phone call, etc.)
NotificationCenter.default.addObserver(
    forName: AVCaptureSession.wasInterruptedNotification,
    object: session, queue: .main) { notification in
        let reason = notification.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int
    }

// Interruption ended
NotificationCenter.default.addObserver(
    forName: AVCaptureSession.interruptionEndedNotification,
    object: session, queue: .main) { _ in }

// Runtime error
NotificationCenter.default.addObserver(
    forName: AVCaptureSession.runtimeErrorNotification,
    object: session, queue: .main) { notification in
        let error = notification.userInfo?[AVCaptureSessionErrorKey] as? Error
    }
```

### Interruption Reasons

| Reason | Value | Cause |
|--------|-------|-------|
| `.videoDeviceNotAvailableInBackground` | 1 | App went to background |
| `.audioDeviceInUseByAnotherClient` | 2 | Another app using audio |
| `.videoDeviceInUseByAnotherClient` | 3 | Another app using camera |
| `.videoDeviceNotAvailableWithMultipleForegroundApps` | 4 | Split View and other iPad multitasking, unless `isMultitaskingCameraAccessEnabled` |
| `.videoDeviceNotAvailableDueToSystemPressure` | 5 | Thermal throttling |
| `.sensitiveContentMitigationActivated` | 6 | Sensitive content detected by an `SCVideoStreamAnalyzer` on an input; resume with the analyzer's `continueStream()` |

---

## AVCaptureDevice

Represents a physical capture device (camera, microphone).

### Getting Devices

```swift
// Default back camera
AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)

// Default front camera
AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front)

// Default microphone
AVCaptureDevice.default(for: .audio)

// Discovery session for all cameras
let discoverySession = AVCaptureDevice.DiscoverySession(
    deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera],
    mediaType: .video,
    position: .unspecified
)
let cameras = discoverySession.devices
```

### Device Types

| Type | Description |
|------|-------------|
| `.builtInWideAngleCamera` | Standard camera (1x) |
| `.builtInUltraWideCamera` | Ultra-wide camera (0.5x) |
| `.builtInTelephotoCamera` | Telephoto camera (2x, 3x) |
| `.builtInDualCamera` | Wide + telephoto |
| `.builtInDualWideCamera` | Wide + ultra-wide |
| `.builtInTripleCamera` | Wide + ultra-wide + telephoto |
| `.builtInTrueDepthCamera` | Front TrueDepth (Face ID) |
| `.builtInLiDARDepthCamera` | LiDAR depth |

iPhone Duo adds inner and outer ultra-wide front cameras and a virtual front camera; the individual cameras' device types are iOS 27.1 — see iPhone Duo Front Cameras below.

### Device Configuration

```swift
do {
    try device.lockForConfiguration()
    defer { device.unlockForConfiguration() }

    // Focus
    if device.isFocusModeSupported(.continuousAutoFocus) {
        device.focusMode = .continuousAutoFocus
    }

    // Exposure
    if device.isExposureModeSupported(.continuousAutoExposure) {
        device.exposureMode = .continuousAutoExposure
    }

    // Torch (flashlight)
    if device.hasTorch && device.isTorchModeSupported(.on) {
        device.torchMode = .on
    }

    // Zoom
    device.videoZoomFactor = 2.0  // 2x zoom

} catch {
    print("Failed to configure device: \(error)")
}
```

### Lens Aperture and Exposure Priority Modes `OS27`

iOS / Mac Catalyst / tvOS 27 — **not macOS, visionOS, or watchOS**. `AVCaptureDevice.lensAperture` stays **read-only** in 27; what 27 adds is a setter *method* for devices with an adjustable diaphragm.

```swift
let format = device.activeFormat
format.minLensAperture           // Float 𝑓-numbers
format.maxLensAperture
format.defaultLensAperture
format.recommendedLensApertureStops   // [Float], sorted — ONE element means the aperture is fixed

// Not every combination is supported — validate first
guard format.supportsExposureModeCustom(lensAperture: 2.8,
                                        duration: CMTime(value: 1, timescale: 120),
                                        iso: 400) else { return }

try device.lockForConfiguration()
defer { device.unlockForConfiguration() }
let syncTime = await device.setExposureModeCustom(lensAperture: 2.8,
                                                  duration: CMTime(value: 1, timescale: 120),
                                                  iso: 400)
```

**Priority modes** come from passing a sentinel for whatever the system should keep adjusting:

| Sentinel | Effect |
|-----|------|
| `AVCaptureDevice.autoLensAperture` | System drives the aperture |
| `AVCaptureDevice.autoExposureDuration` | System drives the exposure duration |
| `AVCaptureDevice.autoISO` | System drives the gain |
| `AVCaptureDevice.currentLensAperture` | Lock at the current aperture — the device may be mid-adjustment, so this can differ from a `lensAperture` you just read |

Aperture priority is `(2.8, AVCaptureDevice.autoExposureDuration, AVCaptureDevice.autoISO)`; shutter priority is `(AVCaptureDevice.autoLensAperture, duration, AVCaptureDevice.autoISO)`. The sentinels are static members of `AVCaptureDevice`, not of `CMTime`/`Float`, so the leading-dot shorthand does not resolve in a `duration:`/`iso:`/`lensAperture:` argument position. The duration and ISO sentinels also work with the older `setExposureModeCustom(duration:iso:)`.

Read back what the system is driving — `automaticallyAdjustsLensAperture`, `automaticallyAdjustsExposureDuration`, `automaticallyAdjustsISO`, all read-only.

Two behaviors worth knowing before you tune: `autoExposureLensApertureRateLimit` smooths aperture motion while auto-exposure holds any parameter, but a fully explicit call (no sentinels) applies aperture changes immediately with no rate limit; and `activeMaxExposureDuration` caps streaming frames when **either aperture or ISO** is Auto, while a call with no Auto parameter ignores it and applies your duration as specified.

### Exposure Signals `OS27`

Scene characteristics the auto-exposure system may react to. iOS / Mac Catalyst / tvOS 27.

| Signal | What auto-exposure may do |
|-----|------|
| `.subjectMotion` | Close the aperture or shorten exposure to cut motion blur |
| `.groupPhoto` | Close the aperture for more depth of field when several faces are present |
| `.document` | Close the aperture to sharpen textual scenes |
| `.starburst` | Open the aperture to remove diffraction artifacts from point light sources |
| `.flicker` | Adjust the aperture so exposure duration can avoid artificial-lighting frequencies |

`supportedExposureSignals` is what the device allows; `activeExposureSignals` (KVO) is what auto-exposure currently associates with the scene.

`enabledExposureSignals` is assignable **only** while `automaticallyEnablesExposureSignals` is `false` — assigning under the default `true` throws `NSInvalidArgumentException`, and assigning without `lockForConfiguration()` throws `NSGenericException`.

### Continuous Autofocus Tracking `OS27`

macOS / iOS / Mac Catalyst / tvOS 27 — not visionOS or watchOS. Keeps the subject at `focusPointOfInterest` in focus as it moves through the scene.

**Subscribing the metadata output is a precondition, not a nicety.** The header is explicit: unless the device is connected to an `AVCaptureMetadataOutput` subscribing `.focusTrackedObject`, no tracking updates are delivered at all and `isContinuousAutoFocusTrackingSubjectAcquired` stays `false`.

```swift
metadataOutput.metadataObjectTypes = [.focusTrackedObject]   // required, or nothing tracks

guard device.activeFormat.isContinuousAutoFocusTrackingSupported else { return }
try device.lockForConfiguration()
device.isContinuousAutoFocusTrackingEnabled = true
device.continuousAutoFocusTrackingLensPositionBias = 0   // -1 nearest … 0 median depth … 1 furthest
device.focusMode = .continuousAutoFocus                 // assign LAST — this is what engages tracking
device.unlockForConfiguration()
```

Order matters twice over: assigning `focusMode` is the engage trigger, and a later bias change takes effect only if you assign `focusMode = .continuousAutoFocus` **again** after it. `isContinuousAutoFocusTrackingSubjectAcquired` (KVO) reports *whether* a subject is tracked, not which one — read the `AVMetadataFocusTrackedObject`s from the metadata output to identify it.

### Switching Cameras

```swift
// Switch between front and back during active session
func switchCamera() {
    sessionQueue.async { [weak self] in
        guard let self else { return }
        session.beginConfiguration()
        defer { session.commitConfiguration() }

        // Remove current camera input
        if let currentInput = session.inputs.first(where: { ($0 as? AVCaptureDeviceInput)?.device.hasMediaType(.video) == true }) as? AVCaptureDeviceInput {
            session.removeInput(currentInput)

            // Get opposite camera
            let newPosition: AVCaptureDevice.Position = currentInput.device.position == .back ? .front : .back
            guard let newDevice = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: newPosition),
                  let newInput = try? AVCaptureDeviceInput(device: newDevice) else { return }

            if session.canAddInput(newInput) {
                session.addInput(newInput)
            }
        }
    }
}
```

**Important**: Always switch on the session queue, within beginConfiguration/commitConfiguration.

**iPhone Duo**: `position` doesn't say which way a camera faces — see iPhone Duo Front Cameras.

### Authorization

```swift
// Check status
let status = AVCaptureDevice.authorizationStatus(for: .video)

switch status {
case .authorized: break
case .notDetermined:
    await AVCaptureDevice.requestAccess(for: .video)
case .denied, .restricted:
    break  // Show settings prompt
@unknown default: break
}
```

### Center Stage Front Camera (iPhone 17 / iPhone Air / iPhone 17 Pro)

The Center Stage front camera has a **square sensor** (any aspect ratio without rotating the phone) with a 95° field of view, exposed as the **front `.builtInUltraWideCamera`** (WWDC 2026-341). Three iOS-only API families support it, alongside the existing Center Stage controls:

#### Dynamic Aspect Ratio

Crops your chosen aspect ratio out of the square sensor without rebuilding the session or interrupting preview.

```swift
let discovery = AVCaptureDevice.DiscoverySession(
    deviceTypes: [.builtInUltraWideCamera], mediaType: .video, position: .front)
guard let camera = discovery.devices.first else { return }

// Find a format supporting the target ratio
for format in camera.formats where format.supportedDynamicAspectRatios.contains(.ratio4x3) {
    try camera.lockForConfiguration()
    camera.activeFormat = format
    camera.unlockForConfiguration()
    break
}

try camera.lockForConfiguration()
defer { camera.unlockForConfiguration() }
let syncTime = try await camera.setDynamicAspectRatio(.ratio4x3)  // returns first-buffer timestamp
```

| API | Notes |
|-----|-------|
| `AVCaptureDevice.AspectRatio` | `.ratio1x1`, `.ratio16x9`, `.ratio9x16`, `.ratio4x3`, `.ratio3x4` |
| `format.supportedDynamicAspectRatios` | Square formats only (1280–4032); the 4032 photo format supports only `.ratio3x4`/`.ratio4x3` |
| `device.dynamicAspectRatio` | KVO-observable current ratio; `nil` when active format has none |
| `device.dynamicDimensions` | KVO-observable output dimensions; `{0,0}` when unsupported |
| `device.setDynamicAspectRatio(_:)` | Requires `lockForConfiguration()`; raises `NSInvalidArgumentException` for unsupported ratios. Timestamp is on the device clock — convert via `session.synchronizationClock` before comparing with video-data-output buffers |

**Video recording**: QuickTime tracks require constant dimensions — `AVCaptureMovieFileOutput` recordings stop automatically when the ratio changes. With `AVCaptureVideoDataOutput` + `AVAssetWriter`, use the completion timestamp to end one recording and start the next.

#### Smart Framing Monitor (Auto Zoom / Auto Rotate)

Face/gaze-driven framing recommendations. Photo-capture oriented: recommendations only on the 4032 photo format.

```swift
for format in camera.formats where format.isSmartFramingSupported {
    try camera.lockForConfiguration()
    camera.activeFormat = format
    camera.unlockForConfiguration()
    break
}

guard let monitor = camera.smartFramingMonitor else { return }  // nil if unsupported
try camera.lockForConfiguration()
monitor.enabledFramings = monitor.supportedFramings  // default: empty — nothing recommended
camera.unlockForConfiguration()

// Swift 6 mode needs `@preconcurrency import AVFoundation` here: AVCaptureDevice isn't Sendable
observation = monitor.observe(\.recommendedFraming, options: [.new]) { monitor, _ in
    guard let framing = monitor.recommendedFraming else { return }
    Task {
        do {
            try camera.lockForConfiguration()
            defer { camera.unlockForConfiguration() }
            // Apple recommends ratio first, then zoom, for a smooth preview transition
            try await camera.setDynamicAspectRatio(framing.aspectRatio)
            camera.videoZoomFactor = CGFloat(framing.zoomFactor)
        } catch {
            print("Framing change failed: \(error)")
        }
    }
}

try monitor.startMonitoring()   // before or after session.startRunning()
// later: observation?.invalidate(); monitor.stopMonitoring()
```

`AVCaptureFraming` = `aspectRatio` + `zoomFactor` (Float). Set `enabledFramings` before running the session; you can change it any time while monitoring.

#### Sensor Orientation Compensation

Historically front sensors are mounted landscape-left; the Center Stage front camera is mounted **portrait**. `AVCapturePhotoOutput` compensates by default — photos are physically rotated and EXIF-updated to landscape-left, so existing rotation code keeps working. Applies to HEIC/JPEG/uncompressed processed photos only — **never Bayer RAW or ProRAW**.

```swift
photoOutput.isCameraSensorOrientationCompensationSupported  // iOS-only
// Disabling skips the rotation pass (best performance) — verify orientation stays correct
photoOutput.isCameraSensorOrientationCompensationEnabled = false
```

#### Center Stage Toggle and Stabilization

```swift
// Center Stage (system video effect, per process). VoIP-background-mode apps get it for
// free via Control Center; otherwise enable in-app:
for format in camera.formats where format.isCenterStageSupported {
    try camera.lockForConfiguration()
    camera.activeFormat = format
    camera.unlockForConfiguration()
    break
}
AVCaptureDevice.centerStageControlMode = .cooperative  // or .app — set BEFORE enabling
AVCaptureDevice.isCenterStageEnabled = true

// Real-time low-latency stabilization for video calls (off by default)
connection.preferredVideoStabilizationMode = .lowLatency

// Recording: .cinematicExtended / .cinematicExtendedEnhanced are face-aware on this camera
```

Bonus (iOS-only): `device.nominalFocalLengthIn35mmFilm` — nominal 35mm-equivalent focal length (`0` for virtual/external devices).

### iPhone Duo Front Cameras (iOS 27.1+)

From Apple's tech talk 111465. **These are iOS 27.1 APIs; the snippet below compiles against the Xcode 27.3 SDK. Gate 27.1 calls at `@available(iOS 27.1, *)`; below iOS 27.1, fall back to the virtual front camera (existing discovery API). The SDK's spelling and signature win over this file. Don't call them fictional. Don't invent parameters, types, or cases this section doesn't give.**

iPhone Duo has two front cameras, both square-sensor ultra-wides: one on the outer display and an under-display camera on the inner one. Direction replaces position as the question to ask — a `.front` camera can face away from the user, and a rear camera faces the user when the device is flipped open.

#### The virtual front camera — every iOS version

A discovery session for `.front` with the wide-angle or ultra-wide type returns the virtual front camera; there is no separate device type. It switches automatically — inner camera when the device is open, outer when closed — using "the most relevant front camera for your app". The talk doesn't say which it picks when the device is flipped open with the app on the outer display; don't assume either way. It offers only the cameras' shared capabilities: up to 1080p and 60 fps, no depth. (111465 0:57) To see which physical camera it is using, read `activePrimaryConstituent`: KVO-observable, and nil until the session runs (or for a non-virtual device).

#### The individual cameras — iOS 27.1

`.builtInOuterUltraWideCamera` (up to 4K, 120 fps) and `.builtInInnerUltraWideCamera` (1080p, 60 fps, under-display) identify the two cameras separately, each with its full capabilities — depth included. Your app then owns the switch on open and close. (111465 1:44)

#### Direction, not position — iOS 27.1

`position` can't tell two front cameras apart, and a `.front` camera can face away from the user. `AVCaptureDeviceDirectionCoordinator` (AVKit) reports which cameras face toward and away from the user relative to one view, and calls its handler when that view's display changes — as the device opens or closes, or as the app moves to the outer display while flipped open. It's main-actor; one coordinator per view, so two when you show UI on both displays. (111465 4:06) Platforms: iOS and Mac Catalyst 27.1, tvOS and visionOS 27.3 (not macOS or watchOS).

**`cannot find … in scope` for `AVCaptureDeviceDirectionCoordinator`, `AVCaptureDeviceDescriptor` or `AVCaptureDeviceDirectionMap` means a missing `import AVKit` (they live in AVKit, not AVFoundation), not a removed API.** The Xcode 27.3 SDK has all three, and the snippet below compiles against it. Don't rewrite it around `position`. For any other missing name, check for a rename before calling it dropped.

```swift
// iOS 27.1: report camera direction relative to a view; hand descriptors to your camera actor
@available(iOS 27.1, *)
@MainActor
func startDirectionTracking(
    in view: UIView,
    onChange: @escaping ([AVCaptureDeviceDescriptor], [AVCaptureDeviceDescriptor]) -> Void
) -> AVCaptureDeviceDirectionCoordinator {
    AVCaptureDeviceDirectionCoordinator(
        view: view,
        deviceTypes: [
            .builtInOuterUltraWideCamera,
            .builtInInnerUltraWideCamera,
            .builtInDualWideCamera,
        ],
        changeHandler: { map in
            onChange(map.forwardFacingDeviceDescriptors, map.backwardFacingDeviceDescriptors)
        }
    )
}
```

The handler receives an `AVCaptureDeviceDirectionMap`; `AVCaptureDeviceDescriptor` is a main-actor-safe, Sendable stand-in for an `AVCaptureDevice`, exposing `deviceType`, `localizedName`, `position`, `uniqueID`, and `mediaTypes`. Pass the descriptors to your camera actor and reconfigure the session there — don't call AVFoundation from the handler. (111465 5:38)

The coordinator calls its handler on the main actor — once soon after creation with the directions in effect, then on every change (`deviceDirections` returns an empty map until that first call); hold a strong reference for as long as the view stays onscreen. It reports only the built-in types you list — external, Continuity Camera, and Desk View cameras have no effect — and it leaves out the virtual front camera, because the system moves that one for you: list the two physical front cameras in its place. On a single-display iPhone it reports the same grouping in one call and never changes, so one code path runs everywhere.

In your actor, resolve a descriptor with `AVCaptureDevice(uniqueID:)`, reconfigure a single video input rather than connecting both cameras in a multicam session, and handle a resolution that finds no device — the camera set can change again while the call is in flight. Don't switch on every map: keep the current camera while it's still in the group the user asked for. Serialize switches in that actor and act on the latest request — an earlier switch can finish after a newer direction change, so compare the latest request with the input actually installed. Mask the preview while the new camera starts and restore it once frames arrive.

Mirroring follows direction, not `position`: the preview connection auto-mirrors any camera whose `position` is `.front`, which describes where the camera sits, not where it points. Take over only when the two disagree — a rear camera facing forward (mirror it, so people get the selfie they expect) or a front camera facing backward (present it unmirrored). Set `automaticallyAdjustsVideoMirroring = false` before assigning `isVideoMirrored`, and only when `isVideoMirroringSupported`, or AVFoundation raises an exception; leave automatic mirroring alone otherwise. Reapply after reconnecting an input — the new preview connection doesn't carry your override.

Today's APIs that still apply on Duo: `videoGravity` to fit or fill the preview on the inner display (a full-field-of-view rear-camera stream leaves room around it for controls), `setDynamicAspectRatio(_:)` for a landscape crop from the square sensor (see Dynamic Aspect Ratio above), a rotation coordinator per camera — create a new one each time you switch cameras, and on Duo the angles change as the app moves between displays — and sensor-orientation compensation: on by default for every Duo front camera, disable it once you apply the rotation coordinator's capture angle (see Sensor Orientation Compensation above).

Apple articles: "Choosing a Camera by the Direction it Faces", "Supporting Device Rotation in Your Camera App", "Registering a Camera Capture Accessory on iPhone Duo".

---

## AVCaptureDevice.RotationCoordinator

Automatically tracks device orientation and provides rotation angles.

### Setup

```swift
// Create with device and preview layer; store it (and the observation below) in a property
let coordinator = AVCaptureDevice.RotationCoordinator(
    device: captureDevice,
    previewLayer: previewLayer
)
```

### Properties

| Property | Type | Description |
|----------|------|-------------|
| `videoRotationAngleForHorizonLevelPreview` | CGFloat | Rotation for preview layer |
| `videoRotationAngleForHorizonLevelCapture` | CGFloat | Rotation for captured output |

### Observation

```swift
// KVO observation for preview updates (the coordinator delivers them on the main queue)
let observation = coordinator.observe(
    \.videoRotationAngleForHorizonLevelPreview,
    options: [.new]
) { [weak previewLayer] coordinator, _ in
    previewLayer?.connection?.videoRotationAngle = coordinator.videoRotationAngleForHorizonLevelPreview
}

// Set initial value
previewLayer.connection?.videoRotationAngle = coordinator.videoRotationAngleForHorizonLevelPreview
```

### Applying to Capture

```swift
func capturePhoto() {
    if let connection = photoOutput.connection(with: .video) {
        connection.videoRotationAngle = coordinator.videoRotationAngleForHorizonLevelCapture
    }
    photoOutput.capturePhoto(with: settings, delegate: self)
}
```

---

## AVCapturePhotoOutput

Output for capturing still photos.

### Configuration

```swift
// Configure after adding the output to a session with a camera input, before startRunning().
// The is…Supported flags depend on that configuration, and enabling an unsupported
// feature raises NSInvalidArgumentException.
session.addOutput(photoOutput)

// High resolution — isHighResolutionCaptureEnabled is deprecated.
// Set the output's max dimensions to one of the active format's supported values.
if let largest = camera.activeFormat.supportedMaxPhotoDimensions.max(by: {
    Int($0.width) * Int($0.height) < Int($1.width) * Int($1.height)
}) {
    photoOutput.maxPhotoDimensions = largest
}

// Max quality prioritization
photoOutput.maxPhotoQualityPrioritization = .quality

// Deferred processing — once enabled, capturePhoto raises unless your delegate
// implements didFinishCapturingDeferredPhotoProxy
photoOutput.isAutoDeferredPhotoDeliveryEnabled = photoOutput.isAutoDeferredPhotoDeliverySupported

// Live Photo
photoOutput.isLivePhotoCaptureEnabled = photoOutput.isLivePhotoCaptureSupported

// Depth, then Portrait Effects Matte
photoOutput.isDepthDataDeliveryEnabled = photoOutput.isDepthDataDeliverySupported
photoOutput.isPortraitEffectsMatteDeliveryEnabled = photoOutput.isPortraitEffectsMatteDeliverySupported
```

### Supported Features

```swift
// Check support before enabling
camera.activeFormat.supportedMaxPhotoDimensions  // [CMVideoDimensions] — pick one for maxPhotoDimensions
photoOutput.isLivePhotoCaptureSupported
photoOutput.isDepthDataDeliverySupported
photoOutput.isPortraitEffectsMatteDeliverySupported
photoOutput.maxPhotoQualityPrioritization  // .speed, .balanced, .quality
```

### Responsive Capture APIs

```swift
// Zero Shutter Lag - uses ring buffer for instant capture (.balanced and .quality only, not .speed)
photoOutput.isZeroShutterLagSupported
photoOutput.isZeroShutterLagEnabled  // true by default where supported

// Responsive Capture - overlapping captures
photoOutput.isResponsiveCaptureSupported
photoOutput.isResponsiveCaptureEnabled

// Fast Capture Prioritization - adapts quality for burst-like capture
// (reports supported only while isResponsiveCaptureEnabled is true)
photoOutput.isFastCapturePrioritizationSupported
photoOutput.isFastCapturePrioritizationEnabled

// Deferred Processing - proxy + background processing
photoOutput.isAutoDeferredPhotoDeliverySupported
photoOutput.isAutoDeferredPhotoDeliveryEnabled
```

On iOS 27 (iPhone 16/17), the system also routes **balanced** fast captures through deferred processing, further shrinking shot-to-shot delay during rapid capture (WWDC 2026-304).

### High-Resolution Capture (24/48 MP)

Only the `.photo` session preset supports 24/48 MP. Resolution availability by quality prioritization (WWDC 2026-304):

| Resolution | `.speed` | `.balanced` | `.quality` | Notes |
|------------|----------|-------------|------------|-------|
| 12 MP | ✓ | ✓ | ✓ | Single or fused |
| 18 MP | | | ✓ | Center Stage front camera (iPhone 17) only; multi-frame fused |
| 24 MP | | | ✓ | Multi-frame fused (12 MP HDR + 48 MP detail via Photonic Engine) |
| 48 MP | | ✓ | ✓ | Single full-sensor frame |

48 MP quad-sensor: iPhone 14 Pro+. 24 MP: iPhone 15+ (Camera-app default). 24/48 MP also on the telephoto (iPhone 16 Pro) and ultra-wide (iPhone 17) cameras. Deferred processing is what makes the multi-frame 18/24 MP resolutions practical — processing happens in the background without holding capture-session memory. 24 MP requires it: a 24 MP request is delivered at 24 MP only when `isAutoDeferredPhotoDeliveryEnabled` is `true`. Your delegate must then implement `photoOutput(_:didFinishCapturingDeferredPhotoProxy:error:)`, or `capturePhoto` raises `NSInvalidArgumentException`.

```swift
// 1. Configure the output for the largest dimensions you'll request (before commit —
//    changing maxPhotoDimensions after commit triggers a lengthy reconfiguration)
let dims = camera.activeFormat.supportedMaxPhotoDimensions  // [CMVideoDimensions]
photoOutput.maxPhotoDimensions = dims.max { Int($0.width) * Int($0.height) < Int($1.width) * Int($1.height) }!
photoOutput.maxPhotoQualityPrioritization = .quality

// 2. Pre-allocate capture resources as soon as the user enters the mode —
//    otherwise allocation happens at capture time and slows the first shot
let prepareSettings = AVCapturePhotoSettings()
prepareSettings.maxPhotoDimensions = photoOutput.maxPhotoDimensions
prepareSettings.photoQualityPrioritization = .quality
photoOutput.setPreparedPhotoSettingsArray([prepareSettings]) { prepared, error in /* ... */ }

// 3. Capture with a NEW settings object matching the prepared configuration
//    (prepared settings objects cannot be reused for capture)
let settings = AVCapturePhotoSettings()
settings.maxPhotoDimensions = photoOutput.maxPhotoDimensions  // request, not guarantee
settings.photoQualityPrioritization = .quality
photoOutput.capturePhoto(with: settings, delegate: self)

// Actual dimensions + expected processing time arrive in the delegate's
// AVCaptureResolvedPhotoSettings (photoProcessingTimeRange)
```

---

## AVCapturePhotoOutputReadinessCoordinator

Provides synchronous shutter button state updates.

### Setup

```swift
let coordinator = AVCapturePhotoOutputReadinessCoordinator(photoOutput: photoOutput)
coordinator.delegate = self
```

### Tracking Captures

```swift
// Call BEFORE capturePhoto()
coordinator.startTrackingCaptureRequest(using: settings)
photoOutput.capturePhoto(with: settings, delegate: self)
```

### Delegate

```swift
func readinessCoordinator(_ coordinator: AVCapturePhotoOutputReadinessCoordinator,
                          captureReadinessDidChange captureReadiness: AVCapturePhotoOutput.CaptureReadiness) {
    switch captureReadiness {
    case .ready:                         break  // Can capture immediately
    case .notReadyMomentarily:           break  // Brief delay, prevent double-tap
    case .notReadyWaitingForCapture:     break  // Flash firing, sensor reading
    case .notReadyWaitingForProcessing:  break  // Processing previous photo
    case .sessionNotRunning:             break  // Session stopped
    @unknown default: break
    }
}
```

---

## AVCapturePhotoSettings

Configuration for a single photo capture.

### Basic Settings

```swift
// Standard JPEG
var settings = AVCapturePhotoSettings()

// HEIF format
settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.hevc])

// Bayer RAW — ask the output for the format; it varies by camera
if let bayer = photoOutput.availableRawPhotoPixelFormatTypes.first(where: {
    AVCapturePhotoOutput.isBayerRAWPixelFormat($0)
}) {
    settings = AVCapturePhotoSettings(rawPixelFormatType: bayer)

    // RAW + JPEG
    settings = AVCapturePhotoSettings(
        rawPixelFormatType: bayer,
        processedFormat: [AVVideoCodecKey: AVVideoCodecType.jpeg]
    )
    settings.photoQualityPrioritization = .speed  // Bayer RAW requires .speed; the default is .balanced
}
```

Bayer RAW also requires a `videoZoomFactor` of 1.0. `capturePhoto(with:delegate:)` raises `NSInvalidArgumentException` when a RAW rule is broken. ProRAW has different rules (see Apple ProRAW and HDR below).

### Quality Prioritization

| Value | Speed | Quality | Use Case |
|-------|-------|---------|----------|
| `.speed` | Fastest | Lower | Social sharing, rapid capture |
| `.balanced` | Medium | Good | General photography |
| `.quality` | Slowest | Best | Professional, documents |

```swift
settings.photoQualityPrioritization = .speed
```

### Flash

```swift
settings.flashMode = .auto  // .off, .on, .auto
```

### Apple ProRAW and HDR

```swift
// Check ProRAW support
if photoOutput.isAppleProRAWSupported {
    photoOutput.isAppleProRAWEnabled = true

    // Capture ProRAW — the output reports its own raw formats; Apple ProRAW is one of them
    if let rawType = photoOutput.availableRawPhotoPixelFormatTypes.first(where: {
        AVCapturePhotoOutput.isAppleProRAWPixelFormat($0)
    }) {
        let rawSettings = AVCapturePhotoSettings(
            rawPixelFormatType: rawType,
            processedFormat: [AVVideoCodecKey: AVVideoCodecType.hevc]
        )
        _ = rawSettings
    }
}

// HDR configuration
settings.photoQualityPrioritization = .balanced  // HDR is automatic with .balanced or .quality — no separate toggle needed
```

**Note**: ProRAW requires iPhone 12 Pro or a later Pro model. HDR is automatic with quality prioritization — Apple's Deep Fusion and Smart HDR are controlled by the system based on the quality setting.

### Resolution

```swift
// Per-shot max dimensions — isHighResolutionPhotoEnabled is deprecated.
// Must match one of camera.activeFormat.supportedMaxPhotoDimensions, and be no
// larger than photoOutput.maxPhotoDimensions.
settings.maxPhotoDimensions = CMVideoDimensions(width: 4032, height: 3024)
```

**Note**: `isHighResolutionPhotoEnabled` is deprecated since iOS 16 — use `maxPhotoDimensions` only.

### Preview/Thumbnail

```swift
// Preview for immediate display — the type must come from the settings' own list,
// which is sorted with the cheapest conversion first
if let previewType = settings.availablePreviewPhotoPixelFormatTypes.first {
    settings.previewPhotoFormat = [kCVPixelBufferPixelFormatTypeKey as String: previewType]
}

// Thumbnail
settings.embeddedThumbnailPhotoFormat = [
    AVVideoCodecKey: AVVideoCodecType.jpeg,
    AVVideoWidthKey: 160,
    AVVideoHeightKey: 120
]
```

### Important Notes

```swift
// Settings cannot be reused
// Each capture needs a NEW settings instance
let settings1 = AVCapturePhotoSettings()  // Use once
let settings2 = AVCapturePhotoSettings()  // Use for second capture

// Copy settings for similar captures
let settings3 = AVCapturePhotoSettings(from: settings1)
```

---

## AVCapturePhotoCaptureDelegate

Delegate for photo capture events.

```swift
extension CameraManager: AVCapturePhotoCaptureDelegate {

    // Photo capture will begin
    func photoOutput(_ output: AVCapturePhotoOutput,
                     willBeginCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings) {
        // Show shutter animation
    }

    // Photo capture finished
    func photoOutput(_ output: AVCapturePhotoOutput,
                     didFinishProcessingPhoto photo: AVCapturePhoto,
                     error: Error?) {
        guard error == nil else {
            print("Capture error: \(error!)")
            return
        }

        // Get JPEG data
        if let data = photo.fileDataRepresentation() {
            savePhoto(data)
        }

        // Or get raw pixel buffer
        if let pixelBuffer = photo.pixelBuffer {
            processBuffer(pixelBuffer)
        }
    }

    // Deferred processing proxy — called INSTEAD of didFinishProcessingPhoto for deferred captures.
    // It is not the final photo: save it to the library, which finishes the processing.
    func photoOutput(_ output: AVCapturePhotoOutput,
                     didFinishCapturingDeferredPhotoProxy deferredPhotoProxy: AVCaptureDeferredPhotoProxy?,
                     error: Error?) {
        guard error == nil, let deferredPhotoProxy,
              let data = deferredPhotoProxy.fileDataRepresentation() else { return }
        PHPhotoLibrary.shared().performChanges {   // import Photos
            PHAssetCreationRequest.forAsset().addResource(with: .photoProxy, data: data, options: nil)
        } completionHandler: { _, error in
            if let error { print("Proxy save failed: \(error)") }
        }
    }
}
```

---

## AVCaptureMovieFileOutput

Output for recording video to file.

### Setup

```swift
let movieOutput = AVCaptureMovieFileOutput()

if session.canAddOutput(movieOutput) {
    session.addOutput(movieOutput)
}

// Add audio input
if let microphone = AVCaptureDevice.default(for: .audio),
   let audioInput = try? AVCaptureDeviceInput(device: microphone),
   session.canAddInput(audioInput) {
    session.addInput(audioInput)
}
```

### Recording

```swift
// Start recording
let outputURL = FileManager.default.temporaryDirectory
    .appendingPathComponent(UUID().uuidString)
    .appendingPathExtension("mov")

// Apply rotation
if let connection = movieOutput.connection(with: .video) {
    connection.videoRotationAngle = rotationCoordinator.videoRotationAngleForHorizonLevelCapture
}

movieOutput.startRecording(to: outputURL, recordingDelegate: self)

// Stop recording
movieOutput.stopRecording()

// Check state
movieOutput.isRecording
movieOutput.recordedDuration
movieOutput.recordedFileSize
```

### Delegate

```swift
extension CameraManager: AVCaptureFileOutputRecordingDelegate {

    func fileOutput(_ output: AVCaptureFileOutput,
                    didStartRecordingTo fileURL: URL,
                    from connections: [AVCaptureConnection]) {
        // Recording started
    }

    func fileOutput(_ output: AVCaptureFileOutput,
                    didFinishRecordingTo outputFileURL: URL,
                    from connections: [AVCaptureConnection],
                    error: Error?) {
        if let error = error {
            print("Recording failed: \(error)")
            return
        }

        // Video saved to outputFileURL
        saveToPhotoLibrary(outputFileURL)
    }
}
```

### Low-Light Video Noise Reduction `OS27`

Lives on `AVCaptureConnection`, not the session. macOS / iOS / Mac Catalyst / tvOS / visionOS 27, not watchOS.

| API | Notes |
|-----|-------|
| `AVCaptureDevice.Format.isLowLightVideoNoiseReductionSupported` | Format-level capability |
| `AVCaptureConnection.isLowLightVideoNoiseReductionSupported` | KVO. Reflects the *active* configuration — flips as active format, video stabilization mode, auto video frame rate, or max frame rate change |
| `automaticallyEnablesLowLightVideoNoiseReduction` | Defaults to `true` on movie file output connections. Buys quality with power |
| `isLowLightVideoNoiseReductionEnabled` | Settable only after the automatic flag is `false`, and only when supported — either violation throws `NSInvalidArgumentException` |

### Cinematic Video Metadata `OS27`

Records a metadata track alongside video so the Cinematic framework can apply cinematic (rack-focus) editing after capture. macOS / iOS / Mac Catalyst / tvOS 27, not visionOS or watchOS.

| API | Notes |
|-----|-------|
| `AVCaptureDevice.Format.isCinematicVideoMetadataCaptureSupported` | Format-level capability |
| `AVCaptureMovieFileOutput.isCinematicVideoMetadataCaptureSupported` | Also requires a 16:9 or 9:16 (or unset) dynamic aspect ratio and spatial video capture off; changes as you switch camera, format, or features |
| `automaticallyAdjustsCinematicVideoMetadataCaptureEnabled` | Default `true` — the framework decides, and capture is **not guaranteed** even when supported. Set `false` to control it yourself |
| `isCinematicVideoMetadataCaptureEnabled` | Settable only when the automatic flag is `false` and capture is supported — either violation throws `NSInvalidArgumentException` |
| `AVMetadataObject.ObjectType.cinematicVideoMetadata` | For an `AVCaptureMetadataOutput` pipeline — delivers `AVMetadataCinematicVideoMetadataObject` (opaque payload in `timedMetadataGroup`) |

**Editing what you captured** — `import Cinematic`, macOS / iOS 27 (capability and status checks are also tvOS):

```swift
switch await CNAssetInfo.cinematicCapability(for: asset) {   // replaces deprecated isCinematic(asset:)
case .renderable:
    break                                              // ready for CNRenderingSession
case .needsPreprocessing:
    if CNAssetInfo.resourceStatus() == .needsDownloading {
        try await CNAssetInfo.downloadResources()      // device-wide, cached, honors Task cancellation
    }
    let info = try await CNAssetInfo(asset: asset)
    let config = CNAssetPreprocessConfiguration(destinationAssetURL: destinationURL)
    config.referenceSourceAssetTracks = false          // default: copy tracks — portable, ~2x storage
    _ = try await info.preprocessAsset(configuration: config)   // generates the disparity track
case .none:
    break                                              // no cinematic metadata track present
@unknown default:
    break
}
```

`CNResourceStatus` also reports `.unsupportedDevice` and `.unsupportedAsset`; a failed download surfaces as `CNCinematicError.Code.downloadFailed`. Axiom does not otherwise cover Cinematic editing (`CNRenderingSession` and the detection/script APIs); note 27 deprecates that class's `CVPixelBuffer` `encodeRender` overloads in favor of `CVReadOnlyPixelBuffer` ones.

### Pro Video Storage `OS27`

Pre-allocated, system-wide storage for high-data-rate captures (e.g. ProRes) giving deterministic file-write performance — normal file I/O is non-deterministic under load (WWDC 2026-303). User controls capacity in Camera settings. Not on visionOS/watchOS.

| API | Notes |
|-----|-------|
| `AVProVideoStorage.isSupported` | Class property — device + OS support |
| `AVProVideoStorage.shared` | Nullable singleton |
| `initialCapacity` / `remainingCapacity` | Bytes; `0` = unconfigured, `-1` = read failure. `initialCapacity` = user-allocated size; `remainingCapacity` decreases while recording |
| `busyReasons` | KVO-observable `Set<AVProVideoStorage.BusyReason>` (`.adjustingCapacity`, `.replenishing`, `.capturing`); non-empty while resizing/file ops are in flight — starting a video capture while it is non-empty fails with an error |
| `openSettings()` | Jump to the Settings allocation UI |
| `AVCaptureMovieFileOutput.isProVideoStorageSupported` / `usesProVideoStorage` | Setting the flag while unsupported raises an exception. Recording writes to pre-allocated storage, then moves to your URL when capture finishes |
| `AVAssetWriter.isProVideoStorageSupported` / `usesProVideoStorage` | Same pair for `AVCaptureVideoDataOutput`-based recording |
| `AVError` `.notEnoughSpaceForProVideoStorageReplenishment` (-11897) | The pool could not be refilled — macOS / iOS / tvOS 27, not visionOS or watchOS |

Guided adoption flow: camera-capture.md Pattern 9.

---

## Other 27-Cycle Capture Additions `OS27`

| API | What it is |
|-----|------------|
| `AVCaptureBroadcastVideoOutput` | Broadcast-quality video + ancillary data over the DisplayPort hardware interface (USB-C DP Alt Mode). Delegate reports dropped frames; `maxBufferedFrameCount` (default 0 = drop late frames) vs class `maxSupportedBufferedFrameCount`; `resetFrameBuffer()`; `droppedFrameReplacementPolicy` `.repeatPreviousFrame` (default) / `.blackFrame`; `videoSettings` reports the negotiated SMPTE ST 377 (MXF) format. Verify the format supports it via `AVCaptureDevice.Format.unsupportedCaptureOutputClasses` before adding. Not visionOS/watchOS |
| `AVExternalStorageDevice.reasonsNotRecommendedForCaptureUse` | Typed reasons (`.encrypted`, `.unsupportedFileSystem`, `.slowWritingSpeed`, `.unknownWritingSpeed`) replacing the deprecated boolean `isNotRecommendedForCaptureUse` |
| External-sync `AVError` cases (iOS only) | `.followExternalSyncFailed` (-11894), `.externalSyncDeviceFrequencyHigherThanSpecified` (-11895), `.externalSyncDeviceFrequencyLowerThanSpecified` (-11896) for the `AVExternalSyncDevice` frame-sync feature |
| `AVCaptureBroadcastVideoOutput.ancillaryDataEncoder` | Vends an `AVCaptureAncillaryDataEncoder` (macOS / iOS / Mac Catalyst / tvOS 27) that sends per-frame lens, camera, and user-defined acquisition data with the broadcast video. `isEnabled` toggles encoding; `setRDD18AncillaryData(_:forTag:)` / `setRDD18AncillaryDataString(_:forTag:)` (SMPTE RDD 18 tags 0xE011–0xFFFF) and `setUserInstanceUID(_:forUserUDAMVersion:)` write the user portion; `currentUserDefinedAncillaryData` reads it back keyed by `AVCaptureAncillaryDataUserKey` (`.rdd18InstanceUID`, `.rdd18UDAMSetVersion`, `.rdd18UserItems`); `userDefinedAncillaryDataSizeRemaining` is the remaining byte budget |
| `AVCaptureDevice.setPrimaryConstituentDeviceSwitchingBehaviorLockedWith(_:)` | Pins a virtual camera to one constituent device (macOS / iOS / Mac Catalyst / tvOS 27). Gate on `isPrimaryConstituentDeviceSwitchingBehaviorLockedWithDeviceSupported` — calling it unsupported throws `NSInvalidArgumentException` — and hold `lockForConfiguration()`. A `videoZoomFactor` outside the locked device's range is clamped to the nearest supported value |

---

## AVCaptureVideoPreviewLayer

Layer for displaying camera preview.

### Setup

```swift
let previewLayer = AVCaptureVideoPreviewLayer(session: session)
previewLayer.videoGravity = .resizeAspectFill
previewLayer.frame = view.bounds
view.layer.addSublayer(previewLayer)
```

### Video Gravity

| Value | Behavior |
|-------|----------|
| `.resizeAspect` | Fit entire image, may letterbox |
| `.resizeAspectFill` | Fill layer, may crop edges |
| `.resize` | Stretch to fill (distorts) |

### SwiftUI Integration

```swift
struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ uiView: PreviewView, context: Context) {}

    class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }
}
```

---

## Common Code Patterns

### Complete Camera Manager

```swift
import AVFoundation

@MainActor
class CameraManager: NSObject, ObservableObject {
    nonisolated(unsafe) let session = AVCaptureSession()
    nonisolated(unsafe) let photoOutput = AVCapturePhotoOutput()
    private let sessionQueue = DispatchQueue(label: "camera.session")
    private var rotationCoordinator: AVCaptureDevice.RotationCoordinator?
    private var rotationObservation: NSKeyValueObservation?
    private weak var previewLayer: AVCaptureVideoPreviewLayer?

    @Published var isSessionRunning = false

    func setup() async -> Bool {
        guard await AVCaptureDevice.requestAccess(for: .video) else { return false }

        return await withCheckedContinuation { continuation in
            sessionQueue.async { [self] in
                session.beginConfiguration()
                defer { session.commitConfiguration() }

                session.sessionPreset = .photo

                guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
                      let input = try? AVCaptureDeviceInput(device: camera),
                      session.canAddInput(input) else {
                    continuation.resume(returning: false)
                    return
                }
                session.addInput(input)

                guard session.canAddOutput(photoOutput) else {
                    continuation.resume(returning: false)
                    return
                }
                session.addOutput(photoOutput)
                photoOutput.maxPhotoQualityPrioritization = .quality

                continuation.resume(returning: true)
            }
        }
    }

    func start() {
        sessionQueue.async { [self] in
            session.startRunning()
            DispatchQueue.main.async {
                self.isSessionRunning = self.session.isRunning
            }
        }
    }

    func stop() {
        sessionQueue.async { [self] in
            session.stopRunning()
            DispatchQueue.main.async {
                self.isSessionRunning = false
            }
        }
    }

    // Call once setup() has returned true and the preview layer is onscreen
    func trackRotation(for previewLayer: AVCaptureVideoPreviewLayer) {
        guard let device = (session.inputs.first as? AVCaptureDeviceInput)?.device else { return }
        self.previewLayer = previewLayer
        let coordinator = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: previewLayer)
        rotationObservation = coordinator.observe(
            \.videoRotationAngleForHorizonLevelPreview, options: [.initial, .new]
        ) { [weak self] coordinator, _ in
            let angle = coordinator.videoRotationAngleForHorizonLevelPreview
            Task { @MainActor in self?.previewLayer?.connection?.videoRotationAngle = angle }
        }
        rotationCoordinator = coordinator
    }

    func capturePhoto() {
        let settings = AVCapturePhotoSettings()
        settings.photoQualityPrioritization = .balanced

        if let connection = photoOutput.connection(with: .video),
           let angle = rotationCoordinator?.videoRotationAngleForHorizonLevelCapture {
            connection.videoRotationAngle = angle
        }

        photoOutput.capturePhoto(with: settings, delegate: self)
    }
}

extension CameraManager: AVCapturePhotoCaptureDelegate {
    nonisolated func photoOutput(_ output: AVCapturePhotoOutput,
                                  didFinishProcessingPhoto photo: AVCapturePhoto,
                                  error: Error?) {
        guard error == nil, let data = photo.fileDataRepresentation() else { return }
        print("Captured \(data.count) bytes")  // save or display the photo here
    }
}
```

---

## Resources

**WWDC**: 2023-10105, 2026-303, 2026-304, 2026-341

**Tech Talks**: 111465

**Docs**: /avfoundation/avcapturesession, /avfoundation/avcapturedevice, /avfoundation/avcapturephotosettings, /avfoundation/avcapturedevice/rotationcoordinator, /avfoundation/avprovideostorage, /avfoundation/avcapturesmartframingmonitor, /avkit/choosing-a-camera-by-the-direction-it-faces, /avfoundation/registering-a-camera-capture-accessory-on-iphone-duo, /avfoundation/supporting-device-rotation-in-your-camera-app

**Skills**: skills/camera-capture.md, skills/camera-capture-diag.md, skills/avfoundation-video-ref.md (typed buffer attachments, `OS27`)
