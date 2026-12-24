# /axiom:audit codable

Scan for Codable anti-patterns and JSON serialization issues that cause silent data loss and production bugs.

## Command

```bash
/axiom:audit codable
```

## What It Checks

### High-Severity Anti-Patterns
- **Manual JSON string building** – Injection risk, escaping bugs, no type safety
- **try? swallowing DecodingError** – Silent failures, data loss, debugging nightmares

### Medium-Severity Issues
- **JSONSerialization instead of Codable** – Legacy pattern, more boilerplate, harder to maintain
- **Date properties without explicit strategy** – ISO 8601 dates fail to decode with the default strategy
- **DateFormatter without locale/timezone** – Locale-dependent parsing failures
- **Optional properties to avoid decode errors** – Masks structural problems

### Low-Severity Issues
- **Missing error context in catch blocks** – No debugging information when decoding fails

### Completeness Checks
- **What's missing** – camelCase structs with no snake_case mapping, String enums with no unknown case, encoder and decoder strategies that disagree across files, property wrappers that silently fall back, and API fields the struct drops

## Example Output

````markdown
## Codable Audit Results

### Summary
- Files scanned: 47
- Total issues: 5
  - HIGH: 2
  - MEDIUM: 2
  - LOW: 1

### 🔴 High Priority (2 issues)
- **src/API/Response.swift:45** – Manual JSON building with string interpolation
  ```swift
  let json = "{\"key\": \"\(value)\"}"
  ```
  **Fix**: Use JSONEncoder with Codable type
  **Impact**: Injection vulnerabilities, escaping bugs

- **src/Network/Parser.swift:112** – `try?` swallowing DecodingError
  ```swift
  let user = try? decoder.decode(User.self, from: data)
  ```
  **Fix**: Handle DecodingError cases explicitly
  **Impact**: Silent data loss, impossible to debug

### 🟡 Medium Priority (2 issues)
- **src/Models/User.swift:23** – Date property without explicit strategy
  **Fix**: Set decoder.dateDecodingStrategy = .iso8601
  **Impact**: ISO 8601 dates fail with `typeMismatch`

- **src/Legacy/OldAPI.swift:67** – JSONSerialization usage (migrate to Codable)
  **Fix**: Use modern Codable
  **Impact**: Less boilerplate, and type-checked fields

### 🟢 Low Priority (1 issue)
- **src/Utils/Parser.swift:89** – Missing error context in catch block

### Recommendations
1. **Immediate**: Fix all HIGH severity issues (silent failures, injection risks)
2. **This sprint**: Address MEDIUM severity (technical debt, potential bugs)
3. **Backlog**: Clean up LOW severity (code quality improvements)
````

## Usage Tips

**Scan specific files:**
```bash
/axiom:audit codable src/Network/
/axiom:audit codable APIClient.swift
```

**Before major releases:**
```bash
/axiom:audit codable
```
Review all HIGH priority issues before shipping.

**During code review:**
```bash
/axiom:audit codable NewFeature/
```
Catch Codable anti-patterns early.

## Related

- [codable-auditor](/agents/codable-auditor) – The agent that powers this command; you can also ask your assistant to "check my Codable code"
- [codable](/skills/persistence/codable) – The Codable patterns and anti-patterns behind each finding
- [swift-concurrency](/skills/concurrency/swift-concurrency) – Codable types that cross actors and need `Sendable`
- [networking](/skills/integration/networking) – Network.framework's `Coder` protocol
- [swiftdata](/skills/persistence/swiftdata) – Codable properties on `@Model` types

## Why This Command Matters

**Silent data loss** is one of the hardest categories of bugs to debug in production:
- No crash logs (just missing data)
- Intermittent (only certain API responses trigger it)
- Hard to reproduce (timezone or locale-specific)
- Costly (lost customer data, support burden)

This command catches these issues **before** they reach production.
