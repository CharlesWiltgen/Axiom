# spritekit-auditor

Scans SpriteKit game code for anti-patterns and architectural gaps — both known anti-patterns like default physics bitmasks, draw call waste, action memory leaks, and coordinate confusion, and architectural issues like leaked scenes from missing transition cleanup, runaway node accumulation, missing time-step clamping, and HUD layered on the scene root instead of the camera.

## What It Does

- Detects 8 known anti-patterns (default `0xFFFFFFFF` bitmasks, `SKShapeNode` for gameplay sprites, unbalanced `addChild`/`removeFromParent`, strong `self` in `SKAction` closures, view-coordinates in touch handlers, missing `isUserInteractionEnabled` on custom touch nodes, missing object pooling for hot spawns, missing debug overlays)
- Identifies architectural gaps (contact bitmasks set but no `physicsWorld.contactDelegate`, scene transitions without `removeAllActions()` and child cleanup, no offscreen/TTL cleanup for spawn-in-`update()` patterns, missing time-step clamping that lets the spiral-of-death teleport bodies through walls after backgrounding, gameplay textures not atlased, fast bodies that hit movable bodies without `usesPreciseCollisionDetection`, debug overlays not gated `#if DEBUG`, custom SKNode subclasses not releasing state on removal, no async texture preload, HUD attached to scene root instead of camera)
- Correlates findings that compound into higher severity (default `categoryBitMask` on some bodies + a contact test on others + an assigned `contactDelegate` with `didBegin`, leaked scene + running infinite actions, node accumulation + spawn from `update()`, view-coordinate touches + custom anchor points)
- Produces a SpriteKit Health Score (PERFORMANT / DEGRADED / UNPLAYABLE)

## How to Use

**Natural language:**
- "Can you check my SpriteKit code for issues?"
- "Audit my game for performance problems"
- "Scan my SpriteKit project for anti-patterns"
- "Check my physics bitmask setup"

**Explicit command:**
```bash
/axiom:audit spritekit
```

## Related

- [spritekit](/skills/games/spritekit) – architecture patterns, PhysicsCategory discipline, camera/world/HUD layering, and the spiral-of-death clamp
- [spritekit-ref](/reference/spritekit-ref) – full SKNode/SKAction/physics API reference
- [spritekit-diag](/diagnostic/spritekit-diag) – decision trees for contacts not firing, tunneling, frame drops, scene-transition crashes
- [memory-auditor](/agents/memory-auditor) – overlaps on `[weak self]` capture in `SKAction.run` closures
- [concurrency-auditor](/agents/concurrency-auditor) – overlaps on main-thread asset loading and `update(_:)` workload
- [swift-performance-analyzer](/agents/swift-performance-analyzer) – overlaps on per-frame allocation hot paths
- [swiftui-performance-analyzer](/agents/swiftui-performance-analyzer) – overlaps on `SpriteView` re-creation churn from parent re-renders
- [energy-auditor](/agents/energy-auditor) – overlaps on always-on debug overlays in shipping builds
- [health-check](/agents/health-check) – includes spritekit-auditor in project-wide scans
