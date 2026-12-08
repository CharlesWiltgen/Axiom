---
name: siri-video
description: Make "play X in MyApp", trailers, and watch-list requests work with Siri AI in a video, streaming, or TV app
skill_type: skill
version: 1.0
apple_platforms: iOS, iPadOS, tvOS, visionOS 27.3+ (Video schema domain; not macOS or watchOS)
---

# Siri for Video Apps

This skill helps your assistant make Siri requests like "play Severance in MyApp", "play the trailer for Silo", and "add The Morning Show to my watchlist" work in a video, streaming, or TV app. Only Siri AI, the new Siri built on Apple Intelligence, is documented to reach a video app's content: Apple lists SiriKit's media intents as audio only, so there is no documented classic-Siri path for video. The skill covers which Video schema intents to adopt, how Siri finds your titles on each platform, the search query Apple describes, which the SDK can build from the Xcode 27.3 RC, and how to share the code with tvOS and macOS targets.

Part of the **axiom-integration** suite (`skills/siri-video.md`).

## When to Use

Use this skill when you're:
- Adding Siri playback, trailers, or a watch list to a video, streaming, or TV app
- Adopting `@AppEntity(schema: .video.movie)` or another `.video.*` schema, or Apple's `VideoSearch`
- Wondering why a SiriEvaluations run says your play intent wasn't called or got no reply
- Sharing video intents across iOS, tvOS, and macOS targets

## Example Prompts

- "How do I make Siri play movies from my streaming app?"
- "Do I need an `IntentValueQuery` over `VideoSearch` for playback?"
- "Why won't `IndexedEntity` build in my tvOS target?"
- "My SiriEvaluations test says `playContent` was never called. Is playback broken?"
- "Should I add a SiriKit handler as a fallback, like audio apps do?"
- "How do I add 'add this to my watchlist' with Siri?"

## What This Skill Provides

- **Paths** – The Video schema domain for Siri AI and Now Playing commands for "pause" and "skip", and why not to build a SiriKit video fallback
- **Findable titles** – A searchable default query on every platform, Spotlight indexing where it exists, and the tvOS SDK's lack of `IndexedEntity`
- **A shared code shape** – One file that builds for iOS, tvOS, and visionOS, stays out of native macOS and watchOS, and gates for deployment targets below 27.3
- **The search query** – The `VideoSearch` query Apple pairs with `playContent`, which compiles from the Xcode 27.3 RC on iOS, tvOS, and visionOS but not Mac Catalyst, how Siri called it on an iPad, and why returning an empty list for "play something" failed there
- **What Siri does on a device** – Measured replies for trailers and the watch list, including the system's own confirmation before removing from a watch list
- **Testing** – Why to check playback against your app's own record rather than SiriEvaluations' result for the play intent

## Related

- [app-schemas-ref](/reference/app-schemas-ref) – The exact required properties, parameters, and unions of every Video schema this skill tells you to adopt
- [siri-ai](/skills/integration/siri-ai) – Siri AI for custom actions, onscreen context, and App Skills, the parts of Siri AI that aren't specific to video
- [siri-audio](/skills/integration/siri-audio) – The same job for audio apps, where SiriKit still matters
- [app-intents](/skills/integration/app-intents) – Traps every intent must avoid, such as dependencies that aren't ready when Siri launches your app
- [now-playing](/skills/integration/now-playing) – The player and the remote commands Siri uses for "pause" and "skip"

## Resources

**Docs**: /appintents/app-schema-domain-video, /mediaintents/videosearch, /intents/inplaymediaintent
