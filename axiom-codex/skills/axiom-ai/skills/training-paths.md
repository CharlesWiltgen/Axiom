# ML Training Paths — Which One Applies

When a developer says "I need to train / fine-tune / personalize a model," six distinct paths exist, and they are constantly conflated. Each has a different output file, a different runtime, and a different maintenance contract. Pick the wrong one, such as an MLX or `.mlpackage` pipeline, and you can discover at the end that the output **cannot be loaded** where it's needed.

This is the disambiguation entry point. Once you know which path you're on, the detailed file owns the how-to.

## When to Use

- "What's the difference between training an FM adapter, fine-tuning with MLX, and personalizing with `MLUpdateTask`?"
- You're about to start a training pipeline and want to confirm its output is loadable on your target.
- A trained artifact won't load and you suspect a format/toolchain mismatch.

## The six paths

| Path | Trains | Output | Runtime | Use when | Detailed file |
|------|--------|--------|---------|----------|---------------|
| **FM custom adapter** (26-cycle only — runtime obsoleted in 27.0) | Apple's frozen on-device ~3B LLM (rank-32 LoRA) | `.fmadapter` (~160 MB) | `SystemLanguageModel(adapter:)` | App-specific behavior on top of Apple's on-device LLM, after Approach Triage rungs 1-4 fail | `foundation-models-adapters.md` |
| **Core ML personalization** | An NN-spec model's last updatable layers, or a k-NN classifier | Updated `.mlmodelc` | `MLUpdateTask` (on device, runtime) | Per-user personalization of an existing **NN-spec** model | `coreml-training.md` |
| **Create ML** | A new Core ML model from scratch / transfer learning | `.mlmodel` | Core ML | App-specific task model trained from scratch | `coreml-training.md` |
| **coremltools convert** | Nothing (format conversion) | `.mlpackage` | Core ML | Bring an already-trained PyTorch/TF model to Apple platforms | `coreml-conversion.md` |
| **MLX LM** (`mlx_lm.lora`) | Open-source LLMs on Apple Silicon | `adapters.safetensors` — **NOT loadable as a Foundation Models adapter** | MLX (Python, or MLX Swift in an iOS/macOS app; in the 27 cycle, `MLXLanguageModel` can put an MLX model behind a `LanguageModelSession`), or another runtime once fused (`mlx_lm.fuse --export-gguf`); never as an adapter on Apple's system model | Research, fine-tuning experimentation, running an open model yourself | External — adjacent tool, outside Axiom |
| **Server LLM fine-tune** | A cloud-hosted model | Cloud artifact | API call | Vendor-specific cloud LLM customization | `axiom-networking` for the API integration |

## The three mistakes to rule out first

**Before any of these: the adapter path is 26-cycle only.** `SystemLanguageModel.Adapter` is `deprecated: 26.4, obsoleted: 27.0` and `SystemLanguageModel(adapter:)` is `obsoleted: 27.0`, so they don't compile on a 27.0 deployment target (`'Adapter' is unavailable in iOS`), and the 27 SDK has no replacement. With a 27 target, work Approach Triage rungs 1-4 or a custom provider (`foundation-models-adapters.md`).

1. **MLX LM output is not a Foundation Models adapter.** `mlx_lm.lora` writes `adapters.safetensors`; Apple's Foundation Models load only `.fmadapter` packages (produced by Apple's adapter toolkit, gated by the `com.apple.developer.foundation-model-adapter` entitlement). MLX is a separate training/inference framework — its `.safetensors` **cannot** be passed to `SystemLanguageModel(adapter:)`. It runs on MLX (in the 27 cycle, `MLXLanguageModel` can back a `LanguageModelSession` with that open model) or, once fused, on other runtimes — never as an adapter on Apple's on-device model. "Apple has MLX *and* Apple has Foundation Models adapters" does not make them interchangeable. If your goal is shipping behavior into the on-device LLM, MLX is the wrong toolchain.

2. **`MLUpdateTask` is NN-spec only** (plus k-nearest-neighbors classifiers). It does **not** work with ML Program (`.mlpackage`) models — which is what modern PyTorch/TF conversion produces. If your personalization pipeline starts from a `coremltools.convert` `.mlpackage`, `MLUpdateTask` will never apply to it directly. The workaround is a pipeline: the ML Program as a fixed feature extractor, followed by a small neural network or k-NN model that is updatable. Decide the format *before* you build — see `coreml-training.md`.

3. **FM adapters pin to a base-model version; the others don't.** A `.fmadapter` is compatible only with the on-device system model it was trained against. Toolkit 26.0.0 is Apple's last, not compatible with 27, so there is no retrain path: train one adapter with it, ship it via Background Assets, and back it with a base-model fallback or a feature refusal wherever it doesn't load, including every device on 27 or later. Core ML / Create ML / MLX models carry no such pin — they run until you replace them. The maintenance contracts are materially different: the adapter is a feature with an end date (`foundation-models-adapters.md`).

## Decision tree

```dot
digraph training_paths {
    start [shape=ellipse label="What do you want to change?"];

    llm [shape=diamond label="Customize Apple's\non-device LLM?"];
    own [shape=diamond label="Work with your OWN\n(non-LLM) model?"];
    cloud [shape=box label="Server fine-tune →\nvendor's domain + axiom-networking"];

    triage [shape=diamond label="Approach Triage rungs 1-4\ndocumented as failed?"];
    back [shape=box label="Do rungs 1-4 first\n(foundation-models.md)"];
    adapter [shape=box label="FM custom adapter (26.x targets only) →\nfoundation-models-adapters.md"];

    have [shape=diamond label="Already trained\nelsewhere (PyTorch/TF)?"];
    convert [shape=box label="coremltools convert →\ncoreml-conversion.md"];

    scratch [shape=diamond label="Train new vs personalize\ndeployed?"];
    createml [shape=box label="Create ML →\ncoreml-training.md"];
    update [shape=box label="MLUpdateTask (NN-spec plus k-NN) →\ncoreml-training.md"];

    mlx [shape=octagon label="MLX LM output is not an FM adapter —\nits .safetensors won't load into\nSystemLanguageModel(adapter:)."];

    start -> llm;
    start -> own;
    start -> cloud [label="cloud model"];
    llm -> triage [label="yes, on-device"];
    llm -> mlx [label="experiment on Mac / open LLM"];
    triage -> back [label="no"];
    triage -> adapter [label="yes"];
    own -> have;
    have -> convert [label="yes, just need it on device"];
    have -> scratch [label="no, training/updating"];
    scratch -> createml [label="train new from scratch"];
    scratch -> update [label="personalize deployed NN-spec model"];
}
```

## Anti-Rationalization

| Thought | Reality |
|---------|---------|
| "I fine-tuned with MLX, now I'll load it into Foundation Models" | MLX emits `adapters.safetensors`, not `.fmadapter`. It cannot load into `SystemLanguageModel(adapter:)`. Different toolchain — use Apple's adapter toolkit if the target is the on-device LLM. |
| "I'll personalize my `.mlpackage` on-device with `MLUpdateTask`" | `MLUpdateTask` is NN-spec only (plus k-NN classifiers). ML Program models can't be updated. Choose the format before building. |
| "Train one FM adapter and ship it everywhere" | Each `.fmadapter` pins to the system model it was trained against, and no toolkit exists to retrain it for 27. Plan a base-model fallback or a feature refusal wherever it doesn't load. |
| "Create ML and FM adapters are both 'training,' so they're similar" | Create ML trains a *new Core ML* model (`.mlmodel`); FM adapter training fine-tunes *Apple's LLM* (`.fmadapter`). Entirely different toolchains, outputs, and runtimes. |
| "coremltools will train my model" | coremltools *converts* an already-trained model. It trains nothing. Training is Create ML, `MLUpdateTask`, or the FM adapter toolkit. |

## Resources

**Docs**: /foundationmodels/systemlanguagemodel, /coreml/mlupdatetask, /createml — plus apple.github.io/coremltools (conversion) and github.com/ml-explore/mlx-lm (MLX, external)

**Skills**: foundation-models-adapters (FM adapter discipline), coreml-training (Create ML + `MLUpdateTask`), coreml-conversion (coremltools), `skills/ios-ml.md` (Core ML hub), axiom-networking (server fine-tune API), axiom-ai (`SKILL.md` has the quick Training Path Boundaries table this doc expands)
