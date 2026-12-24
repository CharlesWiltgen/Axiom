
# Typography Reference

Complete reference for typography on Apple platforms including San Francisco font system, text styles, Dynamic Type, tracking, leading, and internationalization.

## San Francisco Font System

### Font Families

**SF Pro** and **SF Pro Rounded** (iOS, iPadOS, macOS, tvOS)
- Main system fonts for most UI elements
- Rounded variant for friendly, approachable interfaces (e.g., Reminders app)

**SF Compact** and **SF Compact Rounded** (watchOS, narrow columns)
- Optimized for constrained spaces and small sizes
- watchOS default system font

**SF Mono** (Code environments, monospaced text)
- Monospaced font for code editors and technical content
- Consistent character widths for alignment

**New York** (Serif system font)
- Serif alternative for editorial content
- Works with text styles just like SF Pro

### Variable Font Axes

#### Weight Axis (9 weights)
- Ultralight, Thin, Light, Regular, Medium, Semibold, Bold, Heavy, Black
- Continuous weight spectrum via variable fonts
- Avoid light weights at small sizes (legibility issues)

#### Width Axis (WWDC 2022)
- **Compressed** — narrowest width
- **Condensed** — narrow width
- **Regular** — standard width (default)
- **Expanded** — wide width

Access via:
```swift
// UIKit (AppKit: NSFont.systemFont(ofSize:weight:width:))
let font = UIFont.systemFont(ofSize: 17, weight: .regular, width: .expanded)

// SwiftUI
Text("Wide").fontWidth(.expanded)
```

**SF Arabic** (WWDC 2022)
- Matches SF Pro design language for Arabic text
- Proper right-to-left support

#### Optical Sizes
The static fonts split at 20pt:
- **SF Text** (< 20pt) — more spacing, sturdier strokes
- **SF Display** (≥ 20pt) — tighter spacing, refined details

The variable SF Pro has no hard break: it adjusts optical size with point size, transitioning from Text to Display between 17 and 28pt.

From WWDC 2021 (Meet TextKit 2):
> "We've abstracted away glyph handling to provide a consistent experience for international text."

## Text Styles & Dynamic Type

### System Text Styles

| Text Style | Default Size (iOS) | Use Case |
|------------|-------------------|----------|
| `.largeTitle` | 34pt | Primary page headings |
| `.title` | 28pt | Secondary headings |
| `.title2` | 22pt | Tertiary headings |
| `.title3` | 20pt | Quaternary headings |
| `.headline` | 17pt (Semibold) | Emphasized body text |
| `.body` | 17pt | Primary body text |
| `.callout` | 16pt | Secondary body text |
| `.subheadline` | 15pt | Tertiary body text |
| `.footnote` | 13pt | Footnotes, captions |
| `.caption` | 12pt | Small annotations |
| `.caption2` | 11pt | Smallest annotations |

#### Font Size Guidance

- **Avoid `.caption2` for readable content** — at 11pt, it's acceptable for timestamps and metadata annotations but too small for body text or labels users need to read. Prefer `.caption` or `.footnote` as the minimum for readable content.

### Emphasized Text Styles

Apply `.bold` symbolic trait to get emphasized variants:

```swift
// UIKit
let descriptor = UIFontDescriptor.preferredFontDescriptor(withTextStyle: .title1)
let boldDescriptor = descriptor.withSymbolicTraits(.traitBold)!
let font = UIFont(descriptor: boldDescriptor, size: 0)

// SwiftUI
Text("Bold Title")
    .font(.title.bold())
```

**Actual weights by text style:**
- Some styles map to **medium**
- Others map to **semibold**, **bold**, or **heavy**
- Depends on semantic hierarchy

### Leading Variants

**Tight Leading** (reduces line height by 2pt on iOS, 1pt on watchOS):
```swift
// UIKit
let descriptor = UIFontDescriptor.preferredFontDescriptor(withTextStyle: .body)
let tightDescriptor = descriptor.withSymbolicTraits(.traitTightLeading)!

// SwiftUI
Text("Compact text")
    .font(.body.leading(.tight))
```

**Loose Leading** (increases line height by 2pt on iOS, 1pt on watchOS):
```swift
// SwiftUI
Text("Spacious paragraph")
    .font(.body.leading(.loose))
```

### Dynamic Type

Making text scale is covered here. Whether the screen still works at the accessibility sizes (truncation, reflow, tap targets) is axiom-accessibility (skills/accessibility-diag.md).

**Automatic Scaling** (iOS):
Text styles scale automatically based on user preferences from Settings → Display & Brightness → Text Size.

**Custom Fonts with Dynamic Type:**

```swift
// UIKit - UIFontMetrics
let customFont = UIFont(name: "Avenir-Medium", size: 34)!
let bodyMetrics = UIFontMetrics(forTextStyle: .body)
let scaledFont = bodyMetrics.scaledFont(for: customFont)

// Also scale constants
let spacing = bodyMetrics.scaledValue(for: 20.0)
```

```swift
// SwiftUI - .font(.custom(_:relativeTo:))
Text("Custom scaled text")
    .font(.custom("Avenir-Medium", size: 34, relativeTo: .body))

// @ScaledMetric for values
@ScaledMetric(relativeTo: .body) var padding: CGFloat = 20
```

### Platform Differences

**macOS**
- No Dynamic Type support in AppKit
- Text styles resolve to a **denser Mac scale** — the same semantic style is materially smaller:

| Style | iOS (Large) | macOS |
|---|---|---|
| largeTitle | 34 | 26 |
| title2 | 22 | 17 |
| body | 17 | 13 |
| footnote | 13 | 10 |

- This density difference is part of responsiveness, not a quirk: a hardcoded 17pt reads as body on iOS but as a title on the Mac, and a layout sized around iOS line heights wastes vertical space at Mac density. Use text styles everywhere and both the sizes and the information density adapt per idiom for free.
- Catalyst apps use iOS sizes × 77% ("Scale Interface to Match iPad") or true macOS metrics ("Optimize Interface for Mac") — see axiom-macos (skills/ios-apps-on-mac.md) for choosing

**watchOS**
- Smaller text styles optimized for watch faces
- Tight leading default for compact displays

**visionOS**
- SF Pro, with bolder versions of the body and title styles, plus Extra Large Title 1 and Extra Large Title 2 for editorial layouts
- Dynamic Type support included

## Tracking & Leading

### Tracking (Letter Spacing)

Tracking adjusts space between letters. Essential for optical size behavior.

**Size-Specific Tracking Tables:**

SF Pro includes tracking values that vary by point size to maintain optimal spacing. The curve is not monotonic:
- Small sizes (6–11pt): positive (looser) tracking
- Text sizes (13–23pt): negative (tighter) tracking, tightest around 17–20pt
- 24–76pt: positive again, tapering to 0 by 80pt

Examples from the HIG's SF Pro tracking table (iOS, iPadOS, visionOS):
- 34pt (largeTitle): +12/1000 em (+0.40pt)
- 17pt (body): −26/1000 em (−0.43pt)
- 11pt (caption2): +6/1000 em (+0.06pt)

**Tight Tracking API** (for fitting text — the system applies the font's tight tracking table before truncating):
```swift
// UIKit
label.allowsDefaultTighteningForTruncation = true

// SwiftUI
Text("Long text that needs to fit")
    .lineLimit(1)
    .allowsTightening(true) // tightens tracking before truncating
```

`.minimumScaleFactor(_:)` is a different tool: it shrinks the font size, not the tracking.

**Manual Tracking:**
```swift
// UIKit
let attributes: [NSAttributedString.Key: Any] = [
    .font: UIFont.preferredFont(forTextStyle: .body),
    .kern: 2.0 // 2pt tracking
]

// SwiftUI
Text("Tracked text")
    .tracking(2.0)
    .kerning(2.0) // Alternative API
```

**Important:** Use `.tracking()` not `.kerning()` API for semantic correctness. Tracking disables ligatures when necessary; kerning does not.

### Leading (Line Spacing)

**Default Line Height:**
Calculated from font's built-in metrics (ascender + descender + line gap).

**Language-Aware Adjustments:**
The system automatically increases line height for scripts with tall ascenders/descenders, such as Arabic, Thai, and Hindi. The adjustment follows the device's preferred languages and applies to the whole UI (English text gets the extra height too); custom fonts keep their fixed line heights.

From WWDC 2023:
> "All our platforms will now automatically adjust the line height in UILabel or UITextField to accommodate languages with highly dynamic line heights."

**Manual Leading:**
```swift
// UIKit
let paragraphStyle = NSMutableParagraphStyle()
paragraphStyle.lineSpacing = 8.0 // 8pt additional space

// SwiftUI
Text("Custom spacing")
    .lineSpacing(8.0)
```

**Line Height:**

`.lineHeight()` sets baseline-to-baseline distance directly — more intuitive than `.lineSpacing()` (which measures bottom-to-top).

```swift
// Presets
Text("Open layout").lineHeight(.loose)
Text("Compact layout").lineHeight(.tight)

// Precise control
Text("Scaled").lineHeight(.multiple(factor: 1.5))
Text("Fixed").lineHeight(.exact(points: 30)) // Does NOT scale with Dynamic Type
```

Also available as `AttributedString.lineHeight` for styled strings. See `axiom-swiftui` for full API details.

### Third-Party Font Tracking

Font vendors can embed tracking tables in custom fonts using STAT table + CTFont optical size attribute.

```swift
let attributes: [String: Any] = [
    kCTFontOpticalSizeAttribute as String: pointSize
]
let descriptor = CTFontDescriptorCreateWithAttributes(attributes as CFDictionary)
let font = CTFontCreateWithFontDescriptor(descriptor, pointSize, nil)
```

## SwiftUI AttributedString Typography

### Which Attributes `Text` Renders

Of Foundation's attributes, `Text` renders only `inlinePresentationIntent` (except `lineBreak` and `softBreak`), `link`, and `writingDirection`. It also reads the SwiftUI scope (`font`, `foregroundColor`, `backgroundColor`, `strikethroughStyle`, `underlineStyle`, `kern`, `tracking`, `baselineOffset`, `adaptiveImageGlyph`, and the paragraph-level `alignment` and `lineHeight`), whose attributes take precedence over equivalent UIKit and AppKit attributes. There is no `AttributedString.ParagraphStyle` type, and UIKit's `paragraphStyle` (`NSParagraphStyle`, with `lineHeightMultiple`) is not in the SwiftUI scope. For line height and alignment in `Text`, use the SwiftUI attributes:

```swift
var s = AttributedString(longString)
s.font = .system(.body)
s.lineHeight = .multiple(factor: 0.92)
s.alignment = .left

Text(s)
```

### Precedence: String Attributes vs. View Modifiers

Attributes in the attributed string take precedence over styles added by view modifiers. A run whose `font` is `nil` takes the environment font from `.font(_:)`; a run that sets `font` keeps its own.

From WWDC 2025:
> "Just like with Text, TextEditor substitutes the default value calculated from the environment for any AttributedStringKeys with a value of nil."

So set `font` in the string for runs that must keep a specific font, and leave it `nil` for runs that should follow the environment.

### Multiple Fonts in One String

```swift
var s = AttributedString("Title")
s.font = .system(.title).bold()

var body = AttributedString(" and body text")
body.font = .system(.body)

s.append(body)

Text(s) // Each run keeps its own font; a .font() modifier would fill only runs whose font is nil
```

### Verification Checklist

When styling paragraphs in an `AttributedString` shown by `Text`:
- [ ] Line height and alignment use the SwiftUI `lineHeight` / `alignment` attributes (or the `.lineHeight(_:)` modifier), not `NSParagraphStyle`
- [ ] Runs that must keep a specific font set `font` in the string; runs left `nil` take the environment font
- [ ] Tested with actual content to verify line height/alignment

## Internationalization

### Bidirectional Text

**Complex Script Example (from WWDC 2021):**

Kannada word "October":
- Character index 4 has split vowel → 2 glyphs
- Glyphs reorder before ligature application
- Glyph index ≠ character index

This is why TextKit 2 uses **NSTextLocation** instead of integer indices.

**Mixed-Direction Selection:**
In text that mixes left-to-right and right-to-left scripts, one visual selection maps to several ranges, because the string stores text in one logical order while layout reverses the right-to-left runs. SwiftUI's `AttributedTextSelection` reports them as `.ranges(RangeSet<AttributedString.Index>)`; TextKit 2's `NSTextSelection` holds several `NSTextRange`s in `textRanges`.

### Line Breaking

**Language-Aware:**
Line breaking applies language-specific rules for Chinese, German, Japanese, and Korean, and the rules depend on the text style. For example, UIKit keeps a Korean word on one line in title text styles. Adopt text styles to get this behavior.

**Even Line Breaking (TextKit 2):**
Justified paragraphs use improved line breaking algorithm:
- Reduces stretched-out lines
- More even interword spacing
- Automatic in TextKit 2

### CJK Density in Compact Widths

CJK text behaves differently under width pressure than Latin, and both differences bite hardest in narrow, resizable windows:

- **Taller lines** — CJK glyphs need more vertical room than Latin at the same point size: the system CJK fonts carry taller vertical metrics than SF, and metrics follow the script when the content language is declared (below). A row height or label frame hardcoded against Latin metrics clips Chinese/Japanese and crowds Korean. Never fix text heights; let text styles and self-sizing determine them.
- **Per-character wrapping** — CJK break opportunities are far denser than Latin's, so a narrow column fills edge-to-edge with no ragged margin. Layouts that rely on Latin's ragged right edge for visual breathing room read denser than designed in CJK; test compact widths with real CJK content, not lorem ipsum.
- **Korean word integrity** — set `lineBreakStrategy = .hangulWordPriority` (UIKit `NSParagraphStyle`) to keep Hangul words whole where space allows.
- **Declare the content language** when it differs from the UI locale, so line height and spacing adapt to the script rather than the locale:

```swift
Text(verbatim: chineseQuote)
    .typesettingLanguage(.init(languageCode: .chinese))
```

### Text Clipping Prevention

**Best Practices:**
1. Use Dynamic Type (auto-adjusts)
2. Set `.lineLimit(nil)` or `.lineLimit(2...5)` in SwiftUI
3. Use `.minimumScaleFactor()` for constrained single-line text
4. Test with large accessibility sizes

## CSS & Web Typography

**System UI Font Families:**

```css
font-family: system-ui; /* SF Pro */
font-family: ui-rounded; /* SF Pro Rounded */
font-family: ui-serif; /* New York */
font-family: ui-monospace; /* SF Mono */
```

**Original spelling:**
```css
font-family: -apple-system, system-ui; /* same font; system-ui is the standard name */
```

`-apple-system` still works, so existing CSS needs no change.

**Dynamic Type in web content** (web views and Safari on iOS): use `-apple-system-body` with the `font` shorthand, which sets the size as well as the family; `system-ui` alone doesn't follow the user's text size. Size the other styles in `em` so they scale with it (`rem` follows `html`, so it scales only if you set the keyword there). On the Mac the keyword gives 13px text, so if Mac users see the page too, limit it to iPhone and iPad as below.

```css
body { font: 1rem system-ui; }
@supports (-webkit-touch-callout: none) { /* iPhone and iPad */
  body { font: -apple-system-body; }
}
h1 { font-size: 1.6em; }
```

## Code Examples

### Emphasized Large Title (SwiftUI)
```swift
Text("Recipe Editor")
    .font(.largeTitle.bold()) // Emphasized variant
```

### Custom Font + Dynamic Type (UIKit)
```swift
let customFont = UIFont(name: "Avenir-Medium", size: 17)!
let metrics = UIFontMetrics(forTextStyle: .body)
label.font = metrics.scaledFont(for: customFont)
label.adjustsFontForContentSizeCategory = true
```

### Rounded Design (UIKit)
```swift
let descriptor = UIFontDescriptor
    .preferredFontDescriptor(withTextStyle: .largeTitle)
    .withDesign(.rounded)!
let font = UIFont(descriptor: descriptor, size: 0)
```

### Rounded Design (SwiftUI)
```swift
Text("Today")
    .font(.largeTitle.bold())
    .fontDesign(.rounded)
```

### ScaledMetric (SwiftUI)
```swift
struct RecipeView: View {
    @ScaledMetric(relativeTo: .body) var padding: CGFloat = 20

    var body: some View {
        Text("Recipe")
            .padding(padding) // Scales with Dynamic Type
    }
}
```

## Resources

**WWDC**: 2020-10175, 2021-10061, 2022-10090, 2022-110381, 2023-10058, 2025-280

**Docs**: /uikit/uifontdescriptor, /uikit/uifontmetrics, /swiftui/font
