/**
 * Every directory listing in Axiom's code, counted per file (Axiom-zxvh).
 *
 * The plugin's skills/, agents/ and commands/ are read only through
 * axiom-mcp/src/loader/plugin-tree.ts. Fourteen tools once listed them independently, and
 * every layout fix reopened in the next one. A new listing anywhere fails this test until
 * someone decides what it lists: if it is the plugin's content, it goes through the
 * reader; if not, its count and what it reads are recorded below.
 *
 * This counts listing functions by name, so it also sees promisified, aliased and imported
 * forms; it cannot see a call through a helper defined in another file. The runtime
 * tripwire (scripts/plugin-tree-guard.ts, loaded by npm test) covers what actually runs.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const SCANNED = ["scripts", "axiom-mcp/src", "axiom-pi/src", "tools", ".claude-plugin/plugins/axiom/hooks"];
const LISTING: Record<string, RegExp> = {
  js: /\b(?:readdirSync|readdir|opendirSync|opendir|globSync|cpSync|globby)\b|\b(?:glob|cp)\s*\(|fast-glob|Deno\.readDir/g,
  py: /\bos\.(?:listdir|scandir|walk|fwalk)\s*\(|\.(?:glob|rglob|iterdir)\s*\(|\bcopytree\s*\(/g,
  sh: /\bfind\s|\bls\s|\bfor\s+\w+\s+in\s+[^;]*\*/g,
  go: /\b(?:os\.ReadDir|ioutil\.ReadDir|filepath\.(?:Walk|WalkDir|Glob)|fs\.WalkDir)\s*\(/g,
  swift: /contentsOfDirectory|\.enumerator\s*\(\s*at/g,
};
const languageOf = (file: string) =>
  /\.(?:ts|js|mjs|cjs|mts)$/.test(file) ? "js"
  : file.endsWith(".py") ? "py"
  : file.endsWith(".sh") ? "sh"
  : file.endsWith(".go") ? "go"
  : file.endsWith(".swift") ? "swift"
  : undefined;
const isTest = (file: string) => /\.test\.|_test\.(?:py|go)$|\.acceptance\.|Tests?\.swift$/.test(file);

/** Listing calls per file, with what each file lists. */
const RECORDED: Record<string, [number, string]> = {
  ".claude-plugin/plugins/axiom/hooks/project_detect.py": [3, "the user's project, to find Xcode projects"],
  ".claude-plugin/plugins/axiom/hooks/session-start.py": [4, "bundled tools/ and Xcode's Apple docs"],
  "axiom-mcp/src/loader/plugin-tree.ts": [2, "skills/, agents/ and commands/: the one reader of the plugin's content"],
  "axiom-mcp/src/loader/xcode-docs.ts": [3, "Xcode's Apple docs and Swift diagnostics"],
  "axiom-mcp/src/scripts/binary-coverage.ts": [2, "the MCP package's tool modules"],
  "axiom-pi/src/session.ts": [5, "the user's project and simulator containers"],
  "scripts/always-on-footprint.ts": [7, "the generated Cursor and Codex trees (its glob helper and the helper's calls)"],
  "scripts/axui-codex-launcher.sh": [5, "the axui runtime cache and archive parts"],
  "scripts/build-codex.ts": [2, "the --output folder and hooks/"],
  "scripts/codex-doctor.mjs": [2, "an installed Codex plugin's tools"],
  "scripts/codex-lifecycle.py": [2, "the Codex package"],
  "scripts/codex-output.js": [1, "generated axiom-codex/ output"],
  "scripts/cursor/compare.ts": [1, "generated Cursor output"],
  "scripts/fixtures/plugin-tree-guard-probe.ts": [10, "the plugin's content on purpose: the tripwire's test fixture, which must be refused"],
  "scripts/hook-suites.ts": [1, "hooks/"],
  "scripts/install-git-hooks.sh": [1, "nothing: the match is the word \"find\" in a comment"],
  "scripts/leak-scan.ts": [1, "every shipped file, for private data"],
  "scripts/plugin-tree-guard.ts": [8, "nothing: the names of the fs functions it wraps"],
  "scripts/pre-deploy.ts": [20, "docs/, hooks/, tools/, the repo root, planning folders and the generated Codex and Cursor trees"],
  "scripts/shared-sections.ts": [1, "the plugin outside skills/, agents/ and commands/"],
  "scripts/swift-tool.ts": [6, "Swift tool packages and their install folders"],
  "tools/axbuild/Sources/AxBuildCore/Runner.swift": [1, "an xcodebuild result folder"],
  "tools/xcprof/symbolicate.go": [1, "dSYM bundles"],
  "tools/xcproject/Sources/xcproject/main.swift": [1, "an Xcode project folder"],
  "tools/xcsym/cmd_list_dsyms.go": [2, "dSYM search paths"],
  "tools/xcsym/dsym.go": [2, "dSYM bundles"],
  "tools/xcsym/dsym_cache.go": [1, "the dSYM cache"],
  "tools/xcsym/xccrashpoint.go": [2, "an .xccrashpoint bundle"],
};

function listingCalls(): Record<string, number> {
  const counts: Record<string, number> = {};
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", "dist", "vendor"].includes(entry.name) || entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      const language = languageOf(entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && language && !isTest(entry.name)) {
        const found = fs.readFileSync(full, "utf8").match(LISTING[language]);
        if (found) counts[path.relative(root, full).split(path.sep).join("/")] = found.length;
      }
    }
  };
  for (const dir of SCANNED) walk(path.join(root, dir));
  return counts;
}

describe("directory listings", () => {
  it("are exactly the recorded ones: the plugin's content is read only through plugin-tree.ts", () => {
    const recorded = Object.fromEntries(Object.entries(RECORDED).map(([file, [count]]) => [file, count]));
    assert.deepEqual(
      listingCalls(),
      recorded,
      "A directory listing was added or removed. If it lists the plugin's skills/, agents/ or commands/, " +
        "read them through axiom-mcp/src/loader/plugin-tree.ts instead; otherwise update RECORDED with what it lists.",
    );
  });

  it("recognize each listing form they claim to", () => {
    const samples: Record<string, string[]> = {
      js: ["fs.readdirSync(d)", "await readdir(d)", "promisify(fs.readdir)", "fs.opendirSync(d)", "fs.cpSync(a, b, { recursive: true })",
        "await fsp.cp(a, b)", "await cp(a, b, { recursive: true })", "globSync('*.md')", "glob('*.md')", "globby(['*'])", "import fg from 'fast-glob'", "Deno.readDirSync(d)"],
      py: ["os.listdir(d)", "os.scandir(d)", "os.walk(d)", "Path(d).glob('*.md')", "p.rglob('*')", "p.iterdir()", "glob.glob(d)", "shutil.copytree(a, b)"],
      sh: ["find . -name x", "ls -d skills/*/", "for f in agents/*.md; do"],
      go: ["os.ReadDir(d)", "filepath.Walk(d, f)", "filepath.WalkDir(d, f)", "filepath.Glob(p)", "fs.WalkDir(f, d, g)"],
      swift: ["try fm.contentsOfDirectory(atPath: d)", "fm.enumerator(at: url)"],
    };
    const missed = Object.entries(samples).flatMap(([language, lines]) =>
      lines.filter((line) => !new RegExp(LISTING[language].source).test(line)).map((line) => `${language}: ${line}`));
    assert.deepEqual(missed, []);
  });
});
