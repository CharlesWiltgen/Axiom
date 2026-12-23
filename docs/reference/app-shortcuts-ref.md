---
name: app-shortcuts-ref
description: App Shortcuts API reference — AppShortcutsProvider, phrases, negative phrases, discovery views, dynamic updates, and testing
---

# App Shortcuts Reference

A lookup reference for App Shortcuts, which make an App Intent available in Siri, Spotlight, and the Shortcuts app as soon as your app is installed. An App Intent is the action; an App Shortcut is the ready-made way to find and run it.

## When to Use This Reference

Use this reference when you're:
- Implementing `AppShortcutsProvider`
- Writing the phrases people say to Siri, with or without a parameter
- Preventing false matches with `NegativeAppShortcutPhrase`
- Promoting a shortcut inside your app
- Updating shortcuts when your app's data changes
- Deciding between an App Intent and an App Shortcut
- Debugging shortcuts that don't appear in the Shortcuts app or Spotlight

## Example Prompts

Questions you can ask your assistant that will draw from this reference:

- "How do I make my intent work with Siri right after install?"
- "How do I add a phrase that includes the drink the person wants?"
- "How many App Shortcuts can my app have?"
- "How do I stop Siri from matching 'stop meditation' to my start shortcut?"
- "How do I show people the phrase to say, inside my app?"
- "My list of playlists changed. How do I refresh the shortcut parameters?"
- "Why doesn't my shortcut appear in Spotlight?"
- "Do I need an App Shortcut if I already have an App Intent?"

## What's Covered

### Defining Shortcuts
- `AppShortcutsProvider`, `AppShortcut`, `AppShortcutsBuilder`
- App Intents compared with App Shortcuts

### Phrases
- `AppShortcutPhrase`, the `.applicationName` token, parameterized phrases
- `NegativeAppShortcutPhrase`, `NegativeAppShortcutPhrases`

### Discovery Views and Branding
- `SiriTipView`, `ShortcutsLink`, `ShortcutTileColor`

### Updates
- `updateAppShortcutParameters()`

### Where Shortcuts Appear
- At once, with no setup: Siri, Spotlight, the Shortcuts app
- Not in Siri while the Siri AI Developer Preview is active, if your app has a tool intent (an App Intent marked for Siri AI to call); see [siri-ai](/skills/integration/siri-ai)
- After the person assigns the shortcut: the Action Button, Control Center, Apple Pencil Pro squeeze
- As suggestions: the Lock Screen
- Not supported: macOS and tvOS

### Testing and Best Practices
- Checks in the Shortcuts app, Siri, Spotlight, and the metadata your build exports
- Phrase length, the ten-shortcut limit, parameter combinations, short titles, SF Symbols
- A complete example, from intent to in-app promotion

## Documentation Scope

This page documents the `app-shortcuts-ref` skill (in the `axiom-integration` suite). The skill has the code behind each name here, including the complete example.

- For building the intents that shortcuts run, see [app-intents-ref](/reference/app-intents-ref)

## Related

- [app-intents](/skills/integration/app-intents) – Mistakes in intents that build cleanly and fail at run time
- [app-discoverability](/skills/integration/app-discoverability) – Where App Shortcuts fit in an overall discoverability plan
- [core-spotlight-ref](/reference/core-spotlight-ref) – Indexing your app's content, so people find items as well as actions

## Resources

**WWDC**: 2022-10170, 2022-10169, 2023-10102, 2025-260

**Docs**: /appintents/appshortcutsprovider, /appintents/appshortcut, /appintents/app-shortcuts
