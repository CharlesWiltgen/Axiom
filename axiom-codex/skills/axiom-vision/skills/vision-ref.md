# Vision Framework API Reference

Comprehensive reference for Vision framework computer vision: subject segmentation, hand/body pose detection, person detection, face analysis, text recognition (OCR), barcode detection, document scanning, Visual Intelligence integration, and the 27-cycle additions (tap-to-segment, Vision on watchOS, Foundation Models tools).

## When to Use This Reference

- **Implementing subject lifting** using VisionKit or Vision
- **Detecting hand/body poses** for gesture recognition or fitness apps
- **Segmenting people** from backgrounds or separating multiple individuals
- **Face detection and landmarks** for AR effects or authentication
- **Combining Vision APIs** to solve complex computer vision problems
- **Looking up specific API signatures** and parameter meanings
- **Recognizing text** in images (OCR) with VNRecognizeTextRequest
- **Detecting barcodes** and QR codes with VNDetectBarcodesRequest
- **Building live scanners** with DataScannerViewController
- **Scanning documents** with VNDocumentCameraViewController
- **Extracting structured document data** with RecognizeDocumentsRequest
- **Integrating with Visual Intelligence** — camera/screenshot search surfacing your app's content (`iPadOS27`/`macOS27` for iPad and Mac)
- **Tap-to-segment any object** with GenerateIterativeSegmentationRequest `OS27`
- **Using Vision on watchOS** `watchOS27`
- **Giving Foundation Models vision tools** (BarcodeReaderTool, OCRTool) `OS27`

**Related skills**: See `skills/vision-framework.md` for decision trees and patterns, `skills/vision-diag.md` for troubleshooting

## Vision Framework Overview

Vision provides computer vision algorithms for still images and video:

**Core workflow**:
1. Create request (e.g., `VNDetectHumanHandPoseRequest()`)
2. Create handler with image (`VNImageRequestHandler(cgImage: image)`)
3. Perform request (`try handler.perform([request])`)
4. Access observations from `request.results`

**Coordinate system**: Lower-left origin, normalized (0.0-1.0) coordinates

**Performance**: Run on background queue - resource intensive, blocks UI if on main thread

## Request Handlers

Vision provides two request handlers for different scenarios.

### VNImageRequestHandler

Analyzes a **single image**. Initialize with the image, perform requests against it, discard.

```swift
let handler = VNImageRequestHandler(cgImage: image)
try handler.perform([request1, request2])  // Multiple requests, one image
```

**Initialize with**: `CGImage`, `CIImage`, `CVPixelBuffer`, `CMSampleBuffer`, `Data`, or `URL`

**Rule**: One handler per image. Reusing a handler with a different image is unsupported.

### VNSequenceRequestHandler

Analyzes a **sequence of frames** (video, camera feed). Initialize empty, pass each frame to `perform()`. Tracking requests need it: it caches their state from frame to frame.

```swift
let sequenceHandler = VNSequenceRequestHandler()

// In your camera/video frame callback:
func processFrame(_ pixelBuffer: CVPixelBuffer) throws {
    try sequenceHandler.perform([trackingRequest], on: pixelBuffer)
    // Seed the next frame with this frame's result
    if let tracked = trackingRequest.results?.first as? VNDetectedObjectObservation {
        trackingRequest.inputObservation = tracked
    }
}
```

**Rule**: Create once, reuse across frames. Releasing it ends the tracking sequence.

### When to Use Which

| Use Case | Handler |
|----------|---------|
| Single photo or screenshot | `VNImageRequestHandler` |
| Tracking an object or rectangle across video frames | One `VNSequenceRequestHandler` |
| Stateful request across video frames (trajectories, person segmentation) | Either; reuse the **request** |
| Per-frame request on video (2D body or hand pose) | `VNImageRequestHandler` per frame |
| One-off analysis of a CVPixelBuffer | `VNImageRequestHandler` |

### Requests That Carry State Across Frames

Only these requests build state from frame to frame, and they keep it in different places:
- **In the request**: `VNStatefulRequest` subclasses — `VNGeneratePersonSegmentationRequest` (may reuse previous masks for temporal stability; Apple describes this for the `.fast` level), `VNDetectHumanBodyPose3DRequest`, `VNDetectTrajectoriesRequest`, `VNTrackOpticalFlowRequest`, and the `VNTrack…ImageRegistrationRequest` pair. Create one request and perform it on every frame, with either handler. The Swift equivalents are classes and are reused the same way.
- **In the handler**: `VNTrackingRequest` subclasses — `VNTrackObjectRequest`, `VNTrackRectangleRequest`. Reuse one `VNSequenceRequestHandler`. The Swift API has no sequence handler: `TrackObjectRequest` and `TrackRectangleRequest` are stateful classes too, so create one per tracked object and perform it on every frame.

Trajectory detection also needs timestamps, so pass it `CMSampleBuffer`s; a plain pixel buffer throws `VNErrorTimeStampNotFound`.

2D body pose, hand pose, person instance masks and document segmentation are plain `VNImageBasedRequest`s with no inter-frame state. Apple runs `VNDetectHumanBodyPoseRequest` on camera frames with a `VNImageRequestHandler` per frame (WWDC 2020-10043).

### Common Mistake

Creating a stateful request inside the frame callback discards the state it builds: person segmentation loses its temporal stability, and trajectories are never found.

```swift
// Wrong — a new request starts over every frame
func processFrame(_ buffer: CMSampleBuffer) throws {
    let request = VNGeneratePersonSegmentationRequest()
    try VNImageRequestHandler(cmSampleBuffer: buffer).perform([request])
}

// Right — one request for the whole sequence; a new image handler per frame is fine
let segmentationRequest = VNGeneratePersonSegmentationRequest()
func processFrame(_ buffer: CMSampleBuffer) throws {
    try VNImageRequestHandler(cmSampleBuffer: buffer).perform([segmentationRequest])
}
```

## Subject Segmentation APIs

### VNGenerateForegroundInstanceMaskRequest

Generates class-agnostic instance mask of foreground objects (people, pets, buildings, food, shoes, etc.)

#### Basic Usage

```swift
let handler = ImageRequestHandler(image)

guard let observation = try await handler.perform(GenerateForegroundInstanceMaskRequest()) else {
    return
}
```

#### InstanceMaskObservation

**allInstances**: `IndexSet` containing all foreground instance indices (excludes background 0)

**allInstancesMask**: `PixelBufferObservation` holding the UInt8 label buffer (0 = background, 1+ = instance indices). Read a single label with `pixel(at:)` (takes a `NormalizedPoint`, returns `Float`) or scan the whole buffer — on 27 via the new `pixelBuffer` property (`CVReadOnlyPixelBuffer`, `OS27`) and `pixelBuffer.withUnsafeBuffer`; on 26 via `withUnsafePointer(_:)`, which the 27 SDK deprecates for every deployment target, so expect a warning. There is no mutable `CVPixelBuffer` accessor.

**instanceAtPoint(_:)**: Takes a `NormalizedPoint` and returns the `IndexSet` of instances at that point. Modern `InstanceMaskObservation` only. (For raw label lookup you can instead use `allInstancesMask.pixel(at:)` — see below.)

```swift
// Center of image; returns an IndexSet (empty = background)
let instances = observation.instanceAtPoint(NormalizedPoint(x: 0.5, y: 0.5))

if instances.isEmpty {
    print("Background tapped")
} else {
    print("Instances \(instances) tapped")
}
```

#### Generating Masks

Three throwing methods generate output from the selected instances. The first two require the request handler that performed the request (`ImageRequestHandler`; the legacy `VNInstanceMaskObservation` versions take a `VNImageRequestHandler`).

**generateScaledMask(for:scaledToImageFrom:)** → soft segmentation mask

Parameters:
- `for`: `IndexSet` of instances to include
- `scaledToImageFrom`: the request handler that performed the request

Returns: single-channel floating-point `CVPixelBuffer` (soft mask) at the input image's resolution. No crop option — use it for compositing.

**generateMaskedImage(for:imageFrom:croppedToInstancesExtent:)** → masked image

Parameters:
- `for`: `IndexSet` of instances to include
- `imageFrom`: the request handler that performed the request
- `croppedToInstancesExtent`: `false` (default) = full image; `true` = tight crop around the selected instances

Returns: the masked **image** as a `CVPixelBuffer`, optionally cropped.

**generateMask(for:)** → handler-free low-resolution mask (legacy: `generateMask(forInstances:)`)

Returns a mask at the resolution the analysis ran at, not upscaled to the image, without needing a handler. For input-resolution scaling use `generateScaledMask(for:scaledToImageFrom:)` instead.

```swift
// All instances, soft mask at input resolution (handler in scope)
let mask = try observation.generateScaledMask(
    for: observation.allInstances,
    scaledToImageFrom: handler
)

// Single instance, masked image cropped to its extent
let instances = IndexSet(integer: 1)
let croppedImage = try observation.generateMaskedImage(
    for: instances,
    imageFrom: handler,
    croppedToInstancesExtent: true
)
```

#### Instance Mask Hit Testing

The simplest path is `instanceAtPoint(_:)`, which maps a `NormalizedPoint` straight to an `IndexSet`. To read the raw label yourself, the `allInstancesMask` (`PixelBufferObservation`) gives you `pixel(at:)` for a single point; for whole-buffer scans use `withUnsafePointer(_:)` pre-27, or `pixelBuffer.withUnsafeBuffer` on 27 (`pixelBuffer` is the `OS27` read-only buffer accessor).

```swift
let labelMask = observation.allInstancesMask  // PixelBufferObservation

// Single point: read the label directly (returns Float; 0 = background)
let label = labelMask.pixel(at: NormalizedPoint(x: normalizedX, y: normalizedY))

let instances = label == 0
    ? observation.allInstances
    : IndexSet(integer: Int(label))

// Whole buffer: scan all labels via the unsafe pointer (pre-27;
// on 27 use labelMask.pixelBuffer.withUnsafeBuffer instead)
labelMask.withUnsafePointer { raw in
    let first = raw.load(fromByteOffset: 0, as: UInt8.self)
    // ... iterate label bytes as needed
    _ = first
}
```

## VisionKit Subject Lifting

### ImageAnalysisInteraction (iOS)

Adds system-like subject lifting UI to views:

```swift
let interaction = ImageAnalysisInteraction()
interaction.preferredInteractionTypes = .imageSubject  // Or .automatic
imageView.addInteraction(interaction)
// Nothing appears until you set interaction.analysis (see ImageAnalyzer below)
```

**Interaction types**:
- `.automatic`: Subject lifting + Live Text + data detectors
- `.imageSubject`: Subject lifting only (no interactive text)
- `.automaticTextOnly`: Live Text + data detectors, without subject lifting

Subject lifting becomes available after the image has been on screen for a few seconds, separately from `analyze(_:configuration:)`. In a view other than `UIImageView`, return the image's normalized rect from the delegate's `contentsRect(for:)`, or highlights won't line up.

### ImageAnalysisOverlayView (macOS)

```swift
let overlayView = ImageAnalysisOverlayView()
overlayView.preferredInteractionTypes = .imageSubject
nsView.addSubview(overlayView)
// Set overlayView.analysis; on macOS, analyze(_:orientation:configuration:) takes an orientation
```

### Programmatic Access

#### ImageAnalyzer

```swift
let analyzer = ImageAnalyzer()
let configuration = ImageAnalyzer.Configuration([.text, .visualLookUp])

let analysis = try await analyzer.analyze(image, configuration: configuration)
```

#### ImageAnalysisInteraction (subjects)

Subject APIs live on `ImageAnalysisInteraction` (a `@MainActor` `UIInteraction`), NOT on the `ImageAnalysis` returned by `analyzer.analyze(...)`. The `ImageAnalysis` result only exposes `transcript` and `hasResults(for:)`.

**subjects**: `Set<ImageAnalysisInteraction.Subject>` - All subjects in image (async — read with `await`)

**highlightedSubjects**: `Set<ImageAnalysisInteraction.Subject>` - Currently highlighted (user long-pressed)

**subject(at:)**: Async lookup of subject at a point (returns `nil` if none)

**image(for:)**: Async composite of the given subjects

```swift
// Get all subjects (Set — cannot subscript by Int). `subjects` is async.
let subjects = await interaction.subjects

// Look up subject at tap
if let subject = await interaction.subject(at: tapPoint) {
    // Process subject
}

// Change highlight state (take first two safely)
interaction.highlightedSubjects = Set(subjects.prefix(2))
```

#### Subject Struct

The type is `ImageAnalysisInteraction.Subject` (nested on the interaction).

**image**: `UIImage` - Extracted subject with transparency, a nonisolated `async throws` getter. Under Swift 6, `try await subject.image` fails to compile from the main actor (`ImageAnalysisInteraction` is `@MainActor`), because the non-Sendable `Subject` cannot leave it. Use `interaction.image(for:)` instead.

**bounds**: `CGRect` - Subject boundaries relative to the interaction view's bounds; `.zero` until the interaction is added to a view (`@MainActor`-isolated)

```swift
// Single subject image
let subjectImage = try await interaction.image(for: [subject])

// Composite multiple subjects
let compositeImage = try await interaction.image(for: [subject1, subject2])
```

**Out-of-process**: VisionKit analysis happens out-of-process (performance benefit, image size limited)

## Person Segmentation APIs

### VNGeneratePersonSegmentationRequest

Returns single mask containing **all people** in image:

```swift
let request = VNGeneratePersonSegmentationRequest()
// qualityLevel defaults to .accurate (photos); use .balanced or .fast for video
try handler.perform([request])

guard let observation = request.results?.first else {
    return
}

let personMask = observation.pixelBuffer  // CVPixelBuffer
```

### VNGeneratePersonInstanceMaskRequest

Returns **separate masks for up to 4 people**:

```swift
let handler = ImageRequestHandler(image)

guard let observation = try await handler.perform(GeneratePersonInstanceMaskRequest()) else {
    return
}

// Same InstanceMaskObservation API as foreground instance masks
let allPeople = observation.allInstances  // Up to 4 people (1-4)

// Get mask for person 1
let person1Mask = try observation.generateScaledMask(
    for: IndexSet(integer: 1),
    scaledToImageFrom: handler
)
```

**Limitations**:
- Segments up to 4 people
- With >4 people: may miss people or combine them (typically background people)
- Use `VNDetectFaceRectanglesRequest` to count faces if you need to handle crowded scenes

## Iterative Segmentation (Tap-to-Segment) `OS27`

`GenerateIterativeSegmentationRequest` segments **any object the user selects** — by tap, bounding box, or scribble/lasso — and refines the mask interactively. Modern Swift API; not available on watchOS. Apple ships a tap-to-segment sample app (WWDC 2026-237).

### Seeding and Refining

```swift
let handler = ImageRequestHandler(image)
let request = GenerateIterativeSegmentationRequest(seedPoint: point)  // NormalizedPoint
let observation = try await handler.perform(request)  // PixelBufferObservation?
let mask = observation?.pixelBuffer  // CVReadOnlyPixelBuffer (or try .cgImage)

// Refine: include the plate, exclude the cup — then perform again
try request.addIncludedPoint(platePoint)
try request.addExcludedPoint(cupPoint)
let refined = try await handler.perform(request)
```

Seed initializers (each takes an optional trailing `Revision` argument):

| Initializer | Use for |
|-------------|---------|
| `init(seedPoint: NormalizedPoint)` | Simple objects — single tap |
| `init(seedBox: NormalizedRect)` | Multiple or complex objects — drawn bounding box |
| `init(seedScribbleBuffer: CVReadOnlyPixelBuffer)` | Lasso or scribble strokes drawn by the user |

- `qualityLevel` — `.fast` / `.balanced` / `.accurate`
- Result is `PixelBufferObservation?` — pixels in the mask belong to the selected object
- Coordinates are normalized (0–1) with **lower-left origin** — the same conversion gotchas as every Vision request
- Refinement points are limited: 13 in total after a point or scribble seed (a seed point counts), 11 after a box. Past the limit the `add…Point` methods throw
- Scribble/lasso strokes must be at least **1% of the image width** wide; thinner strokes degrade results

### Model Download (DownloadableAssetsRequest)

The segmentation model is not on-device by default — **first use requires a download**. `GenerateIterativeSegmentationRequest` is the first request conforming to the new `DownloadableAssetsRequest` protocol (`OS27`):

```swift
switch await request.assetStatus {  // DownloadableAssetsRequestStatus
case .notReady:
    try await request.downloadAssets()  // or downloadAssets(progress: consuming Subprogress)
case .downloading:
    return  // download in flight: retry after it finishes
case .ready:
    break
case .error(let error):
    throw error  // surface or retry the download
@unknown default:
    break
}
```

Performing without the model downloaded fails. The legacy `VNError` domain adds `VNErrorResourceUnavailable` and `VNErrorResourceCorrupted` in 27, but the Swift API can throw an opaque error instead, so check `assetStatus` before the first perform rather than matching on the error.

## Hand Pose Detection

### VNDetectHumanHandPoseRequest

Detects **21 hand landmarks** per hand:

```swift
let request = VNDetectHumanHandPoseRequest()
request.maximumHandCount = 2  // Default: 2, increase if needed

let handler = VNImageRequestHandler(cgImage: image)
try handler.perform([request])

for observation in request.results ?? [] {
    // Process each hand
}
```

**Performance note**: `maximumHandCount` affects latency. Pose computed only for the largest hands in the image, up to the maximum. Set to lowest acceptable value.

**Create ML classifiers**: the hand model in the 26 releases places joints differently from the earlier one. Retrain a hand pose or hand action classifier that was trained on the older output.

### Hand Landmarks (21 points)

**Wrist**: 1 landmark

**Thumb** (4 landmarks):
- `.thumbTip`
- `.thumbIP` (interphalangeal joint)
- `.thumbMP` (metacarpophalangeal joint)
- `.thumbCMC` (carpometacarpal joint)

**Fingers** (4 landmarks each):
- Tip (`.indexTip`, `.middleTip`, `.ringTip`, `.littleTip`)
- DIP (distal interphalangeal joint)
- PIP (proximal interphalangeal joint)
- MCP (metacarpophalangeal joint)

### Group Keys

Access landmark groups:

| Group Key | Points |
|-----------|--------|
| `.all` | All 21 landmarks |
| `.thumb` | 4 thumb joints |
| `.indexFinger` | 4 index finger joints |
| `.middleFinger` | 4 middle finger joints |
| `.ringFinger` | 4 ring finger joints |
| `.littleFinger` | 4 little finger joints |

```swift
// Get all points
let allPoints = try observation.recognizedPoints(.all)

// Get index finger points only
let indexPoints = try observation.recognizedPoints(.indexFinger)

// Get specific point
let thumbTip = try observation.recognizedPoint(.thumbTip)
let indexTip = try observation.recognizedPoint(.indexTip)

// Check confidence
guard thumbTip.confidence > 0.5 else { return }

// Access location (normalized coordinates, lower-left origin)
let location = thumbTip.location  // CGPoint
```

### Gesture Recognition Example (Pinch)

```swift
let thumbTip = try observation.recognizedPoint(.thumbTip)
let indexTip = try observation.recognizedPoint(.indexTip)

guard thumbTip.confidence > 0.5, indexTip.confidence > 0.5 else {
    return
}

let distance = hypot(
    thumbTip.location.x - indexTip.location.x,
    thumbTip.location.y - indexTip.location.y
)

let isPinching = distance < 0.05  // Normalized threshold
```

### Chirality (Handedness)

```swift
let chirality = observation.chirality  // .left or .right or .unknown
```

## Body Pose Detection

### VNDetectHumanBodyPoseRequest (2D)

Detects **19 body landmarks** (2D normalized coordinates):

```swift
let request = VNDetectHumanBodyPoseRequest()
try handler.perform([request])

for observation in request.results ?? [] {
    // Process each person
}
```

**Body and hands together**: the Swift `DetectHumanBodyPoseRequest` also detects hands (`detectsHands`, on by default) and returns them as `leftHand` and `rightHand` on each observation. Set it to `false` if you need only the body.

### Body Landmarks (19 points)

**Face** (5 landmarks):
- `.nose`, `.leftEye`, `.rightEye`, `.leftEar`, `.rightEar`

**Arms** (6 landmarks):
- Left: `.leftShoulder`, `.leftElbow`, `.leftWrist`
- Right: `.rightShoulder`, `.rightElbow`, `.rightWrist`

**Torso** (6 landmarks):
- `.neck` (between shoulders)
- `.leftShoulder`, `.rightShoulder` (also in arm groups)
- `.leftHip`, `.rightHip`
- `.root` (between hips)

**Legs** (6 landmarks):
- Left: `.leftHip`, `.leftKnee`, `.leftAnkle`
- Right: `.rightHip`, `.rightKnee`, `.rightAnkle`

**Note**: Shoulders and hips appear in multiple groups

### Group Keys (Body)

| Group Key | Points |
|-----------|--------|
| `.all` | All 19 landmarks |
| `.face` | 5 face landmarks |
| `.leftArm` | shoulder, elbow, wrist |
| `.rightArm` | shoulder, elbow, wrist |
| `.torso` | neck, shoulders, hips, root |
| `.leftLeg` | hip, knee, ankle |
| `.rightLeg` | hip, knee, ankle |

```swift
// Get all body points
let allPoints = try observation.recognizedPoints(.all)

// Get left arm only
let leftArmPoints = try observation.recognizedPoints(.leftArm)

// Get specific joint
let leftWrist = try observation.recognizedPoint(.leftWrist)
```

### VNDetectHumanBodyPose3DRequest (3D)

Returns **3D skeleton with 17 joints** in meters (real-world coordinates), for the most prominent person only:

```swift
let request = VNDetectHumanBodyPose3DRequest()
try handler.perform([request])

guard let observation = request.results?.first else {
    return
}

// Get 3D joint position
let leftWrist = try observation.recognizedPoint(.leftWrist)
let position = leftWrist.position  // simd_float4x4 matrix
let localPosition = leftWrist.localPosition  // Relative to parent joint
```

**3D Body Landmarks** (17 joints, `VNHumanBodyPose3DObservation.JointName`): root, spine, centerShoulder, centerHead, topHead, plus left/right shoulder, elbow, wrist, hip, knee, ankle. The 3D skeleton is NOT the 2D set minus ears — it omits the 2D face/head joints (nose, eyes, ears, neck) and adds spine, centerShoulder, centerHead, topHead. (2D set = 19 joints via `VNHumanBodyPoseObservation.JointName`.)

#### 3D Observation Properties

**bodyHeight**: Estimated height in meters
- With LiDAR depth: Measured height
- Otherwise: Reference height (1.8m), not a measurement of this person

**heightEstimation**: `.measured` or `.reference`

**cameraOriginMatrix**: `simd_float4x4` camera position/orientation relative to subject

**pointInImage(\_:)**: Project 3D joint back to 2D image coordinates

```swift
let wrist2D = try observation.pointInImage(.leftWrist)
```

#### 3D Point Classes

**VNPoint3D**: Base class with `simd_float4x4` position matrix

**VNRecognizedPoint3D**: Adds identifier (joint name)

**VNHumanBodyRecognizedPoint3D**: Adds `localPosition` and `parentJoint`

```swift
// Position relative to skeleton root (center of hip)
let modelPosition = leftWrist.position

// Position relative to parent joint (left elbow)
let relativePosition = leftWrist.localPosition
```

#### Depth Input

Vision accepts depth data alongside images:

```swift
// From AVDepthData
let handler = VNImageRequestHandler(
    cvPixelBuffer: imageBuffer,
    depthData: depthData,
    orientation: orientation
)

// From file (automatic depth extraction)
let handler = VNImageRequestHandler(url: imageURL)  // Depth auto-fetched
```

**Depth formats**: Disparity or Depth (interchangeable via AVFoundation)

**LiDAR**: Use in live capture sessions for accurate scale/measurement

## Face Detection & Landmarks

### VNDetectFaceRectanglesRequest

Detects face bounding boxes:

```swift
let request = VNDetectFaceRectanglesRequest()
try handler.perform([request])

for observation in request.results ?? [] {
    let faceBounds = observation.boundingBox  // Normalized rect
}
```

### VNDetectFaceLandmarksRequest

Detects face with detailed landmarks:

```swift
let request = VNDetectFaceLandmarksRequest()
try handler.perform([request])

for observation in request.results ?? [] {
    if let landmarks = observation.landmarks {
        let leftEye = landmarks.leftEye
        let nose = landmarks.nose
        let leftPupil = landmarks.leftPupil
    }
}
```

**Revisions**: For the `VN` class, Revision 3 is current and the default (the Swift `DetectFaceLandmarksRequest` goes to `.revision4`, `OS27`). Revisions 1–3 all produce the 65-point constellation; Revision 3 adds the 76-point one (`request.constellation = .constellation76Points`). Revision 1 is deprecated.

## Person Detection

### VNDetectHumanRectanglesRequest

Detects human bounding boxes. `upperBodyOnly` defaults to `true`; set it to `false` for the full body:

```swift
let request = VNDetectHumanRectanglesRequest()
request.upperBodyOnly = false  // Default: true (upper body only)
try handler.perform([request])

for observation in request.results ?? [] {
    let humanBounds = observation.boundingBox  // Normalized rect
}
```

**Use case**: You need to know where people are, not their joints

## CoreImage Integration

### CIBlendWithMask Filter

Composite subject on new background using Vision mask:

```swift
// 1. Get mask from Vision (`handler` is the ImageRequestHandler that performed the request)
let handler = ImageRequestHandler(sourceImage)
guard let observation = try await handler.perform(GenerateForegroundInstanceMaskRequest()) else { return }
let visionMask = try observation.generateScaledMask(
    for: observation.allInstances,
    scaledToImageFrom: handler
)

// 2. Convert to CIImage
let maskImage = CIImage(cvPixelBuffer: visionMask)

// 3. Apply filter
let filter = CIFilter(name: "CIBlendWithMask")!
filter.setValue(CIImage(cgImage: sourceImage), forKey: kCIInputImageKey)  // a CGImage here crashes
filter.setValue(maskImage, forKey: kCIInputMaskImageKey)
filter.setValue(newBackground, forKey: kCIInputBackgroundImageKey)

let output = filter.outputImage  // Composited result
```

**Parameters**:
- **Input image**: Original image to mask
- **Mask image**: Vision's soft segmentation mask
- **Background image**: New background (or empty image for transparency)

**HDR preservation**: CoreImage preserves high dynamic range from input (Vision/VisionKit output is SDR)

## Text Recognition APIs

### VNRecognizeTextRequest

Recognizes text in images with configurable accuracy/speed trade-off.

#### Basic Usage

```swift
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate  // Or .fast
request.recognitionLanguages = ["en-US", "de-DE"]  // Order matters
request.usesLanguageCorrection = true

let handler = VNImageRequestHandler(cgImage: image)
try handler.perform([request])

for observation in request.results ?? [] {
    // Get top candidates
    let candidates = observation.topCandidates(3)
    let bestText = candidates.first?.string ?? ""
}
```

#### Recognition Levels

| Level | Performance | Accuracy | Best For |
|-------|-------------|----------|----------|
| `.fast` | Real-time | Good | Camera feed, large text, signs |
| `.accurate` | Slower | Excellent | Documents, receipts, handwriting |

**Fast path**: Character-by-character recognition (finds characters, then reads them with a small model). Latin-script languages only

**Accurate path**: Full-line ML recognition (Neural Network → Line/Word Recognition)

#### Properties

| Property | Type | Description |
|----------|------|-------------|
| `recognitionLevel` | `VNRequestTextRecognitionLevel` | `.fast` or `.accurate` |
| `recognitionLanguages` | `[String]` | Language identifiers such as `en-US`, order = priority |
| `usesLanguageCorrection` | `Bool` | Use language model for correction (default `true`) |
| `customWords` | `[String]` | Domain-specific vocabulary; ignored when `usesLanguageCorrection` is `false` |
| `automaticallyDetectsLanguage` | `Bool` | Auto-detect language (default `false`; set `recognitionLanguages` instead when you know them) |
| `minimumTextHeight` | `Float` | Min text height as fraction of image (0-1) |
| `revision` | `Int` | API version (affects supported languages) |

#### Language Support

```swift
// Check supported languages for the request's current settings (level, revision)
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
let languages = try request.supportedRecognitionLanguages()
```

**Language correction**: Improves accuracy but takes processing time. Disable for codes/serial numbers.

**Custom words**: Add domain-specific vocabulary for better recognition (medical terms, product names). They work through language correction, so keep it on; Chinese supports neither.

#### VNRecognizedTextObservation

**boundingBox**: Normalized rect containing recognized text

**topCandidates(_:)**: Returns `[VNRecognizedText]` ordered by confidence

#### VNRecognizedText

| Property | Type | Description |
|----------|------|-------------|
| `string` | `String` | Recognized text |
| `confidence` | `VNConfidence` | 0.0-1.0 |
| `boundingBox(for:)` | `VNRectangleObservation?` | Box for substring range |

```swift
// Get bounding box for substring
let text = candidate.string
if let range = text.range(of: "invoice") {
    let box = try candidate.boundingBox(for: range)
}
```

## Barcode Detection APIs

### VNDetectBarcodesRequest

Detects and decodes barcodes and QR codes.

#### Basic Usage

```swift
let request = VNDetectBarcodesRequest()
request.symbologies = [.qr, .ean13, .code128]  // Specific codes

let handler = VNImageRequestHandler(cgImage: image)
try handler.perform([request])

for barcode in request.results ?? [] {
    let payload = barcode.payloadStringValue
    let type = barcode.symbology
    let bounds = barcode.boundingBox
}
```

#### Symbologies

**1D Barcodes**:
- `.codabar`
- `.code39`, `.code39Checksum`, `.code39FullASCII`, `.code39FullASCIIChecksum`
- `.code93`, `.code93i`
- `.code128`
- `.ean8`, `.ean13`
- `.gs1DataBar`, `.gs1DataBarExpanded`, `.gs1DataBarLimited`
- `.i2of5`, `.i2of5Checksum`
- `.itf14`
- `.msiPlessey`
- `.upce`

**2D Codes**:
- `.aztec`
- `.dataMatrix`
- `.microPDF417`
- `.microQR`
- `.pdf417`
- `.qr`

**Performance**: Specifying fewer symbologies = faster detection

#### Revisions

`VNDetectBarcodesRequestRevision4` is current and is the default when you link the current SDK: more symbologies, better accuracy, supplemental payloads and inverted-color codes; observations may fall outside image bounds. Revisions 1 and 2 are deprecated; don't pin them. Because every request's default follows the SDK, a new Xcode can change results; if you depend on stable output, set `revision` explicitly, as Apple recommends.

#### VNBarcodeObservation

| Property | Type | Description |
|----------|------|-------------|
| `payloadStringValue` | `String?` | Decoded content |
| `symbology` | `VNBarcodeSymbology` | Barcode type |
| `boundingBox` | `CGRect` | Normalized bounds |
| `topLeft/topRight/bottomLeft/bottomRight` | `CGPoint` | Corner points |

## VisionKit Scanner APIs

### DataScannerViewController

**Platforms**: iOS and iPadOS only (not Mac Catalyst, macOS, tvOS or watchOS; `isSupported` is `false` on visionOS)

Camera-based live scanner with built-in UI for text and barcodes.

#### Check Availability

```swift
// Hardware support
DataScannerViewController.isSupported  // A12 Bionic or later

// Runtime availability (camera access, parental controls)
DataScannerViewController.isAvailable
```

#### Configuration

```swift
import VisionKit

let dataTypes: Set<DataScannerViewController.RecognizedDataType> = [
    .barcode(symbologies: [.qr, .ean13]),
    .text(textContentType: .URL),  // Or nil for all text
    // .text(languages: ["ja"])  // Hint, not a filter
]

let scanner = DataScannerViewController(
    recognizedDataTypes: dataTypes,
    qualityLevel: .balanced,  // .fast, .balanced, .accurate
    recognizesMultipleItems: true,
    isHighFrameRateTrackingEnabled: true,
    isPinchToZoomEnabled: true,
    isGuidanceEnabled: true,
    isHighlightingEnabled: true
)

scanner.delegate = self
present(scanner, animated: true) {
    do { try scanner.startScanning() } catch { print("Scanning failed to start: \(error)") }
}
```

**Defaults**: `.balanced`, high frame rate, pinch to zoom and guidance on; `recognizesMultipleItems` and `isHighlightingEnabled` off.

#### RecognizedDataType

| Type | Description |
|------|-------------|
| `.barcode(symbologies:)` | Specific barcode types |
| `.text()` | All text |
| `.text(languages:)` | All text, with these languages as a hint; it still recognizes the others. Default: the user's preferred languages |
| `.text(textContentType:)` | Text filtered by type (URL, phone, email) |

#### Delegate Protocol

```swift
protocol DataScannerViewControllerDelegate {
    func dataScanner(_ dataScanner: DataScannerViewController,
                     didTapOn item: RecognizedItem)

    func dataScanner(_ dataScanner: DataScannerViewController,
                     didAdd addedItems: [RecognizedItem],
                     allItems: [RecognizedItem])

    func dataScanner(_ dataScanner: DataScannerViewController,
                     didUpdate updatedItems: [RecognizedItem],
                     allItems: [RecognizedItem])

    func dataScanner(_ dataScanner: DataScannerViewController,
                     didRemove removedItems: [RecognizedItem],
                     allItems: [RecognizedItem])

    func dataScanner(_ dataScanner: DataScannerViewController,
                     becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable)
}
```

Every method has a default implementation, so implement only the ones you need. There is also `dataScannerDidZoom(_:)`.

#### RecognizedItem

```swift
func describe(_ item: RecognizedItem) {
    print(item.id)              // Same item, same id, from frame to frame
    print(item.bounds.topLeft)  // Four corners in view coordinates, not a CGRect

    switch item {
    case .text(let text):
        print(text.transcript, text.observation.confidence)  // VNRecognizedTextObservation
    case .barcode(let barcode):
        print(barcode.payloadStringValue ?? "", barcode.observation.symbology)  // VNBarcodeObservation
    @unknown default: break
    }
}
```

#### Async Stream

```swift
// Alternative to delegate
for await items in scanner.recognizedItems {
    // Current recognized items
}
```

#### Custom Highlights

```swift
// Add custom views over recognized items
scanner.overlayContainerView.addSubview(customHighlight)

// Capture still photo
let photo = try await scanner.capturePhoto()
```

### VNDocumentCameraViewController

Document scanning with automatic edge detection, perspective correction, and lighting adjustment.

#### Basic Usage

```swift
import VisionKit

guard VNDocumentCameraViewController.isSupported else { return }
let camera = VNDocumentCameraViewController()
camera.delegate = self
present(camera, animated: true)
```

#### Delegate Protocol

```swift
protocol VNDocumentCameraViewControllerDelegate {
    func documentCameraViewController(_ controller: VNDocumentCameraViewController,
                                       didFinishWith scan: VNDocumentCameraScan)

    func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController)

    func documentCameraViewController(_ controller: VNDocumentCameraViewController,
                                       didFailWithError error: Error)
}
```

Dismiss the camera yourself in all three callbacks.

The protocol is not `@MainActor`, so under Swift 6 a `@MainActor` view controller conforms with `@preconcurrency VNDocumentCameraViewControllerDelegate`, or with the compiler-checked isolated conformance `@MainActor VNDocumentCameraViewControllerDelegate`.

#### VNDocumentCameraScan

| Property | Type | Description |
|----------|------|-------------|
| `pageCount` | `Int` | Number of scanned pages |
| `imageOfPage(at:)` | `UIImage` | Get page image at index |
| `title` | `String` | Title of the scanned document (read-only) |

```swift
func documentCameraViewController(_ controller: VNDocumentCameraViewController,
                                   didFinishWith scan: VNDocumentCameraScan) {
    controller.dismiss(animated: true)

    for i in 0..<scan.pageCount {
        let pageImage = scan.imageOfPage(at: i)
        // Recognize text off the main actor: vision-framework.md, Pattern 12
    }
}
```

## Document Analysis APIs

### VNDetectDocumentSegmentationRequest

Detects document boundaries for custom camera UIs or post-processing.

```swift
let request = VNDetectDocumentSegmentationRequest()
let handler = VNImageRequestHandler(ciImage: image)
try handler.perform([request])

guard let observation = request.results?.first else {
    return  // No document found
}

// Get corner points (normalized)
let corners = [
    observation.topLeft,
    observation.topRight,
    observation.bottomLeft,
    observation.bottomRight
]
```

**vs VNDetectRectanglesRequest**:
- Document: ML-based, trained specifically on documents
- Rectangle: Edge-based, finds any quadrilateral

### RecognizeDocumentsRequest

Structured document understanding with semantic parsing.

#### Basic Usage

```swift
let request = RecognizeDocumentsRequest()
let observations = try await request.perform(on: imageData)

guard let document = observations.first?.document else {
    return
}
```

#### DocumentObservation Hierarchy

```
DocumentObservation
└── document: DocumentObservation.Container
    ├── title: Container.Text?
    ├── text: Container.Text
    ├── paragraphs: [Container.Text]
    ├── tables: [Container.Table]
    ├── lists: [Container.List]
    └── barcodes: [BarcodeObservation]
```

#### Table Extraction

```swift
for table in document.tables {
    for row in table.rows {
        for cell in row {
            let text = cell.content.text.transcript
            let detectedData = cell.content.text.detectedData
        }
    }
}
```

#### Detected Data Types

```swift
for data in document.text.detectedData {
    switch data.match.details {
    case .emailAddress(let email):
        let address = email.emailAddress
    case .phoneNumber(let phone):
        let number = phone.phoneNumber
    case .link(let link):
        let url = link.url
    case .postalAddress(let address):
        let components = address
    case .calendarEvent(let event):
        let dates = (event.startDate, event.endDate)
    default:
        break
    }
}
```

#### Container.Text Hierarchy

```
Container.Text
├── transcript: String
├── lines: [RecognizedTextObservation]
├── words: [RecognizedTextObservation]?  (nil for Chinese, Japanese, Korean, Thai)
└── detectedData: [DataDetectorMatch]
```

## Visual Intelligence Integration

Visual Intelligence is a **system-level feature** (on iPhone; expands to `iPadOS27`/`macOS27`) that lets users point their camera at real-world objects — or highlight a screenshot — and find matching content across apps. This is distinct from the Vision framework (VNRequest-based image analysis) covered above. Vision analyzes images within your app; Visual Intelligence lets the system invoke your app when users search with the camera or screenshots.

The same `IntentValueQuery`, entities, and `OpenIntent` code works unchanged across iOS, iPadOS, and macOS. Platform differences worth handling:

- **iOS** — primary entry point is the camera (physical objects: posters, products, artwork)
- **iPad/Mac** — primary entry point is screenshots (digital media); make sure your search handles both kinds of content
- **Mac** — the input pixel buffer can be much larger than on iPhone; consider resizing before analysis

### How It Works

1. User activates Visual Intelligence camera or takes a screenshot
2. System analyzes what the user is looking at
3. System queries participating apps via `IntentValueQuery`
4. Your app receives a `SemanticContentDescriptor` with labels and/or pixel data
5. Your app searches its content and returns matching `AppEntity` results
6. Results appear in the Visual Intelligence UI with your app's branding

### Required Frameworks

```swift
import VisualIntelligence
import AppIntents
```

### SemanticContentDescriptor

The core object the system provides to describe what the user is looking at.

| Property | Type | Description |
|----------|------|-------------|
| `labels` | `[String]` | Classification labels for the detected item |
| `pixelBuffer` | `CVReadOnlyPixelBuffer?` | Visual data of the detected item |

Use labels for fast keyword matching against your content catalog. They are general `en_US` terms such as "building", never the item's name, aren't translated or expanded with synonyms, and can change over time. Use the pixel buffer for image-similarity search when you need the specific item.

### Matching by Image Similarity (Feature Prints)

For visual matching against your own catalog, compare Vision feature prints. Pre-compute prints for catalog items (never at query time); at query time, convert the descriptor's pixel buffer to a `CGImage` and rank by distance:

```swift
import Vision
import VideoToolbox

var cgImage: CGImage?
_ = pixelBuffer.withUnsafeBuffer {
    VTCreateCGImageFromCVPixelBuffer($0, options: nil, imageOut: &cgImage)
}
guard let cgImage else { return [] }

let queryPrint = try await GenerateImageFeaturePrintRequest().perform(on: cgImage)
let distance = try queryPrint.distance(to: entry.featurePrint)  // pre-computed FeaturePrintObservation; smaller = more similar
```

Filter by a maximum distance, sort ascending, and cap the result count — return results fast and ranked. Returning an empty array is fine; the system handles the empty state.

### IntentValueQuery

The entry point for Visual Intelligence to communicate with your app. Implement `values(for:)` to receive search requests and return matching entities. An app can have only one `IntentValueQuery` that takes a `SemanticContentDescriptor`; to return several entity types, use `@UnionValue` (below).

```swift
struct LandmarkIntentValueQuery: IntentValueQuery {
    @Dependency var modelData: ModelData

    func values(for input: SemanticContentDescriptor) async throws -> [LandmarkEntity] {
        if !input.labels.isEmpty {
            let matches = try await modelData.search(matching: input.labels)
            if !matches.isEmpty { return matches }  // else fall back to the image
        }
        guard let pixelBuffer = input.pixelBuffer else { return [] }
        return try await modelData.search(matching: pixelBuffer)
    }
}
```

### Returning Multiple Result Types

Use `@UnionValue` when your app can return different entity types from a single search.

```swift
@UnionValue
enum VisualSearchResult {
    case landmark(LandmarkEntity)
    case collection(CollectionEntity)
}
```

### Display Representation

Visual Intelligence uses your entity's `DisplayRepresentation` to show results. Provide a title, subtitle, and image for each result.

```swift
struct LandmarkEntity: AppEntity {
    var id: String
    var name: String
    var location: String
    var thumbnailImageName: String

    static let defaultQuery = LandmarkEntityQuery()  // your EntityQuery

    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        TypeDisplayRepresentation(
            name: LocalizedStringResource("Landmark", table: "AppIntents"),
            numericFormat: "\(placeholder: .int) landmarks"
        )
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(
            title: "\(name)",
            subtitle: "\(location)",
            image: .init(named: thumbnailImageName)
        )
    }
}
```

### Deep Linking from Results

When a user taps a result, the system runs your `OpenIntent` with the selected entity; navigate to it in `perform()`. With a `@UnionValue` result type, give each entity type its own `OpenIntent`.

```swift
struct OpenLandmarkIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open Landmark"

    @Parameter(title: "Landmark")
    var target: LandmarkEntity

    func perform() async throws -> some IntentResult {
        // Navigate to target.id
        return .result()
    }
}
```

### "More Results" — Continue Search in Your App

Adopt the `semanticContentSearch` schema so the system's **More results** button lands users in your full in-app search, pre-populated from the captured context. The system provides the `semanticContent` property automatically — no `@Parameter` needed:

```swift
@AppIntent(schema: .visualIntelligence.semanticContentSearch)
struct SemanticContentSearchIntent: AppIntent {
    static let title: LocalizedStringResource = "Search in app"
    static let openAppWhenRun: Bool = true

    var semanticContent: SemanticContentDescriptor

    func perform() async throws -> some IntentResult {
        guard let pixelBuffer = semanticContent.pixelBuffer else { return .result() }
        // Search, then navigate to your full search UI pre-populated with results
        return .result()
    }
}
```

Your in-app search can show far more than the Visual Intelligence results sheet — filters, categories, the full depth of your content.

### System Store Integrations

Image Search is your app providing results *to* Visual Intelligence. The reverse also works: Visual Intelligence actions write data to system stores your app may already read — making Visual Intelligence a new input source with zero Visual Intelligence code. New in the 27 cycle: adding to contacts, saving multiple calendar events, and medical-device logging (WWDC 2026-297).

| Visual Intelligence captures | Your app reads it with |
|------------------------------|------------------------|
| Calendar events from posters/posts (multi-event saving `OS27`) | EventKit (`EKEventStore`) |
| Contact info from business cards `OS27` | Contacts (`CNContactStore`) |
| Medical-device readings (blood pressure monitors, glucose meters, scales) `OS27` | HealthKit (`HKHealthStore`) |

Observe store-change notifications (e.g. `.EKEventStoreChanged`) so entries created by Visual Intelligence appear in your app without a manual refresh.

### Best Practices

- **Return results quickly** — Visual Intelligence expects low-latency responses. Limit the count to the most relevant results (Apple suggests the first hundred when there are several hundred); returning an empty array is fine
- **Prefer labels first** — Label matching is faster than pixel buffer analysis. Fall back to pixel buffer when labels are empty, match nothing, or are too general to pick out the item
- **Serve thumbnail-sized images** — the results sheet shows ~3 lines of text + a thumbnail in a two-column layout; a single result's image spans the full sheet width
- **Reuse your existing `OpenIntent`** — if you already have one for the entity, Visual Intelligence uses it; don't write a separate one
- **Keep `perform()` lightweight** — it runs as your app comes to the foreground; navigate first, defer heavy loading until the view appears
- **Localize everything** — Display representations appear in the system UI. Use `LocalizedStringResource` for all user-facing text

### Testing

1. Build and run on a physical device (iPhone, iPad, or Mac)
2. Activate Visual Intelligence camera or take a screenshot of relevant content
3. Perform a visual search and verify your app's results appear (ordering among providers is decided by the system)
4. Tap results to verify deep linking opens the correct content
5. On Mac, test with large screenshots — input pixel buffers are bigger than iPhone's

## Vision on watchOS `watchOS27`

Vision arrives on watchOS in the 27 cycle — the framework does not exist in earlier watchOS SDKs. The watch gets the **modern Swift API only** (no legacy `VN*` request classes) and a subset of requests:

| On watchOS 27 | NOT on watchOS |
|---------------|----------------|
| Face detection/landmarks/capture quality | Text recognition (`RecognizeTextRequest`, `RecognizeDocumentsRequest`, `DetectTextRectanglesRequest`) |
| Image classification + animal recognition | All pose requests (body 2D/3D, hand, animal) |
| Segmentation (foreground/person/person-instance) | Optical flow (`TrackOpticalFlowRequest`) |
| Saliency (attention + objectness), feature prints | Iterative segmentation (tap-to-segment) |
| Barcodes, contours, rectangles, horizon, document segmentation | |
| Lens smudge, aesthetics scores, `CoreMLRequest` | |
| Tracking (object/rectangle/trajectories/registration), `VideoProcessor` | |

Canonical watch use case from WWDC 2026-237 — saliency-based cropping so small screens feature the subject prominently:

```swift
// Crop to the most prominent subject for a small watch screen
let request = GenerateObjectnessBasedSaliencyImageRequest()
let observation = try await request.perform(on: image)  // SaliencyImageObservation
let crop = observation.salientObjects.first?.boundingBox  // NormalizedRect
```

`salientObjects` is `[RectangleObservation]` — take `.boundingBox` (or the quadrilateral corners) for the crop rect.

## Vision Tools for Foundation Models `OS27`

Vision ships two ready-made `FoundationModels.Tool` implementations via a cross-import overlay (`import Vision` + `import FoundationModels`) so the language model can call computer vision on attached images:

| Tool | Purpose | Platforms |
|------|---------|-----------|
| `BarcodeReaderTool` | Barcode/QR reading — models often can't read them unaided | `OS27` (not tvOS) |
| `OCRTool` | Fine or dense text recognition, 30+ languages | `OS27` (not watchOS/tvOS) |

```swift
import FoundationModels
import Vision

let session = LanguageModelSession(tools: [BarcodeReaderTool()])
let response = try await session.respond(generating: EventInfo.self) {  // EventInfo: your @Generable struct
    "Get the date, location, and website from this flyer"
    Attachment(image)
        .label("flyer")  // labels are how the model picks which image to pass to a tool
}
```

Both tools accept optional `init(name:description:)` overrides. On watchOS, `BarcodeReaderTool` exists but the system model's `LanguageModelSession(tools:)` initializers do not, so on watchOS pass a model explicitly with `LanguageModelSession(model:tools:)`: `PrivateCloudComputeLanguageModel` (entitlement required) or your own `LanguageModel`. For image inputs, `ImageReference` tool arguments, and the rest of the Foundation Models surface, see axiom-ai `foundation-models-ref.md` (Built-in System Tools).

## API Quick Reference

### Subject Segmentation

| API | Purpose |
|-----|---------|
| `VNGenerateForegroundInstanceMaskRequest` | Class-agnostic subject instances |
| `VNGeneratePersonInstanceMaskRequest` | Up to 4 people separately |
| `VNGeneratePersonSegmentationRequest` | All people (single mask) |
| `ImageAnalysisInteraction` (VisionKit) | UI for subject lifting |
| `GenerateIterativeSegmentationRequest` | Tap/box/scribble-seeded segmentation of any object (`OS27`, not watchOS) |

### Pose Detection

| API | Landmarks | Coordinates |
|-----|-----------|-------------|
| `VNDetectHumanHandPoseRequest` | 21 per hand | 2D normalized |
| `VNDetectHumanBodyPoseRequest` | 19 body joints | 2D normalized |
| `VNDetectHumanBodyPose3DRequest` | 17 body joints | 3D meters |

### Face & Person Detection

| API | Purpose |
|-----|---------|
| `VNDetectFaceRectanglesRequest` | Face bounding boxes |
| `VNDetectFaceLandmarksRequest` | Face with detailed landmarks |
| `VNDetectHumanRectanglesRequest` | Human bounding boxes (upper body by default) |

### Text & Barcode

| API | Purpose |
|-----|---------|
| `VNRecognizeTextRequest` | Text recognition (OCR) |
| `VNDetectBarcodesRequest` | Barcode/QR detection |
| `DataScannerViewController` | Live camera scanner (text + barcodes) |
| `VNDocumentCameraViewController` | Document scanning with perspective correction |
| `VNDetectDocumentSegmentationRequest` | Programmatic document edge detection |
| `RecognizeDocumentsRequest` | Structured document extraction |

### Visual Intelligence

| API | Platform | Purpose |
|-----|----------|---------|
| `SemanticContentDescriptor` | iPhone; `iPadOS27`/`macOS27` | Describes what the user is looking at (labels + pixel buffer) |
| `IntentValueQuery` | iPhone; `iPadOS27`/`macOS27` | Entry point for receiving visual search requests |
| `semanticContentSearch` schema | iPhone; `iPadOS27`/`macOS27` | "More results" intent that continues search in your app |

### Observation Types

| Observation | Returned By |
|-------------|-------------|
| `InstanceMaskObservation` | Foreground/person instance masks (modern) |
| `VNPixelBufferObservation` | Person segmentation (single mask) |
| `VNHumanHandPoseObservation` | Hand pose |
| `VNHumanBodyPoseObservation` | Body pose (2D) |
| `VNHumanBodyPose3DObservation` | Body pose (3D) |
| `VNFaceObservation` | Face detection/landmarks |
| `VNHumanObservation` | Human rectangles |
| `VNRecognizedTextObservation` | Text recognition |
| `VNBarcodeObservation` | Barcode detection |
| `VNRectangleObservation` | Document segmentation |
| `DocumentObservation` | Structured document |
| `PixelBufferObservation` | Iterative segmentation mask (`OS27`); modern person segmentation |
| `SaliencyImageObservation` | Saliency heat map + salient object rects (modern) |

## Sensitive Content Analysis (`SensitiveContentAnalysis` framework)

A **separate framework** from Vision (and VisionKit), but the same job family — `SensitiveContentAnalysis` (**not watchOS/tvOS**) flags nudity, gore, and violence in images and video. It runs only when the user has the system **Sensitive Content Warning** / **Communication Safety** setting on: check `analysisPolicy` first, and treat `.disabled` as "feature off", not an error. It is also `.disabled` when the entitlement below is missing, so rule that out if it never changes. **Requires the `com.apple.developer.sensitivecontentanalysis.client` entitlement** (Sensitive Content Analysis capability; not available to Enterprise or free accounts) — without it, analysis silently never returns a positive result.

```swift
import SensitiveContentAnalysis

let analyzer = SCSensitivityAnalyzer()
guard analyzer.analysisPolicy != .disabled else { return }   // user setting gates analysis

let result = try await analyzer.analyzeImage(cgImage)         // -> SCSensitivityAnalysis
if result.isSensitive {
    if #available(iOS 27, macOS 27, visionOS 27, *) {
        let kinds = result.detectedTypes                     // Set<SCSensitivityAnalysis.ContentType>
        if kinds.contains(.goreOrViolence) { /* gore-specific UX */ }
        if kinds.contains(.sexuallyExplicit) { /* explicit-specific UX */ }
    }
}
```

| Member | Availability | Notes |
|--------|--------------|-------|
| `SCSensitivityAnalyzer` | not watchOS/tvOS | `analyzeImage(_:)` / `analyzeImage(at:)`; video via `videoAnalysis(forFileAt:)` → `VideoAnalysisHandler.hasSensitiveContent()` |
| `SCVideoStreamAnalyzer` | iPhone and iPad only | Live calls: one analyzer per incoming or outgoing stream. Its initializer throws when both system settings are off |
| `analysisPolicy` | not watchOS/tvOS | `SCSensitivityAnalysisPolicy`: `.disabled` / `.simpleInterventions` / `.descriptiveInterventions` |
| `SCSensitivityAnalysis.isSensitive` | not watchOS/tvOS | Boolean — *any* sensitive content |
| `SCSensitivityAnalysis.detectedTypes` | `OS27` (not watchOS/tvOS) | `Set<SCSensitivityAnalysis.ContentType>` — which categories |
| `SCSensitivityAnalysis.ContentType` | `OS27` (not watchOS/tvOS) | `.sexuallyExplicit`, `.goreOrViolence` |

**`OS27` upgrade — categorized results.** Before 27 you got only the boolean `isSensitive`. At 27 (`iOS27`/`macOS27`/`visionOS27`, not watchOS/tvOS) `detectedTypes` reports *which kind* of sensitive content was found, so you can branch handling (different messaging for gore vs. explicit). Guard it with `#available` and fall back to the boolean on earlier targets.

```swift
if result.isSensitive {
    if #available(iOS 27, macOS 27, visionOS 27, *) {
        handle(result.detectedTypes)
    }
}
```

## Sensitive Content Analysis — design for the unavailable path

`.disabled` is the **default state for adults**: Sensitive Content Warning ships off and is buried in Settings > Privacy & Security. Child and teen accounts get it on by default through Family Sharing / Communication Safety. If your audience is adults, `.disabled` is the *common* path, not an edge case — build a real UI for it rather than treating it as an error.

You **cannot deep-link the toggle.** `UIApplication.openSettingsURLString` opens *your app's* Settings page, not Privacy & Security > Sensitive Content Warning, and no public URL targets that pane. Undocumented `prefs:root=…` URLs are private API and an App Review rejection risk. The shippable path is on-screen instructions telling the user where to go.

The two *enabled* policies imply different UI: `.simpleInterventions` (adult, Sensitive Content Warning) expects brief inline affordances like a "Show" button; `.descriptiveInterventions` (kids/teens, Communication Safety) expects more explanatory UI about the risk.

## Sensitive Content Analysis — never transmit the verdict off-device

The Apple Developer Program License Agreement (§3.3.3, Data and Privacy; the "Sensitive Content Analysis Framework" clause) prohibits transmitting off the device *any* information about whether the framework flagged an image or video. Practical consequences:

- **No analytics events** on `isSensitive` / `detectedTypes` — not even a count.
- **No server-side moderation queue** keyed off the verdict.
- **No synced verdict cache** (iCloud / CloudKit / your backend). Any cache stays on-device only.
- **Reporting is an explicit user action**, and the report payload carries the media the user chose to send — never the framework's verdict.

This is a licensing requirement, not a suggestion: exfiltrating the verdict is grounds for rejection or agreement breach. See axiom-security.

## Sensitive Content Analysis — testing

Explicit fixtures don't belong in your repo. Apple ships a **configuration profile + QR code + a harmless test image** the analyzer will flag, so you can exercise the flagged path with safe content. Gotcha: **downloading the profile does nothing on its own** — install it in **Settings > General > VPN & Device Management** first, then reboot (Apple's testing guide requires the reboot for the profile to take effect). Until you do, the test image sails through unflagged and the analyzer looks broken.

## Sensitive Content Analysis — the real work is the surrounding policy

The analyzer call is ~3 lines; shipping it well is not. The surface area that matters is fail-closed blur/reveal/report UI (default to hidden, reveal only on explicit user action), on-device-only verdict caching, and the `.disabled` path above. Budget for the policy state machine, not the API call.

## Resources

**WWDC**: 2018-716, 2019-222, 2019-234, 2021-10040, 2021-10041, 2022-10024, 2022-10025, 2025-272, 2022-10026, 2023-10176, 2023-111241, 2023-10048, 2024-10163, 2020-10653, 2020-10043, 2020-10099, 2026-237, 2026-297

**Docs**: /vision, /visionkit, /visualintelligence, /visualintelligence/semanticcontentdescriptor, /visualintelligence/integrating-your-app-with-visual-intelligence, /vision/generateiterativesegmentationrequest, /vision/vnrecognizetextrequest, /vision/vndetectbarcodesrequest, /sensitivecontentanalysis

**Skills**: skills/vision-framework.md, skills/vision-diag.md, axiom-ai (skills/foundation-models-ref.md)
