
# Auto Layout Debugging

## When to Use This Skill

Use when:
- Seeing "Unable to simultaneously satisfy constraints" errors in console
- Views positioned incorrectly or not appearing
- Constraint warnings during app launch or navigation
- Ambiguous layout errors
- Views appearing at unexpected sizes
- Debug View Hierarchy shows misaligned views
- Storyboard/XIB constraints behaving differently at runtime

## Overview

**Core Principle**: Auto Layout constraint errors follow predictable patterns. Identify the conflict with the console message, a symbolic breakpoint and the view debugger before you change any constraint.

---

## Quick Decision Tree

```
Constraint error in console?
├─ Can't identify which views?
│  └─ Use Symbolic Breakpoint + Memory Address Identification
├─ Constraint conflicts shown?
│  └─ Use Constraint Priority Resolution
├─ Ambiguous layout (multiple solutions)?
│  └─ Use _autolayoutTrace to find missing constraints
└─ Views positioned incorrectly but no errors?
   └─ Use Debug View Hierarchy + Show Constraints
```

---

## Understanding Constraint Error Messages

### Anatomy of Error Message

```
Unable to simultaneously satisfy constraints.
	Probably at least one of the constraints in the following list is one you don't want.
	Try this:
		(1) look at each constraint and try to figure out which you don't expect;
		(2) find the code that added the unwanted constraint or constraints and fix it.
(
    "<NSLayoutConstraint:0x7f8b9c6...  'UIView-Encapsulated-Layout-Width' ... (active)>",
    "<NSLayoutConstraint:0x7f8b9c5...  UILabel:0x7f8b9c4... .width == 300   (active)>",
    "<NSLayoutConstraint:0x7f8b9c3...  UILabel:0x7f8b9c4... .leading == ... + 20   (active)>",
    "<NSLayoutConstraint:0x7f8b9c2...  ... .trailing == UILabel:0x7f8b9c4... .trailing + 20   (active)>"
)

Will attempt to recover by breaking constraint
<NSLayoutConstraint:0x7f8b9c5... UILabel:0x7f8b9c4... .width == 300   (active)>

Make a symbolic breakpoint at UIViewAlertForUnsatisfiableConstraints to catch this in the debugger.
```

**Key Components**:
1. **Memory addresses** — `0x7f8b9c4...` identifies views and constraints
2. **Visual Format** — Human-readable constraint description
3. **`(active)` status** — Constraint is currently enforced
4. **Recovery action** — Which of the conflicting constraints the system breaks. That is not necessarily the wrong one: a conflict is between required constraints, because an optional one (priority below 1000) that can't be met is skipped without an error

### System-Generated Constraints

**UIView-Encapsulated-Layout-Width/Height**:
- Created by UIKit for cells, system views
- Often source of conflicts
- Usually correct; your constraints are the problem

**Autoresizing Mask Constraints**:
- Format: `h=--&` or `v=&--`
- `-` = fixed dimension
- `&` = flexible dimension
- Example: `h=--&` = fixed left margin and width, flexible right margin

---

## Debugging Workflow

### Step 1: Set Up Symbolic Breakpoint (One-Time Setup)

**Purpose**: Break when constraint conflict occurs, before system breaks constraint.

**Setup**:
1. Open the Breakpoint navigator (⌘8)
2. Click `+` → "Symbolic Breakpoint"
3. **Symbol**: `UIViewAlertForUnsatisfiableConstraints`
4. (Optional) Add **Action** → "Sound" → select sound
5. (Optional) Check "Automatically continue after evaluating actions"

**Why this works**: Pauses execution at exact moment of constraint conflict, giving you debugger access to all views and constraints.

---

### Step 2: Identify Views from Memory Addresses

When breakpoint hits, console shows memory addresses like `UILabel:0x7f8b9c4...`

#### Technique 1: Print the Breakpoint's Arguments (When Breakpoint Hits)

```lldb
# The constraint UIKit is about to break
po $arg1

# All the conflicting constraints
po $arg2
```

**Output**: One `NSLayoutConstraint`, then the array of every constraint in the conflict. `$arg1` and `$arg2` work on Apple silicon and Intel; `$rbx` is an Intel register and doesn't exist on arm64.

#### Technique 2: Set View Background Color

```lldb
# Set background color on suspected view (-l objc: a Swift frame rejects this syntax without it)
expr -l objc -- (void)[(UIView *)0x7f8b9c4... setBackgroundColor:[UIColor redColor]]

# Show it while still paused, or continue
expr -l objc -- (void)[CATransaction flush]
```

**Result**: Visually identifies which view corresponds to memory address.

#### Technique 3: Print View Hierarchy

**Objective-C projects**:
```lldb
po [[UIWindow keyWindow] _autolayoutTrace]
```

**Swift projects**:
```lldb
expr -l objc++ -O -- [[UIWindow keyWindow] _autolayoutTrace]
```

**Output**: Entire view hierarchy, with `AMBIGUOUS LAYOUT` printed after each view whose constraints don't determine one layout.

**Example**:
```
•UIWindow:0x7f8b9c2...
|   *UIView:0x7f8b9c4...
|   |   *UILabel:0x7f8b9c3...'Name'- AMBIGUOUS LAYOUT for UILabel:0x7f8b9c3...'Name'.minX{id: 23}
|   |   +UIImageView:0x7f8b9c5...
```

The leading symbol is not a warning. `*` marks a view with `translatesAutoresizingMaskIntoConstraints = false`, `+` a view that still translates its autoresizing mask, and `•` a view that hosts a layout engine.

For one view, the public API answers the same question: `expr -l objc -O -- (BOOL)[0x7f8b9c3... hasAmbiguousLayout]`. `exerciseAmbiguityInLayout` moves an ambiguous view to another valid position so you can see it change.

#### Technique 4: Print Constraints for Specific View

```lldb
# Horizontal constraints (axis: 0)
expr -l objc -O -- [0x7f8b9c4... constraintsAffectingLayoutForAxis:0]

# Vertical constraints (axis: 1)
expr -l objc -O -- [0x7f8b9c4... constraintsAffectingLayoutForAxis:1]
```

**Output**: All constraints affecting that view's layout.

---

### Step 3: Use Debug View Hierarchy

**When to use**: Views positioned incorrectly, constraints not visible in code.

**Workflow**:
1. **Trigger the issue** — Navigate to screen with constraint problems
2. **Pause execution** — Click "Debug View Hierarchy" button in debug bar (or Debug → View Debugging → Capture View Hierarchy)
3. **Inspect 3D view** — Rotate view hierarchy to see layering
4. **Select view** — The Size inspector lists the constraints affecting it
5. **Enable "Show Constraints"** — Draws the selected view's constraints as lines

**Key Features**:
- **Show Clipped Content** — Reveals views positioned off-screen
- **Show Constraints** — Visualizes constraint relationships
- **Filter Bar** — Search for specific views by class or memory address

**Finding Issues**:
- An ambiguous view is flagged with the issue "View has ambiguous layout."
- Line color doesn't show conflicts: constraints are drawn in one color whether or not they were satisfied (red and orange constraints belong to Interface Builder). Use the console message to find a conflict
- Select constraint → see both views it connects

---

### Step 4: Name Your Constraints (Prevention)

**Why**: Makes error messages readable instead of cryptic memory addresses.

#### In Interface Builder (Storyboards/XIBs)

1. Select constraint in Document Outline
2. Open Attributes Inspector
3. Set **Identifier** field (e.g., "ProfileImageWidthConstraint")

**Before**:
```
<NSLayoutConstraint:0x7f8b9c5... UILabel:0x7f8b9c4... .width == 300   (active)>
```

**After**:
```
<NSLayoutConstraint:0x7f8b9c5... 'ProfileImageWidthConstraint' UILabel:0x7f8b9c4... .width == 300   (active)>
```

#### Programmatically

```swift
let widthConstraint = imageView.widthAnchor.constraint(equalToConstant: 100)
widthConstraint.identifier = "ProfileImageWidthConstraint"
widthConstraint.isActive = true
```

**Impact**: Instantly know which constraint is breaking without hunting through code.

---

### Step 5: Name Your Views (Prevention)

**Why**: Error messages show view class AND your custom label.

#### In Interface Builder

1. Select view in Document Outline
2. Open Identity Inspector
3. Set **Label** field (e.g., "Profile Image View")

**Before**:
```
UIImageView:0x7f8b9c4....leading
```

**After**:
```
UIImageView:0x7f8b9c4...'Profile Image View'.leading
```

#### Programmatically

```swift
imageView.accessibilityIdentifier = "ProfileImageView"
```

**Note**: Xcode automatically uses textual components (UILabel text, UIButton titles) as identifiers when available.

---

## Common Constraint Conflict Patterns

### Pattern 1: Conflicting Fixed Widths

**Symptom**:
```
Container width: 375
Child width: 300
Child leading: 20
Child trailing: 20
// 20 + 300 + 20 = 340 ≠ 375
```

**❌ WRONG**:
```swift
// Conflicting constraints
imageView.widthAnchor.constraint(equalToConstant: 300).isActive = true
imageView.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20).isActive = true
imageView.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20).isActive = true
// Over-constrained: width + leading + trailing = 3 horizontal constraints (only need 2)
```

**✅ CORRECT Option 1** (Remove fixed width):
```swift
// Let width be calculated from leading + trailing
imageView.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20).isActive = true
imageView.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20).isActive = true
// Width will be container width - 40
```

**✅ CORRECT Option 2** (Use priorities):
```swift
let widthConstraint = imageView.widthAnchor.constraint(equalToConstant: 300)
widthConstraint.priority = .defaultHigh // 750 (can be broken if needed)
widthConstraint.isActive = true

imageView.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20).isActive = true
imageView.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20).isActive = true
// Required constraints (1000) will break lower-priority width constraint if needed
```

---

### Pattern 2: UIView-Encapsulated-Layout Conflicts

**Symptom**: Table cells or collection view cells conflicting with `UIView-Encapsulated-Layout-Width`.

**Why it happens**: System sets cell width based on table/collection view. Your constraints fight it.

**❌ WRONG**:
```swift
// In UITableViewCell
contentLabel.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 16).isActive = true
contentLabel.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -16).isActive = true
contentLabel.widthAnchor.constraint(equalToConstant: 320).isActive = true
// Requires a 352-point cell: conflicts with any other system-determined width
```

**✅ CORRECT**:
```swift
// Use relative constraints, not fixed widths
contentLabel.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 16).isActive = true
contentLabel.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -16).isActive = true
// Width adapts to cell width automatically
```

---

### Pattern 3: Autoresizing Mask Conflicts

**Symptom**: Mixing Auto Layout with `autoresizingMask` or not setting `translatesAutoresizingMaskIntoConstraints = false`.

**❌ WRONG**:
```swift
let imageView = UIImageView()
view.addSubview(imageView)

// Forgot to disable autoresizing mask
imageView.widthAnchor.constraint(equalToConstant: 100).isActive = true
// Conflicts with autoresizing mask constraints
```

**✅ CORRECT**:
```swift
let imageView = UIImageView()
imageView.translatesAutoresizingMaskIntoConstraints = false // ← CRITICAL
view.addSubview(imageView)

imageView.widthAnchor.constraint(equalToConstant: 100).isActive = true
```

**Why**: `translatesAutoresizingMaskIntoConstraints = true` creates automatic constraints that conflict with your explicit constraints.

---

### Pattern 4: Ambiguous Layout (Missing Constraints)

**Symptom**: View appears, but position shifts unexpectedly or `_autolayoutTrace` prints `AMBIGUOUS LAYOUT`.

**Problem**: Not enough constraints to determine unique position/size.

**❌ WRONG** (Ambiguous X position):
```swift
imageView.topAnchor.constraint(equalTo: view.topAnchor, constant: 20).isActive = true
imageView.widthAnchor.constraint(equalToConstant: 100).isActive = true
imageView.heightAnchor.constraint(equalToConstant: 100).isActive = true
// Missing: horizontal position (leading/trailing/centerX)
```

**✅ CORRECT**:
```swift
imageView.topAnchor.constraint(equalTo: view.topAnchor, constant: 20).isActive = true
imageView.centerXAnchor.constraint(equalTo: view.centerXAnchor).isActive = true // ← Added
imageView.widthAnchor.constraint(equalToConstant: 100).isActive = true
imageView.heightAnchor.constraint(equalToConstant: 100).isActive = true
```

**Rule**: Each axis needs a position and a size:
- **Horizontal**: 2 constraints (e.g., leading + width, OR leading + trailing, OR centerX + width)
- **Vertical**: 2 constraints (e.g., top + height, OR top + bottom, OR centerY + height)

A view with an intrinsic content size (label, button, image view with an image) already supplies its size, so it needs only the position.

---

### Pattern 5: Priority Conflicts

**Symptom**: Unexpected constraint breaks, but all constraints seem correct.

**Problem**: Multiple constraints at same priority competing.

**❌ WRONG**:
```swift
// Both required (priority 1000)
imageView.widthAnchor.constraint(equalToConstant: 100).isActive = true
imageView.widthAnchor.constraint(greaterThanOrEqualToConstant: 150).isActive = true
// Impossible: width can't be 100 AND >= 150
```

**✅ CORRECT**:
```swift
let preferredWidth = imageView.widthAnchor.constraint(equalToConstant: 100)
preferredWidth.priority = .defaultHigh // 750
preferredWidth.isActive = true

let minWidth = imageView.widthAnchor.constraint(greaterThanOrEqualToConstant: 150)
minWidth.priority = .required // 1000
minWidth.isActive = true

// Result: width will be 150 (required constraint wins)
```

**Priority levels** (higher = stronger):
- `.required` (1000) — Must be satisfied
- `.defaultHigh` (750) — Strong preference
- `.defaultLow` (250) — Weak preference
- Custom: any value 1-999

---

## Debugging Checklist

### Before Debugging
- [ ] Read full error message in console (don't ignore it)
- [ ] Note which constraints are listed as conflicting
- [ ] Check if error is consistent or intermittent

### During Debugging
- [ ] Set symbolic breakpoint at UIViewAlertForUnsatisfiableConstraints
- [ ] Identify views using memory addresses (background color technique)
- [ ] Use Debug View Hierarchy to visualize constraints
- [ ] Check _autolayoutTrace for ambiguous layouts
- [ ] Verify translatesAutoresizingMaskIntoConstraints = false for programmatic views

### After Fixing
- [ ] Test on multiple device sizes (iPhone SE, iPhone Pro Max)
- [ ] Test orientation changes (portrait/landscape)
- [ ] Test with Dynamic Type sizes
- [ ] Verify no console warnings during transitions
- [ ] Add constraint identifiers for future debugging

---

## Advanced Techniques

### Constraint Priority Strategy

**Use case**: View that should be certain size, but can shrink if needed.

```swift
// Preferred size: 200x200
let widthConstraint = imageView.widthAnchor.constraint(equalToConstant: 200)
widthConstraint.priority = .defaultHigh // 750
widthConstraint.isActive = true

let heightConstraint = imageView.heightAnchor.constraint(equalToConstant: 200)
heightConstraint.priority = .defaultHigh // 750
heightConstraint.isActive = true

// But never smaller than 100x100
imageView.widthAnchor.constraint(greaterThanOrEqualToConstant: 100).isActive = true
imageView.heightAnchor.constraint(greaterThanOrEqualToConstant: 100).isActive = true

// And never larger than container
imageView.widthAnchor.constraint(lessThanOrEqualTo: containerView.widthAnchor).isActive = true
imageView.heightAnchor.constraint(lessThanOrEqualTo: containerView.heightAnchor).isActive = true
```

**Result**: Image is 200x200 when space available, shrinks to fit container (min 100x100).

---

### Content Hugging and Compression Resistance

**Content Hugging** (resist expanding):
```swift
// Label should not stretch beyond its text width
label.setContentHuggingPriority(.defaultHigh, for: .horizontal)
```

**Compression Resistance** (resist shrinking):
```swift
// Label should not truncate if possible
label.setContentCompressionResistancePriority(UILayoutPriority(999), for: .horizontal)
```

Avoid `.required` here: Apple's guide recommends 999, so that a view too small for its text truncates instead of causing an unsatisfiable layout.

**Common pattern**:
```swift
// In horizontal stack: priorityLabel (hugs) + spacer + valueLabel (hugs)
priorityLabel.setContentHuggingPriority(.defaultHigh, for: .horizontal)
valueLabel.setContentHuggingPriority(.defaultHigh, for: .horizontal)

// The spacer is a plain UIView: it has no intrinsic size to hug, so it takes the remaining space
```

---

### Debugging Transformed Views

**Problem**: View transformations (rotate, scale) don't affect Auto Layout.

**Gotcha**:
```swift
imageView.transform = CGAffineTransform(rotationAngle: .pi / 4) // 45° rotation
// Auto Layout still uses original (un-rotated) frame for calculations
```

**Solution**: Auto Layout works correctly, but visual debugging can be confusing. Use original frame for constraint debugging.

---

## Troubleshooting

### Issue: Breakpoint Never Hits

**Check**:
1. Symbolic breakpoint symbol is exactly `UIViewAlertForUnsatisfiableConstraints`
2. Breakpoint is enabled (checkmark visible)
3. Constraint conflict actually exists (check console for error message)

---

### Issue: Can't Identify View from Memory Address

**Solution 1**: Use background color technique
```lldb
expr -l objc -- (void)[(UIView *)0x7f8b9c4... setBackgroundColor:[UIColor redColor]]
continue
```

**Solution 2**: Print recursive description
```lldb
expr -l objc -O -- [0x7f8b9c4... recursiveDescription]
```

**Solution 3**: Check view's class
```lldb
expr -l objc -O -- [0x7f8b9c4... class]
```

---

### Issue: Debug View Hierarchy Shows No Constraints

**Check**:
1. Select a specific view: constraints are drawn for the selection, and listed in the Size inspector
2. Turn on "Show Constraints" in the view debugger itself; it isn't in the debug bar

---

### Issue: Constraints Change at Runtime

**Check**:
1. UIKit system constraints (UIView-Encapsulated-Layout) added for cells/system views
2. Dynamic Type changes (font size changes = size invalidation)
3. Orientation changes triggering new constraints
4. View controller lifecycle (viewDidLoad vs viewWillLayoutSubviews)

---

## Common Mistakes

### ❌ Ignoring Console Warnings

**Wrong**: Seeing constraint warning, continuing anyway.

**Correct**: Fix every constraint warning immediately. They compound and cause unpredictable layout later.

---

### ❌ Not Setting Identifiers

**Wrong**: Debugging constraints by memory address.

**Correct**: Always set constraint identifiers, so the console names the constraint that conflicts.

---

### ❌ Over-Constraining

**Wrong**: Setting leading + trailing + width.

**Correct**: Use 2 of 3 (leading + trailing, OR leading + width, OR trailing + width).

---

### ❌ Mixing Auto Layout and Frames

**Wrong**:
```swift
imageView.frame = CGRect(x: 50, y: 50, width: 100, height: 100) // Manual frame
imageView.widthAnchor.constraint(equalToConstant: 200).isActive = true // Conflicts with the frame's width
```

**Correct**: Choose one approach. If using Auto Layout, set `translatesAutoresizingMaskIntoConstraints = false` and let constraints determine position/size.

---

## Related Skills

- For Xcode environment issues: See `axiom-build (skills/xcode-debugging.md)` skill
- For SwiftUI layout issues: See `axiom-swiftui (skills/layout.md)`
- For testing UI: See `axiom-testing` (ui-testing reference)

---

## Resources

**Docs**: /library/archive/documentation/UserExperience/Conceptual/AutolayoutPG/DebuggingTricksandTips.html, /xcode/setting-breakpoints-to-pause-your-running-app

---

## Key Takeaways

1. **Name everything** — Identifiers on constraints and views make the console message readable
2. **Use symbolic breakpoint** — Catch constraint conflicts at source, not after recovery
3. **Debug View Hierarchy** — Visualize constraints instead of guessing
4. **Memory address → View** — Background color technique instantly identifies mystery views
5. **Two constraints per axis** — Avoid over-constraining (leading + trailing + width = conflict)
6. **Priorities matter** — Use .required (1000) for must-haves, .defaultHigh (750) for preferences
