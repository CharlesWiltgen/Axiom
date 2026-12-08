---
name: audit-security
description: Scan for hardcoded API keys, insecure storage, missing Privacy Manifests, ATS violations
---

# /axiom:audit security

Scan the codebase for security and privacy issues that risk credential exposure or App Store rejection.

## What This Command Does

Launches the **security-privacy-scanner** agent to find credentials checked into source, sensitive data stored in the wrong place, missing Privacy Manifests, and ATS violations.

## What It Checks

1. **API keys in code** – AWS, OpenAI, and GitHub keys, PEM private keys, and string literals assigned to `apiKey`, `secret`, `token`, or `password`
2. **Insecure storage** – tokens, keys, or passwords in `UserDefaults`/`@AppStorage` instead of the Keychain
3. **Missing Privacy Manifests** – Required Reason APIs used without a `PrivacyInfo.xcprivacy` declaration, and bundled SDKs that ship no manifest of their own
4. **ATS violations** – `NSAllowsArbitraryLoads` or per-domain exceptions without justification
5. **Logging sensitive data** – `print`, `Logger`, `os_log`, and `NSLog` calls that emit passwords or tokens

## Usage

```
/axiom:audit security
```

In Cursor and Pi the command is `/axiom-audit security`. In Codex, ask for the `axiom-scan-security-privacy` skill. You can also just ask your assistant to check your app for security and privacy issues.

## Related

- [security-privacy-scanner](/agents/security-privacy-scanner) – The agent that powers this command
