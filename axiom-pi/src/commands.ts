/**
 * Axiom commands, ported to Pi.
 *
 * Each Axiom `/axiom:*` command launches an agent in Claude Code. Pi has no
 * sub-agent system, so each command instead registers as `/axiom-<name>` and
 * sends a natural-language prompt that triggers the matching skill inline.
 *
 * Pure data + prompt builders — no Pi imports, so the table is unit-testable.
 */

export type AxiomCommand = {
  /** Registered as `/<name>` in Pi. */
  name: string;
  description: string;
  /** Argument completions offered after the command (e.g. audit areas). */
  completions?: readonly string[];
  /** Builds the user message that triggers the matching skill workflow. */
  prompt: (args: string) => string;
};

/** Audit areas accepted by `/axiom-audit`, generated from the same registry as the Claude command. */
export const AUDIT_AREAS = [
// AXIOM_AUDIT_PI_BEGIN — generated from scripts/audit-areas.json by `npm run build:audit-areas`
  "all",
  "build",
  "codable",
  "core-data",
  "energy",
  "memory",
  "modernization",
  "swift-performance",
  "swift-simplify",
  "test-failures",
  "testing",
  "concurrency",
  "liquid-glass",
  "resize",
  "swiftui-architecture",
  "swiftui-layout",
  "swiftui-nav",
  "swiftui-performance",
  "textkit",
  "touch",
  "ux-flow",
  "camera",
  "foundation-models",
  "iap",
  "networking",
  "siri-ai",
  "database-schema",
  "grdb-performance",
  "icloud",
  "storage",
  "swiftdata",
  "accessibility",
  "spritekit",
  "screenshots",
  "security",
// AXIOM_AUDIT_PI_END
] as const;

const AXUI_WORKFLOW = "Read axiom-tools (axui-ref) first and follow its launcher selection rules. Pin the exact simulator UUID and app bundle ID, and observe before input. Do not substitute AXe if axui is unavailable. ";

export const AXIOM_COMMANDS: readonly AxiomCommand[] = [
  {
    name: "axiom-fix-build",
    description: "Diagnose and fix an Xcode build failure (environment-first)",
    prompt: () =>
      "My Xcode build is failing. Use the axiom-build skill to diagnose it " +
      "environment-first — check running xcodebuild processes " +
      "(`pgrep -lx xcodebuild`; investigate before stopping any), Derived Data, the SPM cache, and simulator " +
      "state before touching code — then fix the confirmed cause, asking before anything " +
      "destructive, and verify it builds.",
  },
  {
    name: "axiom-resolve-deps",
    description: "Diagnose and resolve Swift Package Manager dependency conflicts",
    prompt: (args) =>
      `My Swift Package Manager dependencies won't resolve or build${args.trim() ? ` (${args.trim()})` : ""}. ` +
      "Use axiom-build (skills/build-debugging.md, Issue 1: SPM Package Not Found and Issue 5: " +
      "SPM Version Conflicts): read Package.swift and Package.resolved (an app without " +
      "Package.swift keeps it in *.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/) to map " +
      "the declared and resolved graphs, find packages that need incompatible versions of a " +
      "shared dependency, trace \"No such module\" to an unresolved or misnamed product, " +
      "diagnose duplicate-symbol link errors from a package linked twice, and check Swift 6 " +
      "language-mode compatibility. Then propose concrete version pins or Package.swift edits " +
      "with the tradeoff of each, asking before changing or deleting any file or clearing a cache.",
  },
  {
    name: "axiom-audit",
    description: "Run an Axiom code audit (memory, concurrency, security, …) or suggest relevant ones",
    completions: AUDIT_AREAS,
    prompt: (args) => {
      const area = args.trim();
      if (!area) {
        return "Analyze this project's structure and tell me which Axiom audits " +
          "are most relevant (memory, concurrency, data safety, performance, " +
          "security, accessibility, UX), then run the ones I confirm.";
      }
      if (area === "all") {
        return "Run a full Axiom health check across all relevant domains and " +
          "give a unified, prioritized report.";
      }
      return `Run an Axiom ${area} audit on this codebase using the matching ` +
        "skill. Report findings by severity (CRITICAL/HIGH/MEDIUM/LOW) with " +
        "file:line and concrete fixes.";
    },
  },
  {
    name: "axiom-health-check",
    description: "Full project health check across all Axiom audit domains",
    prompt: () =>
      "Run a full Axiom health check on this project — audit across memory, " +
      "concurrency, data safety, performance, networking, security, and " +
      "accessibility, then give one prioritized, de-duplicated report.",
  },
  {
    name: "axiom-modernize",
    description: "Migrate legacy iOS patterns to modern equivalents",
    prompt: () =>
      "Run an Axiom modernization audit on this codebase (axiom-build, " +
      "skills/modernization-helper.md): ObservableObject and @Published that should become " +
      "@Observable, @StateObject and @ObservedObject that should become @State or @Bindable, " +
      "deprecated SwiftUI APIs and their replacements, and UIKit patterns with a modern SwiftUI " +
      "or scene-lifecycle equivalent. Give a migration path per finding, with file:line, so I " +
      "can adopt it incrementally.",
  },
  {
    name: "axiom-analyze-crash",
    description: "Symbolicate and triage a crash report (.ips, MetricKit, .crash, .xccrashpoint)",
    prompt: (args) => {
      const f = args.trim();
      const target = f ? `: ${f}` : " (point me at the file if I haven't given a path)";
      return `Analyze this crash report${target}. Run ` +
        "`xcsym crash --format=summary` to symbolicate and categorize it, then " +
        "explain the crash pattern and the fix. See the axiom-tools crash workflow.";
    },
  },
  {
    name: "axiom-triage",
    description: "Triage a corpus of production crashes from Sentry / App Store Connect",
    prompt: (args) =>
      `Triage my production crashes${args.trim() ? ` from ${args.trim()}` : ""} — ` +
      "fetch the unresolved issues, run `xcsym triage` to classify and cluster " +
      "them, flag suspension/idle-runloop noise, and rank the root-cause families " +
      "to fix first.",
  },
  {
    name: "axiom-console",
    description: "Capture simulator console output with xclog",
    prompt: (args) =>
      `Capture the simulator console with \`xclog\`${args.trim() ? ` for ${args.trim()}` : ""} — ` +
      "use `xclog list` to find the bundle id, then " +
      "`xclog launch <bundle-id> --timeout 30s --max-lines 200` for a bounded " +
      "capture, and summarize errors. See axiom-tools (xclog-ref).",
  },
  {
    name: "axiom-ui",
    description: "Drive and validate simulator UI and accessibility with axui",
    prompt: (args) =>
      `Drive and validate the simulator UI with \`axui\`${args.trim() ? `: ${args.trim()}` : ""}. ` +
      AXUI_WORKFLOW + "Verify effects with fresh evidence and confirm session cleanup.",
  },
  {
    name: "axiom-profile",
    description: "Record and analyze a CPU/performance trace with xcprof (no Instruments GUI)",
    prompt: (args) =>
      `Profile my app's performance with \`xcprof\`${args.trim() ? ` (${args.trim()})` : ""} — ` +
      "`xcprof record --preset cpu --attach <pid|name>` then " +
      "`xcprof analyze <trace> --json`, and give an honest hot-frame report. " +
      "See axiom-tools (xcprof-ref).",
  },
  {
    name: "axiom-compare-traces",
    description: "Diff two performance traces for CPU regressions (xcprof compare)",
    prompt: (args) =>
      "Compare two performance traces for CPU-share regressions with " +
      `\`xcprof compare <baseline> <current>\`${args.trim() ? `: ${args.trim()}` : ""} ` +
      "and report what regressed. See the axiom-performance trace-comparison workflow.",
  },
  {
    name: "axiom-optimize-build",
    description: "Find and apply Xcode build-time optimizations",
    prompt: () =>
      "Analyze my Xcode build performance and suggest optimizations — slow " +
      "type-checking expressions, expensive build-phase scripts, suboptimal " +
      "build settings, and parallelization opportunities. Use the axiom-build skill.",
  },
  {
    name: "axiom-run-tests",
    description: "Run XCUITests and parse the results",
    prompt: (args) =>
      `Run my tests${args.trim() ? ` (${args.trim()})` : ""} with xcodebuild, parse ` +
      "the .xcresult, and show failures with details and attachments. Use the " +
      "axiom-testing skill.",
  },
  {
    name: "axiom-test-simulator",
    description: "Run a simulator test scenario with visual + accessibility verification",
    prompt: (args) =>
      `Set up and run a simulator test scenario${args.trim() ? `: ${args.trim()}` : ""} — ` +
      "drive the UI with `axui`. " + AXUI_WORKFLOW +
      "Capture scoped screenshots, verify assertions, check logs for crashes and errors, and confirm session cleanup.",
  },
  {
    name: "axiom-screenshot",
    description: "Capture a simulator screenshot for verification",
    prompt: (args) =>
      `Capture a simulator screenshot${args.trim() ? ` of ${args.trim()}` : " of the current screen"} ` +
      "and verify the UI state (no placeholder text, correct layout, no debug overlays).",
  },
  {
    name: "axiom-siri",
    description: "Siri AI readiness: audit, build, metadata analyzer, App Skills (Xcode 27.3)",
    prompt: (args) =>
      `Run the Siri AI readiness loop${args.trim() ? ` for the ${args.trim()} scheme` : ""} ` +
      "from axiom-integration (skills/siri-ai.md). Confirm `xcrun -f sirimetadataanalyzer` " +
      "resolves; if it doesn't, the selected developer directory is an Xcode older than 27.3 or " +
      "the Command Line Tools (`xcode-select -p`), so run only the source audit and stop, and if " +
      "a newer Xcode is installed, ask before selecting another Xcode. Audit the source with " +
      "skills/siri-ai-auditor.md and fix CRITICAL findings before building. Build following " +
      "axiom-build's Capture Build and Test Diagnostics (xcodebuild inventory first, axbuild), and " +
      "fix any ExtractAppIntentsMetadata errors before analyzing. Locate the .app with " +
      "`xcodebuild -showBuildSettings` using the build's exact -workspace/-project, -scheme, " +
      "-configuration and -destination, confirm it is newer than this build's start, and confirm " +
      "it has Metadata.appintents/extract.actionsdata. Then run " +
      "`xcrun sirimetadataanalyzer <App.app> --format json` and fix each finding, check that App " +
      "Skills compiled, rebuild until the analyzer exits 0, and offer SiriEvaluations scenarios; " +
      "ask before using any device.",
  },
  {
    name: "axiom-status",
    description: "Axiom project health dashboard (environment + suggestions)",
    prompt: () =>
      "Show the Axiom project health dashboard — read the environment " +
      "(IPHONEOS_DEPLOYMENT_TARGET, Xcode version, simulator state, available " +
      "Axiom tools) and suggest concrete improvements.",
  },
  {
    name: "axiom-ask",
    description: "Ask an iOS/Swift question routed to the right Axiom skill",
    prompt: (args) =>
      args.trim()
        ? `Answer this iOS/Swift question, loading the most relevant Axiom skill first: ${args.trim()}`
        : "What iOS/Swift question can I help with? I'll route it to the most relevant Axiom skill.",
  },
];
