
# Camera Capture with AVFoundation

Guides you through implementing camera capture: session setup, photo capture, video recording, responsive capture UX, rotation handling, and session lifecycle management.

## When to Use This Skill

Use when you need to:
- ☑ Build a custom camera UI (not system picker)
- ☑ Capture photos with quality/speed tradeoffs
- ☑ Record video with audio
- ☑ Handle device rotation correctly (RotationCoordinator)
- ☑ Make capture feel responsive (zero-shutter-lag)
- ☑ Make camera launch fast — preview up sooner (deferred start)
- ☑ Handle session interruptions (phone calls, multitasking)
- ☑ Switch between front/back cameras
- ☑ Switch cameras on iPhone Duo by direction, not position (two front cameras)
- ☑ Configure capture quality and resolution (incl. 24/48 MP — see camera-capture-ref)
- ☑ Support the Center Stage front camera (iPhone 17 — see camera-capture-ref)
- ☑ Record high-data-rate video (ProRes) without dropped frames (Pro Video Storage `OS27`)

## Example Prompts

"How do I set up a camera preview in SwiftUI?"
"My camera freezes when I get a phone call"
"The photo preview is rotated wrong on front camera"
"How do I make photo capture feel instant?"
"Should I use deferred processing?"
"My camera takes too long to capture"
"My camera app launches slowly — the preview takes forever to appear"
"How do I capture 48 megapixel photos?"
"How do I support the Center Stage front camera?"
"My ProRes recording drops frames"
"How do I switch between front and back cameras?"
"How do I choose the right camera on iPhone Duo?"
"How do I record video with audio?"

## Red Flags

Signs you're making this harder than it needs to be:

- ❌ Calling `startRunning()` on main thread (blocks UI until the session has started)
- ❌ Initializing every output before the first preview frame (slow launch — defer the outputs preview doesn't need)
- ❌ Creating non-critical UI (mode pickers, image wells) before preview renders
- ❌ Using deprecated `videoOrientation` instead of RotationCoordinator
- ❌ Not observing session interruptions (app freezes on phone call)
- ❌ Creating new AVCaptureSession for each capture (expensive)
- ❌ Using `.photo` preset for video (wrong format)
- ❌ Requesting `photoQualityPrioritization = .quality` when the use case doesn't need it (slow captures)
- ❌ Not handling the `.denied` and `.restricted` authorization states
- ❌ Modifying session without `beginConfiguration()`/`commitConfiguration()`
- ❌ Assigning a 27-cycle capture property while its `automatically…` flag is still `true` (raises an ObjC exception — see Anti-Pattern 5)
- ❌ Using UIImagePickerController for custom camera UI (limited control)

## Mandatory First Steps

Before implementing any camera feature:

### 1. Choose Your Capture Mode

```
What do you need?

┌─ Just let user pick a photo?
│  └─ Don't use AVFoundation - use PHPicker or PhotosPicker
│     See: skills/photo-library.md
│
├─ Simple photo/video capture with system UI?
│  └─ UIImagePickerController (but limited customization)
│
├─ Custom camera UI with photo capture?
│  └─ AVCaptureSession + AVCapturePhotoOutput
│     → Continue with this skill
│
├─ Custom camera UI with video recording?
│  └─ AVCaptureSession + AVCaptureMovieFileOutput
│     → Continue with this skill
│
└─ Both photo and video in same session?
   └─ AVCaptureSession + both outputs
      → Continue with this skill
```

### 2. Request Camera Permission

```swift
import AVFoundation

func requestCameraAccess() async -> Bool {
    let status = AVCaptureDevice.authorizationStatus(for: .video)

    switch status {
    case .authorized:
        return true
    case .notDetermined:
        return await AVCaptureDevice.requestAccess(for: .video)
    case .denied, .restricted:
        // Show settings prompt
        return false
    @unknown default:
        return false
    }
}
```

**Info.plist required**:
```xml
<key>NSCameraUsageDescription</key>
<string>Take photos and videos</string>
```

For audio (video recording):
```xml
<key>NSMicrophoneUsageDescription</key>
<string>Record audio with video</string>
```

### 3. Understand Session Architecture

```
AVCaptureSession
    ├─ Inputs
    │   ├─ AVCaptureDeviceInput (camera)
    │   └─ AVCaptureDeviceInput (microphone, for video)
    │
    ├─ Outputs
    │   ├─ AVCapturePhotoOutput (photos)
    │   ├─ AVCaptureMovieFileOutput (video files)
    │   └─ AVCaptureVideoDataOutput (raw frames)
    │
    └─ Connections (automatic between compatible input/output)
```

**Key rule**: All session configuration happens on a **dedicated serial queue**, never main thread.

## Core Patterns

### Pattern 1: Basic Session Setup

**Use case**: Set up camera preview with photo capture capability.

```swift
import AVFoundation
import Combine

class CameraManager: NSObject, ObservableObject {  // ObservableObject so Pattern 2 can own it with @StateObject
    let session = AVCaptureSession()
    let photoOutput = AVCapturePhotoOutput()

    // CRITICAL: Dedicated serial queue for session work
    private let sessionQueue = DispatchQueue(label: "camera.session")

    func setupSession() {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            session.beginConfiguration()
            defer { session.commitConfiguration() }

            // 1. Set session preset
            session.sessionPreset = .photo

            // 2. Add camera input
            guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera,
                                                        for: .video,
                                                        position: .back),
                  let input = try? AVCaptureDeviceInput(device: camera),
                  session.canAddInput(input) else {
                return
            }
            session.addInput(input)

            // 3. Add photo output
            guard session.canAddOutput(photoOutput) else { return }
            session.addOutput(photoOutput)

            // 4. Configure photo output
            if let largest = camera.activeFormat.supportedMaxPhotoDimensions.max(by: {
                Int($0.width) * Int($0.height) < Int($1.width) * Int($1.height)
            }) {
                photoOutput.maxPhotoDimensions = largest
            }
            // Note: .quality is a ceiling, and a shot's photoQualityPrioritization may not exceed
            // it. Raising it turns on OIS when the active format's isHighPhotoQualitySupported is
            // true, and it can rebuild a running session, so keep this line only if your capture
            // settings will actually request .quality.
            photoOutput.maxPhotoQualityPrioritization = .quality
        }
    }

    func startSession() {
        sessionQueue.async { [self] in
            if !session.isRunning {
                session.startRunning()  // Blocking call - never on main thread!
            }
        }
    }

    func stopSession() {
        sessionQueue.async { [self] in
            if session.isRunning {
                session.stopRunning()
            }
        }
    }
}
```

**Cost**: 30 min implementation

### Pattern 2: SwiftUI Camera Preview

**Use case**: Display camera preview in SwiftUI view.

```swift
import SwiftUI
import AVFoundation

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

// Usage in SwiftUI
struct CameraView: View {
    @StateObject private var camera = CameraManager()

    var body: some View {
        CameraPreview(session: camera.session)
            .ignoresSafeArea()
            .onAppear { camera.startSession() }
            .onDisappear { camera.stopSession() }
    }
}
```

**Cost**: 20 min implementation

### Pattern 3: Rotation Handling with RotationCoordinator

**Use case**: Keep preview and captured photos correctly oriented regardless of device rotation.

**Why RotationCoordinator**: Deprecated `videoOrientation` requires manual observation of device orientation. RotationCoordinator automatically tracks gravity and provides angles.

```swift
import AVFoundation

class CameraManager {
    private var rotationCoordinator: AVCaptureDevice.RotationCoordinator?
    private var rotationObservation: NSKeyValueObservation?

    func setupRotationCoordinator(device: AVCaptureDevice, previewLayer: AVCaptureVideoPreviewLayer) {
        // Create coordinator with device and preview layer
        rotationCoordinator = AVCaptureDevice.RotationCoordinator(
            device: device,
            previewLayer: previewLayer
        )

        // Observe preview rotation changes
        rotationObservation = rotationCoordinator?.observe(
            \.videoRotationAngleForHorizonLevelPreview,
            options: [.new]
        ) { [weak previewLayer] coordinator, _ in
            // The coordinator delivers these updates on the main queue
            previewLayer?.connection?.videoRotationAngle = coordinator.videoRotationAngleForHorizonLevelPreview
        }

        // Set initial rotation
        previewLayer.connection?.videoRotationAngle = rotationCoordinator!.videoRotationAngleForHorizonLevelPreview
    }

    func captureRotationAngle() -> CGFloat {
        // Use this angle when capturing photos
        rotationCoordinator?.videoRotationAngleForHorizonLevelCapture ?? 0
    }
}
```

**When capturing**:
```swift
func capturePhoto() {
    let settings = AVCapturePhotoSettings()

    // Apply rotation angle from coordinator
    if let connection = photoOutput.connection(with: .video) {
        connection.videoRotationAngle = captureRotationAngle()
    }

    photoOutput.capturePhoto(with: settings, delegate: self)
}
```

**iPhone Duo**: The rotation coordinator updates when your app moves between displays — keep applying its angles on every change. Once you apply the capture angle, disable sensor-orientation compensation for performance; every Duo front camera enables it by default: `photoOutput.isCameraSensorOrientationCompensationEnabled = false` (skills/camera-capture-ref.md, Sensor Orientation Compensation).

**Cost**: 45 min implementation, prevents 2+ hours debugging rotation issues

### Pattern 4: Responsive Capture Pipeline

**Use case**: Make photo capture feel instant with zero-shutter-lag, overlapping captures, and responsive button states.

**Four complementary APIs** that work together for maximum responsiveness:

#### 4a. Zero Shutter Lag

Uses a ring buffer of recent frames to "time travel" back to the exact moment you tapped the shutter. Enabled by default.

```swift
// Check if supported for current format
if photoOutput.isZeroShutterLagSupported {
    // Enabled by default
    // Opt out if causing issues:
    // photoOutput.isZeroShutterLagEnabled = false
}
```

**Why it matters**: Without ZSL, there's a delay between tap and frame capture. For action shots, the moment is already over.

**Requirements**: a preset or format whose `isHighestPhotoQualitySupported` is `true`, such as `.photo`; check `isZeroShutterLagSupported` once the output is connected to the session. Applies to `.balanced` and `.quality` captures, not `.speed`. Does NOT apply to flash captures, manual exposure, bracketed captures, or constituent photo delivery.

#### 4b. Responsive Capture (Overlapping Captures)

Allows a new capture to start while the previous one is still processing:

```swift
// Check support first
if photoOutput.isZeroShutterLagSupported {
    photoOutput.isZeroShutterLagEnabled = true  // Required for responsive capture

    if photoOutput.isResponsiveCaptureSupported {
        photoOutput.isResponsiveCaptureEnabled = true
    }
}
```

**Tradeoff**: Increases peak memory usage. If your app is memory-constrained, consider leaving disabled.

**Requirements**: A12 Bionic (iPhone XS) and newer.

#### 4c. Fast Capture Prioritization

Automatically adapts quality when taking multiple photos rapidly (like burst mode). Turn on responsive capture (4b) first: this reports supported only while `isResponsiveCaptureEnabled` is `true`.

```swift
if photoOutput.isFastCapturePrioritizationSupported {
    photoOutput.isFastCapturePrioritizationEnabled = true
    // When enabled, rapid captures use "balanced" quality instead of "quality"
    // to maintain consistent shot-to-shot time
}
```

**When to enable**: User-facing toggle ("Prioritize Faster Shooting" in Camera.app). Off by default because it reduces quality.

#### 4d. Readiness Coordinator (Button State Management)

**Critical for UX**: Provides synchronous updates for shutter button state without async lag.

```swift
class CameraManager: NSObject, AVCapturePhotoCaptureDelegate {
    private var readinessCoordinator: AVCapturePhotoOutputReadinessCoordinator!

    func setupReadinessCoordinator() {
        readinessCoordinator = AVCapturePhotoOutputReadinessCoordinator(photoOutput: photoOutput)
        readinessCoordinator.delegate = self
    }

    func capturePhoto() {
        let settings = AVCapturePhotoSettings()
        settings.photoQualityPrioritization = .balanced

        // Tell coordinator to track this capture BEFORE calling capturePhoto
        readinessCoordinator.startTrackingCaptureRequest(using: settings)

        photoOutput.capturePhoto(with: settings, delegate: self)
    }
}

extension CameraManager: AVCapturePhotoOutputReadinessCoordinatorDelegate {
    func readinessCoordinator(_ coordinator: AVCapturePhotoOutputReadinessCoordinator,
                              captureReadinessDidChange captureReadiness: AVCapturePhotoOutput.CaptureReadiness) {
        // Already on the main queue, and synchronous when tracking starts there.
        // Don't dispatch again: that lets a second tap through before the button disables.
        shutterButton.isEnabled = (captureReadiness == .ready)
        shutterButton.alpha = 1.0
        hideProcessingIndicator()

        switch captureReadiness {
        case .notReadyWaitingForCapture:
            shutterButton.alpha = 0.5        // Flash is firing - dim button
        case .notReadyWaitingForProcessing:
            showProcessingIndicator()        // Processing previous photo - show spinner
        case .ready, .notReadyMomentarily, .sessionNotRunning:
            break                            // Momentary: disabled above, no visual change needed
        @unknown default:
            break
        }
    }
}
```

**Why use Readiness Coordinator**: Without it, you'd need to track capture state manually and users might spam the shutter button during processing.

#### Quality Prioritization (Baseline)

Still useful even without the new APIs:

```swift
func capturePhoto() {
    let settings = AVCapturePhotoSettings()

    // Speed vs Quality tradeoff
    // .speed     - Fastest capture, lower quality
    // .balanced  - Good default
    // .quality   - Best quality, may have delay
    settings.photoQualityPrioritization = .speed

    // For specific use cases:
    // - Social sharing: .speed (users expect instant)
    // - Document scanning: .quality (accuracy matters)
    // - General photography: .balanced

    photoOutput.capturePhoto(with: settings, delegate: self)
}
```

**Deferred Processing**:

For maximum responsiveness, capture returns immediately with proxy image, full Deep Fusion processing happens in background:

```swift
// Check support and enable deferred processing
if photoOutput.isAutoDeferredPhotoDeliverySupported {
    photoOutput.isAutoDeferredPhotoDeliveryEnabled = true
}
```

**Delegate callbacks with deferred processing**:

```swift
// Called for regular, immediate photos — a deferred capture delivers the proxy to
// didFinishCapturingDeferredPhotoProxy *instead of* this method
func photoOutput(_ output: AVCapturePhotoOutput,
                 didFinishProcessingPhoto photo: AVCapturePhoto,
                 error: Error?) {
    guard error == nil else { return }

    // Non-deferred photo - save directly
    if !photo.isRawPhoto, let data = photo.fileDataRepresentation() {
        savePhotoToLibrary(data)
    }
}

// Called ONLY for deferred proxies - save to PhotoKit for later processing
func photoOutput(_ output: AVCapturePhotoOutput,
                 didFinishCapturingDeferredPhotoProxy deferredPhotoProxy: AVCaptureDeferredPhotoProxy?,
                 error: Error?) {
    guard error == nil, let deferredPhotoProxy else { return }

    // CRITICAL: Save proxy to library ASAP before app is backgrounded
    // App may be force-quit if memory pressure is high during backgrounding
    guard let proxyData = deferredPhotoProxy.fileDataRepresentation() else { return }

    Task {
        do {
            try await PHPhotoLibrary.shared().performChanges {
                let request = PHAssetCreationRequest.forAsset()
                // Use .photoProxy resource type - triggers deferred processing in Photos
                request.addResource(with: .photoProxy, data: proxyData, options: nil)
            }
        } catch {
            // The photo exists only as proxyData until this succeeds - tell the user or retry
            print("Proxy save failed: \(error)")
        }
    }
}
```

**When final processing happens**:
- On-demand when image is requested from PhotoKit
- Or in the background when the system decides conditions are good, such as the device being idle

**Fetching images with deferred processing awareness**:

```swift
// Request with secondary degraded image for smoother UX
let options = PHImageRequestOptions()
options.allowSecondaryDegradedImage = true

PHImageManager.default().requestImage(
    for: asset,
    targetSize: targetSize,
    contentMode: .aspectFill,
    options: options
) { image, info in
    let isDegraded = info?[PHImageResultIsDegradedKey] as? Bool ?? false

    if isDegraded {
        // First: Low quality (immediate)
        // Second: Medium quality (new - while processing)
        // Third callback will be final quality
        self.showTemporaryImage(image)
    } else {
        // Final quality - processing complete
        self.showFinalImage(image)
    }
}
```

**Requirements**: iPhone 11 Pro and newer. The system decides per capture and sends a finished photo when a proxy wouldn't help, for example `.quality` flash captures, so implement both delegate methods.

**Important considerations**:
- Can't apply pixel buffer customizations (filters, metadata changes) to deferred photos
- Use PhotoKit adjustments after processing for edits
- Get proxy into library ASAP - limited time when backgrounded

**Cost**: 1 hour implementation, prevents "camera feels slow" complaints

### Pattern 5: Session Interruption Handling

**Use case**: Handle phone calls, multitasking, system camera usage.

```swift
class CameraManager {
    private var interruptionObservers: [NSObjectProtocol] = []

    func setupInterruptionHandling() {
        // Session was interrupted
        let interruptedObserver = NotificationCenter.default.addObserver(
            forName: AVCaptureSession.wasInterruptedNotification,
            object: session,
            queue: .main
        ) { [weak self] notification in
            guard let reason = notification.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int,
                  let interruptionReason = AVCaptureSession.InterruptionReason(rawValue: reason) else {
                return
            }

            switch interruptionReason {
            case .videoDeviceNotAvailableInBackground:
                // App went to background - normal, will resume
                self?.showPausedOverlay()

            case .audioDeviceInUseByAnotherClient:
                // Another app using audio
                self?.showInterruptedBanner("Audio in use by another app")

            case .videoDeviceInUseByAnotherClient:
                // Another app using camera
                self?.showInterruptedBanner("Camera in use by another app")

            case .videoDeviceNotAvailableWithMultipleForegroundApps:
                // Split View/Slide Over without multitasking camera access (diag Pattern 6)
                self?.showInterruptedBanner("Camera unavailable in Split View")

            case .videoDeviceNotAvailableDueToSystemPressure:
                // Camera paused until the device cools. Lower the frame rate before it gets here (diag Pattern 7)
                self?.handleThermalPressure()

            case .sensitiveContentMitigationActivated:
                // SCVideoStreamAnalyzer flagged an input; resume with its continueStream()
                self?.showInterruptedBanner("Camera paused: sensitive content detected")

            @unknown default:
                self?.showInterruptedBanner("Camera interrupted")
            }
        }
        interruptionObservers.append(interruptedObserver)

        // Session interruption ended
        let endedObserver = NotificationCenter.default.addObserver(
            forName: AVCaptureSession.interruptionEndedNotification,
            object: session,
            queue: .main
        ) { [weak self] _ in
            self?.hideInterruptedBanner()
            self?.hidePausedOverlay()
            // The session normally restarts by itself. If isRunning is still false, offer a
            // Resume button that calls startRunning() on the session queue (diag Pattern 5)
        }
        interruptionObservers.append(endedObserver)
    }

    deinit {
        interruptionObservers.forEach { NotificationCenter.default.removeObserver($0) }
    }
}
```

**Cost**: 30 min implementation, prevents "camera freezes" bug reports

### Pattern 6: Camera Switching (Front/Back)

**Use case**: Toggle between front and back cameras.

```swift
func switchCamera() {
    sessionQueue.async { [weak self] in
        guard let self else { return }
        // Match on video: inputs.first can be the microphone
        guard let currentInput = session.inputs
            .compactMap({ $0 as? AVCaptureDeviceInput })
            .first(where: { $0.device.hasMediaType(.video) }) else { return }

        let currentPosition = currentInput.device.position
        let newPosition: AVCaptureDevice.Position = currentPosition == .back ? .front : .back

        guard let newDevice = AVCaptureDevice.default(
            .builtInWideAngleCamera,
            for: .video,
            position: newPosition
        ) else {
            return
        }

        session.beginConfiguration()
        defer { session.commitConfiguration() }

        // Remove old input
        session.removeInput(currentInput)

        // Add new input
        do {
            let newInput = try AVCaptureDeviceInput(device: newDevice)
            if session.canAddInput(newInput) {
                session.addInput(newInput)

                // Update rotation coordinator for new device — on main, since it touches the preview layer.
                // Swift 6 mode: this hop needs CameraManager to be @unchecked Sendable, which holds only
                // if session state stays on sessionQueue and preview/rotation state stays on main.
                DispatchQueue.main.async {
                    if let previewLayer = self.previewLayer {
                        self.setupRotationCoordinator(device: newDevice, previewLayer: previewLayer)
                    }
                }
            } else {
                // Fallback: restore old input
                session.addInput(currentInput)
            }
        } catch {
            session.addInput(currentInput)
        }
    }
}
```

**Front camera mirroring**: Front camera preview is mirrored by default (matches user expectation). Captured photos are NOT mirrored (correct for sharing). This is intentional.

**iPhone Duo (two front cameras)**:
- A discovery session for `.front` with the wide-angle or ultra-wide type finds the virtual front camera, which switches automatically: inner camera when open, outer when closed — Apple says it uses "the most relevant front camera for your app". The talk doesn't say which camera it picks when the device is flipped open with your app on the outer display; don't claim it stays on the inner camera or moves to the outer one — test that pose, or use the 27.1 direction API. It offers only what both cameras share — up to 1080p and 60 fps, no depth. Apple describes discovery, not `default(_:for:position:)`, so use a discovery session.
- An individual camera gives its full capabilities, but your app then owns the switch on open and close.
- The toggle above flips `position`, which on Duo doesn't say which way a camera faces: a `.front` camera can face away, and flipped open with your app on the outer display, a rear camera and the outer front camera both face the user. Toggling by direction needs the 27.1 API in skills/camera-capture-ref.md (iPhone Duo Front Cameras); below iOS 27.1, the virtual front camera with this toggle is the available path.
- To show UI on the outer display while the camera runs on the inner one, see axiom-swiftui (skills/iphone-duo.md, Scenes and Accessories).

**Cost**: 20 min implementation

### Pattern 7: Video Recording

**Use case**: Record video with audio to file.

```swift
class CameraManager: NSObject {
    let movieOutput = AVCaptureMovieFileOutput()
    private var currentRecordingURL: URL?

    func setupVideoRecording() {
        sessionQueue.async { [weak self] in
            guard let self else { return }
            session.beginConfiguration()
            defer { session.commitConfiguration() }

            // Set video preset
            session.sessionPreset = .high  // Or .hd1920x1080, .hd4K3840x2160

            // Add microphone input
            if let microphone = AVCaptureDevice.default(for: .audio),
               let audioInput = try? AVCaptureDeviceInput(device: microphone),
               session.canAddInput(audioInput) {
                session.addInput(audioInput)
            }

            // Add movie output
            if session.canAddOutput(movieOutput) {
                session.addOutput(movieOutput)
            }
        }
    }

    func startRecording() {
        guard !movieOutput.isRecording else { return }

        let outputURL = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString)
            .appendingPathExtension("mov")

        currentRecordingURL = outputURL

        // Apply rotation
        if let connection = movieOutput.connection(with: .video) {
            connection.videoRotationAngle = captureRotationAngle()
        }

        movieOutput.startRecording(to: outputURL, recordingDelegate: self)
    }

    func stopRecording() {
        guard movieOutput.isRecording else { return }
        movieOutput.stopRecording()
    }
}

extension CameraManager: AVCaptureFileOutputRecordingDelegate {
    func fileOutput(_ output: AVCaptureFileOutput,
                    didFinishRecordingTo outputFileURL: URL,
                    from connections: [AVCaptureConnection],
                    error: Error?) {
        if let error = error {
            print("Recording error: \(error)")
            return
        }

        // Video saved to outputFileURL
        saveVideoToPhotoLibrary(outputFileURL)
    }
}
```

**Cost**: 45 min implementation

### Pattern 8: Fast Camera Launch with Deferred Start

**Use case**: Get the preview frame on screen as fast as possible — deferred start cut launch roughly in half in Apple's demo app (WWDC 2026-303). The single most important factor in a camera launch feeling fast is how quickly preview appears.

**The launch sequence**: app launch → session configuration/start → **output initialization (the most expensive stage)** → preview streaming. Deferred start postpones output initialization until after preview is up.

**Split your launch into two phases**:
1. Critical for preview: session creation (off the main thread, in parallel with UI setup), camera input, the preview output, shutter button
2. Everything else after preview renders: photo/movie outputs, mode pickers, image wells, preferences

**Much of this is already on.** For apps linked on iOS 26 or later, automatic deferred start is the default, and photo and movie file outputs are deferred by default where supported. Check what defeats it: outputs you never opted in (video data, metadata, audio), `isDeferredStartEnabled = false` set by hand, or preview rendered from `AVCaptureVideoDataOutput` (manual mode below).

```swift
// Automatic mode — system runs deferred start shortly after preview appears.
// automaticallyRunsDeferredStart is true by default.
session.beginConfiguration()
session.automaticallyRunsDeferredStart = true

let previewLayer = AVCaptureVideoPreviewLayer(session: session)
previewLayer.isDeferredStartEnabled = false   // the preview output must NOT be deferred

let photoOutput = AVCapturePhotoOutput()
guard session.canAddOutput(photoOutput) else { return }
session.addOutput(photoOutput)
if photoOutput.isDeferredStartSupported {     // setting true while unsupported raises NSInvalidArgumentException
    photoOutput.isDeferredStartEnabled = true // the default here; set it on any other output preview doesn't need
}

session.setDeferredStartDelegate(deferredStartDelegate,
                                 deferredStartDelegateCallbackQueue: sessionQueue)
session.commitConfiguration()                 // ONE commit — multiple commits extend launch
session.startRunning()                        // still on the session queue, never main thread
```

```swift
class DeferredStartDelegate: NSObject, AVCaptureSessionDeferredStartDelegate {
    func sessionWillRunDeferredStart(_ session: AVCaptureSession) {
        // Create background resources here. Non-blocking: deferred start may already be running
    }
    func sessionDidRunDeferredStart(_ session: AVCaptureSession) {
        // All outputs initialized and ready to capture
    }
}
```

**Manual mode** — for apps that render preview with `AVCaptureVideoDataOutput` (automatic mode still applies, but it waits for the data output's first frame before running) or need to finish their own startup work first. Check `isManualDeferredStartSupported`, set `automaticallyRunsDeferredStart = false`, keep `isDeferredStartEnabled = false` on the video data output, then call `runDeferredStartWhenNeeded()` once your first frame is presented — e.g. from a `CAMetalLayer` drawable's `addPresentedHandler`, never from the main actor or main queue. Trigger snippet and full API table: camera-capture-ref "Deferred Start".

**The catch**: deferring the photo output speeds up preview but the **time to first capture stays the same** — the output still has to initialize before a capture can begin. Pair deferred start with `isResponsiveCaptureEnabled = true` (Pattern 4b) so the photo output can buffer several requests while it finishes initializing. (In manual mode, a capture requested before you call `runDeferredStartWhenNeeded()` makes the session run deferred start for you.)

**Cost**: 1 hour implementation. It halved launch time in Apple's demo app; expect less if the iOS 26 defaults already defer your outputs

### Pattern 9: Deterministic High-Data-Rate Recording `OS27`

**Use case**: ProRes or other high-bandwidth recordings drop frames because file I/O is non-deterministic under load (competing writes, fragmentation, storage wear).

**Pro Video Storage** is a shared, system-wide pool of pre-allocated storage; the user sizes it in Camera settings. Recordings write into the pre-allocated space, then move to your destination URL when capture finishes. Works with `AVCaptureMovieFileOutput` and `AVAssetWriter`. Not on visionOS/watchOS.

```swift
guard AVProVideoStorage.isSupported, let storage = AVProVideoStorage.shared else {
    return // fall back to normal recording
}
guard storage.remainingCapacity > 0 else {   // 0 = unconfigured, -1 = read failure
    storage.openSettings()                   // let the user allocate space
    return
}

// movieOutput: the AVCaptureMovieFileOutput already added to the session (Pattern 7)
guard movieOutput.isProVideoStorageSupported else { return }  // or setting the flag raises
guard storage.busyReasons.isEmpty else { return }  // resizing/file ops in flight; capture would fail
movieOutput.usesProVideoStorage = true
movieOutput.startRecording(to: movieFileURL, recordingDelegate: delegate)
```

See camera-capture-ref "Session Cost and System Pressure" for the companion APIs (`hardwareCost`, `systemPressureState`) that keep long recordings sustainable.

**Cost**: 30 min implementation

## Anti-Patterns

### Anti-Pattern 1: Session Work on Main Thread

**Wrong**:
```swift
func startCamera() {
    session.startRunning()  // Blocks UI; never call this on the main thread
}
```

**Right**:
```swift
func startCamera() {
    sessionQueue.async { [self] in
        session.startRunning()
    }
}
```

**Why it matters**: `startRunning()` is blocking. On main thread, UI freezes.

### Anti-Pattern 2: Using Deprecated videoOrientation

**Wrong**:
```swift
// Manually tracking orientation
NotificationCenter.default.addObserver(
    forName: UIDevice.orientationDidChangeNotification,
    object: nil,
    queue: .main
) { _ in
    // Manual rotation logic...
}
```

**Right**:
```swift
let coordinator = AVCaptureDevice.RotationCoordinator(device: camera, previewLayer: preview)
// Automatically tracks gravity, provides angles
```

**Why it matters**: RotationCoordinator handles edge cases (face-up, face-down) that manual tracking misses.

### Anti-Pattern 3: Ignoring Session Interruptions

**Wrong**:
```swift
// No interruption handling - camera freezes on phone call
```

**Right**:
```swift
NotificationCenter.default.addObserver(
    forName: AVCaptureSession.wasInterruptedNotification,
    object: session,
    queue: .main
) { notification in
    // Show UI feedback
}
```

**Why it matters**: Without handling, camera appears frozen when interrupted.

### Anti-Pattern 4: Modifying Session Without Configuration Block

**Wrong**:
```swift
session.removeInput(oldInput)
session.addInput(newInput)  // May fail mid-stream
```

**Right**:
```swift
session.beginConfiguration()
session.removeInput(oldInput)
session.addInput(newInput)
session.commitConfiguration()  // Atomic change
```

**Why it matters**: Without configuration block, session may enter invalid state between calls.

### Anti-Pattern 5: Manual Override While the Automatic Flag Is On `OS27`

**Wrong**:
```swift
try device.lockForConfiguration()
device.enabledExposureSignals = [.document]   // automaticallyEnablesExposureSignals defaults to true
```

**Right**:
```swift
try device.lockForConfiguration()
defer { device.unlockForConfiguration() }
device.automaticallyEnablesExposureSignals = false
device.enabledExposureSignals = [.document]
```

**Why it matters**: three 27-cycle capture controls ship in pairs — an `automatically…` flag that defaults to letting the system decide, plus the value itself. Assigning the value while the flag is on raises `NSInvalidArgumentException`, and an ObjC exception is not a Swift error: `try`/`catch` does not catch it, so the app terminates. The same pair shape governs `isLowLightVideoNoiseReductionEnabled` (`automaticallyEnablesLowLightVideoNoiseReduction`, on the connection) and `isCinematicVideoMetadataCaptureEnabled` (`automaticallyAdjustsCinematicVideoMetadataCaptureEnabled`, on the movie file output). Assigning `enabledExposureSignals` without `lockForConfiguration()` raises `NSGenericException` for the same reason.

## Pressure Scenarios

### Scenario 1: "Just Make the Camera Work by Friday"

**Context**: Product wants camera feature shipped. You're considering skipping interruption handling.

**Pressure**: "It works when I test it, let's ship."

**Reality**: First user who gets a phone call while using camera will see frozen UI. App Store review may catch this.

**Correct action**:
1. Implement interruption handling (30 min)
2. Test by calling your test device during camera use
3. Verify UI shows appropriate feedback

**Push-back template**: "Camera captures work, but the app freezes if a phone call comes in. I need 30 minutes to handle interruptions properly and avoid 1-star reviews."

### Scenario 2: "The Camera is Too Slow"

**Context**: QA reports photo capture feels sluggish. PM wants it "instant like the system camera."

**Pressure**: "Just make it faster somehow."

**Reality**: The default prioritization is `.balanced`, which can already spend time fusing frames. System camera uses deferred processing.

**Correct action**:
1. Set `photoQualityPrioritization = .speed` for social/sharing use cases
2. Consider deferred processing for maximum responsiveness
3. Show capture animation immediately (before processing completes)

**Push-back template**: "We're currently optimizing for image quality. I can make capture feel instant by prioritizing speed and showing the preview immediately while processing continues in background. This is what the system Camera app does."

### Scenario 3: "Why is the Front Camera Photo Mirrored?"

**Context**: Designer reports front camera photos look "wrong" - they're not mirrored like the preview.

**Pressure**: "The preview shows it one way, the photo should match."

**Reality**: Preview is mirrored (user expectation - like a mirror). Photo is NOT mirrored (correct for sharing - text reads correctly). This is intentional behavior matching system camera.

**Correct action**:
1. Explain this is Apple's standard behavior
2. If business requires mirrored photos (selfie apps), set `isVideoMirrored` on the photo output's connection (camera-capture-diag Pattern 10)
3. Never mirror the preview differently than expected

**Push-back template**: "This is intentional Apple behavior. The preview is mirrored like a mirror so users can frame themselves, but the captured photo is unmirrored so text reads correctly when shared. We can add optional mirroring if our use case requires it."

**iPhone Duo**: "Front" no longer means "facing the user". Flipped open, a rear camera can face the user — mirror its preview so it behaves like a selfie camera (talk 111465, 6:05); captured photos stay unmirrored, as above. The preview connection auto-mirrors any camera whose `position` is `.front`, so take over mirroring only when position and direction disagree — a rear camera facing the user, or a front camera facing away. Set `automaticallyAdjustsVideoMirroring = false` before assigning `isVideoMirrored`, and only when `isVideoMirroringSupported` — otherwise AVFoundation raises an exception — and reapply it after reconnecting an input, because the new preview connection doesn't carry your override. Make these connection changes where you reconfigure the session (camera actor or session queue).

## Checklist

Before shipping camera features:

**Session Setup**:
- ☑ All session work on dedicated serial queue
- ☑ `startRunning()` never called on main thread
- ☑ Session preset matches use case (`.photo` for photos, `.high` for video)
- ☑ Configuration changes wrapped in `beginConfiguration()`/`commitConfiguration()`

**Permissions**:
- ☑ Camera permission requested before session setup
- ☑ `NSCameraUsageDescription` in Info.plist
- ☑ `NSMicrophoneUsageDescription` if recording audio
- ☑ Graceful handling of denied permission

**Rotation**:
- ☑ RotationCoordinator used (not deprecated videoOrientation)
- ☑ Preview layer rotation updated via observation
- ☑ Capture rotation angle applied when taking photos
- ☑ Tested in all orientations (portrait, landscape, face-up)

**Responsiveness**:
- ☑ photoQualityPrioritization set appropriately for use case
- ☑ Capture button shows immediate feedback
- ☑ Deferred processing considered for maximum speed

**Launch Performance**:
- ☑ Every output preview doesn't need has `isDeferredStartEnabled == true` (photo and movie file outputs default to it; others need setting)
- ☑ Session created off the main thread, in parallel with UI setup
- ☑ Single `commitConfiguration()` during launch
- ☑ Non-critical UI created after preview renders
- ☑ Responsive capture enabled alongside deferred photo output (so it can take several requests before it finishes initializing)
- ☑ Manual deferred start used when rendering preview via `AVCaptureVideoDataOutput`

**Interruptions**:
- ☑ Session interruption observer registered
- ☑ UI feedback shown when interrupted
- ☑ Tested with incoming phone call
- ☑ Tested in Split View (iPad)

**Camera Switching**:
- ☑ Front/back switch updates rotation coordinator
- ☑ Switch happens on session queue
- ☑ Fallback if new camera unavailable

**iPhone Duo** (if supported):
- ☑ Open/close camera switch handled — by the virtual front camera, or by your own switch for individual cameras
- ☑ User-facing camera chosen by direction (27.1 API) or through the virtual front camera — never by `position` alone
- ☑ Preview mirrored when a rear camera faces the user and unmirrored when it faces away
- ☑ Rotation angles re-applied when the app changes displays
- ☑ Sensor-orientation compensation disabled once the capture angle is applied
- ☑ Switching between individual cameras creates a new rotation coordinator for the new device
- ☑ Direction changes reconfigure the session on the camera actor or session queue, never on the main actor
- ☑ Tested closed, open, and flipped open with the app on the outer display

**Video Recording** (if applicable):
- ☑ Microphone input added
- ☑ Recording delegate handles completion
- ☑ File cleanup for temporary recordings

## Resources

**WWDC**: 2021-10247, 2023-10105, 2026-303, 2026-304, 2026-341

**Tech Talks**: 111465

**Docs**: /avfoundation/avcapturesession, /avfoundation/avcapturedevice/rotationcoordinator, /avfoundation/avcapturephotosettings, /avfoundation/avcapturephotooutputreadinesscoordinator, /avfoundation/avprovideostorage

**Skills**: skills/camera-capture-ref.md, skills/camera-capture-diag.md, skills/photo-library.md
