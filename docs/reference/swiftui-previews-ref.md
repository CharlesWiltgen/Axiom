---
name: swiftui-previews-ref
description: Reference — Complete SwiftUI preview API guide covering #Preview macro, @Previewable, PreviewModifier, PreviewTrait, canvas modes, Variant Mode, and Development Assets
---

# SwiftUI Previews API Reference

The API reference for building SwiftUI previews: the `#Preview` macro forms, `@Previewable`, `PreviewModifier`, preview traits, canvas modes, and known issues.

## When to Use This Reference

Use this reference when:

- Looking up the exact signature of `#Preview` (basic, named, traits, widget, Live Activity forms)
- Choosing between `PreviewTrait` values (`.landscapeLeft`, `.sizeThatFitsLayout`, `.fixedLayout`, `.modifier`)
- Working out what Variants mode varies for you and what needs explicit code
- Setting up Development Assets for preview-only resources
- Debugging "Cannot preview in this file. Failed to launch" on framework and package targets
- Migrating from `PreviewProvider`, which the iOS 27 SDK deprecates

## Example Prompts

Questions you can ask your assistant that will draw from this reference:

- "What's the full signature of `#Preview(_:traits:_:body:)`?"
- "How do I write a `PreviewModifier` for shared expensive setup?"
- "Where can I use `@Previewable`? Does it work in UIKit previews?"
- "What's the difference between Live, Resizable, Selectable, and Variants modes in the canvas?"
- "How do I preview a widget with a `TimelineProvider` versus specific entries?"
- "What's the workaround for 'Cannot preview in this file. Failed to launch' on a package target?"

## What's Covered

### `#Preview` Macro
- Basic, named, and traits forms; full signatures
- `arguments:` form (Xcode 27), with one preview per argument
- Widget forms: `as:` with `timelineProvider:` or `timeline:`
- Live Activity form: `as:`, `using:`, and `contentStates:`
- `Preview.ViewTraits`

### `@Previewable` Macro
- Inline `DynamicProperty` declarations at the root of a `#Preview` body, with no wrapper view
- Root-scope and declare-first rules; SwiftUI only, not UIKit or AppKit

### `PreviewModifier` Protocol
- `makeSharedContext() async throws -> Context` and `body(content:context:)`
- Shared `@Observable` state and SwiftData `ModelContainer` examples
- Applying it with `traits: .modifier(...)`

### `PreviewTrait`
- `.landscapeLeft`, `.landscapeRight`, `.portrait`, `.portraitUpsideDown`
- `.sizeThatFitsLayout`, `.fixedLayout(width:height:)`, `.modifier(_:)`, `.assistiveAccess`
- Code traits vs canvas settings

### Canvas
- Modes: Live (default, interactive), Resizable (Xcode 27, drag to any size), Selectable (double-click an element to highlight its code), Variants (fan out one device setting)
- Variants dimensions: Display, Color Scheme, Contrast, Control Borders, Orientation, and Dynamic Type; right-to-left needs code or a localization
- Device Settings popover, and combining it with Variants to narrow the matrix
- Preview Device selection

### Development Assets
- Preview-only resources, set up under the target's General tab and stripped from App Store builds

### Xcode Tooling
- Coding intelligence's "Generate a Preview"
- `XCPreviewAgent`, which hosts previews when the active scheme has no app that depends on the file's target
- `LibraryContentProvider` for listing custom views and modifiers in Xcode's Library

### Known Issues
- "Failed to launch" on framework and package targets
- Cache corruption fix sequence
- `@Previewable` outside `#Preview`
- `#if ENABLE_PREVIEWS` never fires; `XCODE_RUNNING_FOR_PREVIEWS` instead

### Migration from `PreviewProvider`
- `PreviewProvider` and the `preview*` modifiers are deprecated in the iOS 27 SDK, though a conformance compiles without a warning
- Mapping: `previewDisplayName` → name argument, `previewLayout` → `.sizeThatFitsLayout` / `.fixedLayout`, `previewDevice` → canvas dropdown

## Documentation Scope

This page documents the `previews-ref` skill (in the `axiom-swiftui` suite), which covers the SwiftUI preview API surface. The [swiftui-previews](/skills/ui-design/swiftui-previews) page covers the discipline: the five performance rules, environment setup, the variant matrix, and when not to use previews.

## Related

- [swiftui-debugging](/skills/ui-design/swiftui-debugging) – Diagnoses preview crashes, a different problem from API usage
- [swiftui-performance](/skills/ui-design/swiftui-performance) – Runtime performance, as opposed to preview build speed
- [accessibility-diag](/diagnostic/accessibility-diag) – What to look for in Dynamic Type and right-to-left variants
- [swiftdata](/skills/persistence/swiftdata) – `ModelContainer` setup for SwiftData previews

## Resources

**WWDC**: 2020-10149 (Structure your app for SwiftUI previews), 2023-10252 (Build programmatic UI with Xcode Previews), 2024-10144 (What's new in SwiftUI — `@Previewable`)

**Docs**: /swiftui/preview(_:body:), /swiftui/preview(_:traits:_:body:), /swiftui/previewable(), /swiftui/previewmodifier, /swiftui/previewmodifier/makesharedcontext(), /developertoolssupport/previewtrait, /developertoolssupport/librarycontentprovider
