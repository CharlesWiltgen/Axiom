
# SwiftUI Gestures

Comprehensive guide to SwiftUI gesture recognition with composition patterns, state management, and accessibility integration.

## When to Use This Skill

- Implementing tap, drag, long press, magnification, or rotation gestures
- Composing multiple gestures (simultaneously, sequenced, exclusively)
- Managing gesture state with GestureState
- Creating custom gesture recognizers
- Debugging gesture conflicts or unresponsive gestures
- Making gestures accessible with VoiceOver
- Cross-platform gesture handling (iOS, macOS, visionOS)

## Example Prompts

These are real questions developers ask that this skill is designed to answer:

#### 1. "My drag gesture isn't working - the view doesn't move when I drag it. How do I debug this?"
→ The skill covers DragGesture state management patterns and shows how to properly update view offset with @GestureState

#### 2. "I have both a tap gesture and a drag gesture on the same view. The tap works but the drag doesn't. How do I fix this?"
→ The skill demonstrates gesture composition with .simultaneously, .sequenced, and .exclusively to resolve gesture conflicts

#### 3. "I want users to long press before they can drag an item. How do I chain gestures together?"
→ The skill shows the .sequenced pattern for combining LongPressGesture with DragGesture in the correct order

#### 4. "My gesture state isn't resetting when the gesture ends. The view stays in the wrong position."
→ The skill covers @GestureState automatic reset behavior and the updating parameter for proper state management

#### 5. "VoiceOver users can't access features that require gestures. How do I make gestures accessible?"
→ The skill demonstrates .accessibilityAction patterns and providing alternative interactions for VoiceOver users

---

## Choosing the Right Gesture (Decision Tree)

```
What interaction do you need?

├─ Single tap/click?
│  └─ Use Button (preferred) or TapGesture
│
├─ Drag/pan movement?
│  └─ Use DragGesture
│
├─ Hold before action?
│  └─ Use LongPressGesture
│
├─ Pinch to zoom?
│  └─ Use MagnifyGesture
│
├─ Two-finger rotation?
│  └─ Use RotateGesture
│
├─ Multiple gestures together?
│  ├─ Both at same time? → .simultaneously
│  ├─ One after another? → .sequenced
│  └─ One OR the other? → .exclusively
│
└─ Complex custom behavior?
   └─ Create custom Gesture conforming to Gesture protocol
```

---

## Pattern 1: Basic Gesture Recognition

### TapGesture

#### ❌ WRONG (Custom tap on non-semantic view)
```swift
Text("Submit")
  .onTapGesture {
    submitForm()
  }
```

**Problems**:
- Not announced as button to VoiceOver
- No visual press feedback
- Doesn't respect accessibility settings

#### ✅ CORRECT (Use Button for tap actions)
```swift
Button("Submit") {
  submitForm()
}
.buttonStyle(.bordered)
```

**When to use TapGesture**: Only when you need tap *data* (location, count) or non-standard tap behavior:

```swift
Image("map")
  .onTapGesture(count: 2) { // Double-tap for details
    showDetails()
  }
  .onTapGesture { location in // Single tap to pin
    addPin(at: location)
  }
```

---

### DragGesture

#### ❌ WRONG (Direct state mutation in gesture)
```swift
@State private var offset = CGSize.zero

var body: some View {
  Circle()
    .offset(offset)
    .gesture(
      DragGesture()
        .onChanged { value in
          offset = value.translation // ❌ Overwrites the last drag's position
        }
    )
}
```

**Problems**:
- `translation` starts at zero for each drag, so the second drag jumps the view back to its original position
- If the system cancels the drag, `.onEnded` never runs, so the view stays wherever the drag stopped

The number of view updates isn't the problem: `@GestureState` updates on every drag event too.

#### ✅ CORRECT (Use GestureState for temporary state)
```swift
@GestureState private var dragOffset = CGSize.zero
@State private var position = CGSize.zero

var body: some View {
  Circle()
    .offset(x: position.width + dragOffset.width,
            y: position.height + dragOffset.height)
    .gesture(
      DragGesture()
        .updating($dragOffset) { value, state, _ in
          state = value.translation // Temporary during drag
        }
        .onEnded { value in
          position.width += value.translation.width // Commit final
          position.height += value.translation.height
        }
    )
}
```

**Why**: GestureState automatically resets to its initial value when the gesture ends or is cancelled, preventing state corruption.

**Right-to-left layouts**: `.offset` mirrors its x value in right-to-left layouts, but `DragGesture` values (`translation`, `location`) aren't mirrored, so a raw translation moves the view away from the finger. If the app supports a right-to-left language, negate the width where you apply it, as the Draggable Card in Pattern 3 does. The shorter drag examples in this file leave that out.

---

### LongPressGesture

```swift
@GestureState private var isDetectingLongPress = false
@State private var completedLongPress = false

var body: some View {
  Text("Press and hold")
    .foregroundStyle(isDetectingLongPress ? .red : .blue)
    .gesture(
      LongPressGesture(minimumDuration: 1.0)
        .updating($isDetectingLongPress) { currentState, gestureState, _ in
          gestureState = currentState // Visual feedback during press
        }
        .onEnded { _ in
          completedLongPress = true // Action after hold
        }
    )
}
```

**Key parameters**:
- `minimumDuration`: How long to hold (default 0.5 seconds)
- `maximumDistance`: How far finger can move before cancelling (default 10 points)

---

### MagnifyGesture

`MagnifyGesture` (unavailable on watchOS/tvOS) replaces the soft-deprecated `MagnificationGesture`. Its `Value` is a struct — read `.magnification` rather than treating the value as a bare `CGFloat`.

```swift
@GestureState private var magnificationAmount = 1.0
@State private var currentZoom = 1.0

var body: some View {
  Image("photo")
    .scaleEffect(currentZoom * magnificationAmount)
    .gesture(
      MagnifyGesture()
        .updating($magnificationAmount) { value, state, _ in
          state = value.magnification
        }
        .onEnded { value in
          currentZoom *= value.magnification
        }
    )
}
```

**Platform notes**:
- iOS: Pinch gesture with two fingers
- macOS: Trackpad pinch
- visionOS: Pinch gesture in 3D space

---

### RotateGesture

`RotateGesture` (unavailable on watchOS/tvOS) replaces the soft-deprecated `RotationGesture`. Its `Value` is a struct — read `.rotation` (an `Angle`) rather than treating the value as a bare `Angle`. The init is `RotateGesture(minimumAngleDelta: Angle = .degrees(1))`.

```swift
@GestureState private var rotationAngle = Angle.zero
@State private var currentRotation = Angle.zero

var body: some View {
  Rectangle()
    .fill(.blue)
    .frame(width: 200, height: 200)
    .rotationEffect(currentRotation + rotationAngle)
    .gesture(
      RotateGesture()
        .updating($rotationAngle) { value, state, _ in
          state = value.rotation
        }
        .onEnded { value in
          currentRotation += value.rotation
        }
    )
}
```

---

## Pattern 2: Gesture Composition

### Simultaneous Gestures

#### Use when: Two gestures should work *at the same time*

```swift
@GestureState private var dragOffset = CGSize.zero
@GestureState private var magnificationAmount = 1.0

var body: some View {
  Image("photo")
    .offset(dragOffset)
    .scaleEffect(magnificationAmount)
    .gesture(
      DragGesture()
        .updating($dragOffset) { value, state, _ in
          state = value.translation
        }
        .simultaneously(with:
          MagnifyGesture()
            .updating($magnificationAmount) { value, state, _ in
              state = value.magnification
            }
        )
    )
}
```

**Use case**: Photo viewer where you can drag AND pinch-zoom at the same time.

---

### Sequenced Gestures

#### Use when: One gesture must *complete* before the next starts

```swift
// GestureState, not State: lifting after the press without dragging never runs the drag's onEnded
@GestureState private var isDragReady = false
@GestureState private var dragOffset = CGSize.zero

var body: some View {
  Circle()
    .scaleEffect(isDragReady ? 1.1 : 1)
    .offset(dragOffset)
    .gesture(
      LongPressGesture(minimumDuration: 0.5)
        .sequenced(before: DragGesture())
        .updating($isDragReady) { value, state, _ in
          if case .second(true, _) = value { state = true } // Long press completed
        }
        .updating($dragOffset) { value, state, _ in
          if case .second(true, let drag?) = value { state = drag.translation }
        }
    )
}
```

**Use case**: iOS Home Screen — long press to enter edit mode, *then* drag to reorder.

---

### Exclusive Gestures

#### Use when: Only *one* gesture should win, not both

```swift
var body: some View {
  Rectangle()
    .gesture(
      TapGesture(count: 2) // Double-tap
        .onEnded { _ in
          zoom()
        }
        .exclusively(before:
          TapGesture(count: 1) // Single tap
            .onEnded { _ in
              select()
            }
        )
    )
}
```

**Why**: `.exclusively` puts the double tap first. In the reverse order the single tap always wins and the double tap never fires. Stacked `.onTapGesture(count: 2)` and `.onTapGesture` also fire only one handler; a double tap triggers *both* when you combine them with `.simultaneously(with:)` or `.simultaneousGesture()`.

**How it works**: SwiftUI waits to see if second tap comes. If yes → double tap wins. If no → single tap wins.

---

## Pattern 3: GestureState vs State

### When to Use Each

| Use Case | State Type | Why |
|----------|-----------|-----|
| Temporary feedback during gesture | `@GestureState` | Auto-resets when gesture ends |
| Final committed value | `@State` | Persists after gesture |
| Animation during gesture | `@GestureState` | Smooth transitions |
| Data persistence | `@State` | Survives view updates |

### Full Example: Draggable Card

```swift
struct DraggableCard: View {
  @Environment(\.layoutDirection) private var layoutDirection
  @GestureState private var dragOffset = CGSize.zero // Temporary
  @State private var position = CGSize.zero          // Permanent

  var body: some View {
    let x = position.width + dragOffset.width

    RoundedRectangle(cornerRadius: 12)
      .fill(.blue)
      .frame(width: 300, height: 200)
      .offset(
        x: layoutDirection == .rightToLeft ? -x : x, // .offset mirrors x; translation doesn't
        y: position.height + dragOffset.height
      )
      .gesture(
        DragGesture()
          .updating($dragOffset) { value, state, transaction in
            state = value.translation

            // Enable animation for smooth feedback
            transaction.animation = .interactiveSpring()
          }
          .onEnded { value in
            // Commit final position with animation
            withAnimation(.spring()) {
              position.width += value.translation.width
              position.height += value.translation.height
            }
          }
      )
  }
}
```

**Key insight**: the third parameter of the `updating(_:body:)` closure, `transaction`, lets you customize animation during the gesture.

---

## Pattern 4: Custom Gestures

### When to Create Custom Gestures

- Need gesture behavior not provided by built-in gestures
- Want to encapsulate complex gesture logic
- Reusing gesture across multiple views

### Example: Swipe Gesture with Direction

```swift
struct SwipeGesture: Gesture {
  enum Direction {
    case left, right, up, down
  }

  let minimumDistance: CGFloat
  let coordinateSpace: CoordinateSpace

  init(minimumDistance: CGFloat = 50, coordinateSpace: CoordinateSpace = .local) {
    self.minimumDistance = minimumDistance
    self.coordinateSpace = coordinateSpace
  }

  // Value is the direction
  typealias Value = Direction

  // Body builds on DragGesture — return the opaque gesture type
  var body: some Gesture<Direction> {
    DragGesture(minimumDistance: minimumDistance, coordinateSpace: coordinateSpace)
      .map { value in
        let horizontal = value.translation.width
        let vertical = value.translation.height

        if abs(horizontal) > abs(vertical) {
          return horizontal < 0 ? .left : .right
        } else {
          return vertical < 0 ? .up : .down
        }
      }
  }
}

// Usage
Text("Swipe me")
  .gesture(
    SwipeGesture()
      .onEnded { direction in
        switch direction {
        case .left: deleteItem()
        case .right: archiveItem()
        default: break
        }
      }
  )
```

---

## Pattern 5: Gesture Velocity and Prediction

### Accessing Velocity

```swift
@State private var velocity: CGSize = .zero

var body: some View {
  Circle()
    .gesture(
      DragGesture()
        .onEnded { value in
          // value.velocity gives velocity as CGSize (derived from predictedEndLocation)
          velocity = value.velocity

          // Animate with momentum
          withAnimation(.interpolatingSpring(stiffness: 100, damping: 15)) {
            applyMomentum(velocity: velocity)
          }
        }
    )
}
```

### Predicted End Location

```swift
DragGesture()
  .onChanged { value in
    // Where gesture will likely end based on velocity
    let predicted = value.predictedEndLocation

    // Show preview of where item will land
    showPreview(at: predicted)
  }
```

**Use case**: Springy physics, momentum scrolling, throw animations.

---

## Pattern 6: Accessibility Integration

### Making Custom Gestures Accessible

#### ❌ WRONG (Gesture-only, no VoiceOver support)
```swift
Image("slider")
  .gesture(
    DragGesture()
      .onChanged { value in
        updateVolume(value.translation.width)
      }
  )
```

**Problem**: VoiceOver users can't adjust the slider.

#### ✅ CORRECT (Add accessibility actions)
```swift
@State private var volume: Double = 50

var body: some View {
  Image("slider")
    .gesture(
      DragGesture()
        .onChanged { value in
          volume = calculateVolume(from: value.translation.width)
        }
    )
    .accessibilityElement()
    .accessibilityLabel("Volume")
    .accessibilityValue("\(Int(volume))%")
    .accessibilityAdjustableAction { direction in
      switch direction {
      case .increment:
        volume = min(100, volume + 5)
      case .decrement:
        volume = max(0, volume - 5)
      @unknown default:
        break
      }
    }
}
```

**Why**: VoiceOver users can now swipe up/down to adjust volume without seeing or using the gesture.

### Keyboard Alternatives (macOS)

```swift
Rectangle()
  .gesture(
    DragGesture()
      .onEnded { value in
        move(by: value.translation) // Total for the whole drag, so apply it once
      }
  )
  .focusable() // onKeyPress fires only while the view has focus
  .onKeyPress(.upArrow) {
    move(by: CGSize(width: 0, height: -10))
    return .handled
  }
  .onKeyPress(.downArrow) {
    move(by: CGSize(width: 0, height: 10))
    return .handled
  }
  .onKeyPress(.leftArrow) {
    move(by: CGSize(width: -10, height: 0))
    return .handled
  }
  .onKeyPress(.rightArrow) {
    move(by: CGSize(width: 10, height: 0))
    return .handled
  }
```

---

## Pattern 7: Cross-Platform Gestures

### iOS vs macOS vs visionOS

| Gesture | iOS | macOS | visionOS |
|---------|-----|-------|----------|
| TapGesture | Tap with finger | Click with mouse/trackpad | Look + pinch |
| DragGesture | Drag with finger | Click and drag | Pinch and move |
| LongPressGesture | Long press | Click and hold | Long pinch |
| MagnifyGesture | Two-finger pinch | Trackpad pinch | Pinch with both hands |
| RotateGesture | Two-finger rotate | Trackpad rotate | Rotate with both hands |

### Platform-Specific Gestures

```swift
#if os(iOS)
private let minimumDragDistance: CGFloat = 10  // Smaller threshold for touch
#elseif os(macOS)
private let minimumDragDistance: CGFloat = 1   // Precise mouse control
#else
private let minimumDragDistance: CGFloat = 20  // Larger for spatial gestures
#endif

var body: some View {
  Image("photo")
    .gesture(
      DragGesture(minimumDistance: minimumDragDistance)
        .onChanged { value in
          updatePosition(value.translation)
        }
    )
}
```

`#if` is a compilation directive, not an expression — it cannot stand in argument position inside a modifier chain. Vary the value, not the gesture.

### Filtering by Input Kind `OS27`

Gestures respond to every input by default — finger, trackpad, Pencil, pointer — and on a touch-display Mac or over Sidecar the same gesture code just works. Filter only for a real need, such as one finger drawing while the pointer selects:

```swift
@available(anyAppleOS 27, *)
@available(tvOS, unavailable)
struct PipingCanvas: View {
    var body: some View {
        Canvas { _, _ in }
            .gesture(
                DragGesture(minimumDistance: 0, inputKinds: [.directTouch, .pencil])
                    .onChanged { value in pipe(at: value.location) }
            )
            .onTapGesture(inputKinds: .pointer) { location in select(at: location) }
    }

    func pipe(at point: CGPoint) {}
    func select(at point: CGPoint) {}
}
```

`GestureInputKinds`: `.directTouch`, `.indirectTouch`, `.pencil`, `.pointer`, `.all` (the default). The parameter exists on `TapGesture`, `SpatialTapGesture`, `DragGesture`, `LongPressGesture`, `MagnifyGesture`, `RotateGesture`, `onTapGesture` (the location-passing form), and `onLongPressGesture`. On tvOS only `TapGesture` and `onTapGesture` take it; the magnify and rotate variants are not on watchOS. A gesture that only works by touch also needs a pointer path, typically a menu item.

Mac touch design and the AppKit side: axiom-macos (skills/touch.md). That file also covers `directTouchSystemGesturesDisabled(_:)` (macOS 27.3 and Mac Catalyst 27.3 only; needs the Xcode 27.3 SDK), which keeps three-finger system gestures from taking over a critical interaction.

---

## Pattern 8: Pointer and Hover

A pointer now reaches every app: iPad trackpads and mice, Mac windows (Catalyst, iOS-on-Mac), and iPhone Mirroring — even a phone-only app gets hovered. Touch-only interaction models leave pointer users without affordances.

### Hover Reactions

```swift
Button("Delete") { remove() }
    .onHover { hovering in
        isHighlighted = hovering
    }

Canvas { context, size in draw(context) }
    .onContinuousHover { phase in           // location while the pointer moves
        switch phase {
        case .active(let point): cursorPoint = point
        case .ended: cursorPoint = nil
        }
    }
```

`onHover` fires on entry/exit; `onContinuousHover` streams the location (`HoverPhase.active(CGPoint)` / `.ended`). Neither fires for touch — treat hover as an enhancement, never the only path to a capability.

### System Hover Effects

```swift
Image(systemName: "trash")
    .hoverEffect(.highlight)    // .automatic, .highlight, .lift
```

`hoverEffect` applies the system's iPad pointer treatment (shape morphing/lift) with no manual state. Prefer it over hand-rolled `onHover` styling for standard controls — it matches what users see everywhere else.

`pointerStyle` (custom cursor shapes) is macOS and visionOS only — gate it with `#if os(macOS) || os(visionOS)`; there is no iOS, tvOS, or watchOS equivalent.

### Keyboard Affordances That Pair With Pointer

- `.keyboardShortcut(.defaultAction)` (Return) and `.keyboardShortcut(.cancelAction)` (Escape) on a presentation's primary/cancel buttons make sheets and dialogs keyboard-complete — pointer users are usually keyboard users.
- `onModifierKeysChanged(mask:initial:_:)` observes ⌘/⇧/⌥ state — the hook for modifier-extended selection and drag variants on Mac. It is unavailable on iOS, so modifier handling on iPad goes through the UIKit path below.
- UIKit-side pointer and hardware-keyboard APIs (`UIPointerInteraction`, `UIKeyCommand`) live in axiom-uikit (skills/uikit-modernization.md); mouse/keyboard as *game* input (`GCMouse`, `GCKeyboard`) lives in axiom-games (skills/game-input.md).

---

## Common Pitfalls

### Pitfall 1: Forgetting to Reset GestureState

#### ❌ WRONG
```swift
@State private var offset = CGSize.zero // Should be GestureState

var body: some View {
  Circle()
    .offset(offset)
    .gesture(
      DragGesture()
        .onChanged { value in
          offset = value.translation
        }
    )
}
```

**Problem**: When drag ends, offset stays at last value instead of resetting.

**Fix**: Use `@GestureState` for temporary state, or manually reset in `.onEnded`.

---

### Pitfall 2: Gesture Conflicts with ScrollView

#### ❌ WRONG (Drag gesture blocks scrolling)
```swift
ScrollView {
  ForEach(items) { item in
    ItemView(item)
      .gesture(
        DragGesture()
          .onChanged { _ in
            // Prevents scroll!
          }
      )
  }
}
```

**Fix**: Attach the drag to the `ScrollView` with `.simultaneousGesture()`. On a row, `.simultaneousGesture()` and `.highPriorityGesture()` block scrolling just as `.gesture()` does (measured on iOS 26.5 and 27.3, in `ScrollView` and `List`):

```swift
ScrollView {
  ForEach(items) { item in
    ItemView(item)
  }
}
.simultaneousGesture( // On the ScrollView, not the row: scroll and drag both run
  DragGesture()
    .onChanged { value in
      // Only trigger if horizontal swipe
      if abs(value.translation.width) > abs(value.translation.height) {
        handleSwipe(value)
      }
    }
)
```

To swipe one row, see "Gesture Breaking ScrollView" under Troubleshooting.

---

### Pitfall 3: Using .gesture() Instead of Button

#### ❌ WRONG (Reimplementing button)
```swift
Text("Submit")
  .padding()
  .background(.blue)
  .foregroundStyle(.white)
  .clipShape(RoundedRectangle(cornerRadius: 8))
  .onTapGesture {
    submit()
  }
```

**Problems**:
- No press animation
- No accessibility traits
- Doesn't respect system button styling
- More code

#### ✅ CORRECT
```swift
Button("Submit") {
  submit()
}
.buttonStyle(.borderedProminent)
```

**When TapGesture is OK**: When you need tap *location* or multiple tap counts:
```swift
Canvas { context, size in
  // Draw canvas
}
.onTapGesture { location in
  addShape(at: location) // Need location data
}
```

---

### Pitfall 4: Not Handling Gesture Cancellation

#### ❌ WRONG (Assumes gesture always completes)
```swift
DragGesture()
  .onChanged { value in
    showPreview(at: value.location)
  }
  .onEnded { value in
    hidePreview()
    commitChange(at: value.location)
  }
```

**Problem**: `.onEnded` runs only when the gesture ends successfully. If the system cancels the drag, or another gesture such as scrolling takes over, the preview stays visible.

#### ✅ CORRECT (GestureState auto-resets)
```swift
@GestureState private var isDragging = false

var body: some View {
  content
    .gesture(
      DragGesture()
        .updating($isDragging) { _, state, _ in
          state = true
        }
        .onChanged { value in
          if isDragging {
            showPreview(at: value.location)
          }
        }
        .onEnded { value in
          commitChange(at: value.location)
        }
    )
    .onChange(of: isDragging) { _, newValue in
      if !newValue {
        hidePreview() // Cleanup when cancelled
      }
    }
}
```

---

### Pitfall 5: Forgetting coordinateSpace

#### ❌ WRONG (Location relative to view, not screen)
```swift
DragGesture()
  .onChanged { value in
    // value.location is relative to the gesture's view
    addAnnotation(at: value.location)
  }
```

**Problem**: If view is offset/scrolled, coordinates are wrong.

#### ✅ CORRECT (Specify coordinate space)
```swift
DragGesture(coordinateSpace: .named("container"))
  .onChanged { value in
    addAnnotation(at: value.location) // Relative to "container"
  }

// In parent:
ScrollView {
  content
}
.coordinateSpace(.named("container"))
```

**Options**:
- `.local` — Relative to gesture's view (default)
- `.global` — Relative to the root of the view hierarchy, not the screen (they differ in a resized window)
- `.named("name")` — Relative to named coordinate space

---

## Performance Considerations

### Minimize Work in .onChanged

#### ❌ SLOW
```swift
DragGesture()
  .onChanged { value in
    // Called 60-120 times per second!
    let position = complexCalculation(value.translation)
    updateDatabase(position) // ❌ I/O in gesture
    reloadAllViews() // ❌ Heavy work
  }
```

#### ✅ FAST
```swift
@GestureState private var dragOffset = CGSize.zero

var body: some View {
  content
    .offset(dragOffset) // Cheap - just layout
    .gesture(
      DragGesture()
        .updating($dragOffset) { value, state, _ in
          state = value.translation // Minimal work
        }
        .onEnded { value in
          // Heavy work once, not 120 times/second
          let finalPosition = complexCalculation(value.translation)
          updateDatabase(finalPosition)
        }
    )
}
```

### Use Transaction for Smooth Animations

```swift
DragGesture()
  .updating($dragOffset) { value, state, transaction in
    state = value.translation

    // Disable implicit animations during drag
    transaction.animation = nil
  }
  .onEnded { value in
    // Enable spring animation for final position
    withAnimation(.spring(response: 0.3, dampingFraction: 0.6)) {
      commitPosition(value.translation)
    }
  }
```

**Why**: Animations during gesture can feel sluggish. Disable during drag, enable for final snap.

---

## Troubleshooting

### Gesture Not Recognizing

**Check**:
1. Is the touch landing on empty space? (`Color.clear`, clear fills, a frame larger than its content, and gaps between views aren't hit-tested)
2. Is another gesture taking priority? (Use `.highPriorityGesture()` or `.simultaneousGesture()`)
3. Is the tap area the shape you expect? (Use `.contentShape()` to define it)
4. Is gesture too restrictive? (Check `minimumDistance`, `minimumDuration`)

```swift
// Fix unresponsive gesture
Text("Tap me")
  .frame(width: 100, height: 100)
  .contentShape(Rectangle()) // Define full tap area
  .onTapGesture {
    handleTap()
  }
```

### Gesture Conflicts with Navigation

```swift
NavigationLink {
  DetailView()
} label: {
  ItemRow(item)
    .simultaneousGesture( // Don't block navigation
      LongPressGesture()
        .onEnded { _ in
          showContextMenu()
        }
    )
}
```

### Gesture Breaking ScrollView

A `DragGesture` on a row blocks scrolling even when its handler ignores vertical movement. Raising `minimumDistance` isn't a fix: fast flicks are still blocked.

**For row actions such as delete**, use `.swipeActions` in a `List`, or in a `ScrollView` with `.swipeActionsContainer()` `OS27` (`skills/containers-ref.md`).

**For a custom row swipe**, use a pan recognizer that refuses vertical drags:
```swift
struct HorizontalPan: UIGestureRecognizerRepresentable {
  let onEnded: (CGFloat) -> Void

  final class Coordinator: NSObject, UIGestureRecognizerDelegate {
    func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
      guard let pan = recognizer as? UIPanGestureRecognizer else { return true }
      let velocity = pan.velocity(in: pan.view)
      return abs(velocity.x) > abs(velocity.y) // Vertical pans stay with the ScrollView
    }
  }

  func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

  func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
    let pan = UIPanGestureRecognizer()
    pan.delegate = context.coordinator
    return pan
  }

  func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
    if pan.state == .ended { onEnded(pan.translation(in: pan.view).x) }
  }
}

ScrollView {
  ForEach(items) { item in
    ItemView(item)
      .gesture(HorizontalPan { width in
        if width < -80 { deleteItem(item) } // Ignore short swipes
      })
      .accessibilityAction(named: "Delete") { deleteItem(item) }
  }
}
```

---

## Testing Gestures

### UI Testing with Gestures

```swift
@MainActor
func testDragGesture() throws {
  let app = XCUIApplication()
  app.launch()

  let element = app.otherElements["draggable"]

  // Get start and end coordinates
  let start = element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
  let finish = element.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5))

  // Perform drag
  start.press(forDuration: 0.1, thenDragTo: finish)

  // Verify result
  XCTAssertTrue(app.staticTexts["Dragged"].exists)
}
```

### Manual Testing Checklist

- [ ] Gesture works on first interaction (no "warmup" needed)
- [ ] State resets when the gesture is cancelled (another gesture or the system takes over mid-drag)
- [ ] Multiple rapid gestures work correctly
- [ ] Gesture works with VoiceOver enabled
- [ ] Gesture works on all target platforms (iOS/macOS/visionOS)
- [ ] Gesture doesn't block scrolling or navigation
- [ ] Gesture provides visual feedback during interaction
- [ ] Gesture respects accessibility settings (Reduce Motion)

---

## Resources

**WWDC**: 2021-10018

**Docs**: /swiftui/composing-swiftui-gestures, /swiftui/gesturestate, /swiftui/gesture, /swiftui/view/onhover(perform:), /swiftui/view/hovereffect(_:), /swiftui/hoverphase

**Skills**: axiom-accessibility, skills/swiftui-performance.md, axiom-testing, axiom-uikit (skills/uikit-modernization.md), axiom-games (skills/game-input.md)

---

**Remember**: Prefer built-in controls (Button, Slider) over custom gestures whenever possible. Gestures should enhance interaction, not replace standard controls.
