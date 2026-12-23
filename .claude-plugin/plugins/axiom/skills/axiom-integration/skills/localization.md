
# Localization & Internationalization

Comprehensive guide to app localization using String Catalogs.
## Overview

String Catalogs (`.xcstrings`) are Xcode's unified format for managing app localization. They replace legacy `.strings` and `.stringsdict` files with a single JSON-based format that's easier to maintain, diff, and integrate with translation workflows.

This skill covers String Catalogs, SwiftUI/UIKit localization APIs, plural handling, RTL support, locale-aware formatting, and migration strategies from legacy formats.

## When to Use This Skill

- Setting up String Catalogs
- Localizing SwiftUI and UIKit apps
- Handling plural forms correctly (critical for many languages)
- Supporting RTL languages (Arabic, Hebrew)
- Formatting dates, numbers, and currencies by locale
- Migrating from legacy `.strings`/`.stringsdict` files
- Preparing App Shortcuts and App Intents for localization
- Debugging missing translations or incorrect plural forms

---

## Part 1: String Catalogs

### Creating a String Catalog

**Method 1: Xcode Navigator**
1. File → New → File
2. Choose "String Catalog"
3. Name it (e.g., `Localizable.xcstrings`)
4. Add to target

**Method 2: Automatic Extraction**

Xcode automatically extracts strings from:
- SwiftUI views (string literals in `Text`, `Label`, `Button`)
- Swift code (`String(localized:)`)
- Objective-C (`NSLocalizedString`)
- C (`CFCopyLocalizedString`)
- Interface Builder files (`.storyboard`, `.xib`)
- Info.plist values
- App Shortcuts phrases

**Build Settings** (both default to No; Xcode's app template sets them to Yes, so check them in older projects):
- **"Use Compiler to Extract Swift Strings"** → Yes. Swift extraction depends on it
- **"Localization Prefers String Catalogs"** → Yes. Only affects the format of tables generated during an export

### String Catalog Structure

Each entry has:
- **Key**: Unique identifier (default: the English string)
- **Default Value**: Fallback if translation missing
- **Comment**: Context for translators
- **String Table**: Organization container (default: "Localizable")

**Example `.xcstrings` JSON**:
```json
{
  "sourceLanguage" : "en",
  "strings" : {
    "Thanks for shopping with us!" : {
      "comment" : "Label above checkout button",
      "localizations" : {
        "en" : {
          "stringUnit" : {
            "state" : "translated",
            "value" : "Thanks for shopping with us!"
          }
        },
        "es" : {
          "stringUnit" : {
            "state" : "translated",
            "value" : "¡Gracias por comprar con nosotros!"
          }
        }
      }
    }
  },
  "version" : "1.0"
}
```

### Two key styles — and what a tool must read

An entry's key is either the English source text itself or a symbolic identifier. The first entry below has the English as its key; the second uses a symbolic key and carries the English in an explicit source unit.

```json
"Songs" : {

  },
"quality.high" : {
  "comment" : "Playback quality: 256 kbps",
  "extractionState" : "extracted_with_value",
  "localizations" : { "en" : { "stringUnit" : { "state" : "new", "value" : "High" } } }
}
```

`String(localized: "Songs")` produces the first; `String(localized: "quality.high", defaultValue: "High")` produces the second, with `extracted_with_value` and an explicit source unit. So **the source string is `localizations[sourceLanguage]` if present, else the key** — a tool has to handle both, not pick one. (`sourceLanguage` is a top-level field and is not always `en`: in a catalog whose source is German the unit lands under `de`, so a tool that hardcodes `en` reads a translation as if it were the source.) A tool that reads only the source localization skips every key-as-English entry, and a search over keys alone misses every symbolic one.

### Writing a catalog from a tool

Xcode has one byte layout, and a generic JSON writer rewrites the whole file — measured on a real 970-key catalog, `json.dump(..., indent=2)` produced a **26,531-line diff** that buried the actual translation. The layout:

| Rule | Value |
|---|---|
| Indent | 2 spaces |
| Key separator | `" : "` — a space *before* the colon |
| Encoding | literal UTF-8, never `\u` escapes |
| Trailing newline | none |
| Empty entry | `{`, a blank line, then `}` at the entry's own indent |
| Keys inside an entry | sorted by code point |
| Keys of the top-level `strings` map | `localizedStandardCompare` order |

**Top-level key order.** The Xcode editor's order matches Foundation's `localizedStandardCompare`, which is punctuation-aware: measured across two editor-written revisions of the same 1,086- and 1,447-key catalog, that comparison had 0 violations while plain code-point order had 139 and 212. `xcstringstool sync` and the String Catalog MCP tools outside Xcode use the editor's order too on macOS 27.3; on an earlier macOS, `sync` sorts by code point and re-sorts every key of an editor-maintained catalog, so match whichever order the file already uses.

**`xcstringstool` ships with Xcode** and is the headless path in and out of a catalog. It is not on `PATH`; run it through `xcrun`:

```bash
mkdir -p /tmp/sd
xcrun xcstringstool extract --SwiftUI --modern-localizable-strings --avoid-arg-placeholder -o /tmp/sd $(find Sources -name '*.swift')
xcrun xcstringstool sync Localizable.xcstrings --stringsdata /tmp/sd/*.stringsdata --skip-marking-strings-stale
xcrun xcstringstool print Localizable.xcstrings   # every key
```

(`Sources/**/*.swift` is not a substitute for that `find`: macOS ships bash 3.2, which has no `globstar`, so `**` silently matches one directory level.)

**`extract` can't type an interpolation.** It parses source without type information, so `Text("\(count) items")` becomes the key `%arg items`, not the `%lld items` that the compiler writes. Sync that into a catalog Xcode maintains and you get a second, unused `%arg` entry — and without the guard flag below, the real `%lld` entry goes stale or is deleted. `--avoid-arg-placeholder` skips those strings with a warning instead. For typed keys, sync the compiler's own `.stringsdata` (`swiftc -emit-localized-strings -emit-localized-strings-path <dir>`).

**`sync` prunes.** It is not an additive merge: every entry missing from the `.stringsdata` is marked `extractionState: stale` if it has translations and **deleted outright if it has none** — exit 0, no warning. Measured on a two-entry catalog: the untranslated entry vanished and the translated one came back stale. `--skip-marking-strings-stale` is the guard, and with it a 1,447-key catalog synced intact (122 untranslated entries all survived).

That makes the filename matter twice over: `sync` matches a `.stringsdata` table to the catalog **by filename**, so `Localizable.xcstrings` takes the `Localizable` table. Point it at `Strings.xcstrings` and nothing matches — so nothing is added, and without the guard flag every entry is pruned or staled.

`sync` re-emits the canonical layout only when it has something to write; a pure reformat with no source change is left exactly as it is, so it is not a repair tool for a bad write.

To write translations — which `sync` does not do — parse, mutate only the entries you mean to touch, and re-emit in the layout above, ordering the top-level keys the way the file already orders them. In JavaScript, `JSON.parse` also hoists integer-like keys (`"30"`) to the front, so a parse/stringify round-trip reorders the file on its own; parse into an order-preserving structure instead.

### Translation States

Xcode tracks state for each translation:

- **New** (⚪) - String hasn't been translated yet
- **Needs Review** (🟡) - Source changed, translation may be outdated
- **Reviewed** (✅) - Translation approved and current
- **Stale** (🔴) - String no longer found in source code

In the file itself the `state` values are `new`, `needs_review`, `translated` and `machine_translated` — "Mark as Reviewed" is the UI's command for setting `translated`, which shows as a green checkmark. Staleness is not a `state`: Xcode writes it to `extractionState` as `stale`.

**Workflow**:
1. Developer adds string → **New**
2. Translator adds translation → **Reviewed**
3. Developer changes source → **Needs Review**
4. Translator updates → **Reviewed**
5. Developer removes code → **Stale**

---

## Part 2: SwiftUI Localization

### LocalizedStringKey (Automatic)

String **literals** passed to SwiftUI views are localizable automatically. A `String` variable is not: `Text(name)` displays it verbatim.

```swift
// ✅ Automatically localizable
Text("Welcome to WWDC!")
Label("Thanks for shopping with us!", systemImage: "bag")
Button("Checkout") { }

// Xcode extracts these strings to String Catalog
```

**How it works**: The literal becomes a `LocalizedStringKey`, which SwiftUI looks up in the catalog's compiled tables.

### String(localized:) with Comments

For explicit localization in Swift code:

```swift
// Basic
let title = String(localized: "Welcome to WWDC!")

// With comment for translators
let title = String(localized: "Welcome to WWDC!",
                   comment: "Notification banner title")

// With custom table
let title = String(localized: "Welcome to WWDC!",
                   table: "WWDCNotifications",
                   comment: "Notification banner title")

// With default value (key ≠ English text)
let title = String(localized: "WWDC_NOTIFICATION_TITLE",
                   defaultValue: "Welcome to WWDC!",
                   comment: "Notification banner title")
```

**Best practice**: Always include `comment` to give translators context.

### LocalizedStringResource (Deferred Localization)

For passing localizable strings to other functions:

```swift
import SwiftUI

struct CardView: View {
    let title: LocalizedStringResource
    let subtitle: LocalizedStringResource

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 10.0)
            VStack {
                Text(title)      // Resolved at render time
                Text(subtitle)
            }
            .padding()
        }
    }
}

// Usage
CardView(
    title: "Recent Purchases",
    subtitle: "Items you've ordered in the past week."
)
```

**Key difference**: `LocalizedStringResource` defers lookup until used, allowing custom views to be fully localizable.

### AttributedString with Markdown

```swift
// Markdown formatting is preserved across localizations
let subtitle = AttributedString(localized: "**Bold** and _italic_ text")
```

---

## Part 3: UIKit & Foundation

### NSLocalizedString Macro

```swift
// Basic
let title = NSLocalizedString("Recent Purchases", comment: "Button Title")

// With table
let title = NSLocalizedString("Recent Purchases",
                             tableName: "Shopping",
                             comment: "Button Title")

// With bundle
let title = NSLocalizedString("Recent Purchases",
                             tableName: nil,
                             bundle: .main,
                             value: "",
                             comment: "Button Title")
```

### Bundle.localizedString

```swift
let customBundle = Bundle(for: MyFramework.self)
let text = customBundle.localizedString(forKey: "Welcome",
                                        value: nil,
                                        table: "MyFramework")
```

### Custom Macros

```objc
// Objective-C
#define MyLocalizedString(key, comment) \
    [myBundle localizedStringForKey:key value:nil table:nil]
```

### Info.plist Localization

Localize app name, permissions, etc.:

1. Add a String Catalog named `InfoPlist.xcstrings` to the target
2. Build. Xcode adds the localizable Info.plist keys it knows; add others by hand
3. Translate them in the catalog

A legacy project keeps the same keys in an `InfoPlist.strings` per language:

```
// InfoPlist.strings (Spanish)
"CFBundleDisplayName" = "Mi Aplicación";
"NSCameraUsageDescription" = "La app necesita acceso a la cámara para tomar fotos.";
```

---

## Part 4: Pluralization

Different languages have different plural rules:

- **English**: 2 forms (one, other)
- **Russian**: 4 forms (one, few, many, other)
- **Polish**: 4 forms (one, few, many, other)
- **Arabic**: 6 forms (zero, one, two, few, many, other)

Xcode's own table (`XCStringsParser.framework/Resources/variationConfigFile.plist`, 711 languages) is the authority for these sets — `ru` and `pl` both list `one, few, many, other`. What matters for a translation is the number of variations the catalog can hold, not the number of forms a language is usually described with.

### SwiftUI Plural Handling

```swift
// The compiler writes a typed key; the plural variation is added in the catalog
Text("\(count) items")                   // key: "%lld items"
Text("\(visitorCount) Recent Visitors")  // key: "%lld Recent Visitors"
```

**In String Catalog** (the two top-level keys `sourceLanguage` and `version` are required):

```json
{
  "sourceLanguage" : "en",
  "strings" : {
    "%lld Recent Visitors" : {
      "localizations" : {
        "en" : {
          "variations" : {
            "plural" : {
              "one" : {
                "stringUnit" : {
                  "state" : "translated",
                  "value" : "%lld Recent Visitor"
                }
              },
              "other" : {
                "stringUnit" : {
                  "state" : "translated",
                  "value" : "%lld Recent Visitors"
                }
              }
            }
          }
        }
      }
    }
  },
  "version" : "1.0"
}
```

**Xcode does not create those variations for you.** Extraction records the key and stops: a `%lld` entry with no `variations` stays a flat `stringUnit`, and a string newly extracted from code arrives as an empty entry (`"%lld Guests" : { }`). Until someone varies it — in the catalog editor, or by hand as above — every count renders that one string. Xcode's shipped translation skill states the same rule: "If `StringCatalogTranslationContext` returned a `sourcePluralCasesToAdd`, the source string might have to be varied by plural, but is not yet."

### XLIFF Export Format

When exporting for translation (Product → Export Localizations, or `xcodebuild -exportLocalizations`):

**Legacy (stringsdict)**:
```xml
<trans-unit id="/%lld Recent Visitors:dict/NSStringLocalizedFormatKey:dict/:string">
    <source>%#@recentVisitors@</source>
</trans-unit>

<trans-unit id="/%lld Recent Visitors:dict/recentVisitors:dict/one:dict/:string">
    <source>%lld Recent Visitor</source>
    <target>%lld Visitante Recente</target>
</trans-unit>
```

**String Catalog (cleaner)**:
```xml
<trans-unit id="%lld Recent Visitors|==|plural.one">
    <source>%lld Recent Visitor</source>
    <target>%lld Visitante Recente</target>
</trans-unit>

<trans-unit id="%lld Recent Visitors|==|plural.other">
    <source>%lld Recent Visitors</source>
    <target>%lld Visitantes Recentes</target>
</trans-unit>
```

### Substitutions with Plural Variables

```swift
// Multiple variables with different plural forms
let message = String(localized: "\(songCount) songs on \(albumCount) albums")
```

One entry holds one substitution per argument — not a combination per pair. Each substitution names the argument it formats (`argNum`, 1-based) and its specifier, and the entry's `stringUnit` is a template referring to the substitutions by name:

```json
{
  "sourceLanguage" : "en",
  "strings" : {
    "%lld songs on %lld albums" : {
      "localizations" : {
        "en" : {
          "substitutions" : {
            "songs" : {
              "argNum" : 1,
              "formatSpecifier" : "lld",
              "variations" : {
                "plural" : {
                  "one" : { "stringUnit" : { "state" : "translated", "value" : "%lld song" } },
                  "other" : { "stringUnit" : { "state" : "translated", "value" : "%lld songs" } }
                }
              }
            },
            "albums" : {
              "argNum" : 2,
              "formatSpecifier" : "lld",
              "variations" : {
                "plural" : {
                  "one" : { "stringUnit" : { "state" : "translated", "value" : "%lld album" } },
                  "other" : { "stringUnit" : { "state" : "translated", "value" : "%lld albums" } }
                }
              }
            }
          },
          "stringUnit" : { "state" : "translated", "value" : "%#@songs@ on %#@albums@" }
        }
      }
    }
  },
  "version" : "1.0"
}
```

That compiles to a single stringsdict entry whose `NSStringLocalizedFormatKey` is `%1$#@songs@ on %2$#@albums@`, with `songs` and `albums` each declaring their own plural cases. XLIFF export emits one unit per substitution per category under the same entry id (`%lld songs on %lld albums|==|substitutions.songs.plural.one`, `…|==|substitutions.albums.plural.one`, …) — an Arabic catalog needs 12 such units (2 arguments × 6 categories), not 4 combined entries.

---

## Part 5: Device & Width Variations

### Device-Specific Strings

Different text for different platforms:

```swift
// Same code, different strings per device
Text("Bird Food Shop")
```

**String Catalog variations**:
```json
{
  "sourceLanguage" : "en",
  "strings" : {
    "Bird Food Shop" : {
      "localizations" : {
        "en" : {
          "variations" : {
            "device" : {
              "applewatch" : {
                "stringUnit" : {
                  "state" : "translated",
                  "value" : "Bird Food"
                }
              },
              "other" : {
                "stringUnit" : {
                  "state" : "translated",
                  "value" : "Bird Food Shop"
                }
              }
            }
          }
        }
      }
    }
  },
  "version" : "1.0"
}
```

**Result**:
- iPhone/iPad: "Bird Food Shop"
- Apple Watch: "Bird Food" (shorter for small screen)

### Width Variations

Adaptive strings for a specific presentation width — Apple's `NSBundle.h` documentation describes the feature as providing "text that avoids truncation and maximizes available space". The axis takes **numeric widths**, not size-class names:

```json
{
  "sourceLanguage" : "en",
  "strings" : {
    "Application Settings" : {
      "localizations" : {
        "en" : {
          "variations" : {
            "width" : {
              "1" : {
                "stringUnit" : {
                  "state" : "translated",
                  "value" : "Settings"
                }
              },
              "200" : {
                "stringUnit" : {
                  "state" : "translated",
                  "value" : "Application Settings"
                }
              }
            }
          }
        }
      }
    }
  },
  "version" : "1.0"
}
```

`"compact"`, `"regular"`, `"short"` and friends are rejected by the catalog compiler (`error: 'compact' is invalid for the type 'Width'`); a number compiles to a `NSStringVariableWidthRuleType` table. This axis is **not** how Dynamic Type or size classes are handled — use text styles, Auto Layout, and `ViewThatFits` for those.

Standard UIKit controls select the variant for the current screen size themselves. Per the same header: "Don't call this method when setting user-visible text for standard UIKit controls, such as `UILabel`. UIKit provides built-in support for adaptive strings, and automatically selects the string width variant appropriate for the current screen size." Everywhere else you select it yourself, passing the width:

```swift
let template = NSLocalizedString("Application Settings", comment: "Screen title")
let widthAware = (template as NSString).variantFittingPresentationWidth(200)
```

---

## Part 6: RTL Support

### Layout Mirroring

SwiftUI automatically mirrors layouts for RTL languages:

```swift
// ✅ Automatically mirrors for Arabic/Hebrew
HStack {
    Image(systemName: "chevron.forward")
    Text("Next")
}

// iPhone (English): [>] Next
// iPhone (Arabic):  Next [<]
```

The order of the stack mirrors for any content. The symbol flips only because its name says `forward`: symbols named `left` or `right` (`chevron.right`) are absolute and never flip.

### Leading/Trailing vs Left/Right

**Always use semantic directions**:

SwiftUI's edges and alignments are semantic only (`.padding(.left)` and `alignment: .left` don't compile):

```swift
// ✅ Correct - mirrors automatically
Text("Title")
    .padding(.leading, 16)
    .frame(maxWidth: .infinity, alignment: .leading)
```

SwiftUI also mirrors the x values in `.offset(x:)` and `.position(x:y:)`, so don't negate a fixed x for RTL; that flips it twice. `DragGesture` values (`translation`, `location`) aren't mirrored: negate `translation.width` when `layoutDirection == .rightToLeft` before passing it to `.offset(x:)`.

In UIKit and AppKit, the left and right anchors are absolute:

```swift
// ✅ Correct - mirrors automatically
label.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16).isActive = true

// ❌ Wrong - doesn't mirror
label.leftAnchor.constraint(equalTo: view.leftAnchor, constant: 16).isActive = true
```

### Images and Icons

Mark images that should/shouldn't flip:

```swift
// ✅ Directional - mirrors for RTL
Image(systemName: "chevron.forward")

// ✅ Non-directional - never mirrors
Image(systemName: "star.fill")

// Custom images
Image("backButton")
    .flipsForRightToLeftLayoutDirection(true)
```

### Testing in RTL Mode

**Xcode Scheme**:
1. Edit Scheme → Run → Options
2. App Language: Arabic / Hebrew
3. OR: App Language → Right-to-Left Pseudolanguage

**Simulator**:
Settings → General → Language & Region → Preferred Languages

**SwiftUI Preview**:
```swift
#Preview {
    ContentView()
        .environment(\.layoutDirection, .rightToLeft)
        .environment(\.locale, Locale(identifier: "ar"))
}
```

---

## Part 7: Locale-Aware Formatting

### DateFormatter

```swift
let formatter = DateFormatter()
formatter.locale = Locale.current  // ✅ Use current locale
formatter.dateStyle = .long
formatter.timeStyle = .short

let dateString = formatter.string(from: Date())

// US: "January 15, 2024 at 3:30 PM"
// France: "15 janvier 2024 à 15:30"
// Japan: "2024年1月15日 15:30"
```

**Never hardcode date format strings**:
```swift
// ❌ Wrong - breaks in other locales
formatter.dateFormat = "MM/dd/yyyy"

// ✅ Correct - adapts to locale
formatter.dateStyle = .short
```

### NumberFormatter for Currency

```swift
let formatter = NumberFormatter()
formatter.locale = Locale.current
formatter.numberStyle = .currency
formatter.currencyCode = "USD"  // the currency the amount is in, never the user's

let priceString = formatter.string(from: 29.99)
```

The locale decides separators and symbol placement; `currencyCode` decides the currency. Leave the code out and the formatter uses the locale's own currency, so one unconverted price reads "$29.99" (US), "£29.99" (UK), "¥30" (Japan) and "29,99 €" (France) — four different amounts. For in-app purchases, display `Product.displayPrice` instead.

### MeasurementFormatter

```swift
let distance = Measurement(value: 100, unit: UnitLength.meters)

let formatter = MeasurementFormatter()
formatter.locale = Locale.current

let distanceString = formatter.string(from: distance)

// en_US: "0.062 mi" — the locale's natural unit for 100 m, not the one you passed
// fr_FR: "0,1 km"

// Keep the unit you passed instead of the locale's natural scale:
formatter.unitOptions = .providedUnit
// en_US and fr_FR both: "100 m"
```

### Locale-Specific Sorting

```swift
let names = ["Ångström", "Zebra", "Apple"]

// ✅ Locale-aware sort
let sorted = names.sorted { (lhs, rhs) in
    lhs.localizedStandardCompare(rhs) == .orderedAscending
}

// sv_SE: ["Apple", "Zebra", "Ångström"]   (Å sorts after Z in Swedish)
// en_US: ["Ångström", "Apple", "Zebra"]   (Å treated as A)
```

---

## Part 8: App Shortcuts Localization

### Phrases with Parameters

```swift
import AppIntents

enum Timeframe: String, AppEnum {
    case today, thisWeek

    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Timeframe"
    static let caseDisplayRepresentations: [Timeframe: DisplayRepresentation] = [
        .today: "today",
        .thisWeek: "this week"
    ]
}

struct ShowTopDonutsIntent: AppIntent {
    static let title: LocalizedStringResource = "Show Top Donuts"

    @Parameter(title: "Timeframe")
    var timeframe: Timeframe

    static var parameterSummary: some ParameterSummary {
        Summary("Trends for \(\.$timeframe)") {
            \.$timeframe
        }
    }

    func perform() async throws -> some IntentResult { .result() }
}
```

**String Catalogs automatically extract**:
- Intent title, parameter names and enum case names (the `Localizable` table)
- App Shortcut phrases with placeholders (the `AppShortcuts` table; see below)

**Localized phrases**:
```
English: "Food Truck Trends for this week"
Spanish: "Tendencias de Food Truck para esta semana"
```

### AppShortcutsProvider Localization

```swift
struct FoodTruckShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: ShowTopDonutsIntent(),
            phrases: [
                "\(.applicationName) Trends for \(\.$timeframe)",
                "Show trending donuts for \(\.$timeframe) in \(.applicationName)",
                "Give me trends for \(\.$timeframe) in \(.applicationName)"
            ],
            shortTitle: "Top Donuts",
            systemImageName: "chart.bar"
        )
    }
}
```

Phrases live in their own table. Add a String Catalog named `AppShortcuts.xcstrings` and build; Xcode fills it with all 3 phrases. In it, a locale can have more phrases than the code defines.

---

## Part 9: Migration from Legacy

### Converting .strings to .xcstrings

**Automatic migration**:
1. Control-click the `.strings` file in the Project navigator
2. Choose Migrate to String Catalog, then select the files in the migration assistant
3. Xcode creates `.xcstrings` and preserves translations

**Manual approach**:
1. Create new String Catalog
2. Build project (Xcode extracts strings from code)
3. Import translations via Product → Import Localizations (`.xcloc`)
4. Delete old `.strings` files

### Converting .stringsdict

**Plural files automatically merge**:
1. Keep `.strings` and `.stringsdict` together
2. Migrate → Both merge into single `.xcstrings`
3. Plural variations preserved

### Gradual Migration Strategy

**Phase 1**: New code uses String Catalogs
- Create `Localizable.xcstrings`
- Write new code with `String(localized:)`
- Keep legacy `.strings` files for old code

**Phase 2**: Migrate existing strings
- Convert one `.strings` table at a time
- Test translations after each conversion
- Update code using old `NSLocalizedString` calls

**Phase 3**: Remove legacy files
- Delete `.strings` and `.stringsdict` files
- Verify all strings in String Catalog
- Submit to App Store

**Coexistence**: a legacy table and a `.xcstrings` table can live in the same target side by side, but **not under the same name**. `Localizable.xcstrings` beside `Localizable.strings`/`Localizable.stringsdict` fails the localization build: "Localizable.xcstrings cannot co-exist with other .strings or .stringsdict tables with the same name." Keep the legacy file's name distinct (for example `Legacy.strings`) for as long as both exist — a differently named table is exported as its own `<file>` element.

---

## Common Mistakes

### Hardcoded Strings

```swift
// ❌ Wrong - not localizable
let title = "Settings"
Text(title)  // a String variable is displayed verbatim

// ✅ Correct - localizable
Text("Welcome")  // SwiftUI auto-localizes
let title = String(localized: "Settings")
```

### Concatenating Localized Strings

```swift
// ❌ Wrong - word order varies by language
let message = String(localized: "You have") + " \(count) " + String(localized: "items")

// ✅ Correct - single localizable string with substitution
let message = String(localized: "You have \(count) items")
```

**Why wrong**: Some languages put numbers before nouns, some after.

### Missing Plural Forms

```swift
// ❌ Wrong - grammatically incorrect for many languages
Text("\(count) item(s)")

// ✅ Correct - proper plural handling
Text("\(count) items")  // key "%lld items"; the one/other variation is added in the catalog
```

Extraction gets you the key — `%lld items` — and nothing more. Add its plural variation in the catalog (Part 4); an unvaried entry ships one form for every count.

### Ignoring RTL

```swift
// ❌ Wrong - UIKit frames stay put in RTL languages
backButton.frame.origin.x = 20

// ✅ Correct - mirrors automatically
backButton.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20).isActive = true
```

SwiftUI stacks mirror on their own:

```swift
HStack {
    backButton  // Appears on right in RTL
    Spacer()
    title
}
.padding(.leading, 20)
```

### Wrong Date/Number Formats

```swift
// ❌ Wrong - US-only format
let formatter = DateFormatter()
formatter.dateFormat = "MM/dd/yyyy"

// ✅ Correct - adapts to locale
formatter.dateStyle = .short
formatter.locale = Locale.current
```

### Forgetting Comments

```swift
// ❌ Wrong - translator has no context
String(localized: "Confirm")

// ✅ Correct - clear context
String(localized: "Confirm", comment: "Button to confirm delete action")
```

**Impact**: "Confirm" could mean "verify" or "acknowledge" - context matters for accurate translation.

### Expecting a comment to separate two meanings

A comment gives a translator context; it does **not** split a key. One English word used for two concepts is one entry with one translation, and the comments are merged:

```swift
String(localized: "High", comment: "Energy level of a track")
String(localized: "High", comment: "Playback quality: 256 kbps")
```

```json
"High" : { "comment" : "Energy level of a track\nPlayback quality: 256 kbps" }
```

`xcstringstool sync` says so — `notice: Key "High" used with multiple comments: …` — and then the catalog ships whichever translation the translator picked for both. Give each meaning its own key and keep the English in a default value:

```swift
String(localized: "energy.high", defaultValue: "High", comment: "Energy level of a track")
String(localized: "quality.high", defaultValue: "High", comment: "Playback quality: 256 kbps")
```

This bites hardest where a short word is reused across features — a picker label and a Siri phrase, say — because the wrong sense only shows up in the other feature's UI. Before renaming any enum title or button to a short common word, search the catalog for that exact key.

---

## Troubleshooting

### Strings not appearing in String Catalog

**Cause**: The source file isn't in the target, or extraction never ran for it

**Solution**:
1. Build Settings → "Use Compiler to Extract Swift Strings" (`SWIFT_EMIT_LOC_STRINGS`) → Yes. Extraction of Swift literals depends on it, and it defaults to No outside Xcode's app templates. With it off, a localization export falls back to legacy parsing: only `Text()` literals, with interpolations under `%@` keys (`%@ Recent Visitors`) instead of typed `%lld` keys — and only a typed key can carry a plural variation.
2. Clean Build Folder (Cmd+Shift+K)
3. Build project

### Translations not showing in app

**Cause 1**: Language not added to project
1. Project → Info → Localizations → + button
2. Add target language

**Cause 2**: The key in code changed, so the translation belongs to an entry now marked "Stale"
- A stale entry still ships, but nothing looks it up. Move its translation to the new key, then remove it

### Plural forms incorrect

**Cause**: The plural variation was never created — the key exists in the catalog but carries no `one`/`other` (or `%#@name@`) rules

**Solution**: Vary the key in the catalog (Part 4). `String.localizedStringWithFormat` is the legacy equivalent, and it inflects only when its format string is backed by a plural rule in a stringsdict:
```swift
// ✅ Correct
Text("\(count) items")

// ❌ Wrong
Text(String.localizedStringWithFormat(NSLocalizedString("%d items", comment: ""), count))
```

### XLIFF export missing strings

**Cause**: There is nothing to export — the strings were never extracted (see above), usually because the source file isn't in the target

**Solution**:
1. Build Settings → "Use Compiler to Extract Swift Strings" → Yes
2. Export Localizations again

**Not the cause**: "Localization Prefers String Catalogs" (`LOCALIZATION_PREFERS_STRING_CATALOGS`) chooses the format of string tables *generated during an export* — it is what decides whether a generated table is exported as `<App>-InfoPlist.xcstrings` or as `en.lproj/<App>-InfoPlist.strings`. Two exports of the same project with it on and off produce identical `Localizable` trans-units.

### Generated symbols not appearing

**Cause 1**: Build setting not enabled

**Solution**:
1. Build Settings → "Generate String Catalog Symbols" → Yes
2. Clean Build Folder (Cmd+Shift+K)
3. Rebuild project

**Cause 2**: String not manually added to catalog

**Solution**: Symbols only generate for manually-added strings (+ button in String Catalog). Auto-extracted strings don't generate symbols.

### #bundle macro not working

**Cause**: Wrong syntax, or a target that has no bundle of its own (a static library or command-line tool)

**Solution**:
```swift
import SwiftUI  // or Foundation, which declares #bundle
Text("My Collections", bundle: #bundle, comment: "Section title")
```

In a static library or command-line tool, name the bundle that holds the strings instead (`Bundle(for:)` or `Bundle(identifier:)`).

### Refactoring to symbols fails

**Cause 1**: String not in String Catalog
1. Ensure string exists in `.xcstrings` file
2. Build project to refresh catalog
3. Try refactoring again

**Cause 2**: Build setting not enabled
- Enable "Generate String Catalog Symbols" in Build Settings
- Clean and rebuild

---

## Part 10: Generated Symbols, Comment Generation, and #bundle

Xcode provides type-safe localization with generated symbols, automatic comment generation using on-device AI, and Swift Package support with the `#bundle` macro. Based on WWDC 2025 session 225 "Explore localization with Xcode".

### Generated Symbols (Type-Safe Localization)

**The problem**: String-based localization fails silently when typos occur.

```swift
// ❌ Typo - fails silently at runtime
Text("App.HomeScren.Title")  // Missing 'e' in Screen
```

**The solution**: Xcode generates type-safe symbols from manually-added strings.

#### How It Works

1. **Add strings manually** to String Catalog using the + button
2. **Enable build setting**: "Generate String Catalog Symbols" → Yes (new projects from Xcode's app templates already set it; the setting itself defaults to No)
3. **Use symbols** instead of strings

```swift
// ✅ Type-safe - compiler catches typos
Text(.appHomeScreenTitle)
```

#### Symbol Generation Rules

| String Type | Generated Symbol Type | Usage Example |
|-------------|----------------------|---------------|
| No placeholders | Static property | `Text(.introductionTitle)` |
| With unnamed placeholders | Function with unlabeled arguments | `.youHaveFriends(42)` |
| With named placeholders | Function labeled by the names | `.subtitle(friendsPosts: 42)` |

**Key naming conversion**:
- `App.HomeScreen.Title` → `.appHomeScreenTitle`
- `Welcome to WWDC!` → `.welcomeToWwdc`
- Punctuation and spaces removed, camel-cased, acronyms not kept
- Available on `LocalizedStringResource`

Arguments take their types from the specifiers and their labels from the names in them. For the values `You have %lld friends`, `%@ sent %lld messages` and `%1$(friendsPosts)lld from friends`, `generate-symbols` writes:

```swift
static func youHaveFriends(_ arg1: Int) -> LocalizedStringResource
static func sentMessages(_ arg1: String, _ arg2: Int) -> LocalizedStringResource
static func subtitle(friendsPosts: Int) -> LocalizedStringResource
```

so `.youHaveFriends(42)` compiles and `.youHaveFriends(arg1: 42)` does not (`error: extraneous argument label 'arg1:' in call`). Name the placeholders in the catalog value when you want labels.

#### Code Examples

```swift
// SwiftUI views
struct ContentView: View {
    var body: some View {
        NavigationStack {
            Text(.introductionTitle)
                .navigationSubtitle(.subtitle(friendsPosts: 42))
        }
    }
}

// Foundation String
let message = String(localized: .curatedCollection)

// Custom views with LocalizedStringResource
struct CollectionDetailEditingView: View {
    let title: LocalizedStringResource

    init(title: LocalizedStringResource) {
        self.title = title
    }

    var body: some View {
        Text(title)
    }
}

CollectionDetailEditingView(title: .editingTitle)
```

---

### Automatic Comment Generation

Xcode uses an **on-device model** to automatically generate contextual comments for localizable strings.

#### Enabling the Feature

1. Open Xcode Settings → Editing
2. Enable "automatically generate string catalog comments"
3. New strings added to code automatically receive generated comments

#### Example

For a button string, Xcode generates:

> "The text label on a button to cancel the deletion of a collection"

This context helps translators understand where and how the string is used.

#### XLIFF Export

Auto-generated comments are marked in exported XLIFF files:

```xml
<trans-unit id="Grand Canyon" xml:space="preserve">
    <source>Grand Canyon</source>
    <target state="new">Grand Canyon</target>
    <note from="auto-generated">Suggestion for searching landmarks</note>
</trans-unit>
```

**Benefits**:
- Saves developer time writing translator context
- Provides consistent, clear descriptions
- Improves translation quality

---

### Swift Package & Framework Localization

#### The Problem

SwiftUI uses the `.main` bundle by default. Swift Packages and frameworks need to reference their own bundle:

```swift
// ❌ Wrong - uses main bundle, strings not found
Text("My Collections", comment: "Section title")
```

#### The Solution: #bundle Macro

The `#bundle` macro automatically references the correct bundle for the current target:

```swift
// ✅ Correct - automatically uses package/framework bundle
Text("My Collections", bundle: #bundle, comment: "Section title")
```

**Key advantages**:
- Works in main app, frameworks, and Swift Packages
- Backwards-compatible with older OS versions
- Eliminates manual `.module` bundle management

#### With Custom Table Names

```swift
// Main app
Text("My Collections",
     tableName: "Discover",
     comment: "Section title")

// Framework or Swift Package
Text("My Collections",
     tableName: "Discover",
     bundle: #bundle,
     comment: "Section title")
```

---

### Custom Table Symbol Access

When using multiple String Catalogs for organization:

#### Default "Localizable" Table

Symbols are directly accessible on `LocalizedStringResource`:

```swift
Text(.welcomeMessage)  // From Localizable.xcstrings
```

#### Custom Tables

Symbols are nested in the table namespace:

```swift
// From Discover.xcstrings
Text(.Discover.featuredCollection)

// From Settings.xcstrings
Text(.Settings.privacyPolicy)
```

**Organization strategy for large apps**:
- **Localizable.xcstrings** - Core app strings
- **FeatureName.xcstrings** - Feature-specific strings (e.g., Onboarding, Settings, Discover)
- Benefits: Easier to manage, clearer ownership, better XLIFF organization

---

### Two Localization Workflows

Xcode supports two complementary workflows:

#### Workflow 1: String Extraction (Recommended for new projects)

**Process**:
1. Write strings directly in code
2. Use SwiftUI views (`Text`, `Button`) and `String(localized:)`
3. Xcode automatically extracts to String Catalog
4. Leverage automatic comment generation

**Pros**: Simple initial setup, immediate start

**Cons**: Less control over string organization

```swift
// ✅ String extraction workflow
Text("Welcome to WWDC!", comment: "Main welcome message")
```

#### Workflow 2: Generated Symbols (Recommended as complexity grows)

**Process**:
1. Manually add strings to String Catalog
2. Reference via type-safe symbols
3. Organize into custom tables

**Pros**: Better control, type safety, easier to maintain across frameworks

**Cons**: Requires planning string catalog structure upfront

```swift
// ✅ Generated symbols workflow
Text(.welcomeMessage)
```

| Workflow | Best For | Trade-offs |
|----------|----------|------------|
| String Extraction | New projects, simple apps, prototyping | Automatic extraction, less control over organization |
| Generated Symbols | Large apps, frameworks, multiple teams | Type safety, better organization, requires upfront planning |

---

### Refactoring Between Workflows

Xcode converts between workflows without manual rewriting.

#### Converting Strings to Symbols

1. **Control-click** a string in the String Catalog (select several to convert them together)
2. Select **"Refactor > Convert Strings to Symbols"**
3. **Preview** all affected locations
4. **Customize** symbol names before confirming
5. **Apply** to entire table or individual strings

**Example**:

```swift
// Before
Text("Welcome to WWDC!", comment: "Main welcome message")

// After refactoring
Text(.welcomeToWwdc)
```

**Benefits**:
- Batch conversion of entire String Catalogs
- Preview changes before applying
- Maintain localization without code rewrites

---

### Implementation Checklist

After adopting generated symbols, verify:

**Build Configuration:**
- [ ] "Generate String Catalog Symbols" build setting enabled
- [ ] Project builds without "reference to member 'symbolName' cannot be resolved without a contextual type" errors (what `Text(.symbolName)` reports when the symbol is missing)
- [ ] Clean build succeeds (Cmd+Shift+K, then Cmd+B)

**String Catalog Setup:**
- [ ] Strings manually added to catalog using + button (not auto-extracted)
- [ ] Symbol names follow conventions (camelCase, no periods)
- [ ] Custom tables organized by feature (if using multiple catalogs)

**Swift Package Integration:**
- [ ] All `Text()` and `String(localized:)` calls in packages use `bundle: #bundle`
- [ ] Package manifest sets `defaultLocalization`
- [ ] Tested package builds independently and as dependency

**Refactoring & Migration:**
- [ ] Tested refactoring tool on sample strings
- [ ] Preview showed expected changes before applying
- [ ] Old string-based calls still work during transition period

**Optional Features:**
- [ ] Automatic comment generation enabled in Xcode Settings → Editing (optional)
- [ ] Tested AI-generated comments for accuracy
- [ ] XLIFF export includes auto-generated comments

**Testing:**
- [ ] Symbols resolve correctly in SwiftUI previews
- [ ] Localization works across all supported languages
- [ ] App runs on minimum supported iOS version

---

## Resources

**WWDC**: 2025-225, 2023-10155, 2022-10110

**Docs**: /xcode/localization, /xcode/localizing-and-varying-text-with-a-string-catalog

**Skills**: skills/localization-research-ref.md (Apple terminology matching, glossary, VoiceOver comments, pseudolocalization, TMS), skills/app-intents-ref.md, axiom-design (skills/hig.md), axiom-accessibility
