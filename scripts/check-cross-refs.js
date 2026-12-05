#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allSubSkills, scanPluginTreeSync } from '../axiom-mcp/src/loader/plugin-tree.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.join(__dirname, '..');
// An optional argument points the check at another plugin folder (tests use it).
const pluginDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, '.claude-plugin/plugins/axiom');
const skillsRoot = path.join(pluginDir, 'skills');
// The plugin-tree reader every tool shares. Pre-deploy runs this as a separate process and
// reports layout problems in check 9, so this checks the valid rest and says what it skipped.
const tree = scanPluginTreeSync(pluginDir);
if (tree.problems.length) {
  console.log(`⚠ ${tree.problems.length} plugin layout problem(s), such as ${tree.problems[0]}; checked the rest (pre-deploy check 9 lists them all)`);
}
const manifestPath = path.join(root, '.claude-plugin/plugins/axiom/claude-code.json');

const NON_SUITE_AXIOM_TOKENS = new Set(['axiom-mcp', 'axiom-marketplace']);

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const manifestSuites = new Set(manifest.skills.map(s => s.name));
const filesystemSuites = new Set(tree.suites.map(s => s.name).filter(name => name.startsWith('axiom-')));
const validSuites = new Set([...manifestSuites, ...filesystemSuites]);
// axiom-tools is intentionally NOT in claude-code.json: it's the always-on
// onboarding/tools suite injected via the session-start hook (not a routed
// skill) and is deliberately excluded from the Codex variant. Sanction it as an
// implicit suite so it isn't reported as an unmanifested surprise.
const IMPLICIT_SUITES = new Set(['axiom-tools']);
const unmanifested = [...filesystemSuites].filter(s => !manifestSuites.has(s) && !IMPLICIT_SUITES.has(s));

const validChildren = new Map();
const childToSuites = new Map();
for (const suite of tree.suites) {
  const children = new Set();
  for (const sub of allSubSkills(suite)) {
    children.add(sub.name);
    if (!childToSuites.has(sub.name)) childToSuites.set(sub.name, []);
    childToSuites.get(sub.name).push(suite.name);
  }
  validChildren.set(suite.name, children);
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[m][n];
}

function suggestSuite(name) {
  let best = null, bestDist = Infinity;
  for (const s of validSuites) {
    const d = levenshtein(name, s);
    if (d < bestDist) { bestDist = d; best = s; }
  }
  return bestDist <= 2 ? best : null;
}

function suggestChild(basename) {
  const owners = childToSuites.get(basename);
  if (owners?.length) return `${owners[0]} (skills/${basename}.md)`;
  return null;
}

function suggestForUnknownAxiomToken(token) {
  const suffix = token.replace(/^axiom-/, '');
  const owners = childToSuites.get(suffix);
  if (owners?.length) return `${owners[0]} (skills/${suffix}.md)`;
  return suggestSuite(token);
}

const errors = [];
const warnings = [];

function report(file, lineNum, severity, ref, hint) {
  const rel = path.relative(root, file);
  const msg = hint ? `${ref} (did you mean ${hint}?)` : ref;
  (severity === 'error' ? errors : warnings).push(`${rel}:${lineNum}: ${msg}`);
}


const SUITE_REF = /(?:[`*_]+)?\baxiom-([a-z0-9-]+)(?:[`*_]+)?(?:\s*\(([^)]*)\)|\/skills\/([a-z0-9-]+)\.md)?/g;
const CHILD_PATH = /\bskills\/([a-z0-9-]+)\.md/g;
const FRONTMATTER = /^---\n[\s\S]*?\n---\n/;

// Counted, so an empty walk or a regex that stopped matching fails instead of
// reporting a clean tree (Axiom-ayow).
let filesScanned = 0;
let refsChecked = 0;

for (const file of tree.suites.flatMap(s => [s.skillFile, ...allSubSkills(s).map(x => x.path)])) {
  filesScanned++;
  const rel = path.relative(skillsRoot, file);
  const fileSuite = rel.split(path.sep)[0];
  const raw = fs.readFileSync(file, 'utf8');
  const body = raw.replace(FRONTMATTER, '');
  const lines = body.split('\n');

  const frontmatterLines = raw.length > body.length
    ? raw.slice(0, raw.length - body.length).split('\n').length - 1
    : 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1 + frontmatterLines;

    const structuredRanges = [];
    const bareTokens = [];
    for (const m of line.matchAll(SUITE_REF)) {
      const suite = `axiom-${m[1]}`;
      const parens = m[2];
      const slashChild = m[3];
      const hasParens = parens !== undefined && /skills\//.test(parens);
      const hasSlash = slashChild !== undefined;

      if (hasParens || hasSlash) {
        structuredRanges.push([m.index, m.index + m[0].length]);
        if (!validSuites.has(suite)) {
          report(file, lineNum, 'error', `unknown suite "${suite}"`, suggestSuite(suite));
          continue;
        }
        const children = validChildren.get(suite);
        const childList = hasParens
          ? [...parens.matchAll(CHILD_PATH)].map(cm => cm[1])
          : [slashChild];
        if (childList.length === 0) {
          refsChecked++;
          report(file, lineNum, 'error', `malformed child ref "(${parens})" names no skills/*.md file`, null);
          continue;
        }
        for (const child of childList) {
          refsChecked++;
          if (!children?.has(child)) {
            const owners = childToSuites.get(child);
            const hint = owners?.length ? `${owners[0]} has it` : null;
            report(file, lineNum, 'error', `child "skills/${child}.md" not in ${suite}`, hint);
          }
        }
      } else {
        bareTokens.push({ token: suite, index: m.index });
      }
    }

    for (const m of line.matchAll(CHILD_PATH)) {
      if (structuredRanges.some(([s, e]) => m.index >= s && m.index < e)) continue;
      const child = m[1];
      refsChecked++;
      const suiteChildren = validChildren.get(fileSuite);
      if (!suiteChildren?.has(child)) {
        report(file, lineNum, 'error', `sibling "skills/${child}.md" not in ${fileSuite}`, suggestChild(child));
      }
    }

    for (const { token } of bareTokens) {
      if (validSuites.has(token) || NON_SUITE_AXIOM_TOKENS.has(token)) continue;
      report(file, lineNum, 'warning', `unknown axiom-* token "${token}"`, suggestForUnknownAxiomToken(token));
    }
  }
}

if (warnings.length) {
  console.log(`⚠ ${warnings.length} warning${warnings.length === 1 ? '' : 's'}:`);
  for (const w of warnings) console.log(`  ${w}`);
}
if (errors.length) {
  console.log(`\n✖ ${errors.length} error${errors.length === 1 ? '' : 's'}:`);
  for (const e of errors) console.log(`  ${e}`);
  console.log(`\n${errors.length} broken cross-reference${errors.length === 1 ? '' : 's'}.`);
  process.exit(1);
}
// The file list comes from the plugin-tree reader, whose completeness scripts/plugin-tree.test.ts
// checks against git; this guards against an empty tree or a regex that stopped matching.
if (filesScanned === 0 || refsChecked === 0) {
  const reason = filesScanned === 0 ? `no skill files under ${skillsRoot}`
    : `no \`skills/*.md\` references found in ${filesScanned} skill files`;
  console.log(`✖ ${reason}; the check can't vouch for anything.`);
  process.exit(1);
}
if (unmanifested.length) {
  console.log(`ℹ ${unmanifested.length} suite${unmanifested.length === 1 ? '' : 's'} present on disk but not in claude-code.json: ${unmanifested.join(', ')}`);
}
console.log(`✓ ${filesScanned} skill files scanned, ${refsChecked} references checked, ${validSuites.size} suites, all cross-references valid.`);
