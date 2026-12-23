
# AVFoundation Video & Media-Engine Reference

Companion to `avfoundation-ref.md` (which is audio-only). Covers AVFoundation's async video write / export / render engine, the genuinely new iOS 27 capabilities, and the Swift-only deprecations that retire the old callback/KVO surface. Signatures verified against the iPhoneOS 27 SDK.

**Availability is per-section — read the tags.** The async write/export engine (`start()`, `inputReceiver(for:)`, `export(to:as:)`, `states(updateInterval:)`) is baseline, NOT new in 27. Only resumable export, the writing planner, the renderer `Receiver` pipeline, Apple Log 2, and audio-detach are `OS27`. New-in-27 types are watchOS-unavailable unless noted.

## Quick Reference

| API | Availability | Note |
|-----|-----|------|
| `AVAssetWriter.start() throws` | baseline | replaces Swift-deprecated `startWriting()` |
| `AVAssetWriter.inputReceiver(for:)` → `await receiver.append(_:)` | baseline | replaces per-input `append`/adaptor |
| `AVAssetExportSession.export(to:as:) async throws` | baseline | replaces `exportAsynchronously` |
| `AVAssetExportSession.states(updateInterval:)` | baseline | AsyncSequence; replaces `progress` KVO |
| `configureForResumableExport()` + `ResumptionState` | `OS27` | resume a partial export |
| `AVAssetWritingPlanner` + `AVAssetVideoTrackPlan` | `OS27` | segment-based writing |
| `AVSampleBufferVideoRenderer.Receiver` enqueue pipeline | `OS27` | async enqueue with backpressure |
| `AVVideoLogTransferFunctionKey` (Apple Log / Log 2) | `OS27` | tag written video as log |
| `AVPlayer.setDisconnectedFromSystemAudio(_:)` | `OS27` (not macOS) | detach playback audio |

## The async write/export engine (baseline — not new in 27)

These shipped before iOS 27. They matter here because iOS 27 **deprecates their predecessors in Swift** (next section) — but the replacements are baseline, so migrating off the deprecated calls needs **no `@available` gate**.

```swift
// Writing — inputReceiver(for:) attaches the input (was: writer.add(input)), so call it before start():
let receiver = writer.inputReceiver(for: input) // AVAssetWriterInput.SampleBufferReceiver
try writer.start()                              // was: writer.startWriting() -> Bool
writer.startSession(atSourceTime: firstTime)    // required before the first append
try await receiver.append(readySampleBuffer)    // CMReadySampleBuffer<…>; nonisolated(nonsending)
// receiver.appendImmediately(_:) throws -> Bool   // non-async fast path
receiver.finish()                               // no more samples for this input
await writer.finishWriting()

// Exporting — export(to:as:) async, states stream:
let states = session.states(updateInterval: 0.5)   // Sendable; capture this, not the non-Sendable session
let monitor = Task {
    for await state in states { _ = state }        // AVAssetExportSession.State
}
try await session.export(to: url, as: .mp4)
monitor.cancel()
```

`startSessionAtSourceTime:` / `endSessionAtSourceTime:` are **not** deprecated and still bound a writing session. `inputReceiverRequestingMultiPass(for:)` returns `(SampleBufferReceiver, MultiPassController)` for multi-pass encodes.

## Swift-only deprecations → migration

Every row is a Swift-only deprecation (`#if __swift__`): ObjC callers are unaffected; Swift callers get a warning. The replacements all predate iOS 27, so this migration needs no availability gate.

| Deprecated (Swift) | Since | Replacement |
|------|------|------|
| `AVAssetExportSession.exportAsynchronously(completionHandler:)` | iOS 18 | `export(to:as:) async throws` |
| `AVAssetExportSession.progress` | iOS 27 | `states(updateInterval:)` |
| `AVAssetExportSession.cancelExport()` | iOS 27 | `Task.cancel()` |
| `AVAssetWriter.startWriting()` | iOS 27 | `start()` |
| `AVAssetWriter.add(_:)`, `AVAssetWriterInput.append(_:)` | iOS 27 | `AVAssetWriter.inputReceiver(for:)` |
| `AVAssetWriterInputPixelBufferAdaptor` | iOS 27 | `AVAssetWriter.inputPixelBufferReceiver(for:pixelBufferAttributes:)` |

## NEW in iOS 27

### Resumable export (`OS27`)

```swift
@available(iOS 27, *)
func resume(_ session: AVAssetExportSession, to url: URL, tmp: URL) async throws {
    session.directoryForTemporaryFiles = tmp                  // required; must already exist
    switch await session.configureForResumableExport() {      // async, NON-throwing; call after all other settings
    case .resumable(let isResumingFromPreviousState): print("continuing: \(isResumingFromPreviousState)")
    case .notResumable(let failureReason): print("normal export: \(failureReason)")
    @unknown default: break
    }
    try await session.export(to: url, as: .mp4)
}
```

`configureForResumableExport() async -> AVAssetExportSession.ResumptionState` lets an interrupted export pick up where it left off instead of re-encoding from zero, for encoders that support it. It resumes only when the new session is configured identically and `directoryForTemporaryFiles` is the same URL, so derive that URL deterministically, use a different one per export, and delete it if the export will never be resumed. On `.notResumable` the export still runs, from the beginning.

### Segment-based writing: `AVAssetWritingPlanner` (`OS27`)

The planner is constructed with a temp directory; the segment shape lives on `AVAssetVideoTrackPlan`; `plan(_:segmentHandler:)` drives generation and `executePlan()` assembles the result.

```swift
@available(iOS 27, *)
func writeSegments(_ trackID: CMPersistentTrackID,
                   _ segmentConfigs: [AVPlannedVideoSegmentConfiguration],
                   tmp: URL) async throws -> AVComposition {
    let planner = try AVAssetWritingPlanner(directoryForTemporaryFiles: tmp)
    let trackPlan = AVAssetVideoTrackPlan(
        videoCodecType: .hevc,
        encoderSpecification: nil,
        mediaType: .video,
        segmentConfigurations: segmentConfigs,
        assemblyTrackID: trackID)
    planner.plan(trackPlan) { request in        // @Sendable (AVPlannedSegmentWritingRequest) async throws -> SegmentResult
        // …write the requested segment…
        return .success
    }
    return try await planner.executePlan()      // -> AVComposition
}
```

`AVAssetWritingPlanner.segmentBoundaryGuidelinesForVideo(codecType:encoderSpecification:)` returns guidance for choosing cut points. The temporary directory must exist and be writable, be unique per export, and be the same URL when resuming. `executePlan()` returns a composition of the finished segments; write the movie by exporting it, for example with the passthrough preset.

### Concurrency-native rendering: sample-buffer `Receiver` (`OS27`)

An `AVSampleBufferRenderSynchronizer` vends a `Receiver` for a renderer; the receiver's enqueue is `async` and returns an `EnqueueResult`, so backpressure is explicit rather than a silent drop. `AVSampleBufferAudioRenderer` has a parallel API.

```swift
@available(iOS 27, *)
func feed(_ synchronizer: AVSampleBufferRenderSynchronizer,
          _ renderer: AVSampleBufferVideoRenderer,
          _ buffer: CMReadySampleBuffer<CMSampleBuffer.DynamicContent>) async throws {
    let receiver = synchronizer.sampleBufferReceiver(adding: renderer)   // -> Receiver (sending)
    let result = try await receiver.enqueue(buffer)                      // -> EnqueueResult; nonisolated(nonsending)
    _ = result
    events: for await event in receiver.renderingEventsAfterFinishedEnqueuing {   // RenderingEvent
        switch event {   // break out when done monitoring; code after the loop waits until you do
        case .didFailToDecode(let errors): print(errors)
        case .requiresFlushToResumeDecoding, .failed: break events
        @unknown default: break
        }
    }
    _ = await synchronizer.removeReceiver(receiver, at: .zero) // async -> Bool
}
```

`receiver.enqueueImmediately(_:) -> EnqueueResult` is the synchronous variant. `sampleBufferReceiver(adding:)` / `removeReceiver(_:at:)` live on `AVSampleBufferRenderSynchronizer`, spelled the same unlabeled way for the video and audio overloads.

### Writing Apple Log video (`OS27`)

The key goes inside `AVVideoColorPropertiesKey` in an `AVAssetWriterInput`'s output settings, not at the top level. To *capture* in log, set the device's `activeColorSpace` instead (`.appleLog`, `.appleLog2`).

```swift
let settings: [String: Any] = [
    AVVideoCodecKey: AVVideoCodecType.hevc,
    AVVideoWidthKey: 3840,
    AVVideoHeightKey: 2160,
    AVVideoColorPropertiesKey: [
        AVVideoLogTransferFunctionKey: AVVideoLogTransferFunction_AppleLog2,
        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_2020,
    ],
]
```

For `AVVideoLogTransferFunction_AppleLog`, also set `AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_2020`. For `_AppleLog2`, leave the primaries out. Never set `AVVideoTransferFunctionKey` alongside the log key. Source pixel buffers must carry matching color attachments.

### Typed buffer attachments (`OS27`)

Swift-typed replacement for the untyped `CMSetAttachment` / `CVBufferSetAttachment` + `kCVImageBuffer*` CFString surface, where a wrong value type fails **silently**. CoreVideo is the substrate; CoreMedia typealiases it and adds 20 typed sample-buffer keys — one feature, not two.

The payoff: a processed frame that silently loses its color tagging because nobody propagated attachments.

```swift
@available(anyAppleOS 27, *)
func tagOutput(_ src: CVReadOnlyPixelBuffer, _ dst: inout CVMutablePixelBuffer) {
    dst.attachments.propagate(from: src.attachments)     // carries colorPrimaries, transferFunction, ...
    let primaries = src.attachments.colorPrimaries       // CVImageColorPrimaries?  (typed, not CFString)
    let disparity = src.attachments.horizontalDisparityAdjustment  // Int32 — NOT optional
}
```

**The gate is a type, not a platform.** Typed `.attachments` exists only on the Swift-native buffers (`CVReadOnlyPixelBuffer`, `CVMutablePixelBuffer`, `CMReadySampleBuffer`, `CMReadOnlyDataBlockBuffer`, `CMMutableDataBlockBuffer`). The classic CFType `CMSampleBuffer` does **not** get it and keeps the untyped `CMAttachmentBearerAttachments` (`Any` values). Adopting typed attachments means first adopting the Swift-native buffer types.

| Trap | Rule |
|---|---|
| `CVAttachmentAccess` is `~Escapable` | Its lifetime is tied to the buffer. You cannot store or return `buffer.attachments` — **compile error**. Use `.copy()` → `CVAttachmentContainer` (Sendable) to outlive the buffer |
| `propagate(from:)` ≠ `copy()` | `propagate` copies only keys marked propagating; `copy()` copies both |
| Propagation mode is a compiler-enforced phantom type | `CVAttachmentKeyDefinition<ShouldPropagate, V>` vs `<ShouldNotPropagate, V>`. Overriding requires the raw subscript with a `(value, mode)` tuple |
| Optionality differs by key kind | `CVAttachmentKeyDefinition` → `V?`; `…WithDefault` → **non-optional `V`** |
| "Absent" vs "present but default" | Only `attachedMode(of:)` distinguishes them — it tests presence without decoding |

**Availability trap**: `postDecodeProcessingSequenceMetadata` / `…FrameMetadata` are **macOS-only** (`@available(iOS, unavailable)` and the same for tvOS/watchOS/visionOS). The symbolgraph reports `introduced: 27` on all five platforms and puts the unavailability in a sibling `isUnconditionallyUnavailable: true` field — read `introduced` alone and you will document an unavailable API as shipping.

**`CMReadySampleBuffer` is an iOS 26 type**, not 27 — the Sendable sample-buffer migration landed in 26 and 27 only builds typed attachments on top of it.

Custom keys are first-class: extend the `*AttachmentKeyDefinitions` enum and conform `CVAttachmentValueRepresentable`. For a `RawRepresentable` whose `RawValue` is itself attachment-representable, the two protocol requirements come from a default implementation — but you must still **declare** the conformance, exactly as Apple's own types do. Omitting it is a compile error, not free inference.

### Detach playback from system audio (`OS27`, not macOS)

`@available(iOS 27, tvOS 27, watchOS 27, visionOS 27, *)`, `@available(macOS, unavailable)`, `@available(macCatalyst, unavailable)` — note the inverse platform set (watchOS yes, macOS/Catalyst no):

```swift
player.setDisconnectedFromSystemAudio(true) { /* completion */ }
let detached = player.disconnectedFromSystemAudio   // Bool, nonisolated
```

## Concurrency posture

AVFoundation's media engine is `async`- and `Sendable`-first **without** broad `@MainActor` isolation. The async append/enqueue entry points are `nonisolated(nonsending)` — they run on the caller's executor, integrating into actor-isolated code without forcing a hop; ownership crosses boundaries via `sending` parameters. In Swift 6 code prefer the async forms over the deprecated callback/KVO surface.

## Resources

**Docs**: /avfoundation/avassetexportsession, /avfoundation/avassetwriter, /avfoundation/avassetwritingplanner, /avfoundation/avsamplebuffervideorenderer

**Skills**: avfoundation-ref (audio), camera-capture-ref, axiom-concurrency (Swift 6 async/Sendable)
