/**
 * The plugin-tree reader (axiom-mcp/src/loader/plugin-tree.ts) run the way root scripts
 * run it: bare node with type stripping, which refuses syntax tsc and vitest accept.
 *
 * Its real-plugin result is checked against git's own file list, which shares no code
 * with the reader, so a reader that under-lists or over-lists fails here (Axiom-zxvh).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { readPluginTreeSync } from "../axiom-mcp/src/loader/plugin-tree.ts";

const root = path.join(import.meta.dirname, "..");
const pluginRel = ".claude-plugin/plugins/axiom";
const contentDirs = ["skills", "agents", "commands"].map((d) => `${pluginRel}/${d}`);

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter(Boolean);

describe("readPluginTreeSync on the real plugin", () => {
  it("lists exactly the suites, sub-skills, agents and commands git knows about", () => {
    const known = [...new Set([...git("ls-files", "-z", "--", ...contentDirs), ...git("ls-files", "-z", "--others", "--exclude-standard", "--", ...contentDirs)])]
      .filter((f) => fs.existsSync(path.join(root, f)))
      .map((f) => f.slice(pluginRel.length + 1));
    const pick = (pattern: RegExp) => known.map((f) => f.match(pattern)).filter((m) => m !== null).map((m) => m.slice(1).join("/")).sort();
    const tree = readPluginTreeSync(path.join(root, pluginRel));
    const sorted = (xs: string[]) => [...xs].sort();
    assert.deepEqual(
      {
        suites: sorted(tree.suites.map((s) => s.name)),
        subSkills: sorted(tree.suites.flatMap((s) => [...s.subSkills, ...s.generatedCopies].map((x) => `${s.name}/${x.file}`))),
        agents: sorted(tree.agents.map((a) => a.file)),
        commands: sorted(tree.commands.map((c) => c.file)),
      },
      {
        suites: pick(/^skills\/([^/.][^/]*)\/SKILL\.md$/),
        subSkills: pick(/^skills\/([^/.][^/]*)\/skills\/((?!SKILL\.md$)[^/.][^/]*\.md)$/),
        agents: pick(/^agents\/([^/.][^/]*\.md)$/),
        commands: pick(/^commands\/([^/.][^/]*\.md)$/),
      },
    );
  });

  // The reader ignores non-markdown files, but git would still ship one to Claude Code while
  // Codex, Cursor and MCP leave it out, so none may be committed under skills/.
  it("finds no non-markdown file committed under skills/", () => {
    assert.deepEqual(git("ls-files", "-z", "--", `${pluginRel}/skills`).filter((f) => !f.endsWith(".md")), []);
  });

  it("finds no symlink and no dot entry committed under skills/, agents/ or commands/", () => {
    const staged = git("ls-files", "-s", "-z", "--", ...contentDirs);
    assert.deepEqual(
      staged.filter((line) => line.startsWith("120000 ") || /\/\./.test(line.split("\t")[1] ?? "")),
      [],
    );
  });
});
