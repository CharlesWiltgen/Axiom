# Diagnostic Skills

Systematic diagnostics for production issues with mandatory workflows and pressure scenario defense.

## Diagnostic Skills

| Skill | Description |
|-------|-------------|
| [**accessibility-diag**](./accessibility-diag) | VoiceOver, Dynamic Type, color contrast, touch targets — WCAG compliance and Accessibility Nutrition Labels |
| [**app-store-diag**](./app-store-diag) | App Store rejections, metadata issues, review guidelines — submission failure diagnostics |
| [**background-processing-diag**](./background-processing-diag) | Background tasks not executing, BGTaskScheduler debugging, scheduling factors — background processing diagnostics |
| [**camera-capture-diag**](./camera-capture-diag) | Camera freezes, preview rotation, capture failures — AVCaptureSession diagnostics |
| [**cloud-sync-diag**](./cloud-sync-diag) | CloudKit errors, iCloud Drive sync failures, quota exceeded — systematic cloud sync diagnostics with production crisis defense |
| [**code-signing-diag**](./code-signing-diag) | Certificate not found, provisioning profile mismatch, errSecInternalComponent, ITMS upload errors — code signing diagnostics |
| [**core-data-diag**](./core-data-diag) | Schema migrations, thread-confinement, N+1 queries — Core Data diagnostics with production crisis defense |
| [**core-location-diag**](./core-location-diag) | Location updates not arriving, background location broken, authorization denied, geofence not triggering — Core Location diagnostics |
| [**coreml-diag**](./coreml-diag) | Core ML load errors, slow inference, memory growth, accuracy loss after compression |
| [**energy-diag**](./energy-diag) | Battery drain, device hot, background drain, cellular usage — symptom-based decision trees with time-cost analysis |
| [**foundation-models-adapters-diag**](./foundation-models-adapters-diag) | Adapter not found, invalid adapter name, tool calls that go silent from an adapter, context window over-consumed, accuracy drops — Foundation Models custom adapter diagnostics, including the adapter runtime's obsoletion in 27 |
| [**foundation-models-diag**](./foundation-models-diag) | Context exceeded, guardrail violations, slow generation — Foundation Models diagnostics with production crisis defense |
| [**foundation-models-evaluations-diag**](./foundation-models-evaluations-diag) | Metrics reading -1, pass rates that rise when harder samples are added, green suites that measured nothing — Evaluations framework diagnostics |
| [**isolation-inheritance-diag**](./isolation-inheritance-diag) | `_dispatch_assert_queue_fail`, `_swift_task_checkIsolatedSwift` — warning-free Swift 6 builds that crash from closure/delegate isolation inheritance (Combine, NotificationCenter, CLLocationManager, PHPhotoLibraryChangeObserver) or race silently (PhotoKit `performChanges`) |
| [**keychain-diag**](./keychain-diag) | SecItem failures, lost keychain items, platform-specific quirks — Keychain Services diagnostics |
| [**mapkit-diag**](./mapkit-diag) | Annotations not appearing, search failures, directions errors — MapKit diagnostics |
| [**metal-migration-diag**](./metal-migration-diag) | Shader compilation failures, rendering artifacts, performance issues — Metal migration diagnostics |
| [**networking-diag**](./networking-diag) | Connection timeouts, TLS failures, data arrival issues — Network.framework diagnostics with production crisis defense |
| [**payments-diag**](./payments-diag) | No payment sheet, merchant validation, PSP rejection, passes that won't import, App Review payment rejections — Apple Pay and Wallet diagnostics |
| [**push-notifications-diag**](./push-notifications-diag) | Notifications not arriving, token registration failed, works in dev not production, silent push throttled, rich media missing — push notification diagnostics with delivery log analysis |
| [**realitykit-diag**](./realitykit-diag) | Entity loading failures, physics issues, rendering problems — RealityKit diagnostics |
| [**siri-audio-diag**](./siri-audio-diag) | Siri says "I can't play that" or "hasn't added support for that with Siri", can't find items by name, or works only while the app is open — Siri playback diagnostics for audio apps |
| [**spritekit-diag**](./spritekit-diag) | Physics contacts not firing, frame drops, tunneling, coordinate confusion — SpriteKit diagnostics |
| [**storage-diag**](./storage-diag) | Files disappeared, backup too large, file access errors — systematic local storage diagnostics with production crisis defense |
| [**swiftdata-migration-diag**](./swiftdata-migration-diag) | SwiftData migration crashes, relationship preservation failures, device vs simulator issues — schema migration diagnostics with testing workflows |
| [**swiftui-debugging-diag**](./swiftui-debugging-diag) | Intermittent view updates, complex state dependencies, Self._printChanges() analysis — systematic SwiftUI debugging with Instruments integration |
| [**swiftui-nav-diag**](./swiftui-nav-diag) | Navigation not responding, deep links showing wrong screen, state lost on tab switch — SwiftUI navigation diagnostics with production crisis defense |
| [**vision-diag**](./vision-diag) | Subject not detected, hand pose missing, text recognition wrong, barcode issues, performance problems — Vision framework diagnostics |
| [**watch-device-diag**](./watch-device-diag) | Xcode can't install, launch, or attach to an Apple Watch; Watch missing or `unavailable` in Device Hub — separates the CoreDevice tunnel from WatchConnectivity |

## Quality Standards

Diagnostic skills are reviewed against 4 criteria plus mandatory workflows:

1. **Accuracy** – Every claim cited to official sources, code tested
2. **Completeness** – 80%+ coverage, edge cases documented, troubleshooting sections
3. **Clarity** – Examples first, scannable structure, jargon defined
4. **Practical Value** – Copy-paste ready, expert checklists, real-world impact
5. **Mandatory Workflows** – Required diagnostic steps with pressure scenario defense

Diagnostic skills add pressure scenario defense for production crisis situations.

## Related Resources

- [Reference](/reference/) – Comprehensive API guides without workflows
- [Skills](/skills/) – Discipline-enforcing TDD-tested workflows
- [Commands](/commands/) – Quick automated scans
