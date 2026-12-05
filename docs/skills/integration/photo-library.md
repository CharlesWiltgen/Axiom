---
name: photo-library
description: PhotosPicker, PHPickerViewController, photo selection, limited library access, save to camera roll, PHPhotoLibrary permissions, Transferable image loading, PHPhotoLibraryChangeObserver, Swift 6 strict concurrency isolation
---

# Photo Library

This skill gives your assistant privacy-first patterns for picking photos and working with the user's photo library: `PhotosPicker` (SwiftUI), `PHPickerViewController` (UIKit), limited library access, saving to the camera roll, and observing library changes.

## When to Use

Use this skill when you're:
- Letting users select photos from their library
- Choosing between `PhotosPicker` and `PHPickerViewController`
- Handling limited photo library access
- Saving photos or videos to the camera roll
- Loading images from a `PhotosPickerItem` with `Transferable`
- Observing photo library changes for a gallery UI
- Requesting the right permission level, or none at all
- Using PhotoKit from a `@MainActor` type under Swift 6 strict concurrency

## Example Prompts

Questions you can ask your assistant that will draw from this skill:

- "How do I let users pick photos in SwiftUI?"
- "What's the difference between `PHPickerViewController` and `PhotosPicker`?"
- "How do I save a photo to the camera roll?"
- "How do I handle limited photo access?"
- "How do I load an image from a `PhotosPickerItem`?"
- "A user granted limited access but says they can't see their photos. What's wrong?"
- "Why does my `photoLibraryDidChange` need to be `nonisolated`?"
- "My photo gallery crashes with `_dispatch_assert_queue_fail` after the Swift 6 migration"
- "Should I wrap `PHAsset` in an `@unchecked Sendable` box to pass it between actors?"
- "How do I stop picked photos carrying GPS coordinates to my backend?" (iOS 27)
- "How do I let users create or post to a shared album from my app?" (iOS 27)
- "How do I restrict which image formats get decoded from untrusted data?" (iOS 27)
- "Why does my app crash when a user picks a 48MP photo?"

## What This Skill Provides

### Photo Picker Patterns
- SwiftUI `PhotosPicker` with single and multiple selection
- Embedded inline `PhotosPicker` with continuous selection
- UIKit `PHPickerViewController` with filters and a delegate
- Embedded UIKit picker with live updates
- Filter combinations (`.any`, `.all`, `.not`)
- Why `UIImagePickerController` is the wrong tool for photo selection
- Preserving HDR content with `preferredItemEncoding`
- Stripping location and captions with `metadataOptions`, and seeding the picker's search field (iOS 27)

### Permission Strategy
- `PhotosPicker` and `PHPickerViewController` need no permission, because the system handles privacy
- `.addOnly` for saving photos without read access
- `.readWrite` only when building a gallery browser
- Handling `.limited` status with `presentLimitedLibraryPicker`, and suppressing the automatic limited-access alert
- The Info.plist usage descriptions each level needs

### Image Loading
- Custom `Transferable` types for HEIF/HEIC, which the default `Image` representation doesn't load
- Async loading with error handling
- Why `loadTransferable` is safe to wrap in a continuation and `PHImageManager.requestImage` is not
- Progress reporting for large files
- Downsampling with ImageIO, so a 48MP photo doesn't get your app terminated for using too much memory
- Restricting which formats ImageIO decodes from untrusted data with `kCGImageSourceAllowableTypes` (iOS 27)

### Library Management
- Saving photos and videos with `PHAssetCreationRequest`
- Observing library changes with `PHPhotoLibraryChangeObserver`
- System sheets for creating, posting to, and customizing shared albums (iOS 27)

### Swift 6 Strict Concurrency
- A `nonisolated` change observer with a `Task { @MainActor in }` hop, and why two of the compiler's fix-its (`@preconcurrency` and an isolated conformance) build cleanly but crash at runtime
- `performChanges { @Sendable in }` when the call site is actor-isolated
- Which PhotoKit types are already `Sendable`, so they never need an `@unchecked Sendable` wrapper
- Ordering and fetch-result laziness caveats for gallery UIs

### Handling Pushback
What to say when someone asks for a shortcut:
- A request for full library access "to be safe" when a picker would do
- Support tickets saying "no photos available" from users who granted limited access
- A request to cache or preload because large photos load slowly

## Key Pattern

### SwiftUI PhotosPicker (No Permission Needed)

```swift
import SwiftUI
import PhotosUI

struct PhotoSelectionView: View {
    @State private var selectedItem: PhotosPickerItem?
    @State private var selectedImage: Image?

    var body: some View {
        PhotosPicker(selection: $selectedItem, matching: .images) {
            Label("Select Photo", systemImage: "photo")
        }
        .onChange(of: selectedItem) { _, newItem in
            Task {
                if let data = try? await newItem?.loadTransferable(type: Data.self),
                   let uiImage = UIImage(data: data) {
                    selectedImage = Image(uiImage: uiImage)
                }
            }
        }
    }
}
```

## Documentation Scope

This page documents the `photo-library` skill (in the `axiom-media` suite), which your assistant uses when you implement photo selection and library features. Beyond the patterns above, the skill includes anti-patterns and a pre-ship checklist.

## Related

- [photo-library-ref](/reference/photo-library-ref) – Complete PhotoKit and picker API reference
- [camera-capture](/skills/integration/camera-capture) – Use instead when you're building a custom camera UI with `AVCaptureSession`
- [camera-capture-diag](/diagnostic/camera-capture-diag) – Troubleshooting a custom camera once you've moved past the system picker
- [isolation-inheritance-diag](/diagnostic/isolation-inheritance-diag) – Diagnosing the `_dispatch_assert_queue_fail` crashes PhotoKit callbacks cause under Swift 6, and why re-fetching by `localIdentifier` is about staleness rather than isolation

## Resources

**WWDC**: 2020-10652, 2020-10641, 2022-10023, 2023-10107

**Docs**: /photosui/phpickerviewcontroller, /photosui/photospicker, /photos/phphotolibrary
