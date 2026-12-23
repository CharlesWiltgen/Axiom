---
name: audit-textkit
description: Scan for TextKit 1 fallback triggers, glyph-counted APIs, and unstated Writing Tools configuration
---

# /axiom:audit textkit

Scan for TextKit 1 fallback triggers, glyph-counted APIs, and unstated Writing Tools configuration.

## What This Command Does

Launches the **textkit-auditor** agent to detect issues that cost the inline Writing Tools experience and cause incorrect behavior with complex scripts (Arabic, Kannada, Thai).

## What It Checks

1. **TextKit 1 Fallback Triggers** – Direct `.layoutManager` access that causes one-way fallback to TextKit 1, leaving Writing Tools only its panel experience
2. **Direct NSLayoutManager Usage** – Constructing an `NSLayoutManager` or adopting `NSLayoutManagerDelegate`, which ties the view to TextKit 1
3. **Glyph-Counted APIs** – `numberOfGlyphs`, `glyphRange`, `glyphIndex`, where code that treats a glyph as a character breaks on complex scripts
4. **NSRange with TextKit 2** – An `NSRange` reaching TextKit 2 APIs without explicit conversion, or a location offset counted in the wrong units
5. **Unstated Writing Tools Configuration** – Edit views that leave `writingToolsBehavior` or `allowedWritingToolsResultOptions` at defaults that don't fit the editor, such as a plain-text editor accepting rich results
6. **Missing State Awareness** – Text mutations without `isWritingToolsActive` checks

## Usage

```
/axiom:audit textkit
```

In Cursor and Pi the command is `/axiom-audit textkit`. In Codex, ask for the `axiom-audit-textkit` skill. You can also just ask your assistant to check your TextKit code.

## Related

- [textkit-auditor](/agents/textkit-auditor) – The agent that powers this command
- [textkit-ref](/reference/textkit-ref) – Complete TextKit 2 reference and migration guide
