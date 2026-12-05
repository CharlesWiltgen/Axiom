/**
 * Generates docs/.vitepress/theme/skill-map.json, the per-suite counts the Skill Map page
 * (docs/start/skill-map.md, SkillMapGrid.vue) shows: one card per router suite with its
 * discipline, reference and diagnostic sub-skills and the agents its router names.
 *
 * The counts used to be typed by hand, went stale and left out nine suites (Axiom-792k).
 * Pre-deploy compares the committed file with a fresh render, so drift fails the gate.
 *
 * This is also Axiom's one skill counter: set-version.js writes stats.json and metadata.txt
 * from skillTotals(), and pre-deploy check 9 counts the same way, so the headline totals and
 * the cards cannot disagree.
 *
 *   node scripts/skill-map.ts           # write the file
 *   node scripts/skill-map.ts --check   # exit 1 when the committed file is stale
 */

import fs from "node:fs";
import path from "node:path";
import { readPluginTreeSync } from "../axiom-mcp/src/loader/plugin-tree.ts";
import type { PluginTree } from "../axiom-mcp/src/loader/plugin-tree.ts";
import { mentionsAgent, stripInlineNote } from "./inline-auditors.ts";

export interface CardStyle {
  title: string;
  link: string;
  color: string;
}

export interface SuiteCard extends CardStyle {
  suite: string;
  discipline: number;
  reference: number;
  diagnostic: number;
  agents: number;
}

/** Each router suite's card, in page order. A new suite fails generation until it has one. */
export const SUITE_CARDS: Record<string, CardStyle> = {
  "axiom-build": { title: "Build & Environment", link: "/skills/debugging/", color: "#4285f4" },
  "axiom-xcode-mcp": { title: "Xcode MCP", link: "/skills/xcode-mcp/", color: "#5b9bd5" },
  "axiom-swiftui": { title: "SwiftUI", link: "/skills/ui-design/", color: "#28a745" },
  "axiom-uikit": { title: "UIKit", link: "/skills/ui-design/", color: "#20c997" },
  "axiom-design": { title: "Design & HIG", link: "/skills/ui-design/", color: "#5cb85c" },
  "axiom-accessibility": { title: "Accessibility", link: "/skills/ui-design/", color: "#6c757d" },
  "axiom-data": { title: "Data & Persistence", link: "/skills/persistence/", color: "#0d6efd" },
  "axiom-concurrency": { title: "Concurrency", link: "/skills/concurrency/", color: "#6f42c1" },
  "axiom-swift": { title: "Swift Language", link: "/skills/concurrency/", color: "#f05138" },
  "axiom-performance": { title: "Performance", link: "/skills/debugging/", color: "#ffc107" },
  "axiom-testing": { title: "Testing", link: "/skills/testing/", color: "#dc3545" },
  "axiom-networking": { title: "Networking", link: "/skills/integration/", color: "#e67e22" },
  "axiom-integration": { title: "System Integration", link: "/skills/integration/", color: "#17a2b8" },
  "axiom-location": { title: "Location & Maps", link: "/skills/integration/", color: "#16a085" },
  "axiom-media": { title: "Media", link: "/skills/integration/", color: "#d35400" },
  "axiom-payments": { title: "Payments & Wallet", link: "/skills/integration/", color: "#27ae60" },
  "axiom-security": { title: "Security & Privacy", link: "/skills/security/", color: "#c0392b" },
  "axiom-health": { title: "Health & Fitness", link: "/skills/health/", color: "#e74c3c" },
  "axiom-ai": { title: "Apple Intelligence & ML", link: "/skills/machine-learning/", color: "#8e44ad" },
  "axiom-vision": { title: "Computer Vision", link: "/skills/computer-vision/", color: "#9b59b6" },
  "axiom-graphics": { title: "Graphics & 3D", link: "/skills/games/", color: "#7d3c98" },
  "axiom-games": { title: "Games", link: "/skills/games/", color: "#2ecc71" },
  "axiom-macos": { title: "macOS", link: "/skills/macos/", color: "#34495e" },
  "axiom-watchos": { title: "watchOS", link: "/skills/watchos/", color: "#1abc9c" },
  "axiom-shipping": { title: "Shipping", link: "/skills/shipping/", color: "#cb4335" },
  "axiom-apple-docs": { title: "Apple Docs", link: "/skills/integration/apple-docs", color: "#2c3e50" },
  "axiom-tools": { title: "Axiom Tools", link: "/tools/", color: "#7f8c8d" },
};

/** One card per router suite, counted from the plugin's skill and agent files. */
export function renderSkillMap(tree: PluginTree, cards: Record<string, CardStyle> = SUITE_CARDS): SuiteCard[] {
  const suites = new Map(tree.suites.map((s) => [s.name, s]));
  for (const suite of suites.keys()) {
    if (!Object.hasOwn(cards, suite)) throw new Error(`${suite} has no card in SUITE_CARDS (scripts/skill-map.ts)`);
  }
  for (const suite of Object.keys(cards)) {
    if (!suites.has(suite)) throw new Error(`${suite} has a card in SUITE_CARDS but no suite under skills/`);
  }
  const agents = tree.agents.map((a) => a.name);

  return Object.entries(cards).map(([name, style]) => {
    const suite = suites.get(name)!;
    // Generated copies of auditor agents are agents, not skills, so the tree keeps them apart.
    const counts = { discipline: 0, reference: 0, diagnostic: 0 };
    for (const sub of suite.subSkills) counts[sub.kind]++;
    // The agents this router can launch: every agent its own text names. The generated
    // inline note lists auditors mentioned anywhere in the suite, so it is left out.
    const router = stripInlineNote(fs.readFileSync(suite.skillFile, "utf8"));
    const named = agents.filter((agent) => mentionsAgent(router, agent)).length;
    return { suite: name, ...style, ...counts, agents: named };
  });
}

export const skillMapJson = (cards: SuiteCard[]) => JSON.stringify(cards, null, 2) + "\n";

/** Skill totals across the cards: the numbers stats.json, metadata.txt and check 9 use. */
export function skillTotals(cards: SuiteCard[]) {
  const sum = (key: "discipline" | "reference" | "diagnostic") => cards.reduce((n, card) => n + card[key], 0);
  const [discipline, reference, diagnostic] = [sum("discipline"), sum("reference"), sum("diagnostic")];
  return { discipline, reference, diagnostic, skills: discipline + reference + diagnostic, routers: cards.length };
}

/** Cards whose link has no docs page (`<link>index.md` or `<link>.md`); VitePress checks only markdown links. */
export function missingCardLinks(docsDir: string, cards: Record<string, CardStyle> = SUITE_CARDS): string[] {
  return Object.entries(cards)
    .filter(([, { link }]) => {
      const base = path.join(docsDir, link);
      return !(link.endsWith("/") ? fs.existsSync(path.join(base, "index.md")) : fs.existsSync(`${base}.md`));
    })
    .map(([suite, { link }]) => `${suite} → ${link}`);
}

if (process.argv[1] === import.meta.filename) {
  const root = path.join(import.meta.dirname, "..");
  const outPath = path.join(root, "docs/.vitepress/theme/skill-map.json");
  const rendered = skillMapJson(renderSkillMap(readPluginTreeSync(path.join(root, ".claude-plugin/plugins/axiom"))));
  const current = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf8").replace(/\r\n/g, "\n") : "";
  if (process.argv.includes("--check")) {
    if (current !== rendered) {
      console.error("docs/.vitepress/theme/skill-map.json is stale: run npm run build:skill-map");
      process.exit(1);
    }
    console.log("skill-map.json is current");
  } else if (current === rendered) {
    console.log("skill-map.json already current");
  } else {
    fs.writeFileSync(outPath, rendered);
    console.log(`wrote ${path.relative(root, outPath)}`);
  }
}
