---
name: audit-modernization
description: Scan for legacy iOS patterns to migrate — ObservableObject, @StateObject, deprecated APIs
---

# /axiom:audit modernization

Scan for legacy iOS patterns that have modern replacements, with migration guidance for each.

## What This Command Does

Launches the **modernization-helper** agent to identify code still using older patterns and suggest the modern replacement, including code samples for the migration.

## What It Checks

1. **ObservableObject → @Observable** – classes using the older protocol that should adopt the macro
2. **@StateObject → @State** – `@StateObject` declarations that become `@State` once the model is `@Observable`
3. **@ObservedObject / @EnvironmentObject → plain property, @Bindable, or @Environment** – once the model is `@Observable`
4. **Deprecated SwiftUI modifiers** – `onChange(of:perform:)` moved to the two-parameter `onChange(of:initial:_:)`
5. **Completion handlers → async/await** – `completion: @escaping` and `completionHandler:` APIs

## Usage

```
/axiom:audit modernization
```

In Cursor and Pi the command is `/axiom-audit modernization`. In Codex, ask for the `axiom-modernize` skill. You can also just ask your assistant to find legacy patterns to modernize.

## Related

- [modernization-helper](/agents/modernization-helper) – The agent that powers this command
- [/axiom:modernize](/commands/debugging/modernize) – The same agent under a shorter command
