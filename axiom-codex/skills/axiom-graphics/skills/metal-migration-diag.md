
# Metal Migration Diagnostics

Systematic diagnosis for common Metal porting issues.

## When to Use This Diagnostic Skill

Use this skill when:
- Screen is black after porting to Metal
- Shaders fail to compile in Metal
- Colors or coordinates are wrong
- Performance is worse than the original
- Rendering artifacts appear
- Camera or video frames need a Metal texture (`CVOpenGLESTextureCache` replacement)
- App crashes during GPU work

## Mandatory First Step: Enable Metal Validation

**Time cost**: 30 seconds setup vs hours of blind debugging

Before ANY debugging, enable Metal validation:

```
Xcode → Edit Scheme → Run → Diagnostics
✓ Metal API Validation
✓ Metal Shader Validation
Xcode → Edit Scheme → Run → Options
  GPU Frame Capture: Automatically (the default when the target links Metal)
```

Most Metal bugs produce clear validation errors. If you're debugging without validation enabled, **stop and enable it first**.

## Symptom 1: Black Screen

### Decision Tree

```
Black screen after porting
│
├─ Are there Metal validation errors in console?
│   └─ YES → Fix validation errors first (see below)
│
├─ Is the render pass descriptor valid?
│   ├─ Check: view.currentRenderPassDescriptor != nil
│   ├─ Check: drawable = view.currentDrawable != nil
│   └─ FIX: Ensure MTKView.device is set, view is on screen
│
├─ Is the pipeline state created?
│   ├─ Check: makeRenderPipelineState doesn't throw
│   └─ FIX: Check shader function names match library
│
├─ Are draw calls being issued?
│   ├─ Add: encoder.label = "Main Pass" for frame capture
│   └─ DEBUG: GPU Frame Capture → verify draw calls appear
│
├─ Are resources bound?
│   ├─ Check: setVertexBuffer, setFragmentTexture called
│   └─ FIX: Metal requires explicit binding every frame
│
├─ Is the vertex data correct?
│   ├─ DEBUG: GPU Frame Capture → inspect vertex buffer
│   └─ FIX: Check buffer offsets, vertex count
│
├─ Are coordinates in Metal's range?
│   ├─ Metal NDC: X [-1,1], Y [-1,1], Z [0,1]
│   ├─ OpenGL NDC: X [-1,1], Y [-1,1], Z [-1,1]
│   └─ FIX: Adjust projection matrix or vertex shader
│
└─ Is clear color set?
    ├─ MTKView's default clear color is (0,0,0,1) — opaque black, so a pass
    │   that clears and draws nothing looks exactly like this bug
    └─ FIX: Set view.clearColor to a debug color to tell "nothing drawn" from "drew black"
```

### Common Fixes

**Missing Drawable**:
```swift
// BAD: Drawing before view is ready
override func viewDidLoad() {
    draw()  // metalView.currentDrawable is nil
}

// GOOD: Wait for delegate callback
func draw(in view: MTKView) {
    guard let drawable = view.currentDrawable else { return }
    // Safe to draw
}
```

**Wrong Function Names**:
```swift
// BAD: Function name doesn't match .metal file
descriptor.vertexFunction = library.makeFunction(name: "vertexMain")
// .metal file has: vertex VertexOut vertexShader(...)

// GOOD: Names must match exactly
descriptor.vertexFunction = library.makeFunction(name: "vertexShader")
```

**Missing Resource Binding**:
```swift
// BAD: Assumed state persists like OpenGL
encoder.setRenderPipelineState(pso)
encoder.drawPrimitives(...)  // No buffers bound!

// GOOD: Bind everything explicitly
encoder.setRenderPipelineState(pso)
encoder.setVertexBuffer(vertexBuffer, offset: 0, index: 0)
encoder.setVertexBytes(&uniforms, length: uniformsSize, index: 1)
encoder.setFragmentTexture(texture, index: 0)
encoder.drawPrimitives(...)
```

**Time cost**: GPU Frame Capture diagnosis: 5-10 min. Guessing without tools: 1-4 hours.

## Symptom 2: Shader Compilation Errors

### Decision Tree

```
Shader fails to compile
│
├─ "use of undeclared identifier 'texture'"
│   └─ GLSL texture() → MSL tex.sample(sampler, uv)
│       FIX: Texture sampling is a method, needs sampler
│
├─ "unknown type name 'vec4'" or "use of undeclared identifier 'vec4'"
│   └─ GLSL vec4 → MSL float4
│       FIX: See type mapping table in metal-migration-ref
│
├─ "use of undeclared identifier" (any other name)
│   ├─ GLSL-only name (mod, inversesqrt, texture2D)? Fails even with metal_stdlib
│   │   └─ FIX: See Common Conversions below or metal-migration-ref GLSL Function Mappings
│   ├─ Check: #include <metal_stdlib>
│   ├─ Check: using namespace metal;
│   └─ FIX: Standard functions need metal_stdlib
│
├─ "no matching constructor for initialization of 'float4'"
│   ├─ GLSL: vec4(vec3, float) works
│   ├─ MSL: float4(float3, float) works
│   └─ Check: Component counts add up and argument types match
│
├─ "'attribute' attribute parameter is out of bounds: must be between 0 and 30"
│   ├─ FIX: [[attribute(N)]] takes 0–30
│   └─ Also check: each [[attribute(N)]] has a configured vertexDescriptor.attributes[N]
│
├─ "'buffer' attribute parameter is out of bounds: must be between 0 and 30"
│   └─ FIX: Metal has 31 buffer bindings per stage, [[buffer(0)]]–[[buffer(30)]]
│
└─ "cannot initialize a variable of type 'thread float3' ..."
    ├─ MSL does not truncate vectors implicitly (scalar int↔float converts fine)
    └─ FIX: Swizzle explicitly: float3 v = c.xyz
```

### Common Conversions

```metal
// GLSL
vec4 color = texture(sampler2D, uv);

// MSL — texture and sampler are separate
float4 color = tex.sample(samp, uv);

// GLSL — mod() for floats
float x = mod(y, z);

// MSL — fmod() truncates, so it differs from mod() for negative operands;
// this form matches GLSL mod() exactly
float x = y - z * floor(y / z);

// GLSL — atan(y, x)
float angle = atan(y, x);

// MSL — atan2(y, x)
float angle = atan2(y, x);

// GLSL — inversesqrt
float invSqrt = inversesqrt(x);

// MSL — rsqrt
float invSqrt = rsqrt(x);
```

**Time cost**: With conversion table: 2-5 min per shader. Without: 15-30 min per shader.

## Symptom 3: Wrong Colors or Coordinates

### Decision Tree

```
Rendering looks wrong
│
├─ Image is upside down
│   ├─ Cause: Metal's texture origin is top-left, OpenGL's bottom-left (NDC Y is the same)
│   ├─ FIX at ONE layer only — don't double-flip (two flips = no flip)
│   ├─ FIX (texture load): MTKTextureLoader .origin: .bottomLeft
│   ├─ FIX (UV): uv.y = 1.0 - uv.y in fragment shader
│   └─ FIX (vertex shader, full-screen or render-to-texture passes only): pos.y = -pos.y — then RECONCILE winding (see below)
│
├─ Image is mirrored
│   ├─ Cause: Winding order or cull mode wrong
│   ├─ FIX: encoder.setFrontFacing(.counterClockwise)
│   └─ FIX: encoder.setCullMode(.back) or .none to test
│
├─ Colors are swapped (red/blue)
│   ├─ Cause: Pixel format mismatch
│   ├─ Check: .bgra8Unorm vs .rgba8Unorm
│   └─ FIX: Match texture pixel format to data format
│
├─ Colors are washed out / too bright
│   ├─ Cause: sRGB vs linear color space
│   ├─ Check: Using .bgra8Unorm_srgb for sRGB textures?
│   └─ FIX: Use _srgb format variants for gamma-correct rendering
│
├─ Depth fighting / z-fighting
│   ├─ Cause: NDC Z range difference
│   ├─ OpenGL: Z in [-1, 1]
│   ├─ Metal: Z in [0, 1]
│   └─ FIX: Adjust projection matrix for Metal's Z range
│
├─ Objects clipped incorrectly
│   ├─ Cause: Near/far plane or viewport
│   ├─ Check: Viewport size matches drawable size
│   └─ FIX: encoder.setViewport(MTLViewport(...))
│
└─ Transparency wrong
    ├─ Cause: Blend state not configured
    ├─ FIX: pipelineDescriptor.colorAttachments[0].isBlendingEnabled = true
    └─ FIX: Set sourceRGBBlendFactor, destinationRGBBlendFactor
```

### Coordinate System Fix

A naive port renders clipped because OpenGL's NDC Z is `[-1, 1]` while Metal's is `[0, 1]`. Reusing an OpenGL projection matrix clips everything nearer than about twice the near-plane distance (the near half of its NDC depth range). Use a Metal-correct matrix:

```swift
// Metal-correct perspective: Z range [0, 1], +Z forward, column-major.
// simd_float4x4(columns:) — clipPos = matrix * float4(x, y, z, 1).
func metalPerspectiveProjection(fovY: Float, aspect: Float, near: Float, far: Float) -> simd_float4x4 {
    let yScale = 1.0 / tan(fovY * 0.5)
    let xScale = yScale / aspect
    let zRange = far - near

    return simd_float4x4(columns: (
        SIMD4<Float>(xScale, 0, 0, 0),
        SIMD4<Float>(0, yScale, 0, 0),
        SIMD4<Float>(0, 0, far / zRange, 1),       // Metal Z: [0, 1]
        SIMD4<Float>(0, 0, -near * far / zRange, 0)
    ))
}
```

#### Fix Y at ONE layer — don't double-flip

The image is upside-down because Metal's texture origin is top-left where OpenGL's is bottom-left; clip-space and NDC Y point up in both APIs. Pick exactly ONE place to correct it:

- Texture sampling: `MTKTextureLoader` `.origin: .bottomLeft`, or `uv.y = 1.0 - uv.y`
- Geometry (full-screen or render-to-texture passes only): negate Y in the projection (`yScale` → `-yScale`) or `pos.y = -pos.y`. On a textured 3D mesh this turns the scene upside down and leaves each texture flipped on its face

Applying a flip in two layers cancels out (two flips = no flip) and you're back where you started, chasing a bug that isn't there. Flip once, in the layer you control most cleanly.

#### Reconcile winding after a geometry Y-flip

Flipping geometry Y reverses triangle winding, so back-face culling now culls the faces you want to keep — the model looks inside-out or vanishes. Reconcile the cull state with the flip:

```swift
// After flipping Y in clip space, the apparent winding reverses.
encoder.setFrontFacing(.counterClockwise)  // match your data's winding
encoder.setCullMode(.back)
// Debugging tip: set .cullMode(.none) first to confirm geometry is present,
// THEN restore culling and adjust frontFacing.
```

A texture/UV flip does NOT change winding — only a geometry flip does. This is why fixing the upside-down image at the texture layer avoids the winding problem entirely.

**Time cost**: With GPU Frame Capture texture inspection: 5-10 min. Double-flip / winding guessing: 1-2 hours.

## Symptom 4: Performance Regression

### Decision Tree

```
Performance worse than OpenGL
│
├─ Enabling validation?
│   ├─ API Validation costs a little CPU (Apple: "small, but measurable")
│   ├─ Shader Validation instruments every GPU function: slower GPU work and shader compiles
│   ├─ GPU Frame Capture also costs CPU (Apple: "tiny, but measurable"); set it to Disabled
│   └─ FIX: Measure with API Validation, Shader Validation and GPU Frame Capture off; keep them on for debug runs
│
├─ Creating resources every frame?
│   ├─ BAD: device.makeBuffer() in draw()
│   └─ FIX: Create buffers once, reuse with triple buffering
│
├─ Creating pipeline state every frame?
│   ├─ BAD: makeRenderPipelineState() in draw()
│   └─ FIX: Create PSO once at init, store as property
│
├─ Too many draw calls?
│   ├─ DEBUG: GPU Frame Capture → count draw calls
│   └─ FIX: Batch geometry, use instancing, indirect draws
│
├─ GPU-CPU sync stalls?
│   ├─ DEBUG: Metal System Trace → look for stalls
│   ├─ Cause: waitUntilCompleted() blocks CPU
│   └─ FIX: Triple buffering with semaphore
│
├─ Inefficient buffer updates?
│   ├─ BAD: Recreating buffer to update
│   └─ FIX: buffer.contents().copyMemory() for dynamic data
│
├─ Wrong storage mode?
│   ├─ .shared: Good for small dynamic data
│   ├─ .private: Good for static GPU-only data
│   └─ FIX: Use .private for geometry that doesn't change
│
└─ Missing Metal-specific optimizations?
    ├─ Argument buffers reduce binding overhead
    ├─ Indirect draws reduce CPU work
    └─ See WWDC sessions on Metal optimization
```

### Triple Buffering Pattern

```swift
class TripleBufferedRenderer {
    static let maxInflightFrames = 3

    let inflightSemaphore = DispatchSemaphore(value: maxInflightFrames)
    var uniformBuffers: [MTLBuffer] = []
    var currentBufferIndex = 0

    init(device: MTLDevice) {
        for _ in 0..<Self.maxInflightFrames {
            let buffer = device.makeBuffer(length: uniformsSize, options: .storageModeShared)!
            uniformBuffers.append(buffer)
        }
    }

    func draw(in view: MTKView) {
        // Wait for a buffer to be available
        inflightSemaphore.wait()

        let buffer = uniformBuffers[currentBufferIndex]
        // Safe to write — GPU is done with this buffer
        memcpy(buffer.contents(), &uniforms, uniformsSize)

        let commandBuffer = commandQueue.makeCommandBuffer()!

        // Signal when GPU is done
        commandBuffer.addCompletedHandler { [weak self] _ in
            self?.inflightSemaphore.signal()
        }

        // ... encode and commit

        currentBufferIndex = (currentBufferIndex + 1) % Self.maxInflightFrames
    }
}
```

**Time cost**: Metal System Trace diagnosis: 15-30 min. Guessing: hours.

## Symptom 5: Camera or Video Texture Interop

Porting camera/video drove your original GL-ES code if you used `CVOpenGLESTextureCache` to wrap `CVPixelBuffer` frames. Metal's equivalent is `CVMetalTextureCache`. This is the most common GL-ES → Metal migration driver and has no GLKView/MTKView shortcut — the cache APIs map one-to-one but the YUV and lifetime rules trip everyone.

### API Mapping

| OpenGL ES | Metal |
|-----------|-------|
| `CVOpenGLESTextureCacheCreate` | `CVMetalTextureCacheCreate` |
| `CVOpenGLESTextureCacheCreateTextureFromImage` | `CVMetalTextureCacheCreateTextureFromImage` |
| `CVOpenGLESTextureGetName` | `CVMetalTextureGetTexture` |
| `CVOpenGLESTextureCacheFlush` | `CVMetalTextureCacheFlush` |

### Single-Plane BGRA

When the capture output is `kCVPixelFormatType_32BGRA`, you get one `MTLTexture`:

```swift
var cache: CVMetalTextureCache!
CVMetalTextureCacheCreate(nil, nil, device, nil, &cache)

func texture(from pixelBuffer: CVPixelBuffer) -> CVMetalTexture? {
    let width = CVPixelBufferGetWidth(pixelBuffer)
    let height = CVPixelBufferGetHeight(pixelBuffer)
    var cvTexture: CVMetalTexture?
    CVMetalTextureCacheCreateTextureFromImage(
        nil, cache, pixelBuffer, nil,
        .bgra8Unorm, width, height, 0, &cvTexture)
    return cvTexture  // MUST retain — see lifetime rule
}

let metalTexture = CVMetalTextureGetTexture(cvTexture!)
encoder.setFragmentTexture(metalTexture, index: 0)
```

### YUV Bi-Planar (the common case)

`AVCaptureVideoDataOutput`'s default format follows the session preset, so request `kCVPixelFormatType_420YpCbCr8BiPlanarFullRange` in `videoSettings` explicitly (the shader below assumes full range; `...VideoRange` needs a different matrix). It has two planes. Create one `MTLTexture` per plane and convert in the fragment shader — there is no single combined texture:

| Plane | Index | Pixel format | Contents |
|-------|-------|--------------|----------|
| Luma (Y) | 0 | `.r8Unorm` | full-resolution brightness |
| Chroma (CbCr) | 1 | `.rg8Unorm` | half-resolution color, two channels |

```swift
// Luma plane 0
CVMetalTextureCacheCreateTextureFromImage(
    nil, cache, pixelBuffer, nil, .r8Unorm,
    CVPixelBufferGetWidthOfPlane(pixelBuffer, 0),
    CVPixelBufferGetHeightOfPlane(pixelBuffer, 0), 0, &lumaCV)

// Chroma plane 1
CVMetalTextureCacheCreateTextureFromImage(
    nil, cache, pixelBuffer, nil, .rg8Unorm,
    CVPixelBufferGetWidthOfPlane(pixelBuffer, 1),
    CVPixelBufferGetHeightOfPlane(pixelBuffer, 1), 1, &chromaCV)
```

```metal
// Fragment shader — YCbCr (BT.601 full-range) to RGB
constant float4x4 ycbcrToRGB = float4x4(
    float4( 1.0000,  1.0000,  1.0000, 0.0),
    float4( 0.0000, -0.3441,  1.7720, 0.0),
    float4( 1.4020, -0.7141,  0.0000, 0.0),
    float4(-0.7010,  0.5291, -0.8860, 1.0));

fragment float4 cameraFrag(VertexOut in [[stage_in]],
                           texture2d<float> luma [[texture(0)]],
                           texture2d<float> chroma [[texture(1)]],
                           sampler s [[sampler(0)]]) {
    float y = luma.sample(s, in.uv).r;
    float2 cbcr = chroma.sample(s, in.uv).rg;
    return ycbcrToRGB * float4(y, cbcr, 1.0);
}
```

### CVMetalTexture Lifetime Rule

**Retain the `CVMetalTexture` (not just the `MTLTexture`) until the command buffer that uses it completes.** The `MTLTexture` returned by `CVMetalTextureGetTexture` is a view into the cache-managed `IOSurface`; if the `CVMetalTexture` deallocates while the GPU is reading it, you get corrupt frames or `EXC_BAD_ACCESS`. This is the camera-interop equivalent of Symptom 6's resource-lifetime rule.

```swift
// BAD: CVMetalTexture released at end of scope — GPU may still read it
let mtl = CVMetalTextureGetTexture(makeTexture(from: pixelBuffer)!)
encoder.setFragmentTexture(mtl, index: 0)
commandBuffer.commit()

// GOOD: hold the CVMetalTexture(s) until completion
let lumaCV = makeLuma(from: pixelBuffer)
let chromaCV = makeChroma(from: pixelBuffer)
encoder.setFragmentTexture(CVMetalTextureGetTexture(lumaCV!), index: 0)
encoder.setFragmentTexture(CVMetalTextureGetTexture(chromaCV!), index: 1)
commandBuffer.addCompletedHandler { _ in
    _ = lumaCV   // retained until GPU done
    _ = chromaCV
}
commandBuffer.commit()
```

Call `CVMetalTextureCacheFlush(cache, 0)` periodically — once per frame after committing is a common cadence. The header says the call "must be made periodically" for the cache's housekeeping; textures also age out after one second by default (`kCVMetalTextureCacheMaximumTextureAgeKey`), and flushing forces that eviction.

**Time cost**: Lifetime/format bugs here look like intermittent corruption — 1-3 hours of guessing vs minutes once you know the two-plane + retain rules.

## Symptom 6: Crashes During GPU Work

### Decision Tree

```
App crashes during rendering
│
├─ EXC_BAD_ACCESS in Metal framework
│   ├─ Cause: Accessing released resource
│   ├─ Check: Buffer/texture retained during GPU use
│   └─ FIX: Keep strong references until command buffer completes
│
├─ "Execution of the command buffer was aborted"
│   ├─ Cause: GPU timeout (>10 sec on iOS)
│   ├─ Check: Infinite loop in shader?
│   └─ FIX: Add early exit conditions, reduce work
│
├─ "-[MTLDebugRenderCommandEncoder validateDrawCallWithArray:...]"
│   ├─ Cause: Validation caught misuse
│   └─ FIX: Read the validation message — it tells you exactly what's wrong
│
├─ "Fragment shader writes to non-existent render target"
│   ├─ Cause: Shader returns color but no color attachment
│   └─ FIX: Configure colorAttachments[0].pixelFormat
│
├─ Crash in shader (SIGABRT)
│   ├─ Cause: Out-of-bounds buffer access
│   ├─ DEBUG: Enable shader validation
│   └─ FIX: Check array bounds, buffer sizes
│
└─ Device disconnected / GPU restart
    ├─ Cause: Severe GPU hang
    ├─ Check: Infinite loop or massive overdraw
    └─ FIX: Simplify shader, reduce draw complexity
```

### Resource Lifetime Fix

```swift
// BAD: Buffer released before GPU finishes
func draw(in view: MTKView) {
    let buffer = device.makeBuffer(...)  // Created here
    encoder.setVertexBuffer(buffer, ...)
    commandBuffer.commit()
    // buffer released at end of scope — GPU still using it!
}

// GOOD: Keep reference until completion
class Renderer {
    var currentBuffer: MTLBuffer?  // Strong reference

    func draw(in view: MTKView) {
        currentBuffer = device.makeBuffer(...)
        encoder.setVertexBuffer(currentBuffer!, ...)
        commandBuffer.addCompletedHandler { [weak self] _ in
            // Safe to release now
            self?.currentBuffer = nil
        }
        commandBuffer.commit()
    }
}
```

## Debugging Tools Quick Reference

### GPU Frame Capture

```
Debug bar → Metal Capture button → choose a scope and count → Capture
```

**Use for**:
- Inspecting buffer contents
- Viewing intermediate textures
- Checking draw call sequence
- Debugging shader variable values
- Understanding why something isn't rendering

### Metal System Trace (Instruments)

```
Instruments → Metal System Trace template
```

**Use for**:
- GPU/CPU timeline analysis
- Finding synchronization stalls
- Measuring encoder/buffer overhead
- Identifying bottlenecks

### Shader Debugger

```
GPU Frame Capture → select the draw call → Shader Debugger button → Debug in the Vertex or Fragment tab
```

**Use for**:
- Step through shader execution
- Inspect variable values per pixel/vertex
- Find logic errors in shaders

### Validation Messages

Most validation messages include:
- What went wrong
- Which resource/state
- What the expected value was

**Always read the full message** — it usually tells you exactly how to fix the problem.

## Diagnostic Checklist

When something doesn't work:

- [ ] **Metal validation enabled?** (Most bugs produce validation errors)
- [ ] **GPU Frame Capture available?** (Visual debugging is fastest)
- [ ] **Console error messages?** (Read them fully)
- [ ] **Resources bound?** (Metal requires explicit binding)
- [ ] **Coordinates correct?** (Y-flip ONCE, NDC Z [0,1], winding after flip)
- [ ] **Pipeline state created successfully?** (Check for throw)
- [ ] **Drawable available?** (View must be on screen)
- [ ] **Camera frames: CVMetalTexture retained?** (Until command buffer completes; flush the cache periodically)

## Resources

**WWDC**: 2019-00611, 2020-10602, 2020-10603

**Docs**: /xcode/metal-debugger, /xcode/capturing-a-metal-workload-in-xcode, /xcode/validating-your-apps-metal-api-usage

**Skills**: axiom-graphics (skills/metal-migration.md), axiom-graphics (skills/metal-migration-ref.md)
