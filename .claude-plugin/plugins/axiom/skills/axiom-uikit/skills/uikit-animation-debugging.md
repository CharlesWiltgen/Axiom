
# UIKit Animation Debugging

## Overview

CAAnimation issues manifest as missing completion handlers, wrong timing, or jank under specific conditions. **Core principle** Look at how the animation is configured before suspecting Core Animation: a duration left unset or clipped, layer timing, a model value that was never updated, or a completion block set too late.

## Red Flags — Suspect CAAnimation Issue

If you see ANY of these, suspect animation logic not device behavior:
- Completion handler fires on simulator but not device
- Animation duration (0.5s) doesn't match visual duration (1.2s)
- Spring animation looks correct on iPhone 15 Pro but janky on older devices
- Gesture + animation together causes stuttering (fine separately)
- `[weak self]` in completion handler and you're not sure why
- ❌ **FORBIDDEN** Hardcoding duration/values to "match what actually happens"
  - This ships device-specific bugs to users on different hardware
  - Do not rationalize this as a "temporary fix" or "good enough"

**Critical distinction** Durations and springs are defined in seconds, so an animation's timing is the same at 60Hz and 120Hz. What a device changes is dropped frames: the Simulator runs on your Mac's hardware and hides them, along with thermal throttling and background pressure. **MANDATORY: Test on real device (oldest supported model) before shipping.**

## Mandatory First Steps

**ALWAYS run these FIRST** (before changing code):

```swift
// 1. Check if completion is firing, and how long the animation ran.
// CAAnimation has NO `completion` property. Completion comes from either
// CATransaction.setCompletionBlock { } (no `finished` flag) or the animation's
// delegate via animationDidStop(_:finished:) (gives `finished`).
// Set the block BEFORE adding: it covers only animations added after it.
let startTime = CACurrentMediaTime()
CATransaction.begin()
CATransaction.setCompletionBlock {
    // runs when the transaction's animations end or are removed
    print("🔥 COMPLETION FIRED after \(CACurrentMediaTime() - startTime)s")
}
layer.add(animation, forKey: "test")
CATransaction.commit()

// If you need the `finished` flag, use the delegate instead:
// animation.delegate = self   // NOTE: CAAnimation RETAINS its delegate
// func animationDidStop(_ anim: CAAnimation, finished: Bool) { ... }

// 2. Check what animations are active, as the layer copied them
if let keys = layer.animationKeys() {
    print("Active animations: \(keys)")
    for key in keys {
        if let anim = layer.animation(forKey: key) {
            print("\(key): duration=\(anim.duration), speed=\(anim.speed), removed=\(anim.isRemovedOnCompletion)")
        }
    }
}

// 3. Check layer state
print("Layer speed: \(layer.speed)")  // != 1.0 means timing is scaled
print("Layer timeOffset: \(layer.timeOffset)")  // != 0 means animation is offset
```

#### What this tells you
- **Completion print appears** → Handler fires, issue is in callback code
- **Completion print missing** → Handler not firing, check that the transaction commits, `repeatCount` is finite and `layer.speed` isn't 0
- **Completion fires at about 0s** → Block was set after the animation was added, or the animation was removed or replaced
- **Elapsed time == declared** → Duration is correct, look at the curve or at dropped frames
- **Elapsed time != declared** → Duration was left at 0, or speed, repeats or a group changed it (Pattern 2)
- **layer.speed != 1.0** → The layer is scaling the timing
- **Active animations list is long** → Multiple animations competing

#### MANDATORY INTERPRETATION

Before changing ANY code, you must identify which ONE diagnostic is the root cause:

1. If completion doesn't fire, or fires at once → Apply Pattern 1
2. If completion fires but elapsed time != declared duration → Apply Pattern 2
3. If completion fires on time but the layer jumps back → Apply Pattern 3
4. If completion fires but visual is janky → **MUST profile with Instruments first**
   - You cannot guess "it's probably frames" - prove it with data
   - The Animation Hitches template records each late frame
   - If you skip Instruments, you're guessing

#### If diagnostics are contradictory or unclear
- STOP. Do NOT proceed to patterns yet
- Add more print statements to narrow the cause
- Ask: "The diagnostics show X and Y but Z doesn't match. What am I missing?"
- Profile with Instruments > Animation Hitches if unsure

## Decision Tree

```
CAAnimation problem?
├─ Completion handler never fires?
│  ├─ Check: setCompletionBlock is called after begin() and BEFORE layer.add()
│  ├─ Check: the transaction commits
│  ├─ Check: repeatCount/repeatDuration is finite and layer.speed isn't 0
│  └─ Check: delegate path — animation.delegate was set BEFORE layer.add() (add copies the animation)
│
├─ Duration mismatch (declared != visual)?
│  ├─ Is layer.speed or animation.speed != 1.0?
│  │  └─ Something scaled animation duration. Find and fix.
│  ├─ Is animation.duration unset (0)?
│  │  └─ It uses CATransaction.animationDuration(), 0.25s by default
│  ├─ Is it inside a CAAnimationGroup?
│  │  └─ The group's duration clips it; set the group's duration too
│  └─ Is it a spring?
│     └─ Set duration = settlingDuration (Pattern 7)
│
├─ Spring looks wrong?
│  ├─ Is damping a ratio like 0.7?
│  │  └─ CASpringAnimation.damping is a coefficient (default 10), not UIKit's 0–1 ratio
│  ├─ Are damping, stiffness and mass confused?
│  │  └─ Check CASpringAnimation parameter meanings, or use init(perceptualDuration:bounce:)
│  └─ Fine on simulator, janky on device?
│     └─ Dropped frames, not spring values. Profile with Instruments > Animation Hitches
│
└─ Gesture + animation jank?
   ├─ Are animations competing (same keyPath, different keys)?
   │  └─ Reuse one key (Pattern 5)
   ├─ Is gesture updating layer while animation runs?
   │  └─ Remove the animation when the gesture begins (Pattern 6)
   └─ Is gesture blocking the main thread?
      └─ Profile with Instruments > Animation Hitches
```

## Common Patterns

### Pattern Selection Rules (MANDATORY)

#### Apply ONE pattern at a time, in this order

1. **Always start with Pattern 1** (Completion Handler Basics)
   - If completion NEVER fires → Pattern 1
   - Verify you're using `CATransaction.setCompletionBlock` (between `begin()`/`commit()`) or `animation.delegate` — there is no `animation.completion`
   - Only proceed to Pattern 2 if completion FIRES but timing is wrong

2. **Then Pattern 2** (duration mismatch)
   - Only if completion fires but elapsed time != declared duration
   - Check logs from Mandatory First Steps, block 1

3. **Then Pattern 3** (model value not updated)
   - Only if animation completes but visual state reverts

4. **Patterns 4-7** Apply based on specific symptom (see Decision Tree)

#### FORBIDDEN
- ❌ Applying multiple patterns at once ("let me try Pattern 2 AND Pattern 4 together")
- ❌ Skipping Pattern 1 because "I already know it's not that"
- ❌ Combining patterns without understanding why each is needed
- ❌ Trying patterns randomly and hoping one works

### Pattern 1: Completion Handler Basics

#### ❌ WRONG (CAAnimation has no `completion` property)
```swift
animation.completion = { finished in  // ❌ Does not compile — no such member
    print("Done")
}
layer.add(animation, forKey: "myAnimation")
```

#### ✅ CORRECT — option A: CATransaction completion block
```swift
CATransaction.begin()
CATransaction.setCompletionBlock { [weak self] in   // no `finished` flag here
    self?.doNextStep()
}
layer.add(animation, forKey: "myAnimation")
CATransaction.commit()
```

#### ✅ CORRECT — option B: animation delegate (gives `finished`)
```swift
animation.delegate = self          // CAAnimation RETAINS its delegate
layer.add(animation, forKey: "myAnimation")

func animationDidStop(_ anim: CAAnimation, finished: Bool) {
    doNextStep()
}
```

**Why** There is no `CAAnimation.completion`. Use `CATransaction.setCompletionBlock` (set after `begin()` and before you add the animation — it fires when every animation added after it ends or is removed, and immediately if none was added) or set `animation.delegate` before adding and implement `animationDidStop(_:finished:)` (the only path that gives you the `finished` flag).

---

### Pattern 2: Duration Left Unset or Set Too Late

#### ❌ WRONG (Duration never reaches the layer)
```swift
let anim = CABasicAnimation(keyPath: "position.x")
anim.toValue = 200
layer.add(anim, forKey: "slide")  // duration is 0, so it runs for the default 0.25s
anim.duration = 0.5  // ❌ Too late: the layer already copied the animation
```

#### ✅ CORRECT (Set duration before adding)
```swift
let anim = CABasicAnimation(keyPath: "position.x")
anim.toValue = 200
anim.duration = 0.5
layer.add(anim, forKey: "slide")
```

**Why** `layer.add(_:forKey:)` copies the animation, and gives it the default duration only if its own is zero or negative: `CATransaction.setAnimationDuration()` if you set one, otherwise 0.25s. An explicit `anim.duration` always wins, so wrapping the animation in a `CATransaction` can't change it. In a `CAAnimationGroup`, the group's duration clips its animations without scaling them.

---

### Pattern 3: Layer Jumps Back After the Animation

#### ❌ WRONG (Animation disappears after completion)
```swift
let anim = CABasicAnimation(keyPath: "opacity")
anim.fromValue = 1.0
anim.toValue = 0.0
anim.duration = 0.5
layer.add(anim, forKey: nil)
// After 0.5s, animation is removed AND layer reverts to original state
```

#### ✅ CORRECT (Set the model value, then animate to it)
```swift
let anim = CABasicAnimation(keyPath: "opacity")
anim.fromValue = layer.opacity
anim.toValue = 0.0
anim.duration = 0.5
layer.opacity = 0.0  // The layer's real value from now on
layer.add(anim, forKey: "opacity")  // Same key as the property replaces the implicit animation
// After 0.5s, the animation is removed and the layer is already at 0
```

**Why** An explicit animation never changes the layer's property, so removing it shows the old value. Apple's Core Animation guide: to make the change permanent, update the layer's property. `isRemovedOnCompletion = false` with `fillMode = .forwards` only hides the mismatch: hit testing, layout and later animations still use the old value, and the layer keeps the animation and its delegate.

---

### Pattern 4: Memory Safety in Completion Blocks and Delegates

#### ❌ Strong self in a CATransaction completion block
```swift
CATransaction.setCompletionBlock {
    self.property = "value"  // ❌ retains self until the animation ends
}
```

#### ✅ Weak self in the completion block
```swift
CATransaction.setCompletionBlock { [weak self] in
    guard let self else { return }
    self.property = "value"
}
```

#### The delegate path has a DIFFERENT trap — CAAnimation retains its delegate
```swift
animation.delegate = self   // ❌ if self → view → layer → animation, that's a cycle
```
You can't make a delegate `weak` the way you weaken a closure capture. Options:
- Accept it: the animation releases its delegate when it finishes/is removed, so a short, self-removing animation breaks the cycle on its own.
- Use a small dedicated delegate object that holds a `weak` back-reference, not `self`.

#### Why this matters
- A `setCompletionBlock` closure is retained by the transaction until its animations end — `[weak self]` keeps a deallocating object from being kept alive (and from running stale work).
- The delegate is retained by the animation itself; the cycle lasts only as long as the animation is attached to the layer.

#### Default: `[weak self]` in completion blocks; for delegates, ensure the animation is removed on completion (the default `isRemovedOnCompletion = true`).

---

### Pattern 5: Multiple Animations (Same keyPath)

#### ❌ WRONG (Animations conflict)
```swift
// Add animation 1
let anim1 = CABasicAnimation(keyPath: "position.x")
anim1.toValue = 100
anim1.duration = 1.0
layer.add(anim1, forKey: "slide_1")

// Later, add animation 2
let anim2 = CABasicAnimation(keyPath: "position.x")
anim2.toValue = 200
anim2.duration = 0.3
layer.add(anim2, forKey: "slide_2")  // ❌ Different key: both animate position.x
```

#### ✅ CORRECT (One key per property, starting from what's on screen)
```swift
let anim2 = CABasicAnimation(keyPath: "position.x")
anim2.fromValue = (layer.presentation() ?? layer).position.x
anim2.toValue = 200
anim2.duration = 0.3
layer.position.x = 200
layer.add(anim2, forKey: "slide")  // Same key: replaces the running "slide"
```

**Why** A layer holds one animation per key, so reusing the key replaces the running animation; removing it first adds nothing. Animations with different keys on the same keyPath run together, and the last one added covers the others until it ends. Starting from `presentation()` avoids a jump when you replace an animation midway.

---

### Pattern 6: Gesture Interrupts a Running Animation

#### ❌ WRONG (Gesture moves the layer while an animation covers it)
```swift
func handlePan(_ gesture: UIPanGestureRecognizer) {
    let translation = gesture.translation(in: view)
    box.layer.position.x += translation.x  // ❌ Hidden until the running "slide" animation ends
    gesture.setTranslation(.zero, in: view)
}
```

#### ✅ CORRECT (Gesture takes over from the animation)
```swift
func handlePan(_ gesture: UIPanGestureRecognizer) {
    if gesture.state == .began, let current = box.layer.presentation()?.position {
        box.layer.position = current  // Stop where the user sees it
        box.layer.removeAnimation(forKey: "slide")
    }
    let translation = gesture.translation(in: view)
    box.layer.position.x += translation.x
    gesture.setTranslation(.zero, in: view)
}
```

**Why** While a `CABasicAnimation` runs, the screen shows its values, not the layer's property, so the gesture's updates are invisible and then the layer jumps. For an animation you can pause, scrub and reverse, use `UIViewPropertyAnimator`. A `CADisplayLink` is for values you compute yourself every frame. It keeps its target alive until you call `invalidate()`.

---

### Pattern 7: Spring Parameters

#### ❌ WRONG (UIKit's damping ratio used as a coefficient)
```swift
let springAnim = CASpringAnimation(keyPath: "position.x")
springAnim.toValue = 200
springAnim.damping = 0.7  // ❌ A coefficient (default 10), not a 0–1 ratio: oscillates for a long time
springAnim.stiffness = 100
layer.add(springAnim, forKey: "slide")  // ❌ No duration: cut off after 0.25s
```

#### ✅ CORRECT (Perceptual parameters, full settling time)
```swift
let springAnim = CASpringAnimation(perceptualDuration: 0.5, bounce: 0.2)
springAnim.keyPath = "position.x"
springAnim.fromValue = layer.position.x
springAnim.toValue = 200
springAnim.duration = springAnim.settlingDuration
layer.position.x = 200
layer.add(springAnim, forKey: "slide")
```

**Why** Spring motion is computed over time, not per frame, so the same values settle in the same time at 60Hz and 120Hz; don't vary them by device. A spring that is smooth on one device and janky on another is dropping frames, so profile it. `settlingDuration` is the time the spring needs to come to rest; a shorter `duration` cuts it off.

---

## Quick Reference Table

| Issue | Check | Fix |
|-------|-------|-----|
| Completion never fires | Using a real completion mechanism? | `CATransaction.setCompletionBlock` (after begin, before `layer.add`) or `animation.delegate` — there is no `animation.completion` |
| Duration mismatch | Duration set before `layer.add`? Speed 1? In a group? | Set `anim.duration` (and the group's) before adding |
| Jank on older devices | Dropped frames? | Profile with Instruments > Animation Hitches |
| Layer jumps back | Model value updated? | Set the layer's property to the final value |
| Gesture + animation jank | Animation still running? | Remove it when the gesture begins |
| Multiple animations conflict | Same keyPath under different keys? | Reuse one key per property |
| Spring cut off or endless | `duration` = `settlingDuration`? Damping a ratio? | `init(perceptualDuration:bounce:)` + `settlingDuration` |
| Weak self in handler | Completion captured correctly? | Always use `[weak self]` in completion |

## When You're Stuck After 30 Minutes

If you've spent >30 minutes and the animation is still broken:

#### STOP. You either
1. Skipped a mandatory step
2. Misinterpreted diagnostic output
3. Applied wrong pattern for your symptom
4. Have dropped frames, which need Instruments profiling

#### MANDATORY checklist before claiming "skill didn't work"

- [ ] I ran ALL 3 diagnostic blocks from Mandatory First Steps
- [ ] I pasted the EXACT output of diagnostics (logs, print statements)
- [ ] I identified ONE root cause from "What this tells you"
- [ ] I applied the FIRST matching pattern from the Decision Tree
- [ ] I tested the pattern on a REAL device, not just simulator
- [ ] I verified the pattern with print statements/logs showing the fix worked

#### If ALL boxes are checked and still broken
- You MUST profile with Instruments > Animation Hitches
- Hardcoding, asyncAfter, or "shipping and hoping" are FORBIDDEN
- Ask for guidance before adding any workarounds

## Common Mistakes

❌ **Reaching for a nonexistent `animation.completion` property**
- `CAAnimation` has no `completion` — `anim.completion = {}` doesn't compile
- Fix: `CATransaction.setCompletionBlock { }` (between `begin()`/`commit()`) or `animation.delegate` + `animationDidStop(_:finished:)`

❌ **Assuming smooth in the Simulator = smooth on a device**
- The Simulator uses your Mac's hardware, so dropped frames don't show
- Fix: Test on real device, and profile there

❌ **Hardcoding device-specific values**
- Durations and springs run in seconds on every device; a different value per model hides dropped frames instead of fixing them
- Fix: Keep one set of values and profile the slow device

❌ **Expecting CATransaction.setAnimationDuration() to change an explicit duration**
- It is only the default for animations whose own duration is 0
- Fix: Set duration on the animation, before adding it

❌ **Strong self in a completion block / self as a retained delegate**
- `CATransaction.setCompletionBlock` retains its closure until the animation ends; `CAAnimation` retains its `delegate`
- Fix: `[weak self]` in the completion block; for the delegate path, rely on the animation being removed on completion (or use a small weak-back-ref delegate object)

❌ **Giving every animation of a property its own key**
- The same *key* replaces the previous animation; the same keyPath under a new key doesn't, so both run
- Fix: Reuse one key per property

❌ **Ignoring layer.speed and layer.timeOffset**
- These scale and shift animation timing invisibly
- Fix: Check these values if timing is wrong

---

**Framework**: Core Animation (QuartzCore)
