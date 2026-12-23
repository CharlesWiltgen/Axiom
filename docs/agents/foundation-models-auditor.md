# foundation-models-auditor

Scans Foundation Models (Apple Intelligence) code for issues — both known anti-patterns like missing availability checks, concurrent requests on one session, manual JSON parsing of model output, and missing specific error catches, and architectural gaps like prompt-injection risk from user text placed in a session's instructions, missing Cancel UX on long generations, missing transcript trimming for multi-turn chats, availability cached at launch and never read again, missing retry logic for transient errors, and partial-output validation gaps.

## Project Formats and Settings

The auditor finds your project in either format (`project.pbxproj` or the newer `project.xcproj`), including nested projects, and reads its build settings and `.xcconfig` files. It doesn't run Xcode, so settings it can't confirm are reported as declared rather than resolved, and a finding names a target only when that target's file membership confirms it compiles the file.

## What It Does

- Detects 14 known anti-patterns (no `SystemLanguageModel.default.availability` check before `LanguageModelSession()`, a second request started while the session `isResponding`, manual `JSONDecoder` of model output instead of `@Generable`, no catch for context-size exhaustion, no catch for `guardrailViolation`, a multi-turn feature that creates a new session for each request, no streaming for long generations, missing `@Guide` on `@Generable` properties, nested type without `@Generable`, no fallback UI when unavailable, no evaluation suite for a shipping AI feature, an uncalibrated model judge, an evaluation that asserts nothing, and an incomplete migration to the OS 27 error types)
- Identifies architectural gaps (user or other outside text in a session's instructions, prompts that carry such text with no safeguard, missing Cancel control + `Task.cancel()` on streaming, no transcript trimming so multi-turn chats hit the context-window wall, Tool errors not distinguished from session errors, availability cached at launch and not read again after the model becomes ready or, on OS 26 only, the user turns Apple Intelligence on or off in Settings, streaming partial outputs displayed without empty/malformed validation, no prewarming where the first response is slow, English-only error strings in localized apps, privacy-disclosure gap for on-device AI processing, optional-property output not validated, no retry on transient errors)
- Correlates findings that compound into higher severity (missing availability + no fallback UI = broken feature with no explanation, missing guardrail catch + user-controlled prompts = retry loop on safety refusal)
- Produces a Foundation Models Hardening Health Score (PRODUCTION-READY / NEEDS HARDENING / FRAGILE)

## How to Use

**Natural language:**

- "Can you check my Foundation Models code for issues?"
- "Review my @Generable structs for correctness"
- "Audit my Apple Intelligence integration"
- "My LanguageModelSession keeps crashing"
- "Check if I'm handling Foundation Models errors properly"

**Explicit command:**

```bash
/axiom:audit foundation-models
```

## Related

- [foundation-models](/skills/integration/foundation-models) – on-device AI implementation patterns
- [foundation-models-ref](/reference/foundation-models-ref) – complete API reference with WWDC 2025 examples
- [foundation-models-diag](/diagnostic/foundation-models-diag) – Foundation Models troubleshooting
- [concurrency-auditor](/agents/concurrency-auditor) – overlaps on UI freezes from synchronous main-actor work around generation
- [memory-auditor](/agents/memory-auditor) – overlaps on long-lived session ownership and retain cycles
- [codable-auditor](/agents/codable-auditor) – overlaps on `@Generable` decode-time issues (silent field drops, future-case enum decode)
- [energy-auditor](/agents/energy-auditor) – overlaps on repeated inference battery cost
- [security-privacy-scanner](/agents/security-privacy-scanner) – overlaps on user content in prompts and privacy manifest disclosure
- [iap-auditor](/agents/iap-auditor) – overlaps when AI features are gated by purchase entitlement
- [health-check](/agents/health-check) – includes foundation-models-auditor in project-wide scans
