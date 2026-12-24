---
name: spritekit-diag
description: SpriteKit diagnostics — physics contacts, tunneling, frame drops, touch bugs, memory, coordinates, transitions
---

# SpriteKit Diagnostics

Systematic SpriteKit troubleshooting with decision trees for seven common SpriteKit symptoms.

## Symptoms This Diagnoses

Use when you're experiencing:
- `didBegin(_:)` never called (physics contacts not firing)
- Objects passing through walls (tunneling)
- Frame rate below 60fps (performance drops)
- `touchesBegan` not called on nodes
- Memory growing during gameplay
- Sprites appearing in wrong positions (coordinate confusion)
- Crashes during or after scene transitions

## Example Prompts

- "My physics contacts aren't firing, didBegin never gets called"
- "Bullets pass through walls in my game"
- "SpriteKit frame rate is dropping"
- "touchesBegan doesn't work on my sprite node"
- "Memory keeps growing during my game"
- "My sprite positions are Y-flipped"
- "App crashes when transitioning between scenes"

## Diagnostic Workflow

**Mandatory first step**: Enable debug overlays (`showsFPS`, `showsNodeCount`, `showsDrawCount`, `showsPhysics`). Most SpriteKit bugs become visually obvious with overlays enabled.

### Decision Trees

| Symptom | Branches |
|---------|----------|
| Physics contacts not firing | 6 branches |
| Objects tunneling through walls | 5 branches |
| Poor frame rate | 4 top, 12 leaves |
| Touches not registering | 6 branches |
| Memory spikes/crashes | 5 branches |
| Coordinate confusion | 5 branches |
| Scene transition crashes | 5 branches |

### Quick Reference

| Symptom | First Check | Most Likely Cause |
|---------|------------|-------------------|
| Contacts don't fire | `contactDelegate` set? | Missing `contactTestBitMask` |
| Tunneling | Can the target move? | Movable: missing `usesPreciseCollisionDetection`. Static: several fast hits in one frame, or an `SKAction` move |
| Low FPS | `showsDrawCount` | SKShapeNode in gameplay or missing atlas |
| Touches broken | `isUserInteractionEnabled`? | Default is `false` on non-scene nodes |
| Memory growth | `showsNodeCount` increasing? | Nodes created but never removed |
| Wrong positions | Y-axis direction | Using view coordinates instead of scene |
| Transition crash | `willMove(from:)` cleanup? | Strong references to old scene |

## Related

- [SpriteKit](/skills/games/spritekit) – Architecture patterns, anti-patterns, and code review checklist
- [SpriteKit API Reference](/reference/spritekit-ref) – Complete API tables for all SpriteKit classes
- [spritekit-auditor](/agents/spritekit-auditor) – Automated scanning for SpriteKit anti-patterns
