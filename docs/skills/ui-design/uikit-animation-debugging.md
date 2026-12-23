---
name: uikit-animation-debugging
description: Systematic CAAnimation diagnosis — completion handlers, spring physics, durations and gesture conflicts
---

# UIKit Animation Debugging

Systematic CAAnimation diagnosis covering completion handlers, spring physics, timing mismatches, and gesture conflicts.

## When to Use

Use this skill when:
- CAAnimation completion handler never fires
- Spring animation looks wrong on real device (but fine in simulator)
- Animation duration doesn't match specified value
- Animation stutters during pan gesture
- Multiple animations interfere with each other

## Example Prompts

- "My CAAnimation completion handler never fires"
- "Spring animation looks perfect in simulator but bounces wrong on iPhone"
- "Animation duration is 0.3 but actually takes 0.5 seconds"
- "When I pan a gesture and trigger animation, it's janky"

## What This Skill Provides

### Pattern 1: Completion Handler That Never Fires

CABasicAnimation has no completion property — use CATransaction:

```swift
CATransaction.begin()
CATransaction.setCompletionBlock {  // Set it before adding the animation
    print("Animation finished")     // Also fires if the animation is removed early
}
let animation = CABasicAnimation(keyPath: "position")
// ... configure animation
view.layer.add(animation, forKey: "move")
CATransaction.commit()
```

### Pattern 2: Spring Looks Wrong

`CASpringAnimation.damping` is a coefficient (10 by default), not UIKit's 0–1 damping ratio, and a spring doesn't set its own duration:

```swift
let spring = CASpringAnimation(perceptualDuration: 0.5, bounce: 0.2)
spring.duration = spring.settlingDuration  // Otherwise the spring is cut off
```

A spring that looks right in the simulator but stutters on a device is dropping frames. Profile it instead of retuning the spring.

### Pattern 3: Duration Mismatch

`CATransaction.setAnimationDuration` is only a default. It applies to animations that leave `duration` at 0:

```swift
animation.duration = 0.3                 // Wins over the transaction's duration
CATransaction.setAnimationDuration(0.5)  // Used only when duration is 0
```

If the timing is still off, check `layer.speed`, `animation.speed` and an enclosing `CAAnimationGroup`, which clips its children to its own duration.

### Pattern 4: Gesture + Animation Jank

Let the gesture take over from the animation when it begins:

```swift
if let current = view.layer.presentation()?.position {
    view.layer.removeAnimation(forKey: "move")
    view.layer.position = current        // Continue from what's on screen
}
```

### Debugging Tools

```swift
view.layer.animationKeys()           // List active animations
view.layer.presentation()?.position  // Get animated value (not final)
view.layer.speed = 0.1               // Slow down 10x for debugging
```

## Related

- [swiftui-debugging](/skills/ui-design/swiftui-debugging) – SwiftUI animation issues
- [performance-profiling](/skills/debugging/performance-profiling) – Animation performance

## Resources

**Docs**: /quartzcore
