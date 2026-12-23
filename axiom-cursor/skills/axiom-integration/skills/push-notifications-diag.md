
# Push Notification Diagnostics

Systematic troubleshooting for push notification failures: missing notifications, token registration errors, environment mismatches, silent push throttling, and service extension problems.

## Overview

**Core Principle**: When push notifications don't work, the problem is usually:
1. **Token/registration failures** (never registered, wrong format, expired)
2. **Entitlement/provisioning mismatch** (capability missing, wrong environment)
3. **Payload structure errors** (missing keys, wrong types, invalid JSON)
4. **Focus/interruption suppression** (Focus filtering, provisional auth)
5. **Service extension failures** (timeout, crash, missing mutable-content)
6. **Delivery timing/throttling** (silent push budget, APNs coalescing)

**Always verify entitlements and token registration BEFORE debugging payload or delivery logic.**

## Red Flags

Symptoms that indicate push-specific issues:

| Symptom | Likely Cause |
|---------|--------------|
| No notifications at all | Missing Push Notification capability or provisioning profile |
| Works in dev, not production | Sending to sandbox APNs with production token (or vice versa) |
| Token registration fails on Simulator | Rare on Apple Silicon/T2 — the Simulator registers and receives pushes through the APNs sandbox. Check network reachability and the aps-environment entitlement |
| Notifications appear without sound | Missing .sound in authorization options or payload |
| Rich notification shows plain text | Missing mutable-content: 1 in payload |
| Image not showing in notification | Service extension failed silently — check serviceExtensionTimeWillExpire |
| Plain text though mutable-content is set | NSE never called contentHandler before the budget expired and serviceExtensionTimeWillExpire has no fallback. The system delivers the original, unmodified notification |
| NSE never fires at all | Payload has no `alert` dictionary (title, subtitle or body), alerts are off for the app, the extension's deployment target is newer than the device's OS, or the push came from `simctl push`, which doesn't run service extensions |
| Silent push not waking app | System throttling (Apple: don't send more than two or three an hour), app force-quit by user, Background App Refresh off, or app not launched for a while |
| Notifications stopped after iOS update | Rule out config first: authorization status, an active Focus, interruption level |
| Badge shows wrong number | Multiple notifications sent without explicit badge count reset |
| Actions not appearing | Category identifier mismatch between payload and registered categories |
| Notification appears twice | Both local and remote notification scheduled for same event |
| FCM works on Android, not iOS | Missing APNs auth key upload in Firebase Console |

## Anti-Rationalization

| Rationalization | Why It Fails | Time Cost |
|----------------|--------------|-----------|
| "It worked yesterday, so entitlements are fine" | Provisioning profiles get regenerated during signing changes. Always re-verify. | 30-60 min debugging code when the profile lost push capability |
| "The server says their payload is fine" | Entitlement and token problems are client-side; verify them independently with curl before accepting the server's word. | 1-2 hours of finger-pointing before someone checks |
| "I'll skip token verification, the error is clearly in the payload" | A wrong-environment token fails with 400 BadDeviceToken however valid the payload is. | 30+ min debugging valid payloads sent to invalid tokens |
| "Focus mode doesn't matter, we use default interruption level" | Default (`active`) is filtered by Focus. `time-sensitive` and communication notifications can break through if the user allows it; `critical` always does. | Hours adding code workarounds for a payload-level fix |
| "Silent push is reliable, we use it for sync" | The system throttles by current conditions (Apple: don't send more than two or three an hour) and doesn't wake force-quit apps. It's a hint, not a guarantee. | Architecture rework when silent push can't sustain real-time sync |
| "Service extension is set up, so rich notifications should work" | Extension needs mutable-content and an `alert` dictionary in the payload, AND completing within about 30s. | 30+ min when any one of the three prerequisites is missing |
| "FCM handles everything, I don't need to understand APNs" | FCM wraps APNs. Token type confusion, missing p8 key upload, and swizzling conflicts are all APNs-level problems. | Hours debugging FCM when the issue is APNs configuration |
| "I'll test on Simulator first" | On Apple Silicon/T2 the Simulator registers and receives APNs sandbox pushes, but `simctl push` delivers only app notifications — VoIP, complication and other push types still need a device. | A test cycle spent discovering which Simulator limits are real |
| "Let me rewrite the notification handler" | Configuration — entitlements, tokens, environment — is what to verify first; Steps 1-4 are cheap and decisive. | Hours rewriting working code while the config stays broken |
| "This worked on the last iOS, the bug must be in our code" | An active Focus, a changed authorization status or an unsuitable interruption level stops notifications with no bug in your code. | Debugging code when the fix is a payload or Settings change |
| "Just send the push 50 times so it gets through" | An online device can stack 50 banners; for an offline one APNs keeps only one notification per app. Too many sends to one device return 429 TooManyRequests, and APNs may treat the burst as a denial-of-service attack and block your server temporarily. Reliable delivery is a header problem, not a volume problem — use apns-expiration for store-and-forward and apns-collapse-id to replace, not stack. | Annoyed users and a blocked server; the real fix was two headers |
| "Push is flaky, just poll the server every minute" | The system suspends a backgrounded app, so a one-minute poll stops when the user leaves, and it wastes battery and server load while it runs. APNs already does store-and-forward to offline devices via apns-expiration. | Battery drain and infra cost for a problem APNs solves for free |

## Mandatory First Steps

Before investigating code, run these diagnostics:

### Step 1: Verify Push Notification Entitlements

```bash
security cms -D -i path/to/embedded.mobileprovision | grep -A1 "aps-environment"
```

**Expected output**:
- ✅ `<string>development</string>` or `<string>production</string>` → Entitlement present
- ❌ No aps-environment key → Push Notifications capability not enabled in Xcode

**How to find the provisioning profile**:
```bash
# Newest device builds in DerivedData (Simulator builds have no embedded profile)
find ~/Library/Developer/Xcode/DerivedData -name "embedded.mobileprovision" -print0 2>/dev/null | xargs -0 ls -t | head -3
```

### Step 2: Check Token Registration

```swift
func application(_ application: UIApplication,
                 didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    let token = deviceToken.map { String(format: "%02x", $0) }.joined()
    print("✅ APNs token: \(token)")
    print("✅ Token length: \(token.count) chars")
}

func application(_ application: UIApplication,
                 didFailToRegisterForRemoteNotificationsWithError error: Error) {
    print("❌ Registration failed: \(error.localizedDescription)")
}
```

**Expected output**:
- ✅ A hex device token of the platform's current length → Registration successful (device tokens are variable length — never assert a length)
- ❌ "no valid 'aps-environment' entitlement string" → Capability misconfigured
- ❌ No callback fires at all → `registerForRemoteNotifications()` never called

**Critical**: Both callbacks must be in `AppDelegate`, not `SceneDelegate`. SwiftUI apps need `@UIApplicationDelegateAdaptor`.

### Step 3: Validate Payload with curl

```bash
curl -v \
  --header "apns-topic: com.your.bundle.id" \
  --header "apns-push-type: alert" \
  --header "authorization: bearer $JWT_TOKEN" \
  --data '{"aps":{"alert":{"title":"Test","body":"Hello"}}}' \
  --http2 https://api.sandbox.push.apple.com/3/device/$DEVICE_TOKEN
```

**Expected output**:
- ✅ HTTP/2 200 → Payload accepted by APNs
- ❌ 400 BadDeviceToken → Token malformed, or from the other environment
- ❌ 403 ExpiredProviderToken → JWT older than 1 hour
- ❌ 403 InvalidProviderToken → Wrong key ID, team ID, or key
- ❌ 403 BadEnvironmentKeyIdInToken → `.p8` key is restricted to the other environment
- ❌ 410 Unregistered or ExpiredToken → App uninstalled, or token no longer active
- ❌ 413 PayloadTooLarge → Exceeds 4096 bytes

### Step 4: Check Authorization Status

```swift
let settings = await UNUserNotificationCenter.current().notificationSettings()
print("Authorization: \(settings.authorizationStatus.rawValue)")
print("Alert: \(settings.alertSetting.rawValue)")
print("Sound: \(settings.soundSetting.rawValue)")
print("Badge: \(settings.badgeSetting.rawValue)")
```

**Expected output**:
- ✅ authorizationStatus = 2 → Authorized
- ⚠️ authorizationStatus = 3 → Provisional (appears silently in Notification Center)
- ⚠️ authorizationStatus = 4 → Ephemeral (App Clips only: authorized for a limited time)
- ❌ authorizationStatus = 1 → Denied by user
- ❌ authorizationStatus = 0 → Not determined (never requested)

## Delivery Levers (Use Instead of Spamming)

When delivery feels unreliable, the fix is APNs headers, not volume. Resending the same payload N times can stack N banners, and a burst to one device can get your server blocked temporarily. These levers solve "it didn't arrive" without spamming.

| Lever | Header | What it does |
|-------|--------|--------------|
| Store-and-forward | apns-expiration: <unix-ts> | APNs holds the push and delivers when an offline device reconnects. Set 0 for "deliver now or discard"; set a future timestamp for "keep trying until then". Without the header APNs already stores it for up to 30 days — use this to control the window. APNs stores only one notification per app per device, usually the latest |
| Replace, not stack | apns-collapse-id: <string> | A new push with the same collapse ID overwrites the previous one on the device instead of adding a second banner. This is how you "update" a notification (score changes, delivery status) without piling up |
| Priority by urgency | apns-priority: 10 (immediate) / 5 (power-considerate) | 10 for user-visible alerts; 5 for background/silent and batchable updates. Priority 10 on a background push is an error |
| Drop dead tokens | 410 Unregistered response | When APNs returns 410, the device token is no longer active for the topic (app uninstalled / token rotated). Delete it from your server and stop sending to it unless the app registers the same token again |

**Key insight** "Send it 50 times" and "just poll" are both volume answers to a header problem. apns-expiration gives offline delivery for free; apns-collapse-id replaces instead of stacks. Reach for these before adding retry loops or polling.

## Decision Trees

### Tree 1: Not Receiving Any Notifications

```
Not receiving any notifications?
│
├─ Check Step 1 (entitlements)
│  ├─ No aps-environment key?
│  │  └─ Enable Push Notifications in Signing & Capabilities → DONE
│  └─ aps-environment present → continue
│
├─ Check Step 2 (token registration)
│  ├─ didFailToRegister called?
│  │  ├─ "no valid 'aps-environment' entitlement string" → Enable Push Notifications in Signing & Capabilities, then re-download the provisioning profile
│  │  └─ Other error → Check network reachability and APNs reachability
│  ├─ Neither callback fires?
│  │  └─ Verify registerForRemoteNotifications() called after app launch
│  └─ Token received → continue
│
├─ Check Step 3 (payload delivery)
│  ├─ HTTP 200 but no notification?
│  │  └─ Check Step 4 (authorization status)
│  ├─ 400 BadDeviceToken?
│  │  └─ Token malformed or from the other environment → Match endpoint to build, re-register
│  └─ 403/410 error?
│     └─ Fix auth credentials or re-register device
│
└─ Check Step 4 (user authorization)
   ├─ Status: denied?
   │  └─ User must enable in Settings → Show settings prompt
   ├─ Status: notDetermined?
   │  └─ Call requestAuthorization() → Was never requested
   └─ Status: authorized but still no notifications?
      └─ Check Focus mode, Do Not Disturb, notification grouping
```

### Tree 2: Works in Dev, Not Production

```
Works in development, fails in production?
│
├─ APNs endpoint correct?
│  ├─ Dev: api.sandbox.push.apple.com
│  └─ Prod: api.push.apple.com
│     └─ Using sandbox endpoint with production build? → Switch endpoint
│
├─ Token environment matches?
│  ├─ Dev and production tokens are DIFFERENT
│  │  └─ Server storing dev token, sending to prod APNs? → Re-register on prod build
│  └─ Server distinguishes token environments? → Add environment flag to token storage
│
├─ Auth method correct?
│  ├─ .p8 key (token-based)?
│  │  ├─ New keys work in Sandbox OR Production, not both
│  │  │  └─ 403 BadEnvironmentKeyIdInToken? → Sign with a key for this environment
│  │  └─ Older team-scoped keys that work in both still do
│  └─ .p12 certificate?
│     ├─ "Sandbox & Production" cert → Works with both
│     └─ Development-only cert → 403 BadCertificateEnvironment on production
│        └─ Create an "Apple Push Notification service SSL (Sandbox & Production)" certificate
│
└─ Using FCM?
   ├─ APNs auth key (.p8) uploaded to Firebase Console?
   │  └─ Missing? → Upload in Project Settings > Cloud Messaging
   └─ Key uploaded but wrong Team ID?
      └─ Verify Team ID matches Apple Developer account
```

**Key insight** Three things must agree on the environment: the endpoint (api.sandbox.push.apple.com vs api.push.apple.com), the device token and the credential. New `.p8` keys are restricted to Sandbox or Production, so check which key signs the JWT on each server.

### Tree 3: Silent Notifications Not Waking App

```
Silent push not waking app?
│
├─ Payload correct?
│  ├─ Has "content-available": 1 in aps?
│  │  └─ Missing? → Add to aps dictionary
│  ├─ Has NO "alert", "badge", or "sound" in aps?
│  │  └─ Has alert? → Not a silent push; system treats as visible notification
│  └─ Payload valid → continue
│
├─ Headers correct?
│  ├─ apns-push-type: background?
│  │  └─ Missing or wrong? → Must be "background" for silent push
│  └─ apns-priority: 5?
│     └─ Using 10? → Silent push MUST use priority 5
│
├─ Background mode enabled?
│  ├─ "Remote notifications" checked in Background Modes capability?
│  │  └─ Missing? → Enable in Signing & Capabilities
│  └─ application(_:didReceiveRemoteNotification:fetchCompletionHandler:) implemented?
│     └─ Missing? → Implement the delegate method
│
├─ App state?
│  ├─ Force-quit by user (swiped up)?
│  │  └─ System will NOT wake force-quit apps for silent push
│  ├─ Background App Refresh off (globally or for this app)?
│  │  └─ Gates background pushes too — check backgroundRefreshStatus
│  ├─ User hasn't launched the app for a while?
│  │  └─ Background pushes stop being delivered (Apple DTS) — no silent-push workaround; refresh on launch
│  └─ Suspended or background?
│     └─ Should wake — continue debugging
│
└─ System throttling?
   ├─ Sending more than two or three an hour (Apple's ceiling; the real budget varies)?
   │  └─ Reduce frequency, batch updates
   ├─ Works only when run from Xcode?
   │  └─ The limits are disabled when testing from Xcode → Test without it attached
   └─ Device in Low Power Mode?
      └─ APNs can hold the push until Low Power Mode is off
```

### Tree 4: Rich Notification Missing Media

```
Rich notification not showing image/video?
│
├─ Payload has mutable-content: 1?
│  └─ Missing? → Required for Notification Service Extension to fire
│
├─ Payload has an alert dictionary (title, subtitle or body), and alerts are on for the app?
│  └─ No? → The extension isn't used for sound-only, badge-only or silent pushes
│
├─ Sent with simctl push?
│  └─ It ignores mutable-content → Send through the APNs sandbox, or use a device
│
├─ Notification Service Extension target exists?
│  ├─ Missing? → File > New > Target > Notification Service Extension
│  └─ Exists → continue
│
├─ Extension's deployment target newer than the device's OS?
│  └─ The extension can't run there → Match it to the app's
│     (A bundle ID without the app's prefix is not a silent cause: Xcode's embedded-binary
│     validation reports "Embedded binary's bundle identifier is not prefixed with the
│     parent app's bundle identifier.")
│
├─ Download completing in time?
│  ├─ Extension has ~30 seconds to modify notification
│  │  └─ Large file? → Use thumbnail URL, not full resolution
│  └─ serviceExtensionTimeWillExpire calls contentHandler with a fallback?
│     ├─ No fallback? → the system delivers the original, unmodified content
│     │  when the budget expires — your changes are lost, the original text is not
│     └─ Always call contentHandler(bestAttemptContent) here so the changes
│        you finished (text, attachments) survive a stalled download
│
├─ Attachment created correctly?
│  ├─ File written to disk before creating UNNotificationAttachment?
│  │  └─ Must write to tmp directory, then create attachment from file URL
│  └─ File type supported?
│     ├─ Images: JPEG, GIF, PNG (max 10MB)
│     ├─ Audio: AIFF, WAV, MP3, M4A (max 5MB)
│     └─ Video: MPEG, MPEG-2, MP4, AVI (max 50MB)
│
└─ App groups configured?
   └─ Extension and app share data via App Groups?
      └─ Missing? → Add same App Group to both targets
```

#### NSE Timeout Fallback (Keeps the Changes You Finished)

Without the expiration handler, a stalled download lets the ~30s budget run out and the system delivers the original, unmodified content, as if there were no NSE. Text you already rewrote and media you already attached never appear.

```swift
class NotificationService: UNNotificationServiceExtension {
    var contentHandler: ((UNNotificationContent) -> Void)?
    var bestAttemptContent: UNMutableNotificationContent?

    override func didReceive(_ request: UNNotificationRequest,
                             withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        self.contentHandler = contentHandler
        bestAttemptContent = request.content.mutableCopy() as? UNMutableNotificationContent
        // ... download media, attach, then call contentHandler(bestAttemptContent!) ...
    }

    override func serviceExtensionTimeWillExpire() {
        // Budget about to expire — deliver what we have so finished changes are kept.
        if let contentHandler, let bestAttemptContent {
            contentHandler(bestAttemptContent)
        }
    }
}
```

### Tree 5: Live Activity Not Updating via Push

```
Live Activity not updating from push?
│
├─ APNs topic correct?
│  ├─ Must be: {bundleID}.push-type.liveactivity
│  │  └─ Using plain bundle ID? → Append .push-type.liveactivity
│  └─ Topic correct → continue
│
├─ Push type header correct?
│  ├─ apns-push-type: liveactivity?
│  │  └─ Using "alert"? → Must be "liveactivity"
│  └─ Correct → continue
│
├─ Content-state matches ActivityAttributes.ContentState?
│  ├─ JSON keys match ContentState's coding keys (property names unless CodingKeys renames them)?
│  │  └─ Mismatch? → Decoding fails silently
│  ├─ Using custom JSONEncoder key or date strategies?
│  │  └─ Not supported — the system decodes with default strategies
│  └─ ContentState has a Date?
│     └─ Send seconds since 2001-01-01, not a Unix timestamp
│
├─ Push token being sent to server?
│  ├─ Observing pushTokenUpdates on the Activity?
│  │  └─ Missing? → Must iterate Activity.pushTokenUpdates async sequence
│  └─ Token changes when Activity restarts?
│     └─ Must handle token rotation — send updated token to server
│
└─ Rate limiting?
   ├─ Frequent updates: a per-hour budget Apple does not publish, and which
   │  depends on device condition
   │  └─ Exceeding? → Batch updates, reduce frequency; NSSupportsLiveActivitiesFrequentUpdates raises the budget
   └─ Alert updates (sound/vibration): priority-10 updates are delivered
      immediately but draw on the same budget
      └─ Exceeding? → Reserve alerts for critical state changes
```

### Tree 6: Notifications Stopped After iOS Update

```
Notifications stopped working after iOS update?
│
├─ Focus active?
│  ├─ Check Settings > Focus
│  │  └─ Focus active? → App may not be in allowed list
│  └─ No Focus active → continue
│
├─ Interruption level filtering?
│  ├─ Default level is .active (may be filtered by Focus)
│  │  └─ Need to break through Focus? → Use .timeSensitive or .critical
│  ├─ .timeSensitive requires capability
│  │  └─ Missing? → Add Time Sensitive Notifications capability
│  └─ .critical requires Apple entitlement
│     └─ Only for health/safety/security apps — apply via Apple Developer
│
├─ Authorization is only provisional?
│  ├─ Provisional notifications are delivered quietly — no banner,
│  │  no sound, not on the Lock Screen; they only appear in Notification Center history
│  │  └─ User may not see them → Request full authorization
│  └─ Was relying on provisional? → Prompt for explicit permission
│
└─ Messages or calls that should break through as communication notifications?
   ├─ Communication Notifications capability on, and INSendMessageIntent or
   │  INStartCallIntent listed in NSUserActivityTypes?
   │  └─ Missing? → Add both
   ├─ Service extension donates the intent AND delivers content.updating(from: intent)?
   │  └─ Donation alone doesn't change the notification
   └─ Still filtered?
      └─ The user must allow that person in the Focus. Give INPerson an email, phone
         or contactIdentifier so the system can match the sender to a contact
```

## Push Notification Console Workflow

Apple's Push Notification Console provides server-free testing:

#### Navigate to Console

1. Open https://icloud.developer.apple.com/dashboard/notifications
2. Choose your app's bundle ID

#### Send Test Notification

1. Enter device token (from Step 2 diagnostic)
2. Select environment (only team members with the admin role can send to production)
3. Compose payload or use template
4. Send and observe delivery status

#### Check Delivery Logs

Delivery logs cover the development environment only, for seven days after you send. For production, use the console's aggregated Metrics tab.

1. Copy `apns-unique-id` (not `apns-id`) from the response header of your push request
2. Search for it in the console's Delivery Log tab
3. The log lists each event and why it happened: delivered, stored or discarded

#### Common Console Findings

| Status | Meaning | Action |
|--------|---------|--------|
| Delivered | APNs delivered to device | Problem is on-device (auth, Focus, extension) |
| Discarded | App removed, token changed, notifications disabled in Settings, or the push expired | Re-register device, check Settings, or extend apns-expiration |
| Stored | Device offline or saving power (such as Low Power Mode); APNs tries again later | Check connectivity and power state |

A wrong topic never reaches the log: APNs rejects the request with 400 DeviceTokenNotForTopic.

## Simulator Testing with simctl

On Apple Silicon and T2 Macs the Simulator registers for remote notifications itself and receives real pushes from the APNs sandbox (`api.sandbox.push.apple.com`). `simctl push` is the server-free alternative — it injects a payload locally, so no APNs round trip happens:

```bash
cat > test-push.apns << 'EOF'
{
  "Simulator Target Bundle": "com.your.bundle.id",
  "aps": {
    "alert": {
      "title": "Test",
      "body": "Hello from simctl"
    },
    "sound": "default"
  }
}
EOF

# $UDID: your simulator's UDID from `xcrun simctl list devices booted`. Not `booted`: with several up, it silently targets one of them
xcrun simctl push $UDID com.your.bundle.id test-push.apns
```

#### Simulator Limitations

- ✅ Notification appearance and content
- ✅ Notification Service Extension processing, for pushes sent through the APNs sandbox
- ❌ Notification Service Extension processing via `simctl push` — `mutable-content` is not honored
- ✅ Notification Content Extension (custom UI)
- ✅ Action handling and categories
- ✅ APNs token registration and sandbox delivery (Apple Silicon/T2)
- ❌ VoIP, Complication, File Provider, and other non-app push types via `simctl push` — only application remote notifications are supported
- ❌ Real-device silent-push throttling and battery behaviour (the Simulator has no equivalent budget)
- ❌ Live Activity push via `simctl push` — send it through the APNs sandbox instead

## Common FCM Diagnostics

### Swizzling Conflict

**Symptom**: Token callback not firing with Firebase

**Cause**: Method swizzling disabled but manual forwarding not implemented

**Diagnostic**:
```swift
// Check Info.plist
// FirebaseAppDelegateProxyEnabled = NO means YOU must forward tokens
```

**Fix** (if swizzling disabled):
```swift
func application(_ application: UIApplication,
                 didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    Messaging.messaging().apnsToken = deviceToken
}
```

### Token Mismatch

**Symptom**: Server has the FCM identifier, but APNs delivery fails

**Cause**: The FCM identifier and the APNs token are different, and FCM maps one to the other. Firebase has deprecated FCM registration tokens in favor of Firebase Installation IDs (FIDs); set `FirebaseMessagingInstallationIdEnabled` to `YES` in Info.plist to receive them.

**Diagnostic**:
```swift
// MessagingDelegate — the FID, which YOUR server sends to through FCM
func messaging(_ messaging: Messaging, didReceiveRegistration installationId: String?) {
    print("FID: \(installationId ?? "nil")")
}

// Apps still on registration tokens: Messaging.messaging().token { token, error in … }
// APNs token: hand it to FCM (apnsToken above); your server doesn't need it
```

### Missing APNs Key in Firebase Console

**Symptom**: FCM works on Android, notifications not arriving on iOS

**Fix**:
1. Firebase Console → Project Settings → Cloud Messaging
2. Upload APNs Authentication Key (.p8) — development, production or both; TestFlight and App Store builds need the production one
3. Enter Key ID and Team ID
4. Verify bundle ID matches your app

## Quick Reference Table

| Symptom | Check | Fix |
|---------|-------|-----|
| No notifications at all | Step 1: entitlements | Enable Push Notification capability, regenerate profile |
| Token registration fails | Step 2: callbacks | Implement both delegate methods in AppDelegate |
| 400 BadDeviceToken | Token format and environment | Match endpoint to build; check hex encoding (no spaces, no angle brackets) |
| 403 InvalidProviderToken | JWT | Regenerate JWT; verify key ID, team ID, signing key |
| 410 Unregistered | Device state | App uninstalled or token rotated — remove from server |
| Works dev not prod | Step 3: curl both | Switch APNs endpoint; tokens and new .p8 keys differ per environment |
| Silent push ignored | Payload + headers | content-available: 1, push-type: background, priority: 5 |
| Rich media missing | Extension | Add mutable-content: 1 and an alert dictionary, check the extension's deployment target and timeout |
| Plain text though mutable-content set | NSE timeout | Call contentHandler in serviceExtensionTimeWillExpire fallback — otherwise the original content is delivered |
| Delivery unreliable / tempted to resend | Headers, not volume | apns-expiration (store-and-forward), apns-collapse-id (replace not stack) |
| Live Activity stale | Topic format | Use {bundleID}.push-type.liveactivity topic |
| Focus mode filtering | Interruption level | Use .timeSensitive for important notifications |
| FCM iOS failure | Firebase Console | Upload .p8 key with correct Key ID and Team ID |
| Actions not showing | Category ID | Match category identifier in payload to registered categories |

## Pressure Scenarios

### Scenario 1: "Server team says the problem is on the iOS side"

**Context**: Push notifications stopped working. The backend team says their payload is fine and the problem must be in the app.

**Pressure**: Skip client-side diagnostics and assume the server is right. Start rewriting notification handling code.

**Reality**: Entitlement and token problems (Steps 1-2) are client-side and are what to rule out first, not code bugs. The server may be sending to the wrong environment or using an expired token.

**Correct action**: Run all 4 mandatory diagnostic steps before touching code. Share the curl test (Step 3) results with the server team — this objectively proves which side has the issue.

**Push-back template**: "Let me verify the client-side chain first — I can share the curl results in 5 minutes so we both know exactly where the failure is."

### Scenario 2: "Notifications stopped after iOS update, ship a fix today"

**Context**: Users report notifications stopped working after updating to a new iOS version. Management wants a hotfix today.

**Pressure**: Start debugging notification code immediately. Assume Apple broke something.

**Reality**: An active Focus, a changed authorization status or an unsuitable interruption level produces the same symptom — a payload or Settings fix, with no code change needed on your side. Rule these out before you blame the update.

**Correct action**: Check Tree 6 ("Notifications stopped after iOS update"). Verify Focus mode settings on test devices before changing any code. If Focus is filtering, the fix is setting the correct `interruption-level` in the payload, not rewriting notification handling.

**Push-back template**: "Let me check authorization, Focus and interruption levels first — if that's the cause, the fix is a one-line payload change or a setting, not a code rewrite."

### Scenario 3: "Silent push worked last week, nothing changed"

**Context**: Background content sync via silent push stopped working. "We didn't change anything."

**Pressure**: Deep-dive into background execution code. Assume a regression.

**Reality**: Silent push has a system-enforced throttle budget (Apple says to send no more than two or three an hour). If usage increased, or if users force-quit the app, silent push stops working regardless of code quality. Also, the provisioning profile may have been regenerated without the push entitlement.

**Correct action**: Follow Tree 3 ("Silent notifications not waking app"). Check throttle budget, force-quit state, and entitlements before debugging code.

**Push-back template**: "Silent push has a system throttle budget. Let me verify we haven't exceeded it and that the app hasn't been force-quit on test devices — both stop it with no code change."

### Scenario 4: "Just send the push 50 times so it gets through" / "just poll"

**Context**: A notification didn't arrive (user was offline). The PM wants you to resend the same push 50 times to brute-force delivery, or to switch to polling the server every minute as a workaround.

**Pressure**: Take the volume shortcut. It "feels" more reliable and ships faster than understanding APNs headers.

**Reality**: Both are wrong fixes to a header problem. For an offline device APNs keeps only one notification per app, so 50 resends deliver no more than one; online, they can stack 50 banners, and a burst can get your server blocked temporarily. Polling drains battery and stops once the app is suspended. APNs already does store-and-forward — the missing pieces are headers, not retries.

**Correct action**: Reach for the Delivery Levers. Set apns-expiration so APNs holds the push and delivers it when the offline device reconnects. Use apns-collapse-id so updates replace the previous banner instead of stacking. Set apns-priority by urgency. And on 410 Unregistered, delete the dead token server-side so you stop wasting sends.

**Push-back template**: "Sending it 50 times can stack 50 banners, and APNs may block our server for a while — the real fix is two headers. apns-expiration tells APNs to store-and-forward to the offline device, and apns-collapse-id replaces the banner instead of stacking. That's reliable delivery without the spam."

## Checklist

Before escalating push notification issues:

- [ ] Push Notification capability enabled in Xcode (Step 1)
- [ ] Provisioning profile contains aps-environment (Step 1)
- [ ] Token registration callback fires with a hex device token (Step 2)
- [ ] curl to APNs returns HTTP/2 200 (Step 3)
- [ ] User authorized notifications, status = 2 (Step 4)
- [ ] APNs environment matches build type (sandbox/production)
- [ ] Focus mode not filtering notifications on test device
- [ ] Tested on a physical device (the Simulator registers against the APNs sandbox on Apple Silicon, but `simctl push` covers only app notifications)
- [ ] For FCM: APNs auth key uploaded to Firebase Console
- [ ] For silent push: background mode enabled, priority 5, no alert keys
- [ ] For rich media: payload has mutable-content and an alert dictionary, tested through APNs rather than `simctl push`, and serviceExtensionTimeWillExpire calls contentHandler so finished changes are delivered
- [ ] For unreliable delivery: use apns-expiration and apns-collapse-id, not resends or polling; delete 410 Unregistered tokens server-side

## Resources

**WWDC**: 2021-10091, 2023-10025, 2023-10185

**Docs**: /usernotifications, /usernotifications/testing-notifications-using-the-push-notification-console

**Skills**: skills/push-notifications.md, skills/push-notifications-ref.md, skills/extensions-widgets.md
