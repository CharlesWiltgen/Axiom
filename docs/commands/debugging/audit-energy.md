---
name: audit-energy
description: Scan for battery-drain anti-patterns — timer abuse, polling, continuous location, background-mode misuse
---

# /axiom:audit energy

Scan the codebase for battery-drain anti-patterns and energy-inefficient APIs.

## What This Command Does

Launches the **energy-auditor** agent to flag patterns that quietly burn battery — timers that never fire usefully, polling where push would do, continuous location requests, and background modes declared but never used.

## What It Checks

1. **Timer abuse** – timers without `tolerance`, timers that fire more often than their feature needs, and repeating timers that are never invalidated
2. **Polling instead of push** – network fetches on a timer where push notifications or a discretionary `URLSession` would do
3. **Continuous location** – `startUpdatingLocation` without `stop`, or `desiredAccuracy` set higher than the use-case needs
4. **Animation leaks** – running animations on hidden views, infinite repeats not cancelled in `viewWillDisappear`
5. **Background mode misuse** – declared background modes with no matching code, audio sessions never deactivated, `BGTaskScheduler` launch handlers that never call `setTaskCompleted`
6. **Network, GPU and disk waste** – many small unbatched requests, blur and heavy shadows over dynamic content, frequent small writes

## Usage

```
/axiom:audit energy
```

In Cursor and Pi the command is `/axiom-audit energy`. In Codex, ask for the `axiom-audit-energy` skill. You can also just ask your assistant to check your app for battery drain.

## Related

- [energy-auditor](/agents/energy-auditor) – The agent that powers this command
- [energy-ref](/reference/energy-ref) – Energy optimization reference
