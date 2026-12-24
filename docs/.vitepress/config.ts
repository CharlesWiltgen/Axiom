import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'

export default withMermaid(defineConfig({
  title: 'Axiom',
  description: 'Battle-tested Claude Code skills, autonomous agents, and tools for Apple platform development',
  base: '/Axiom/',
  srcExclude: [
    '**/public/plugins/**',
    // Internal planning — defence-in-depth alongside .gitignore and the
    // "Internal Planning Docs" check in scripts/pre-deploy.ts.
    'superpowers/**',
    'plans/**',
    'specs/**',
  ],
  cleanUrls: true,
  appearance: 'dark',

  head: [
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: 'Axiom — Claude Code Agents for iOS Development' }],
    ['meta', { property: 'og:description', content: 'Battle-tested Claude Code skills, agents, and tools for modern xOS development — Swift 6, SwiftUI, Liquid Glass, Apple Intelligence, and more' }],
    ['meta', { property: 'og:image', content: 'https://charleswiltgen.github.io/Axiom/og-image.png' }],
    ['meta', { property: 'og:url', content: 'https://charleswiltgen.github.io/Axiom/' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:title', content: 'Axiom — Claude Code Agents for iOS Development' }],
    ['meta', { name: 'twitter:description', content: 'Battle-tested Claude Code skills, agents, and tools for modern xOS development' }],
    ['meta', { name: 'twitter:image', content: 'https://charleswiltgen.github.io/Axiom/og-image.png' }],
  ],

  themeConfig: {
    search: {
      provider: 'local'
    },

    nav: [
      { text: 'Get Started', link: '/start/' },
      { text: 'Skills', link: '/skills/' },
      { text: 'Agents', link: '/agents/' },
      { text: 'Commands', link: '/commands/' },
      { text: 'Tools', link: '/tools/' },
      { text: 'Hooks', link: '/hooks/' },
      { text: 'Reference', link: '/reference/' },
      { text: 'Diagnostic', link: '/diagnostic/' }
    ],

    sidebar: {
      '/SharePlay': [
        {
          text: 'SharePlay',
          items: [
            { text: 'Overview', link: '/SharePlay' },
            { text: 'SharePlay', link: '/skills/integration/shareplay' },
            { text: 'Coordinated Playback', link: '/skills/integration/shareplay-playback' },
            { text: 'GroupActivities Reference', link: '/reference/shareplay-ref' }
          ]
        }
      ],
      '/tools/': [
        {
          text: 'Tools',
          items: [
            { text: 'Overview', link: '/tools/' },
            { text: 'axbuild (Build & Test Capture)', link: '/tools/#axbuild' },
            { text: 'xclog (Console Capture)', link: '/reference/xclog-ref' },
            { text: 'xcprof (Trace Capture & Analysis)', link: '/reference/xcprof-ref' },
            { text: 'xcproject (Project Inspection)', link: '/tools/#xcproject' },
            { text: 'axsym (Crash Symbolication)', link: '/reference/axsym-ref' },
            { text: 'axui (UI & Accessibility)', link: '/reference/axui-ref' }
          ]
        },
        {
          text: 'Related',
          items: [
            { text: 'AXe (Simulator Automation)', link: '/reference/axe-ref' },
            { text: 'Device Control (Device Hub, devicectl)', link: '/reference/device-control-ref' },
            { text: 'xctrace', link: '/reference/xctrace-ref' }
          ]
        }
      ],
      '/start/': [
        {
          text: 'Get Started',
          items: [
            { text: 'Overview', link: '/start/' },
            {
              text: 'Install',
              collapsed: false,
              items: [
                { text: 'Claude Code', link: '/start/install' },
                { text: 'Claude App', link: '/start/claude-app-install' },
                { text: 'Cursor Plugin', link: '/start/cursor-install' },
                { text: 'MCP Server', link: '/start/mcp-install' },
                { text: 'Codex Plugin', link: '/start/codex-install' },
                { text: 'Pi Coding Agent', link: '/start/pi-install' },
                { text: 'Xcode Integration', link: '/start/xcode-setup' }
              ]
            },
            { text: 'Example Workflows', link: '/start/workflows' },
            { text: 'Skill Map', link: '/start/skill-map' },
            { text: 'Quality', link: '/start/quality' }
          ]
        }
      ],
      '/agents/': [
        {
          text: 'Agents',
          items: [
            { text: 'Overview', link: '/agents/' }
          ]
        },
        {
          text: 'Build & Environment',
          items: [
            { text: 'build-fixer', link: '/agents/build-fixer' },
            { text: 'build-optimizer', link: '/agents/build-optimizer' },
            { text: 'spm-conflict-resolver', link: '/agents/spm-conflict-resolver' }
          ]
        },
        {
          text: 'Code Quality',
          items: [
            { text: 'accessibility-auditor', link: '/agents/accessibility-auditor' },
            { text: 'codable-auditor', link: '/agents/codable-auditor' },
            { text: 'concurrency-auditor', link: '/agents/concurrency-auditor' },
            { text: 'energy-auditor', link: '/agents/energy-auditor' },
            { text: 'memory-auditor', link: '/agents/memory-auditor' },
            { text: 'swift-performance-analyzer', link: '/agents/swift-performance-analyzer' },
            { text: 'swift-simplifier', link: '/agents/swift-simplifier' },
            { text: 'textkit-auditor', link: '/agents/textkit-auditor' }
          ]
        },
        {
          text: 'UI & Design',
          items: [
            { text: 'liquid-glass-auditor', link: '/agents/liquid-glass-auditor' },
            { text: 'resize-auditor', link: '/agents/resize-auditor' },
            { text: 'swiftui-architecture-auditor', link: '/agents/swiftui-architecture-auditor' },
            { text: 'swiftui-layout-auditor', link: '/agents/swiftui-layout-auditor' },
            { text: 'swiftui-performance-analyzer', link: '/agents/swiftui-performance-analyzer' },
            { text: 'swiftui-nav-auditor', link: '/agents/swiftui-nav-auditor' },
            { text: 'touch-auditor', link: '/agents/touch-auditor' },
            { text: 'ux-flow-auditor', link: '/agents/ux-flow-auditor' }
          ]
        },
        {
          text: 'Persistence & Storage',
          items: [
            { text: 'core-data-auditor', link: '/agents/core-data-auditor' },
            { text: 'database-schema-auditor', link: '/agents/database-schema-auditor' },
            { text: 'grdb-performance-auditor', link: '/agents/grdb-performance-auditor' },
            { text: 'icloud-auditor', link: '/agents/icloud-auditor' },
            { text: 'storage-auditor', link: '/agents/storage-auditor' },
            { text: 'swiftdata-auditor', link: '/agents/swiftdata-auditor' }
          ]
        },
        {
          text: 'Integration',
          items: [
            { text: 'camera-auditor', link: '/agents/camera-auditor' },
            { text: 'foundation-models-auditor', link: '/agents/foundation-models-auditor' },
            { text: 'iap-auditor', link: '/agents/iap-auditor' },
            { text: 'iap-implementation', link: '/agents/iap-implementation' },
            { text: 'networking-auditor', link: '/agents/networking-auditor' },
            { text: 'siri-ai-auditor', link: '/agents/siri-ai-auditor' }
          ]
        },
        {
          text: 'Shipping',
          items: [
            { text: 'screenshot-validator', link: '/agents/screenshot-validator' },
            { text: 'security-privacy-scanner', link: '/agents/security-privacy-scanner' }
          ]
        },
        {
          text: 'Testing',
          items: [
            { text: 'performance-profiler', link: '/agents/performance-profiler' },
            { text: 'simulator-tester', link: '/agents/simulator-tester' },
            { text: 'test-debugger', link: '/agents/test-debugger' },
            { text: 'test-failure-analyzer', link: '/agents/test-failure-analyzer' },
            { text: 'test-runner', link: '/agents/test-runner' },
            { text: 'testing-auditor', link: '/agents/testing-auditor' }
          ]
        },
        {
          text: 'Project-Wide',
          items: [
            { text: 'health-check', link: '/agents/health-check' }
          ]
        },
        {
          text: 'Misc',
          items: [
            { text: 'crash-analyzer', link: '/agents/crash-analyzer' },
            { text: 'triage-analyzer', link: '/agents/triage-analyzer' },
            { text: 'modernization-helper', link: '/agents/modernization-helper' }
          ]
        },
        {
          text: 'Games',
          items: [
            { text: 'spritekit-auditor', link: '/agents/spritekit-auditor' }
          ]
        }
      ],
      '/hooks/': [
        {
          text: 'Hooks',
          items: [
            { text: 'Overview', link: '/hooks/' }
          ]
        }
      ],
      '/commands/': [
        {
          text: 'Commands',
          items: [
            { text: 'Overview', link: '/commands/' }
          ]
        },
        {
          text: 'Build',
          items: [
            { text: '/axiom:audit build', link: '/commands/build/audit-build' },
            { text: '/axiom:fix-build', link: '/commands/build/fix-build' },
            { text: '/axiom:optimize-build', link: '/commands/build/optimize-build' },
            { text: '/axiom:resolve-deps', link: '/commands/build/resolve-deps' }
          ]
        },
        {
          text: 'Debugging',
          items: [
            { text: '/axiom:analyze-crash', link: '/commands/debugging/analyze-crash' },
            { text: '/axiom:triage', link: '/commands/debugging/triage' },
            { text: '/axiom:audit codable', link: '/commands/debugging/audit-codable' },
            { text: '/axiom:audit core-data', link: '/commands/debugging/audit-core-data' },
            { text: '/axiom:audit energy', link: '/commands/debugging/audit-energy' },
            { text: '/axiom:audit memory', link: '/commands/debugging/audit-memory' },
            { text: '/axiom:audit modernization', link: '/commands/debugging/audit-modernization' },
            { text: '/axiom:audit swift-performance', link: '/commands/debugging/audit-swift-performance' },
            { text: '/axiom:audit swift-simplify', link: '/commands/debugging/audit-swift-simplify' },
            { text: '/axiom:compare-traces', link: '/commands/debugging/compare-traces' },
            { text: '/axiom:modernize', link: '/commands/debugging/modernize' },
            { text: '/axiom:profile', link: '/commands/debugging/profile' }
          ]
        },
        {
          text: 'Testing',
          items: [
            { text: '/axiom:audit test-failures', link: '/commands/testing/audit-test-failures' },
            { text: '/axiom:audit testing', link: '/commands/testing/audit-testing' },
            { text: '/axiom:run-tests', link: '/commands/testing/run-tests' },
            { text: '/axiom:screenshot', link: '/commands/testing/screenshot' },
            { text: '/axiom:test-simulator', link: '/commands/testing/test-simulator' },
            { text: '/axiom:ui', link: '/commands/testing/ui' }
          ]
        },
        {
          text: 'Concurrency',
          items: [
            { text: '/axiom:audit concurrency', link: '/commands/concurrency/audit-concurrency' }
          ]
        },
        {
          text: 'UI & Design',
          items: [
            { text: '/axiom:audit liquid-glass', link: '/commands/ui-design/audit-liquid-glass' },
            { text: '/axiom:audit resize', link: '/commands/ui-design/audit-resize' },
            { text: '/axiom:audit swiftui-architecture', link: '/commands/ui-design/audit-swiftui-architecture' },
            { text: '/axiom:audit swiftui-layout', link: '/commands/ui-design/audit-swiftui-layout' },
            { text: '/axiom:audit swiftui-nav', link: '/commands/ui-design/audit-swiftui-nav' },
            { text: '/axiom:audit swiftui-performance', link: '/commands/ui-design/audit-swiftui-performance' },
            { text: '/axiom:audit textkit', link: '/commands/ui-design/audit-textkit' },
            { text: '/axiom:audit touch', link: '/commands/ui-design/audit-touch' },
            { text: '/axiom:audit ux-flow', link: '/commands/ui-design/audit-ux-flow' }
          ]
        },
        {
          text: 'Integration',
          items: [
            { text: '/axiom:audit camera', link: '/commands/integration/audit-camera' },
            { text: '/axiom:audit foundation-models', link: '/commands/integration/audit-foundation-models' },
            { text: '/axiom:audit iap', link: '/commands/integration/audit-iap' },
            { text: '/axiom:audit networking', link: '/commands/integration/audit-networking' },
            { text: '/axiom:audit siri-ai', link: '/commands/integration/audit-siri-ai' },
            { text: '/axiom:siri', link: '/commands/integration/siri' }
          ]
        },
        {
          text: 'Storage',
          items: [
            { text: '/axiom:audit database-schema', link: '/commands/storage/audit-database-schema' },
            { text: '/axiom:audit grdb-performance', link: '/commands/storage/audit-grdb-performance' },
            { text: '/axiom:audit icloud', link: '/commands/storage/audit-icloud' },
            { text: '/axiom:audit storage', link: '/commands/storage/audit-storage' },
            { text: '/axiom:audit swiftdata', link: '/commands/storage/audit-swiftdata' }
          ]
        },
        {
          text: 'Accessibility',
          items: [
            { text: '/axiom:audit accessibility', link: '/commands/accessibility/audit-accessibility' }
          ]
        },
        {
          text: 'Games',
          items: [
            { text: '/axiom:audit spritekit', link: '/commands/games/audit-spritekit' }
          ]
        },
        {
          text: 'Shipping',
          items: [
            { text: '/axiom:audit screenshots', link: '/commands/shipping/audit-screenshots' },
            { text: '/axiom:audit security', link: '/commands/shipping/audit-security' }
          ]
        },
        {
          text: 'Project-Wide',
          items: [
            { text: '/axiom:health-check', link: '/commands/health-check' }
          ]
        },
        {
          text: 'Utility',
          items: [
            { text: '/axiom:ask', link: '/commands/utility/ask' },
            { text: '/axiom:audit', link: '/commands/utility/audit' },
            { text: '/axiom:status', link: '/commands/utility/status' }
          ]
        }
      ],
      '/skills/': [
        {
          text: 'Skills',
          items: [
            { text: 'Overview', link: '/skills/' },
            { text: 'Getting Started', link: '/skills/getting-started' }
          ]
        },
        {
          text: 'UI & Design',
          items: [
            { text: 'Overview', link: '/skills/ui-design/' },
            { text: 'App Composition', link: '/skills/ui-design/app-composition' },
            { text: 'HIG (Human Interface Guidelines)', link: '/skills/ui-design/hig' },
            { text: 'iPhone Duo', link: '/skills/ui-design/iphone-duo' },
            { text: 'Liquid Glass', link: '/skills/ui-design/liquid-glass' },
            { text: 'PencilKit & PaperKit', link: '/skills/ui-design/pencilkit-paperkit' },
            { text: 'Resizable Rendering', link: '/skills/ui-design/resizable-rendering' },
            { text: 'SF Symbols', link: '/skills/ui-design/sf-symbols' },
            { text: 'SwiftUI Architecture', link: '/skills/ui-design/swiftui-architecture' },
            { text: 'SwiftUI Layout', link: '/skills/ui-design/swiftui-layout' },
            { text: 'SwiftUI Navigation', link: '/skills/ui-design/swiftui-nav' },
            { text: 'SwiftUI Presentations', link: '/skills/ui-design/swiftui-presentations' },
            { text: 'SwiftUI Performance', link: '/skills/ui-design/swiftui-performance' },
            { text: 'SwiftUI Previews', link: '/skills/ui-design/swiftui-previews' },
            { text: 'SwiftUI Hot Reload', link: '/skills/ui-design/swiftui-hot-reload' },
            { text: 'SwiftUI Debugging', link: '/skills/ui-design/swiftui-debugging' },
            { text: 'SwiftUI Gestures', link: '/skills/ui-design/swiftui-gestures' },
            { text: 'Toolbars', link: '/skills/ui-design/toolbars' },
            { text: 'UIKit Adaptive Layout', link: '/skills/ui-design/uikit-adaptive-layout' },
            { text: 'UIKit-SwiftUI Bridging', link: '/skills/ui-design/uikit-bridging' },
            { text: 'UIKit Animation Debugging', link: '/skills/ui-design/uikit-animation-debugging' },
            { text: 'UIKit Modernization', link: '/skills/ui-design/uikit-modernization' },
            { text: 'UX Flow Audit', link: '/skills/ui-design/ux-flow-audit' }
          ]
        },
        {
          text: 'Debugging',
          items: [
            { text: 'Overview', link: '/skills/debugging/' },
            { text: 'App Launch Performance', link: '/skills/debugging/app-launch' },
            { text: 'Auto Layout Debugging', link: '/skills/debugging/auto-layout-debugging' },
            { text: 'Build Debugging', link: '/skills/debugging/build-debugging' },
            { text: 'Build Performance', link: '/skills/debugging/build-performance' },
            { text: 'Code Signing', link: '/skills/debugging/code-signing' },
            { text: 'Deep Link Debugging', link: '/skills/debugging/deep-link-debugging' },
            { text: 'Display Performance', link: '/skills/debugging/display-performance' },
            { text: 'Energy Optimization', link: '/skills/debugging/energy' },
            { text: 'Hang Diagnostics', link: '/skills/debugging/hang-diagnostics' },
            { text: 'LLDB Debugging', link: '/skills/debugging/lldb' },
            { text: 'Memory Debugging', link: '/skills/debugging/memory-debugging' },
            { text: 'Objective-C Block Retain Cycles', link: '/skills/debugging/objc-block-retain-cycles' },
            { text: 'Performance Profiling', link: '/skills/debugging/performance-profiling' },
            { text: 'Production Triage', link: '/skills/debugging/production-triage' },
            { text: 'TestFlight Triage', link: '/skills/debugging/testflight-triage' },
            { text: 'Timer Safety Patterns', link: '/skills/debugging/timer-patterns' },
            { text: 'Trace Comparison', link: '/skills/debugging/trace-comparison' },
            { text: 'Xcode Debugging', link: '/skills/debugging/xcode-debugging' }
          ]
        },
        {
          text: 'Concurrency',
          items: [
            { text: 'Overview', link: '/skills/concurrency/' },
            { text: 'Swift Concurrency', link: '/skills/concurrency/swift-concurrency' },
            { text: 'Combine Patterns', link: '/skills/concurrency/combine-patterns' },
            { text: 'Modern Swift Idioms', link: '/skills/concurrency/swift-modern' },
            { text: 'assumeIsolated', link: '/skills/concurrency/assume-isolated' },
            { text: 'Concurrency Profiling', link: '/skills/concurrency/concurrency-profiling' },
            { text: 'Ownership Conventions', link: '/skills/concurrency/ownership-conventions' },
            { text: 'Swift Performance', link: '/skills/concurrency/swift-performance' },
            { text: 'Synchronization', link: '/skills/concurrency/synchronization' }
          ]
        },
        {
          text: 'Persistence & Storage',
          items: [
            { text: 'Overview', link: '/skills/persistence/' },
            { text: 'Codable (JSON Encoding/Decoding)', link: '/skills/persistence/codable' },
            { text: 'Cloud Sync', link: '/skills/persistence/cloud-sync' },
            { text: 'Core Data', link: '/skills/persistence/core-data' },
            { text: 'Database Migration', link: '/skills/persistence/database-migration' },
            { text: 'GRDB', link: '/skills/persistence/grdb' },
            { text: 'GRDB Across App Groups', link: '/skills/persistence/grdb-app-groups' },
            { text: 'GRDB Performance', link: '/skills/persistence/grdb-performance' },
            { text: 'Sharing', link: '/skills/persistence/swift-sharing' },
            { text: 'SQLiteData', link: '/skills/persistence/sqlitedata' },
            { text: 'SQLiteData Migration', link: '/skills/persistence/sqlitedata-migration' },
            { text: 'Storage Decisions', link: '/skills/persistence/storage' },
            { text: 'SwiftData', link: '/skills/persistence/swiftdata' },
            { text: 'SwiftData Migration', link: '/skills/persistence/swiftdata-migration' }
          ]
        },
        {
          text: 'Integration',
          items: [
            { text: 'Overview', link: '/skills/integration/' },
            { text: 'AccessorySetupKit', link: '/skills/integration/accessorysetupkit' },
            { text: 'App Discoverability', link: '/skills/integration/app-discoverability' },
            { text: 'App Intents: Traps That Compile', link: '/skills/integration/app-intents' },
            { text: 'Apple Documentation Access', link: '/skills/integration/apple-docs' },
            { text: 'Apple Docs Research', link: '/skills/integration/apple-docs-research' },
            { text: 'Apple Pay', link: '/skills/integration/apple-pay' },
            { text: 'Apple Pay vs IAP (boundary)', link: '/skills/integration/apple-pay-vs-iap' },
            { text: 'Apple Pay for the Web', link: '/skills/integration/apple-pay-web' },
            { text: 'App Intents', link: '/reference/app-intents-ref' },
            { text: 'Background Assets', link: '/skills/integration/background-assets' },
            { text: 'Background Processing', link: '/skills/integration/background-processing' },
            { text: 'CallKit & LiveCommunicationKit', link: '/skills/integration/callkit-livecommunicationkit' },
            { text: 'Camera Capture', link: '/skills/integration/camera-capture' },
            { text: 'CarPlay HIG', link: '/skills/integration/carplay-hig' },
            { text: 'Core Location', link: '/skills/integration/core-location' },
            { text: 'DockKit (Motorized Stands)', link: '/skills/integration/dockkit' },
            { text: 'EventKit & Contacts', link: '/skills/integration/eventkit-contacts' },
            { text: 'Extensions & Widgets', link: '/skills/integration/extensions-widgets' },
            { text: 'Foundation Models (Apple Intelligence)', link: '/skills/integration/foundation-models' },
            { text: 'Foundation Models Custom Adapters', link: '/skills/integration/foundation-models-adapters' },
            { text: 'Foundation Models Guardrails', link: '/skills/integration/foundation-models-guardrails' },
            { text: 'Evaluation-Driven Development', link: '/skills/integration/foundation-models-evaluations' },
            { text: 'In-App Purchases (StoreKit 2)', link: '/skills/integration/in-app-purchases' },
            { text: 'Live Activities (ActivityKit)', link: '/skills/integration/live-activities' },
            { text: 'Local Push Connectivity', link: '/skills/integration/local-push-connectivity' },
            { text: 'Localization', link: '/skills/integration/localization' },
            { text: 'MapKit', link: '/skills/integration/mapkit' },
            { text: 'Media Intelligence', link: '/skills/computer-vision/media-intelligence' },
            { text: 'Music Library (Apple Music)', link: '/skills/integration/music-library' },
            { text: 'Music Understanding', link: '/skills/integration/music-understanding' },
            { text: 'Networking', link: '/skills/integration/networking' },
            { text: 'Networking (Legacy iOS 12-25)', link: '/skills/integration/networking-legacy' },
            { text: 'Now Playing', link: '/skills/integration/now-playing' },
            { text: 'Photo Library', link: '/skills/integration/photo-library' },
            { text: 'Privacy UX', link: '/skills/integration/privacy-ux' },
            { text: 'Push Notifications', link: '/skills/integration/push-notifications' },
            { text: 'Screen Capture (ScreenCaptureKit)', link: '/skills/integration/screen-capture' },
            { text: 'SharePlay (overview)', link: '/SharePlay' },
            { text: 'SharePlay', link: '/skills/integration/shareplay' },
            { text: 'SharePlay Coordinated Playback', link: '/skills/integration/shareplay-playback' },
            { text: 'ShazamKit', link: '/skills/integration/shazamkit' },
            { text: 'Siri AI: Custom Actions and Content', link: '/skills/integration/siri-ai' },
            { text: 'Siri for Audio Apps', link: '/skills/integration/siri-audio' },
            { text: 'Siri for Notes, Lists, and Reminders Apps', link: '/skills/integration/siri-notes-reminders' },
            { text: 'Siri for Video Apps', link: '/skills/integration/siri-video' },
            { text: 'Suggested Actions (Apple Intelligence)', link: '/skills/integration/suggested-actions' },
            { text: 'System Media Routing (Casting)', link: '/skills/integration/system-media-routing' },
            { text: 'Tap to Pay on iPhone', link: '/skills/integration/tap-to-pay' },
            { text: 'tvOS', link: '/skills/integration/tvos' },
            { text: 'Wallet Orders', link: '/skills/integration/wallet-orders' },
            { text: 'Wallet Passes', link: '/skills/integration/wallet-passes' },
            { text: 'WeatherKit', link: '/skills/integration/weatherkit' }
          ]
        },
        {
          text: 'Security',
          items: [
            { text: 'Overview', link: '/skills/security/' },
            { text: 'Keychain', link: '/skills/security/keychain' },
            { text: 'CryptoKit', link: '/skills/security/cryptokit' },
            { text: 'Passkeys', link: '/skills/security/passkeys' },
            { text: 'Digital Credentials', link: '/skills/security/digital-credentials' },
            { text: 'App Attest', link: '/skills/security/app-attest' },
            { text: 'Agentic Security', link: '/skills/security/agentic-security' }
          ]
        },
        {
          text: 'HealthKit & WorkoutKit',
          items: [
            { text: 'Overview', link: '/skills/health/' },
            { text: 'Fundamentals', link: '/skills/health/fundamentals' },
            { text: 'Authorization & Privacy', link: '/skills/health/authorization-and-privacy' },
            { text: 'Queries', link: '/skills/health/queries' },
            { text: 'Sync & Background', link: '/skills/health/sync-and-background' },
            { text: 'Workouts', link: '/skills/health/workouts' },
            { text: 'WorkoutKit', link: '/skills/health/workoutkit' },
            { text: 'Wellbeing & Medications', link: '/skills/health/wellbeing-and-medications' },
            { text: 'Clinical & Mobility', link: '/skills/health/clinical-and-mobility' }
          ]
        },
        {
          text: 'Testing',
          items: [
            { text: 'Overview', link: '/skills/testing/' },
            { text: 'Swift Testing', link: '/skills/testing/swift-testing' },
            { text: 'Testing Async Code', link: '/skills/testing/testing-async' },
            { text: 'UI Testing', link: '/skills/ui-design/ui-testing' },
            { text: 'Recording UI Automation', link: '/skills/testing/ui-recording' },
            { text: 'XCUITest Automation', link: '/skills/testing/xctest-automation' }
          ]
        },
        {
          text: 'Computer Vision',
          items: [
            { text: 'Overview', link: '/skills/computer-vision/' },
            { text: 'Vision', link: '/skills/computer-vision/vision' },
            { text: 'Media Intelligence', link: '/skills/computer-vision/media-intelligence' }
          ]
        },
        {
          text: 'Machine Learning',
          items: [
            { text: 'Overview', link: '/skills/machine-learning/' },
            { text: 'iOS ML (hub)', link: '/skills/machine-learning/ios-ml' },
            { text: 'Core ML Conversion', link: '/skills/machine-learning/coreml-conversion' },
            { text: 'Core ML Compression', link: '/skills/machine-learning/coreml-compression' },
            { text: 'Core ML Training', link: '/skills/machine-learning/coreml-training' },
            { text: 'Core ML Deployment', link: '/skills/machine-learning/coreml' },
            { text: 'ML Training Paths', link: '/skills/machine-learning/training-paths' },
            { text: 'Core AI', link: '/skills/machine-learning/core-ai' },
            { text: 'Speech', link: '/skills/machine-learning/speech' }
          ]
        },
        {
          text: 'Games',
          items: [
            { text: 'Overview', link: '/skills/games/' },
            { text: 'SpriteKit', link: '/skills/games/spritekit' },
            { text: 'Game Input', link: '/skills/games/game-input' },
            { text: 'Metal Migration', link: '/skills/games/metal-migration' },
            { text: 'RealityKit', link: '/skills/games/realitykit' },
            { text: 'SceneKit', link: '/skills/games/scenekit' },
            { text: 'USDKit', link: '/skills/games/usdkit' }
          ]
        },
        {
          text: 'watchOS',
          items: [
            { text: 'Overview', link: '/skills/watchos/' },
            { text: 'Platform Basics', link: '/skills/watchos/platform-basics' },
            { text: 'Design for watchOS', link: '/skills/watchos/design-for-watchos' },
            { text: 'Watch Connectivity', link: '/skills/watchos/watch-connectivity' },
            { text: 'Background & Networking', link: '/skills/watchos/background-and-networking' },
            { text: 'Smart Stack & Complications', link: '/skills/watchos/smart-stack-and-complications' },
            { text: 'Controls & Live Activities', link: '/skills/watchos/controls-and-live-activities' },
            { text: 'Modernization', link: '/skills/watchos/modernization' },
            { text: 'watchOS Accessibility', link: '/skills/watchos/watchos-a11y' }
          ]
        },
        {
          text: 'macOS',
          items: [
            { text: 'Overview', link: '/skills/macos/' },
            { text: 'AppKit Interop', link: '/skills/macos/appkit-interop' },
            { text: 'AppKit Modernization', link: '/skills/macos/appkit-modernization' },
            { text: 'Direct Distribution', link: '/skills/macos/direct-distribution' },
            { text: 'iOS Apps on Mac', link: '/skills/macos/ios-apps-on-mac' },
            { text: 'Menus & Commands', link: '/skills/macos/menus-and-commands' },
            { text: 'Sandbox & File Access', link: '/skills/macos/sandbox-and-file-access' },
            { text: 'ScreenCaptureKit', link: '/skills/macos/screencapturekit' },
            { text: 'Settings', link: '/skills/macos/settings' },
            { text: 'SwiftUI Differences (vs iOS)', link: '/skills/macos/swiftui-differences' },
            { text: 'Touch', link: '/skills/macos/touch' },
            { text: 'Windows', link: '/skills/macos/windows' }
          ]
        },
        {
          text: 'Shipping',
          items: [
            { text: 'Overview', link: '/skills/shipping/' },
            { text: 'App Clips', link: '/skills/shipping/app-clips' },
            { text: 'App Review Guidelines', link: '/skills/shipping/app-review-guidelines' },
            { text: 'App Store Submission', link: '/skills/shipping/app-store-submission' },
            { text: 'App Store Connect MCP', link: '/skills/shipping/asc-mcp' },
            { text: 'Expert Review Checklist', link: '/skills/shipping/expert-review-checklist' }
          ]
        },
        {
          text: 'Xcode MCP',
          items: [
            { text: 'Xcode MCP Integration', link: '/skills/xcode-mcp/' },
            { text: 'Setup', link: '/skills/xcode-mcp/xcode-mcp-setup' },
            { text: 'Tools', link: '/skills/xcode-mcp/xcode-mcp-tools' }
          ]
        }
      ],
      '/reference/': [
        {
          text: 'Reference',
          items: [
            { text: 'Overview', link: '/reference/' }
          ]
        },
        {
          text: 'UI & Design',
          items: [
            { text: 'HIG (Human Interface Guidelines)', link: '/reference/hig-ref' },
            { text: 'Liquid Glass Adoption', link: '/reference/liquid-glass-ref' },
            { text: 'SF Symbols', link: '/reference/sf-symbols-ref' },
            { text: 'SwiftUI 26 Features', link: '/reference/swiftui-26-ref' },
            { text: 'SwiftUI Animation', link: '/reference/swiftui-animation-ref' },
            { text: 'SwiftUI Containers', link: '/reference/swiftui-containers-ref' },
            { text: 'SwiftUI Layout', link: '/reference/swiftui-layout-ref' },
            { text: 'SwiftUI Navigation', link: '/reference/swiftui-nav-ref' },
            { text: 'SwiftUI Previews', link: '/reference/swiftui-previews-ref' },
            { text: 'SwiftUI Search', link: '/reference/swiftui-search-ref' },
            { text: 'TextKit 2', link: '/reference/textkit-ref' },
            { text: 'Transferable & Sharing', link: '/reference/transferable-ref' },
            { text: 'Typography', link: '/reference/typography-ref' }
          ]
        },
        {
          text: 'Persistence & Storage',
          items: [
            { text: 'CloudKit', link: '/reference/cloudkit-ref' },
            { text: 'iCloud Drive', link: '/reference/icloud-drive-ref' },
            { text: 'File Protection', link: '/reference/file-protection-ref' },
            { text: 'SQLite FTS5', link: '/reference/sqlite-fts-ref' },
            { text: 'SQLite JSON', link: '/reference/sql-json-ref' },
            { text: 'SQLiteData', link: '/reference/sqlitedata-ref' },
            { text: 'Storage Management', link: '/reference/storage-management-ref' },
            { text: 'Realm Migration', link: '/reference/realm-migration-ref' }
          ]
        },
        {
          text: 'Concurrency',
          items: [
            { text: 'Swift Concurrency', link: '/reference/swift-concurrency-ref' },
            { text: 'Energy Optimization', link: '/reference/energy-ref' }
          ]
        },
        {
          text: 'Integration',
          items: [
            { text: 'AlarmKit', link: '/reference/alarmkit-ref' },
            { text: 'App Intents Integration', link: '/reference/app-intents-ref' },
            { text: 'App Schemas', link: '/reference/app-schemas-ref' },
            { text: 'App Shortcuts', link: '/reference/app-shortcuts-ref' },
            { text: 'Apple Pay', link: '/reference/apple-pay-ref' },
            { text: 'Apple Pay for the Web', link: '/reference/apple-pay-web-ref' },
            { text: 'AVFoundation', link: '/reference/avfoundation-ref' },
            { text: 'AVFoundation Video & Media Engine', link: '/reference/avfoundation-video-ref' },
            { text: 'Background Assets', link: '/reference/background-assets-ref' },
            { text: 'Background Processing API', link: '/reference/background-processing-ref' },
            { text: 'Camera Capture', link: '/reference/camera-capture-ref' },
            { text: 'CarPlay Navigation', link: '/reference/carplay-navigation-ref' },
            { text: 'CarPlay Templates', link: '/reference/carplay-templates-ref' },
            { text: 'Contacts', link: '/reference/contacts-ref' },
            { text: 'Core Location API', link: '/reference/core-location-ref' },
            { text: 'Core Spotlight & NSUserActivity', link: '/reference/core-spotlight-ref' },
            { text: 'EventKit', link: '/reference/eventkit-ref' },
            { text: 'Extensions & Widgets', link: '/reference/extensions-widgets-ref' },
            { text: 'Foundation Models', link: '/reference/foundation-models-ref' },
            { text: 'Foundation Models Custom Adapters', link: '/reference/foundation-models-adapters-ref' },
            { text: 'Foundation Models Evaluations', link: '/reference/foundation-models-evaluations-ref' },
            { text: 'Haptics & Audio Feedback', link: '/reference/haptics' },
            { text: 'Localization Research & Consistency', link: '/reference/localization-research-ref' },
            { text: 'MapKit API', link: '/reference/mapkit-ref' },
            { text: 'Network.framework API', link: '/reference/network-framework-ref' },
            { text: 'Networking Migration', link: '/reference/networking-migration' },
            { text: 'Now Playing: CarPlay', link: '/reference/now-playing-carplay' },
            { text: 'Now Playing: MusicKit', link: '/reference/now-playing-musickit' },
            { text: 'Photo Library', link: '/reference/photo-library-ref' },
            { text: 'Push Notifications', link: '/reference/push-notifications-ref' },
            { text: 'SharePlay (GroupActivities)', link: '/reference/shareplay-ref' },
            { text: 'ShazamKit', link: '/reference/shazamkit-ref' },
            { text: 'Siri for Audio Apps', link: '/reference/siri-audio-ref' },
            { text: 'SiriEvaluations', link: '/reference/siri-evaluations-ref' },
            { text: 'StoreKit 2 (In-App Purchases)', link: '/reference/storekit-ref' },
            { text: 'Tap to Pay on iPhone', link: '/reference/tap-to-pay-ref' },
            { text: 'Wallet Extensions', link: '/reference/wallet-extensions-ref' },
            { text: 'Wallet Passes', link: '/reference/wallet-passes-ref' }
          ]
        },
        {
          text: 'Computer Vision',
          items: [
            { text: 'Vision Framework', link: '/reference/vision-ref' }
          ]
        },
        {
          text: 'Machine Learning',
          items: [
            { text: 'CoreML API', link: '/reference/coreml-ref' }
          ]
        },
        {
          text: 'Games',
          items: [
            { text: 'SpriteKit API', link: '/reference/spritekit-ref' },
            { text: 'HDR Tone Mapping & Color', link: '/reference/hdr-color-ref' },
            { text: 'Metal Migration API', link: '/reference/metal-migration-ref' },
            { text: 'RealityKit API', link: '/reference/realitykit-ref' },
            { text: 'SceneKit API', link: '/reference/scenekit-ref' }
          ]
        },
        {
          text: 'Tools & Profiling',
          items: [
            { text: 'App Store Connect', link: '/reference/app-store-connect-ref' },
            { text: 'App Store Submission', link: '/reference/app-store-ref' },
            { text: 'AXe (Simulator Automation)', link: '/reference/axe-ref' },
            { text: 'Code Signing', link: '/reference/code-signing-ref' },
            { text: 'Device Control (Device Hub, devicectl)', link: '/reference/device-control-ref' },
            { text: 'LLDB Command Reference', link: '/reference/lldb-ref' },
            { text: 'MetricKit', link: '/reference/metrickit-ref' },
            { text: 'Timer Patterns', link: '/reference/timer-patterns-ref' },
            { text: 'xclog (Console Capture)', link: '/reference/xclog-ref' },
            { text: 'xcprof (Trace Capture & Analysis)', link: '/reference/xcprof-ref' },
            { text: 'Xcode MCP Tools', link: '/reference/xcode-mcp-ref' },
            { text: 'axsym (Crash Symbolication)', link: '/reference/axsym-ref' },
            { text: 'xctrace', link: '/reference/xctrace-ref' },
            { text: 'axui (UI & Accessibility)', link: '/reference/axui-ref' }
          ]
        }
      ],
      '/diagnostic/': [
        {
          text: 'Diagnostic',
          items: [
            { text: 'Overview', link: '/diagnostic/' }
          ]
        },
        {
          text: 'Diagnostic Skills',
          items: [
            { text: 'Accessibility Diagnostics', link: '/diagnostic/accessibility-diag' },
            { text: 'App Store Diagnostics', link: '/diagnostic/app-store-diag' },
            { text: 'Background Processing Diagnostics', link: '/diagnostic/background-processing-diag' },
            { text: 'Camera Capture Diagnostics', link: '/diagnostic/camera-capture-diag' },
            { text: 'Cloud Sync Diagnostics', link: '/diagnostic/cloud-sync-diag' },
            { text: 'Code Signing Diagnostics', link: '/diagnostic/code-signing-diag' },
            { text: 'Core Data Diagnostics', link: '/diagnostic/core-data-diag' },
            { text: 'CoreML Diagnostics', link: '/diagnostic/coreml-diag' },
            { text: 'Core Location Diagnostics', link: '/diagnostic/core-location-diag' },
            { text: 'Energy Diagnostics', link: '/diagnostic/energy-diag' },
            { text: 'Foundation Models Diagnostics', link: '/diagnostic/foundation-models-diag' },
            { text: 'Foundation Models Custom Adapter Diagnostics', link: '/diagnostic/foundation-models-adapters-diag' },
            { text: 'Evaluations Diagnostics', link: '/diagnostic/foundation-models-evaluations-diag' },
            { text: 'Isolation Inheritance Diagnostics', link: '/diagnostic/isolation-inheritance-diag' },
            { text: 'Keychain Diagnostics', link: '/diagnostic/keychain-diag' },
            { text: 'MapKit Diagnostics', link: '/diagnostic/mapkit-diag' },
            { text: 'Metal Migration Diagnostics', link: '/diagnostic/metal-migration-diag' },
            { text: 'Networking Diagnostics', link: '/diagnostic/networking-diag' },
            { text: 'Payments Diagnostics', link: '/diagnostic/payments-diag' },
            { text: 'Push Notifications Diagnostics', link: '/diagnostic/push-notifications-diag' },
            { text: 'RealityKit Diagnostics', link: '/diagnostic/realitykit-diag' },
            { text: 'Siri Audio Diagnostics', link: '/diagnostic/siri-audio-diag' },
            { text: 'SpriteKit Diagnostics', link: '/diagnostic/spritekit-diag' },
            { text: 'Storage Diagnostics', link: '/diagnostic/storage-diag' },
            { text: 'SwiftData Migration Diagnostics', link: '/diagnostic/swiftdata-migration-diag' },
            { text: 'SwiftUI Debugging Diagnostics', link: '/diagnostic/swiftui-debugging-diag' },
            { text: 'SwiftUI Navigation Diagnostics', link: '/diagnostic/swiftui-nav-diag' },
            { text: 'Vision Diagnostics', link: '/diagnostic/vision-diag' },
            { text: 'Apple Watch Connection Diagnostics', link: '/diagnostic/watch-device-diag' }
          ]
        }
      ]
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/CharlesWiltgen/Axiom' }
    ],

    footer: {
      message: 'Released under the MIT License',
      copyright: 'Copyright © 2026 Charles Wiltgen • v27.12.1'
    }
  }
}))
