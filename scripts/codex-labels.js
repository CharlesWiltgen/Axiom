// Hand-written Codex `interface.short_description` labels, one per emitted Codex skill
// (Axiom-fzke). Codex's skill-creator spec (references/openai_yaml.md) defines the field
// as a "human-facing short UI blurb (25–64 chars) for quick scanning", and OpenAI's own
// skills write it as an imperative phrase ("Debug failing GitHub Actions CI"). Deriving it
// from trigger-condition descriptions produced 120-char cuts and 11-char fragments.
// openai.yaml is read by the harness, not the model, so a label may say what the skill
// does. A separate module because build-codex.ts writes its output as soon as it is
// imported; .js to match the other codex-*.js modules. build-codex.ts validates the whole
// map before it deletes anything (validateCodexLabels).

export const SHORT_DESCRIPTION_MIN = 25;
export const SHORT_DESCRIPTION_MAX = 64;

/** @type {Readonly<Record<string, string>>} */
export const CODEX_SHORT_DESCRIPTIONS = Object.freeze({
  // Routers
  'axiom-accessibility': 'Fix and audit VoiceOver, Dynamic Type, contrast',
  'axiom-ai': 'Build with Foundation Models, Core ML and speech',
  'axiom-apple-docs': 'Read Apple\'s docs and Swift compiler diagnostics',
  'axiom-build': 'Fix build failures, Xcode and simulator problems',
  'axiom-concurrency': 'Write Swift 6 concurrency and fix data races',
  'axiom-data': 'Persist data with SwiftData, Core Data, GRDB, CloudKit',
  'axiom-design': 'Apply the HIG, Liquid Glass and SF Symbols',
  'axiom-games': 'Build games with SpriteKit, SceneKit, RealityKit',
  'axiom-graphics': 'Render with Metal, RealityKit, AR and USD',
  'axiom-health': 'Build HealthKit and WorkoutKit features',
  'axiom-integration': 'Add widgets, Siri, Live Activities and system features',
  'axiom-location': 'Use Core Location, geofencing and MapKit',
  'axiom-macos': 'Build macOS apps: windows, menus, sandbox, AppKit',
  'axiom-media': 'Work with camera, photos, audio, haptics and music',
  'axiom-networking': 'Build and debug URLSession and Network connections',
  'axiom-payments': 'Take Apple Pay and Tap to Pay; issue Wallet passes',
  'axiom-performance': 'Diagnose slow apps, memory growth and battery drain',
  'axiom-security': 'Secure credentials, passkeys, encryption and signing',
  'axiom-shipping': 'Submit to the App Store and handle App Review',
  'axiom-swift': 'Write modern Swift and work with its toolchain',
  'axiom-swiftui': 'Build, debug and speed up SwiftUI views',
  'axiom-testing': 'Write fast, reliable Swift Testing and XCTest tests',
  'axiom-tools': 'Use Axiom\'s build, log, crash, UI and trace tools',
  'axiom-uikit': 'Bridge, modernize and debug UIKit and Auto Layout',
  'axiom-vision': 'Detect text, barcodes, poses and subjects in images',
  'axiom-watchos': 'Build watchOS apps, widgets and complications',
  'axiom-xcode-mcp': 'Drive Xcode through its MCP tools',

  // Agent skills (explicit-invoke only)
  'axiom-analyze-crash': 'Symbolicate and triage a crash log or report',
  'axiom-analyze-swift-performance': 'Find ARC, allocation and generics costs in Swift',
  'axiom-analyze-swiftui-performance': 'Find SwiftUI patterns that slow views and scrolling',
  'axiom-analyze-test-failures': 'Diagnose why a test fails, flakes or breaks only in CI',
  'axiom-analyze-triage': 'Triage grouped crashes and hangs from Sentry or ASC',
  'axiom-audit-accessibility': 'Audit code for accessibility and WCAG issues',
  'axiom-audit-camera': 'Audit camera, video and audio capture code',
  'axiom-audit-codable': 'Audit Codable and JSON encoding and decoding',
  'axiom-audit-concurrency': 'Audit code for Swift 6 concurrency and data races',
  'axiom-audit-core-data': 'Audit Core Data for migration and data safety',
  'axiom-audit-database-schema': 'Audit SQLite and GRDB schema migrations',
  'axiom-audit-energy': 'Audit code for battery drain and energy waste',
  'axiom-audit-foundation-models': 'Audit Foundation Models sessions and @Generable',
  'axiom-audit-grdb-performance': 'Audit GRDB queries, observation and setup',
  'axiom-audit-iap': 'Audit StoreKit purchases and subscriptions',
  'axiom-audit-icloud': 'Audit iCloud and CloudKit sync code',
  'axiom-audit-liquid-glass': 'Audit UI for Liquid Glass adoption',
  'axiom-audit-memory': 'Audit code for retain cycles and memory leaks',
  'axiom-audit-networking': 'Audit networking code for deprecated APIs and anti-patterns',
  'axiom-audit-resize': 'Audit an app for resizable windows and iPhone Duo',
  'axiom-audit-siri-ai': 'Audit tool intents and App Skills for Siri AI',
  'axiom-audit-spritekit': 'Audit SpriteKit physics, draw calls and actions',
  'axiom-audit-storage': 'Audit file storage, backups and data loss risks',
  'axiom-audit-swiftdata': 'Audit SwiftData models, migrations and queries',
  'axiom-audit-swiftui-architecture': 'Audit SwiftUI architecture and testability',
  'axiom-audit-swiftui-layout': 'Audit SwiftUI layouts across devices and sizes',
  'axiom-audit-swiftui-nav': 'Audit SwiftUI navigation, deep links and restoration',
  'axiom-audit-testing': 'Audit tests for flakiness, speed and Swift Testing',
  'axiom-audit-textkit': 'Audit TextKit, text views and Writing Tools support',
  'axiom-audit-touch': 'Audit a Mac app for touch input support',
  'axiom-audit-ux-flow': 'Audit user flows for dead ends and missing states',
  'axiom-debug-tests': 'Fix failing tests and re-run them until they pass',
  'axiom-fix-build': 'Diagnose and fix Xcode build failures',
  'axiom-health-check': 'Run every relevant auditor across a project',
  'axiom-implement-iap': 'Add StoreKit 2 purchases and subscriptions',
  'axiom-modernize': 'Migrate to @Observable and modern SwiftUI APIs',
  'axiom-optimize-build': 'Find and fix what makes Xcode builds slow',
  'axiom-profile-performance': 'Record and analyze Instruments traces from the CLI',
  'axiom-resolve-spm': 'Resolve Swift package conflicts and link errors',
  'axiom-run-tests': 'Run XCUITests and read their results',
  'axiom-scan-security-privacy': 'Scan for secrets, privacy manifest and storage risks',
  'axiom-swift-simplifier': 'Simplify Swift code without changing behavior',
  'axiom-test-simulator': 'Drive and check the iOS Simulator: UI, logs, VoiceOver',
  'axiom-validate-screenshots': 'Check App Store screenshots before submission',
});

const FORBIDDEN = /\.\.\.|…|^Use (when|to|for)\b|^The user\b|["\\\p{Cc}]/u;

/**
 * Every problem with the label map for the skills a Codex build emits: missing labels,
 * stale labels, labels outside 25–64 chars, and truncation or trigger wording. Quotes,
 * backslashes and control characters are refused too: they have no place in a one-line
 * UI label. Empty when the map is complete.
 * @param {{ name: string, source: string }[]} emitted Codex skill name and its source
 *   (the router suite or the agent it is generated from)
 * @param {Readonly<Record<string, string>>} [labels]
 * @returns {string[]}
 */
export function validateCodexLabels(emitted, labels = CODEX_SHORT_DESCRIPTIONS) {
  const problems = [];
  const names = new Set(emitted.map((e) => e.name));
  for (const { name, source } of emitted) {
    if (!(name in labels)) problems.push(`missing: ${name} (from ${source}) has no label`);
  }
  for (const [name, label] of Object.entries(labels)) {
    if (!names.has(name)) problems.push(`stale: ${name} is not a Codex skill any more`);
    if (label.length < SHORT_DESCRIPTION_MIN || label.length > SHORT_DESCRIPTION_MAX) {
      problems.push(`length: ${name} is ${label.length} chars ("${label}")`);
    }
    if (FORBIDDEN.test(label)) problems.push(`wording: ${name} ("${label}") is truncated, trigger wording, or holds a quote, backslash or control character`);
  }
  return problems;
}

export const LABEL_GUIDANCE = 'Edit scripts/codex-labels.js: one label per Codex skill, 25–64 chars, an imperative phrase saying what the skill does (not when to use it).';

/** @param {string} skillName */
export function codexShortDescription(skillName) {
  const label = CODEX_SHORT_DESCRIPTIONS[skillName];
  if (label === undefined) throw new Error(`No Codex short_description for ${skillName}. ${LABEL_GUIDANCE}`);
  return label;
}
