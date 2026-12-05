---
name: ios-ml
description: Hub for on-device machine learning and speech-to-text — routes Core ML conversion, compression, training, deployment, API lookup, and diagnostics, and SpeechAnalyzer transcription, to dedicated skills
---

# iOS Machine Learning

This hub covers running your own machine learning models on Apple devices with Core ML, and adding on-device speech-to-text.

## When to Use

Use this skill when you're:
- Converting a PyTorch or TensorFlow model to Core ML
- Deploying and running a custom model on-device
- Compressing a model with quantization, palettization, or pruning
- Implementing a KV cache for a custom large language model (LLM)
- Stitching multiple models together with `MLTensor`
- Adding live or file-based speech transcription
- Debugging slow inference, load failures, or accuracy drops after compression

## Core ML, Core AI, Foundation Models, or Vision

ML and AI sound interchangeable, but they lead to different skills:

| What you're doing | Skill |
|---|---|
| Running your own model on-device | This skill (Core ML) |
| Using Apple's built-in on-device LLM | [foundation-models](/skills/integration/foundation-models) |
| Specializing the built-in LLM with a custom adapter | [foundation-models-adapters](/skills/integration/foundation-models-adapters) |
| Bringing an LLM-scale or transformer model on-device (OS 27) | [core-ai](/skills/machine-learning/core-ai) |
| Image analysis, pose detection, or text recognition with Apple's Vision framework | [vision](/skills/computer-vision/vision) |

**Rule of thumb:** If you're converting, compressing, or deploying your own classic model, you want Core ML. If you're calling Apple's `LanguageModelSession`, you want Foundation Models. On OS 27, an LLM-scale or transformer model that needs custom Metal kernels or a `.aimodel` belongs in Core AI.

## Example Prompts

Questions you can ask your assistant that will draw from this skill:

- "How do I convert my PyTorch model to Core ML?"
- "My model is 5 GB. How do I compress it to fit on iPhone?"
- "Should I use Core ML or Foundation Models for text generation?"
- "How do I implement a KV cache for my LLM?"
- "Why is my Core ML inference slow on the first call?"
- "What's `MLTensor` and when should I use it?"
- "How do I add live transcription with `SpeechAnalyzer` to my app?"
- "My compressed model has bad accuracy. What went wrong?"
- "How do I use Core AI to serve my own on-device model to Foundation Models?" (OS 27)

## What This Skill Provides

- **Routing** – Sends each question to the skill for its stage: conversion, compression, training, deployment, API lookup, diagnostics, or speech
- **The boundaries** – When a task belongs to Core ML, Core AI (OS 27), Foundation Models, or Vision
- **Common misconceptions** – Why Core ML is more than load and predict, why even small models need async loading and prediction off the main actor, and why compression needs re-measuring

## Documentation Scope

This page documents the `ios-ml` skill (in the `axiom-ai` suite), the hub your assistant starts from for on-device machine learning and speech-to-text. The detailed guidance lives in the skills listed under Related.

## Related

- [coreml-conversion](/skills/machine-learning/coreml-conversion) – Converting a trained model with `coremltools`
- [coreml-compression](/skills/machine-learning/coreml-compression) – Shrinking a model with quantization, palettization, or pruning
- [coreml-training](/skills/machine-learning/coreml-training) – Create ML training and on-device personalization
- [coreml-deployment](/skills/machine-learning/coreml) – Running a model in your app under Swift 6
- [coreml-ref](/reference/coreml-ref) – Core ML API reference
- [coreml-diag](/diagnostic/coreml-diag) – Troubleshooting load failures, slowness, memory, and accuracy loss
- [speech](/skills/machine-learning/speech) – `SpeechAnalyzer` and `SpeechTranscriber` for live and file transcription
- [training-paths](/skills/machine-learning/training-paths) – Choosing among Create ML, `MLUpdateTask`, adapters, and the other training toolchains before you build

## Resources

**WWDC**: 2023-10047, 2023-10049, 2024-10159, 2024-10161, 2025-277

**Docs**: /coreml, /coreml/mlmodel, /coreml/mlmodelconfiguration, /coreml/mltensor, /coreai, /speech, /speech/speechanalyzer
