
# Foundation Models Custom Adapter Reference

> **Status — the custom-adapter runtime is a 26-cycle-only capability, obsoleted in 27.0.** In the Xcode 27 SDK, `SystemLanguageModel.Adapter`, `SystemLanguageModel(adapter:)`, and the entire `init(name:)`/`init(fileURL:)`/`compile()`/`compatibleAdapterIdentifiers(name:)`/`removeObsoleteAdapters()` surface are annotated `deprecated: 26.4, obsoleted: 27.0` on iOS, iPadOS, macOS, and visionOS (never available on watchOS or tvOS). Code that uses them **does not compile when the deployment target is 27.0 or later** — the compiler reports `'Adapter' is unavailable in iOS`, with the note `'Adapter' was obsoleted in iOS 27.0`. It still builds when you deploy back to 26.0–26.x. The 27 SDK ships **no replacement** adapter-loading API and no `renamed:`/`message:` migration hint; Apple's direction for on-device specialization is Core AI (ahead-of-time model authoring) and bring-your-own-model custom providers (`LanguageModelExecutor`, see `axiom-ai (skills/foundation-models-ref.md)`), neither of which is a drop-in replacement. **If any deployment target you support is 27.0 or later, custom adapters are off the table** — work the Approach Triage (rungs 1-4) in `axiom-ai (skills/foundation-models-adapters.md)` or a custom provider instead. Everything below remains accurate for 26-cycle deployments.

## Overview

This reference documents the Foundation Models Adapter Training Toolkit (Python) and the runtime API (`SystemLanguageModel.Adapter`) for loading custom-trained adapters in Swift. For when-and-why decisions, see `axiom-ai (skills/foundation-models-adapters.md)`. For delivery API (`AssetPackManager`, `StoreDownloaderExtension`), see `axiom-integration (skills/background-assets-ref.md)` — this file owns training and runtime selection, the background-assets reference owns asset pack delivery.

### Two halves of the workflow

- **Build-time (Python toolkit)**: dataset preparation, training, evaluation, export. Runs on a developer Mac (Apple Silicon, ≥32 GB) or Linux GPU machine. Produces `.fmadapter` packages.
- **Runtime (Swift framework)**: adapter loading, compatibility checking, asset pack lookup, session creation. Runs on the user's device under `FoundationModels`.

### Toolkit version

- **Final**: `26.0.0` (matches iOS / iPadOS / macOS / visionOS 26 — the platforms with the adapter runtime; never watchOS/tvOS). Apple marks it the last release of the toolkit, not compatible with the 27 releases; the earlier betas (0.1.0, 0.2.0) were removed
- **No later toolkit**: each toolkit version contains model assets for one OS version range, and none ships for 27, so an adapter cannot be retrained for a later system model

---

## When to Use This Reference

Use this reference when:
- Setting up the Foundation Models Adapter Training Toolkit Python environment
- Authoring the training dataset JSONL (chat-turn or tool-calling schema)
- Looking up `examples.train_adapter`, `examples.train_draft_model`, `examples.generate`, or `export.export_fmadapter` CLI signatures
- Looking up `SystemLanguageModel.Adapter` method signatures
- Looking up `SystemLanguageModel.Adapter.AssetError` cases
- Wiring an adapter into a `LanguageModelSession`
- Implementing the per-base-model lifecycle (`removeObsoleteAdapters()`, `compatibleAdapterIdentifiers(name:)`) — 26-cycle deployments only
- Configuring the `com.apple.developer.foundation-model-adapter` entitlement

**Related skills**:
- `axiom-ai (skills/foundation-models-adapters.md)` — discipline file with decision tree, when-not-to-train, pressure scenarios, eval discipline
- `axiom-ai (skills/foundation-models-adapters-diag.md)` — diagnostic patterns for adapter-specific failures
- `axiom-integration (skills/background-assets-ref.md)` — `AssetPackManager`, `StoreDownloaderExtension`, manifest schema (the delivery half)
- `axiom-ai (skills/foundation-models-ref.md)` — base Foundation Models API (`LanguageModelSession`, `@Generable`, `Tool` protocol)

---

## Toolkit Setup

### Hardware requirements

- **Mac**: Apple Silicon (M1 or later) with **≥32 GB unified memory**. Mac Studio and Mac Pro recommended for longer training runs.
- **Linux GPU**: CUDA-capable machine; specific GPU memory requirements depend on adapter rank and batch size. Apple's docs do not pin a minimum.
- **Storage**: leave about 100 GB free (rule of thumb) for toolkit assets, the dataset, every checkpoint, and exported adapter packs.

### Software requirements

- **Python**: use **3.11**. Apple's stated requirement is "Python 3.11 or later", and its setup commands create a 3.11 environment.
- **Apple Developer Program membership**: required for toolkit download. Sign in to the developer site, accept the toolkit license, then download.

### Environment setup

```bash
# Create a clean 3.11 environment (conda or venv equivalent)
conda create -n fm-adapter python=3.11
conda activate fm-adapter

# Install toolkit dependencies
pip install -r requirements.txt
```

The toolkit ships a `requirements.txt` against pinned versions; do not loosen pins without understanding the export folder's expectations.

### License constraint

The toolkit ships model assets used during training. The license is explicit: *"You are only permitted to use these model assets for training adapters."* These assets are not redistributable, not usable for analysis beyond training, and not usable for other ML projects.

### Folder layout

```
foundation-models-adapter-toolkit-26.0.0/
├── examples/              # User-editable training scripts
│   ├── train_adapter.py
│   ├── train_draft_model.py
│   ├── generate.py
│   └── end_to_end_example.ipynb
├── export/                # SEALED — do not modify
│   └── export_fmadapter.py
├── requirements.txt
└── README.md
```

**Critical**: the toolkit's `export/` folder is sealed. Apple's warning: *"Code in the `export` folder should not be modified, since the export logic must match exactly to make your adapter compatible with the system model and Xcode."* Modifications break runtime compatibility.

---

## Dataset Schema

The toolkit consumes JSONL files where each line is one training conversation: a JSON array of role/content turns. The full schema, including the fields for guided generation and AI safety, is the toolkit's `Schema.md`.

### Basic chat-turn schema

```json
[{"role": "system", "content": "You summarize restaurant reviews."}, {"role": "user", "content": "The pasta was bland but the tiramisu was incredible."}, {"role": "assistant", "content": "Mixed dinner — pasta underwhelmed, tiramisu standout."}]
[{"role": "user", "content": "Service was slow but the views from the patio were worth it."}, {"role": "assistant", "content": "Slow service, scenic patio worth the wait."}]
```

**Roles**:
- `system` (optional): role / persona / task description. Keep short and consistent across samples.
- `user`: the prompt the adapter must learn to handle.
- `assistant`: the desired output for this prompt.

### Tool-calling schema extension

For adapters that must learn to invoke `Tool` protocol implementations, the assistant turn carries a `tool_calls` array. The conversation is pretty-printed here for reading; in the `.jsonl` file it must be a single line:

```json
[
  {"role": "system", "content": "You help the user find restaurants. Use the getRestaurants tool for live data."},
  {"role": "user", "content": "Italian near me, open now"},
  {
    "role": "assistant",
    "tool_calls": [
      {
        "id": "call_1",
        "type": "function",
        "function": {
          "name": "getRestaurants",
          "arguments": "{\"cuisine\":\"Italian\",\"openNow\":true,\"radius\":2000}"
        }
      }
    ]
  },
  {"role": "tool", "tool_call_id": "call_1", "content": "[{\"name\":\"Bella\",\"distance\":300},{\"name\":\"Trattoria\",\"distance\":900}]"},
  {"role": "assistant", "content": "Bella (300m) and Trattoria (900m) are open Italian options nearby."}
]
```

**Required fields on each tool call**:
- `id`: unique identifier for matching the subsequent tool response (`tool_call_id`)
- `type`: literal string `"function"`
- `function.name`: the `Tool.name` value the adapter should produce at inference time
- `function.arguments`: a JSON-encoded **string** containing the structured arguments matching the tool's `@Generable Arguments` type

### Sample volumes

| Task complexity | Sample count |
|-----------------|--------------|
| Basic (style transfer, narrow classification) | 100 – 1,000 |
| Complex (multi-step reasoning, domain extraction) | 5,000+ |

Apple's explicit framing: *"Focus on quality over quantity. A smaller dataset of clear, consistent, and well-structured samples may be more effective than a larger dataset of noisy, low-quality samples."*

### Dataset file conventions

- One conversation per line (`.jsonl`)
- UTF-8 encoded
- No empty lines
- Split into `train.jsonl` and `eval.jsonl` before training; the toolkit does not auto-split

---

## Training

### CLI signature

```bash
python -m examples.train_adapter \
    --train-data path/to/train.jsonl \
    --eval-data path/to/eval.jsonl \
    --epochs 5 \
    --learning-rate 1e-3 \
    --batch-size 4 \
    --checkpoint-dir checkpoints/run_001
```

### Hyperparameters

| Flag | Type | Notes |
|------|------|-------|
| `--train-data` | path | JSONL file of training conversations |
| `--eval-data` | path | JSONL file of held-out eval conversations (optional but strongly recommended) |
| `--epochs` | int | Apple's example uses 5; more epochs increase overfitting risk on small datasets, so watch the eval loss. |
| `--learning-rate` | float | Apple's example uses `1e-3`; tune per use case |
| `--batch-size` | int | Limited by memory; Apple's example uses 4. Lower it if training runs out of memory. |
| `--checkpoint-dir` | path | Where periodic checkpoints are written |

### LoRA architecture

The toolkit trains **rank-32 LoRA adapters** against Apple's frozen on-device 3B-parameter base model. LoRA decomposes weight updates as `ΔW = BA` where `B ∈ ℝ^(d×r)` and `A ∈ ℝ^(r×k)` with rank `r = 32`. `B` is initialized to zero so the adapter starts as identity (`ΔW = 0` at step 0), ensuring training begins from the base model's exact behavior.

Target modules (per Apple's 2024 tech report): attention `W_q`, `W_v`, `W_k`, `W_o`, plus feed-forward and projection layers. The toolkit does not expose per-module rank tuning; rank 32 is fixed.

**Trainable parameters**: only the low-rank `A` and `B` matrices, which is why the resulting adapter pack is ~160 MB rather than the multi-gigabyte size of full fine-tuning.

### Checkpoint discipline

The trainer writes checkpoints periodically to `--checkpoint-dir`. Conventions:

- **Retain every checkpoint** for shipped-adapter training runs; required for rollback and ablation
- **Tag checkpoints with run config** in the filename or a sibling JSON (`run_001_lr1e3_e5_b4.pt`)
- **Do not delete intermediate checkpoints** until the final adapter passes all four eval axes; earlier checkpoints sometimes generalize better

### Per-base-model-version targeting

Each toolkit version contains the model assets for one OS version range, and an adapter works only with the system model it was trained against. Apple now offers only 26.0.0, which covers the 26 releases and is not compatible with 27 and later, so you train one adapter with it and give devices on 27+ a base-model fallback.

---

## Optional: Draft Model for Speculative Decoding

For latency-sensitive features, the toolkit can also train a smaller draft model used in speculative decoding to accelerate inference. `--checkpoint` is the trained adapter checkpoint the draft model targets — the one you intend to export.

```bash
python -m examples.train_draft_model \
    --checkpoint checkpoints/run_001/step_5000.pt \
    --train-data path/to/train.jsonl \
    --eval-data path/to/eval.jsonl \
    --epochs 5 \
    --learning-rate 1e-3 \
    --batch-size 4 \
    --checkpoint-dir checkpoints/draft_001
```

### Compilation rate limit

When loaded at runtime, the draft model is compiled into a device-specific form. On non-macOS platforms, the system enforces **three draft model compilations per app per day**. Hitting this limit returns an error on subsequent compilation attempts; the previously compiled draft model continues to work.

**Implication**: do not regenerate / recompile draft models on every app launch. Cache the compiled form and reuse it across sessions.

---

## Evaluation

### CLI signature

```bash
python -m examples.generate \
    --prompt "Summarize this restaurant review: ..." \
    --checkpoint checkpoints/run_001/step_5000.pt \
    --draft-checkpoint checkpoints/draft_001/step_3000.pt
```

| Flag | Notes |
|------|-------|
| `--prompt` | The prompt to run |
| `--checkpoint` | Path to a trained adapter checkpoint; omit it to run the base model |
| `--draft-checkpoint` | Only if you trained a draft model |

Apple documents only this single-prompt form. To generate predictions for a whole eval set, extend the user-editable `examples/generate.py` (or the notebook) to loop over `eval.jsonl` and save the outputs.

### Four-axis eval requirement

Apple's docs: *"Evaluation needs to be a custom process that makes sense for your specific use case."* The toolkit provides `examples.generate` but does not provide eval metrics — you compute them against the outputs you collect.

A complete eval covers:

1. **Quantitative**
   - Task-appropriate metric (accuracy, F1, ROUGE, BLEU, custom)
   - Defined before training, not after seeing results
   - Compared against the base-model baseline (no adapter)

2. **Qualitative — human grading**
   - Stratified sample of predictions
   - Grader sees pairs (base vs adapter) blind
   - Pick a small but defensible sample size (~100 pairs minimum)

3. **Qualitative — larger-model grading**
   - Server LLM (Claude, GPT-4o-class) grades the full eval set
   - Useful for catching regressions human graders miss at scale
   - Not a substitute for human grading

4. **Safety**
   - Re-run an internal red-team prompt set against the trained adapter
   - Task-specific training can erode the base model's guardrails on adjacent topics
   - You own safety eval for your task — Apple's base-model guardrails are necessary but not sufficient

### Locale-specific eval groupings

Per Apple's 2025 tech report, locale eval is grouped as:

| Group | Languages |
|-------|-----------|
| English-US | American English |
| English-outside-US | British, Australian, Indian, Canadian English |
| PFIGSCJK | Portuguese, French, Italian, German, Spanish, Chinese-Simplified, Japanese, Korean |

If the app ships in any non-US locale, run eval against the corresponding group. The base model supports 16 languages; the adapter's interaction with each is untested unless explicitly evaluated.

### Hard rule

If any axis regresses against the base-model baseline, do not ship the adapter. A "+5% on task quality, -8% on safety eval" adapter is a net loss — the safety regression is paid for by user trust.

---

## Export

### CLI signature

```bash
python -m export.export_fmadapter \
    --checkpoint checkpoints/run_001/step_5000.pt \
    --draft-checkpoint checkpoints/draft_001/step_3000.pt \
    --adapter-name my_summarizer \
    --output-dir exports/
```

| Flag | Notes |
|------|-------|
| `--checkpoint` | Final adapter checkpoint to export |
| `--draft-checkpoint` | Optional draft model checkpoint |
| `--adapter-name` | Identifier used at runtime; **underscores only**, no hyphens |
| `--output-dir` | Where the resulting `.fmadapter` package is written |

### Adapter name regex

The runtime identifier regex is `/fmadapter-\w+-\w+/` — the `\w+` matches word characters (alphanumeric + underscore) but **not hyphens**. The framework constructs the full identifier as `fmadapter-{name}-{variant}`; if your `--adapter-name` contains a hyphen, the resulting identifier has three hyphens, the regex matches only the first `\w+` between hyphens, and the adapter fails to load with `SystemLanguageModel.Adapter.AssetError.invalidAdapterName`.

✅ Valid: `my_summarizer`, `restaurant_summary_v2`, `tagger_v1`
❌ Invalid: `my-summarizer`, `restaurant-summary`, `tagger-v1`

### Output

The export step produces a `{adapter-name}.fmadapter` package — a structured directory containing the LoRA weight deltas, optional draft model, and metadata pinning the base-model version. Don't upload it directly: archive it into an asset pack with `xcrun ba-package`, then upload the `.aar` to App Store Connect (Apple-hosted) or your CDN (server-hosted). See [Build-time](#build-time), step 6.

---

## Entitlement

### `com.apple.developer.foundation-model-adapter`

Required for **deployment** of apps that load custom adapters. Training and local testing do not require the entitlement.

**Acquisition flow**:
1. Account Holder (not just any team member) requests the entitlement from Apple via the developer portal
2. Apple reviews the request and grants the entitlement to the Account Holder's team
3. Provisioning profiles for apps that load adapters must include the entitlement

**Entitlement key**:

```xml
<key>com.apple.developer.foundation-model-adapter</key>
<true/>
```

Because local testing works without it, a missing entitlement first shows up in a distributed build: see `axiom-ai (skills/foundation-models-adapters-diag.md)` Pattern 4.

---

## Runtime API

> The entire runtime API below is `deprecated: 26.4, obsoleted: 27.0` (iOS/iPadOS/macOS/visionOS; never on watchOS/tvOS). It compiles only when your deployment target is 26.x — the compile gate is the deployment-target ceiling, not a runtime check. At runtime, use `if #available` and keep a base-model fallback for every device whose installed OS has reached 27.

### SystemLanguageModel.Adapter

```swift
import FoundationModels

// All members: @available(iOS/macOS/visionOS, deprecated: 26.4, obsoleted: 27.0)
public struct SystemLanguageModel.Adapter {
    public var creatorDefinedMetadata: [String : Any] { get }

    public init(name: String) throws
    public init(fileURL: URL) throws

    public func compile() async throws

    public static func removeObsoleteAdapters() throws
    public static func compatibleAdapterIdentifiers(name: String) -> [String]
}
```

There is no public `isCompatible(_:)` on `Adapter`. The `.swiftinterface` carries it only as an `internal @usableFromInline` symbol (ABI signature `isCompatible(BackgroundAssets.AssetPack) -> Bool`), not as public API, so it does not compile from source — do not call it. To gate an adapter asset-pack download to compatible variants, match the pack identifier against `compatibleAdapterIdentifiers(name:)` instead (see `axiom-integration (skills/background-assets-ref.md)` "Foundation Models Adapter Bridge").

### init(name:)

```swift
let adapter = try SystemLanguageModel.Adapter(name: "my_summarizer")
```

Loads the adapter by name from a Background Assets-delivered asset pack. The framework picks the variant that matches the current base-model version using `compatibleAdapterIdentifiers(name:)` semantics internally.

**Throws**:
- `AssetError.compatibleAdapterNotFound` — no variant matches the device's base-model version
- `AssetError.invalidAdapterName` — name violates the `/fmadapter-\w+-\w+/` regex
- `AssetError.invalidAsset` — asset pack files are corrupted or malformed
- Underlying I/O errors if the asset pack is not locally available

### init(fileURL:)

```swift
let url = bundleURL.appendingPathComponent("my_summarizer.fmadapter")
let adapter = try SystemLanguageModel.Adapter(fileURL: url)
```

Loads from a direct file URL. Used primarily for testing — production adapters ship via Background Assets, not bundled file URLs.

### compile() async throws

```swift
try await adapter.compile()
```

Compiles the adapter to the device-specific form and caches the result across launches (a later `compile()` returns the saved compiled draft model immediately). Apple's doc comment: "Call this if your adapter has a draft model." The rate limit applies to this method: three per app per day on non-macOS, counted when the adapter includes a draft model — see `foundation-models-adapters.md` "The compilation rate limit".

`@concurrent` per the function signature — runs off the calling actor's executor.

### removeObsoleteAdapters()

```swift
try SystemLanguageModel.Adapter.removeObsoleteAdapters()
```

Removes adapter asset packs that no longer match any current base-model version. **Call at app launch** and after OS upgrades. Without this, obsolete adapter packs occupy storage indefinitely at ~160 MB per pack. It is unavailable inside an `if #available(iOS 27, …)` branch; there, remove the `fmadapter-` packs with `AssetPackManager.shared.remove(assetPackWithID:)` (see Runtime below).

### compatibleAdapterIdentifiers(name:)

```swift
let ids = SystemLanguageModel.Adapter
    .compatibleAdapterIdentifiers(name: "my_summarizer")
```

Returns the adapter identifiers compatible with the current system model, in **descending preference order**, which tell you which asset pack to download. The first element is the recommended variant.

**Return value** — derived from the system model, not from what you uploaded:
- Non-empty array → the identifiers this device's system model accepts. Apple's doc comment: "On devices that support Apple Intelligence, the result is guaranteed to be non-empty." It does not prove you uploaded a pack with that ID — a missing pack surfaces when `AssetPackManager.assetPack(withID:)` throws `assetPackNotFound` or `init(name:)` throws `compatibleAdapterNotFound`
- Empty array → the device does not support Apple Intelligence

Use this for the runtime selection contract:

```swift
let ids = SystemLanguageModel.Adapter
    .compatibleAdapterIdentifiers(name: "my_summarizer")

guard let preferredID = ids.first else {
    // Empty only when the device can't run Apple Intelligence — the base
    // model is unavailable too, so take your non-AI path.
    return nil
}
// A pack missing for `preferredID` throws from AssetPackManager or init(name:);
// catch that and fall back to `LanguageModelSession()` (see Runtime below).
```

### Gating adapter downloads to compatible variants

To download only the adapter variants that match the device's current base-model version, match the asset-pack identifier against `compatibleAdapterIdentifiers(name:)` inside the download extension — there is no `isCompatible(AssetPack)` to call (see the Runtime API note above):

```swift
@main
struct AdapterDownloader: StoreDownloaderExtension {
    func shouldDownload(_ assetPack: AssetPack) -> Bool {
        guard assetPack.id.hasPrefix("fmadapter-") else { return true }
        if #available(iOS 27, macOS 27, visionOS 27, *) { return false }
        let compatible = SystemLanguageModel.Adapter
            .compatibleAdapterIdentifiers(name: "my_summarizer")
        return compatible.contains(assetPack.id)
    }
}
```

See `axiom-integration (skills/background-assets-ref.md)` "Foundation Models Adapter Bridge" for full context on the extension pattern.

---

## SystemLanguageModel.Adapter.AssetError

```swift
public enum SystemLanguageModel.Adapter.AssetError: Error, LocalizedError {
    case compatibleAdapterNotFound(Context)
    case invalidAdapterName(Context)
    case invalidAsset(Context)
}
```

Each case carries a `Context` value with diagnostic detail; check `errorDescription` for a human-readable message and `recoverySuggestion` for a suggested fix (both are `String?`, exposed via `LocalizedError`).

| Case | Meaning | Diagnosis path |
|------|---------|----------------|
| `compatibleAdapterNotFound` | No adapter variant matches the current base-model version | Upload the 26.0.0 pack for the identifier `compatibleAdapterIdentifiers(name:)` returns if it is missing, and verify it was approved and downloaded; on a system model 26.0.0 doesn't cover, fall back to the base model |
| `invalidAdapterName` | Adapter name violates `/fmadapter-\w+-\w+/` regex (typically contains a hyphen) | Re-export with underscores in `--adapter-name` |
| `invalidAsset` | Asset pack files are corrupted or schema-incompatible | Restore an unmodified `export/` folder, re-export with toolkit 26.0.0 and re-upload; an adapter a removed beta toolkit (0.1.0, 0.2.0) trained must be retrained with 26.0.0 (diag Pattern 3) |

For the broader error space (`ManagedBackgroundAssetsError`, `BAErrorCode`), see `axiom-integration (skills/background-assets-ref.md)`. For diagnostic flows that combine adapter errors with their root causes, see `axiom-ai (skills/foundation-models-adapters-diag.md)`.

---

## SystemLanguageModel Initializer for Adapters

`SystemLanguageModel(adapter:)` / `SystemLanguageModel(adapter:guardrails:)` are themselves `obsoleted: 27.0` — 26-cycle deployments only (see the Runtime API note).

```swift
let adapter = try SystemLanguageModel.Adapter(name: "my_summarizer")

// Default guardrails
let model = SystemLanguageModel(adapter: adapter)

// Or override guardrails
let permissive = SystemLanguageModel.Guardrails.permissiveContentTransformations
let model = SystemLanguageModel(adapter: adapter, guardrails: permissive)
```

The adapter-aware initializer composes the trained adapter on top of the base model. Guardrails default to the base model's settings; override only with `permissiveContentTransformations` when your task requires looser content controls and you've completed the safety eval axis. See `axiom-ai (skills/foundation-models-ref.md)` for the full `Guardrails` API.

```swift
let session = LanguageModelSession(model: model)
let response = try await session.respond(to: "Summarize this restaurant review: ...")
```

---

## Compatibility Matrix

### Per-base-model-version pinning

Each adapter is bound to exactly one base-model version. Apple's toolkit history:

| Toolkit version | OS compatibility | Notes |
|-----------------|------------------|-------|
| Beta 0.1.0, Beta 0.2.0 | 26 | Removed by Apple |
| 26.0.0 | iOS / iPadOS / macOS / visionOS 26 | The last release; not compatible with 27 and later |

**Lookup rule**: 26.0.0 is the only toolkit available, so it is the one to train with. Whether its adapter loads on a given device is answered at runtime: `compatibleAdapterIdentifiers(name:)` names the identifier the device's system model accepts, and loading throws `compatibleAdapterNotFound` when no matching pack is installed.

### App install base strategy

| Adapter role | Strategy |
|--------------|----------|
| Adapter is enhancement | Train one adapter with toolkit 26.0.0; fall back to the base model wherever it doesn't load, including every device on 27 or later |
| Adapter is core | Train one adapter with toolkit 26.0.0; refuse the feature with clear messaging wherever it doesn't load, including every device on 27 or later |

No toolkit exists for 27, so there is no per-OS retrain path: the adapter's reach shrinks as the install base moves to 27.

### Adapter asset pack naming convention

Apple recommends asset pack IDs of the form `fmadapter-{name}-{variant}` where `variant` encodes the base-model version (e.g., `fmadapter-my_summarizer-base26_0`). The framework uses the variant suffix to disambiguate at lookup time.

With 26.0.0 the only toolkit, a logical adapter has one variant:

| Asset pack ID | Trained against | Used by |
|---------------|------------------|---------|
| `fmadapter-my_summarizer-base26_0` | toolkit 26.0.0 | Devices on the 26 releases whose system model accepts it |

The runtime resolves `compatibleAdapterIdentifiers(name: "my_summarizer")` to the appropriate ID for the device's current base model.

---

## Complete End-to-End Pattern

### Build-time

```bash
# 1. Author dataset
mkdir -p data
# write data/train.jsonl, data/eval.jsonl (see Dataset Schema)

# 2. Train
python -m examples.train_adapter \
    --train-data data/train.jsonl \
    --eval-data data/eval.jsonl \
    --epochs 5 \
    --learning-rate 1e-3 \
    --batch-size 4 \
    --checkpoint-dir checkpoints/summarizer_v1

# 3. (Optional) Train draft model for speculative decoding
python -m examples.train_draft_model \
    --checkpoint checkpoints/summarizer_v1/step_5000.pt \
    --train-data data/train.jsonl \
    --eval-data data/eval.jsonl \
    --epochs 5 \
    --learning-rate 1e-3 \
    --batch-size 4 \
    --checkpoint-dir checkpoints/summarizer_v1_draft

# 4. Evaluate (single prompt; loop over eval.jsonl in examples/generate.py for a full run)
python -m examples.generate \
    --prompt "Summarize this restaurant review: ..." \
    --checkpoint checkpoints/summarizer_v1/step_5000.pt \
    --draft-checkpoint checkpoints/summarizer_v1_draft/step_3000.pt
# Compute quantitative metrics, human grading, larger-model grading, safety,
# locale-specific eval against the collected outputs. See "Evaluation" section.

# 5. Export
python -m export.export_fmadapter \
    --checkpoint checkpoints/summarizer_v1/step_5000.pt \
    --draft-checkpoint checkpoints/summarizer_v1_draft/step_3000.pt \
    --adapter-name my_summarizer \
    --output-dir exports/

# 6. Package for Background Assets delivery
# See axiom-integration (skills/background-assets.md) for xcrun ba-package usage:
xcrun ba-package template -o Manifest.json
# Edit Manifest.json:
# {
#   "assetPackID": "fmadapter-my_summarizer-base26_0",
#   "downloadPolicy": {"onDemand": {}},
#   "fileSelectors": [{"directory": "exports/my_summarizer.fmadapter"}],
#   "platforms": []
# }
xcrun ba-package Manifest.json -o my_summarizer.aar

# 7. Upload to App Store Connect (Apple-hosted) or push to CDN (server-hosted)
```

### Runtime

```swift
import FoundationModels
import BackgroundAssets

@MainActor
final class AdapterLifecycle {
    func session(forAdapter name: String) async throws -> LanguageModelSession? {
        // Apple Intelligence unsupported, off, or not ready — neither the base
        // model nor an adapter can run, so return nil and take your non-AI path.
        guard SystemLanguageModel.default.isAvailable else { return nil }

        // No 26-trained adapter loads on 27+ — use the base model there.
        if #available(iOS 27, macOS 27, visionOS 27, *) {
            return LanguageModelSession()
        }

        // Clean up adapters that don't match this OS.
        try? SystemLanguageModel.Adapter.removeObsoleteAdapters()

        // Pick the compatible variant.
        let ids = SystemLanguageModel.Adapter
            .compatibleAdapterIdentifiers(name: name)

        guard let preferredID = ids.first else {
            // Empty only without Apple Intelligence.
            return nil
        }

        do {
            // Ensure the asset pack is local. Throws assetPackNotFound when no
            // pack with this ID was uploaded for the device's system model.
            let pack = try await AssetPackManager.shared.assetPack(withID: preferredID)
            try await AssetPackManager.shared.ensureLocalAvailability(of: pack)

            // Load and use.
            let adapter = try SystemLanguageModel.Adapter(name: name)
            try await adapter.compile()
            let model = SystemLanguageModel(adapter: adapter)
            return LanguageModelSession(model: model)
        } catch {
            // No uploaded variant, or the download failed — degrade to base model.
            print("Adapter \(name) unavailable, using base model: \(error)")
            return LanguageModelSession()
        }
    }

    func handleOSUpgrade() async throws {
        if #available(iOS 27, macOS 27, visionOS 27, *) {
            // removeObsoleteAdapters() is unavailable on 27 — remove the 26 packs directly.
            for pack in try await AssetPackManager.shared.manifest.assetPacks
            where pack.id.hasPrefix("fmadapter-") {
                try? await AssetPackManager.shared.remove(assetPackWithID: pack.id)
            }
        } else {
            try? SystemLanguageModel.Adapter.removeObsoleteAdapters()
        }
        try await AssetPackManager.shared.checkForUpdates()
    }
}
```

### Extension (Apple-hosted)

```swift
import BackgroundAssets
import ExtensionFoundation
import StoreKit
import FoundationModels

@main
struct AdapterDownloader: StoreDownloaderExtension {
    func shouldDownload(_ assetPack: AssetPack) -> Bool {
        // For FM adapter packs, gate on compatibility with current base model.
        guard assetPack.id.hasPrefix("fmadapter-") else { return true }
        // No 26-trained adapter loads on 27, so never download one there.
        if #available(iOS 27, macOS 27, visionOS 27, *) { return false }
        let compatible = SystemLanguageModel.Adapter
            .compatibleAdapterIdentifiers(name: "my_summarizer")
        return compatible.contains(assetPack.id)
    }
}
```

For server-hosted delivery (`BADownloaderExtension`), see `axiom-integration (skills/background-assets-ref.md)`.

---

## API Quick Reference

- **Toolkit CLI**: `examples.train_adapter`, `examples.train_draft_model`, `examples.generate`, `export.export_fmadapter`
- **Toolkit Python entry points**: documented in toolkit `README.md`; do not modify `export/`
- **Runtime types**: `SystemLanguageModel.Adapter` (struct), `SystemLanguageModel.Adapter.AssetError` (enum)
- **Runtime initializers**: `init(name:)`, `init(fileURL:)`
- **Runtime instance methods**: `compile() async throws`
- **Runtime static methods**: `removeObsoleteAdapters() throws`, `compatibleAdapterIdentifiers(name:) -> [String]` (no public `isCompatible(_:)` — see Runtime API note)
- **Runtime status**: the `Adapter` type and its loading surface (`init(name:)`/`init(fileURL:)`/`compile()`/`removeObsoleteAdapters()`/`compatibleAdapterIdentifiers(name:)`) are `deprecated: 26.4, obsoleted: 27.0`; `SystemLanguageModel(adapter:guardrails:)` is `obsoleted: 27.0` (not separately deprecated); `AssetError` is `deprecated: 26.4` (not obsoleted). All iOS/iPadOS/macOS/visionOS; never watchOS/tvOS — 26-cycle deployments only, no 27 replacement
- **Error cases**: `.compatibleAdapterNotFound(_)`, `.invalidAdapterName(_)`, `.invalidAsset(_)`
- **Composition**: `SystemLanguageModel(adapter:)`, `SystemLanguageModel(adapter:guardrails:)`, `LanguageModelSession(model:)`
- **Entitlement**: `com.apple.developer.foundation-model-adapter` (deployment only)
- **Rate limits**: 3 draft-model compilations per app per day on non-macOS platforms
- **Sizing**: ~160 MB per adapter pack; 200 GB / 200-pack Apple-hosted quota per app (shared with all asset packs); see `axiom-integration (skills/background-assets-ref.md)`

---

## Resources

**WWDC**: 2024-10159, 2024-10160, 2025-248, 2025-286, 2025-301, 2025-325

**Docs**: /foundationmodels, /backgroundassets

**Apple ML Research**: apple-foundation-models-tech-report-2025 (arXiv 2507.13575), Apple Intelligence Foundation Language Models (arXiv 2407.21075)

**Background**: LoRA paper (Hu et al., arXiv 2106.09685)

**Skills**: axiom-ai (skills/foundation-models-adapters.md), axiom-ai (skills/foundation-models-adapters-diag.md), axiom-ai (skills/foundation-models.md), axiom-ai (skills/foundation-models-ref.md), axiom-integration (skills/background-assets.md), axiom-integration (skills/background-assets-ref.md)

---

**Toolkit Version**: 26.0.0
**Platforms**: iOS / iPadOS / macOS / visionOS **26.0–26.x only** (runtime deprecated 26.4, obsoleted 27.0; never watchOS/tvOS); macOS 14+ Apple Silicon ≥32 GB or Linux GPU (training)
