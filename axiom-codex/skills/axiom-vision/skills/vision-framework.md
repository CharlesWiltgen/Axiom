
# Vision Framework Computer Vision

Guides you through implementing computer vision: subject segmentation, hand/body pose detection, person detection, text recognition, barcode detection, document scanning, and combining Vision APIs to solve complex problems.

## When to Use This Skill

Use when you need to:
- ☑ Isolate subjects from backgrounds (subject lifting)
- ☑ Detect and track hand poses for gestures
- ☑ Detect and track body poses for fitness/action classification
- ☑ Segment multiple people separately
- ☑ Exclude hands from object bounding boxes (combining APIs)
- ☑ Choose between VisionKit and Vision framework
- ☑ Combine Vision with CoreImage for compositing
- ☑ Decide which Vision API solves your problem
- ☑ Recognize text in images (OCR)
- ☑ Detect barcodes and QR codes
- ☑ Scan documents with perspective correction
- ☑ Extract structured data from documents
- ☑ Build live scanning experiences (DataScannerViewController)

## Example Prompts

"How do I isolate a subject from the background?"
"I need to detect hand gestures like pinch"
"How can I get a bounding box around an object **without including the hand holding it**?"
"Should I use VisionKit or Vision framework for subject lifting?"
"How do I segment multiple people separately?"
"I need to detect body poses for a fitness app"
"How do I preserve HDR when compositing subjects on new backgrounds?"
"How do I recognize text in an image?"
"I need to scan QR codes from camera"
"How do I extract data from a receipt?"
"Should I use DataScannerViewController or Vision directly?"
"How do I scan documents and correct perspective?"
"I need to extract table data from a document"

## Red Flags

Signs you're making this harder than it needs to be:
- ❌ Manually implementing subject segmentation with CoreML models
- ❌ Using ARKit just for body pose (Vision works offline)
- ❌ Writing gesture recognition from scratch (use hand pose + simple distance checks)
- ❌ Processing on main thread (blocks UI - Vision is resource intensive)
- ❌ Training custom models when Vision APIs already exist
- ❌ Counting reps on an instantaneous per-frame threshold (e.g. `hipY < kneeY`) → phantom reps when the user is still; use a joint-angle hysteresis state machine (Pattern 8b)
- ❌ Comparing raw normalized landmark coordinates for "depth" — use a joint *angle* (scale- and position-invariant), not pixel Y
- ❌ Not checking confidence scores (low confidence = unreliable landmarks)
- ❌ Forgetting to convert coordinates (lower-left origin vs UIKit top-left)
- ❌ Building custom text recognizer when VNRecognizeTextRequest exists
- ❌ Using AVFoundation + Vision when DataScannerViewController suffices
- ❌ Processing every camera frame for scanning (skip frames, use region of interest)
- ❌ Enabling all barcode symbologies when you only need one (performance hit)
- ❌ Ignoring RecognizeDocumentsRequest when you need table/list structure

## Mandatory First Steps

Before implementing any Vision feature:

### 1. Choose the Right API (Decision Tree)

```
What do you need to do?

┌─ Isolate subject(s) from background?
│  ├─ Need system UI + out-of-process → VisionKit
│  │  └─ ImageAnalysisInteraction (iOS/iPadOS)
│  │  └─ ImageAnalysisOverlayView (macOS)
│  ├─ Need custom pipeline / HDR / large images → Vision
│  │  └─ VNGenerateForegroundInstanceMaskRequest
│  ├─ User picks the object (tap/box/scribble), OS27 → GenerateIterativeSegmentationRequest
│  │  └─ Tap-to-segment + refine; see vision-ref.md (Iterative Segmentation)
│  └─ Need to EXCLUDE hands from object → Combine APIs
│     └─ Subject mask + Hand pose + custom masking (see Pattern 1)
│
├─ Segment people?
│  ├─ All people in one mask → VNGeneratePersonSegmentationRequest
│  └─ Separate mask per person (up to 4) → VNGeneratePersonInstanceMaskRequest
│
├─ Detect hand pose/gestures?
│  ├─ Just hand location → VNDetectHumanHandPoseRequest, bound its landmarks (no hand-rectangle request exists)
│  └─ 21 hand landmarks → VNDetectHumanHandPoseRequest
│     └─ Gesture recognition → Hand pose + distance checks
│
├─ Detect body pose?
│  ├─ 2D normalized landmarks → VNDetectHumanBodyPoseRequest
│  ├─ 3D real-world coordinates → VNDetectHumanBodyPose3DRequest
│  ├─ Count reps of ONE known movement → joint angle + state machine, no training (Pattern 8b)
│  └─ Classify MANY exercises / nuanced form → Body pose + CreateML model (Pattern 8)
│
├─ Face detection?
│  ├─ Just bounding boxes → VNDetectFaceRectanglesRequest
│  └─ Detailed landmarks → VNDetectFaceLandmarksRequest
│
├─ Person detection (location only)?
│  └─ VNDetectHumanRectanglesRequest
│
├─ Recognize text in images?
│  ├─ Real-time from camera + need UI → DataScannerViewController
│  ├─ Processing captured image → VNRecognizeTextRequest
│  │  ├─ Need speed (real-time camera) → recognitionLevel = .fast
│  │  └─ Need accuracy (documents) → recognitionLevel = .accurate
│  └─ Need structured documents → RecognizeDocumentsRequest
│
├─ Detect barcodes/QR codes?
│  ├─ Real-time camera + need UI → DataScannerViewController
│  └─ Processing image → VNDetectBarcodesRequest
│
└─ Scan documents?
   ├─ Need built-in UI + perspective correction → VNDocumentCameraViewController
   ├─ Need structured data (tables, lists) → RecognizeDocumentsRequest
   └─ Custom pipeline → VNDetectDocumentSegmentationRequest + perspective correction
```

### 2. Set Up Background Processing

**NEVER run Vision on main thread**:

```swift
@concurrent
func foregroundMask(in image: CGImage) async throws -> VNInstanceMaskObservation? {
    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: image)
    try handler.perform([request])  // blocks a pool thread, not the UI
    return request.results?.first
}

// From @MainActor code: the await suspends, the UI stays live
mask = try await foregroundMask(in: image)
```

### 3. Choose the Right Request Handler

- **Tracking an object or rectangle across frames** (`VNTrackObjectRequest`, `VNTrackRectangleRequest`): one `VNSequenceRequestHandler`, reused for the whole sequence. It holds the tracking state. The Swift API has no sequence handler; there, reuse one `TrackObjectRequest` or `TrackRectangleRequest`.
- **Stateful requests** (`VNStatefulRequest` subclasses such as `VNGeneratePersonSegmentationRequest` and `VNDetectTrajectoriesRequest`): the state is in the request, so create one **request** and reuse it for every frame. Either handler works.
- **Everything else**, including single images and 2D body or hand pose on video: a `VNImageRequestHandler` per image.

See `skills/vision-ref.md` for full comparison and code examples.

### 4. Verify Platform Availability

| API | Availability |
|-----|--------------|
| GenerateIterativeSegmentationRequest (tap-to-segment) | `OS27` (not watchOS) |
| Vision on watchOS (modern Swift subset; no text/pose requests) | `watchOS27` |

## Common Patterns

### Pattern 1: Isolate Object While Excluding Hand

**User's original problem**: Getting a bounding box around an object held in hand, **without including the hand**.

**Root cause**: `VNGenerateForegroundInstanceMaskRequest` is class-agnostic and treats hand+object as one subject.

**Solution**: Combine subject mask with hand pose to create exclusion mask.

```swift
// 1. Get subject instance mask (modern async Vision API)
// Assumes an upright image; otherwise pass `orientation:` to both handlers
let handler = ImageRequestHandler(sourceImage)

guard let subjectObservation = try await handler.perform(GenerateForegroundInstanceMaskRequest()) else {
    return nil  // an ordinary outcome, not a programmer error
}

// 2. Get hand pose landmarks (legacy request shown; DetectHumanHandPoseRequest is the modern equivalent)
let handRequest = VNDetectHumanHandPoseRequest()
handRequest.maximumHandCount = 2
let poseHandler = VNImageRequestHandler(cgImage: sourceImage)
try poseHandler.perform([handRequest])

guard let handObservation = handRequest.results?.first else {
    // No hand detected - use full subject mask
    let mask = try subjectObservation.generateScaledMask(
        for: subjectObservation.allInstances,
        scaledToImageFrom: handler
    )
    return mask
}

// 3. Create hand exclusion region from landmarks
let handPoints = try handObservation.recognizedPoints(.all)
let handBounds = calculateConvexHull(from: handPoints)  // Your implementation

// 4. Subtract hand region from subject mask using CoreImage
let subjectMask = try subjectObservation.generateScaledMask(
    for: subjectObservation.allInstances,
    scaledToImageFrom: handler
)

let subjectCIMask = CIImage(cvPixelBuffer: subjectMask)
let handMask = createMaskFromRegion(handBounds, size: CGSize(width: sourceImage.width, height: sourceImage.height))
let finalMask = subtractMasks(handMask: handMask, from: subjectCIMask)

// 5. Calculate bounding box from final mask
let objectBounds = calculateBoundingBox(from: finalMask)
```

**Helper: Convex Hull**

```swift
func calculateConvexHull(from points: [VNHumanHandPoseObservation.JointName: VNRecognizedPoint]) -> CGRect {
    // Get high-confidence points
    let validPoints = points.values.filter { $0.confidence > 0.5 }

    guard !validPoints.isEmpty else { return .zero }

    // Simple bounding rect (for more accuracy, use actual convex hull algorithm)
    let xs = validPoints.map { $0.location.x }
    let ys = validPoints.map { $0.location.y }

    let minX = xs.min()!
    let maxX = xs.max()!
    let minY = ys.min()!
    let maxY = ys.max()!

    return CGRect(
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY
    )
}
```

### Pattern 2: VisionKit Simple Subject Lifting

**Use case**: Add system-like subject lifting UI with minimal code.

```swift
// iOS
let interaction = ImageAnalysisInteraction()
interaction.preferredInteractionTypes = .imageSubject
imageView.addInteraction(interaction)
// Nothing appears until an analysis is set
interaction.analysis = try await ImageAnalyzer().analyze(image, configuration: .init([.text, .visualLookUp]))

// macOS
let overlayView = ImageAnalysisOverlayView()
overlayView.preferredInteractionTypes = .imageSubject
nsView.addSubview(overlayView)
overlayView.analysis = try await ImageAnalyzer().analyze(image, orientation: .up, configuration: .init([.text, .visualLookUp]))
```

**When to use**:
- ✓ Want system behavior (long-press to select, drag to share)
- ✓ Don't need custom processing pipeline
- ✓ Image size within VisionKit limits (out-of-process)

### Pattern 3: Programmatic Subject Access (VisionKit)

**Use case**: Need subject images/bounds in code. The interaction still has to be on a view: `subject.bounds` is in that view's coordinates and is `.zero` until the interaction is added, and `subject(at:)` takes a view point.

```swift
let analyzer = ImageAnalyzer()
let configuration = ImageAnalyzer.Configuration([.text, .visualLookUp])

let analysis = try await analyzer.analyze(sourceImage, configuration: configuration)

// Subjects come from ImageAnalysisInteraction, NOT the ImageAnalyzer.analyze result.
let interaction = ImageAnalysisInteraction()
interaction.preferredInteractionTypes = .imageSubject  // subjects need a subject interaction type
imageView.addInteraction(interaction)                   // bounds are .zero until it's on a view
interaction.analysis = analysis

// Get all subjects. Use the interaction's image(for:): under Swift 6, `try await subject.image`
// fails to compile from the main actor (non-Sendable Subject crosses into a nonisolated getter)
for subject in await interaction.subjects {
    let subjectImage = try await interaction.image(for: [subject])
    let subjectBounds = subject.bounds

    // Process subject...
}

// Tap-based lookup
if let subject = await interaction.subject(at: tapPoint) {
    let compositeImage = try await interaction.image(for: [subject])
}
```

### Pattern 4: Vision Instance Mask for Custom Pipeline

**Use case**: HDR preservation, large images, custom compositing.

```swift
let handler = ImageRequestHandler(sourceImage)

guard let observation = try await handler.perform(GenerateForegroundInstanceMaskRequest()) else {
    return
}

// Get soft segmentation mask
let mask = try observation.generateScaledMask(
    for: observation.allInstances,
    scaledToImageFrom: handler  // Soft mask at input resolution, for compositing
)

// Use with CoreImage for HDR preservation
let filter = CIFilter(name: "CIBlendWithMask")!
filter.setValue(CIImage(cgImage: sourceImage), forKey: kCIInputImageKey)
filter.setValue(CIImage(cvPixelBuffer: mask), forKey: kCIInputMaskImageKey)
filter.setValue(newBackground, forKey: kCIInputBackgroundImageKey)

let compositedImage = filter.outputImage
```

### Pattern 5: Tap-to-Select Instance

**Use case**: User taps to select which subject/person to lift.

```swift
// Tap-to-select uses instanceAtPoint, which exists ONLY on the modern
// InstanceMaskObservation. Obtain it via the async handler:
let observation = try await ImageRequestHandler(sourceImage)
    .perform(GenerateForegroundInstanceMaskRequest())
guard let observation else { return }

// instanceAtPoint takes a NormalizedPoint and returns an IndexSet
let tapped = observation.instanceAtPoint(tapPoint)  // tapPoint: NormalizedPoint

let mask: CVPixelBuffer
if tapped.isEmpty {
    mask = try observation.generateMask(for: observation.allInstances)  // nothing tapped → all
} else {
    mask = try observation.generateMask(for: tapped)                    // selected instance(s)
}
```

**Alternative: Raw label access**

```swift
// allInstancesMask is a PixelBufferObservation (UInt8 label buffer).
// Read the label at the tap directly — no CVPixelBuffer locking required.
let labelMask = observation.allInstancesMask
let label = labelMask.pixel(at: tapPoint)  // Float; 0 = background

// Or scan every label byte via the unsafe pointer. The 27 SDK deprecates this call for
// every deployment target; on 27, use labelMask.pixelBuffer.withUnsafeBuffer
labelMask.withUnsafePointer { raw in
    let first = raw.load(fromByteOffset: 0, as: UInt8.self)
    _ = first
}
```

### Pattern 6: Hand Gesture Recognition (Pinch)

**Use case**: Detect pinch gesture for custom camera trigger or UI control.

```swift
let request = VNDetectHumanHandPoseRequest()
request.maximumHandCount = 1

try handler.perform([request])

guard let observation = request.results?.first else {
    return
}

let thumbTip = try observation.recognizedPoint(.thumbTip)
let indexTip = try observation.recognizedPoint(.indexTip)

// Check confidence
guard thumbTip.confidence > 0.5, indexTip.confidence > 0.5 else {
    return
}

// Calculate distance (normalized coordinates)
let dx = thumbTip.location.x - indexTip.location.x
let dy = thumbTip.location.y - indexTip.location.y
let distance = sqrt(dx * dx + dy * dy)

let isPinching = distance < 0.05  // Adjust threshold

// State machine for evidence accumulation
if isPinching {
    pinchFrameCount += 1
    if pinchFrameCount >= 3 {
        state = .pinched
    }
} else {
    pinchFrameCount = max(0, pinchFrameCount - 1)
    if pinchFrameCount == 0 {
        state = .apart
    }
}
```

### Pattern 7: Separate Multiple People

**Use case**: Apply different effects to each person or count people.

```swift
let handler = ImageRequestHandler(sourceImage)

guard let observation = try await handler.perform(GeneratePersonInstanceMaskRequest()) else {
    return
}

let peopleCount = observation.allInstances.count  // Up to 4

for personIndex in observation.allInstances {
    let personMask = try observation.generateScaledMask(
        for: IndexSet(integer: personIndex),
        scaledToImageFrom: handler
    )

    // Apply effect to this person only
    applyEffect(to: personMask, personIndex: personIndex)
}
```

**Crowded scenes (>4 people)**:

```swift
// Count faces to detect crowding
let faceRequest = VNDetectFaceRectanglesRequest()
try handler.perform([faceRequest])

let faceCount = faceRequest.results?.count ?? 0

if faceCount > 4 {
    // Fallback: Use single mask for all people
    let singleMaskRequest = VNGeneratePersonSegmentationRequest()
    try handler.perform([singleMaskRequest])
}
```

### Pattern 8: Body Pose for Action Classification

**Use case**: Fitness app that recognizes exercises (jumping jacks, squats, etc.)

```swift
// 1. Collect body pose observations
var poseObservations: [VNHumanBodyPoseObservation] = []

let request = VNDetectHumanBodyPoseRequest()
try handler.perform([request])

if let observation = request.results?.first {
    poseObservations.append(observation)
}

// 2. When you have the model's prediction window (60 frames here: 2 s at 30 fps, set in training),
//    build the input the Create ML model was trained on:
//    keypointsMultiArray() is [1, 3, joints] per frame (x, y, confidence; missing joints are 0),
//    so concatenating 60 of them on axis 0 gives [60, 3, joints]. Don't index recognizedPoints(.all):
//    dictionary order is unspecified, so joint columns would not line up with training.
if poseObservations.count == 60 {
    let frames = try poseObservations.map { try $0.keypointsMultiArray() }
    let multiArray = MLMultiArray(concatenating: frames, axis: 0, dataType: .double)

    // 3. Run inference with CreateML model
    let input = YourActionClassifierInput(poses: multiArray)
    let output = try actionClassifier.prediction(input: input)

    let action = output.label  // "jumping_jacks", "squats", etc.
    poseObservations.removeAll()  // start the next window
}
```

**When to use Pattern 8 vs 8b** Use the CreateML classifier (Pattern 8) when you must distinguish *multiple* exercise types or judge nuanced form. To count reps of *one* known movement, you do NOT need a model — Pattern 8b is more reliable, debuggable, and ships today with zero training data.

### Pattern 8b: Rep Counting Without Training (joint angle + hysteresis state machine)

**Use case**: Count squats/curls/pushups from the live camera. The naive approach — `if hipY < kneeY { reps += 1 }` — produces phantom reps the instant a noisy landmark crosses the threshold (it counts while the user stands still), and raw normalized Y is meaningless for depth (Vision's origin is bottom-left, and pixel distance changes with how far the user stands from the camera).

Two ideas fix it: measure a **joint angle** (scale- and position-invariant), and count only a **completed transition** through a hysteresis state machine — never an instantaneous predicate.

```swift
// 1. Joint angle at vertex B for A-B-C (e.g. hip-knee-ankle). Origin-agnostic.
func angle(_ a: CGPoint, _ b: CGPoint, _ c: CGPoint) -> Double {
    let v1 = CGVector(dx: a.x - b.x, dy: a.y - b.y)
    let v2 = CGVector(dx: c.x - b.x, dy: c.y - b.y)
    let mag = hypot(v1.dx, v1.dy) * hypot(v2.dx, v2.dy)
    guard mag > 0 else { return 180 }
    let cosine = max(-1, min(1, (v1.dx * v2.dx + v1.dy * v2.dy) / mag))
    return acos(cosine) * 180 / .pi
}

// 2. Pure, unit-testable counter. A rep = standing → bottom → standing.
//    Two thresholds (the hysteresis gap) reject jitter near a single edge.
struct SquatRepCounter {
    enum Phase { case standing, bottom }
    private(set) var phase: Phase = .standing
    private(set) var reps = 0
    private var framesAtBottom = 0
    let downAngle = 100.0, upAngle = 160.0, confirmFrames = 3

    mutating func update(kneeAngle: Double) -> Bool {
        switch phase {
        case .standing where kneeAngle <= downAngle:
            framesAtBottom += 1
            if framesAtBottom >= confirmFrames { phase = .bottom; framesAtBottom = 0 }
        case .bottom where kneeAngle >= upAngle:
            phase = .standing; reps += 1; return true   // the ONLY place a rep counts
        default: framesAtBottom = 0
        }
        return false
    }
}

// 3. Per frame: gate on confidence, average both legs, feed the counter.
func kneeAngle(_ obs: VNHumanBodyPoseObservation, imageSize: CGSize,
               minConfidence: VNConfidence = 0.5) -> Double? {
    // Scale first: normalized x and y use different units on a non-square frame, which skews angles.
    // imageSize is the oriented (display) size, not the raw pixel buffer's width and height
    func px(_ p: CGPoint) -> CGPoint { CGPoint(x: p.x * imageSize.width, y: p.y * imageSize.height) }
    func leg(_ h: VNHumanBodyPoseObservation.JointName,
             _ k: VNHumanBodyPoseObservation.JointName,
             _ a: VNHumanBodyPoseObservation.JointName) -> Double? {
        guard let h = try? obs.recognizedPoint(h), h.confidence > minConfidence,
              let k = try? obs.recognizedPoint(k), k.confidence > minConfidence,
              let a = try? obs.recognizedPoint(a), a.confidence > minConfidence else { return nil }
        return angle(px(h.location), px(k.location), px(a.location))
    }
    let l = leg(.leftHip, .leftKnee, .leftAnkle), r = leg(.rightHip, .rightKnee, .rightAnkle)
    switch (l, r) { case let (l?, r?): return (l + r) / 2; case let (l?, nil): return l
                    case let (nil, r?): return r; default: return nil }   // no confident pose
}
```

**Why this is reliable**
- **Angle, not pixels** — independent of camera distance and where the user stands in frame. Compute it on points scaled to the image's pixel size; raw normalized points stretch angles on any non-square frame.
- **Hysteresis + frame confirmation** — standing still keeps the angle near 175°; noise can't cross both the 100° down gate and the 160° up gate, so reps fire only on a real down-and-up.
- **Confidence gating** — drop frames where joints are occluded instead of counting garbage.
- **Pure counter** — `SquatRepCounter` and `angle` have no camera dependency; unit-test them with synthetic angle streams (standing → 0 reps, ten clean reps → 10, a single spike → 0).

**Production add-ons** Smooth the angle (EMA or 3-5 sample median) before the counter; calibrate thresholds per user from a 1-2s "stand still" baseline; require a minimum rep duration (~600 ms) to reject bouncing. For real-time video, run detection off the main thread.

**Cost**: no training data, no model.

### Pattern 9: Text Recognition (OCR)

**Use case**: Extract text from images, receipts, signs, documents.

```swift
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate  // Or .fast for real-time
request.recognitionLanguages = ["en-US"]  // Specify known languages
request.usesLanguageCorrection = true  // Helps accuracy

let handler = VNImageRequestHandler(cgImage: image)
try handler.perform([request])

guard let observations = request.results else {
    return
}

for observation in observations {
    // Get top candidate (most likely)
    guard let candidate = observation.topCandidates(1).first else { continue }

    let text = candidate.string
    let confidence = candidate.confidence

    // Get bounding box for specific substring
    if let range = text.range(of: searchTerm) {
        if let boundingBox = try? candidate.boundingBox(for: range) {
            // Use for highlighting
        }
    }
}
```

**Fast vs Accurate**:
- **Fast**: Real-time camera, large legible text (signs, billboards), character-by-character
- **Accurate**: Documents, receipts, small text, handwriting, ML-based word/line recognition

**Language tips**:
- Order matters: first language determines ML model for accurate path
- Use `automaticallyDetectsLanguage = true` only when language unknown
- `.fast` reads only some Latin-script languages; Chinese, Japanese, Korean and others need `.accurate`. Query `supportedRecognitionLanguages()` on the configured request

### Pattern 10: Barcode/QR Code Detection

**Use case**: Scan product barcodes, QR codes, healthcare codes.

```swift
let request = VNDetectBarcodesRequest()
request.symbologies = [.qr, .ean13]  // Specify only what you need!

let handler = VNImageRequestHandler(cgImage: image)
try handler.perform([request])

guard let observations = request.results else {
    return
}

for barcode in observations {
    let payload = barcode.payloadStringValue  // Decoded content
    let symbology = barcode.symbology  // Type of barcode
    let bounds = barcode.boundingBox  // Location (normalized)

    print("Found \(symbology): \(payload ?? "no string")")
}
```

**Performance tip**: Specifying fewer symbologies = faster scanning

**Revisions**: leave `revision` at its default, which is the latest for the SDK you link (`VNDetectBarcodesRequestRevision4`: more symbologies, better accuracy, supplemental payloads, inverted colors; observations may fall outside image bounds). Revisions 1 and 2 are deprecated.

### Pattern 11: DataScannerViewController (Live Scanning)

**Use case**: Camera-based text/barcode scanning with built-in UI.

```swift
import VisionKit

// Check support
guard DataScannerViewController.isSupported,
      DataScannerViewController.isAvailable else {
    // Not supported or camera access denied
    return
}

// Configure what to scan
let recognizedDataTypes: Set<DataScannerViewController.RecognizedDataType> = [
    .barcode(symbologies: [.qr]),
    .text(textContentType: .URL)  // Or nil for all text
]

// Create and present
let scanner = DataScannerViewController(
    recognizedDataTypes: recognizedDataTypes,
    qualityLevel: .balanced,  // Or .fast, .accurate
    recognizesMultipleItems: false,  // Center-most if false
    isHighFrameRateTrackingEnabled: true,  // For smooth highlights
    isPinchToZoomEnabled: true,
    isGuidanceEnabled: true,
    isHighlightingEnabled: true
)

scanner.delegate = self
present(scanner, animated: true) {
    do { try scanner.startScanning() } catch { print("Scanning failed to start: \(error)") }
}
```

**Delegate methods**:
```swift
func dataScanner(_ scanner: DataScannerViewController,
                 didTapOn item: RecognizedItem) {
    switch item {
    case .text(let text):
        print("Tapped text: \(text.transcript)")
    case .barcode(let barcode):
        print("Tapped barcode: \(barcode.payloadStringValue ?? "")")
    @unknown default: break
    }
}

// For custom highlights
func dataScanner(_ scanner: DataScannerViewController,
                 didAdd addedItems: [RecognizedItem],
                 allItems: [RecognizedItem]) {
    for item in addedItems {
        let highlight = createHighlight(for: item)
        scanner.overlayContainerView.addSubview(highlight)
    }
}
```

**Async stream alternative**:
```swift
for await items in scanner.recognizedItems {
    // Process current items
}
```

### Pattern 12: Document Scanning with VNDocumentCameraViewController

**Use case**: Scan paper documents with automatic edge detection and perspective correction.

```swift
import Vision
import VisionKit

guard VNDocumentCameraViewController.isSupported else { return }
let documentCamera = VNDocumentCameraViewController()
documentCamera.delegate = self
present(documentCamera, animated: true)

// In delegate. The protocol is not @MainActor: under Swift 6 a @MainActor view controller
// conforms with `@preconcurrency VNDocumentCameraViewControllerDelegate`, or with the
// compiler-checked isolated conformance `@MainActor VNDocumentCameraViewControllerDelegate`
func documentCameraViewController(_ controller: VNDocumentCameraViewController,
                                   didFinishWith scan: VNDocumentCameraScan) {
    controller.dismiss(animated: true)

    // Recognize text on each corrected page. The async API keeps the work off the main actor
    Task {
        do {
            for pageIndex in 0..<scan.pageCount {
                let image = scan.imageOfPage(at: pageIndex)
                guard let page = image.cgImage else { continue }
                // cgImage drops the orientation, so pass it (initializer: vision-diag.md, Step 0)
                let lines = try await RecognizeTextRequest()
                    .perform(on: page, orientation: CGImagePropertyOrientation(image.imageOrientation))
                print(lines.compactMap { $0.topCandidates(1).first?.string })
            }
        } catch {
            print("Text recognition failed: \(error)")
        }
    }
}

// The camera doesn't dismiss itself: do it on cancel and failure too
func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
    controller.dismiss(animated: true)
}

func documentCameraViewController(_ controller: VNDocumentCameraViewController,
                                   didFailWithError error: Error) {
    print("Document camera failed: \(error)")
    controller.dismiss(animated: true)
}
```

### Pattern 13: Document Segmentation (Custom Pipeline)

**Use case**: Detect document edges programmatically for custom camera UI.

```swift
let request = VNDetectDocumentSegmentationRequest()
let handler = VNImageRequestHandler(ciImage: inputImage)
try handler.perform([request])

guard let document = request.results?.first else {
    return
}

// Get corner points (normalized coordinates)
let topLeft = document.topLeft
let topRight = document.topRight
let bottomLeft = document.bottomLeft
let bottomRight = document.bottomRight

// Apply perspective correction with CoreImage. Scale to pixels; Vision and Core Image
// both use a lower-left origin, so no Y flip is needed here.
func pixels(_ p: CGPoint) -> CIVector {
    CIVector(cgPoint: VNImagePointForNormalizedPoint(p, Int(imageSize.width), Int(imageSize.height)))
}
let correctedImage = inputImage
    .applyingFilter("CIPerspectiveCorrection", parameters: [
        "inputTopLeft": pixels(topLeft),
        "inputTopRight": pixels(topRight),
        "inputBottomLeft": pixels(bottomLeft),
        "inputBottomRight": pixels(bottomRight)
    ])
```

**VNDetectDocumentSegmentationRequest vs VNDetectRectanglesRequest**:
- Document: ML-based, trained on documents, handles non-rectangles, returns one document
- Rectangle: Edge-based, finds any quadrilateral, CPU-only; returns one by default (set `maximumObservations = 0` for all) and skips any smaller than 20% of the image's shorter side (lower `minimumSize`)

### Pattern 14: Structured Document Extraction

**Use case**: Extract tables, lists, paragraphs with semantic understanding.

```swift
let request = RecognizeDocumentsRequest()
let observations = try await request.perform(on: imageData)

guard let document = observations.first?.document else {
    return
}

// Extract tables
for table in document.tables {
    for row in table.rows {
        for cell in row {
            let text = cell.content.text.transcript
            print("Cell: \(text)")
        }
    }
}

// Get detected data (emails, phones, URLs, dates)
let allDetectedData = document.text.detectedData
for data in allDetectedData {
    switch data.match.details {
    case .emailAddress(let email):
        print("Email: \(email.emailAddress)")
    case .phoneNumber(let phone):
        print("Phone: \(phone.phoneNumber)")
    case .link(let link):
        print("URL: \(link.url)")
    default: break
    }
}
```

**Document hierarchy**:
- Document → a container (title, text, paragraphs, tables, lists, barcodes)
- Table → rows → cells → content
- Content (a container) → text (transcript, lines, words, detectedData), paragraphs. `words` is `nil` for Chinese, Japanese, Korean and Thai

### Pattern 15: Real-time Phone Number Scanner

**Use case**: Scan phone numbers from camera like barcode scanner (from WWDC 2019).

```swift
// 1. Use region of interest to guide user
let textRequest = VNRecognizeTextRequest { request, error in
    guard let observations = request.results as? [VNRecognizedTextObservation] else { return }

    // Use domain knowledge to filter
    let numbers = observations.compactMap { observation in
        observation.topCandidates(1).first.flatMap { self.extractPhoneNumber(from: $0.string) }
    }

    // Build evidence over frames: Apple's sample waits for 10 sightings; tune it
    self.stringTracker.update(with: Set(numbers))
    if let stableNumber = self.stringTracker.getStableString(threshold: 10) {
        self.foundPhoneNumber(stableNumber)
        self.stringTracker.reset(stableNumber)  // or it reports again on every frame
    }
}

textRequest.recognitionLevel = .fast  // Real-time
textRequest.usesLanguageCorrection = false  // Codes, not natural text
textRequest.regionOfInterest = guidanceBox  // Crop to user's focus area; boxes become relative to it

// 2. String tracker for stability
class StringTracker {
    private var frame = 0
    private var seen: [String: (count: Int, lastFrame: Int)] = [:]

    // Call once per frame, even when nothing was read. Results flicker, so one missed frame
    // doesn't reset a count; a string unseen for more than 30 frames (about 1 s) is forgotten
    func update(with strings: Set<String>) {
        frame += 1
        for string in strings {
            seen[string] = (count: (seen[string]?.count ?? 0) + 1, lastFrame: frame)
        }
        seen = seen.filter { frame - $0.value.lastFrame <= 30 }
    }

    func getStableString(threshold: Int) -> String? {
        seen.filter { $0.value.count >= threshold }.max { $0.value.count < $1.value.count }?.key
    }

    func reset(_ string: String) {
        seen[string] = nil
    }
}
```

**Key techniques from WWDC 2019**:
- Use `.fast` recognition level for real-time
- Disable language correction for codes/numbers
- Use region of interest to improve speed and focus
- Build evidence over multiple frames (string tracker)
- Apply domain knowledge (phone number regex)

## Anti-Patterns

### Anti-Pattern 1: Processing on Main Thread

**Wrong**:
```swift
let request = VNGenerateForegroundInstanceMaskRequest()
let handler = VNImageRequestHandler(cgImage: image)
try handler.perform([request])  // Blocks UI!
```

**Right**:
```swift
@concurrent
func foregroundMask(in image: CGImage) async throws -> VNInstanceMaskObservation? {
    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: image)
    try handler.perform([request])  // blocks a pool thread, not the UI
    return request.results?.first
}

// From @MainActor code
mask = try await foregroundMask(in: image)
```

See skills/vision-diag.md Pattern 5a, and axiom-concurrency (skills/swift-concurrency.md) for `@concurrent`.

**Why it matters**: Vision is resource-intensive. Blocking main thread freezes UI.

### Anti-Pattern 2: Ignoring Confidence Scores

**Wrong**:
```swift
let thumbTip = try observation.recognizedPoint(.thumbTip)
let location = thumbTip.location  // May be unreliable!
```

**Right**:
```swift
let thumbTip = try observation.recognizedPoint(.thumbTip)
guard thumbTip.confidence > 0.5 else {
    // Low confidence - landmark unreliable
    return
}
let location = thumbTip.location
```

**Why it matters**: Low confidence points are inaccurate (occlusion, blur, edge of frame).

### Anti-Pattern 3: Forgetting Coordinate Conversion

**Wrong** (mixing coordinate systems):
```swift
// Vision uses lower-left origin
let visionPoint = recognizedPoint.location  // (0, 0) = bottom-left

// UIKit uses top-left origin
let uiPoint = CGPoint(x: visionPoint.x, y: visionPoint.y)  // WRONG!
```

**Right**:
```swift
let visionPoint = recognizedPoint.location

// Convert to UIKit coordinates
let uiPoint = CGPoint(
    x: visionPoint.x * imageWidth,
    y: (1 - visionPoint.y) * imageHeight  // Flip Y axis
)
```

**Why it matters**: Mismatched origins cause UI overlays to appear in wrong positions.

### Anti-Pattern 4: Setting maximumHandCount Too High

**Wrong**:
```swift
let request = VNDetectHumanHandPoseRequest()
request.maximumHandCount = 6  // "Just in case" (the Revision 1 maximum)
```

**Right**:
```swift
let request = VNDetectHumanHandPoseRequest()
request.maximumHandCount = 1  // Only compute what you need (default is 2)
```

**Why it matters**: Performance scales with `maximumHandCount`. Pose computed for all detected hands ≤ max.

### Anti-Pattern 5: Using ARKit When Vision Suffices

**Wrong** (if you don't need AR):
```swift
// Requires AR session just for body pose
let arSession = ARBodyTrackingConfiguration()
```

**Right**:
```swift
// Vision works offline on still images
let request = VNDetectHumanBodyPoseRequest()
```

**Why it matters**: ARKit body pose requires rear camera, AR session, supported devices. Vision body pose works on still images and offline, on every platform except watchOS.

## Pressure Scenarios

### Scenario 1: "Just Ship the Feature"

**Context**: Product manager wants subject lifting "like in Photos app" by Friday. You're considering skipping background processing.

**Pressure**: "It's working on my iPhone 15 Pro, let's ship it."

**Reality**: A `VN` request handler blocks the thread it runs on. On the main thread the UI freezes until the request finishes, and an older device takes longer.

**Correct action**:
1. Implement background queue
2. Add loading indicator
3. Test on iPhone 12 or earlier

**Push-back template**: "Subject lifting works, but it freezes the UI while it runs, and for longer on older devices. I need to move it off the main thread and test on an older iPhone before we ship."

### Scenario 2: "Training Our Own Model"

**Context**: Designer wants to exclude hands from subject bounding box. Engineer suggests training custom CoreML model for specific object detection.

**Pressure**: "We need perfect bounds, let's train a model."

**Reality**: Training requires a labeled dataset (start with about 30 annotated images per class and expect to need hundreds, so usually weeks of work) and ongoing maintenance, and still won't generalize to new objects. Built-in Vision APIs + hand pose solve it without training.

**Correct action**:
1. Explain Pattern 1 (combine subject mask + hand pose)
2. Build a small prototype to demonstrate
3. Compare against what training needs (a labeled dataset, then maintenance)

**Push-back template**: "A trained model needs a labeled dataset and only works for specific objects. I can combine Vision APIs to solve this without training, and it'll work for any object."

## Checklist

Before shipping Vision features:

**Performance**:
- ☑ All Vision requests run on background queue
- ☑ UI shows loading indicator during processing
- ☑ Tested on iPhone 12 or earlier (not just latest devices)
- ☑ `maximumHandCount` set to minimum needed value

**Accuracy**:
- ☑ Confidence scores checked before using landmarks
- ☑ Fallback behavior for low confidence observations
- ☑ Handles case where no subjects/hands/people detected

**Coordinates**:
- ☑ Vision coordinates (lower-left origin) converted to UIKit (top-left)
- ☑ Normalized coordinates scaled to pixel dimensions
- ☑ UI overlays aligned correctly with image

**Platform Support**:
- ☑ `#available` gates on `OS27` requests (tap-to-segment), with a 26 fallback
- ☑ Tested on actual devices, not just simulator

**Edge Cases**:
- ☑ Handles images with no detectable subjects
- ☑ Handles partially occluded hands/bodies
- ☑ Handles hands/bodies near image edges
- ☑ Handles >4 people for person instance segmentation

**CoreImage Integration** (if applicable):
- ☑ HDR preservation verified with high dynamic range images
- ☑ Mask resolution matches source image
- ☑ Use `generateScaledMask(for:scaledToImageFrom:)` for compositing; reserve `generateMaskedImage(for:imageFrom:croppedToInstancesExtent:)` (with `croppedToInstancesExtent: true`) for a tight-cropped masked image

**Text/Barcode Recognition** (if applicable):
- ☑ Recognition level matches use case (fast for real-time, accurate for documents)
- ☑ Language correction disabled for codes/serial numbers
- ☑ Barcode symbologies limited to actual needs (performance)
- ☑ Region of interest used to focus scanning area
- ☑ Multiple candidates checked (not just top candidate)
- ☑ Evidence accumulated over frames for real-time (string tracker)
- ☑ DataScannerViewController availability checked before presenting

## Resources

**WWDC**: 2018-716, 2019-234, 2020-10099, 2021-10040, 2021-10041, 2022-10024, 2022-10025, 2025-272, 2023-10176, 2023-111241, 2020-10653, 2026-237

**Docs**: /vision, /visionkit, /vision/vnrecognizetextrequest, /vision/vndetectbarcodesrequest, /vision/generateiterativesegmentationrequest

**Skills**: skills/vision-ref.md, skills/vision-diag.md
