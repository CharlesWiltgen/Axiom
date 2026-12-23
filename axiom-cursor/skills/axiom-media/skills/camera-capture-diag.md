
# Camera Capture Diagnostics

Systematic troubleshooting for AVFoundation camera issues: frozen preview, wrong rotation, slow capture, session interruptions, permission problems, slow launch, and dropped frames during recording.

## Overview

**Core Principle**: When camera doesn't work, the problem is usually:
1. **Threading** (session work on main thread)
2. **Session lifecycle** (not started, interrupted, not configured)
3. **Rotation** (deprecated APIs, missing coordinator)
4. **Permissions** (denied, not requested)
5. **Configuration** (wrong preset, missing input/output)

**Always check threading and session state BEFORE debugging capture logic.** (For launch speed and recording sustainability, see Patterns 15-16.)

## Red Flags

Symptoms that indicate camera-specific issues:

| Symptom | Likely Cause |
|---------|--------------|
| "No camera device found" / black preview **in the Simulator** | The Simulator has no camera hardware — check this before anything else |
| Preview shows black screen | Session not started, permission denied, no camera input |
| UI freezes when opening camera | `startRunning()` called on main thread |
| Camera freezes on phone call | No interruption handling |
| Preview rotated 90° wrong | Not using RotationCoordinator |
| Captured photo rotated wrong | Rotation angle not applied to output connection |
| Front camera photo not mirrored | This is correct! (preview mirrors, photo does not) |
| "Camera in use by another app" | Another app has exclusive access |
| Camera worked, then went black mid-session and never recovered | Runtime error posted to a notification nobody observed — see Step 5 |
| Capture takes 2+ seconds | `photoQualityPrioritization` set to `.quality` |
| Preview slow to appear at launch | Outputs preview doesn't need initialize before the first frame — see Pattern 15 |
| ProRes / high-bitrate recording drops frames | Non-deterministic file I/O or system pressure |
| Session won't start, runtime error on start | `hardwareCost > 1.0` — configuration exceeds hardware budget |
| Session won't start on iPad | Split View or another multitasking mode, without multitasking camera access |

## Mandatory First Steps

Before investigating code, run these diagnostics:

### Step 1: Check Session State

```swift
print("📷 Session state:")
print("  isRunning: \(session.isRunning)")
print("  inputs: \(session.inputs.count)")
print("  outputs: \(session.outputs.count)")

for input in session.inputs {
    if let deviceInput = input as? AVCaptureDeviceInput {
        print("  Input: \(deviceInput.device.localizedName)")
    }
}

for output in session.outputs {
    print("  Output: \(type(of: output))")
}
```

**Expected output**:
- ✅ isRunning: true, inputs ≥ 1, outputs ≥ 1 → Session working
- ⚠️ isRunning: false → Session not started or interrupted
- ❌ inputs: 0 → Camera not added (permission? configuration?)

### Step 2: Check Threading

```swift
print("🧵 Thread check:")

// When setting up session
sessionQueue.async {
    print("  Setup thread: \(Thread.isMainThread ? "❌ MAIN" : "✅ Background")")
}

// When starting session
sessionQueue.async {
    print("  Start thread: \(Thread.isMainThread ? "❌ MAIN" : "✅ Background")")
}
```

**Expected output**:
- ✅ All background → Correct
- ❌ Any main thread → UI will freeze

### Step 3: Check Permissions

```swift
let status = AVCaptureDevice.authorizationStatus(for: .video)
print("🔐 Camera permission: \(status.rawValue)")

switch status {
case .authorized: print("  ✅ Authorized")
case .notDetermined: print("  ⚠️ Not yet requested")
case .denied: print("  ❌ Denied by user")
case .restricted: print("  ❌ Restricted (parental controls?)")
@unknown default: print("  ❓ Unknown")
}
```

### Step 4: Check for Interruptions

```swift
// Add temporary observer to see interruptions
NotificationCenter.default.addObserver(
    forName: AVCaptureSession.wasInterruptedNotification,
    object: session,
    queue: .main
) { notification in
    if let reason = notification.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int {
        print("🚨 Interrupted: reason \(reason)")
    }
}
```

### Step 5: Turn On the Error Channel — do this FIRST if the console is clean

**A clean console is not evidence that capture is working.** `AVCaptureSession` reports most runtime failures through `NotificationCenter`, not by throwing. Configure it wrong and you get a thrown error; have it *fail while running* and you get a notification you never registered for. That is why "black preview, no error, everything prints fine" is the single most expensive camera symptom — the error was posted, and nobody was listening.

Register all four before you debug anything else. Two minutes, and it converts silence into a named failure:

```swift
let c = NotificationCenter.default

c.addObserver(forName: AVCaptureSession.runtimeErrorNotification,
              object: session, queue: .main) { note in
    let error = note.userInfo?[AVCaptureSessionErrorKey] as? NSError
    print("🚨 runtime error: \(error?.localizedDescription ?? "unknown") code=\(error?.code ?? 0)")
}

c.addObserver(forName: AVCaptureSession.didStopRunningNotification,
              object: session, queue: .main) { _ in
    print("🛑 session stopped — expected? if not, look above for a runtime error")
}

c.addObserver(forName: AVCaptureSession.didStartRunningNotification,
              object: session, queue: .main) { _ in
    print("▶️ session running")
}

c.addObserver(forName: AVCaptureSession.wasInterruptedNotification,
              object: session, queue: .main) { note in
    let reason = note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int
    print("⏸️ interrupted: reason \(reason ?? -1)")
}
```

**A runtime error can leave the session stopped, and the automatic restart covers interruptions, not errors.** Without an observer the camera stays black until something rebuilds or restarts the session — they report "the camera broke", you cannot reproduce it, and there is no log. The handler must attempt recovery (reconfigure and `startRunning()` on your session queue), not just log.

`didStopRunning` also fires for ordinary system causes — device sleep, screen lock — so a stop on its own is not a bug. It is a bug when it arrives with no interruption and no explanation.

All four are **unavailable on watchOS**. `camera-auditor` checks for the runtime-error observer specifically; a FRAGILE score citing "dead-session silence" points here.

## Decision Tree

```
Camera not working as expected?
│
├─ Running in the Simulator? → No camera hardware. Run on a device before diagnosing anything.
│
├─ Black/frozen preview?
│  ├─ Check Step 1 (session state)
│  │  ├─ isRunning = false → See Pattern 1 (session not started)
│  │  ├─ inputs = 0 → See Pattern 2 (no camera input)
│  │  └─ isRunning = true, inputs > 0 → See Pattern 3 (preview layer)
│
├─ UI freezes when opening camera?
│  └─ Check Step 2 (threading)
│     └─ Main thread → See Pattern 4 (move to session queue)
│
├─ Camera freezes during use?
│  ├─ After phone call → See Pattern 5 (interruption handling)
│  ├─ In Split View (iPad) → See Pattern 6 (multitasking)
│  └─ Random freezes → See Pattern 7 (thermal pressure)
│
├─ Preview/photo rotated wrong?
│  ├─ Preview rotated → See Pattern 8 (RotationCoordinator preview)
│  ├─ Captured photo rotated → See Pattern 9 (capture rotation)
│  └─ Front camera "wrong" → See Pattern 10 (mirroring expected)
│
├─ Capture too slow?
│  ├─ 2+ seconds delay → See Pattern 11 (quality prioritization)
│  └─ Slight delay → See Pattern 12 (deferred processing)
│
├─ Launch too slow (preview late)?
│  └─ See Pattern 15 (deferred start)
│
├─ Recording drops frames / session unsustainable?
│  └─ See Pattern 16 (hardware cost, system pressure, Pro Video Storage)
│
└─ Permission issues?
   ├─ Status: notDetermined → See Pattern 13 (request permission)
   └─ Status: denied → See Pattern 14 (settings prompt)
```

## Diagnostic Patterns

### Pattern 1: Session Not Started

**Symptom**: Black preview, `isRunning = false`

**Common causes**:
1. `startRunning()` never called
2. `startRunning()` called but session has no inputs
3. Session stopped and never restarted

**Diagnostic**:
```swift
// Check if startRunning was called
print("isRunning before start: \(session.isRunning)")
session.startRunning()
print("isRunning after start: \(session.isRunning)")
```

**Fix**:
```swift
// Ensure session is started on session queue
func startSession() {
    sessionQueue.async { [self] in
        guard !session.isRunning else { return }

        // Verify we have inputs before starting
        guard !session.inputs.isEmpty else {
            print("❌ Cannot start - no inputs configured")
            return
        }

        session.startRunning()
    }
}
```

**Time to fix**: 10 min

### Pattern 2: No Camera Input

**Symptom**: `session.inputs.count = 0`

**Common causes**:
0. **Running in the Simulator** — check this first, it costs nothing
1. Camera permission denied
2. `AVCaptureDeviceInput` creation failed
3. `canAddInput()` returned false
4. Configuration not committed

**Check cause 0 before reading further.** `AVCaptureDevice.default(for: .video)` returns `nil` on every Simulator — there is no camera hardware to discover, and no permission or session change makes one appear. The `guard` below therefore always fails there, so "No camera device found" on a Simulator is a device-testing problem, not a code problem. It is the single most common reason this message appears while following a camera tutorial, and it sends people hunting through permissions and session configuration for a fault that does not exist. Photo and video capture cannot be exercised in the Simulator at all — run on a device.

**Rewriting to `AVCaptureDevice.DiscoverySession` does not fix a nil device, and is the most common wrong turn here.** Both look for devices that are currently connected — where one returns `nil`, the other returns `[]`. The rewrite converts a `nil` into an empty array: identical failure, more code. `default(for:)` is not deprecated and not unreliable. Expect this suggestion under time pressure, from yourself or from a reviewer; the two-line disproof is cheaper than the rewrite:

```swift
#if targetEnvironment(simulator)
print("SIMULATOR — no capture hardware exists")
#endif
print(AVCaptureDevice.DiscoverySession(
    deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera,
                  .builtInTelephotoCamera, .external, .continuityCamera],
    mediaType: .video, position: .unspecified).devices.count)   // Simulator prints 0
```

If the broadest possible `deviceTypes` array still yields `0`, device discovery is definitively not the bug. `DiscoverySession` *is* the right API when you need to **select** among cameras (ultra-wide, telephoto, external, Continuity) — that is a real improvement, just not this fix.

**Diagnostic**:
```swift
// Step through input setup
guard let camera = AVCaptureDevice.default(for: .video) else {
    // Simulator? Expected — no camera hardware. Run on a device.
    print("❌ No camera device found")
    return
}
print("✅ Camera: \(camera.localizedName)")

do {
    let input = try AVCaptureDeviceInput(device: camera)
    print("✅ Input created")

    if session.canAddInput(input) {
        print("✅ Can add input")
    } else {
        print("❌ Cannot add input - check session preset compatibility")
    }
} catch {
    print("❌ Input creation failed: \(error)")
}
```

**Fix**: Ensure permission is granted BEFORE creating input, and wrap in configuration block:
```swift
session.beginConfiguration()
// Add input here
session.commitConfiguration()
```

**Time to fix**: 15 min

### Pattern 3: Preview Layer Not Connected

**Symptom**: `isRunning = true`, inputs configured, but preview is black

**Common causes**:
1. Preview layer session not set
2. Preview layer not in view hierarchy
3. Preview layer frame is zero

**Diagnostic**:
```swift
print("Preview layer session: \(previewLayer.session != nil)")
print("Preview layer superlayer: \(previewLayer.superlayer != nil)")
print("Preview layer frame: \(previewLayer.frame)")
print("Preview layer connection: \(previewLayer.connection != nil)")
```

**Fix**:
```swift
// Ensure preview layer is properly configured
previewLayer.session = session
previewLayer.videoGravity = .resizeAspectFill

// Ensure frame is set (common in SwiftUI)
previewLayer.frame = view.bounds
```

**Time to fix**: 10 min

### Pattern 4: Main Thread Blocking

**Symptom**: UI freezes when the camera opens, for as long as `startRunning()` takes to start the session

**Root cause**: `startRunning()` is a blocking call executed on main thread

**Diagnostic**:
```swift
// If this prints on main thread, that's the problem
print("startRunning on thread: \(Thread.current)")
session.startRunning()
```

**Fix**:
```swift
// Create dedicated serial queue
private let sessionQueue = DispatchQueue(label: "camera.session")

func startSession() {
    sessionQueue.async { [self] in
        session.startRunning()
    }
}
```

**Time to fix**: 15 min

### Pattern 5: Phone Call Interruption

**Symptom**: Camera works, then freezes when phone call comes in

**Root cause**: Session interrupted but no handling/UI feedback

**Diagnostic**:
```swift
// Check if session is still running after returning from call
print("Session running: \(session.isRunning)")
print("Interrupted: \(session.isInterrupted)")   // true while the call holds the camera
```

**Fix**: Add interruption observers (see camera-capture skill Pattern 5)

**Key point**: When appropriate, the system restarts the session AUTOMATICALLY after the interruption ends, so you normally only update your UI. If `isRunning` is still `false` after `interruptionEndedNotification`, offer a Resume button that calls `startRunning()` on the session queue.

**Time to fix**: 30 min

### Pattern 6: Split View Camera Unavailable

**Symptom**: Camera stops working when iPad enters Split View

**Root cause**: Camera not available with multiple foreground apps

**Diagnostic**:
```swift
// Check interruption reason
// InterruptionReason.videoDeviceNotAvailableWithMultipleForegroundApps
```

**Fix**: Opt in to multitasking camera access where the session supports it, before it starts running. That removes this interruption:
```swift
if session.isMultitaskingCameraAccessSupported {
    session.isMultitaskingCameraAccessEnabled = true
}
```

It is supported only for apps with the `voip` background mode or the `com.apple.developer.avfoundation.multitasking-camera-access` entitlement. Otherwise, show a message and resume when the user returns to full screen:
```swift
case .videoDeviceNotAvailableWithMultipleForegroundApps:
    showMessage("Camera unavailable in Split View. Use full screen.")
```

**Time to fix**: 15 min

### Pattern 7: Thermal Pressure

**Symptom**: Camera stops randomly, especially after prolonged use

**Root cause**: Device getting hot, system reducing resources

**Diagnostic**:
```swift
// Check thermal state
print("Thermal state: \(ProcessInfo.processInfo.thermalState.rawValue)")
// 0 = nominal, 1 = fair, 2 = serious, 3 = critical
```

**Fix**: Lower the frame rate while pressure is rising. By the time the interruption arrives, the camera has already stopped and stays stopped until the device cools:
```swift
// Keep the observation in a property
pressureObservation = camera.observe(\.systemPressureState, options: [.new]) { camera, _ in
    let level = camera.systemPressureState.level
    guard level == .serious || level == .critical,
          camera.activeFormat.videoSupportedFrameRateRanges.contains(where: {
              $0.minFrameRate <= 15 && 15 <= $0.maxFrameRate   // an unsupported rate raises
          }) else { return }
    do {
        try camera.lockForConfiguration()
        defer { camera.unlockForConfiguration() }
        camera.activeVideoMinFrameDuration = CMTime(value: 1, timescale: 15)
    } catch {
        print("Couldn't lower the frame rate: \(error)")
    }
}
```

In the interruption handler, tell the user why the camera paused:
```swift
case .videoDeviceNotAvailableDueToSystemPressure:
    showMessage("Camera paused until the device cools down")
```

**Time to fix**: 20 min

### Pattern 8: Preview Rotation Wrong

**Symptom**: Preview is rotated 90° from expected

**Root cause**: Not using RotationCoordinator or not observing updates

**Diagnostic**:
```swift
print("Preview connection rotation: \(previewLayer.connection?.videoRotationAngle ?? -1)")
```

**Fix**:
```swift
// Create and observe RotationCoordinator. Keep it in a property: a local one is
// deallocated when the function returns, and the updates stop
let coordinator = AVCaptureDevice.RotationCoordinator(device: camera, previewLayer: previewLayer)
rotationCoordinator = coordinator

// Set initial rotation
previewLayer.connection?.videoRotationAngle = coordinator.videoRotationAngleForHorizonLevelPreview

// Observe changes
observation = coordinator.observe(\.videoRotationAngleForHorizonLevelPreview) { [weak previewLayer] coord, _ in
    previewLayer?.connection?.videoRotationAngle = coord.videoRotationAngleForHorizonLevelPreview
}
```

**Time to fix**: 30 min

### Pattern 9: Captured Photo Rotation Wrong

**Symptom**: Preview looks correct, but captured photo is rotated

**Root cause**: Rotation angle not applied to photo output connection

**Diagnostic**:
```swift
if let connection = photoOutput.connection(with: .video) {
    print("Photo connection rotation: \(connection.videoRotationAngle)")
}
```

**Fix**:
```swift
func capturePhoto() {
    // Apply current rotation to capture
    if let connection = photoOutput.connection(with: .video) {
        connection.videoRotationAngle = rotationCoordinator.videoRotationAngleForHorizonLevelCapture
    }

    photoOutput.capturePhoto(with: settings, delegate: self)
}
```

**Time to fix**: 15 min

### Pattern 10: Front Camera Mirroring

**Symptom**: Designer says "front camera photo doesn't match preview"

**Reality**: This is CORRECT behavior, not a bug.

**Explanation**:
- Preview is mirrored (like looking in a mirror - user expectation)
- Captured photo is NOT mirrored (text reads correctly when shared)
- This matches the system Camera app behavior

**If business requires mirrored photos** (selfie apps), mirror the photo output's connection:
```swift
// Front camera only; set automaticallyAdjustsVideoMirroring back to true for the rear camera
if let connection = photoOutput.connection(with: .video), connection.isVideoMirroringSupported {
    connection.automaticallyAdjustsVideoMirroring = false   // or setting isVideoMirrored raises
    connection.isVideoMirrored = true
}
```

Don't rebuild the image with `UIImage(cgImage:scale:orientation: .upMirrored)`: that discards the photo's own orientation, so a portrait shot can come out sideways.

**Time to fix**: 5 min (explanation) or 15 min (if mirroring required)

### Pattern 11: Slow Capture (Quality Priority)

**Symptom**: Photo capture takes 2+ seconds

**Root cause**: `photoQualityPrioritization = .quality` requested in `AVCapturePhotoSettings` (the default is `.balanced`)

**Diagnostic**:
```swift
print("Max quality prioritization: \(photoOutput.maxPhotoQualityPrioritization.rawValue)")
// Check what you're requesting in AVCapturePhotoSettings
```

**Fix**:
```swift
let settings = AVCapturePhotoSettings()

// For fast capture (social/sharing); .balanced, the default, suits general use
settings.photoQualityPrioritization = .speed

// .quality needs the ceiling raised first:
// photoOutput.maxPhotoQualityPrioritization = .quality (see camera-capture.md Pattern 1)
```

**Time to fix**: 5 min

### Pattern 12: Deferred Processing

**Symptom**: `.quality` captures hold up the next shot. (If the photo shows a moment *after* the tap, that is shutter lag: see Zero Shutter Lag in camera-capture.md Pattern 4a.)

**Solution**: Enable deferred processing
```swift
// Setting this while unsupported throws NSInvalidArgumentException — check support first
if photoOutput.isAutoDeferredPhotoDeliverySupported {
    photoOutput.isAutoDeferredPhotoDeliveryEnabled = true
}

// Then handle proxy in delegate:
// - didFinishCapturingDeferredPhotoProxy fires *instead of* didFinishProcessingPhoto and yields the proxy (not the final image)
// - the final image is rendered later in the Photo Library (PHAssetResource / PHImageManager)
```

**Time to fix**: 30 min

### Pattern 13: Permission Not Requested

**Symptom**: `authorizationStatus = .notDetermined`

**Fix**:
```swift
// Must request before setting up session
Task {
    let granted = await AVCaptureDevice.requestAccess(for: .video)
    if granted {
        setupSession()
    }
}
```

**Time to fix**: 10 min

### Pattern 14: Permission Denied

**Symptom**: `authorizationStatus = .denied`

**Fix**: Show settings prompt
```swift
func showSettingsPrompt() {
    let alert = UIAlertController(
        title: "Camera Access Required",
        message: "Please enable camera access in Settings to use this feature.",
        preferredStyle: .alert
    )
    alert.addAction(UIAlertAction(title: "Settings", style: .default) { _ in
        if let url = URL(string: UIApplication.openSettingsURLString) {
            UIApplication.shared.open(url)
        }
    })
    alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
    present(alert, animated: true)
}
```

**Time to fix**: 15 min

### Pattern 15: Slow Camera Launch (Preview Appears Late)

**Symptom**: Noticeable blank preview after app launch; users miss the moment

**Root causes** (in order of impact):
1. All capture outputs initialize before the first preview frame (the most expensive launch stage)
2. Session created synchronously on the main thread during UI setup
3. Multiple `commitConfiguration()` calls during launch
4. Non-critical UI (mode pickers, image wells) built before preview renders

**Diagnostic**:
```swift
// Time the stages: app launch → session configured/started → outputs initialized → first frame
let t0 = CACurrentMediaTime()
// ...after first preview frame renders:
print("Launch to preview: \(CACurrentMediaTime() - t0)s")
// Compare against your own build without deferred start; Apple's demo app launched in
// roughly half the time with it (WWDC 2026-303)
```

**Fix**: check deferred start first. Apps linked on iOS 26 or later already run it automatically and defer photo and movie file outputs by default, so look for what defeats it. Set `isDeferredStartEnabled = true` (where `isDeferredStartSupported`) on the other outputs preview doesn't need, leave it `false` on the preview output, use manual mode if you render preview from a video data output, commit once, and pair with responsive capture so the photo output can buffer requests while it finishes initializing. Full pattern: camera-capture skill Pattern 8.

**Time to fix**: 1 hour

### Pattern 16: Recording Drops Frames / Unsustainable Session

**Symptom**: High-data-rate recording (ProRes) stutters or drops frames; session stops after prolonged use

**Diagnostic** (check in this order):
```swift
// 1. Configuration over hardware budget? (> 1.0 won't even start — runtime error)
// A plain AVCaptureSession prints 0 unless it has 2+ video data outputs, or a movie file
// output plus a video data output, so 0 there means "not computed", not "cheap"
print("hardwareCost: \(session.hardwareCost)")
// Multi-cam: also systemPressureCost (> 1.0 = will run, but not sustainably)

// 2. System pressure rising during use?
print("pressure: \(device.systemPressureState.level), factors: \(device.systemPressureState.factors)")
// .batteryStress factor (OS27) = device shuts down within 30s unless load drops — back off NOW
```

**Fixes**:
1. `hardwareCost > 1.0` → lower format resolution, use binned formats, or set `AVCaptureDeviceInput.videoMinFrameDurationOverride` (cost assumes the format's max frame rate)
2. Pressure rising → reduce frame rate, throttle GPU/Neural Engine work, minimize UI work
3. ProRes file-write stutter on iOS 27 → adopt Pro Video Storage (pre-allocated, deterministic I/O) — camera-capture skill Pattern 9

**Time to fix**: 30-60 min

### Pattern 17: Controller Deallocated (Black Preview, No Error)

**Symptom**: Preview is black. No error, no exception, no log line. `start()` ran and appeared to succeed.

The session is owned by a controller that went out of scope. Its delegates and observers go with it, along with anything its `deinit` stops, and the session itself goes too unless something else holds it. (A preview layer retains its `session`, so a layer that was already given this session keeps it alive; a preview given no session, or a second controller's unstarted one, stays black.) **Nothing reports this** — which is what makes it expensive: every visible signal says the code is correct, so people re-check permissions, presets, and layer wiring instead.

Classic shape — the controller is a local, so it dies at the end of the initializer:

```swift
// ❌ controller deallocates when init returns; nothing shows its session
init() {
    let controller = CameraController()
    try? controller.start()
}

// ✅ owned for the lifetime of the view
@State private var controller = CameraController()
```

**Diagnostic** — confirm before changing anything else:
```swift
deinit { print("⚠️ CameraController deallocated — session torn down") }
```
If that fires before the preview should have gone black, this is your bug and no session-configuration change will fix it.

**Also check**: a view whose identity changes (a new `.id()`, or a move between `if` branches), which resets its `@StateObject`/`@State`, a controller held only by a closure that has already run, and a `weak var` where the controller has no other owner.

**Time to fix**: 5 min

## Quick Reference Table

| Symptom | Check First | Likely Pattern |
|---------|-------------|----------------|
| Black preview | Step 1 (session state) | 1, 2, 3, or 17 |
| Black preview, no error at all | Add `deinit` print to the controller | 17 |
| UI freezes | Step 2 (threading) | 4 |
| Freezes on call | Step 4 (interruptions) | 5 |
| Wrong rotation | Print rotation angle | 8 or 9 |
| Slow capture | Print quality setting | 11 |
| Slow launch | Time launch-to-preview | 15 |
| Recording drops frames | hardwareCost + pressure state | 16 |
| Denied access | Step 3 (permissions) | 14 |

## Checklist

Before escalating camera issues:

**Basics**:
- ☑ Session has at least one input
- ☑ Session has at least one output
- ☑ Session isRunning = true
- ☑ Preview layer connected to session
- ☑ Preview layer has non-zero frame

**Threading**:
- ☑ All session work on sessionQueue
- ☑ startRunning() on background thread
- ☑ UI updates on main thread

**Permissions**:
- ☑ Authorization status checked
- ☑ Permission requested if notDetermined
- ☑ Graceful UI for denied state

**Rotation**:
- ☑ RotationCoordinator created with device AND previewLayer
- ☑ Observation set up for preview angle changes
- ☑ Capture angle applied when taking photos

**Interruptions**:
- ☑ Interruption observer registered
- ☑ UI feedback for interrupted state
- ☑ Tested with incoming phone call

## Resources

**WWDC**: 2021-10247, 2023-10105, 2026-303

**Docs**: /avfoundation/avcapturesession, /avfoundation/avcapturesession/wasinterruptednotification

**Skills**: skills/camera-capture.md, skills/camera-capture-ref.md
