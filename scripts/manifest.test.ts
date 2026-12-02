import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentSummary, generateAskMd, manifestCommandsFromDisk, manifestUpdates, readAgentsFromDisk, renderPluginReadmeTables } from "./manifest.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pluginDir = path.join(root, ".claude-plugin/plugins/axiom");
const agentsDir = path.join(pluginDir, "agents");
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
  const agents = readAgentsFromDisk(agentsDir);
  assert.ok(agents.length > 0, "expected agent files on disk");

  const md = generateAskMd(committedManifest(), agentsDir);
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

  const md = generateAskMd(claudeCode, agentsDir);
  assert.ok(md.includes(`${skills.length} specialized Axiom skills`));
  const missing = skills.filter((s: { name: string }) => !md.includes(`**${s.name}**`));
  assert.deepEqual(missing.map((s: { name: string }) => s.name), []);
});

test("no template placeholder survives rendering", () => {
  // A missed replacement ships a literal {{skillCount}} into the one command
  // users are told to reach for when they don't know what they want.
  const md = generateAskMd(committedManifest(), agentsDir);
  assert.doesNotMatch(md, /\{\{\w+\}\}/);
});

test("generation is deterministic", () => {
  const claudeCode = committedManifest();
  assert.equal(
    generateAskMd(claudeCode, agentsDir),
    generateAskMd(committedManifest(), agentsDir),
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

  const updates = manifestUpdates(claudeCode, pluginDir);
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
  assert.equal(renderPluginReadmeTables(committed, pluginDir), committed, "plugin README tables are stale: run npm run build:manifest");
});

test("renderPluginReadmeTables rewrites only the marked tables, from frontmatter", () => {
  const stale = "intro\n<!-- AXIOM_README_ROUTERS_BEGIN -->\n| `axiom-gone` | old |\n<!-- AXIOM_README_ROUTERS_END -->\noutro\n";
  const out = renderPluginReadmeTables(stale, pluginDir);
  assert.ok(out.startsWith("intro\n") && out.endsWith("outro\n"), "text outside the markers changed");
  assert.ok(!out.includes("axiom-gone"), "a retired router survived");
  assert.ok(out.includes("| `axiom-build` | Any iOS or macOS build fails") || out.includes("| `axiom-build` | ANY iOS or macOS build fails"), "router row not generated from frontmatter");
});

test("manifestUpdates queues the plugin README only when its generated tables changed", (t) => {
  // --tag treats every queued path as expected to be dirty, so an unchanged README must not be
  // queued; a stale one must be, or build:manifest and set-version stop regenerating its tables.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manifest-readme-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "skills/axiom-x"), { recursive: true });
  fs.writeFileSync(path.join(dir, "skills/axiom-x/SKILL.md"), "---\nname: axiom-x\ndescription: Use when testing.\n---\n");
  fs.mkdirSync(path.join(dir, "commands"));
  fs.writeFileSync(path.join(dir, "commands/go.md"), "---\ndescription: Goes.\n---\n");
  fs.mkdirSync(path.join(dir, "agents"));
  const readmePath = path.join(dir, "README.md");
  const current = "<!-- AXIOM_README_ROUTERS_BEGIN -->\n| Router | Use it when |\n|--------|-------------|\n| `axiom-x` | Testing. |\n<!-- AXIOM_README_ROUTERS_END -->\n";
  const readmeUpdates = () => manifestUpdates({ skills: [] }, dir).filter((u) => u.path === readmePath).map((u) => u.content);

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
      manifestCommandsFromDisk(dir, ["./commands/audit.md", "./commands/gone.md", "./commands/ask.md"]),
      ["./commands/audit.md", "./commands/ask.md", "./commands/siri.md"],
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the committed commands[] matches the command files on disk", () => {
  const manifest = committedManifest();
  assert.deepEqual(manifest.commands, manifestCommandsFromDisk(path.join(root, ".claude-plugin/plugins/axiom"), manifest.commands));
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
      "the user has a crash log (.ips, MetricKit JSON, or pasted text) that needs analysis",
    ],
    [
      "Use when the user wants to triage a CORPUS of production crashes from an aggregator (Sentry, App Store Connect) — grouped, counted issues — rather than a single crash file.",
      "the user wants to triage a CORPUS of production crashes from an aggregator (Sentry, App Store Connect)",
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
      "the user wants to add in-app purchases",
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
  ];
  assert.deepEqual(
    cases.map(([description]) => agentSummary(description)),
    cases.map(([, expected]) => expected),
  );
});

test("every agent summary in ask.md is a complete phrase", () => {
  const md = generateAskMd(committedManifest(), agentsDir);
  const section = md.slice(md.indexOf("## Agents Reference"), md.indexOf("## Routing Instructions"));
  const entries = [...section.matchAll(/^- \*\*([\w-]+)\*\* — (.*)$/gm)].map(([, name, summary]) => ({ name, summary }));
  assert.equal(entries.length, readAgentsFromDisk(agentsDir).length, "one entry per agent");

  const dangling = /\b(for|to|of|in|on|with|from|at|by|into|about|when|and|or|the|a|an)$/i;
  const count = (text: string, ch: string) => text.split(ch).length - 1;
  const defects = entries
    .filter(({ summary }) =>
      !summary ||
      count(summary, "(") !== count(summary, ")") ||
      count(summary, "“") !== count(summary, "”") ||
      count(summary, '"') % 2 !== 0 ||
      /^Use\b/.test(summary) ||
      dangling.test(summary) ||
      summary.endsWith("."))
    .map(({ name, summary }) => `${name}: ${summary}`);
  assert.deepEqual(defects, []);
});

test("the committed ask.md is what the generator produces", () => {
  // A hand edit to ask.md, or an agent description changed without
  // `npm run build:manifest`, ships text no generator run would produce.
  const committed = fs.readFileSync(path.join(pluginDir, "commands/ask.md"), "utf8");
  assert.equal(committed, generateAskMd(committedManifest(), agentsDir));
});
