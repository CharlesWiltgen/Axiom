
# Vision Framework Diagnostics

Systematic troubleshooting for Vision framework issues: subjects not detected, missing landmarks, low confidence, performance problems, coordinate mismatches, text recognition failures, barcode detection issues, and document scanning problems.

## Overview

**Core Principle**: When Vision doesn't work, check these causes, roughly in this order:
1. **Orientation** (handler defaults to `.up`; rotated photos look sideways)
2. **Environment** (lighting, occlusion, edge of frame)
3. **Confidence threshold** (ignoring low confidence data)
4. **Threading** (blocking main thread causes frozen UI)
5. **Coordinates** (mixing lower-left and top-left origins)
6. **API availability** (`OS27` requests without a gate, downloadable models not yet downloaded)

**Always check orientation, environment, AND confidence BEFORE debugging code.** "Nothing detected" on a photo that obviously contains the subject points to orientation first, not lighting.

## Red Flags

Symptoms that indicate Vision-specific issues:

| Symptom | Likely Cause |
|---------|--------------|
| **Nothing detected on a portrait/landscape photo** | **Orientation not passed — handler defaults to `.up`, sees the image sideways** |
| Subject not detected at all | Edge of frame, poor lighting, very small subject |
| Hand landmarks intermittently nil | Hand near edge, parallel to camera, glove/occlusion |
| Body pose skipped frames | Person bent over, upside down, flowing clothing |
| **UI freezes ~1s during processing** | **Vision running on main thread — never run Vision on the main thread** |
| Overlays in wrong position | Coordinate conversion (normalized + lower-left vs top-left) |
| Person segmentation misses people | >4 people in scene (instance mask limit) |
| Low FPS in camera feed | `maximumHandCount` too high, not dropping frames |
| Text not recognized at all | Blurry image, stylized font, wrong recognition level |
| Text misread (wrong characters) | Language correction on for codes or off for prose, wrong `recognitionLanguages` |
| Barcode not detected | Wrong symbology, code too small, glare/reflection |
| DataScanner shows blank screen | Camera access denied, device not supported |
| Document edges not detected | Low contrast, glare |
| Real-time scanning too slow | Processing every frame, region too large |

## Mandatory First Steps

Before investigating code, run these diagnostics:

### Step 0: Verify Orientation

Check this first when you get "nothing detected" on a photo that obviously contains the subject. Built from a `CGImage`, `CIImage` or pixel buffer, `VNImageRequestHandler` and `ImageRequestHandler` assume `.up` when you omit `orientation` (a `CIImage`'s orientation metadata is not applied). A photo shot in portrait or landscape carries EXIF rotation, so without it Vision analyzes a sideways image, and requests that depend on orientation can find nothing. Face-rectangle detection is the exception: since revision 2 it finds faces in any orientation, so with a current revision, look for another cause of a missed face. `.accurate` text recognition also reads sideways text, but its boxes come back in the sideways image's space; `.fast` is likely to miss or misread it. Built from a file URL or encoded `Data`, the handler reads the EXIF orientation itself.

```swift
// ❌ WRONG — handler assumes .up, ignores the photo's EXIF rotation
let handler = VNImageRequestHandler(cgImage: cgImage)

// ✅ CORRECT — derive CGImagePropertyOrientation from the source, then pass it
let cgOrientation = CGImagePropertyOrientation(uiImage.imageOrientation)
let handler = VNImageRequestHandler(cgImage: cgImage, orientation: cgOrientation)
```

**Caveat — never cast raw values.** `UIImage.Orientation` and `CGImagePropertyOrientation` use different raw-value orderings, so `CGImagePropertyOrientation(rawValue: uiImage.imageOrientation.rawValue)` silently produces the wrong rotation. Map the cases explicitly:

```swift
extension CGImagePropertyOrientation {
    init(_ orientation: UIImage.Orientation) {
        switch orientation {
        case .up: self = .up
        case .down: self = .down
        case .left: self = .left
        case .right: self = .right
        case .upMirrored: self = .upMirrored
        case .downMirrored: self = .downMirrored
        case .leftMirrored: self = .leftMirrored
        case .rightMirrored: self = .rightMirrored
        @unknown default: self = .up
        }
    }
}
```

**Consequence for coordinates**: once you pass orientation, Vision returns normalized coordinates in the *oriented* space, so convert overlays against the oriented (display) dimensions — not the raw pixel buffer's width/height. See Pattern 6.

### Step 1: Verify Detection with Diagnostic Code

```swift
let request = VNGenerateForegroundInstanceMaskRequest()  // Or hand/body pose
// Pass orientation — see Step 0. Omitting it defaults to .up.
let handler = VNImageRequestHandler(cgImage: testImage, orientation: cgOrientation)

do {
    try handler.perform([request])

    // results is empty when nothing was found; it is nil only when the request failed
    if let observation = request.results?.first {
        print("✅ Detected, instance count: \(observation.allInstances.count)")
    } else {
        print("⚠️ Request succeeded but found nothing")
    }
} catch {
    print("❌ Request failed: \(error)")
}
```

**Expected output**:
- ✅ Detected → Detection working
- ⚠️ Found nothing → See Decision Tree
- ❌ Request failed → Read the error: an unreadable image, or a model that isn't downloaded (Pattern 1a)

### Step 2: Check Confidence Scores

```swift
// For hand/body pose
if let observation = request.results?.first {
    let allPoints = try observation.recognizedPoints(.all)

    for (key, point) in allPoints {
        print("\(key): confidence \(point.confidence)")

        if point.confidence < 0.3 {
            print("  ⚠️ LOW CONFIDENCE - unreliable")
        }
    }
}
```

**Expected output**:
Rules of thumb; tune them on your own footage.
- Most landmarks > 0.5 confidence → Good detection
- Many landmarks < 0.3 → Poor lighting, occlusion, or edge of frame

### Step 3: Verify Threading

```swift
// Synchronous code only: Thread.current and Thread.isMainThread are unavailable
// from async contexts under Swift 6
print("🧵 Thread: \(Thread.current)")

if Thread.isMainThread {
    print("❌ Running on MAIN THREAD - will block UI!")
} else {
    print("✅ Running on background thread")
}
```

**Expected output**:
- ✅ Background thread → Correct
- ❌ Main thread → Pattern 5a (move the request into a `@concurrent` function)

## Decision Tree

```
Vision not working as expected?
│
├─ No results returned?
│  ├─ From a portrait/landscape photo? → Check Step 0 (orientation) FIRST
│  ├─ Check Step 1 output
│  │  ├─ "Request failed" → See Pattern 1a (API availability)
│  │  ├─ "Found nothing" → See Pattern 1b (nothing detected)
│  │  └─ Found in some frames, not others → See Pattern 1c (edge of frame)
│
├─ Landmarks have nil/low confidence?
│  ├─ Hand pose → See Pattern 2 (hand detection issues)
│  ├─ Body pose → See Pattern 3 (body detection issues)
│  └─ Face detection → See Pattern 4 (face detection issues)
│
├─ UI freezing/slow?
│  ├─ Check Step 3 (threading)
│  │  ├─ Main thread → See Pattern 5a (move to background)
│  │  └─ Background thread → See Pattern 5b (performance tuning)
│
├─ Overlays in wrong position?
│  └─ See Pattern 6 (coordinate conversion)
│
├─ Person segmentation missing people?
│  └─ See Pattern 7 (crowded scenes)
│
├─ VisionKit not working?
│  └─ See Pattern 8 (VisionKit specific)
│
├─ Text recognition issues?
│  ├─ No text detected → See Pattern 9a (image quality)
│  ├─ Wrong characters → See Pattern 9b (language/correction)
│  └─ Too slow → See Pattern 9c (recognition level)
│
├─ Barcode detection issues?
│  ├─ Barcode not detected → See Pattern 10a (symbology/size)
│  └─ Wrong payload → See Pattern 10b (barcode quality)
│
├─ DataScannerViewController issues?
│  ├─ Blank screen → See Pattern 11a (availability check)
│  └─ Items not detected → See Pattern 11b (data types)
│
└─ Document scanning issues?
   ├─ Edges not detected → See Pattern 12a (contrast/shape)
   └─ Perspective wrong → See Pattern 12b (corner points)
```

## Modern Swift Vision API

The patterns below use the legacy `VN*` API (`VNImageRequestHandler`, `VNRequest`, `request.results`) because most existing Vision code uses it. Prefer the modern Swift Vision API — it eliminates two whole classes of bug from this skill: the Y-flip and the off-main-thread mistake.

| Concern | Legacy | Modern |
|---------|------------------|------------------|
| Handler | `VNImageRequestHandler` (class) | `ImageRequestHandler` (Sendable) |
| Request | `VNDetectFaceRectanglesRequest`, `VNRecognizeTextRequest` | `DetectFaceRectanglesRequest`, `RecognizeTextRequest` |
| Results | `request.results` (optional, typed per request subclass), read after `perform` | typed return from `perform` |
| Threading | synchronous `perform`, you queue it off-main | `async perform`, off the main actor by construction |
| Coordinates | `VNImageRectForNormalizedRect` | `NormalizedRect.toImageCoordinates(_:origin:.upperLeft)` |

```swift
// Modern: typed async request, typed results, no manual Y-flip
let handler = ImageRequestHandler(cgImage, orientation: cgOrientation)
let request = DetectFaceRectanglesRequest()
let faces = try await handler.perform(request)  // [FaceObservation]

for face in faces {
    let rect = face.boundingBox.toImageCoordinates(
        imageSize, origin: .upperLeft  // handles bottom-left → top-left flip
    )
}
```

`ImageRequestHandler` still takes `orientation` in its initializer, so Step 0 applies to both APIs.

On watchOS (`watchOS27`) the modern Swift API is the **only** Vision API — legacy `VN*` request classes don't exist there, and the request set is a subset (no text recognition, no pose). See vision-ref.md (Vision on watchOS) before debugging "missing API" errors on the watch.

## Diagnostic Patterns

### Pattern 1a: Request Failed (API Availability)

**Symptom**: build error `'GenerateIterativeSegmentationRequest' is only available in iOS 27.0 or newer`, or `perform` throws on first use

**Root cause**: an `OS27` request used without a gate on a 26 deployment target, or a downloadable-asset request run before its model is downloaded

**Fix**: Gate 27-cycle requests with `if #available(anyAppleOS 27, *)` (the iterative segmentation request is not on watchOS) and give 26 a fallback. Downloadable-asset requests (`GenerateIterativeSegmentationRequest`) fail on first use until the model is downloaded. Don't match on the error: 27 adds `VNErrorResourceUnavailable` and `VNErrorResourceCorrupted`, but the Swift API can throw an opaque error instead. Check `await request.assetStatus` and call `try await request.downloadAssets()` before the first perform.

**Prevention**: Check API availability in `skills/vision-ref.md` before implementing

### Pattern 1b: No Results (Nothing Detected)

**Symptom**: `perform` succeeds and `request.results` is empty

**Diagnostic**:

```swift
// 1. Save debug image to Photos
UIImageWriteToSavedPhotosAlbum(debugImage, nil, nil, nil)

// 2. Inspect visually
// - Is subject too small? (rule of thumb: < 10% of image)
// - Is subject blurry?
// - Poor contrast with background?
```

**Common causes** (check in this order):
- **Orientation not passed** — handler defaults to `.up`, sees a rotated photo sideways (see Step 0). Check this FIRST: it's the cheapest thing to rule out, and camera/library photos carry EXIF rotation.
- Subject too small (crop closer; enlarging the image adds no detail)
- Subject too blurry (increase lighting, stabilize camera; `DetectLensSmudgeRequest` scores how likely it is that the lens itself is smudged)
- Low contrast (subject same color as background)

**Fix**:

```swift
// Crop image to focus on region of interest — keep passing orientation.
// Results are then relative to the crop, not the original image
let croppedImage = cropImage(sourceImage, to: regionOfInterest)
let handler = VNImageRequestHandler(cgImage: croppedImage, orientation: cgOrientation)
```

### Pattern 1c: Edge of Frame Issues

**Symptom**: Subject detected intermittently as object moves across frame

**Root cause**: Partial occlusion when subject touches image edges

**Diagnostic**:

```swift
// Check if subject is near edges
if let observation = request.results?.first {
    // Bounds only need the raw instance-label buffer — no handler or mask generation required
    let bounds = calculateMaskBounds(observation.instanceMask)

    if bounds.minX < 0.1 || bounds.maxX > 0.9 ||
       bounds.minY < 0.1 || bounds.maxY > 0.9 {
        print("⚠️ Subject too close to edge")
    }
}
```

**Fix**:

```swift
// If you cropped the image yourself, widen the crop (and clamp it to the image)
let paddedRect = captureRect.insetBy(dx: -20, dy: -20)

// OR guide user with on-screen overlay
overlayView.addSubview(guideBox)  // Visual boundary
```

### Pattern 2: Hand Pose Issues

**Symptom**: `VNDetectHumanHandPoseRequest` returns nil or low confidence landmarks

**Diagnostic**:

```swift
if let observation = request.results?.first {
    let thumbTip = try? observation.recognizedPoint(.thumbTip)
    let wrist = try? observation.recognizedPoint(.wrist)

    print("Thumb confidence: \(thumbTip?.confidence ?? 0)")
    print("Wrist confidence: \(wrist?.confidence ?? 0)")
}
```

**Common causes**:
| Cause | Confidence Pattern | Fix |
|-------|-------------------|-----|
| Hand near edge | Tips have low confidence | Adjust framing |
| Hand parallel to camera | All landmarks low | Prompt user to rotate hand |
| Gloves/occlusion | Fingers low, wrist high | Remove gloves or change lighting |
| Feet detected as hands | Unexpected hand detected | Ignore hands where you don't expect them; `chirality` can't tell a foot from a hand |
| More hands in view than `maximumHandCount` | A smaller hand is missing | Raise the limit: only the largest hands get landmarks |

**Fix for parallel hand**:

```swift
// Detect and warn user
if avgConfidence < 0.4 {
    showWarning("Rotate your hand toward the camera")
}
```

### Pattern 3: Body Pose Issues

**Symptom**: `VNDetectHumanBodyPoseRequest` skips frames or returns low confidence

**Diagnostic**:

```swift
if let observation = request.results?.first {
    let nose = try? observation.recognizedPoint(.nose)
    let root = try? observation.recognizedPoint(.root)

    if let nosePoint = nose, let rootPoint = root {
        let bodyAngle = atan2(
            nosePoint.location.y - rootPoint.location.y,
            nosePoint.location.x - rootPoint.location.x
        )

        let angleFromVertical = abs(bodyAngle - .pi / 2)

        if angleFromVertical > .pi / 4 {
            print("⚠️ Person bent over or upside down")
        }
    }
}
```

**Common causes**:
| Cause | Solution |
|-------|----------|
| Person bent over | Prompt user to stand upright |
| Upside down (handstand) | Vision does worse on inverted bodies: check each joint's confidence, and skip weak frames or ask for an upright pose |
| Flowing clothing | Wear closer-fitting clothing |
| Person small in the frame | Move closer: Apple advises at least a third of the image height. Or set `regionOfInterest` |
| People overlapping, or a dense crowd | Get one person clear of the others. Person instance segmentation separates up to 4 people but returns masks, not joints |

### Pattern 4: Face Detection Issues

**Symptom**: `VNDetectFaceRectanglesRequest` misses faces or returns wrong count

**Diagnostic**:

```swift
if let faces = request.results {
    print("Detected \(faces.count) faces")

    for face in faces {
        print("Face bounds: \(face.boundingBox)")
        print("Confidence: \(face.confidence)")

        if face.boundingBox.width < 0.1 {
            print("⚠️ Face too small")
        }
    }
}
```

**Common causes**:
- Face too small in the image (rule of thumb: < 10%; crop closer)
- Face turned away (a landmarks request won't help, because it runs the face detector first; use `VNDetectHumanRectanglesRequest` if you only need to know a person is there)
- Poor lighting (increase exposure)

### Pattern 5a: UI Freezing (Main Thread)

**Symptom**: App freezes ~1s when performing Vision request

**Diagnostic** (Step 3 above confirms main thread)

**Red Flag — "run it on the main thread, it's fast"**: a Vision request often takes tens to hundreds of milliseconds, against about 16 ms for a frame at 60 Hz, and longer on older devices. `perform` is synchronous and blocks the calling thread for its full duration. A 1-second main-thread stall is a visible freeze, and a freeze a reviewer hits can be rejected as a bug under Guideline 2.1 — never run Vision on the main thread, regardless of how fast it looks on your dev device. The modern `ImageRequestHandler.perform` is `async`, which keeps this off the main actor by construction (see Modern API note).

**Fix**:

```swift
// BEFORE (wrong)
let request = VNGenerateForegroundInstanceMaskRequest()
try handler.perform([request])  // Blocks UI for the request's full duration

// AFTER (correct): a @concurrent function runs on the concurrent pool, never the main actor
@concurrent
func foregroundMask(in cgImage: CGImage) async throws -> VNInstanceMaskObservation? {
    let handler = VNImageRequestHandler(cgImage: cgImage)
    let request = VNGenerateForegroundInstanceMaskRequest()
    try handler.perform([request])  // blocks a pool thread, not the UI
    return request.results?.first
}

// From @MainActor code: the await suspends, the UI stays live
mask = try await foregroundMask(in: cgImage)
```

A GCD version that builds the handler outside and captures it in `DispatchQueue.global().async`'s `@Sendable` closure draws a non-Sendable capture warning under Swift 6. Building the handler inside a `@concurrent` function avoids the capture and keeps the hop back to the main actor checked by the compiler. With the modern API (`GenerateForegroundInstanceMaskRequest().perform(on: cgImage)`) no wrapper is needed. Which isolation to give the surrounding code (`@concurrent` vs `nonisolated`, what crosses back to the main actor) is covered in axiom-concurrency (skills/swift-concurrency.md).

### Pattern 5b: Performance Issues (Background Thread)

**Symptom**: Already on background thread but still slow / dropping frames

**Diagnostic**:

```swift
let start = CFAbsoluteTimeGetCurrent()

try handler.perform([request])

let elapsed = CFAbsoluteTimeGetCurrent() - start
print("Request took \(elapsed * 1000)ms")

if elapsed > 0.2 {  // Rule of thumb: 200 ms is only 5 requests a second
    print("⚠️ Request too slow for real-time processing")
}
```

**Common causes & fixes**:

| Cause | Fix | Why It Helps |
|-------|-----|------------|
| `maximumHandCount` = 6 (the Revision 1 maximum) | Set to actual need (e.g., 1) | The pose is computed for every detected hand up to this limit |
| Processing every frame | Skip frames (process every 3rd) | The request runs a third as often |
| Full-res camera frames | Capture at a lower resolution, such as 1280x720, if the subject stays large enough | Less memory and less work per frame. Don't add your own resize step: Vision already scales images, so the work is done twice |
| Several `perform` calls per frame | Pass all the requests to one `perform` call; if that is still too slow, alternate them across frames | Vision shares work between requests performed together |
| Frames queueing up behind a slow request | Keep one request in flight and drop frames that arrive meanwhile | Buffers held in a queue starve the camera of new ones |

**Fix for real-time camera**:

```swift
// Skip frames
frameCount += 1
guard frameCount % 3 == 0 else { return }

// OR capture smaller frames (set while configuring the AVCaptureSession)
session.sessionPreset = .hd1280x720

// OR set lower hand count
request.maximumHandCount = 1  // Tracking one hand (default is 2)
```

### Pattern 6: Coordinate Conversion

**Symptom**: UI overlays appear in wrong position

**Diagnostic**:

```swift
// Vision point (lower-left origin, normalized)
let visionPoint = recognizedPoint.location
print("Vision point: \(visionPoint)")  // e.g., (0.5, 0.8)

// Convert to UIKit
let uiX = visionPoint.x * imageWidth
let uiY = (1 - visionPoint.y) * imageHeight  // FLIP Y
print("UIKit point: (\(uiX), \(uiY))")

// Verify overlay
overlayView.center = CGPoint(x: uiX, y: uiY)
```

**Common mistakes**:

```swift
// ❌ WRONG (no Y flip)
let uiPoint = CGPoint(
    x: visionPoint.x * width,
    y: visionPoint.y * height
)

// ❌ WRONG (forgot to scale from normalized)
let uiPoint = CGPoint(
    x: visionPoint.x,
    y: 1 - visionPoint.y
)

// ✅ CORRECT
let uiPoint = CGPoint(
    x: visionPoint.x * width,
    y: (1 - visionPoint.y) * height
)
```

**For bounding boxes, the modern API flips when you pass `origin: .upperLeft`** (the default is `.lowerLeft`); the legacy helper only scales:

```swift
// Legacy: scales normalized rect to pixels; origin stays lower-left, so flip Y yourself for UIKit
let rectInPixels = VNImageRectForNormalizedRect(
    observation.boundingBox, Int(width), Int(height)
)

// Modern: NormalizedRect handles the bottom-left→top-left flip
let rectInPixels = observation.boundingBox.toImageCoordinates(
    CGSize(width: width, height: height), origin: .upperLeft
)
```

**Three non-obvious traps**:
- **Orientation space**: if you passed `orientation` to the handler (Step 0), Vision's normalized coordinates are in the *oriented* image's space. Convert against the oriented (display) width/height, not the raw pixel buffer's.
- **Region of interest**: with `regionOfInterest` set, points and boxes are relative to that region, not the full image. Convert boxes with `VNImageRectForNormalizedRectUsingRegionOfInterest` and points with `VNImagePointForNormalizedPointUsingRegionOfInterest`, or either with `toImageCoordinates(from:imageSize:origin:)` in the Swift API. Barcode revision 1 is the exception and reports full-image boxes.
- **Aspect-fit letterboxing**: when the image is displayed with `.scaledToFit` (`UIView.ContentMode.scaleAspectFit`), it is letterboxed — the image rect is smaller than the view. Compute that rect with `AVMakeRect(aspectRatio:insideRect:)` and convert into *it*, not the full view bounds, or every overlay is offset.

```swift
let imageRect = AVMakeRect(aspectRatio: image.size, insideRect: imageView.bounds)
```

### Pattern 7: Crowded Scenes (>4 People)

**Symptom**: `VNGeneratePersonInstanceMaskRequest` misses people or combines them

**Diagnostic**:

```swift
// Count faces
let faceRequest = VNDetectFaceRectanglesRequest()
try handler.perform([faceRequest])

let faceCount = faceRequest.results?.count ?? 0
print("Detected \(faceCount) faces")

// Person instance segmentation
let personRequest = VNGeneratePersonInstanceMaskRequest()
try handler.perform([personRequest])

let personCount = personRequest.results?.first?.allInstances.count ?? 0
print("Detected \(personCount) people")

if faceCount > 4 && personCount <= 4 {
    print("⚠️ Crowded scene - some people combined or missing")
}
```

**Fix**:

```swift
if faceCount > 4 {
    // Fallback: Use single mask for all people
    let singleMaskRequest = VNGeneratePersonSegmentationRequest()
    try handler.perform([singleMaskRequest])

    // OR guide user
    showWarning("Please reduce number of people in frame (max 4)")
}
```

### Pattern 8: VisionKit Specific Issues

**Symptom**: `ImageAnalysisInteraction` not showing subject lifting UI

**Diagnostic**:

```swift
// 1. Check interaction types
print("Interaction types: \(interaction.preferredInteractionTypes)")

// 2. Check if analysis is set
print("Analysis: \(interaction.analysis != nil ? "set" : "nil")")

// 3. Check if view supports interaction
if let view = interaction.view {
    print("View: \(view)")
} else {
    print("❌ View not set")
}
```

**Common causes**:

| Symptom | Cause | Fix |
|---------|-------|-----|
| No UI appears | `analysis` not set | Call `analyzer.analyze()` and set result |
| UI appears but no subject lifting | Wrong interaction type | Set `.imageSubject` or `.automatic` |
| Text works, but subjects can't be lifted yet | Subject analysis runs separately, after the image has been on screen for a few seconds (iOS) or when the menu first opens (macOS) | Wait before testing it; no code change needed |
| Highlights don't line up with the image | The view isn't a `UIImageView`, so VisionKit assumes the image fills it | Return the image's normalized rect from the delegate's `contentsRect(for:)` |
| Nothing works on one device | No A12 Bionic or later | Check `ImageAnalyzer.isSupported` first |

**Fix**:

```swift
// Ensure analysis is set
let analyzer = ImageAnalyzer()
let analysis = try await analyzer.analyze(image, configuration: config)

interaction.analysis = analysis  // Required!
interaction.preferredInteractionTypes = .imageSubject
```

### Pattern 9a: Text Not Detected (Image Quality)

**Symptom**: `VNRecognizeTextRequest` returns no results or empty strings

**Diagnostic**:

```swift
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate

try handler.perform([request])

if request.results?.isEmpty ?? true {
    print("❌ No text detected")

    // Check image quality
    print("Image size: \(image.size)")
    print("Minimum text height: \(request.minimumTextHeight)")
}

for obs in request.results ?? [] {
    let top = obs.topCandidates(3)
    for candidate in top {
        print("'\(candidate.string)' confidence: \(candidate.confidence)")
    }
}
```

**Common causes**:

| Cause | Symptom | Fix |
|-------|---------|-----|
| Blurry image | No results | Improve lighting, stabilize camera |
| Text too small | No results | Crop closer or use a higher-resolution source; reset `minimumTextHeight` to `0` if raised |
| Stylized font | Misread or no results | Try `.accurate` recognition level |
| Low contrast | Partial results | Improve lighting, increase image contrast |
| Rotated text | No results with `.fast` | Use `.accurate` (handles rotation) |

**Fix for small text**: `minimumTextHeight` defaults to `0.0`, which processes the image at full resolution with no downscaling and recognizes the smallest readable text. If your code raised it, reset it; otherwise crop closer to the text or use a higher-resolution source. Raise it only to trade small-text recall for speed and memory.

```swift
request.minimumTextHeight = 0  // Default: no downscaling, smallest readable text
```

### Pattern 9b: Wrong Characters (Language/Correction)

**Symptom**: Text is detected but characters are wrong (e.g., "C001" → "COOL")

**Diagnostic**:

```swift
// Check all candidates, not just first
for observation in results {
    let candidates = observation.topCandidates(5)
    for (i, candidate) in candidates.enumerated() {
        print("Candidate \(i): '\(candidate.string)' (\(candidate.confidence))")
    }
}
```

**Common causes**:

| Input Type | Problem | Fix |
|------------|---------|-----|
| Serial numbers | Language correction "fixes" them | Disable `usesLanguageCorrection` |
| Product names, technical terms | Misread as common words | Add to `customWords`, which is ignored unless `usesLanguageCorrection` is on |
| Non-English | Wrong language model | Set correct `recognitionLanguages` |
| House numbers | Stylized → misread | Check all candidates, not just top |

**Fix for codes/serial numbers**:

```swift
let request = VNRecognizeTextRequest()
request.usesLanguageCorrection = false  // Don't "fix" codes

// Post-process with domain knowledge. Digits-only fields: in a code that
// contains letters, these swaps corrupt the real ones
func correctDigits(_ text: String) -> String {
    text.replacingOccurrences(of: "O", with: "0")
        .replacingOccurrences(of: "l", with: "1")
        .replacingOccurrences(of: "S", with: "5")
}
```

### Pattern 9c: Text Recognition Too Slow

**Symptom**: Text recognition takes >500ms, real-time camera drops frames

**Diagnostic**:

```swift
let start = CFAbsoluteTimeGetCurrent()
try handler.perform([request])
let elapsed = CFAbsoluteTimeGetCurrent() - start

print("Recognition took \(elapsed * 1000)ms")
print("Recognition level: \(request.recognitionLevel == .fast ? "fast" : "accurate")")
print("Language correction: \(request.usesLanguageCorrection)")
```

**Common causes & fixes**:

| Cause | Fix | Why It Helps |
|-------|-----|---------|
| Using `.accurate` for real-time | Switch to `.fast` | Usually the biggest gain, at the expense of accuracy; try it first. It reads only some Latin-script languages, so check `supportedRecognitionLanguages()` |
| Language correction enabled | Disable for codes | Correction adds processing time |
| Full image processing | Use `regionOfInterest` | Vision reads only that part of the image. Boxes become relative to it (Pattern 6) |
| Processing every frame | Skip frames | Fewer requests to run |

**Fix for real-time**:

```swift
request.recognitionLevel = .fast
request.usesLanguageCorrection = false
request.regionOfInterest = CGRect(x: 0.1, y: 0.3, width: 0.8, height: 0.4)

// Skip frames
frameCount += 1
guard frameCount % 3 == 0 else { return }
```

### Pattern 10a: Barcode Not Detected (Symbology/Size)

**Symptom**: `VNDetectBarcodesRequest` returns no results

**Diagnostic**:

```swift
let request = VNDetectBarcodesRequest()
// Don't specify symbologies to detect all types
try handler.perform([request])

if let results = request.results, !results.isEmpty {
    print("Found \(results.count) barcodes")
    for barcode in results {
        print("Type: \(barcode.symbology)")
        print("Payload: \(barcode.payloadStringValue ?? "nil")")
        print("Bounds: \(barcode.boundingBox)")
    }
} else {
    print("❌ No barcodes detected")
}
```

**Common causes**:

| Cause | Symptom | Fix |
|-------|---------|-----|
| Wrong symbology | Not detected | Don't filter, or add correct type |
| Barcode too small | Not detected | Move camera closer, crop image |
| Glare/reflection | Not detected | Change angle, improve lighting |
| Damaged barcode | Partial/no detection | Clean barcode, improve image |
| Pinned to a deprecated revision (1 or 2) | Missing symbologies, older detection methods | Leave `revision` at its default or pin `VNDetectBarcodesRequestRevision4` |

**Fix for small barcodes**:

```swift
// Crop to barcode region for better detection
let croppedHandler = VNImageRequestHandler(
    cgImage: croppedImage,
    options: [:]
)
```

### Pattern 10b: Wrong Barcode Payload

**Symptom**: Barcode detected but `payloadStringValue` is wrong or nil

**Diagnostic**:

```swift
if let barcode = results.first {
    print("String payload: \(barcode.payloadStringValue ?? "nil")")
    print("Raw payload: \(barcode.payloadData ?? Data())")
    print("Symbology: \(barcode.symbology)")
    print("Confidence: \(barcode.confidence)")
}
```

**Common causes**:

| Cause | Fix |
|-------|-----|
| Binary barcode (not string) | Use `payloadData` instead |
| Damaged code | Re-scan or clean barcode |
| Wrong symbology assumed | Check actual `symbology` value |

### Pattern 11a: DataScanner Blank Screen

**Symptom**: `DataScannerViewController` shows black/blank when presented

**Diagnostic**:

```swift
// Check support first
print("isSupported: \(DataScannerViewController.isSupported)")
print("isAvailable: \(DataScannerViewController.isAvailable)")

// Check camera permission
let status = AVCaptureDevice.authorizationStatus(for: .video)
print("Camera access: \(status.rawValue)")
```

**Common causes**:

| Symptom | Cause | Fix |
|---------|-------|-----|
| `isSupported = false` | No A12 Bionic or later, or running on visionOS | Check before presenting |
| `isAvailable = false` | Camera access not granted, or restricted by Screen Time | Request access if undetermined; if denied, send the user to Settings, because the system won't prompt again |
| Scanner presents but never scans | `startScanning()` not called, or its error hidden by `try?` | Call it after presenting and log the error |
| Scanning stops partway | Scanner became unavailable | Implement `dataScanner(_:becameUnavailableWithError:)` |
| Crash on present | Missing `NSCameraUsageDescription` in Info.plist | Add camera usage description |

**Fix**:

```swift
guard DataScannerViewController.isSupported else {
    showError("Scanning not supported on this device")
    return
}

guard DataScannerViewController.isAvailable else {
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .notDetermined:
        Task {
            if await AVCaptureDevice.requestAccess(for: .video) {
                // Access granted: present the scanner
            }
        }
    case .denied:
        showError("Allow camera access in Settings to scan")  // no second prompt
    default:
        showError("The camera is restricted on this device")
    }
    return
}
```

### Pattern 11b: DataScanner Items Not Detected

**Symptom**: DataScanner shows camera but doesn't recognize items

**Diagnostic**:

```swift
// Check recognized data types
print("Data types: \(scanner.recognizedDataTypes)")

// Add delegate to see what's happening
func dataScanner(_ scanner: DataScannerViewController,
                 didAdd items: [RecognizedItem],
                 allItems: [RecognizedItem]) {
    print("Added \(items.count) items, total: \(allItems.count)")
    for item in items {
        switch item {
        case .text(let text): print("Text: \(text.transcript)")
        case .barcode(let barcode): print("Barcode: \(barcode.payloadStringValue ?? "")")
        @unknown default: break
        }
    }
}
```

**Common causes**:

| Cause | Fix |
|-------|-----|
| Wrong data types | Add correct `.barcode(symbologies:)` or `.text()` |
| Text content type filter | Remove filter or use correct type |
| Camera too close/far | Adjust distance |
| Poor lighting | Improve lighting |

### Pattern 12a: Document Edges Not Detected

**Symptom**: `VNDetectDocumentSegmentationRequest` returns no results

**Diagnostic**:

```swift
let request = VNDetectDocumentSegmentationRequest()
try handler.perform([request])

if let observation = request.results?.first {
    print("Document found at: \(observation.boundingBox), confidence \(observation.confidence)")
    print("Corners: TL=\(observation.topLeft), TR=\(observation.topRight)")
} else {
    print("❌ No document detected")
}
```

**Common causes**:

| Cause | Fix |
|-------|-----|
| Low contrast | Use contrasting background |
| Glare/reflection | Change lighting angle |
| Document fills frame | Need some background visible |
| Quadrilateral found with no document in view | Check `confidence`: a blank image can return a low-confidence result |

**Fix**: Use VNDocumentCameraViewController for guided user experience with live feedback.

### Pattern 12b: Perspective Correction Wrong

**Symptom**: Document extracted but distorted

**Diagnostic**:

```swift
// Verify corner order
print("TopLeft: \(observation.topLeft)")
print("TopRight: \(observation.topRight)")
print("BottomLeft: \(observation.bottomLeft)")
print("BottomRight: \(observation.bottomRight)")

// Check if corners are in expected positions
// TopLeft should have larger Y than BottomLeft (Vision uses lower-left origin)
```

**Common causes**:

| Cause | Fix |
|-------|-----|
| Corners passed to the wrong filter keys | Map each named corner (`topLeft`, `topRight`, `bottomRight`, `bottomLeft`) to the matching `CIPerspectiveCorrection` key after scaling to pixels |
| Coordinate system | Convert normalized to pixel coordinates |
| Filter parameters wrong | Check CIPerspectiveCorrection parameters |

**Fix**:

```swift
// Scale normalized to image coordinates
func scaled(_ point: CGPoint, to size: CGSize) -> CGPoint {
    CGPoint(x: point.x * size.width, y: point.y * size.height)
}
```

## Production Crisis Scenario

**Situation**: App Store review rejected for "app freezes when tapping analyze button"

**Triage**:
1. Confirm Vision running on main thread → Pattern 5a
2. Verify on older device (iPhone 12) → Freezes
3. Check profiling: 800ms on main thread

**Fix**:
```swift
@IBAction func analyzeTapped(_ sender: UIButton) {
    showLoadingIndicator()

    Task {
        let mask = try? await foregroundMask(in: cgImage)  // Pattern 5a
        hideLoadingIndicator()
        updateUI(with: mask)
    }
}
```

**Communicate to PM**:
"App Store rejection due to Vision processing on main thread. Fixed by moving the request off the main thread. Testing on iPhone 12 confirms fix. Safe to resubmit."

## Quick Reference Table

| Symptom | Likely Cause | First Check | Pattern |
|---------|--------------|-------------|---------|
| Nothing detected on a photo | Orientation defaults to `.up` | Step 0 (orientation) | 1b |
| No results | Nothing detected | Step 1 output | 1b/1c |
| Intermittent detection | Edge of frame | Subject position | 1c |
| Hand missing landmarks | Low confidence | Step 2 (confidence) | 2 |
| Body pose skipped | Person bent over | Body angle | 3 |
| UI freezes | Main thread | Step 3 (threading) | 5a |
| Slow processing | Performance tuning | Request timing | 5b |
| Wrong overlay position | Coordinates | Print points | 6 |
| Missing people (>4) | Crowded scene | Face count | 7 |
| VisionKit no UI | Analysis not set | Interaction state | 8 |
| Text not detected | Image quality | Results count | 9a |
| Wrong characters | Language settings | Candidates list | 9b |
| Text recognition slow | Recognition level | Timing | 9c |
| Barcode not detected | Symbology/size | Results dump | 10a |
| Wrong barcode payload | Damaged/binary | Payload data | 10b |
| DataScanner blank | Availability | isSupported/isAvailable | 11a |
| DataScanner no items | Data types | recognizedDataTypes | 11b |
| Document edges missing | Contrast/shape | Results check | 12a |
| Perspective wrong | Corner order | Corner positions | 12b |

## Resources

**WWDC**: 2017-506, 2018-716, 2018-717, 2019-234, 2021-10040, 2021-10041, 2022-10024, 2022-10025, 2022-10026, 2025-272, 2023-10048, 2023-10176, 2020-10653, 2024-10163, 2026-237

**Docs**: /vision, /vision/vnrecognizetextrequest, /visionkit

**Skills**: skills/vision-framework.md, skills/vision-ref.md, axiom-concurrency (skills/swift-concurrency.md)
