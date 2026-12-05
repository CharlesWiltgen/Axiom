/**
 * The runtime tripwire npm test loads into pre-deploy (scripts/plugin-tree-guard.ts): Axiom
 * code that lists the plugin's skills/, agents/ or commands/ itself, instead of through the
 * plugin-tree reader, fails the run (Axiom-zxvh). Tools outside the repo or in node_modules
 * (claude, pnpm, VitePress) are not Axiom's code and are left alone.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { policedCaller, touchedGuardedPath } from "./plugin-tree-guard-rules.ts";

const root = path.join(import.meta.dirname, "..");
const guard = path.join(root, "scripts/plugin-tree-guard.ts");
const probe = path.join(root, "scripts/fixtures/plugin-tree-guard-probe.ts");
const plugin = path.join(root, ".claude-plugin/plugins/axiom");
const skills = path.join(plugin, "skills");

describe("touchedGuardedPath", () => {
  const cases: Array<[string, string, unknown[], boolean]> = [
    ["a guarded folder", "readdirSync", [skills], true],
    ["a folder inside one", "readdirSync", [path.join(skills, "axiom-data")], true],
    ["a guarded folder as a file URL", "readdir", [pathToFileURL(skills)], true],
    ["a guarded folder spelled in another case", "readdirSync", [skills.replace("skills", "SKILLS")], true],
    ["the plugin folder itself, one level", "readdirSync", [plugin], false],
    ["the plugin folder, recursively", "readdirSync", [plugin, { recursive: true }], true],
    ["a recursive copy of the plugin folder", "cpSync", [plugin, "/tmp/out", { recursive: true }], true],
    ["a glob into skills/ relative to cwd", "globSync", ["skills/**/*.md", { cwd: plugin }], true],
    ["one glob of several reaching in", "globSync", [["docs/*.md", "**/*.md"], { cwd: plugin }], true],
    ["a one-level glob of the plugin folder", "globSync", ["*", { cwd: plugin }], false],
    ["an absolute glob into skills/", "globSync", [path.join(skills, "*/SKILL.md")], true],
    ["a recursive copy of a guarded folder", "cpSync", [skills, "/tmp/out", { recursive: true }], true],
    ["a copy of one file inside a guarded folder, which lists nothing", "cpSync", [path.join(skills, "axiom-data/SKILL.md"), "/tmp/out.md"], false],
    ["an unrelated folder", "readdirSync", [path.join(root, "docs")], false],
    ["generated Codex output", "readdirSync", [path.join(root, "axiom-codex/skills")], false],
  ];
  for (const [name, api, args, touched] of cases) {
    it(`${touched ? "flags" : "ignores"} ${name}`, () => {
      assert.equal(touchedGuardedPath(api, args, root) !== undefined, touched);
    });
  }
});

describe("policedCaller", () => {
  const frame = (file: string) => `    at someFunction (${file}:10:5)`;
  const stack = (...files: string[]) => ["Error", ...files.map(frame)].join("\n");
  const cases: Array<[string, string, boolean]> = [
    ["Axiom code", stack(`${root}/scripts/pre-deploy.ts`), true],
    ["Axiom code as a file URL", stack(pathToFileURL(`${root}/scripts/pre-deploy.ts`).href), true],
    ["Axiom code in an unnamed async frame", `Error\n    at async ${pathToFileURL(`${root}/scripts/pre-deploy.ts`).href}:12:3`, true],
    ["an Axiom test", stack(`${root}/axiom-mcp/src/catalog/index.test.ts`), true],
    ["a dependency in the repo's node_modules", stack(`${root}/node_modules/vitepress/dist/node.js`), false],
    ["a tool outside the repo", stack("/usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js"), false],
    ["the plugin-tree reader", stack(`${root}/axiom-mcp/src/loader/plugin-tree.ts`, `${root}/scripts/pre-deploy.ts`), false],
    ["the leak scan", stack(`${root}/scripts/leak-scan.ts`), false],
    ["evaluated code with no file", "Error\n    at [eval]:1:1", false],
  ];
  for (const [name, text, policed] of cases) {
    it(`${policed ? "polices" : "leaves alone"} ${name}`, () => assert.equal(policedCaller(text, root), policed));
  }
});

describe("plugin-tree-guard at run time", () => {
  const run = (...args: string[]) => {
    const result = spawnSync(process.execPath, ["--import", guard, probe, ...args], { cwd: root, encoding: "utf8", timeout: 60_000 });
    return { status: result.status, refused: /lists the plugin's content outside/.test(result.stderr) };
  };
  const refused = { status: 1, refused: true };

  it("refuses Axiom code that lists, recursively lists or copies the plugin's content", () => {
    const destination = fs.mkdtempSync(path.join(os.tmpdir(), "guard-copy-"));
    try {
      assert.deepEqual(
        [run("readdirSync", skills), run("readdir", path.join(plugin, "agents")), run("recursive", plugin),
          run("cpSync", plugin, path.join(destination, "out")), run("globSync", path.join(skills, "*/SKILL.md"))],
        [refused, refused, refused, refused, refused],
      );
    } finally {
      fs.rmSync(destination, { recursive: true, force: true });
    }
  });

  it("allows the plugin-tree reader", () => {
    assert.deepEqual(run("reader", plugin), { status: 0, refused: false });
  });

  it("is inherited by child node processes", () => {
    assert.deepEqual(run("child", skills), refused);
  });
});
