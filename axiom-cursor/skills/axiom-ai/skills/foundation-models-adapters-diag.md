
# Foundation Models Custom Adapter Diagnostics

> **First diagnostic on a 27 build: the adapter runtime is obsoleted in 27.0.** If the failure is a compile error (`'Adapter' is unavailable in iOS`, with the note `'Adapter' was obsoleted in iOS 27.0`; likewise `'init(name:)' is unavailable in iOS`) or the adapter silently never loads on a 27 device, the cause is the obsoletion, not a bug — `SystemLanguageModel.Adapter` and friends are `deprecated: 26.4, obsoleted: 27.0` (iOS/iPadOS/macOS/visionOS) with no replacement in the 27 SDK. The runtime patterns below apply only to 26.x deployments. See `axiom-ai (skills/foundation-models-adapters.md)` for the 27 pivot.

## Overview

Adapter-specific failure modes — distinct from base Foundation Models failures covered in `axiom-ai (skills/foundation-models-diag.md)`. **Core principle**: most adapter failures are toolkit setup mismatches, per-base-model-version compatibility breakage, or training-data schema gaps — not framework bugs. For decision discipline see `axiom-ai (skills/foundation-models-adapters.md)`; for the API and toolkit reference see `axiom-ai (skills/foundation-models-adapters-ref.md)`.

---

## Red Flags

If any of these appear, treat as adapter-specific, not generic Foundation Models:

- `SystemLanguageModel.Adapter.AssetError.compatibleAdapterNotFound` at runtime
- `SystemLanguageModel.Adapter.AssetError.invalidAdapterName` at load
- Adapter accuracy regression after an OS minor update
- Tool calls work for the base model but never fire from the adapter
- Trivial user prompts consume disproportionate context window
- `ModuleNotFoundError: coremltools.libmilstoragepython` during export
- `BAErrorCode.downloadBackgroundActivityProhibited` during adapter download
- Entitlement-related load failure in production (works in development)

---

## Mandatory First Steps

Before changing any code, capture:

```swift
// 1. Adapter compatibility for current device
let name = "my_adapter"
let ids = SystemLanguageModel.Adapter.compatibleAdapterIdentifiers(name: name)
print("Compatible variant count: \(ids.count)")
print("Variants: \(ids)")
// Record: empty array? non-empty? which IDs?

// 2. Asset pack state for the expected variant
if let preferredID = ids.first {
    let pack = try await AssetPackManager.shared.assetPack(withID: preferredID)
    let status = try await AssetPackManager.shared.status(relativeTo: pack)
    print("Pack status: \(status)")
}
// status(relativeTo:) needs 26.4 (deployment target or an `if #available` check); otherwise
// call status(ofAssetPackWithID: preferredID), which 26.4 deprecates in its favor.
// Record: downloadAvailable / updateAvailable / downloading / downloaded / upToDate / outOfDate / obsolete?

// 3. Base model availability (rule out non-adapter issue)
let availability = SystemLanguageModel.default.availability
print("Base availability: \(availability)")
// Record: available / unavailable(reason)?
```

For toolkit-setup failures (export errors, missing modules) on the developer Mac:

```bash
python --version          # 3.11 or 3.12; 3.13+ breaks export (Pattern 9)
which python              # MUST be inside the active conda/venv env
python -c "import coremltools; print(coremltools.__version__)"
                          # Must succeed; record version
uname -sm                 # Darwin arm64 or Linux x86_64; Linux arm64 breaks export (Pattern 9)
```

---

## Decision Tree

```
Adapter problem?
│
├─ Adapter won't load
│  ├─ AssetError.compatibleAdapterNotFound → Pattern 1
│  ├─ AssetError.invalidAdapterName → Pattern 2
│  ├─ AssetError.invalidAsset → Pattern 3
│  └─ Entitlement-related crash on production build → Pattern 4
│
├─ Background Assets download fails
│  └─ Pattern 5 (cross-references axiom-integration)
│
├─ Adapter loads but behaves wrong
│  ├─ Tool calls never fire → Pattern 6
│  ├─ Context window over-consumed by trivial prompts → Pattern 7
│  └─ Accuracy regressed after OS update → Pattern 8
│
├─ Draft model stops speeding up inference (not macOS)
│  └─ Pattern 10 (draft-model compilation rate-limited: 3/app/day)
│
├─ Toolkit / export fails
│  └─ Pattern 9 (coremltools / Python version)
│
└─ Generic @Generable schema issues (recursive types, Playgrounds macro)
   └─ Cross-reference to axiom-ai (skills/foundation-models-diag.md) Patterns 6a-6c
```

---

## Diagnostic Patterns

### Pattern 1: `compatibleAdapterNotFound` at Runtime

**Symptom**:

```
SystemLanguageModel.Adapter.AssetError.compatibleAdapterNotFound
```

`SystemLanguageModel.Adapter(name:)` throws it when no asset pack for a compatible identifier has been downloaded. `compatibleAdapterIdentifiers(name:)` does not detect this: it only names the identifiers the current base model accepts, and the SDK guarantees the result is non-empty on devices that support Apple Intelligence — whether or not you uploaded that variant.

**Causes**. Check the device's OS first: on 27 or later it's cause 3, and no upload fixes it. Then work down the list:

1. No asset pack was uploaded for the identifier this device's system model accepts
2. Asset pack containing the matching variant has not yet downloaded (`AssetPack.Status == .downloadAvailable`)
3. The device runs a system model that toolkit 26.0.0 doesn't cover — Apple's last toolkit, not compatible with 27 and later — so no variant can exist for it
4. Apple-hosted asset pack still in App Store review

**Diagnosis**:

```swift
let ids = SystemLanguageModel.Adapter.compatibleAdapterIdentifiers(name: name)
if ids.isEmpty {
    // Not an upload problem: the SDK guarantees a non-empty result on devices that
    // support Apple Intelligence, so check the base model instead
    print("No compatible identifiers; base model: \(SystemLanguageModel.default.availability)")
} else {
    let preferredID = ids[0]
    // Throws ManagedBackgroundAssetsError.assetPackNotFound when no pack has this ID —
    // Case 1, 3 or 4: no variant trained, uploaded or approved for this base model
    let pack = try await AssetPackManager.shared.assetPack(withID: preferredID)
    // Case 2 — the variant exists but may not be local.
    // status(relativeTo:) needs 26.4 (deployment target or an `if #available` check); otherwise use status(ofAssetPackWithID:).
    let status = try await AssetPackManager.shared.status(relativeTo: pack)
    print("Variant exists but status: \(status)")
}
```

**Fix**:

- For `assetPackNotFound` on the preferred identifier: if you trained with 26.0.0 but never uploaded a pack under this identifier, upload it. If the device's system model is one 26.0.0 doesn't cover, no toolkit exists to train for it: the base-model fallback or a feature refusal is the permanent path on that device.
- For a pending download: ensure local availability before consuming.

```swift
guard let preferredID = ids.first else {
    // Fall back to base model
    let session = LanguageModelSession()
    return session
}

let pack = try await AssetPackManager.shared.assetPack(withID: preferredID)
// ensureLocalAvailability(of:requireLatestVersion:) needs 26.4 (deployment target or an `if #available`
// check); otherwise call ensureLocalAvailability(of:) (single-arg), which 26.4 deprecates in its favor.
try await AssetPackManager.shared.ensureLocalAvailability(of: pack, requireLatestVersion: false)
let adapter = try SystemLanguageModel.Adapter(name: name)
```

There is no retrain path for a system model 26.0.0 doesn't cover.

---

### Pattern 2: Invalid Adapter Name (Usually a Hyphen)

**Symptom**:

```
SystemLanguageModel.Adapter.AssetError.invalidAdapterName
```

Adapter fails to load at `SystemLanguageModel.Adapter(name:)` despite a present, downloaded asset pack. A hyphenated name can also surface as `compatibleAdapterNotFound`, or stop the toolkit's export step.

**Cause**:

The full identifier is `fmadapter-{name}-{variant}`, and Apple supports only identifiers that match `/fmadapter-\w+-\w+/`: letters, digits and underscores in the name. The export tool enforces this. Which runtime error you see varies, so check the name first rather than relying on the error case.

**Diagnosis**:

Inspect the adapter name passed to the toolkit's `--adapter-name` flag and at the Swift call site:

```swift
let adapter = try SystemLanguageModel.Adapter(name: "my-summarizer")
// ❌ Hyphen in the name isn't supported
```

**Fix**:

Re-export with underscores:

```bash
python -m export.export_fmadapter \
    --checkpoint checkpoints/run_001/adapter-final.pt \
    --adapter-name my_summarizer \
    --output-dir exports/
```

Re-upload the asset pack with the new ID. Update Swift call sites to use the underscored name.

✅ Valid: `my_summarizer`, `restaurant_summary_v2`
❌ Invalid: `my-summarizer`, `restaurant-summary`

This is a re-export, not a retrain.

---

### Pattern 3: `invalidAsset` (Corrupted or Schema-Incompatible Pack)

**Symptom**:

```
SystemLanguageModel.Adapter.AssetError.invalidAsset
```

The asset pack downloaded successfully but the framework rejects it at load time.

**Causes**:

1. Toolkit `export/` folder was modified (check this first — see `axiom-ai (skills/foundation-models-adapters-ref.md)`)
2. Adapter trained with a removed beta toolkit (0.1.0 or 0.2.0) instead of 26.0.0
3. Asset pack files corrupted in upload pipeline
4. Adapter package missing required metadata files

**Diagnosis**:

```bash
# Check the export folder is unmodified
diff -r toolkit-26.0.0/export/ working-toolkit/export/
```

**Fix**:

1. Restore unmodified `export/` from the toolkit archive
2. Re-export the adapter
3. Re-upload the asset pack
4. If a beta toolkit trained it, retrain with 26.0.0. No toolkit exists for 27 and later, so fall back to the base model there

Only cause 2 needs a retrain; the others need a re-export or a re-upload.

---

### Pattern 4: Entitlement Missing (Production Load Failure)

**Symptom**:

Adapter loads in development builds but fails in production / TestFlight / App Store with an entitlement-related error.

**Cause**:

`com.apple.developer.foundation-model-adapter` is required for deployment but is **not** required for local training or development testing. The entitlement must be:

1. Requested by the Account Holder via Apple's developer portal
2. Granted by Apple
3. Included in the provisioning profile used to sign the production build

**Diagnosis**:

```bash
# Inspect the entitlements in the signed production .ipa or .xcarchive
codesign -d --entitlements - /path/to/YourApp.app
# Look for com.apple.developer.foundation-model-adapter
```

If the key is absent, the entitlement is missing from the profile.

**Fix**:

1. Account Holder opens Certificates, Identifiers & Profiles → Identifiers → the App ID → **Capability Requests**, and requests the Foundation Models Framework Adapter Entitlement. The same tab shows the request's status. Request it well before release: Apple has to approve it, and the adapter won't load in production without it
2. Wait for Apple to grant (timeline varies)
3. Regenerate provisioning profiles after the entitlement is granted
4. Re-sign the build with the updated profile

---

### Pattern 5: Background Assets Download Fails

**Symptom**:

The adapter asset pack never downloads, downloads partially, or surfaces a `BAErrorCode` during `ensureLocalAvailability` or in `statusUpdates`.

**Cross-reference**: this lives in `axiom-integration (skills/background-assets.md)` — full diagnostic patterns there. Adapter-specific notes:

| Error | Adapter-specific implication |
|-------|------------------------------|
| `BAErrorCode.downloadBackgroundActivityProhibited` | Low Power Mode or Background App Refresh is off; adapter feature should prompt the user or offer a foreground download path |
| `BAErrorCode.downloadWouldExceedAllowance` | The download would exceed the download allowance (`BAError.h`); fetch only the variant `compatibleAdapterIdentifiers(name:)` prefers, not every variant |
| `ManagedBackgroundAssetsError.assetPackNotFound` | Adapter asset pack ID mismatch between manifest and runtime call; the pack ID must equal `adapterIdentifier` in the exported package's `metadata.json` |
| No error, and `statusUpdates` never yields an event | The pack may come from the generic `xcrun ba-package` command. Rebuild it with `xcrun ba-package foundation-models package` (`foundation-models-adapters-ref.md`, Build-time); one developer's pack started downloading only after that |

**Fix**: see `axiom-integration (skills/background-assets.md)` "Pressure Scenarios" and "Audit Checklists" sections.

---

### Pattern 6: Tool Calls Never Fire From Trained Adapter

**Symptom**:

A `LanguageModelSession(model:)` initialized with an adapter loads successfully, but the adapter never invokes attached `Tool` implementations even when the prompt clearly requires them. The base-model session (no adapter) calls the tools as expected.

**Cause**:

Training data schema is incomplete. The toolkit's training JSONL must encode:

1. A system message that describes available tools (mirroring how the runtime presents tools to the model)
2. Assistant turns with the full `tool_calls` array structure

Common missing pieces:

| Missing field | Effect |
|---------------|--------|
| `id` on each tool call | Subsequent `tool` role response can't match the call |
| `type: "function"` literal | Framework rejects the malformed call |
| `function.name` | Adapter learns no tool names |
| `function.arguments` as a JSON-encoded string | Adapter learns to emit malformed structured args |

**Diagnosis**:

Inspect training JSONL for assistant turns:

```bash
jq -c '.[] | select(.role == "assistant" and .tool_calls != null)' train.jsonl | head -5
```

Each match should have the full shape:

```json
{
  "role": "assistant",
  "tool_calls": [
    {
      "id": "call_1",
      "type": "function",
      "function": {
        "name": "getRestaurants",
        "arguments": "{\"cuisine\":\"Italian\",\"openNow\":true}"
      }
    }
  ]
}
```

**Fix**:

Regenerate training JSONL with complete tool-call schema (see `axiom-ai (skills/foundation-models-adapters-ref.md)` "Tool-calling schema extension"). Retrain. Re-evaluate. Re-export. Re-upload.

---

### Pattern 7: Adapter Over-Consumes Context Window

**Symptom**:

Trivial user prompts (a few words) consume a large share of the 4096-token context window (one developer reported about 90% after a single simple prompt). Multi-turn conversations throw `LanguageModelSession.GenerationError.exceededContextWindowSize` after only a few turns. (The 26-cycle spelling is correct here: the adapter runtime is obsoleted in 27.0, so an adapter-using app is on a 26.x floor, where `LanguageModelError` — iOS 27+ — is not available.)

**Cause**:

Most likely, training data that used multi-paragraph system prompts: the adapter learns to expect verbose preamble at inference time and behaves as if it's present even when the runtime caller omits it. Apple hasn't documented the mechanism, so compare token use with and without the adapter before you retrain.

**Diagnosis**:

```bash
# Check system-message length distribution across training samples
jq '.[] | select(.role == "system") | .content | length' train.jsonl | sort -n | uniq -c
```

If median system-message length exceeds ~200 characters (a rule of thumb, not an Apple limit), this pattern is likely.

**Fix**:

1. Rewrite training JSONL with short, consistent system messages (ideally a single sentence)
2. Retrain
3. Re-evaluate token efficiency: `Transcript` is a `RandomAccessCollection` of `Transcript.Entry` (iterate it directly — there is no `.entries` property). On iOS 26.4+ measure its size with `SystemLanguageModel.default.tokenCount(for: Array(transcript))` (`tokenCount(for:)` is a `SystemLanguageModel` method, not a `LanguageModelSession` one), which accepts `some Collection<Transcript.Entry>`; capture this for a representative single-turn baseline and compare against the previous adapter's measurements

---

### Pattern 8: Adapter Accuracy Drops After OS Update

**Symptom**:

An adapter that passed evaluation at ship-time produces noticeably worse outputs after an OS update that changes the system model (e.g., 26.3 → 26.4; 26.0–26.3 share one model). No code changed. Telemetry shows quality regression across user metrics.

**Cause**:

The base model changed silently with the OS update. Apple does not provide a public version-pinning API; the runtime always uses the system-model version installed on the device. Apple's advice is not to overtune to one model version and to re-run your evals as the models change, so keep an eval you can run on each OS update. If you need pinning, file your own request and cite **FB18924722**, a developer's existing one (Apple Developer Forums thread 793599).

**Diagnosis**:

```swift
// Check whether the adapter's expected base model still matches
let ids = SystemLanguageModel.Adapter.compatibleAdapterIdentifiers(name: name)
// Non-empty on any device that supports Apple Intelligence. Compare these IDs with the
// variants you uploaded: none of them uploaded → the adapter is now incompatible (Pattern 1)
// One uploaded and loading → the regression is behavioral, not a load failure
```

If the adapter still loads but eval metrics dropped:

Run the eval set in the app, on a device with the new OS and the shipped adapter, and compare the outputs with those captured at ship time. The toolkit's `examples.generate` can't show this: it runs the base model bundled with the toolkit, not the one the OS installed, and it takes a `.pt` checkpoint rather than a `.fmadapter`.

**Fix**:

1. Re-run the four-axis eval suite on the updated OS
2. If the adapter no longer meets the bar there, route that OS to the base-model fallback or a feature refusal

Toolkit 26.0.0 is Apple's last release and is not compatible with 27 and later, so there is no newer toolkit to retrain against.

---

### Pattern 9: `coremltools.libmilstoragepython` Missing on Export

**Symptom**:

```
ModuleNotFoundError: No module named 'coremltools.libmilstoragepython'
```

Or other `coremltools`-related import errors during `python -m export.export_fmadapter`.

**Causes**:

1. Python 3.13 or later. Toolkit 26.0.0 pins `coremltools==8.3.0`, which has prebuilt packages only up to Python 3.12. On a newer Python, `pip` installs from source without the native libraries, so `pip install` succeeds and the export fails here (or with `BlobWriter not loaded`)
2. Linux on arm64, which has no prebuilt package either. Linux on x86_64 has one, and developers have exported adapters there
3. Active virtual environment is not the one used to `pip install -r requirements.txt`

**Diagnosis**:

```bash
python --version
# 3.13 or later is cause 1: recreate the env with python=3.11 before chasing anything else

uname -sm
# Linux aarch64 is cause 2: export on a Mac or an x86_64 Linux machine

which python
# Should be inside the active conda/venv environment

python -c "import coremltools; print(coremltools.__version__)"
# Should succeed and report the toolkit's pin (8.3.0 for 26.0.0)
```

**Fix**:

```bash
# Recreate the environment with Python 3.11 (Apple silicon Mac or x86_64 Linux)
conda create -n fm-adapter python=3.11
conda activate fm-adapter
pip install -r requirements.txt
```

Don't loosen the `coremltools` pin to get past this: the export must match what the system model expects.

Recreate the environment and re-run the export only; no retrain is needed.

---

### Pattern 10: Draft Model Compilation Rate-Limited

**Symptom**:

An adapter that uses a draft model works at full speed at first, then slows down on a device after several compilations in a day. The adapter still answers. The framework's message is "Exceeded rate limit (3 per day, per app) for compiling adapters. Generating content using this adapter may not run at the optimal speed until the adapter is compiled." Reproduces on iPhone/iPad/Vision Pro but **never on macOS**.

**Cause**:

Apple rate-limits draft-model compilation to **three compilations per app, per day, on all platforms except macOS** (stated in Apple's custom-adapter article, since removed from developer.apple.com). The framework saves the compiled draft model, and a later `compile()` for the same adapter returns immediately, so relaunching alone shouldn't use up the limit. Look for what makes the app compile a different draft model:

1. Several adapters with draft models, or several new versions of one, compiled the same day. This is common in development, when you try one export after another
2. The app switches the active adapter repeatedly; each one with a draft model needs its own compilation
3. The app removes and downloads the adapter again, so the saved copy may no longer apply

macOS never reproduces because the limit excludes it — which is exactly why this slips through Mac-based testing.

**Diagnosis**:

- Look for the message above in the device log.
- Log the adapter identifier, the duration and any error at each `compile()` call. A long call is a real compilation; an immediate return used the saved copy.
- Reproduce on a real iOS device, not the Mac: compile four different adapters, or four exports of one, in a day.

**Fix**:

- **Keep the adapter when `compile()` throws.** Catch the error, log it and create the session anyway; only the speedup is lost.
- Call `compile()` after a new adapter version is installed, in the background, before the feature needs it. There is no API to save or load the compiled form yourself.
- While developing, test draft models on a Mac, where there is no limit.
- If the feature legitimately needs more than three distinct draft models per day (e.g. frequent adapter switching), reconsider whether a draft model is the right latency strategy for that flow — see `foundation-models-adapters.md` Pattern 5.

The 24-hour window resets on its own; no retrain or re-export needed.

---

## Cross-Referenced @Generable Issues

The following appear in adapter contexts but are general Foundation Models macro/schema issues. Solutions live in `axiom-ai (skills/foundation-models-diag.md)`:

| Symptom | Pattern in foundation-models-diag.md |
|---------|--------------------------------------|
| `external macro implementation type 'FoundationModelsMacros.GenerableMacro' could not be found` (Playgrounds) | Pattern 6a |
| `Fatal error in SchemaAugmentor.swift:209` (recursive `@Generable`, a bug reported on an early OS 26 beta) | Pattern 6b |
| `GenerationSchema.SchemaError.undefinedReferences` | Pattern 6c |

These are not adapter-specific — they affect any `@Generable` usage. Apply the foundation-models-diag patterns directly.

---

## Quick Reference

| Symptom | Cause | Pattern | What the fix takes |
|---------|-------|---------|-------------|
| `compatibleAdapterNotFound` at runtime | No matching variant for current base-model | 1 | Base-model fallback (no retrain path past 26.0.0) |
| `invalidAdapterName` at load, or export refuses the name | Hyphen in adapter name | 2 | Re-export and re-upload |
| `invalidAsset` at load | Modified `export/` or corrupted pack | 3 | Re-export, or retrain if a beta toolkit trained it |
| Production-only load failure | Missing entitlement | 4 | Apple review + re-sign |
| Background Assets download fails | See axiom-integration | 5 | Varies |
| Tool calls don't fire from adapter | Training data missing `tool_calls` schema | 6 | Retrain |
| Trivial prompts eat context window | Verbose system prompts in training data | 7 | Rewrite the training data and retrain |
| Accuracy drops after OS update | Silent base-model change | 8 | Re-run the eval, fall back |
| `coremltools.libmilstoragepython` missing | Python 3.13 or later, or Linux on arm64 | 9 | Recreate the environment, re-export |
| Draft model stops speeding up inference (not macOS) | Draft-model compilation rate-limited (3/app/day) | 10 | Compile fewer different draft models a day; keep the adapter when `compile()` throws |
| `@Generable` Playgrounds / recursive / undefined refs | General macro issues | foundation-models-diag.md 6a/6b/6c | See cross-ref |

---

## Cross-References

- `axiom-ai (skills/foundation-models-adapters.md)` — discipline file (decision to train, pressure scenarios, audit checklists)
- `axiom-ai (skills/foundation-models-adapters-ref.md)` — toolkit CLIs, runtime API, compatibility matrix
- `axiom-ai (skills/foundation-models-diag.md)` — base Foundation Models diagnostics (`@Generable` macro issues, context overflow, guardrails)
- `axiom-ai (skills/foundation-models.md)` — Approach Triage (rungs 1-4 before adapter training)
- `axiom-ai (skills/foundation-models-ref.md)` — base Foundation Models API (`LanguageModelSession`, `@Generable`, `Tool` protocol)
- `axiom-integration (skills/background-assets.md)` — asset pack delivery, `BAErrorCode` patterns
- `axiom-integration (skills/background-assets-ref.md)` — `AssetPackManager` API surface

---

## Resources

**WWDC**: 2024-10159, 2025-286, 2025-301, 2025-325

**Docs**: /foundationmodels, /foundationmodels/detecting-available-apple-foundation-models, /backgroundassets

**Skills**: axiom-ai (skills/foundation-models-adapters.md), axiom-ai (skills/foundation-models-adapters-ref.md), axiom-ai (skills/foundation-models-diag.md), axiom-integration (skills/background-assets.md)

---

**Toolkit Version**: 26.0.0
