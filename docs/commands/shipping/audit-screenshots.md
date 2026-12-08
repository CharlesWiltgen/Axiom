---
name: audit-screenshots
description: Scan App Store screenshots for placeholder text, wrong dimensions, debug indicators, broken UI, competitor refs
---

# audit-screenshots

Scan the App Store screenshot folder for content that would trigger reviewer rejection or look unprofessional in the listing.

## What This Command Does

Launches the **screenshot-validator** agent to visually inspect each screenshot for issues that App Review catches — placeholder text, wrong dimensions, debug overlays, broken UI states, or references to competitor brands.

## What It Checks

1. **Placeholder text** – "Lorem ipsum", "TODO", "Sample", "John Doe" left in marketing screenshots
2. **Wrong dimensions** – screenshots that don't exactly match a pixel size App Store Connect accepts
3. **Debug indicators** – "STAGING" or "DEBUG" banners, FPS overlays, console output, Xcode debug bars
4. **Broken UI** – clipped text, overlapping views, missing assets, images in loading state
5. **Competitor references** – logos or brand names of competing apps visible in the frame

## Related Agent

- [screenshot-validator](/agents/screenshot-validator) – The agent that powers this command
