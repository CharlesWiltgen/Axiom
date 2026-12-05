import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generatedMarkerFor, NOTE_BEGIN, NOTE_END } from "./inline-auditors.ts";
import { missingCardLinks, renderSkillMap, skillMapJson, skillTotals, SUITE_CARDS } from "./skill-map.ts";
import { readPluginTreeSync, scanPluginTreeSync } from "../axiom-mcp/src/loader/plugin-tree.ts";

const root = path.join(import.meta.dirname, "..");
const pluginDir = path.join(root, ".claude-plugin/plugins/axiom");
const tree = readPluginTreeSync(pluginDir);

// The Skill Map page's per-domain counts were typed by hand into SkillMapGrid.vue and a
// table, went stale (e.g. "32 Swift diagnostics" when Xcode 27.3 ships 76), and left out
// nine suites. They are now generated from the plugin (Axiom-792k).
test("the committed skill-map.json is what the plugin generates", () => {
  const committed = fs.readFileSync(path.join(root, "docs/.vitepress/theme/skill-map.json"), "utf8").replace(/\r\n/g, "\n");
  assert.equal(committed, skillMapJson(renderSkillMap(tree)));
});

test("renderSkillMap counts sub-skills by kind, skips generated auditor copies, and counts the agents a router names", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skill-map-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const suite = path.join(dir, "skills/axiom-data");
  fs.mkdirSync(path.join(suite, "skills"), { recursive: true });
  // swiftdata-auditor appears only in the generated inline note, which is not the router's own text.
  fs.writeFileSync(path.join(suite, "SKILL.md"),
    `---\nname: axiom-data\n---\nLaunch \`core-data-auditor\`; see swiftdata-auditor-notes.\n${NOTE_BEGIN}\nHomed in another suite: \`axiom-data/skills/swiftdata-auditor.md\`\n${NOTE_END}\n`);
  for (const name of ["swiftdata", "core-data", "swiftdata-ref", "core-data-diag", ".draft"]) {
    fs.writeFileSync(path.join(suite, "skills", `${name}.md`), "# x\n");
  }
  fs.writeFileSync(path.join(suite, "skills/core-data-auditor.md"), `${generatedMarkerFor("core-data-auditor")}\n# Core Data Auditor\n`);
  fs.mkdirSync(path.join(dir, "agents"));
  for (const name of ["core-data-auditor", "swiftdata-auditor", "build-fixer"]) {
    fs.writeFileSync(path.join(dir, "agents", `${name}.md`), "---\nname: x\n---\n");
  }
  const cards = renderSkillMap(scanPluginTreeSync(dir), { "axiom-data": SUITE_CARDS["axiom-data"] });
  assert.deepEqual(cards, [
    { suite: "axiom-data", ...SUITE_CARDS["axiom-data"], discipline: 2, reference: 1, diagnostic: 1, agents: 1 },
  ]);
});

test("renderSkillMap refuses a suite with no card, and a card with no suite", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skill-map-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "skills/axiom-new/skills"), { recursive: true });
  fs.writeFileSync(path.join(dir, "skills/axiom-new/SKILL.md"), "---\nname: axiom-new\n---\n");
  fs.writeFileSync(path.join(dir, "skills/axiom-new/skills/guide.md"), "# Guide\n");
  fs.mkdirSync(path.join(dir, "agents"));
  assert.throws(() => renderSkillMap(scanPluginTreeSync(dir), {}), /axiom-new has no card in SUITE_CARDS/);
  assert.throws(
    () => renderSkillMap(scanPluginTreeSync(dir), { "axiom-new": SUITE_CARDS["axiom-data"], "axiom-gone": SUITE_CARDS["axiom-data"] }),
    /axiom-gone has a card in SUITE_CARDS but no suite/,
  );
});

test("every card links to a docs page that exists", () => {
  assert.deepEqual(missingCardLinks(path.join(root, "docs")), []);
});

test("missingCardLinks reports a card whose page is gone", (t) => {
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), "skill-map-docs-"));
  t.after(() => fs.rmSync(docs, { recursive: true, force: true }));
  fs.mkdirSync(path.join(docs, "skills/macos"), { recursive: true });
  fs.writeFileSync(path.join(docs, "skills/macos/index.md"), "# macOS\n");
  const cards = {
    "axiom-macos": SUITE_CARDS["axiom-macos"],
    "axiom-tools": SUITE_CARDS["axiom-tools"],
    "axiom-apple-docs": SUITE_CARDS["axiom-apple-docs"],   // a page link, checked as <link>.md
  };
  assert.deepEqual(missingCardLinks(docs, cards), ["axiom-tools → /tools/", "axiom-apple-docs → /skills/integration/apple-docs"]);
});

// set-version.js writes stats.json from the same cards, so the page's headline total and
// the cards cannot disagree (Axiom-792k follow-up).
test("stats.json skill totals equal the sum of the skill-map cards", () => {
  const stats = JSON.parse(fs.readFileSync(path.join(root, "docs/.vitepress/theme/stats.json"), "utf8"));
  const totals = skillTotals(renderSkillMap(tree));
  assert.deepEqual(
    { discipline: stats.disciplineSkills, reference: stats.referenceSkills, diagnostic: stats.diagnosticSkills, routers: stats.routers },
    { discipline: totals.discipline, reference: totals.reference, diagnostic: totals.diagnostic, routers: totals.routers },
  );
});

test("skillTotals sums the cards", () => {
  const card = { suite: "x", title: "X", link: "/x/", color: "#000", discipline: 2, reference: 1, diagnostic: 1, agents: 3 };
  assert.deepEqual(skillTotals([card, { ...card, suite: "y", discipline: 1 }]), { discipline: 3, reference: 2, diagnostic: 2, skills: 7, routers: 2 });
});
