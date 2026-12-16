---
name: audit-camera
description: Scan camera/video/audio capture code for deprecated APIs, missing interruption handlers, threading violations
---

# /axiom:audit camera

Scan AVFoundation camera and capture code for deprecated APIs and threading issues that cause silent capture failures.

## What This Command Does

Launches the **camera-auditor** agent to flag capture-pipeline patterns that freeze the UI or fail silently — particularly around interruption handling, session work on the main thread, and deprecated capture APIs.

## What It Checks

1. **Deprecated camera APIs** – `videoOrientation` instead of `RotationCoordinator`, `AVCaptureDevice.devices()` instead of `DiscoverySession`, `UIImagePickerController` for photo-library selection
2. **Missing interruption handlers** – no observer for `AVCaptureSession.wasInterruptedNotification`, so a phone call stops the session with no UI feedback — preview stays black and the app looks frozen until the interruption ends
3. **Threading violations** – `startRunning()`, `stopRunning()` or reconfiguration on the main thread, which blocks the UI until the session has started or failed, and changes made outside a `beginConfiguration()`/`commitConfiguration()` block
4. **Permission anti-patterns** – missing camera, microphone or photo-library purpose strings, a photo-library permission request that `PhotosPicker` doesn't need, no Open Settings guidance after denial
5. **Audio and capture settings** – an `AVAudioSession` category that can't record audio when the capture session's automatic audio configuration is off, `photoQualityPrioritization` set to `.quality`, a 27-cycle capture property set while its `automatically…` flag is still `true`

## Usage

```
/axiom:audit camera
```

In Cursor and Pi the command is `/axiom-audit camera`. In Codex, ask for the `axiom-audit-camera` skill. You can also just ask your assistant to check your camera capture code.

## Related

- [camera-auditor](/agents/camera-auditor) – The agent that powers this command
- [camera-capture-ref](/reference/camera-capture-ref) – Camera capture reference
