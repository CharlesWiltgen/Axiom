---
name: audit-foundation-models
description: Scan Foundation Models / Apple Intelligence code for missing availability checks, concurrent requests, manual JSON parsing, guardrail handling
---

# /axiom:audit foundation-models

Scan Foundation Models / Apple Intelligence integration code for issues that fail on unsupported devices, drop requests, or mishandle guardrail responses.

## What This Command Does

Launches the **foundation-models-auditor** agent to flag the most common mistakes when integrating on-device language models — missing availability gates, a second request started while one is running, and brittle parsing of structured output.

## What It Checks

1. **Missing availability checks** – `LanguageModelSession` created without a `SystemLanguageModel.default.availability` check, or no fallback UI when the model is unavailable
2. **Concurrent requests** – a button or action that can start a request while the session `isResponding`, which throws `concurrentRequests`
3. **Manual JSON parsing** – `JSONDecoder` against model output where `@Generable` would give compiler-checked structure
4. **Missing error handling** – no specific catch for `guardrailViolation` or context-size exhaustion, and a 27-cycle error migration that leaves `assetsUnavailable`, `concurrentRequests` and `decodingFailure` to the generic `catch`
5. **Session lifecycle** – multi-turn features that create a new session for each request instead of reusing one, and multi-turn transcripts never trimmed before the context window fills
6. **Evaluations** – a shipping AI feature with no evaluation suite, a model judge never calibrated against human ratings, or an evaluation that asserts nothing

## Usage

```
/axiom:audit foundation-models
```

In Cursor and Pi the command is `/axiom-audit foundation-models`. In Codex, ask for the `axiom-audit-foundation-models` skill. You can also just ask your assistant to check your Foundation Models code.

## Related

- [foundation-models-auditor](/agents/foundation-models-auditor) – The agent that powers this command
- [foundation-models-ref](/reference/foundation-models-ref) – Foundation Models reference
