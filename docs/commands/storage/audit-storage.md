---
name: audit-storage
description: Scan your Swift code for file storage mistakes — data in tmp/, backup bloat, missing file protection, wrong locations and oversized UserDefaults — with file:line references and severity ratings
---

# /axiom:audit storage

Scans your Swift code for the storage mistakes that lose user data, fill the user's iCloud backup, or leave sensitive data exposed, and reports each finding with its file, line and severity. The command launches the storage-auditor agent, which only reads and searches your code; it never changes it.

## When to Use

Run this command when:
- Users report files or downloads that disappeared
- Your app's iCloud backup is larger than it should be
- You write tokens, credentials or personal data to disk
- A widget or extension can't see data the app wrote
- You're preparing a release

## What It Checks

### Five Known Anti-Patterns

| Pattern | Severity | What it looks for |
|---------|----------|-------------------|
| Data in tmp/ | Critical | Files written to `tmp/` that need to outlive the moment; iOS purges `tmp/` while the app isn't running |
| Backup bloat | High | Large regenerable files in Documents/ or Application Support/ without `isExcludedFromBackup` |
| Wrong location | High | User content hidden in Application Support/, caches and downloads in Documents/, app state in `tmp/` |
| Missing file protection | Medium | Sensitive writes that rely on the default protection level instead of `.complete` |
| Large UserDefaults | Medium | Data blobs and growing collections stored in UserDefaults |

The agent reads the surrounding code for every match before reporting it, so a staging file deleted within the same call, a small configuration file, or a public thumbnail cache isn't flagged. Files in Caches/ are already excluded from backup.

### What's Missing

Beyond the known patterns, the agent maps where the app stores data, then looks for what's absent:
- Tokens and credentials kept in files instead of the Keychain
- Extensions and widgets that need an App Group container the app doesn't use
- Caches with no size limit or eviction
- Files left behind when the record they belong to is deleted
- No handling for a full disk, or for a user signed out of iCloud
- Findings that combine into something worse, such as a token in a file, which goes into device backups even with `.complete` protection

## Usage

```
/axiom:audit storage
```

In Cursor and Pi the command is `/axiom-audit storage`. In Codex, ask for the `axiom-audit-storage` skill. You can also just ask your assistant to check how your app stores files.

The report includes:
- A storage map: which locations the app uses, and for what
- Issue counts by severity
- A storage health score of **SAFE**, **FRAGILE**, or **DANGEROUS**
- Coverage counts: how many regenerable writes set backup exclusion, and how many writes set explicit file protection
- Each issue with its `file:line`, impact, and a code fix

When a category has more than 50 issues, the report shows the top 10 and the total.

## Example Output

An excerpt, in the agent's report format:

```markdown
## Storage Health Score

| Metric | Value |
|--------|-------|
| Sensitive data in Keychain | no (1 token file) |
| tmp/ usage | persistence-intent |
| **Health** | **DANGEROUS** |

## Issues by Severity

### [CRITICAL/HIGH] Files in tmp/: Downloads written to tmp/
**File**: DownloadManager.swift:45
**Phase**: 2: Detection
**Issue**: Completed downloads are moved into `tmp/` and never moved out
**Impact**: iOS purges `tmp/` while the app isn't running, and the downloads are lost
**Fix**: Move them to Caches/, which iOS clears only when storage runs low and doesn't back up

### [HIGH/HIGH] Sensitive Data: Auth token written to a file
**File**: AuthManager.swift:34
**Phase**: 4: Compound
**Issue**: The refresh token is written to Application Support/
**Impact**: The token is copied into device backups and comes back on any device they're restored to
**Fix**: Store it in the Keychain with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`
```

## Related

- [storage-auditor](/agents/storage-auditor) – The agent this command runs
- [storage](/skills/persistence/storage) – Deciding where each kind of data belongs, once the audit has found what's misplaced
- [storage-diag](/diagnostic/storage-diag) – Diagnosing files that already disappeared or backups that already grew
- [file-protection-ref](/reference/file-protection-ref) – What each protection level allows, for the file-protection findings
- [security-privacy-scanner](/agents/security-privacy-scanner) – Scans for secrets and credentials beyond the ones stored in files
- [health-check](/agents/health-check) – Runs this audit together with every other relevant auditor
