import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { readPluginTreeSync, scanPluginTreeSync } from "../axiom-mcp/src/loader/plugin-tree.ts";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentFirstSentence, agentSummary, generateAskMd, manifestCommandsFromDisk, manifestUpdates, readAgentsFromDisk, renderPluginReadmeTables, validateSkillCategories } from "./manifest.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pluginDir = path.join(root, ".claude-plugin/plugins/axiom");
const tree = readPluginTreeSync(pluginDir);
const claudeCodePath = path.join(pluginDir, "claude-code.json");

function committedManifest() {
  return JSON.parse(fs.readFileSync(claudeCodePath, "utf8"));
}

// The generator is what turns frontmatter into three committed files, and it had
// no test: the drift that took four CI runs to surface on 2026-09-17 was caught
// by a different test's assertion, not by anything covering this code.
test("ask.md lists the agents on disk rather than the empty manifest array", () => {
  // Regression guard for a shipped defect the source comments record: the
  // generator read `claudeCode.agents`, which is always empty because agents are
  // deliberately absent from claude-code.json, so /axiom:ask advertised "0
  // autonomous agents" with an empty Agents Reference and could not route to any.
  const agents = readAgentsFromDisk(tree);
  assert.ok(agents.length > 0, "expected agent files on disk");

  const md = generateAskMd(committedManifest(), tree);
  assert.ok(
    md.includes(`${agents.length} autonomous agents`),
    `prose should report ${agents.length} agents`,
  );
  for (const agent of agents) {
    assert.ok(md.includes(`**${agent.name}**`), `agent missing from ask.md: ${agent.name}`);
  }
});

test("ask.md covers every skill in the manifest", () => {
  const claudeCode = committedManifest();
  const skills = claudeCode.skills ?? [];
  assert.ok(skills.length > 0, "expected manifest skills");

  const md = generateAskMd(claudeCode, tree);
  assert.ok(md.includes(`${skills.length} specialized Axiom skills`));
  const missing = skills.filter((s: { name: string }) => !md.includes(`**${s.name}**`));
  assert.deepEqual(missing.map((s: { name: string }) => s.name), []);
});

test("no template placeholder survives rendering", () => {
  // A missed replacement ships a literal {{skillCount}} into the one command
  // users are told to reach for when they don't know what they want.
  const md = generateAskMd(committedManifest(), tree);
  assert.doesNotMatch(md, /\{\{\w+\}\}/);
});

test("generation is deterministic", () => {
  const claudeCode = committedManifest();
  assert.equal(
    generateAskMd(claudeCode, tree),
    generateAskMd(committedManifest(), tree),
  );
});

test("manifestUpdates regenerates the description from frontmatter, not the committed copy", () => {
  // This is the contract the drift gate depends on: `skills[]` is derived, so a
  // stale committed description must be replaced by the frontmatter's, and both
  // derived artifacts must be in the write set.
  const claudeCode = committedManifest();
  const first = claudeCode.skills?.[0]?.name;
  assert.ok(first, "expected at least one manifest skill");
  claudeCode.skills[0].description = "STALE — must be replaced by the frontmatter";

  const updates = manifestUpdates(claudeCode, pluginDir, tree);
  const labels = updates.map((u) => u.label);
  assert.ok(labels.some((l) => l.endsWith("claude-code.json")), "manifest not in write set");
  assert.ok(labels.some((l) => l.endsWith("commands/ask.md")), "ask.md not in write set");

  const manifestUpdate = updates.find((u) => u.label.endsWith("claude-code.json"));
  assert.ok(manifestUpdate);
  const regenerated = JSON.parse(manifestUpdate.content);
  const entry = regenerated.skills.find((s: { name: string }) => s.name === first);
  assert.notEqual(
    entry.description,
    "STALE — must be replaced by the frontmatter",
    "stale description survived regeneration",
  );
  assert.equal(
    entry.description,
    committedManifest().skills.find((s: { name: string }) => s.name === first).description,
  );
});

test("the committed plugin README's router and command tables match what frontmatter generates", () => {
  const readmePath = path.join(pluginDir, "README.md");
  const committed = fs.readFileSync(readmePath, "utf8");
  assert.equal(renderPluginReadmeTables(committed, tree), committed, "plugin README tables are stale: run npm run build:manifest");
});

test("renderPluginReadmeTables rewrites only the marked tables, from frontmatter", () => {
  const stale = "intro\n<!-- AXIOM_README_ROUTERS_BEGIN -->\n| `axiom-gone` | old |\n<!-- AXIOM_README_ROUTERS_END -->\n<!-- AXIOM_README_COMMANDS_BEGIN -->\nold\n<!-- AXIOM_README_COMMANDS_END -->\noutro\n";
  const out = renderPluginReadmeTables(stale, tree);
  assert.ok(out.startsWith("intro\n") && out.endsWith("outro\n"), "text outside the markers changed");
  assert.ok(!out.includes("axiom-gone"), "a retired router survived");
  assert.ok(out.includes("| `axiom-build` | Any iOS or macOS build fails") || out.includes("| `axiom-build` | ANY iOS or macOS build fails"), "router row not generated from frontmatter");
});

test("manifestUpdates queues the plugin README only when its generated tables changed", (t) => {
  // --tag treats every queued path as expected to be dirty, so an unchanged README must not be
  // queued; a stale one must be, or build:manifest and set-version stop regenerating its tables.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manifest-readme-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "skills/axiom-testing/skills"), { recursive: true });
  fs.writeFileSync(path.join(dir, "skills/axiom-testing/SKILL.md"), "---\nname: axiom-testing\ndescription: Use when testing.\n---\n");
  fs.writeFileSync(path.join(dir, "skills/axiom-testing/skills/guide.md"), "# Guide\n");
  fs.mkdirSync(path.join(dir, "commands"));
  fs.writeFileSync(path.join(dir, "commands/go.md"), "---\ndescription: Goes.\n---\n");
  fs.mkdirSync(path.join(dir, "agents"));
  const readmePath = path.join(dir, "README.md");
  const current = "<!-- AXIOM_README_ROUTERS_BEGIN -->\n| Router | Use it when |\n|--------|-------------|\n| `axiom-testing` | Testing. |\n<!-- AXIOM_README_ROUTERS_END -->\n<!-- AXIOM_README_COMMANDS_BEGIN -->\n| Command | What it does |\n|---------|--------------|\n| `/axiom:go` | Goes. |\n<!-- AXIOM_README_COMMANDS_END -->\n";
  const readmeUpdates = () => manifestUpdates({ skills: [] }, dir, scanPluginTreeSync(dir)).filter((u) => u.path === readmePath).map((u) => u.content);

  fs.writeFileSync(readmePath, current);
  assert.deepEqual(readmeUpdates(), []);
  fs.writeFileSync(readmePath, current.replace("Testing.", "stale"));
  assert.deepEqual(readmeUpdates(), [current]);
});

// Axiom-k05u: commands[] was hand-maintained, and a command file missing from it
// passed every gate while the Cursor build silently dropped it (/axiom:siri).
test("manifestCommandsFromDisk keeps the committed order, appends new commands, and drops missing ones", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axiom-commands-"));
  try {
    fs.mkdirSync(path.join(dir, "commands", "test-fixtures"), { recursive: true });
    for (const f of ["audit.md", "ask.md", "siri.md", "notes.txt"]) fs.writeFileSync(path.join(dir, "commands", f), "x");
    assert.deepEqual(
      manifestCommandsFromDisk(scanPluginTreeSync(dir), ["./commands/audit.md", "./commands/gone.md", "./commands/ask.md"]),
      ["./commands/audit.md", "./commands/ask.md", "./commands/siri.md"],
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the committed commands[] matches the command files on disk", () => {
  const manifest = committedManifest();
  assert.deepEqual(manifest.commands, manifestCommandsFromDisk(tree, manifest.commands));
});

// Axiom-9uyr: the summary was cut at the first comma or em dash, which split
// parentheses ("a crash log (.ips"), noun lists ("scan Swift code for camera")
// and kept prefixes the generator meant to strip ("Use when …").
test("agentSummary keeps each agent's key phrase whole", () => {
  const cases: [description: string, expected: string][] = [
    [
      "Use this agent to scan Swift code for camera, video, and audio capture issues including deprecated APIs, missing interruption handlers, and permission anti-patterns.",
      "scan Swift code for camera, video, and audio capture issues",
    ],
    [
      "Use this agent when the user has a crash log (.ips, MetricKit JSON, or pasted text) that needs analysis.",
      "a crash log (.ips, MetricKit JSON, or pasted text) that needs analysis",
    ],
    [
      "Use when the user wants to triage a CORPUS of production crashes from an aggregator (Sentry, App Store Connect) — grouped, counted issues — rather than a single crash file.",
      "triage a CORPUS of production crashes from an aggregator (Sentry, App Store Connect)",
    ],
    [
      "Use this agent for closed-loop test debugging - automatically analyzes test failures, suggests fixes.",
      "closed-loop test debugging",
    ],
    [
      "Use this agent for iOS Simulator testing — driving the UI (tap, type, scroll), screenshots.",
      "iOS Simulator testing",
    ],
    [
      "Use this agent when the user mentions accessibility checking, App Store submission, code review, or WCAG compliance.",
      "accessibility checking",
    ],
    [
      "Use this agent when the user wants to add in-app purchases, implement StoreKit 2, or set up subscriptions.",
      "add in-app purchases",
    ],
    [
      'Use this agent when the user mentions "logic in view, not model" problems, or testability issues.',
      '"logic in view, not model" problems',
    ],
    ["Scans Swift code for camera, video, and audio issues.", "Scans Swift code for camera, video, and audio issues"],
    ["Use this agent to audit code such as views, models.", "audit code"],
    [
      "Use this agent when the user mentions a log (.ips, or (nested, parens)) issue, or more.",
      "a log (.ips, or (nested, parens)) issue",
    ],
    ["Use this agent when the user mentions “curly, quoted” problems, or more.", "“curly, quoted” problems"],
    ["Use this agent for iOS testing – driving the UI, screenshots.", "iOS testing"],
    // Axiom-kb0u: the rule above missed each of these shapes.
    ["Use this agent when the user mentions memory audits—retain cycles, timers.", "memory audits"],
    ["Use this agent for memory audits—retain cycles, timers.", "memory audits"],
    ["Use this agent to scan Swift code for leaks. It reports retain cycles, timers.", "scan Swift code for leaks"],
    ["Use this agent when the user mentions leaks. Also covers retain cycles, timers.", "leaks"],
    ["Use this agent to scan views, e.g. lists and grids. It reports issues.", "scan views, e.g. lists and grids"],
    ["Use this agent when the user mentions `foo, bar` errors, or more.", "`foo, bar` errors"],
    ["Use this agent when the user mentions ‘logic in view, not model’ problems, or more.", "‘logic in view, not model’ problems"],
    ['Use this agent when the user mentions iPad (13") layout, Stage Manager, or multitasking.', 'iPad (13") layout'],
    ['Use this agent when the user mentions a 13" iPad layout, Stage Manager, or multitasking.', 'a 13" iPad layout'],
    ["use this agent when the user mentions leaks, retain cycles.", "leaks"],
    ["Use this agent when the user mentions a) setup, b) teardown, or c) both.", "a) setup"],
    // Second review round: apostrophes, abbreviations, punctuation before a quote, an open backtick.
    ["Use this agent when the user mentions leaks (the app’s cycles, timers), or more.", "leaks (the app’s cycles, timers)"],
    ["Use this agent when the user mentions ‘don’t block, ever’ warnings, or more.", "‘don’t block, ever’ warnings"],
    ["Use this agent to check U.S. tax rules for IAP. It reports issues.", "check U.S. tax rules for IAP"],
    ["Use this agent when the user mentions U.S. storefronts, pricing.", "U.S. storefronts"],
    ["Use this agent to scan views. E.g. lists and grids.", "scan views"],
    ['Use this agent when the user mentions errors like:"a, b" or more, or others.', 'errors like:"a, b" or more'],
    ["Use this agent when the user mentions `foo errors, or more. It reports things.", "`foo errors"],
    // Third round: a contraction, a possessive or a non-ASCII letter before the period is not an abbreviation.
    ["Use this agent to check what the user's. It reports issues.", "check what the user's"],
    ["Use this agent to find code that isn't. It reports issues.", "find code that isn't"],
    ["Use this agent to audit the café. It reports issues.", "audit the café"],
    ["Use this agent to compare SwiftUI VS. UIKit layouts, or more.", "compare SwiftUI VS. UIKit layouts, or more"],
    ["Use this agent when the user wants a comprehensive project-wide audit, or a scan.", "a comprehensive project-wide audit"],
  ];
  assert.deepEqual(
    cases.map(([description]) => agentSummary(description)),
    cases.map(([, expected]) => expected),
  );
});

// Axiom-ir1f: ask.md is the list the model routes agents from, and cutting each entry to
// its first trigger dropped the terms it routes on (security-privacy-scanner lost
// "Privacy Manifest", accessibility-auditor lost "WCAG"). It now shows the first sentence,
// the form the agent-selection eval measured at 166–168 of 169.
test("every ask.md agent entry is that agent's whole first sentence", () => {
  const md = generateAskMd(committedManifest(), tree);
  const section = md.slice(md.indexOf("## Agents Reference"), md.indexOf("## Routing Instructions"));
  const entries = new Map([...section.matchAll(/^- \*\*([\w-]+)\*\* — (.*)$/gm)].map(([, name, text]) => [name, text]));
  assert.equal(entries.size, readAgentsFromDisk(tree).length, "one entry per agent");
  // Each agent's first description line is one sentence, so the expected entry is that line
  // with "this agent " dropped: a cut anywhere inside it (at "e.g.", a comma) fails here.
  const expected = new Map(readAgentsFromDisk(tree).map(({ name, description }) => [name, description.replace(/^Use this agent /i, "Use ")]));
  assert.deepEqual(Object.fromEntries(entries), Object.fromEntries(expected));
  assert.match(entries.get("security-privacy-scanner") ?? "", /Privacy Manifest/);
  assert.match(entries.get("accessibility-auditor") ?? "", /WCAG/);
});

test("agentFirstSentence keeps the whole first sentence and drops 'this agent'", () => {
  const cases: [description: string, expected: string][] = [
    ["Use this agent when the user mentions security review, Privacy Manifest requirements, or credentials. More.", "Use when the user mentions security review, Privacy Manifest requirements, or credentials."],
    ["Use this agent to check U.S. tax rules, e.g. VAT. It reports issues.", "Use to check U.S. tax rules, e.g. VAT."],
    ["Use this agent when the user has a crash log (.ips or .crash) that needs analysis.", "Use when the user has a crash log (.ips or .crash) that needs analysis."],
    ["Scans Swift 6.2 code for leaks", "Scans Swift 6.2 code for leaks"],
  ];
  assert.deepEqual(cases.map(([d]) => agentFirstSentence(d)), cases.map(([, e]) => e));
});

test("the committed ask.md is what the generator produces", () => {
  // A hand edit to ask.md, or an agent description changed without
  // `npm run build:manifest`, ships text no generator run would produce.
  const committed = fs.readFileSync(path.join(pluginDir, "commands/ask.md"), "utf8");
  assert.equal(committed, generateAskMd(committedManifest(), tree));
});

test("every manifest skill has an explicit /axiom:ask category, and none is stale", () => {
  // A substring match on name and description filed axiom-games, axiom-macos and
  // axiom-shipping under "Build & Environment" ("building ANY 2D or 3D game") and
  // axiom-ai under "Testing" (Axiom-kb0u).
  assert.deepEqual(validateSkillCategories(committedManifest().skills.map((s: { name: string }) => s.name)), []);
});

test("validateSkillCategories reports uncategorized, stale and unordered entries", () => {
  assert.deepEqual(
    validateSkillCategories(["axiom-build", "axiom-new"], { "axiom-build": "Build & Environment", "axiom-gone": "Testing", "axiom-new": "Platform" }, ["Build & Environment", "Testing"]),
    [
      "axiom-new is in section \"Platform\", which is not in CATEGORY_ORDER, so it would vanish from /axiom:ask",
      "axiom-gone has a section in SKILL_CATEGORIES but is not a manifest skill",
    ],
  );
  assert.deepEqual(validateSkillCategories(["axiom-x"], {}, []), ["axiom-x has no section in SKILL_CATEGORIES"]);
});

test("generateAskMd refuses a skill with no category instead of guessing one", () => {
  assert.throws(
    () => generateAskMd({ skills: [{ name: "axiom-new-router", description: "Use when testing a build." }] }, tree),
    /axiom-new-router.*SKILL_CATEGORIES/,
  );
});

test("the skills section keeps a first sentence whole across version numbers, extensions and abbreviations", () => {
  const md = generateAskMd(
    { skills: [{ name: "axiom-concurrency", description: "Use when ANY Swift 6.2 concurrency error occurs, e.g. a .swift file warns. Covers actors." }] },
    tree,
  );
  assert.match(md, /^- \*\*axiom-concurrency\*\* — Use when ANY Swift 6\.2 concurrency error occurs, e\.g\. a \.swift file warns\.$/m);
});

test("renderPluginReadmeTables refuses a README whose table markers are missing or duplicated", () => {
  const routers = "<!-- AXIOM_README_ROUTERS_BEGIN -->\nold\n<!-- AXIOM_README_ROUTERS_END -->\n";
  const commands = "<!-- AXIOM_README_COMMANDS_BEGIN -->\nold\n<!-- AXIOM_README_COMMANDS_END -->\n";
  assert.throws(() => renderPluginReadmeTables(routers, tree), /AXIOM_README_COMMANDS_BEGIN/);
  assert.throws(() => renderPluginReadmeTables(routers + commands.replace("<!-- AXIOM_README_COMMANDS_END -->\n", ""), tree), /AXIOM_README_COMMANDS_END/);
  assert.throws(() => renderPluginReadmeTables(routers + routers + commands, tree), /AXIOM_README_ROUTERS_BEGIN/);
});

test("renderPluginReadmeTables regenerates a CRLF README in its own line endings", () => {
  const committed = fs.readFileSync(path.join(pluginDir, "README.md"), "utf8");
  const crlf = committed.replace(/\n/g, "\r\n");
  const stale = crlf.replace(/(<!-- AXIOM_README_ROUTERS_BEGIN -->\r\n)[\s\S]*?(\r\n<!-- AXIOM_README_ROUTERS_END -->)/, "$1stale$2");
  assert.equal(renderPluginReadmeTables(stale, tree), crlf);
});

test("renderPluginReadmeTables refuses markers in the wrong order or with text after them", () => {
  const routers = "<!-- AXIOM_README_ROUTERS_BEGIN -->\nold\n<!-- AXIOM_README_ROUTERS_END -->\n";
  const reversed = "<!-- AXIOM_README_COMMANDS_END -->\nold\n<!-- AXIOM_README_COMMANDS_BEGIN -->\n";
  const trailing = "<!-- AXIOM_README_COMMANDS_BEGIN --> note\nold\n<!-- AXIOM_README_COMMANDS_END -->\n";
  assert.throws(() => renderPluginReadmeTables(routers + reversed, tree), /COMMANDS table/);
  assert.throws(() => renderPluginReadmeTables(routers + trailing, tree), /COMMANDS table/);
});

test("readAgentsFromDisk reads one-line and block-scalar descriptions alike", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axiom-agents-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "agents"));
  fs.writeFileSync(path.join(dir, "agents", "one-line.md"), "---\nname: one-line\ndescription: Use this agent when the user mentions leaks, cycles.\nmodel: opus\n---\nBody\n");
  fs.writeFileSync(path.join(dir, "agents", "block.md"), "---\nname: block\ndescription: |\n  Use this agent to scan code.\n\n  <example>x</example>\nmodel: opus\n---\nBody\n");
  assert.deepEqual(
    readAgentsFromDisk(scanPluginTreeSync(dir)).sort((a, b) => a.name.localeCompare(b.name, "en")),
    [
      { name: "block", description: "Use this agent to scan code." },
      { name: "one-line", description: "Use this agent when the user mentions leaks, cycles." },
    ],
  );
});

test("generateAskMd inserts descriptions literally, never as replacement patterns", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axiom-agents-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "agents"));
  fs.writeFileSync(path.join(dir, "agents", "price.md"), "---\nname: price\ndescription: |\n  Use this agent for $& and $` pricing.\n---\n");
  assert.match(generateAskMd({ skills: [] }, scanPluginTreeSync(dir)), /^- \*\*price\*\* — Use for \$& and \$` pricing\.$/m);
});

test("renderPluginReadmeTables refills a README table emptied down to its markers", () => {
  const committed = fs.readFileSync(path.join(pluginDir, "README.md"), "utf8");
  const emptied = committed.replace(/(<!-- AXIOM_README_COMMANDS_BEGIN -->\n)[\s\S]*?\n(<!-- AXIOM_README_COMMANDS_END -->)/, "$1$2");
  assert.notEqual(emptied, committed);
  assert.equal(renderPluginReadmeTables(emptied, tree), committed);
});
