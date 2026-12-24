
# Foundation Models Custom Adapters

> **Status — custom adapters are a 26-cycle-only capability, obsoleted in 27.0.** The on-device custom-adapter runtime (`SystemLanguageModel.Adapter`, `SystemLanguageModel(adapter:)`, `init(name:)`/`init(fileURL:)`/`compile()`/`compatibleAdapterIdentifiers(name:)`/`removeObsoleteAdapters()`) is `deprecated: 26.4, obsoleted: 27.0` in the Xcode 27 SDK on iOS, iPadOS, macOS, and visionOS (never available on watchOS/tvOS). It does **not compile** when your deployment target is 27.0 or later (`'Adapter' is unavailable in iOS`, noted `'Adapter' was obsoleted in iOS 27.0`); it still builds when you deploy back to 26.x. Apple also marks training toolkit 26.0.0 as its last release, not compatible with 27, so no adapter can be trained for a later system model. The 27 SDK ships **no replacement** adapter API — Apple's direction for on-device specialization moves to Core AI (ahead-of-time model authoring) and bring-your-own-model custom providers (`LanguageModelExecutor`). **The decision below applies only when every deployment target you support is on the 26 line.** If any target is 27.0+, adapters are off the table: work the Approach Triage (rungs 1-4) or a custom provider instead.

## Overview

Custom adapter training applies only after rungs 1-4 of the Approach Triage in `axiom-ai (skills/foundation-models.md)` have been exhausted (prompt engineering, `@Generable`/`@Guide`, tool calling, built-in content-tagging adapter). **Core principle**: an adapter is a feature with an end date — one adapter trained with toolkit 26.0.0 (the last toolkit, compatible with the 26 releases only), evaluated against a locale-specific test set, shipped via Background Assets, and backed by a base-model fallback or a feature-refusal path wherever the adapter doesn't load, including every device that moves to 27. No toolkit exists to retrain it for a later system model. Teams that can't fund either path plan around rungs 1-4 instead.

**Apple's explicit guidance**: *"Before considering adapters, try to get the most out of the system model using prompt engineering or tool calling."*

This file owns the *decision* to train. `axiom-ai (skills/foundation-models-adapters-ref.md)` owns the operational API (toolkit CLIs, runtime types). `axiom-integration (skills/background-assets.md)` owns delivery.

---

## When to Use This Skill

Use when:
- A user is about to invoke the Foundation Models adapter toolkit and rungs 1-4 of the Approach Triage have not been worked
- A user expects an adapter to keep working, or to be retrained, for OS 27 or later
- A user is authoring training data, eval methodology, or runtime fallback for a custom adapter
- A user describes the adapter as a hard dependency (no base-model fallback)
- A user is about to set up the toolkit's Python environment, hardware, or entitlements

---

## Red Flags

If any of these appear, surface the corresponding rule before proceeding:

| Signal | Rule |
|--------|------|
| "We need an adapter to fix X" without documented rung-1-4 failures | Work the Approach Triage first; document each rung's specific failure |
| "The adapter covers every user" | Each `.fmadapter` pins to the system model it was trained against; Apple marks toolkit 26.0.0 not compatible with 27 and later, so devices on 27+ get the base model |
| Multi-paragraph system prompts in training data | Adapter learns the verbose preamble at inference time, eating context window on every request |
| `--adapter-name` contains a hyphen | Apple supports only identifiers matching `/fmadapter-\w+-\w+/`; use letters, digits and underscores |
| Bundling `.fmadapter` in the app bundle | Apple advises against it — ~160 MB per adapter bloats the install; ship via Background Assets `onDemand` |
| Plan counts on retraining for the next OS | No toolkit ships for 27; the adapter cannot be retrained for a later system model, so a base-model fallback or a feature refusal must cover it there |
| Toolkit `export/` folder modified | Compatibility breaks at runtime; toolkit explicitly forbids modification |
| Adapter treated as hard dependency, no base-model fallback path | `compatibleAdapterNotFound` becomes a feature outage instead of a degraded mode |
| Toolkit assets used outside adapter training | License violation: *"You are only permitted to use these model assets for training adapters"* |
| Safety eval axis skipped | Task-specific training can erode base-model guardrails on adjacent topics; not auditable post-ship |
| English-only eval against an app shipped in PFIGSCJK locales | Non-English regressions are invisible until App Store reviews surface them |

---

## Mandatory First Steps

### Step 1: Confirm rungs 1-4 were exhausted

Open `axiom-ai (skills/foundation-models.md)`, run the Approach Triage ladder, document each rung's failure mode in writing:

1. **Prompt engineering** — explicit instructions, imperative phrasing, defined role, few-shot examples
2. **`@Generable` + `@Guide`** — constrained decoding for structural failures
3. **Tool calling or RAG** — for factual gaps that are context problems
4. **Built-in adapter** — `SystemLanguageModel(useCase: .contentTagging)` for tag/entity extraction

If any rung cannot be described as "tried and failed because X," that rung is not done. Stop and work it.

### Step 2: Budget the maintenance contract

| Item | Cost |
|------|------|
| Initial adapter (toolkit 26.0.0) | dataset, training and the four-axis eval: plan in weeks, not days |
| Re-run four-axis eval suite per retrain on new data | per retrain |
| Dataset extension for new behaviors | as needed |
| Background Assets delivery integration | one-time |
| Base-model fallback or feature-refusal path for every device the adapter doesn't load on, including all of 27+ | required — no toolkit exists to retrain for 27 |

If neither path is funded, the feature errors for each user who moves to 27. Plan around rungs 1-4 instead.

### Step 3: Verify hardware and entitlements

| Requirement | Value |
|-------------|-------|
| Training Mac | Apple Silicon, ≥32 GB unified memory |
| Alternative | Linux GPU machine |
| Python | **3.11** (3.12 also works). Not 3.13 or later: the toolkit's pinned `coremltools` has no build for it, and export fails |
| Toolkit access | Apple Developer Program membership |
| Deployment entitlement | `com.apple.developer.foundation-model-adapter` (Account Holder request; not needed for local training) |

### Step 4: Decide the fallback strategy

Toolkit 26.0.0 is the only toolkit, so every strategy ships one adapter. What differs is what happens where it doesn't load.

| Strategy | Cost | When |
|----------|------|------|
| Adapter + base-model fallback | Users on 27+, and any device without a matching pack, get the base model | Adapter is enhancement, not core |
| Adapter + feature refusal | The feature disappears, with clear messaging, for each user who moves to 27 | Adapter is core, and losing the feature on 27 is accepted |
| Adapter with no fallback or refusal path | Feature errors on every device that can't load it | Not viable — reject |

Hardcoding the asset pack ID (instead of using `compatibleAdapterIdentifiers(name:)`) skips the check against the device's system model.

---

## Decision Tree

```dot
digraph adapter_decision {
    start [shape=ellipse label="Quality gap that prompt+tools didn't close?"];
    target [shape=diamond label="Every deployment target on the 26 line?"];
    obsoleted [shape=octagon label="27.0+ target: adapters obsoleted\nUse rungs 1-4 or a custom provider"];
    ladder [shape=diamond label="Rungs 1-4 worked with documented failures?"];

    start -> target;
    target -> obsoleted [label="no (any 27.0+ target)"];
    target -> ladder [label="yes (26-only)"];
    back_to_ladder [shape=box label="Return to foundation-models.md\nApproach Triage"];

    budget [shape=diamond label="Base-model fallback or feature-refusal\npath planned for 27+ (no toolkit to retrain)?"];
    no_budget [shape=box label="Plan around rungs 1-4"];

    hardware [shape=diamond label="32GB Apple Silicon Mac\nor Linux GPU + Python 3.11?"];
    no_hw [shape=box label="Provision first"];

    coverage [shape=diamond label="Where the adapter doesn't load?"];
    one_os [shape=box label="26.0.0 adapter + base-model fallback"];
    multi_os [shape=box label="26.0.0 adapter + feature refusal"];
    reject [shape=octagon label="No fallback or refusal path\nREJECT — feature errors on 27+"];

    train [shape=box label="Train, evaluate (4 axes), export\nsee -ref.md"];
    deliver [shape=box label="Deliver via Background Assets onDemand\nsee axiom-integration"];

    ladder -> back_to_ladder [label="no"];
    ladder -> budget [label="yes"];
    budget -> no_budget [label="no"];
    budget -> hardware [label="yes"];
    hardware -> no_hw [label="no"];
    hardware -> coverage [label="yes"];
    coverage -> one_os [label="enhancement"];
    coverage -> multi_os [label="core feature"];
    coverage -> reject [label="neither"];
    one_os -> train;
    multi_os -> train;
    train -> deliver;
}
```

---

## Common Patterns

### Pattern 1: Dataset Construction

Apple's volume guidance:

| Task complexity | Sample count |
|-----------------|--------------|
| Basic (style transfer, narrow classification) | 100 – 1,000 |
| Complex (multi-step reasoning, domain extraction) | 5,000+ |

Quality rule: *"A smaller dataset of clear, consistent, and well-structured samples may be more effective than a larger dataset of noisy, low-quality samples."*

**Required**:
- Short, consistent system messages across samples
- Diverse user phrasings (not template variations)
- Realistic assistant outputs in target style

**Forbidden**:
- Multi-paragraph system prompts (adapter learns to expect them at inference time)
- Unscrubbed confidential user data (training assets are local but checkpointed)
- Filler samples to hit a count target (degrades quality, increases overfitting)

For the JSONL schema (chat-turn and tool-calling extension), see `axiom-ai (skills/foundation-models-adapters-ref.md)`.

---

### Pattern 2: Four-Axis Evaluation

Apple ships no default eval suite for custom adapters. A complete eval covers four axes; **any axis regressing against the base-model baseline blocks ship**.

| Axis | Method | Required because |
|------|--------|-------------------|
| Quantitative | Task-appropriate metric (accuracy, F1, ROUGE, BLEU); defined before training | Without a pre-committed metric, post-hoc rationalization replaces measurement |
| Human grading | Stratified sample, blind pairs (base vs adapter), ~100 pair minimum (a rule of thumb) | Catches subtle quality regressions model graders miss |
| Larger-model grading | Server LLM grades full eval set | Scales human grading insight across thousands of comparisons |
| Safety | Internal red-team prompt set re-run against the trained adapter | Task-specific training can erode base-model guardrails on adjacent topics |

**Locale grouping** (per Apple's 2025 tech report):

| Group | Languages |
|-------|-----------|
| English-US | American English |
| English-outside-US | British, Australian, Indian, Canadian English |
| PFIGSCJK | Portuguese, French, Italian, German, Spanish, Chinese-Simplified, Japanese, Korean |

If the app ships in a non-English locale, run eval against the matching group. English-only eval against a multi-locale app silently ships non-English regressions.

**Express these four axes in the Evaluations framework** (`OS27`). This discipline predates the framework, but you no longer have to hand-roll the harness: each axis becomes a named `Metric`, larger-model grading becomes a `ModelJudgeEvaluator`, the safety red-team set becomes an adversarial dataset, and "any axis regressing blocks ship" becomes an aggregate threshold asserted in a Swift Testing gate. Locale groups become separate datasets over the same `Evaluation`. See `axiom-ai (skills/foundation-models-evaluations-ref.md)`. Human grading stays human — use it to validate the model judge before you trust the judge's scores.

For `examples.generate` CLI usage, see `axiom-ai (skills/foundation-models-adapters-ref.md)`.

---

### Pattern 3: Runtime Lifecycle

This lifecycle compiles only on a 26.x deployment target — the whole runtime is obsoleted at 27.0 (see status banner). Keep the deployment target below 27 so it compiles; at runtime, use `if #available` and a base-model fallback for any device that has reached 27.

```swift
import FoundationModels
import BackgroundAssets

// 0. No 26-trained adapter loads on 27+, and removeObsoleteAdapters() is
//    unavailable there — delete the 26 packs through AssetPackManager instead,
//    then use the base model if Apple Intelligence is ready.
if #available(iOS 27, macOS 27, visionOS 27, *) {
    let packs = (try? await AssetPackManager.shared.manifest.assetPacks) ?? []
    for pack in packs where pack.id.hasPrefix("fmadapter-") {
        try? await AssetPackManager.shared.remove(assetPackWithID: pack.id)
    }
    _ = try? await AssetPackManager.shared.checkForUpdates()
    return SystemLanguageModel.default.isAvailable ? LanguageModelSession() : nil
}

// 1. App launch — remove adapters that no longer match the current base model.
try? SystemLanguageModel.Adapter.removeObsoleteAdapters()

// 2. Apple Intelligence unsupported, off, or not ready — neither the base model
//    nor an adapter can run, so return nil and take your non-AI path.
guard SystemLanguageModel.default.isAvailable else { return nil }

// 3. Pick the variant for the device's current base-model version.
let ids = SystemLanguageModel.Adapter
    .compatibleAdapterIdentifiers(name: "MyAdapter")

guard let assetPackID = ids.first else {
    // Empty only when the device can't run Apple Intelligence.
    return nil
}

let session: LanguageModelSession
do {
    // 4. Ensure the asset pack is local. Throws assetPackNotFound when no pack
    //    with this ID was uploaded for the device's system model.
    let pack = try await AssetPackManager.shared.assetPack(withID: assetPackID)
    try await AssetPackManager.shared.ensureLocalAvailability(of: pack)

    // 5. Load and use.
    let adapter = try SystemLanguageModel.Adapter(name: "MyAdapter")
    let model = SystemLanguageModel(adapter: adapter)
    session = LanguageModelSession(model: model)
} catch {
    // No matching variant uploaded, or the download failed — fall back to base model.
    print("Adapter unavailable, using base model: \(error)")
    session = LanguageModelSession()
}

// 6. Check for pack updates now instead of waiting for the system's background check.
_ = try? await AssetPackManager.shared.checkForUpdates()
return session
```

**Rules**:
- Never hardcode the asset pack ID. The framework picks the variant for the current base-model version via `compatibleAdapterIdentifiers(name:)`; hardcoding skips variant selection and breaks on OS update.
- Always implement a base-model fallback or a feature-refusal path. `compatibleAdapterIdentifiers(name:)` reports what the system model accepts, not what you uploaded — on an Apple Intelligence device it is never empty — so the missing-variant case surfaces as a throw from `assetPack(withID:)` or `Adapter(name:)`; catch it and either serve the base model or refuse the feature with clear messaging.
- Call `removeObsoleteAdapters()` at launch. Each obsolete pack holds ~160 MB. On 27 it is unavailable, so remove the `fmadapter-` packs with `AssetPackManager.shared.remove(assetPackWithID:)`.
- The system keeps downloaded packs up to date in the background. Call `checkForUpdates()` when you need that check now; it also removes packs that are no longer available to download, which does not replace the adapter cleanup above.

Runtime API surface in `axiom-ai (skills/foundation-models-adapters-ref.md)`. Asset pack delivery in `axiom-integration (skills/background-assets.md)`.

---

### Pattern 4: Disclosure and UX

Adapter-enhanced features inherit the HIG Generative AI baseline from `axiom-ai (skills/foundation-models.md)`:

- AI involvement disclosed before invocation
- Retry as a first-class affordance on every result
- `guardrailViolation` shows a constructive next step, not a moralizing error wall
- Personal-data-used-for-training disclosure if the dataset ingests user content (Apple's base model does not train on user data; a custom dataset pipeline might)

Adapter-specific additions:

| Situation | Required UX |
|-----------|-------------|
| First download of ~160 MB adapter pack | User-visible progress; not instant on cellular |
| No uploaded pack matches the identifier the device now accepts (e.g. after an OS upgrade) | Graceful fallback to base model; surface "Using the standard model" only if quality difference is material |
| Result quality | Wire `session.logFeedbackAttachment(sentiment:issues:desiredOutput:)` — pass `LanguageModelFeedback.Sentiment` (`.positive`/`.negative`/`.neutral`) plus optional `LanguageModelFeedback.Issue` values, each built as `Issue(category:explanation:)` over the 8-case `Issue.Category` (see `axiom-ai (skills/foundation-models-ref.md)`); the sentiment + issues feed the next retrain dataset |

---

### Pattern 5: Draft Model Speculative Decoding

A **draft model** is an optional artifact you can train alongside an adapter. It enables *speculative decoding*: a small, fast model proposes several tokens that the full model verifies in one pass, cutting latency when the verification mostly agrees. Apple's framing is deliberately narrow — the draft model "is an optional step when training your adapter that can speed up inference"; without it, inference "might be slower." It is not a quality lever; it is a latency lever.

The draft model is trained through the toolkit (`examples.train_draft_model`) and exported with the adapter, so it **adds to the adapter's storage and memory footprint** — you ship and load a second model.

#### When training a draft model is worth it

Speculative decoding pays off when the *acceptance rate* is high and completions are long enough to amortize the overhead. As engineering judgment (Apple does not publish a rubric):

| Train a draft model when | Skip it when |
|--------------------------|--------------|
| The feature is latency-bound and user-visible (streaming a paragraph, not a word) | Completions are short (a label, a tag, a yes/no) — draft overhead can exceed the savings |
| Completions are long enough that token-by-token cost dominates | FM invocation is sparse (the model is rarely hot; compile/load cost dominates instead) |
| You have memory + storage headroom for a second model | The device budget is already tight from the adapter itself |
| Your eval includes a latency axis you're trying to move | You have no measured latency target — optimize nothing you can't measure |

#### The compilation rate limit (this is the trap)

Apple rate-limits adapter compilation: *"the framework... rate-limits the compilation process on all platforms, excluding macOS, to three draft model compilations per-app, per-day."* The limit applies to **`SystemLanguageModel.Adapter.compile()`**, and what it counts is **draft-model** compilations — the draft model being an *optional* component a custom adapter may ship for speculative decoding. So an `Adapter.compile()` for an adapter that includes a draft model consumes one of the three slots. It's a **runtime, on-device** compile step, not enforced on macOS. Design around it:

- **Past the limit the adapter still works, only slower.** Catch an error from `compile()`, log it and create the session anyway; falling back to the base model there throws away the adapter for nothing.
- **The framework saves the compiled draft model**, and a later `compile()` for the same adapter returns immediately. There is no API to save or load it yourself.
- **The first compilation is the user's first AI invocation cost.** It is not instant — surface progress, don't block the UI on it.
- **Each adapter with a draft model needs its own compilation.** If the user can change the active adapter, or you test several exports in a day, each one can use another of the three. Diagnosis: `foundation-models-adapters-diag.md` Pattern 10.

#### Eval implication

The draft model changes latency, not just the adapter. **Any latency claim you make about the adapter must be measured with the draft model in place** (and separately without it), because production latency is the combined figure. Add latency to the four-axis eval (Pattern 2) when you ship a draft model.

---

## Pressure Scenarios

### Scenario 1: "Train a custom adapter for our restaurant-summarization feature, we need it ASAP"

**Trigger**: A user requests adapter training because the model output isn't domain-specific enough, without documenting failures of rungs 1-4.

**Required response**: refuse to start adapter work until the Approach Triage has been run.

Concrete diagnostic prompts to send back:

1. What did the current prompt look like? Did it specify "restaurant summary," few-shot examples, target vocabulary?
2. Is the output structured as a `@Generable RestaurantSummary` (`vibe`, `cuisineNotes`, `priceLevel`, `standoutDishes`), or unstructured text?
3. Is the model getting actual restaurant data via a `getRestaurantDetails` tool, or hallucinating from prompt context alone?
4. Has `SystemLanguageModel(useCase: .contentTagging)` been tried for entity-level extraction?

"Summaries feel generic" can come from the prompt, the output schema or missing tool context, which rungs 1-3 address. Training without those documented failures means weeks spent on a dataset, an eval suite and a delivery path for a problem a prompt change may fix in a day.

**Pushback template** (to deliver to the requester):

> Apple's explicit guidance is to exhaust prompt engineering, `@Generable`, and tool calling before adapter training. Let's work the four-rung ladder against the actual quality complaints first, which usually takes about a day. If the gap survives, we'll have a documented case for adapter work and the eval data to know what "better" looks like. Otherwise we avoid training an adapter that stops loading as users move to 27.

---

### Scenario 2: "I trained one adapter on iOS 26.0, let's ship it"

**Trigger**: A user proposes shipping the adapter as the feature's only path, or hardcoding an asset pack ID instead of using `compatibleAdapterIdentifiers(name:)`.

**Required response**: one adapter is correct — toolkit 26.0.0 is the only one — but refuse to ship it without a base-model fallback or a refusal path; surface the 27 end of life.

Apple's contract: *"Each adapter is compatible with a single specific system model version."* And: *"Version 26.0.0 is the last release of this toolkit and is not compatible with macOS, iOS, iPadOS, or visionOS 27 and later."*

Outcome of shipping the adapter with no fallback:

- Devices on the 26 releases with a matching pack: adapter loads, feature works
- Devices where no uploaded pack matches the identifier `compatibleAdapterIdentifiers(name:)` names: the pack lookup or `Adapter(name:)` throws, and the feature fails
- Devices that update to 27: the adapter is not compatible and no toolkit exists to retrain it, so the feature fails for good

**Pushback template**:

> Training one adapter with toolkit 26.0.0 is right — it's the only toolkit Apple still offers. What we can't do is ship it as the feature's only path: every device that updates to 27 loses it, and there is no toolkit to retrain for 27. Let me wire `compatibleAdapterIdentifiers(name:)` and a base-model fallback before we ship.

---

### Scenario 3: "Skip the locale-specific eval — our users are mostly English-speaking"

**Trigger**: A user proposes English-only eval for an app that ships in any of Apple's 16 supported languages.

**Required response**: surface the non-English regression risk; require eval for at least the locale groups the install base actually uses.

On 26 the system model supports 16 languages, counting Simplified and Traditional Chinese separately, and including the PFIGSCJK group. Training against English-only data does not remove non-English capability — it leaves it untested. Possible outcomes per non-English input:

- Quality regression vs base model
- Mixed-language output
- Silent fallback to less coherent behavior

Without per-locale eval, none of these are measurable until App Store reviews surface them.

**Pushback template**:

> Apple's adapter design assumes per-locale eval. English-only eval ships a quality regression we can't measure. We can scope to the top-N languages the install base actually uses, but English-only against a multi-locale app is not defensible. With French/Spanish/Japanese eval sets we see a regression before we ship it; without them, those users find it for us.

---

## Audit Checklists

### Decision

- [ ] Approach Triage rungs 1-4 attempted with documented failure for each
- [ ] Base-model fallback or feature-refusal path planned for devices on 27+ (no toolkit exists to retrain for them)
- [ ] Hardware confirmed (32 GB Apple Silicon Mac or Linux GPU)
- [ ] Python 3.11 environment ready
- [ ] Apple Developer Program membership confirmed
- [ ] Fallback strategy decided: base model or feature refusal wherever the adapter doesn't load

### Dataset

- [ ] Sample count matches Apple's guidance for task complexity
- [ ] System messages short and consistent across samples
- [ ] User-input phrasings diverse, not template variations
- [ ] Assistant outputs reflect desired ship behavior, not aspirational ideals
- [ ] No unscrubbed confidential user data

### Training & Export

- [ ] Trained with toolkit 26.0.0 (the only release Apple still offers)
- [ ] `--adapter-name` uses underscores only
- [ ] Toolkit `export/` folder unmodified
- [ ] Checkpoints retained per training run

### Evaluation

- [ ] Quantitative metric defined before training
- [ ] Human grading sample large enough for statistical confidence
- [ ] Larger-model grading covers full eval set
- [ ] Safety eval re-run against trained adapter (not inherited from base)
- [ ] Locale-specific eval covers all applicable groups
- [ ] No axis regresses against base-model baseline

### Runtime

- [ ] `removeObsoleteAdapters()` called at launch below 27; on 27, the `fmadapter-` packs removed with `AssetPackManager.shared.remove(assetPackWithID:)`
- [ ] `compatibleAdapterIdentifiers(name:)` used for variant selection (not hardcoded ID)
- [ ] Base-model fallback exists when the pack lookup or `Adapter(name:)` throws
- [ ] `checkForUpdates()` called where a pack update can't wait for the system's background check
- [ ] User-visible progress for adapter download

### Delivery (cross-reference)

- [ ] `onDemand` download policy, or another policy only with a `shouldDownload(_:)` that skips packs this device's system model can't load
- [ ] Packaged with `xcrun ba-package foundation-models package`, pack ID equal to `adapterIdentifier` in the package's `metadata.json`
- [ ] One asset pack per base-model variant
- [ ] Apple-hosted vs server-hosted decision per `axiom-integration (skills/background-assets.md)`
- [ ] Downloader extension and CDN requests only fetch adapter packs — Background Assets forbids using it to collect/transmit user or device identifiers or for advertising/ad measurement
- [ ] `com.apple.developer.foundation-model-adapter` entitlement requested

### Disclosure & UX

- [ ] AI involvement disclosed before invocation
- [ ] Retry as first-class affordance
- [ ] `guardrailViolation` shows constructive next step
- [ ] Adapter-not-available state degrades gracefully
- [ ] `session.logFeedbackAttachment(sentiment:issues:desiredOutput:)` wired (`LanguageModelFeedback.Sentiment` + `Issue(category:explanation:)` values) for next-retrain dataset

---

## Quick Reference

| Need | Where |
|------|-------|
| Approach Triage (rungs 1-4) | `axiom-ai (skills/foundation-models.md)` |
| Toolkit installation, dataset schema, training/eval/export CLIs | `axiom-ai (skills/foundation-models-adapters-ref.md)` |
| Runtime API (`SystemLanguageModel.Adapter`, `AssetError` cases) | `axiom-ai (skills/foundation-models-adapters-ref.md)` |
| Per-base-model compatibility matrix | `axiom-ai (skills/foundation-models-adapters-ref.md)` |
| Asset pack delivery (Apple-hosted vs server-hosted, `xcrun ba-package`) | `axiom-integration (skills/background-assets.md)` |
| Asset pack API (`AssetPackManager`, `StoreDownloaderExtension`) | `axiom-integration (skills/background-assets-ref.md)` |
| Adapter-specific failure modes (forum-sourced) | `axiom-ai (skills/foundation-models-adapters-diag.md)` |
| HIG Generative AI baseline | `axiom-ai (skills/foundation-models.md)` |

---

## Resources

**WWDC**: 2024-10159, 2024-10160, 2025-248, 2025-286, 2025-301, 2025-325

**Docs**: /foundationmodels, /backgroundassets

**Apple ML Research**: apple-foundation-models-tech-report-2025 (arXiv 2507.13575), Apple Intelligence Foundation Language Models (arXiv 2407.21075)

**Skills**: axiom-ai (skills/foundation-models.md), axiom-ai (skills/foundation-models-adapters-ref.md), axiom-ai (skills/foundation-models-adapters-diag.md), axiom-integration (skills/background-assets.md), axiom-integration (skills/background-assets-ref.md)

---

**Platforms**: iOS / iPadOS / macOS / visionOS **26.0–26.x only** (runtime deprecated 26.4, obsoleted 27.0; never watchOS/tvOS); macOS 14+ Apple Silicon ≥32 GB or Linux GPU (training)
