# textkit-auditor

Scans Swift code for TextKit issues — both known anti-patterns like silent TextKit 1 fallback triggers, glyph-API code that treats a glyph as a character and breaks on Arabic/Hebrew/Thai/Indic text, NSRange mixed with TextKit 2 APIs, and unstated Writing Tools configuration, and architectural gaps like missing fallback detection, SwiftUI wrappers that drop TextKit 2 properties, missing `isWritingToolsActive` checks during programmatic mutations, and untested RTL handling in custom layout fragments.

## What It Does

- Detects 6 known anti-patterns (direct `.layoutManager` access forcing one-way TextKit 1 fallback, `NSLayoutManager` direct instantiation or delegate adoption, glyph-counted APIs `numberOfGlyphs`/`glyphRange`/`glyphIndex`, `NSRange` passed to TextKit 2 APIs without conversion, unstated `writingToolsBehavior`/`allowedWritingToolsResultOptions` on edit views, missing `isWritingToolsActive` guard on programmatic mutations)
- Identifies architectural gaps (missing fallback detection — `textLayoutManager == nil` on UIKit, `willSwitchToNSLayoutManagerNotification` on AppKit — so silent fallback goes undetected, measurement code that treats a glyph as a character, so it "works" for English but breaks on complex scripts, `allowedWritingToolsResultOptions` not matched to editor content model, missing `textViewWritingToolsWillBegin`/`textViewWritingToolsDidEnd` lifecycle gating, SwiftUI `UIViewRepresentable`/`NSViewRepresentable` wrappers not forwarding TextKit 2 properties, custom attributes drawn by an `NSLayoutManager` subclass with no TextKit 2 drawing to replace it, large attributed-string assignments on main thread, autosave/undo not disabled during Writing Tools sessions, custom `NSTextLayoutFragment` subclasses untested on RTL, a `UIViewRepresentable` text view used instead of `TextEditor` that calls a TextKit 1 API such as `.layoutManager`, which drops Writing Tools to the panel experience, or doesn't forward the Writing Tools properties)
- Correlates findings that compound into higher severity (`.layoutManager` access loses the inline Writing Tools experience, glyph-as-character code + complex scripts corrupts layout, missing `isWritingToolsActive` check + autosave timer corrupts mid-generation results, `NSLayoutManager` subclass + custom rendering blocks any migration path)
- Produces a TextKit Modernity Health Score (MODERN / MIXED / LEGACY)

## How to Use

**Natural language:**
- "Can you check my text editor for TextKit issues?"
- "Why isn't Writing Tools appearing in my text view?"
- "Review my UITextView code"
- "Check for TextKit 2 compatibility"
- "I need to add a text editor, can you review the implementation?"

**Explicit command:**
```bash
/axiom:audit textkit
```

## Related

- [textkit-ref](/reference/textkit-ref) – TextKit 2 architecture, migration patterns from TextKit 1, Writing Tools integration, SwiftUI TextEditor + AttributedString
- [accessibility-auditor](/agents/accessibility-auditor) – overlaps on accessibility regressions when TextKit 1 fallback fires (rotor, Mark Up, navigation)
- [concurrency-auditor](/agents/concurrency-auditor) – overlaps on background `NSAttributedString` construction crossing actor boundaries
- [swift-performance-analyzer](/agents/swift-performance-analyzer) – overlaps on main-thread stalls when loading large documents
- [swiftui-performance-analyzer](/agents/swiftui-performance-analyzer) – overlaps on SwiftUI `UIViewRepresentable` wrappers re-creating text views on every render
- [storage-auditor](/agents/storage-auditor) – overlaps on saved-document file location and protection
- [health-check](/agents/health-check) – includes textkit-auditor in project-wide scans
