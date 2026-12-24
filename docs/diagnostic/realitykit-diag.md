---
name: realitykit-diag
description: RealityKit diagnostics — invisible entities, anchor tracking, gesture failures, performance, materials, physics, multiplayer sync
---

# RealityKit Diagnostics

Systematic RealityKit troubleshooting with decision trees for seven common RealityKit symptoms.

## Symptoms This Diagnoses

Use when you're experiencing:
- Entity added but not visible in the scene
- AR anchor not tracking or content floating
- Tap/drag gestures not responding on 3D entities
- Frame rate dropping or stuttering
- Material looks wrong (too dark, too bright, incorrect colors)
- Physics bodies not colliding or passing through each other
- Multiplayer entities not syncing across devices
- Soft shadows not appearing despite setting `lightSize` (iOS 27)
- Navigation `computePath` returning nil vs. empty array behaving identically (iOS 27)

## Example Prompts

- "I added an entity but nothing appears in my RealityView"
- "AR content isn't showing up on the table surface"
- "Tap gestures don't fire on my 3D entities"
- "RealityKit frame rate is dropping below 60fps"
- "My 3D model looks too dark, like there's no lighting"
- "Physics objects pass through each other"
- "Multiplayer entities don't appear on the other device"
- "`import RealityCoreRenderer` fails with 'implementation detail of RealityKit'" (iOS 27)
- "Is it `LowLevelMesh` or `LowLevelMeshResource`?" (iOS 27)
- "My model is dark and I have no pre-baked environment asset" (iOS 27)

## Diagnostic Workflow

**Mandatory first step**: Enable debug visualization: `debugOptions` in an `ARView` (`.showStatistics`, `.showPhysics`, `.showAnchorOrigins`, `.showAnchorGeometry`), or Xcode's Debug Visualizations button for a visionOS app. If you cannot see collision shapes, your CollisionComponent is missing or misconfigured. Fix collision before debugging gestures or physics.

### Decision Trees

| Symptom | Key Checks |
|---------|-----------|
| Entity not visible | ModelComponent? Scale > 0? Behind camera? isEnabled? |
| Anchor not tracking | Session running? Anchor type? minimumBounds? Device support? |
| Gesture not responding | CollisionComponent? InputTargetComponent (visionOS)? Gesture on RealityView? |
| Performance problems | CPU or GPU limited? Draw calls? Component churn? Mesh-based collision? |
| Material looks wrong | Lighting? baseColor? Metallic value? Texture semantic? Face culling? |
| Physics not working | Both have CollisionComponent? Same anchor? Collision groups? |
| Multiplayer sync | Synchronization service assigned? Codable? Ownership? Anchored? |

### Common Mistakes Quick Reference

| Mistake | Fix |
|---------|-----|
| No CollisionComponent on interactive entity | `entity.generateCollisionShapes(recursive: true)` |
| Missing InputTargetComponent on visionOS | Add `InputTargetComponent()` |
| Gesture on wrong view (not RealityView) | Attach `.gesture()` to `RealityView` |
| Adding lights to fix a solid black model | Check `baseColor` and textures first; add `DirectionalLightComponent` only when the scene is too dark or flat |
| Components/Systems not registered | Call `registerComponent()` / `registerSystem()` at launch |
| Physics across different anchors | Put interacting entities under same anchor |
| Soft shadows not appearing despite `lightSize` (iOS 27) | `Shadow.quality` must be `.medium` or `.high` — `.low` always renders hard shadows |
| `computePath` nil vs. empty array treated alike (iOS 27) | nil = no valid path exists; empty array = already at destination |

## Related

- [RealityKit](/skills/games/realitykit) – ECS architecture, SwiftUI integration, physics, materials, anti-patterns
- [RealityKit API Reference](/reference/realitykit-ref) – Complete API tables for all RealityKit classes and components
