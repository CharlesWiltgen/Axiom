
# RealityKit Diagnostics

Systematic diagnosis for common RealityKit issues.

## When to Use This Diagnostic Skill

Use this skill when:
- Entity added but not visible in the scene
- AR anchor not tracking or content floating
- Tap/drag gestures not responding on 3D entities
- Frame rate dropping or stuttering
- Material looks wrong (too dark, too bright, incorrect colors)
- Multiplayer entities not syncing across devices
- Physics bodies not colliding or passing through each other

For RealityKit architecture patterns and best practices, see `axiom-graphics (skills/realitykit.md)`. For API reference, see `axiom-graphics (skills/realitykit-ref.md)`.

---

## Red Flags

Stop and check these before reaching for any other fix. Each is the root cause of a whole class of "RealityKit doesn't work" reports.

| Red flag | What it means | Fix |
|----------|---------------|-----|
| Debugging gestures/physics without `.showPhysics` on first | You're guessing blind. No visible shape = no `CollisionComponent`, full stop | Enable debug visualization, fix collision, *then* debug input/physics |
| Model renders solid black or too dark in a non-AR scene | Solid black is a material problem, not a missing light. A plain window needs no light of its own: iOS gives a non-AR `ARView` or `RealityView` a default image-based light, and visionOS uses the surroundings plus a system one | Black: check each material's `baseColor` and textures, and that the edited `ModelComponent` was assigned back. Then check `metallic` (1.0 shows mostly reflections) and any custom IBL you set, since it replaces the default. Don't add a light. Too dark: add a `DirectionalLightComponent`, or an `ImageBasedLightComponent` (IBL) on a light entity plus an `ImageBasedLightReceiverComponent(imageBasedLight:)` on each entity it should light (the IBL lights only receivers). No pre-baked IBL asset? On `OS27` generate one at runtime with `SkyboxGenerator` + `ImageBasedLightTextureGenerator` (realitykit-ref Part 10) |
| Two entities won't collide / object won't fall onto floor | By default, bodies and colliders only interact within the *same anchor*; or you have two `.static` bodies | Same anchor + `.dynamic` (the faller) vs `.static` (the floor). Two `.static` never collide |
| Custom System "does nothing" | It was never registered, so RealityKit never calls its `update(context:)`, with no warning | `registerComponent()` / `registerSystem()` in app init, before any scene loads |
| Component edits don't stick | Components are value types; mutating a fetched copy is a no-op | Read-modify-write: fetch, mutate, assign back to `entity.components[...]`. Editing in place, `entity.components[T.self]?.property = value`, writes back by itself |
| Entity stops responding to a System | You stored an `Entity` reference that got removed; updates still land on it, out of the scene, with no error | Never cache entities in a System — re-run the `EntityQuery` every frame |

---

## Mandatory First Step: Enable Debug Visualization

```swift
// In your ARView setup
#if DEBUG
arView.debugOptions = [
    .showStatistics,       // FPS, CPU time per frame, meshes, draw calls, memory
    .showPhysics,          // Collision shapes
    .showAnchorOrigins,    // Anchor positions
    .showAnchorGeometry    // Detected plane geometry
]
#endif
```

`RealityView` has no `debugOptions`. For a visionOS app, click **Debug Visualizations** in Xcode's debug bar and select **Collision Shapes and Axes**. For an iOS or macOS `RealityView`, load the same entities in an `ARView` to see the overlays.

If you can't see collision shapes, your `CollisionComponent` is missing or misconfigured. **Fix collision before debugging gestures or physics.**

---

## Symptom 1: Entity Not Visible

```
Entity added but nothing appears
│
├─ Is the entity added to the scene?
│   └─ NO → Add to RealityView content:
│        content.add(entity)
│        ✓ Entities must be in the scene graph to render
│
├─ Does the entity have a ModelComponent?
│   └─ NO → Add mesh and material:
│        entity.components[ModelComponent.self] = ModelComponent(
│            mesh: .generateBox(size: 0.1),
│            materials: [SimpleMaterial(color: .red, isMetallic: false)]
│        )
│        ✓ Bare Entity is invisible — it's just a container
│
├─ Is the entity's scale zero or nearly zero?
│   └─ CHECK → Print: entity.scale
│        USD models may import with unexpected scale.
│        Try: entity.scale = SIMD3(repeating: 0.01) if a centimeter-authored
│        model renders 100× too large; scale up if it is tiny
│
├─ Is the entity behind the camera?
│   └─ CHECK → Print: entity.position(relativeTo: nil)
│        In RealityKit, -Z is forward (away from the viewer).
│        Try: entity.position = SIMD3(0, 0, -0.5) (half meter in front)
│
├─ Is the entity inside another object?
│   └─ CHECK → Move to a known visible position:
│        entity.position = SIMD3(0, 0, -1)
│
├─ Is the entity's isEnabled set to false?
│   └─ CHECK → entity.isEnabled = true
│        Also check parent: entity.isEnabledInHierarchy
│
├─ Is the entity on an untracked anchor?
│   └─ CHECK → Verify anchor is tracking:
│        entity.isAnchored (should be true)
│        If using plane anchor, ensure surface is detected first
│
└─ Is the material transparent or OcclusionMaterial?
    └─ CHECK → Inspect material:
         If using PhysicallyBasedMaterial, check baseColor is not black
         If using blending = .transparent, check opacity > 0
```

### Quick Diagnostic

```swift
@MainActor
func diagnoseVisibility(_ entity: Entity) {
    print("Name: \(entity.name)")
    print("Is enabled: \(entity.isEnabled)")
    print("In hierarchy: \(entity.isEnabledInHierarchy)")
    print("Is anchored: \(entity.isAnchored)")
    print("Position (world): \(entity.position(relativeTo: nil))")
    print("Scale: \(entity.scale)")
    print("Has model: \(entity.components[ModelComponent.self] != nil)")
    print("Children: \(entity.children.count)")
}
```

---

## Symptom 2: Anchor Not Tracking

```
AR content not appearing or floating
│
├─ Is the AR session running?
│   └─ An iOS RealityView shows the AR camera by default; macOS is non-AR
│       For ARView, check: arView.session.currentFrame != nil
│
├─ Is SpatialTrackingSession configured?
│   └─ CHECK → Request the capabilities your anchors use:
│        let session = SpatialTrackingSession()  // keep a reference
│        let config = SpatialTrackingSession.Configuration(
│            tracking: [.plane, .object])
│        if let unavailable = await session.run(config) {
│            // unavailable.anchor: unsupported or unauthorized
│        }
│
├─ Is the anchor type appropriate for the environment?
│   ├─ .plane(.horizontal) → Need a flat surface visible to camera
│   ├─ .plane(.vertical) → Need a wall visible to camera
│   ├─ .image(group:name:) → Image must be in that AR resource group
│   │     in the asset catalog
│   ├─ .face → Front camera required (not rear)
│   └─ .body → Full body must be visible
│
├─ Is minimumBounds too large?
│   └─ CHECK → Reduce minimum bounds:
│        AnchorEntity(.plane(.horizontal, classification: .any,
│            minimumBounds: SIMD2(0.1, 0.1)))  // Smaller = detects sooner
│
├─ Is the device supported?
│   └─ CHECK → Face tracking requires TrueDepth camera
│
└─ Is the environment adequate?
    └─ CHECK → AR needs:
         - Adequate lighting (not too dark)
         - Textured surfaces (not blank walls)
         - Stable device position during initial detection
```

---

## Symptom 3: Gesture Not Responding

```
Tap/drag on entity does nothing
│
├─ Does the entity have a CollisionComponent?
│   └─ NO → Add collision shapes:
│        entity.generateCollisionShapes(recursive: true)
│        // or manual:
│        entity.components[CollisionComponent.self] = CollisionComponent(
│            shapes: [.generateBox(size: SIMD3(0.1, 0.1, 0.1))])
│        ✓ Collision shapes are REQUIRED for gesture hit testing
│
├─ [visionOS] Does the entity have InputTargetComponent?
│   └─ NO → Add it:
│        entity.components[InputTargetComponent.self] = InputTargetComponent()
│        ✓ Required on visionOS for gesture input
│
├─ Is the gesture attached to the RealityView?
│   └─ CHECK → Gesture must be on the view, not the entity:
│        RealityView { content in ... }
│            .gesture(TapGesture().targetedToAnyEntity().onEnded { ... })
│
├─ Is the collision shape large enough to hit?
│   └─ CHECK → Enable .showPhysics to see shapes
│        Shapes too small = hard to tap.
│        Try: .generateBox(size: SIMD3(repeating: 0.1)) minimum
│
├─ Is the entity behind another entity?
│   └─ CHECK → Front entities may block gestures on back entities
│        Ensure collision is on the intended target
│
└─ Is the entity enabled?
    └─ CHECK → entity.isEnabled must be true
         Disabled entities don't receive input
```

### Quick Diagnostic

```swift
@MainActor
func diagnoseGesture(_ entity: Entity) {
    print("Has collision: \(entity.components[CollisionComponent.self] != nil)")
    print("Has input target: \(entity.components[InputTargetComponent.self] != nil)")
    print("Is enabled: \(entity.isEnabled)")
    print("Is anchored: \(entity.isAnchored)")

    if let collision = entity.components[CollisionComponent.self] {
        print("Collision shapes: \(collision.shapes.count)")
    }
}
```

---

## Symptom 4: Performance Problems

```
Frame rate dropping or stuttering
│
├─ Is the app CPU limited or GPU limited?
│   └─ CHECK → .showStatistics, per frame at 60 fps:
│        Main Thread over 16.6 ms → CPU limited. The ECS and Physics
│        lines show where; high ECS means too many entities, so
│        flatten hierarchies
│        Render Thread over 16.6 ms → CPU limited too, usually by draw
│        calls: check the Draw Calls line, then merge or instance meshes
│        Both under 16.6 ms but FPS still low → probably GPU limited:
│        reduce triangles, texture sizes, transparency, shadows
│
├─ Are mesh/material resources shared?
│   └─ NO → Share resources across identical entities:
│        let sharedMesh = MeshResource.generateBox(size: 0.05)
│        let sharedMaterial = SimpleMaterial(color: .white, isMetallic: false)
│        // Reuse for all instances
│        ✓ Saves load time and memory, not draw calls. Each mesh is
│          a draw call, so merge nearby meshes that share a material
│        For many copies of one mesh, use one entity with
│        MeshInstancesComponent (GPU instancing) instead of an entity
│        per copy; split large areas into several so culling works
│
├─ Is a System creating components every frame?
│   └─ CHECK → Look for allocations in update():
│        Creating ModelComponent, CollisionComponent, or materials
│        every frame causes allocation churn.
│        Cache resources, only update when values change.
│
├─ Are collision shapes mesh-based?
│   └─ CHECK → Replace generateCollisionShapes(recursive: true)
│        with simple shapes (box, sphere, capsule) for dynamic entities
│
├─ Is generateCollisionShapes called repeatedly?
│   └─ CHECK → Call once during setup, not every frame
│
├─ Are there too many physics bodies?
│   └─ CHECK → Dynamic bodies are most expensive.
│        Convert distant/static objects to .static mode.
│        Remove physics from non-interactive entities.
│
└─ Is the model polygon count too high?
    └─ CHECK → Decimate models for real-time use.
         Watch Triangles Submitted in .showStatistics on a device.
         Use LOD (Level of Detail) for distant objects.
```

---

## Symptom 5: Material Looks Wrong

```
Colors, lighting, or textures look incorrect
│
├─ Is the scene too dark, or models solid black?
│   ├─ AR sessions apply real-world lighting. On iOS a non-AR ARView or
│   │    RealityView supplies a default image-based light, so PBR is lit too.
│   │    visionOS lights PBR from the surroundings plus a system IBL.
│   ├─ Solid black → check baseColor and textures before the lighting
│   └─ Too dark or flat → add a DirectionalLightComponent for a simple
│        key light, or an ImageBasedLightComponent (IBL) for realistic
│        reflections, plus an ImageBasedLightReceiverComponent on each
│        entity it should light.
│
├─ Is the baseColor set?
│   └─ CHECK → PhysicallyBasedMaterial defaults to white
│        material.baseColor = .init(tint: .red)
│        If using a texture, verify it loaded:
│        try await TextureResource(named: "albedo")
│
├─ Is metallic set incorrectly?
│   └─ CHECK → metallic = 1.0 makes surfaces mirror-like
│        Most real objects: metallic = 0.0
│        Only metals (gold, silver, chrome): metallic = 1.0
│
├─ Is the texture semantic wrong?
│   └─ CHECK → Use correct semantic:
│        .color for albedo/baseColor textures
│        .raw for data textures (metallic, roughness)
│        .normal for normal maps
│        .hdrColor for HDR textures
│
├─ Is the model upside down or inside out?
│   └─ CHECK → Try:
│        material.faceCulling = .none (shows both sides)
│        If that fixes it, the model normals are flipped
│
└─ Is blending/transparency unexpected?
    └─ CHECK → material.blending
         Default is .opaque
         For transparency: .transparent(opacity: ...)
```

---

## Symptom 6: Physics Not Working

```
Objects pass through each other or don't collide
│
├─ Do both entities have CollisionComponent?
│   └─ NO → Both sides of a collision need CollisionComponent
│
├─ Does the moving entity have PhysicsBodyComponent?
│   └─ NO → Add physics body:
│        entity.components[PhysicsBodyComponent.self] = PhysicsBodyComponent(
│            mode: .dynamic)
│
├─ Are collision groups/filters configured correctly?
│   └─ CHECK → Entities must be in compatible groups:
│        Default: group = .default, mask = .all
│        If using custom groups, verify mask includes the other group
│
├─ Is the physics mode correct?
│   ├─ Two .static bodies → Never collide (both immovable)
│   ├─ .dynamic + .static → Correct (common setup)
│   ├─ .dynamic + .dynamic → Both move on collision
│   └─ .kinematic + .dynamic → Kinematic pushes dynamic
│
├─ Is the collision shape appropriate?
│   └─ CHECK → .showPhysics debug option
│        Shape may be too small, offset, or wrong type
│
└─ Are entities on different anchors?
    └─ CHECK → "By default, physics bodies and colliders affect only
         entities that share the same anchor" (AnchorEntity docs)
         Move entities under the same anchor for physics interaction
```

---

## Symptom 7: Multiplayer Sync Issues

```
Entities not appearing on other devices
│
├─ Was synchronization turned off?
│   └─ CHECK → Every entity starts with a SynchronizationComponent.
│        If code set entity.synchronization = nil, restore it:
│        entity.synchronization = SynchronizationComponent()
│
├─ Is the MultipeerConnectivityService set up?
│   └─ CHECK → Assign it to the scene, with a connected MCSession:
│        arView.scene.synchronizationService =
│            try MultipeerConnectivityService(session: mcSession)
│
├─ Are custom components Codable?
│   └─ NO → Non-Codable components don't sync
│        struct MyComponent: Component, Codable { ... }
│
├─ Does the entity have an owner?
│   └─ CHECK → Only the owner can modify synced properties
│        Request ownership before modifying:
│        entity.requestOwnership { result in ... }
│
└─ Is the entity anchored?
    └─ CHECK → Unanchored entities may not sync position correctly
         Use a shared world anchor for reliable positioning
```

---

## Common Mistakes

| Mistake | Fix |
|---------|-----|
| No CollisionComponent on interactive entity | `entity.generateCollisionShapes(recursive: true)` |
| Missing InputTargetComponent on visionOS | Add `InputTargetComponent()` |
| Gesture on wrong view (not RealityView) | Attach `.gesture()` to `RealityView` |
| Entity scale wrong for USD model | Check units: meters vs centimeters |
| Adding lights to fix a solid black model | Check `baseColor` and textures first; iOS and visionOS already light PBR materials. Add `DirectionalLightComponent` only when the scene is too dark or flat |
| Storing entity refs in System | Query with `EntityQuery` each frame |
| Components not registered | Call `registerComponent()` in app init |
| Systems not registered | Call `registerSystem()` before scene load |
| Physics across different anchors | Put interacting entities under same anchor |
| Calling generateCollisionShapes every frame (slows every frame) | Call once during setup |
| Soft shadows not appearing despite `lightSize` `OS27` | `Shadow.quality` must be `.medium` or `.high` — `.low` always renders hard shadows |
| Treating `computePath` nil and empty alike `OS27` | nil = no valid path exists; empty array = already at destination |
| `import RealityCoreRenderer` / `ShaderGraph` / `RealityCoreDeformation` / `RealityCoreTextureProcessing` `OS27` | Hard compile error ("implementation detail of 'RealityKit'"). Use `import RealityKit`. Note `import ComputeGraph` **is** correct — it is a real framework |
| Autocompleted `LowLevelMesh` where `LowLevelMeshResource` was meant (or the reverse) `OS27` | Near-identical names, unrelated APIs. `LowLevelMesh` feeds a `MeshResource` (`MeshResource(from:)`) on an entity's `ModelComponent`; the 27 `*Resource` types belong to the standalone renderer, which has no entities |
| `try graph.validate()` on a `ShaderGraph` `OS27` | `validate()` returns `Bool`, not throws. Ignoring the result accepts a broken graph silently |

---

## Diagnostic Quick Reference

| Symptom | First Check |
|---------|-------------|
| Not visible | Has ModelComponent? Scale > 0? Async load resolved before add? |
| No gesture response | `.showPhysics` shows a shape? (no shape = no CollisionComponent) |
| Not tracking | Anchor type matches environment? |
| Frame drops | `.showStatistics`: CPU or GPU limited? Draw calls? |
| Renders black / too dark | Material `baseColor` and textures? (iOS and visionOS light PBR by default, so black isn't a missing light) |
| No collision | Same anchor? Both have CollisionComponent? `.dynamic`+`.static`? |
| No sync | `synchronizationService` assigned? Codable? |
| Sim OK, device crash | Metal features? Texture format? |

---

## Symptom 8: Works in Simulator, Crashes on Device

Often mistaken for a bad model file. Work through these before changing the asset.

```
Q1: Is the crash a Metal error (MTLCommandBuffer, shader compilation)?
├─ YES → Simulator translates Metal calls to the Mac's GPU and exposes
│   Apple-family-2-level capabilities; the device runs its own Apple GPU
│   Common causes:
│   - Custom Metal shaders with unsupported features
│   - Texture formats not supported on device GPU
│   - Exceeding device texture size limits
│   Fix: Check device GPU family, use supported formats
│
└─ NO → Check next

Q2: Is it an out-of-memory crash?
├─ YES → Simulator runs in the Mac's memory, so it doesn't show the device's limit
│   Common: Large USDZ files with uncompressed textures
│   Fix: Compress textures, reduce polygon count, use LOD
│   Estimate: uncompressed bytes = channels × width × height × 4/3,
│   so one 2048×2048 RGBA texture takes about 22 MB
│
└─ NO → Check next

Q3: Is it an AR-related crash (camera, tracking)?
├─ YES → Simulator has no real camera/sensors
│   Fix: Test AR features on device only, use simulator for UI/layout
│
└─ NO → Check device capabilities
    - LiDAR for scene reconstruction
    - TrueDepth for face tracking
```

---

## Resources

**WWDC**: 2019-603, 2019-605, 2023-10080, 2024-10103, 2026-279

**Docs**: /realitykit, /realitykit/entity, /realitykit/collisioncomponent, /realitykit/physicsbodycomponent

**Skills**: axiom-graphics (skills/realitykit.md), axiom-graphics (skills/realitykit-ref.md)
