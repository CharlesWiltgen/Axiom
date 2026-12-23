
# Touch on Mac

Making a Mac app work well on a Mac with a touch display or an iPad (iPadOS 27) connected over Sidecar. Touch is a **secondary** input on macOS — keyboard and pointer stay primary — so the goal is polish, not a redesign. Standard AppKit, SwiftUI, and Mac Catalyst controls are touch-native already; custom mouse handling is where apps break.

## When to Use This Skill

Use when:
- Preparing a Mac app for touch, or checking how it behaves when someone touches the screen
- A custom view overrides `mouseDown(with:)`, runs a `nextEvent(matching:…)` tracking loop, or subclasses a control to observe clicks
- Hit targets are small (resize grips, canvas handles, wiring nodes) or controls appear only on hover
- Several controls should move at once (mixers, color sliders), or a three-finger gesture fights with your UI
- An app built on a non-Apple UI framework (game engine, cross-platform toolkit) needs touch
- The app goes unresponsive after a gesture, or a control stops responding under an overlay view

#### Related Skills

- `skills/appkit-modernization.md` — the mouseDown-replacement table, control events, and hit-testing basics this skill builds on
- `axiom-swiftui (skills/gestures.md)` — SwiftUI gestures and `inputKinds:` filtering
- `axiom-games (skills/game-input.md)` — touch for games: mouse emulation, `GCMouse`, routing gestures to the engine
- `axiom-integration (skills/live-activities.md)` — Live Activities in the Mac's Dynamic Island
- Automated scan: `touch-auditor` agent, or `/axiom:audit touch`

## Red Flags

- ❌ Subclassing `NSButton`/`NSSlider` and overriding `mouseDown` "just to observe" — AppKit treats ANY override as replacing its click handling and falls back to a tracking loop, even when you call `super`
- ❌ A gesture action method with no `.cancelled` case — a system gesture (Mission Control, scroll) cancels mid-interaction and your half-applied change sticks
- ❌ A custom `NSGestureRecognizer` that can miss a terminal state — its exclusive view holds and the rest of the app looks frozen
- ❌ Reading `NSApp.currentEvent` in an action method — it no longer reliably holds the initiating event
- ❌ An essential action reachable only by hovering — touch has no hover
- ❌ Making controls bigger, or switching layouts, when `touchCapabilities` reports touch — the app should look identical on every Mac
- ❌ A touch-only gesture with no trackpad or menu equivalent
- ❌ Shipping with `NSCrashOnStuckGestureTimeout` or `NSGestureRecognizerCrashOnMissingOverrides` still set
- ❌ Reading `NSEvent.clickCount` in a recognizer action or delegate, or from `currentEvent` — it raises on non-mouse events
- ❌ A `menu(for:)` that selects rows or reads the event location — a long press targets the wrong row; use `clickedRow`
- ❌ Any failure requirement into or out of a pinch or rotation recognizer — a trackpad pinch delivers no touches, so a waiter never sees it fail

## How Touch Reaches Your Code

AppKit uses gesture recognizers for both mouse and touch from macOS 27 on, and **gesture recognizers are the only way to receive direct touches**. AppKit never delivers `NSTouch` objects for direct touches through the responder chain or event monitors; `NSResponder.touchesBegan(with:)` and its siblings carry trackpad and Touch Bar touches, never touches from a touch display or Sidecar.

| Your input handling | What happens with touch | Next step |
|---|---|---|
| Standard AppKit controls, tables, collections, split views, tabs, scroll views | Touch-native, no changes | Test it |
| SwiftUI gestures, Mac Catalyst gestures | Work as-is | Filter by input kind only if you must (below) |
| `mouseDown` overrides and tracking loops | AppKit emulates the mouse from a single-finger tap or drag (plus long-press, pinch, and rotate when the view overrides the right-mouse/menu/magnify/rotate methods); no individual touches | Replace with recognizers, or add a touch-only recognizer beside the loop |
| Subclass of `NSButton`, `NSSlider`, or another control that overrides `mouseDown`/`mouseDragged`/`mouseUp` | Falls back to a tracking loop | Control events (Recipe 1) |
| Container (`NSTableView`, `NSCollectionView`, `NSOutlineView`, `NSBrowser`) starting a drag from `mouseDragged` | Falls back to a tracking loop | The container's dragging data-source/delegate methods |
| Custom `NSGestureRecognizer` subclass | Fine, if it always reaches a terminal state | Recipe 6 |
| Non-Apple UI framework | Generic per-window mouse emulation | Adopt recognizers, then set `NSIsTouchNative` (Recipe 10) |

## Design Rules

From Apple's "Design for touch on Mac" (tech talk 111456).

**The UI does not change.** Same resolution, window sizes, text and control sizes on a touch Mac as on any other. Don't redesign for touch, and don't branch layout on touch capability.

**Touch target size — Apple's two sources disagree.** Tech talk 111456: 36 pt, the same physical size as 44 pt on iOS, and invisible: framework controls got the larger target without changing size, so no relayout is needed. Xcode 27.3's bundled touch guide: AppKit grows small enabled controls to a **24 × 24 pt** floor per dimension, picks among nearby views within a **16 pt** forgiveness radius, and treats 44 × 44 pt as the HIG convention; thin dividers and splitters get a 10–20 pt touch-only band per side. The two Apple sources disagree, so don't assume a framework control's target is 36 pt. For non-Apple or custom controls, enlarge the hit area, not the control (Recipe 4). Small and mini controls stay valid in dense apps; every touch must still produce a response.

**Control sizes**: medium remains the default in inspectors; toolbars use extra-large by default. Don't use large or extra-large outside the toolbar, except sparingly for a key moment or in content-consumption apps (the TV app's play button). Use `Form` styling for list- and settings-style views — rows measure 36 pt by default.

| Action | Trackpad | Touch |
|---|---|---|
| Select | Click | Tap |
| Open | Double-click | Double-tap |
| Scroll | Two-finger swipe | One-finger drag |
| Zoom, rotate | Pinch, rotate (object under the cursor) | Pinch, rotate (object under the fingers) |
| Drag | Click and drag | Touch and hold, then drag |
| Context menu | Two-finger click | Touch and hold |

- Keep selection modeless (tap selects, as a click does) — no iOS-style selection mode.
- Touch and hold lifts the item and shows its context menu at the same time; dragging dismisses the menu. Modifier keys (Shift, Option) still apply during a touch drag.
- Several fingers can work several controls at once (two faders in Logic). Support it where it adds something (Recipe 7).
- **Placement**: the left and right edges are easy to reach with a hand anchored on the display's side — good for precise, dense UI (sidebars, inspectors). The center is reached with an unsupported arm — keep it for coarse gestures (pan, pinch, rotate).
- **Custom gestures** must also work with a trackpad and ideally Magic Mouse, using a modifier key where needed (Maps: two-finger drag up tilts to 3D on touch; Option-drag on trackpad). Duplicate the action elsewhere, such as a menu. When the iOS gesture and the trackpad gesture differ, consistency between the Mac's own inputs beats parity with iOS.
- **Expanding controls**: steppers, dials, and short sliders can expand in place when touched, and a tap expands without changing the value. Touch and hold on a dial or slider expands it with the knob under the finger, while holding a stepper button changes the value continuously. Standard steppers and dials do this automatically, and so do sliders when they're drawn small.
- **Menus and transient views** adapt to the input that opened them — menus opened by touch get slightly taller rows; popovers and custom menus may also adjust their layout.

#### Hover

- Purely informational hover (tooltips) doesn't need to work with touch.
- Hover buttons for actions touch already does (carousel scroll arrows — touch can swipe) stay hidden during touch.
- Only the most important hover actions should reveal on touch, and they hide again when used, when the mouse moves, or on a touch outside their area. Safari shows only the current tab's close button and the address bar's plus button.
- Duplicate every hover action elsewhere, typically the item's context menu (Reminders shares a list from the context menu; no hover button appears on touch).

#### System Gestures (reserved)

| Gesture | Result |
|---|---|
| Three fingers up / down | Mission Control / App Exposé |
| Thumb and three fingers pinch in / spread out | Show apps / show desktop |
| Three fingers left or right | Switch spaces |
| Swipe down from the top edge / up from the bottom edge | Hidden menu bar / hidden Dock |
| Swipe left from the right edge | Notification Center |
| Swipe down from the top-right edge | Control Center |
| Swipe over the Dynamic Island | Siri |

Apps never receive these. The opt-outs in Recipe 8 cover the multi-finger gestures; Apple shows no way to opt out of the edge swipes.

## Behavior Changes in macOS 27

These change how existing mouse code behaves, not just touch.

**Gathering, not the responder chain.** On mouse-down or touch-began, AppKit hit-tests to the innermost view and gathers the recognizers on that view and its superviews; that set gets the whole event stream. A covering view — often transparent — blocks recognizers beneath it, including a standard control's own. Move the control in front, or return `nil` from the covering view's `hitTest(_:)` *for points over the control only* (unconditional `nil` disables the overlay's own recognizers). An overlay with no recognizers or mouse handling of its own can drop out of hit testing while its subviews stay hittable: `let hit = super.hitTest(point); return hit === self ? nil : hit` — returning `super.hitTest` alone does not remove it. If the overlay exists for accessibility, test VoiceOver too. You can't attach a recognizer to a view controller; attach it to the controller's view and make the controller its target and delegate.

**Exclusive views.** The view a touch or click first hit-tests to becomes exclusive: until its gathered recognizers finish, no other part of the hierarchy can start one. This emulates the single pointer that tracking loops assumed. Scrolling is the exception and still works alongside an active exclusive view. It's on when the Info.plist key `NSViewGestureRecognizerIsExclusive` is absent or `YES`; **new Mac app projects set it to `NO`** — Xcode 27.3's macOS app templates, AppKit and SwiftUI alike, and its multiplatform SwiftUI templates, through the `INFOPLIST_KEY_NSViewGestureRecognizerIsExclusive` build setting. `NSView.exclusiveGestureBehavior` (`.inherit` default, `.exclusive`, `.notExclusive`) overrides it for a view and its subviews.

**Stuck recognizers.** A recognizer that hasn't reached a terminal state 2 seconds after the person stops interacting is stuck; it holds its exclusive view and the app appears frozen. The system cancels it automatically. To find the bug instead:
- `-NSGestureRecognizerCrashOnMissingOverrides YES` — crash when a custom recognizer lacks a required override
- `-NSCrashOnStuckGestureTimeout 2` — crash with a stack trace instead of silently cancelling

Pass them as launch arguments or set them as `UserDefaults`; they take effect on relaunch. Remove both before shipping — otherwise the shipped app crashes where it would have recovered.

**`currentEvent` in action methods.** Control actions arrive through recognizers, so `NSApp.currentEvent` may not be the event that triggered them. Read `NSEvent.modifierFlags` and `NSEvent.pressedMouseButtons` (current state, not event state) instead. In a recognizer's action method, read `recognizer.modifierFlags`, the flags in effect for that gesture. A touch never appears in `pressedMouseButtons`.

**Swipes.** AppKit doesn't translate touch into `trackSwipeEvent(options:dampenAmountThresholdMin:max:usingHandler:)` swipes — implement your own. For back/forward page swipes, check `NSEvent.isTouchSwipeNavigationEnabled` first; people can turn touch swipe navigation off.

**Unchanged.** Keyboard and scroll-wheel events still use the responder chain. Hover (`mouseMoved`, `NSTrackingArea`) is pointer-only.

**Feature detection.** Write input-agnostic code and adapt to the *interaction*, not the device. Check `NSScreen.touchCapabilities` only to offer a genuinely touch-specific feature, such as capturing a signature. In macOS 27 it reports `.multiTouch` for **every** display while a touch-capable Sidecar iPad is connected, so it can't tell you which screen accepts touch:

```swift
if let screen = NSScreen.main, screen.touchCapabilities.contains(.multiTouch) {
    // Offer the touch-only affordance
}
```

### Mouse Emulation Rules

From the touch guide bundled with Xcode 27.3 (`macos-touch-gestures`, in Xcode's agent resources). They decide whether existing `mouseDown` code runs for touch at all:

- Emulation applies when the view's class or its view controller overrides `mouseDown:`, `mouseDragged:`, or `mouseUp:` — **even an empty override** — and the view has no recognizer of its own that accepts direct touch. Right-mouse, menu, magnify, and rotate overrides add long-press, pinch, and rotate emulation the same way. Removing an override, even an empty one, changes routing; inside a table or outline view it can change double-click and disclosure behavior, so test single click, double click, and disclosure after deleting one.
- A tap arrives as mouse-down plus mouse-up **after the finger lifts**, and emulated events arrive after the touch's recognizers finish. A "touch is active" flag set on one path is stale when the other reads it; decide touch-specific behavior from the recognizer or event you are handling.
- A recognizer that accepts direct touch, **added to the view itself**, turns off that view's tap and drag emulation, so its `mouseDown` stops running for touch.
- A view controller or other responder above the view that overrides the same mouse methods still gets the touch as mouse events after you remove the view's own. Migrate it too.
- Scroll-wheel overrides don't trigger emulation, and `NSScrollView` touch scrolling bypasses `scrollWheel(_:)` entirely.
- On macOS 27 a recognizer created in code accepts direct touch by default. Set `allowedTouchTypes` explicitly on every recognizer, and `[]` on one meant only for the mouse. A touch-only recognizer that never fires usually has (in Objective-C) `NSTouchTypeDirect`, the enum, where `NSTouchTypeMaskDirect` belongs, a view whose `allowedTouchTypes` was cleared, or a delegate implementing only `shouldAttemptToRecognizeWith`.
- A double-click recognizer added to a container can swallow the first click of the table or child `NSButton` beneath it. Set `delaysPrimaryMouseButtonEvents = false` on it, then test the child, the selection, and the double click.
- A view with mouse overrides already gets tap, double-tap, and long-press through emulation. That is a working baseline, not a defect; recognizers add touch-down feedback, multi-finger input, and defined relationships with scrolling.

Starting values from the same guide, to retune on a touch display: drag after a **0.325 s** hold on a surface that scrolls, with about 10 pt of movement tolerance (12 pt over selected text); context-menu long press **0.725 s**; hand initial movement more than 60° off a nested scroller's axis to the outer scroller.

## Recipes

### 1. Observe Control Tracking With Control Events

Instead of an `NSButton` subclass that overrides `mouseDown`, add targets for tracking events. `.trackingCancelled` is the case the subclass never saw: a system gesture or scroll took over, so revert.

```swift
ignitionButton.addTarget(self, action: #selector(buttonDidStartTracking),
                         for: [.trackingBegan, .trackingEntered])
ignitionButton.addTarget(self, action: #selector(buttonDidEndTracking),
                         for: [.trackingExited, .trackingEndedInside, .trackingEndedOutside])
ignitionButton.addTarget(self, action: #selector(buttonCancelledTracking),
                         for: .trackingCancelled)

// Only care that it fired, whatever the input?
openButton.addTarget(self, action: #selector(openDocument), for: .primaryActionTriggered)
```

Action methods need `@objc`. Most tracking cases are baseline; `.trackingRepeated`, `.primaryActionTriggered`, and the other semantic cases are new in the 27 SDK — see `skills/appkit-modernization.md` (Control Events).

### 2. Replace a Tracking Loop With a Pan Recognizer

Events a tracking loop pulls with `nextEvent(matching:until:inMode:dequeue:)` or `trackEvents(matching:timeout:mode:handler:)` never reach gathered recognizers. Replace the loop:

```swift
let pan = NSPanGestureRecognizer(target: self, action: #selector(handlePan(_:)))
canvasView.addGestureRecognizer(pan)

@objc func handlePan(_ recognizer: NSPanGestureRecognizer) {
    switch recognizer.state {
    case .began, .changed:
        moveCaption(by: recognizer.translation(in: recognizer.view))
    case .ended:
        commitCaptionMove()
    case .cancelled:
        revertCaptionMove()   // The system took the touches (e.g. a system gesture)
    default:
        break
    }
}
```

If the loop started a drag-and-drop session, pass the recognizer to `beginDraggingSession(items:gesture:source:)` instead of the event. If the app set `NSViewGestureRecognizerIsExclusive` to `NO`, set `exclusiveGestureBehavior = .exclusive` on the migrated view to keep the one-interaction-at-a-time behavior the loop gave you implicitly.

### 3. Keep the Loop, Add a Touch-Only Recognizer

Choose the path with the developer before editing. Keep the mouse path and add touch-only recognizers (this recipe) when the app deploys below macOS 27, the code is a framework, or mouse behavior must stay exact (hover, pressure, modifier keys, `acceptsFirstMouse` click-through, subclasses overriding your mouse methods). Use one recognizer for every input (Recipe 2) only when mouse and touch behave the same. When they differ but the overrides go, use two recognizers sharing one action — a mouse pan (`allowedTouchTypes = []`) that starts on movement and a touch press (`buttonMask = 0`, `minimumPressDuration = 0.325`, `allowableMovement` about 10) that starts after a hold, so a swipe still scrolls. If the answers are unknown, keep the loop.

Ask before changing selection, focus, click-count, or drag behavior, or removing an override other code relies on. A view that already works through emulation is a baseline: report it and propose migrating; don't migrate it unasked.

The fastest, lowest-risk path for a point release. Split the loop into start/continue/end/cancel functions, keep calling them from the loop for the mouse, and add a recognizer that sees only touch:

```swift
func startTracking(at location: NSPoint, expandHitRect: Bool = false) { /* … */ }
func continueTracking(at location: NSPoint) { /* … */ }
func endTracking(at location: NSPoint) { /* … */ }
func cancelTracking() { /* … */ }

let touchPan = NSPanGestureRecognizer(target: self, action: #selector(touchPan(_:)))
touchPan.buttonMask = 0               // No mouse buttons: the loop keeps the mouse
touchPan.allowedTouchTypes = .direct  // Already the default; states the intent
wiringPanelView.addGestureRecognizer(touchPan)

@objc func touchPan(_ recognizer: NSPanGestureRecognizer) {
    let location = recognizer.location(in: wiringPanelView)
    switch recognizer.state {
    case .began: startTracking(at: location, expandHitRect: true)
    case .changed: continueTracking(at: location)
    case .ended: endTracking(at: location)
    case .cancelled: cancelTracking()
    default: break
    }
}
```

Leave `buttonMask` at its default and a mouse *drag* begins the recognizer instead of reaching your `mouseDown` override, so the loop never runs (a click without movement still reaches it).

### 4. Enlarge Small Targets for Touch Only

Expand the hit rect on the touch path (36 pt per axis per tech talk 111456; Xcode's guide uses a 24 pt floor and treats 44 pt as the HIG convention); the mouse keeps its precision and the layout doesn't change. Most useful for resize grips and grab handles on selected canvas objects.

```swift
let minimumTouchTarget: CGFloat = 36

func hitRect(for frame: NSRect, expandForTouch: Bool) -> NSRect {
    guard expandForTouch else { return frame }
    let dx = max(0, (minimumTouchTarget - frame.width) / 2)
    let dy = max(0, (minimumTouchTarget - frame.height) / 2)
    return frame.insetBy(dx: -dx, dy: -dy)
}
```

A finger aiming at a small control often lands just outside its visible frame — custom controls must accept that touch. How AppKit picks the target, per Xcode 27.3's guide:

- A touch is hit-tested once, when it begins. `NSControl`s and views with recognizers win over views with neither, within a forgiveness radius of about 16 pt.
- An enabled, interactive `NSControl` grows around its center to 24 pt in each dimension shorter than 24 pt — text fields only when editable or selectable, image views and level indicators only when editable; not when an ancestor clips into it, when it is hidden or rotated, or for a button that needs a deliberate press (destructive). A plain `NSView` claims a touch only inside its bounds, even with a recognizer; its only levers are its frame and `hitTest(_:)`.
- A touch in a control's grown area reaches its recognizers with a location **outside `bounds`**. A `bounds.contains` check in `gestureRecognizer(_:shouldReceive:)` or at `.ended` drops exactly the touches AppKit routed there: on the touch path test against the touch target with `isMousePoint(_:in:)` (handles flipped views), and keep `bounds` for the mouse.
- Don't widen `hitTest(_:)` for touch — it runs for every input, so the mouse target moves too. For a custom view, wrap it in a container you own whose frame is the touch target, and put a touch-only recognizer on the container (recognizers on the hit view's ancestors see the touch). If the small view still overrides `mouseDown`, emulation fires it as well and the action runs twice: move its mouse handling to a mouse-only recognizer (`allowedTouchTypes = []`) first. Don't override mouse methods on the container.
- Grow only dimensions too small to tap, toward empty space, never into a neighbor (the container wins those touches); mirror asymmetric growth in right-to-left layouts. Empty space between controls is where a touch clears focus or brings a window forward.
- A divider the parent draws has no subview to wrap: gate a touch-only recognizer on the parent in `gestureRecognizer(_:shouldReceive:)` with a 10–20 pt band each side, as `NSSplitView` does. Never put the recognizer on a superview you don't own.
- `hitTest(_:)` takes a point in the receiver's **superview's** coordinates, while `location(in: self)` is in `self`'s: pass `convert(location, to: superview)`. In zoomed or scrolled content use `convert(_:from:)`/`convert(_:to:)`, never hand-applied offset, magnification, or flipping. UIKit's `hitTest(_:with:)` takes the receiver's own coordinates — don't carry the AppKit conversion into Mac Catalyst code.

### 5. Filter Which Recognizers Attempt a Gesture

Put one recognizer on a whole view and decide per interaction, instead of creating tiny views. Filter pointer input with `gestureRecognizer(_:shouldAttemptToRecognizeWith:)` and direct touches with `gestureRecognizer(_:shouldReceive:)` — direct touches never call the first one.

```swift
func gestureRecognizer(_ gestureRecognizer: NSGestureRecognizer,
                       shouldAttemptToRecognizeWith event: NSEvent) -> Bool {
    guard let view = gestureRecognizer.view else { return false }
    return resizeGripFrame.contains(view.convert(event.locationInWindow, from: nil))
}

func gestureRecognizer(_ gestureRecognizer: NSGestureRecognizer,
                       shouldReceive touch: NSTouch) -> Bool {
    guard let view = gestureRecognizer.view else { return false }
    return resizeGripFrame.contains(touch.location(in: view))
}
```

The recognizer's `location(in:)` isn't valid inside either method, so read the event or the touch. For a timeline of clips, hit-test the clip there, store it for the action method, and return `false` when there's none. Record the touch-down point in these two methods too: a pan reports `.began` only after movement, so `location(in:)` minus `translation(in:)` lands a few points off (a marquee starts away from the finger, a thin handle is missed).

When a recognizer shares a view with a `mouseDown` override, the mouse events should wait until the recognizer fails and be dropped if it recognizes. The standard recognizers already do this while their `buttonMask` includes the primary button; a custom `NSGestureRecognizer` subclass that recognizes the mouse needs `delaysPrimaryMouseButtonEvents = true` (one that can't, such as a two-finger gesture, should fail on `mouseDown` instead of delaying). A touch-only recognizer (`buttonMask = 0`) defaults to not delaying, which is what lets a mouse path beside it run undelayed (Recipe 3).

Prioritize sparingly: a failure requirement (`gestureRecognizer(_:shouldRequireFailureOf:)`) makes the waiting recognizer slower — a single click that waits for a double click feels sluggish. Simultaneous recognition is off by default; enable it per pair with `gestureRecognizer(_:shouldRecognizeSimultaneouslyWith:)`. Yielding to a custom text surface's selection: Recipe 15.

### 6. Write a Custom Recognizer That Always Finishes

Prefer the standard recognizers (`NSClickGestureRecognizer`, `NSPressGestureRecognizer`, `NSPanGestureRecognizer`, `NSMagnificationGestureRecognizer`, `NSRotationGestureRecognizer`) — they already handle cancellation and multi-touch edge cases. AppKit has no swipe recognizer; that's a legitimate subclass.

```swift
final class DragTrackingRecognizer: NSGestureRecognizer {
    private(set) var trackedLocation: NSPoint = .zero   // Window coordinates
    private(set) var lastEvent: NSEvent?

    override func mouseDown(with event: NSEvent) { track(event, .began) }
    override func mouseDragged(with event: NSEvent) { track(event, .changed) }
    override func mouseUp(with event: NSEvent) { track(event, .ended) }
    override func mouseCancelled(with event: NSEvent) { state = .cancelled }
    // touchesBegan/Moved/Ended/Cancelled: same shape, caching NSTouch instead

    override func reset() {
        super.reset()
        trackedLocation = .zero
        lastEvent = nil
    }

    override func location(in view: NSView?) -> NSPoint {
        guard let view else { return trackedLocation }
        return view.convert(trackedLocation, from: nil)
    }

    private func track(_ event: NSEvent, _ newState: State) {
        trackedLocation = event.locationInWindow
        lastEvent = event
        state = newState
    }
}
```

- Override every method in a family: `touchesBegan` needs `touchesMoved`, `touchesEnded`, and `touchesCancelled`; mouse handling needs `mouseCancelled(with:)`.
- When the system takes the touches (for example `smartMagnify(with:)`), move to `.cancelled` specifically.
- Event methods only update private state and `state`; respond in the action method, reading `recognizer.modifierFlags` for modifiers and the cached event for anything else.
- Override `location(in:)`. Built with the macOS 27 SDK, a subclass that doesn't returns `NSZeroPoint` and logs a console error.

### 7. Let Several Controls Move at Once

```swift
stoveControlsView.exclusiveGestureBehavior = .notExclusive   // Subviews inherit it
```

Opt in region by region as code becomes safe for simultaneous input — code written for tracking loops often assumes one active control. AppKit's Color panel does this for its RGB sliders. An exclusive view that is already active still blocks gathering outside its hierarchy until its interaction ends.

### 8. Scroll Views and Your Gestures

```swift
// Drawing canvas: one finger draws, two fingers scroll
decoratingView.enclosingScrollView?.minimumNumberOfTouchesForScrolling = 2

// A control inside a scroll view yields once the scroll view's pan or magnify starts
controlRecognizer.isCancellableByScrollGesture = true
```

- `isTouchScrollingEnabled` turns touch scrolling off; `maximumNumberOfTouchesForScrolling = 0` requires exactly the minimum.
- `scrollGestureForRelationships` is the scroll view's recognizer for failure or exclusion relationships with yours.
- `isCancellableByScrollGesture` works per recognizer and is independent of exclusivity: a button in a non-exclusive container still yields to scrolling.
- Pull to refresh: `NSScrollView.refreshController` (`NSRefreshController`); `WKWebView` has the same `refreshController`, but its header declares it only for a macOS 27 deployment target, so with a lower target it doesn't compile even inside `if #available(macOS 27, *)`.
- A press recognizer of your own inside a scroll view that fires on touch-down (`minimumPressDuration = 0`) fires when the person meant to scroll: make it require failure of `scrollGestureForRelationships` (`OS27`) in `gestureRecognizer(_:shouldRequireFailureOf:)`. Find the scroll gesture only through that property, never by searching `gestureRecognizers` or matching classes. An `NSControl` that sends on mouse-down gets no recognizer — fix its send instead (Recipe 9, Context Menus).
- A `scrollWheel(_:)` override that skips `super` to lock scrolling (modal tool, locked page) stops trackpad and mouse but not touch: also set `isTouchScrollingEnabled = false` (`OS27`) for the same period. To react to touch scrolling, observe the clip view's bounds changes.
- `mouseDownCanMoveWindow` returning `true`, or `isMovableByWindowBackground`, over content that scrolls or drags makes a touch scroll move the window. Return `false` from those views.
- Page swipes, row swipe actions, or custom scrolling driven only by `scrollWheel(_:)` never run for touch: add a touch-only pan (`buttonMask = 0`, `allowedTouchTypes = .direct`) beside it that shares the code moving the content, and run momentum timers in `.common` run-loop modes so they fire while a finger is down.

#### Disabling System Gestures

From tech talk 111468 (8:25). All three are **macOS 27.3 / Mac Catalyst 27.3** APIs.

- AppKit: `NSWindow.disablesDirectTouchSystemGestures` (settable `Bool`, default `false`) — applies while that window is visible
- Mac Catalyst: override `UIViewController.prefersDirectTouchSystemGesturesDisabled` and call `setNeedsUpdateOfDirectTouchSystemGesturesDisabled()` when it changes; a container forwards the question with `childForDirectTouchSystemGesturesDisabled`. It is a preference the system may not honor.
- SwiftUI: `directTouchSystemGesturesDisabled(_ prefersDisabled: Bool = true)`, `@available(macOS 27.3, macCatalyst 27.3, *)` and unavailable on iOS, tvOS, watchOS, and visionOS

```swift
@available(macOS 27.3, *)
@MainActor func burnersShown(_ window: NSWindow, _ shown: Bool) {
    window.disablesDirectTouchSystemGestures = shown
}

@available(macOS 27.3, *)
struct StoveControls: View {
    var burnersOn: Bool
    var body: some View {
        Text("Burners").directTouchSystemGesturesDisabled(burnersOn)
    }
}
```

Measured on macOS 27.3, without touch input: `.directTouchSystemGesturesDisabled(true)` on a window's root view set that window's `disablesDirectTouchSystemGestures` to `true`, and `false` set it back, so a test can check the SwiftUI modifier through the `NSWindow` property. A modifier on a subview, and whether a three-finger swipe is then blocked, weren't checked.

Use them only when an interaction the system gestures block is critical — the talk's game disables them only while the burners are on screen, because three fingers on three sliders would otherwise open Mission Control mid-crisis.

### 9. Drag, Context Menus, and Hover

#### Context Menus

Set `NSView.menu` or override `menu(for:)`. AppKit installs the long-press recognizer and a Control-tap accelerator, and coordinates with container drag so a hold can turn into a drag or a menu and switch between them. A `mouseDown` that pops a menu gets none of this. Prefer moving a menu-presenting `rightMouseDown` to `menu(for:)` over a recognizer: it back-deploys and serves every input. Return `nil` to suppress the menu, and start highlight side effects from `NSMenuDelegate` callbacks.

- Keep `menu`, `menu(for:)`, and `menuNeedsUpdate(_:)` free of side effects and of `currentEvent`. AppKit can ask for a menu it never shows (the `menu` getter can run at touch-down), and for a long press the current event isn't a mouse-down at the press point — a row computed from it is the wrong row. Don't select rows there.
- Table and outline menus target `clickedRow`, which is set for a click, a right-click, and a long press. Read it in the action and in `validateMenuItem(_:)`, never from a copy stored earlier; `-1` means no row, so disable row items:

```swift
@MainActor func targetRows(in table: NSTableView) -> IndexSet {
    let clicked = table.clickedRow
    if clicked >= 0, !table.selectedRowIndexes.contains(clicked) {
        return [clicked]                // outside the selection: that row only
    }
    return table.selectedRowIndexes     // inside it: the whole selection
}
```

- Create the menu before any interaction and populate it in `menuNeedsUpdate(_:)`; a menu built inside `mouseDown` doesn't exist for a long press. `NSCollectionView`: set `menu` on the item's `view`, not on the `NSCollectionViewItem`. A press you add to a view with a menu competes with AppKit's menu press: don't add one only to show a menu, and relate a drag press to it explicitly (Recipe 13).
- A button or segmented control that shows a menu and fires on mouse-down (`sendAction(on: .leftMouseDown)`) shows it under touch, and the lift dismisses it at once. Remove the `sendAction(on: .leftMouseDown)` and use `addTarget(self, action: #selector(showMenu(_:)), for: .trackingEndedInside)` (baseline), or `.primaryActionTriggered`/`.menuActionTriggered` (`OS27`) — these are `NSControl.Events` for `addTarget`, not `sendAction(on:)` masks.
- Leave `NSPopUpButton` and `NSMenuToolbarItem` menus alone, and don't add a long-press menu where none existed.

#### Drag Sources

- Containers: implement `tableView(_:pasteboardWriterForRow:)`, `outlineView(_:pasteboardWriterForItem:)`, `collectionView(_:pasteboardWriterForItemAt:)`, or `browser(_:pasteboardWriterForRow:column:)` (`OS27`; the write-rows method is soft-deprecated). That gives touch-and-hold lift, snapshots, and finger-sized images — don't hand-build lift previews for them. The legacy `writeRowsWith`/`writeItems` callbacks, `mouseDragged`-started sessions, and the legacy drag calls (`NSView.dragFile`/`dragPromisedFiles`, `NSWindow.drag(_:at:offset:event:pasteboard:source:slideBack:)`, Objective-C `dragImage:at:offset:event:pasteboard:source:slideBack:`) stay on the mouse event stream: under a finger the row never lifts.
- Writers are per row: build each from the row index and model object (no ivar filled by an old callback, no selection cached in `mouseDown`), return `nil` to refuse, and validate whole-selection drags in `tableView(_:draggingSession:willBeginAt:forRowIndexes:)`. Write one pasteboard item per dragged object, or a multi-selection drag is badged "1". Use reverse-DNS exported type identifiers for custom pasteboard types.
- Custom views: call `beginDraggingSession(items:gesture:source:)` (`OS27`) at the recognizer's `.began`. It returns `nil` when no drag begins — clear state and undo `.began` then. Once a session exists the recognizer no longer drives it: keep drag state until `draggingSession(_:endedAt:operation:)`, not the recognizer's `.ended`/`.cancelled`. If the session doesn't follow the mouse in testing, keep `beginDraggingSession(with:event:source:)` for the mouse and use the gesture form for touch. Never leave two drag starts active for one input.
- Custom drag images: a snapshot of the item (`bitmapImageRepForCachingDisplay(in:)` + `cacheDisplay(in:to:)`, opaque background, hover overlays off), not a small icon. Set its frame at the item's own origin in view coordinates — a frame centered on the pointer drifts from the finger (test indented outline rows). `draggingFormation`: leave `.none` (the default over the source) when rearranging within one view; `.pile` for lists and collections.

#### Hover-Revealed Controls

Give each hover-only control one touch route, in this order of preference, and agree the choice with the developer (it's a design decision):

| Route | Use when |
|---|---|
| Also show it while the row is selected (gate on hover or selection) | Default |
| Always show it | Cheap and not noisy |
| A context-menu item | Secondary action |
| First touch reveals, second activates: touch-only `NSClickGestureRecognizer` (`buttonMask = 0`, `delaysPrimaryMouseButtonEvents = false`) | Must stay hidden until needed |
| Press-and-drag highlight: touch-only press, `minimumPressDuration = 0`; highlight on `.began`/`.changed`, re-hit-test and commit on `.ended`, clear on `.cancelled`/`.failed` | Lists that highlight under the pointer (suggestions, pickers) |

- The reveal touch only reveals — no selection, disclosure, or activation. A touch on the already revealed control activates it instead of toggling the reveal. If the reveal recognizer shares a view with a double-click recognizer, make it require that one's failure; report order isn't guaranteed.
- A touch-revealed control has no tracking area to hide it: hide it on the next `mouseMoved` (local and global monitors, installed only while revealed and removed on hide), on a touch elsewhere, or after an idle of about 3 s. Keep touch-revealed state separate from hover state; after a touch there is no `mouseExited`, so also clear exit-only state on selection change.
- State armed in `mouseMoved`/`mouseEntered` and consumed in `mouseUp` needs a second tap under touch, because no move precedes the up: arm it at `mouseDown` or press `.began`, and on a release outside every segment choose the nearest. A selection set only by `mouseEntered` must also be set in the action path.
- Tooltips and decoration-only hover stay pointer-only.

### 10. Non-Apple UI Frameworks

When AppKit detects a non-Apple UI framework, it emulates per window, since it can't know what each region accepts:

| Touch | Emulated as |
|---|---|
| Tap | Mouse down + up |
| Touch, then pan at once | Trackpad scroll, with momentum |
| Touch, brief hold, then move | `mouseDown`, `mouseDragged`…, `mouseUp` |
| Touch and hold, no movement | `rightMouseDown` / `rightMouseUp` |
| Two-finger pinch or rotate | Trackpad magnify / rotate |

One and two fingers only — a third finger during a pinch is ignored. Once the framework handles touch through recognizers, add `NSIsTouchNative` = `YES` to the Info.plist to switch the extra emulation off. Views that still override `mouseDown` keep receiving emulated mouse events; to get real touches there, add a recognizer that allows direct touch to that view. Games get their own emulation — see `axiom-games (skills/game-input.md)`.

### 11. Count Clicks With Recognizers

In code you migrate, use `NSClickGestureRecognizer.numberOfClicksRequired` — it counts mouse, trackpad, and touch alike — instead of `NSEvent.clickCount` or a timer on `doubleClickInterval`. `clickCount` is valid only for mouse events and raises `NSInternalInconsistencyException` on any other type (measured on macOS 27.3 with key and application-defined events; Apple's guide names direct-touch events), so a double-tap path that reads it from a touch event raises. Leave `clickCount` alone in mouse handlers you aren't migrating.

```swift
final class GridItemView: NSView, NSGestureRecognizerDelegate {
    private lazy var singleClick = NSClickGestureRecognizer(target: self, action: #selector(select(_:)))
    private lazy var doubleClick = NSClickGestureRecognizer(target: self, action: #selector(open(_:)))

    func installClickRecognizers() {
        for (recognizer, clicks) in [(singleClick, 1), (doubleClick, 2)] {
            recognizer.numberOfClicksRequired = clicks
            recognizer.allowedTouchTypes = .direct
            addGestureRecognizer(recognizer)
        }
        singleClick.delegate = self
    }

    // The single click waits for the double click to fail, for the same button only
    func gestureRecognizer(_ me: NSGestureRecognizer,
                           shouldRequireFailureOf other: NSGestureRecognizer) -> Bool {
        guard let me = me as? NSClickGestureRecognizer,
              let other = other as? NSClickGestureRecognizer else { return false }
        return other.numberOfClicksRequired > me.numberOfClicksRequired
            && other.buttonMask == me.buttonMask
    }

    @objc func select(_ sender: NSClickGestureRecognizer) { /* change selection on release */ }
    @objc func open(_ sender: NSClickGestureRecognizer) { /* open the item */ }
}
```

- Match `buttonMask` as well as the count, so a primary double-click doesn't make a secondary single click wait.
- Container double-click with a button-like child (a favorite badge) that must not count toward it: the same test in `gestureRecognizer(_:shouldBeRequiredToFailBy:)` on the child's lower-count recognizer. If a click anywhere, badge included, should select, put both recognizers on the item and none on the badge.
- App-owned timing that stays (click-to-rename) uses `NSEvent.doubleClickInterval`, for touch as the starting value.
- A touch-only double tap beside an unchanged mouse `clickCount` path: `numberOfClicksRequired = 2`, `buttonMask = 0`, `allowedTouchTypes = .direct`; check that one touch runs one action.

### 12. Dismiss Custom Overlays on an Outside Tap

A mouse-down event monitor may not see a touch. First choice: `NSPopover` with `behavior = .transient` — the default, `.applicationDefined`, never closes on its own. `.transient` popovers, SwiftUI `.popover`, and UIKit popovers already dismiss on touch. For a custom overlay that must stay (scrim, inline editor, custom pop-up window), keep the monitor and add an observe-only touch recognizer on the container around the overlay, such as the window's content view:

```swift
final class OutsideTapObserver: NSPressGestureRecognizer {
    override init(target: Any?, action: Selector?) {
        super.init(target: target, action: action)
        configure()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        configure()
    }

    private func configure() {
        minimumPressDuration = 0
        buttonMask = 0                          // the mouse keeps its monitor
        allowedTouchTypes = .direct
        delaysPrimaryMouseButtonEvents = false
    }

    // Never blocks other recognizers, never blocked by them
    override func canPrevent(_ other: NSGestureRecognizer) -> Bool { false }
    override func canBePrevented(by other: NSGestureRecognizer) -> Bool { false }
}
```

- Record the point at `.began` (an unmoved press reports the touch-down point) and decide at `.ended`: dismiss only within about 10 pt of movement and a short duration, so a scroll or long press doesn't dismiss. Do nothing on `.cancelled`/`.failed`.
- Dismiss from the action, never from `gestureRecognizer(_:shouldReceive:)` or `gestureRecognizerShouldBegin(_:)` — they decide participation, not recognition.
- Feed the monitor and the recognizer into one decision function taking a window-coordinate point, not an `NSEvent`.
- Install the observer and the monitor after the overlay is on screen; remove both on dismiss and in `deinit`. Rebuild the recognizer when the container moves to another window. Never use this for an `NSPopover`; its `behavior` decides.
- Tapping the opener closes the popover and reopens it: a `.transient` popover swallows the tap on its positioning view but not on another control, and `.semitransient` lets it through. In the opener's action, call `performClose(_:)` when `isShown`; never call `show` unconditionally.
- The press that opens a panel can report the focus loss that dismisses it: dismiss on press end, not press down, and clear "ignore the next…" flags on every end path.

### 13. Recognizer Relationships

Every recognizer you add competes with everything gathered for the touch, framework views' recognizers included.

- Keep your recognizers in stored properties and identify them with `===`, never by class. Never disable or reorder framework recognizers, or set a delegate on a recognizer you don't own; relate to scrolling through `scrollGestureForRelationships`.
- Draw the failure graph (an edge X→Y when X waits for Y). Any cycle is a bug — "a recognizer sometimes never fires", or a tap on a coasting scroll view waits until lift. Any edge into or out of a pinch or rotation recognizer is a bug: a trackpad pinch delivers no touches, so a waiter never sees it fail, and a rotation stays `.possible` until it rotates or a finger lifts. Relate pinch and rotation only through simultaneity.
- Delegate methods, in order of preference: `shouldBeRequiredToFailBy` (I take precedence), `shouldRequireFailureOf` (I yield), `shouldRecognizeSimultaneouslyWith` (observers; pinch with rotate), a subclass's `canPrevent(_:)`/`canBePrevented(by:)` returning `false` (observers that must never block), and `gestureRecognizerShouldBegin(_:)` for state known later — failure requirements are fixed when the touch lands. Return `true` for a specific pair, never as a catch-all, and don't make everything simultaneous to fix a conflict. The exception is a passive observer that never acts on the gesture (Recipes 12 and 15): it may be simultaneous with everything, or override `canPrevent`/`canBePrevented` to return `false`.
- Returning `false` for simultaneity doesn't force exclusion: the other recognizer's delegate may return `true`, and one side returning `true` is enough. Exclude with a failure requirement. A shared delegate that allows only click-with-click simultaneity silently blocks observers — allowlist pairs instead.
- A press with a shorter `minimumPressDuration` doesn't recognize while a longer press on the same view is still possible, so a zero-duration highlight press waits on your drag and menu presses (the highlight never shows; action and dismissal land in one frame). Break it in the subclass:

```swift
final class HighlightPress: NSPressGestureRecognizer {
    override func shouldRequireFailure(of other: NSGestureRecognizer) -> Bool {
        if other is NSPressGestureRecognizer { return false }   // never wait on other presses
        return super.shouldRequireFailure(of: other)
    }
}
```

- For a drag press and a menu press on one item where holding still must start the drag, return `false` only when this press is the shorter one, so the menu press fails through ordinary exclusion.
- A zero-duration press on an ancestor recognizes at touch-down, before a descendant click (needs a lift) or pan (needs movement) can, so the descendant does nothing for touch. Stop the ancestor from beginning there with `gestureRecognizerShouldBegin(_:)`. SwiftUI gestures follow descendant-wins rules instead.
- Delegate methods decide participation; do the work (closing popovers, removing views) only in the action.
- Recognizers are cancelled when their view's window changes. Reset press and drag state in `.cancelled`, `.failed`, and when the view's window becomes `nil`, and don't reparent a view mid-gesture. Cancel the gesture before showing a menu or sheet. Toggle `isEnabled` to cancel only when a menu or modal takes over, and re-enable after.
- A custom touch state machine closed by one end event wedges when a second finger, a window change, or a menu removes the touch without it. Track touches by `NSTouch.identity` and reconcile each event against `event.touches(matching: .touching, in: view)`; a tracked touch that vanished ends (or cancels) the gesture. Flags and timers set for "the next event" go stale the same way: set them when you cause the event, and clear them on every end, cancel, fail, and abandon path.

### 14. Pan, Pinch, and Rotate on One Canvas

Leave `NSScrollView` magnification and `WKWebView` alone. A canvas gets three recognizers, simultaneous with each other.

- Cap the one-finger pan with `minimumNumberOfTouches` = `maximumNumberOfTouches` = 1 (`OS27`; they replace the deprecated `numberOfTouchesRequired`). The maximum defaults to `NSIntegerMax`, so an uncapped pan claims pinches.
- Values are cumulative within a gesture: store the start at `.began`, compute from it on every `.changed` (`scale = startScale * (1 + magnification)`, `angle = startAngle + rotationInDegrees`), and restore it on `.cancelled`/`.failed`. A running total double-counts when a finger lands or lifts. Touch and trackpad report the same cumulative values, so a "touch gain" error lives in your mapping — don't add a factor for touch.
- Dead zones, as starting values to retune: rotation applies only past about 10–12° (about 20° while two-finger scroll is enabled), measured from the zone edge so content doesn't jump, and never clamped; a spread change of about 10% means pinch, not rotation.
- Fail early: return `false` from `gestureRecognizerShouldBegin(_:)` (where `location(in:)` is valid) when the gesture can't apply, such as a rotation not over an item. To fail while still `.possible`, subclass `NSGestureRecognizer` directly; setting `state` in a subclass of `NSRotationGestureRecognizer` or another concrete recognizer is outside the documented contract.
- Pinch and rotation can keep running on the remaining finger when one lifts, and a capped pan continues when extra fingers land — don't assume `.ended` on the first lift.
- Give a selected item a two-finger gesture only when the touch centroid is over it; otherwise the canvas owns it.

### 15. Text Selection and Links

An `NSTextView` subclass that overrides any mouse method — even an empty or `super`-only one — loses AppKit's touch text handling (caret placement, word selection, holding on selected text) to mouse emulation, and the leftover override can clear the selection before a menu or drag starts. Field editors and Mac Catalyst text views need no change.

- Replace the reason, then delete the override. A "was clicked" or focus notification becomes an observer `NSClickGestureRecognizer` (`allowedTouchTypes = .direct`, default `buttonMask`, `delaysPrimaryMouseButtonEvents = false`, a passive observer simultaneous with every recognizer, configured in both initializers), which fires on click end rather than mouse-down. Clicks on embedded items become a recognizer that begins only over the item. A menu on held selected text comes from `menu(for:)`, without clearing the selection on press.
- Links: delete the `mouseUp` override and implement `textView(_:clickedOnLink:at:)`, which fires on click and tap. On a custom surface, use a click recognizer that begins only over a link. Never put a link recognizer on a field editor (one click reads as two). A tap on a link in a decelerating scroll should stop the scroll, not open the link.
- Custom text surface `OS27`: set the view's `textSelectionManager`, which installs selection recognizers for mouse, trackpad, and touch, and delete the mouse-tracking selection code:

```swift
final class TextCanvasView: NSView, @MainActor NSTextSelectionManager.Delegate {
    var textSelection: NSTextSelection?        // required: the delegate stores the selection
    let layoutManager = NSTextLayoutManager()  // the data source is weak: keep it alive here

    func installSelection() {
        let manager = NSTextSelectionManager()
        manager.delegate = self
        manager.textSelectionDataSource = layoutManager
        manager.textSelectionMode = .selectable  // read-only surface
        textSelectionManager = manager           // installs the recognizers on this view
    }
}
```

- `textSelectionMode` defaults to `.editable`, where dragging selected text **moves** it. Set `.selectable` on read-only surfaces and refuse drops onto the surface's own selection.
- `delegate` and `textSelectionDataSource` are `weak`. The delegate protocol is nonisolated, so a view conforming in Swift 6 mode needs `@MainActor` on the conformance, as above. Points are in the view's coordinates: when the text container isn't at the view's origin, or there are several, implement `selectionManager(_:frameOfTextContainerAt:)` (and `selectionManager(_:locationOfTextContainerAt:)` for several) — without it the manager assumes one container at (0, 0). A flipped layout in an unflipped view converts once at that boundary.
- Selection drags come through `selectionManager(_:makeDraggingSession:)`; build the session with `beginDraggingSession(items:gesture:source:)`. The selection may already be cleared when it's called.
- Your own taps and presses yield to selection by requiring failure of every recognizer in `gesturesForFailureRequirements`. (The header suggests `requireGestureRecognizerToFail:`, which is UIKit: AppKit has no `require(toFail:)`, so use the delegate method or a subclass's `shouldRequireFailure(of:)`.) A press that must stay on selected text or an embedded item tolerates about 12 pt of movement, as a starting value.
- `NSTextSelectionManager` is unavailable in Mac Catalyst.

## Mac Catalyst and SwiftUI

Existing gestures work as-is in both. Filter by input only for a genuine need:

- **SwiftUI** (27): `TapGesture`, `SpatialTapGesture`, `DragGesture`, `LongPressGesture`, `MagnifyGesture`, `RotateGesture`, `onTapGesture` (the location-passing form), and `onLongPressGesture` take `inputKinds:` (`GestureInputKinds`: `.directTouch`, `.indirectTouch`, `.pencil`, `.pointer`, `.all`) — see `axiom-swiftui (skills/gestures.md)`.
- **Mac Catalyst**: the existing `UITouch.type` and `UIGestureRecognizer.allowedTouchTypes`.

These sections apply only to code already in that framework: don't convert AppKit code to SwiftUI or UIKit, and where a framework lacks an equivalent, leave the code rather than inventing an API.

#### SwiftUI

- Gestures with disjoint `inputKinds` (`OS27`) don't compete, so add them as separate modifiers — for example `.simultaneousGesture(DragGesture(minimumDistance: 4, inputKinds: .pointer))` on a row, so a finger swipe still scrolls. `.pencil` doesn't match finger or trackpad input: touch displays and trackpads report `.directTouch` and `.indirectTouch`.
- Keep a `Button` and drive pressed feedback from its `ButtonStyle` configuration's `isPressed`; swapping it for `onTapGesture` or `DragGesture` risks firing twice.
- Composition replaces the failure graph: `.simultaneousGesture` (runs beside), `.highPriorityGesture` (takes precedence), `TapGesture(count: 2).exclusively(before: TapGesture(count: 1))` (double before single; two `onTapGesture` handlers with counts 1 and 2 compete otherwise, and the single tap now waits — test its latency), `LongPressGesture().sequenced(before: DragGesture())` (hold, then drag). Pinch and rotate: `MagnifyGesture` and `RotateGesture` with the same `inputKinds`, the second as `.simultaneousGesture`, never chained.
- SwiftUI hit-tests by content shape: `Color.clear`, clear fills, and gaps between views aren't hit, while `Text` and `Image` are hit across their whole frame. Put padding inside the label and `.contentShape(.rect)` there, or grow without relayout with `.contentShape(Rectangle().inset(by: -4))` where neighbors have room. There is no touch-only hit area, so a larger shape also grows the pointer target — confirm that with the developer. For a covering overlay, `allowsHitTesting(false)`.
- Hover reveal: keep `onHover` for the pointer and a separate touch-revealed state:

```swift
struct RemovableRow: View {
    let title: String
    let remove: () -> Void
    @State private var hovered = false
    @State private var touchRevealed = false

    var body: some View {
        HStack {
            Text(title)
            Spacer()
            if hovered || touchRevealed { Button("Remove", action: remove) }
        }
        .contentShape(.rect)
        .onHover { hovered = $0 }
        .simultaneousGesture(TapGesture(count: 1, inputKinds: .directTouch).onEnded { touchRevealed = true })
    }
}
```

- Hide the revealed control after an idle or a touch elsewhere. A tap on the revealed button also reaches the row's gesture, in no guaranteed order. Below macOS 27 SwiftUI can't tell a touch tap from a click: reveal from selection or `.contextMenu` instead.
- `.draggable(_:preview:)` and `.onDrag(_:preview:)` supply the lift preview; follow the session with `onDragSessionUpdated(_:)`. Custom overlays dismissed by an outside tap have no SwiftUI recipe — use `.popover`.
- No counterpart for `exclusiveGestureBehavior`, `delaysPrimaryMouseButtonEvents`, `scrollGestureForRelationships`, `isCancellableByScrollGesture`, `allowedTouchTypes`, `buttonMask`, or `canPrevent`. Reach for `NSGestureRecognizerRepresentable` only when composition can't express the behavior.

#### Mac Catalyst

- A default UIKit recognizer accepts every touch type. Restrict it with `allowedTouchTypes = [NSNumber(value: UITouch.TouchType.direct.rawValue)]`, or `.indirectPointer` for pointer-only — for example a selection drag, so touch gets UIKit's own text interaction.
- Branch on `touch.type` in `gestureRecognizer(_:shouldReceive:)`, never on a "last input" flag, and only to decide receipt; do the work in the action. A caret that appears on a scroll touch means `becomeFirstResponder` ran on touch-down: defer it to the tap recognizer's action.
- Double tap on a cell in a scroll view: decide each pair — simultaneous with the scroll pan in both argument orders, and the single tap requires the double tap's failure. Pinch and rotation: simultaneous in both orders, with no failure requirements on them.
- Hover: beside the `UIHoverGestureRecognizer` (set `hovered` from `.began`/`.changed` only, so every other state clears it), a direct-touch `UITapGestureRecognizer` toggles a separate `touchRevealed`.
- Set `UIDragInteraction.isEnabled = false` when nothing can accept the drop — a long press would otherwise start a drag that can't complete — and return `[]` from `dragInteraction(_:itemsForBeginning:)` for items that mustn't drag.
- A popover closes when an item is dragged out of it, because the drag reads as an outside tap: return `false` from `presentationControllerShouldDismiss(_:)` while dragging out, clearing the flag on every drag end, cancel, and failure. (Apple's guide uses `popoverPresentationControllerShouldDismissPopover(_:)`, deprecated since iOS 13 in favor of that method.)

## Testing

No touch Mac needed: on macOS 27 with current developer tools, an iPad running **iPadOS 27** connected over **Sidecar** delivers the same direct touches. An iPad on an earlier iPadOS delivers none.

Use touch in every window, sheet, and popover, and confirm:
- Controls respond to a tap; buttons highlight and activate
- One finger drags views, selects text, and scrolls
- Pinch and rotate work where the app supports them
- Small targets (resize grips, grab handles) are easy to hit
- The app stays responsive after every touch interaction ends

Also cancel mid-gesture (a second finger, deactivating the window, Escape), dismiss popovers and menus by tapping outside, and repeat each check with the mouse and trackpad to confirm nothing changed for them. When you can't run touch yourself, list these checks for the developer and say which weren't run.

Find the code to change by searching for `nextEvent(matching:`, `trackEvents(matching:`, `override func mouseDown`, `override func mouseDragged`, and `currentEvent` in action methods — or run `/axiom:audit touch`.

## SDK Reference

| API | What it is |
|---|---|
| `NSScreen.touchCapabilities` (`.multiTouch`) | Whether the screen reports touch |
| `NSView.exclusiveGestureBehavior` (`.inherit`, `.exclusive`, `.notExclusive`) | Exclusivity for a view and its subviews |
| `NSScrollView.isTouchScrollingEnabled`, `minimumNumberOfTouchesForScrolling`, `maximumNumberOfTouchesForScrolling` | Touch scrolling and finger counts |
| `NSScrollView.scrollGestureForRelationships` | The scroll recognizer, for relationships with yours |
| `NSScrollView.refreshController` (`NSRefreshController`) | Pull to refresh |
| `NSGestureRecognizer.isCancellableByScrollGesture` | Lets scrolling cancel this recognizer after it began |
| `NSPanGestureRecognizer.minimumNumberOfTouches` / `maximumNumberOfTouches` | Finger counts for pans; replace `numberOfTouchesRequired`, deprecated at 27 |
| `NSView.beginDraggingSession(items:gesture:source:)` | Start a drag from a recognizer |
| `NSEvent.isTouchSwipeNavigationEnabled` | The user's touch swipe-navigation setting |
| `NSTextSelectionManager.gesturesForFailureRequirements` | Selection recognizers, for failure requirements |
| `NSView.textSelectionManager`, `NSTextSelectionManager.textSelectionMode` (`.editable` default, `.selectable`, `.nonInteractive`) | Recognizer-based selection on a custom text view |
| `NSBrowser` `browser(_:pasteboardWriterForRow:column:)` | Per-row drag writer, replacing the soft-deprecated write-rows method |
| `NSIsTouchNative`, `NSViewGestureRecognizerIsExclusive` | Info.plist keys (above) |

Also central: `NSGestureRecognizer.allowedTouchTypes` and `NSPanGestureRecognizer.buttonMask`.

With a deployment target below macOS 27, wrap the 27 APIs in `if #available(macOS 27, *)`. Nothing is lost below it: earlier systems deliver no direct touches, from a touch display or from Sidecar.

## Checklist

- ☑ No control subclass overrides `mouseDown`/`mouseDragged`/`mouseUp`; tracking is observed with control events
- ☑ Every tracking loop is replaced, or paired with a touch-only recognizer (`buttonMask = 0`)
- ☑ Every gesture action handles `.cancelled` and reverts
- ☑ Custom recognizers override every method in each family, plus `reset()` and `location(in:)`
- ☑ Small targets accept touches within an enlarged hit area (24–36 pt per Apple's sources); layout unchanged
- ☑ No essential action is hover-only; hover actions are duplicated in a context menu
- ☑ Context menus come from `menu`/`menu(for:)`; container drags from the data-source/delegate APIs
- ☑ No `currentEvent` reads in action methods
- ☑ Click counts come from `numberOfClicksRequired`; menus target `clickedRow`; menu builders have no side effects
- ☑ No `NSTextView` subclass overrides a mouse method; custom text surfaces use `NSTextSelectionManager` with a deliberate `textSelectionMode`
- ☑ The failure graph has no cycles and no edges into or out of pinch or rotation
- ☑ Custom overlays dismiss on an outside tap as well as an outside click
- ☑ Overlays don't cover controls, or pass hit-testing through for the control's area
- ☑ Exclusivity is a deliberate choice (Info.plist key, `exclusiveGestureBehavior`)
- ☑ Debug defaults (`NSCrashOnStuckGestureTimeout`, `NSGestureRecognizerCrashOnMissingOverrides`) are off in release
- ☑ Tested with touch over Sidecar in every window, sheet, and popover

## Resources

**Tech Talks**: 111456, 111468

**WWDC**: 2026-289

**Docs**: /appkit/handling-appkit-gestures, /appkit/adopting-gesture-recognizers-in-your-app, /technotes/tn3212-adopting-gesture-recognizers-for-sidecar-touch-support, /technotes/tn3216-supporting-touch-input-for-games-on-macos

**Skills**: skills/appkit-modernization.md, axiom-swiftui (skills/gestures.md), axiom-games (skills/game-input.md), axiom-integration (skills/live-activities.md)
