---
name: audit-spritekit
description: Scan SpriteKit code for physics bitmask bugs, draw call waste, node accumulation, action leaks
---

# /axiom:audit spritekit

Scan SpriteKit game code for the most common bugs that cause physics misbehavior, frame drops, and memory growth.

## What This Command Does

Launches the **spritekit-auditor** agent to find scene-graph and physics issues that don't show up in tests but cripple gameplay performance.

## What It Checks

1. **Physics bitmask issues** – default `0xFFFFFFFF` masks, missing `contactTestBitMask`, and magic-number bitmasks with no named `PhysicsCategory`, causing missed or phantom contacts
2. **Draw-call waste** – `SKShapeNode` used for gameplay sprites, and many separate `imageNamed:` textures instead of a texture atlas
3. **Node accumulation** – nodes added to the scene that are never removed, causing the tree to grow indefinitely
4. **Action leaks** – strong `self` captured in `SKAction.run` closures, or `repeatForever` actions run without a key to cancel them
5. **Coordinate confusion** – touch locations read in view coordinates (`touch.location(in: view)`) instead of scene coordinates

## Usage

```
/axiom:audit spritekit
```

In Cursor and Pi the command is `/axiom-audit spritekit`. In Codex, ask for the `axiom-audit-spritekit` skill. You can also just ask your assistant to check your SpriteKit game for common bugs.

## Related

- [spritekit-auditor](/agents/spritekit-auditor) – The agent that powers this command
- [spritekit-ref](/reference/spritekit-ref) – SpriteKit API reference
