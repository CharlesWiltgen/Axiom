import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { allSubSkills, readPluginTreeSync } from "../axiom-mcp/src/loader/plugin-tree.ts";

// The skills CLI installs the canonical suites, including their nested Markdown.
// Check examples as text. Never run the commands under test.
const root = path.resolve(import.meta.dirname, "../.claude-plugin/plugins/axiom");
const files = readPluginTreeSync(root).suites.flatMap(suite =>
  [suite.skillFile, ...allSubSkills(suite).map(file => file.path)].map(file => ({
    suite: suite.name,
    file: path.relative(root, file),
    text: fs.readFileSync(file, "utf8"),
  })),
);

function check(suites: string[], pattern: RegExp) {
  const hits: string[] = [];
  for (const suite of suites) {
    const selected = files.filter(file => file.suite === suite);
    assert.ok(selected.length, `Missing suite: ${suite}`);
    for (const file of selected) {
      file.text.split("\n").forEach((line, i) => {
        if (pattern.test(line)) hits.push(`${file.file}:${i + 1}`);
      });
    }
  }
  assert.deepEqual(hits, []);
}

test("keep individual Xcode agent approval and simulator URL consent", () => {
  check(["axiom-xcode-mcp", "axiom-swift"], /--unsafe-always-allow-all-agents|com\.apple\.launchservices\.schemeapproval\.plist/);
});

test("build inspection does not download an unpinned helper", () => {
  check(["axiom-build"], /\bnpx\s+-y\s+-p\s+axiom-mcp\s+xcproject\b/);
});

test("network tests do not reconfigure the host packet filter or traffic shaper", () => {
  check(["axiom-testing", "axiom-networking"], /\bsudo\s+(?:pfctl|dnctl)\b/);
});

test("profiling examples preserve privacy prompts", () => {
  // A flag reference can still explain the option.
  check(["axiom-tools", "axiom-performance", "axiom-swiftui"],
    /(?:\b(?:xcprof|xctrace) record .*|^\s*)--no-prompt\b|--no-prompt.*[Pp]ass it from agents/);
});

test("build and profiling instructions leave existing simulators intact", () => {
  check(["axiom-build", "axiom-performance", "axiom-tools"], /\bxcrun simctl erase\s|\bkillall -9 DeviceHub\b/);
});

test("signing and Wallet examples do not supply literal secrets", () => {
  check(["axiom-security", "axiom-payments"], /--cert\s+\S+\.p12:\S+|authenticationToken:\s*"[^"]+"/);
});
