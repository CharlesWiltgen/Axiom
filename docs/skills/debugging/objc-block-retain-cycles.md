---
name: objc-block-retain-cycles
description: Systematic weak-strong pattern diagnosis for Objective-C block memory leaks
---

# Objective-C Block Retain Cycles

Systematic weak-strong pattern diagnosis for Objective-C blocks that capture self. All block memory leaks fit into 4 patterns — learn them once, fix any leak in minutes.

## When to Use

Use this skill when:
- View controller never deallocates (deinit doesn't log)
- Instruments shows retain cycle with a block
- Crashes with "message sent to deallocated instance" from an `__unsafe_unretained` or `assign` reference in a callback
- Block assigned to property or instance variable
- Network callbacks capturing self

## Example Prompts

- "My view controller never deallocates — Instruments shows a block retain cycle"
- "I used __weak self but still getting crashes with deallocated instance"
- "Network callback retains view controller — how do I prevent the leak?"
- "Block assigned to property never releases"

## What This Skill Provides

### The 4 Mandatory Patterns

All Objective-C block retain cycles fit into 4 patterns:

1. **Weak-strong pattern** – Any block that self retains, directly or through an object it owns such as a network operation, and any block a repeating timer keeps alive until it is invalidated
2. **Hidden self in macros** – `NSAssert`, `NSParameterAssert` and bare `_ivar` access capture self without naming it
3. **Nested blocks** – Each nested block needs its own weak-strong pair
4. **Guard condition edge cases** – A missing or wrong `if (strongSelf)` guard, or `self` mixed with `strongSelf`

### Weak-Strong Pattern

```objc
// ❌ Causes a retain cycle when self stores the completion block
[self fetchDataWithCompletion:^(Data *data) {
    [self processData:data];
}];

// ✅ Weak-strong pattern
__weak typeof(self) weakSelf = self;
[self fetchDataWithCompletion:^(Data *data) {
    __strong typeof(weakSelf) strongSelf = weakSelf;
    if (strongSelf) {
        [strongSelf processData:data];
    }
}];
```

### Why Weak Alone Isn't Enough

`__weak` can become nil between two statements in the block. Copying it into a `__strong` local keeps the object alive and consistent for the block's duration, so the block runs completely or, if the object is already gone, not at all.

### Mandatory Rules

- Every block referencing self MUST use weak-strong (unless method returns immediately)
- Every timer with block MUST be invalidated in dealloc
- Network callbacks to singletons MUST use weak-strong

## Related

- [memory-debugging](/skills/debugging/memory-debugging) – General memory leak diagnosis with Instruments
- [memory-auditor](/agents/memory-auditor) – Automated scan for leak patterns
