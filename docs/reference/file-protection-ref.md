---
name: file-protection-ref
description: Complete FileProtectionType reference — encryption levels, background access, security patterns
---

# File Protection Reference

Comprehensive reference for iOS file encryption and data protection APIs using FileProtectionType.

## Overview

iOS Data Protection provides hardware-accelerated file encryption tied to device passcode. Choose the right protection level based on data sensitivity and background access requirements.

## Protection Levels

### .complete
- **Encrypted**: Always
- **Accessible**: Only while unlocked
- **Use For**: Sensitive data (health, financial)
- **Background Access**: Only while the device is unlocked

### .completeUnlessOpen
- **Encrypted**: Always
- **Accessible**: While unlocked, or while already open
- **Use For**: Large downloads, videos
- **Background Access**: ✅ If already open, or to create a new file

### .completeUntilFirstUserAuthentication
- **Encrypted**: Always
- **Accessible**: After first unlock following boot
- **Use For**: Most app data (already the default)
- **Background Access**: ✅ Yes

### .none
- **Encrypted**: Always, but the key isn't protected by the passcode
- **Accessible**: Always
- **Use For**: Non-sensitive files your code must read before the first unlock after a restart
- **Background Access**: ✅ Yes

## Common Patterns

### Set Protection at Creation

```swift
try data.write(to: url, options: .completeFileProtection)
```

### Change Existing File

```swift
try FileManager.default.setAttributes(
    [.protectionKey: FileProtectionType.complete],
    ofItemAtPath: url.path
)
```

### Handle Background Access

```swift
// ❌ WRONG: .complete files can't be opened while the device is locked
try data.write(to: url, options: .completeFileProtection)
// Background task fails when locked

// ✅ CORRECT: Use .completeUntilFirstUserAuthentication
try data.write(
    to: url,
    options: .completeFileProtectionUntilFirstUserAuthentication
)
```

## File Protection vs Keychain

| Use Case | Recommended | Why |
|----------|-------------|-----|
| Passwords, tokens | **Keychain** | Designed for small secrets |
| Large data | **File Protection** | Efficient for large data |
| User documents | **File Protection** | Natural file storage |

## Use This Skill When

- Protecting sensitive user data
- Choosing FileProtectionType
- Debugging "file not accessible" errors when locked
- Implementing secure file storage
- Handling background file access

**Related**: storage, storage-diag, storage-management-ref
