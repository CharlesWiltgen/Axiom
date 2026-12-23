---
name: callkit-livecommunicationkit
description: VoIP calling with CallKit, the PushKit rule, LiveCommunicationKit, and caller ID/blocking with IdentityLookup
skill_type: skill
version: 1.0
apple_platforms: iOS (LiveCommunicationKit also on watchOS and visionOS)
---

# CallKit & LiveCommunicationKit

CallKit integrates your VoIP app with the system call UI — the full-screen incoming-call screen, the lock screen, Recents, Do Not Disturb, and audio routing. LiveCommunicationKit is the newer Swift API for the same job, and the one Apple recommends for new work. IdentityLookup handles caller identification, blocking, and message filtering.

Part of the **axiom-integration** suite (`skills/callkit-livecommunicationkit.md` and `skills/callkit-livecommunicationkit-ref.md`).

## When to Use

Use this skill when you're:
- Building a VoIP calling app (incoming/outgoing calls, hold, mute, DTMF)
- Wiring VoIP push notifications to the system call UI
- Diagnosing "my app gets killed" / "VoIP pushes stopped arriving"
- Fixing call audio that's silent, routed wrong, or doesn't start
- Choosing between CallKit and LiveCommunicationKit, or becoming a default calling/dialer app
- Identifying or blocking spam callers, or filtering messages

## Example Prompts

- "My VoIP app gets killed when a call comes in"
- "How do I report a CallKit call from a PushKit push?"
- "Why is my call audio silent?"
- "How do I make an outgoing call with CallKit?"
- "How do I block spam callers?"
- "What's LiveCommunicationKit for?"
- "What do I need to change on my Live Caller ID Lookup server for iOS 27.3?"

## Key Concepts

### The PushKit rule (the one that bricks your app)

When built against the iOS 13 SDK or later, a VoIP push must **report a call** — to CallKit via `reportNewIncomingCall(...)`, or to LiveCommunicationKit via `reportNewIncomingConversation(...)` — before the push handler's `completion()` runs. If it doesn't, iOS terminates your app and stops delivering VoIP pushes entirely. From iOS 26.4 the requirement is decided per push: PushKit's newer delegate hands you a `PKVoIPPushMetadata` whose `mustReport` is `false` for pushes you're already handling, and those need no report. The older delegate carries no such signal, so it reports on every push. Report the call immediately with what you have, then do the network round-trip. Never use VoIP pushes for non-call data.

### CallKit owns the audio session

You configure the audio category, but CallKit activates the session. Start audio only in `provider(_:didActivate:)` and stop it in `provider(_:didDeactivate:)`. Activating `AVAudioSession` yourself produces silent or misrouted audio.

### Fulfill every action

System-initiated actions (`provider(_:perform:)` for answer/end/hold/mute/DTMF) must call `action.fulfill()` or `.fail()`, or the action times out as failed, which may also end the call.

### LiveCommunicationKit for new work

Apple calls LiveCommunicationKit "the modern way to create communication apps" and suggests that apps using `CXProvider` move to it. CallKit is still supported, and both run on iOS, Mac Catalyst, watchOS and visionOS. Either one qualifies for a default calling app (`com.apple.developer.calling-app`). A default dialer app (`com.apple.developer.dialing-app`, EU) needs LiveCommunicationKit.

### Caller ID: bulk vs real-time

`CXCallDirectoryProvider` supplies a bulk, offline, ascending-ordered list to identify/block — no runtime lookups. Live Caller ID Lookup (`LiveCallerIDLookupManager`) does real-time identification via Private Information Retrieval so your server never learns who's calling whom. From iOS 27.3 your PIR service must use an evaluation key that arrives with the query, and the shard count must be a power of two.

## Common Mistakes

| Mistake | Cost | Fix |
|---------|------|-----|
| Not reporting a call on a VoIP push that required a report | App killed, pushes cut off | Report in the push handler before `completion()`. On iOS 26.4+ the metadata delegate lets you skip pushes whose `mustReport` is `false`; the older delegate has no such signal, so report on every push |
| Network work before reporting | Push times out | Report first, fetch after |
| Activating `AVAudioSession` yourself | Silent / misrouted audio | Start audio in `provider(_:didActivate:)` |
| Not fulfilling a `CXAction` | Action times out as failed, and the call may end | `fulfill()` / `fail()` every action |
| VoIP push for non-call data | Same kill penalty | Use APNs / UserNotifications |
| Expecting runtime lookups from a Call Directory | No live data | Use Live Caller ID Lookup |

## Related

- [Push Notifications](/skills/integration/push-notifications) – PushKit VoIP vs APNs delivery
- For the call audio session category (`.playAndRecord`), see the axiom-media suite
- For LiveCommunicationKit on Apple Watch, see the axiom-watchos suite

## Resources

**WWDC**: 2016-230, 2019-707, 2020-10113, 2026-226

**Docs**: /callkit, /callkit/cxprovider, /callkit/cxcallcontroller, /callkit/cxproviderdelegate, /pushkit, /livecommunicationkit, /livecommunicationkit/conversationmanager, /identitylookup, /identitylookup/livecalleridlookupmanager
