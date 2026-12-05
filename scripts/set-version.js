#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { VERSION_RE, VERSION_CORE } from './version-regex.js';
import { isCursorGeneratedPath } from './cursor-output.js';
import { isCodexGeneratedPath } from './codex-output.js';
import { DOC_STAT_FILES, docStatValues, foldDocStats } from './doc-stats.js';
import { renderSkillMap, skillMapJson, skillTotals } from './skill-map.ts';
import { readPluginTreeSync } from '../axiom-mcp/src/loader/plugin-tree.ts';
import { manifestUpdates } from './manifest.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Parse args: positional version, optional --tag flag
const args = process.argv.slice(2);
const tagFlag = args.includes('--tag');
const version = args.find(a => !a.startsWith('-'));

if (!version?.match(VERSION_RE)) {
  console.error('❌ Usage: node set-version.js X.Y.Z[-beta.N|-rc.N] [--tag]');
  console.error('   Example: node set-version.js 0.9.37');
  console.error('   Example: node set-version.js 27.0.0-beta.1   (prerelease — beta/rc only)');
  console.error('   Example: node set-version.js 0.9.37 --tag   (also creates annotated git tag v0.9.37)');
  process.exit(1);
}

const root = path.join(__dirname, '..');
const pluginDir = path.join(root, '.claude-plugin/plugins/axiom');

try {
  // One strict read of the plugin tree (axiom-mcp/src/loader/plugin-tree.ts) feeds every
  // count and generated file below: a layout it cannot represent, a missing skills/,
  // agents/ or commands/ included, stops the run before any write.
  const tree = readPluginTreeSync(pluginDir);
  // Skills are counted once, by scripts/skill-map.ts: the Skill Map cards, stats.json and
  // metadata.txt all come from the same render, so the headline totals equal the card sums
  // (Axiom-792k).
  const skillMapCards = renderSkillMap(tree);
  const {
    discipline: disciplineCount,
    reference: referenceCount,
    diagnostic: diagnosticCount,
    skills: skillsCount,
    routers: suiteCount,
  } = skillTotals(skillMapCards);
  const agentsCount = tree.agents.length;
  const commandsCount = tree.commands.length;

  // Generate stats.json for VitePress
  const statsPath = path.join(root, 'docs/.vitepress/theme/stats.json');
  const statsData = {
    disciplineSkills: disciplineCount,
    referenceSkills: referenceCount,
    diagnosticSkills: diagnosticCount,
    commands: commandsCount,
    agents: agentsCount,
    // Layer-1 router count — the "27 skill routers" the install guides quote.
    routers: suiteCount
  };

  // Prepare all updates
  const updates = [];

  // Add stats.json to updates
  updates.push({
    path: statsPath,
    content: JSON.stringify(statsData, null, 2) + '\n',
    label: 'docs/.vitepress/theme/stats.json'
  });

  // The Skill Map page's per-suite cards, from the same render as the totals above.
  updates.push({
    path: path.join(root, 'docs/.vitepress/theme/skill-map.json'),
    content: skillMapJson(skillMapCards),
    label: 'docs/.vitepress/theme/skill-map.json'
  });

  // 1. Read and prepare claude-code.json update
  const claudeCodePath = path.join(pluginDir, 'claude-code.json');
  if (!fs.existsSync(claudeCodePath)) {
    throw new Error(`Plugin manifest not found: ${claudeCodePath}`);
  }
  let claudeCode;
  try {
    claudeCode = JSON.parse(fs.readFileSync(claudeCodePath, 'utf8'));
  } catch (err) {
    throw new Error(`Failed to parse claude-code.json: ${err.message}`);
  }
  claudeCode.version = version;
  // Regenerate the frontmatter-derived artifacts — the skills array and the
  // /axiom:ask built from it. Same code path as `npm run build:manifest`, so a
  // content-only regeneration and a release cannot diverge.
  updates.push(...manifestUpdates(claudeCode, pluginDir, tree));

  // 1b. Prepare .claude-plugin/plugin.json — the manifest Claude Code actually
  // reads. Without it the plugin name falls back to the install directory (a
  // version, in a marketplace cache), namespacing skills/agents/commands as
  // `27.0.0-beta.N:axiom-swiftui`. See Axiom-6vd / GH #53.
  const pluginManifestPath = path.join(pluginDir, '.claude-plugin/plugin.json');
  if (!fs.existsSync(pluginManifestPath)) {
    throw new Error(`Plugin manifest not found: ${pluginManifestPath}`);
  }
  let pluginManifest;
  try {
    pluginManifest = JSON.parse(fs.readFileSync(pluginManifestPath, 'utf8'));
  } catch (err) {
    throw new Error(`Failed to parse .claude-plugin/plugin.json: ${err.message}`);
  }
  pluginManifest.version = version;
  updates.push({
    path: pluginManifestPath,
    content: JSON.stringify(pluginManifest, null, 2) + '\n',
    label: '.claude-plugin/plugins/axiom/.claude-plugin/plugin.json'
  });

  // 2. Read and prepare marketplace.json update
  const marketplacePath = path.join(root, '.claude-plugin/marketplace.json');
  if (!fs.existsSync(marketplacePath)) {
    throw new Error(`Marketplace manifest not found: ${marketplacePath}`);
  }
  let marketplace;
  try {
    marketplace = JSON.parse(fs.readFileSync(marketplacePath, 'utf8'));
  } catch (err) {
    throw new Error(`Failed to parse marketplace.json: ${err.message}`);
  }
  const plugin = marketplace.plugins?.find(p => p.name === 'axiom');
  if (!plugin) {
    throw new Error('axiom plugin not found in marketplace.json');
  }
  plugin.version = version;
  updates.push({
    path: marketplacePath,
    content: JSON.stringify(marketplace, null, 2) + '\n',
    label: '.claude-plugin/marketplace.json'
  });

  // 3. Prepare VitePress config.ts update
  const configPath = path.join(root, 'docs/.vitepress/config.ts');
  if (!fs.existsSync(configPath)) {
    throw new Error(`VitePress config not found: ${configPath}`);
  }
  let configContent = fs.readFileSync(configPath, 'utf8');
  const versionRegex = new RegExp(`(copyright: '[^']*• v)(${VERSION_CORE})(')`);
  if (!versionRegex.test(configContent)) {
    throw new Error('Version string not found in config.ts footer');
  }
  configContent = configContent.replace(versionRegex, `$1${version}$3`);
  updates.push({
    path: configPath,
    content: configContent,
    label: 'docs/.vitepress/config.ts'
  });

  // 4. Prepare metadata.txt update
  const metadataPath = path.join(pluginDir, 'hooks/metadata.txt');
  const hooksDir = path.dirname(metadataPath);
  if (!fs.existsSync(hooksDir)) {
    throw new Error(`Hooks directory not found: ${hooksDir}`);
  }
  const metadata = `${version}\n${skillsCount}\n${agentsCount}\n${commandsCount}\n`;
  updates.push({
    path: metadataPath,
    content: metadata,
    label: '.claude-plugin/plugins/axiom/hooks/metadata.txt'
  });

  // 5. Prepare root package.json update
  const rootPackagePath = path.join(root, 'package.json');
  if (fs.existsSync(rootPackagePath)) {
    let rootPackage;
    try {
      rootPackage = JSON.parse(fs.readFileSync(rootPackagePath, 'utf8'));
    } catch (err) {
      throw new Error(`Failed to parse package.json: ${err.message}`);
    }
    rootPackage.version = version;
    updates.push({
      path: rootPackagePath,
      content: JSON.stringify(rootPackage, null, 2) + '\n',
      label: 'package.json'
    });
  }

  // 6. Prepare axiom-mcp/package.json update
  const mcpPackagePath = path.join(root, 'axiom-mcp/package.json');
  if (fs.existsSync(mcpPackagePath)) {
    let mcpPackage;
    try {
      mcpPackage = JSON.parse(fs.readFileSync(mcpPackagePath, 'utf8'));
    } catch (err) {
      throw new Error(`Failed to parse axiom-mcp/package.json: ${err.message}`);
    }
    mcpPackage.version = version;
    updates.push({
      path: mcpPackagePath,
      content: JSON.stringify(mcpPackage, null, 2) + '\n',
      label: 'axiom-mcp/package.json'
    });
  }

  // 7. Prepare README.md stats-block update (closes axiom-wz9k).
  // README counts were drifting silently every release because the script
  // updated metadata.txt/stats.json but never touched README. Now the
  // script rewrites the marked block between AXIOM_STATS_BEGIN and
  // AXIOM_STATS_END. Hand-editing the block prints a warning; missing
  // markers fail the script. Parity is also enforced by pre-deploy.ts.
  const readmePath = path.join(root, 'README.md');
  if (fs.existsSync(readmePath)) {
    const readmeContent = fs.readFileSync(readmePath, 'utf8');
    const beginMarker = '<!-- AXIOM_STATS_BEGIN';
    const endMarker = '<!-- AXIOM_STATS_END -->';
    const beginIdx = readmeContent.indexOf(beginMarker);
    const endIdx = readmeContent.indexOf(endMarker);
    if (beginIdx === -1 || endIdx === -1 || endIdx < beginIdx) {
      throw new Error(
        `README.md is missing AXIOM_STATS markers — expected '${beginMarker} ...' and '${endMarker}'. ` +
        `Restore the marked block around the skills/agents/commands count lines.`
      );
    }
    // Preserve the begin-marker line as-is (it includes the auto-maintenance comment).
    const beginLineEnd = readmeContent.indexOf('\n', beginIdx);
    const newStatsBlock =
      readmeContent.slice(beginIdx, beginLineEnd + 1) +
      `- **${skillsCount} skills** covering UI, data, concurrency, performance, networking, accessibility, and more\n` +
      `- **${agentsCount} agents** that autonomously scan for issues (memory leaks, concurrency violations, build problems)\n` +
      `- **${commandsCount} commands** for quick audits and diagnostics\n` +
      endMarker;
    const newReadmeContent =
      readmeContent.slice(0, beginIdx) +
      newStatsBlock +
      readmeContent.slice(endIdx + endMarker.length);
    if (newReadmeContent !== readmeContent) {
      updates.push({
        path: readmePath,
        content: newReadmeContent,
        label: 'README.md'
      });
    }
  }

  // 8. Auto-maintain skill/agent/command counts embedded in human-facing docs
  //    (docs/start/*.md, docs/agents/index.md, …) — the same drift class README
  //    hit under axiom-wz9k, generalized. Each maintained number is wrapped in an
  //    invisible <!--ax:KEY-->N<!--/ax--> marker; rewrite it from the live walk.
  //    Parity is enforced by pre-deploy.ts (12j). Config: scripts/doc-stats.js.
  foldDocStats(updates, DOC_STAT_FILES, root, docStatValues(statsData), (docPath, relPath) => {
    if (!fs.existsSync(docPath)) {
      throw new Error(
        `Doc-stat file not found: ${relPath} — fix the path in scripts/doc-stats.js (DOC_STAT_FILES).`
      );
    }
    return fs.readFileSync(docPath, 'utf8');
  });

  // Every path once: a second update for the same file fails the second rename and loses
  // one rewrite. Checked before --tag's preflight so a refusal there can't hide it.
  const duplicates = updates.map((u) => u.path).filter((p, i, all) => all.indexOf(p) !== i);
  if (duplicates.length) {
    throw new Error(`set-version would write ${[...new Set(duplicates)].map((p) => path.relative(root, p)).join(', ')} more than once; merge those updates`);
  }

  // --tag preflight: refuse when this run would change a file, on a dirty tree (other than
  // Cursor/Codex output, regenerated below), or on an existing tag
  if (tagFlag) {
    // Every update is queued even when its content already matches disk, so the check below
    // compares content: any queued file this run would still change means HEAD lacks it.
    const wouldChange = new Set(updates
      .filter((u) => !fs.existsSync(u.path) || fs.readFileSync(u.path, 'utf8') !== u.content)
      .map((u) => path.relative(root, u.path)));
    // The tag names HEAD, so a run that would still change a file would tag a commit that
    // lacks it. /xpublish bumps and commits first, then tags, so this run must be a no-op.
    if (wouldChange.size) {
      throw new Error(
        `--tag refused: this run would still change files HEAD does not have. Run without --tag, commit the result, then tag:\n  ` +
        [...wouldChange].join('\n  ')
      );
    }
    let status;
    try {
      status = execSync('git status --porcelain', { cwd: root, encoding: 'utf8' });
    } catch (err) {
      throw new Error(`--tag requires a git repository: ${err.message}`);
    }
    const dirtyFiles = status.split('\n').filter(Boolean).map(l => l.slice(3));
    // The Cursor AND Codex distributions are regenerated below, after these writes,
    // so the preflight would otherwise refuse on output this script is about to
    // produce itself. Only paths those two builds own are absolved; everything else
    // still blocks. (Codex joined this carve-out on 2026-09-05, when set-version
    // started regenerating it — before that it was correctly treated as a sibling.)
    const unexpected = dirtyFiles.filter(
      (f) => !isCursorGeneratedPath(f) && !isCodexGeneratedPath(f),
    );
    if (unexpected.length) {
      throw new Error(
        `--tag refused: working tree has unrelated changes. Commit or stash them first:\n  ` +
        unexpected.join('\n  ')
      );
    }

    let tagExists = false;
    try {
      execSync(`git rev-parse --verify --quiet refs/tags/v${version}`, { cwd: root, stdio: 'pipe' });
      tagExists = true;
    } catch {
      // Tag doesn't exist — proceed
    }
    if (tagExists) {
      throw new Error(`--tag refused: tag v${version} already exists locally. Delete with: git tag -d v${version}`);
    }
  }

  // Write all files atomically (write to temp, then rename)
  const tempFiles = [];
  try {
    for (const update of updates) {
      const tempPath = update.path + '.tmp';
      tempFiles.push(tempPath);
      fs.writeFileSync(tempPath, update.content);
    }

    // All writes succeeded, now rename atomically
    for (let i = 0; i < updates.length; i++) {
      fs.renameSync(tempFiles[i], updates[i].path);
    }
  } catch (err) {
    // Cleanup temp files on failure
    for (const tempFile of tempFiles) {
      try { fs.unlinkSync(tempFile); } catch {}
    }
    throw err;
  }

  // Cursor and Codex variants embed the version in their own plugin manifests, so
  // both go stale on a bump and would ship version-mismatched. Keep these after the
  // atomic canonical writes: a generation failure leaves a truthful diagnostic
  // rather than silently shipping a stale variant.
  //
  // Codex was previously omitted here. Nothing caught it: pre-deploy's Codex
  // staleness gate (12f) then compared skill/agent mtimes against the manifest, and a
  // pure version bump touches neither — so `axiom-codex/.codex-plugin/plugin.json`
  // sat at the OLD version through a fully green `npm test`. Verified 2026-09-05 by
  // reverting the manifest to the prior version and watching Phase 1 pass.
  for (const [label, script] of [['Cursor', 'build-cursor.ts'], ['Codex', 'build-codex.ts']]) {
    try {
      execSync(`node scripts/${script}`, { cwd: root, stdio: 'inherit' });
    } catch (err) {
      throw new Error(`canonical version changed but ${label} output is stale: ${err.message}`);
    }
  }

  // Create annotated tag (after successful writes) if --tag passed
  if (tagFlag) {
    // The Cursor and Codex builds above may have rewritten output that HEAD lacks; the
    // preflight exempted those paths because this run regenerates them. Tag only a HEAD
    // that already matches what this run produced.
    const leftover = execSync('git status --porcelain', { cwd: root, encoding: 'utf8' }).trim();
    if (leftover) {
      throw new Error(`--tag refused: the working tree differs from HEAD after regeneration; commit it, then tag:\n  ${leftover.split('\n').join('\n  ')}`);
    }
    try {
      execSync(`git tag -a v${version} -m "Axiom v${version}"`, { cwd: root, stdio: 'pipe' });
    } catch (err) {
      throw new Error(`Failed to create tag v${version}: ${err.message}`);
    }
  }

  // Success - print summary
  console.log(`✓ Version set to ${version}`);
  console.log(`  Skills: ${skillsCount} (${disciplineCount} discipline, ${referenceCount} reference, ${diagnosticCount} diagnostic) across ${suiteCount} skill suites`);
  console.log(`  Agents: ${agentsCount}`);
  console.log(`  Commands: ${commandsCount}`);
  console.log();
  console.log('Updated:');
  for (const update of updates) {
    console.log(`  ✓ ${update.label}`);
  }
  if (tagFlag) {
    console.log(`  ✓ Annotated git tag v${version} (local only, not pushed)`);
  }

} catch (err) {
  console.error(`❌ Error: ${err.message}`);
  process.exit(1);
}
