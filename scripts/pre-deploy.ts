#!/usr/bin/env node

/**
 * Axiom Pre-Deploy Validation Suite
 *
 * Comprehensive validation that thousands of developers depend on.
 * Run before every deploy: `npm run predeploy`
 *
 * Phase 1: Static validation (fast, no builds)
 * Phase 2: Build validation (slower, requires tools)
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync, execSync } from "node:child_process";
import { type LeakFinding, MIN_PLAUSIBLE_FILES, scanRepo, shippedFiles } from "./leak-scan.ts";
import { execSyncFailureOutput, isExecSyncTimeout, runHookSuites } from "./hook-suites.ts";
import { VERSION_CORE } from "./version-regex.js";
import {
  MAX_ENTRY_CHARS,
  auditListing,
  manifestSkillsFromDisk,
  readShippedListing,
} from "./skill-listing.ts";
import {
  CHARS_PER_TOKEN,
  FOOTPRINT_CEILINGS,
  measureFootprints,
} from "./always-on-footprint.ts";
import { SHARED_SECTIONS, checkSharedSections, readPluginMarkdown } from "./shared-sections.ts";
import { type Census, CENSUS_FILE, GENERATED_END, GENERATED_START, interfaceDrift, policyDrift, readInterface, readSchemaPolicies, REFERENCE_FILE, renderSchemaReference, replaceGeneratedSection } from "./app-schemas.ts";
import { checkCodexOutput } from "./codex-output.js";
import { HANDLERS as CODEX_DOCTOR_HANDLERS } from "./codex-doctor.mjs";
import {
  NPM_PACKAGE,
  classifyReleaseSync,
  fetchPublishedVersions,
} from "./release-sync.ts";
import {
  shippedRouterCount,
  expectedCodexSkillCount,
  agentToSkillName,
  isEmittableAgent,
} from "./codex-exclude.js";
import {
  UNSUPPORTED_TOOL_MATCHERS,
  MATCHERLESS_EVENTS,
  UNSUPPORTED_EVENTS,
  CODEX_EXCLUDED_HOOK_SCRIPTS,
  shouldCopyHookScript,
} from "./codex-hooks.js";
import {
  DOC_STAT_FILES,
  docStatValues,
  extractDocStats,
  checkMarkerSpec,
} from "./doc-stats.js";
import { checkAxuiRendererBuild, checkSwiftToolBuild, checkCodexToolArtifacts, swiftToolInstallCommand, swiftToolNames, swiftToolSourceChecked } from "./swift-tool.ts";
import { scanReferencedToolBinaries } from "../axiom-mcp/src/scripts/binary-coverage.ts";
import { MCP_TOOL_BINARIES, MCP_PACKAGED_BINARIES } from "../axiom-mcp/src/tools/binaries.ts";
import {
  parseFrontmatterAreas,
  parseBodyTable,
  parseSidebarGroups,
  parseInlineAuditReferences,
  validateInlineReferences,
  validateAgentDescriptionParity,
  validateAdvertisedAreas,
  parseAdvertisedAuditAreas,
  validateAdvertisedCommands,
  validatePiCommands,
  AGENT_FRONTMATTER_KEYS,
} from "./audit-parity.ts";
import {
  AUDIT_COMMAND_FILE,
  AUDIT_DOCS_FILE,
  generatedRegions,
  spliceRegion,
  validateHealthCheckCoverage,
  validateSuggestionCoverage,
  validateRegistry,
  validateSidebarAgainstRegistry,
  type AuditRegistry,
} from "./audit-areas.ts";
import { AXIOM_COMMANDS as PI_COMMANDS } from "../axiom-pi/src/commands.ts";
import {
  checkSkillInvocations,
  findSkillNameCollisions,
} from "./skill-invocations.ts";
import {
  AUDITOR_HOMES,
  auditAreaByAgent,
  deriveSuiteReferences,
  findInlineDrift,
  findRouterNoteDrift,
  generatedSourceAgent,
  isGeneratedSubSkill,
  isScanAgent,
  renderInlinedAuditor,
  renderRouterNote,
  routerNoteTargets,
  upsertRouterNote,
  validateHomeCoverage,
} from "./inline-auditors.ts";
import { parsePorcelain, resolveGoBinaryStaleness, resolveStaleness } from "./staleness.ts";
import { classifyNpmFailure, npmErrorCode, npmInstallEnvironment, runNpmDryRun } from "./npm-resolution.ts";
import { findDashViolations } from "./docs-dashes.ts";
import { findMissingSidebarTargets, findMissingTools, findUnreachablePages, findNonLiteralSidebarLinks, findPluginReadmeDrift, lintDocPage, lintPluginMarkdown, nestedFenceViolations, sidebarLinkTargets, TOOL_ROSTER_SURFACES } from "./docs-lint.ts";
import { findIgnoredAuthoredFiles, resolvePluginBin } from "./plugin-layout.ts";
import { generateAskMd, manifestCommandsFromDisk, renderPluginReadmeTables, validateSkillCategories } from "./manifest.ts";
import { missingCardLinks, renderSkillMap, skillMapJson, skillTotals } from "./skill-map.ts";
import { examinedGuard, trackedFilesIn } from "./examined.ts";
import { renderCursorDistribution } from "./cursor/render.ts";
import { compareCursorPaths } from "./cursor/compare.ts";
import { validateCursorInventory } from "./cursor/inventory.ts";
import { allSubSkills, contentFiles, scanPluginTreeSync } from "../axiom-mcp/src/loader/plugin-tree.ts";

const root = path.resolve(import.meta.dirname!, "..");
const pluginDir = path.join(root, ".claude-plugin/plugins/axiom");
// Every check reads skills/, agents/ and commands/ through this one scan from the plugin-tree
// reader all tools share (Axiom-zxvh). Its layout problems are reported once, in check 9;
// every other check works on the valid tree it returns.
const pluginTree = scanPluginTreeSync(pluginDir);

let totalErrors = 0;
let totalWarnings = 0;
const errors: string[] = [];
const warnings: string[] = [];

function error(check: string, msg: string): void {
  totalErrors++;
  errors.push(`  ✗ [${check}] ${msg}`);
}

function warn(check: string, msg: string): void {
  totalWarnings++;
  warnings.push(`  ⚠ [${check}] ${msg}`);
}

/** Errors and returns false when a check examined fewer items than its floor (scripts/examined.ts). */
const requireExamined = examinedGuard(error);

let trackedListing: string[] | undefined;
/** Tracked files that exist on disk, read once; empty (floors fall back to 1) outside a git checkout. */
function trackedFiles(): string[] {
  if (trackedListing === undefined) {
    const listed = trackedFilesIn(root);
    if (listed === null) error("tracked-files", "git ls-files failed, so the walk floors fall back to 1; run pre-deploy inside a git checkout");
    trackedListing = listed ?? [];
  }
  return trackedListing;
}
function trackedCount(pattern: RegExp): number {
  return trackedFiles().filter((f) => pattern.test(f)).length;
}
/** `git ls-files -z <args>` as paths, or [] with a `check` error when git can't run here. */
function gitListing(check: string, args: string[]): string[] {
  try {
    return execFileSync("git", ["ls-files", "-z", ...args], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] })
      .split("\0")
      .filter(Boolean);
  } catch (e) {
    error(check, `git ls-files failed (${(e as Error).message.split("\n")[0]}), so this check couldn't list what ships`);
    return [];
  }
}

function heading(title: string): void {
  console.log(`\n── ${title} ──`);
}

// One `git status --porcelain` for the whole repo, parsed into the set of
// dirty/untracked paths. Shared by the hybrid staleness checks (12b/12t) to
// confirm whether a source file that's newer-by-mtime than a derived artifact
// has ACTUALLY changed, vs. merely been rewritten by a git checkout/stash/
// rebase. Returns gitAvailable=false (e.g. no .git) so callers fall back to the
// conservative mtime verdict.
function gitDirtySet(cwd: string): { gitAvailable: boolean; dirty: Set<string> } {
  try {
    // `-c core.quotepath=false` makes git emit non-ASCII paths as literal UTF-8
    // instead of octal-escaped + quoted (its default). Without it, a dirty
    // `café.md` would arrive as `caf\303\251.md`, never match path.relative()'s
    // real UTF-8, get filtered out, and a genuinely-stale artifact would ship
    // green. Paths with spaces are still quoted — parsePorcelain unquotes those.
    // `-uall` lists untracked FILES individually. At git's default (-unormal) a new
    // untracked directory collapses to one "dir/" entry, so a brand-new source file
    // inside it never matches a walked path and the staleness gates (12b/12t)
    // read it as "nothing changed" — a new skill directory or Go package would be
    // invisible to the very checks meant to see it. Ignored files stay excluded.
    const out = execSync("git -c core.quotepath=false status --porcelain -uall", {
      cwd,
      stdio: "pipe",
      encoding: "utf8",
    });
    return { gitAvailable: true, dirty: parsePorcelain(out) };
  } catch {
    return { gitAvailable: false, dirty: new Set<string>() };
  }
}

interface Frontmatter {
  [key: string]: string;
}

function parseFrontmatter(content: string): Frontmatter | null {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  const fm: Frontmatter = {};
  for (const line of match[1].split("\n")) {
    const kv = line.match(/^(\w[\w-]*):\s*(.+)/);
    if (kv) {
      let val = kv[2].trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      fm[kv[1]] = val;
    }
  }
  return fm;
}

interface PluginManifest {
  version: string;
  skills?: { name: string; description: string }[];
  commands?: string[];
}

interface MarketplaceManifest {
  plugins?: { name: string; version: string }[];
}

// ── Phase 1: Static Validation ──

heading("1. Plugin Validate (Claude Code)");
try {
  execSync("claude plugin validate .", {
    cwd: root,
    stdio: "pipe",
    encoding: "utf8",
  });
  console.log("  ✓ claude plugin validate passed");
} catch (e: unknown) {
  // Deno's node-compat execSync error shape
  const err = e as Error & { status?: number; stderr?: string; stdout?: string; code?: string };
  const detail = err.stderr || err.stdout || err.message || `exit code ${err.status}`;
  error("plugin-validate", `claude plugin validate failed:\n${detail}`);
}

// Anthropic's plugin directory refuses a submission when any file in the plugin
// folder, or a .gitattributes or package-manager file in a folder above it, is
// over 5 MiB — and it re-scans every new commit on the tracked branch. The copy
// on disk is the release being prepared, so oversize there fails; a staged copy
// that is still oversize only warns, because preflight runs before anything is
// staged, but a commit made without restaging would ship it.
heading("1b. Plugin Directory File Size");
try {
  const limit = 5 * 1024 * 1024;
  const pluginRel = path.relative(root, pluginDir);
  const above: string[] = [];
  for (let dir = path.dirname(pluginRel); ; dir = path.dirname(dir)) {
    for (const name of [".gitattributes", "package.json", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "yarn.lock", "bun.lock", "bun.lockb"])
      above.push(path.join(dir, name));
    if (dir === ".") break;
  }
  const listing = execFileSync("git", ["ls-files", "-z", "--format=%(objectsize)%x09%(path)", "--", pluginRel, ...above], {
    maxBuffer: 64 * 1024 * 1024,
    cwd: root,
    stdio: "pipe",
    encoding: "utf8",
  });
  const sizes = listing
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const rel = entry.slice(entry.indexOf("\t") + 1);
      const staged = Number(entry.slice(0, entry.indexOf("\t")));
      return { rel, staged, bytes: fs.statSync(path.join(root, rel), { throwIfNoEntry: false })?.size ?? 0 };
    });
  const mib = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
  const oversized = sizes.filter(({ bytes }) => bytes > limit);
  for (const { rel, bytes } of oversized)
    error("directory-file-size", `${rel} is ${mib(bytes)}; Anthropic's plugin directory rejects any file over 5 MiB`);
  for (const { rel, bytes, staged } of sizes)
    if (bytes <= limit && staged > limit)
      warn("directory-file-size", `${rel} is ${mib(staged)} staged but ${mib(bytes)} on disk; stage it, or a commit made now ships the oversized copy`);
  if (sizes.length === 0) error("directory-file-size", `no tracked files under ${pluginRel}; the scan found nothing to check`);
  else if (oversized.length === 0) {
    const largest = sizes.reduce((a, b) => (b.bytes > a.bytes ? b : a));
    console.log(`  ✓ ${sizes.length} tracked files ≤ 5 MiB (largest: ${largest.rel}, ${mib(largest.bytes)})`);
  }
} catch (e: unknown) {
  error("directory-file-size", `could not list tracked plugin files: ${(e as Error).message}`);
}

// claude.ai and Claude Desktop refuse to install a plugin that has a
// top-level bin/; the verdict and its cases live in plugin-layout.ts.
heading("1c. claude.ai Installability");
try {
  const binRel = path.relative(root, path.join(pluginDir, "bin"));
  const stat = fs.lstatSync(path.join(pluginDir, "bin"), { throwIfNoEntry: false });
  const onDisk = !stat ? "absent" : stat.isSymbolicLink() ? "symlink" : stat.isDirectory() ? "directory" : "file";
  let tracked: boolean | null = null;
  let gitError: string | undefined;
  try {
    tracked = execFileSync("git", ["ls-files", "--", binRel], { cwd: root, stdio: "pipe", encoding: "utf8" }).trim() !== "";
  } catch (e: unknown) {
    gitError = (e as Error).message;
  }
  const verdict = resolvePluginBin({ binRel, onDisk, tracked, gitError });
  if (verdict.level === "error") error("plugin-bin-dir", verdict.message);
  else console.log(`  ✓ ${verdict.message}`);
} catch (e: unknown) {
  error("plugin-bin-dir", `could not check for a top-level bin/: ${(e as Error).message}`);
}

heading("1d. Ignored Authored Files");
try {
  // -z keeps non-ASCII paths unquoted; check-ignore -v names the rule that hid each one.
  // --directory lists a wholly ignored directory once (dist/, caches) instead of every file in it.
  const roots = ["docs/", `${path.relative(root, pluginDir)}/`];
  const ignoredPaths = execFileSync("git", ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory", "--", ...roots], { cwd: root, stdio: "pipe", encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const ignored: { path: string; rule: string; source: string }[] = [];
  if (ignoredPaths) {
    const fields = execFileSync("git", ["check-ignore", "-z", "-v", "--stdin"], { cwd: root, input: ignoredPaths, stdio: ["pipe", "pipe", "pipe"], encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0");
    for (let i = 0; i + 3 < fields.length; i += 4) ignored.push({ source: `${fields[i]}:${fields[i + 1]}`, rule: fields[i + 2], path: fields[i + 3] });
  }
  const hidden = findIgnoredAuthoredFiles(ignored, roots);
  const bySource = new Map(ignored.map((entry) => [entry.path, entry]));
  for (const file of hidden) {
    const { source, rule } = bySource.get(file)!;
    // A rule from the repo's own ignore files is fixed here; a machine-wide one (core.excludesFile)
    // hides the file only on this machine, but a commit made here would still leave it out.
    const fix = path.isAbsolute(source) ? "that is a machine-wide rule, so narrow it or `git add -f` the file" : "fix that rule";
    error("ignored-authored-file", `${file} is hidden by ${source} \`${rule}\`, so it can never be committed or ship; ${fix}`);
  }
  if (hidden.length === 0) console.log("  ✓ no authored docs or plugin file is hidden by an ignore rule");
} catch (e: unknown) {
  error("ignored-authored-file", `could not list ignored files: ${(e as Error).message}`);
}

heading("2. JSON Syntax");
let claudeCode: PluginManifest | undefined;
let marketplace: MarketplaceManifest | undefined;
try {
  claudeCode = JSON.parse(
    fs.readFileSync(path.join(pluginDir, "claude-code.json"), "utf8"),
  );
  console.log("  ✓ claude-code.json valid");
} catch (e: unknown) {
  error("json", `claude-code.json parse error: ${(e as Error).message}`);
}
try {
  marketplace = JSON.parse(
    fs.readFileSync(
      path.join(root, ".claude-plugin/marketplace.json"),
      "utf8",
    ),
  );
  console.log("  ✓ marketplace.json valid");
} catch (e: unknown) {
  error("json", `marketplace.json parse error: ${(e as Error).message}`);
}

heading("3. Skill Listing Budget");
{
  // Measured from skills/*/SKILL.md frontmatter — the text Claude Code actually
  // lists. This check previously read claude-code.json (which Claude Code never
  // reads) against a 15,000/300 limit that does not exist.
  const audit = auditListing(readShippedListing(pluginTree));
  const pct = Math.round((audit.total / audit.budget) * 100);

  if (audit.overBudget) {
    error(
      "budget",
      `Listing ${audit.total} chars exceeds the ${audit.budget}-char budget ` +
        `(${pct}%) — Claude Code drops descriptions least-invoked-first`,
    );
  } else if (audit.overPolicy) {
    warn(
      "budget",
      `Listing ${audit.total} chars exceeds Axiom's self-imposed share of the ` +
        `shared listing budget — other plugins compete for the same ${audit.budget}`,
    );
  } else {
    console.log(
      `  ✓ Listing ${audit.total}/${audit.budget} chars (${pct}%, ` +
        `${audit.budget - audit.total} headroom)`,
    );
  }

  for (const entry of audit.oversize) {
    error(
      "budget",
      `${entry.name} description is ${entry.description.length} chars — ` +
        `Claude Code truncates each entry at ${MAX_ENTRY_CHARS}`,
    );
  }
}

heading("3b. Always-On Footprint");
{
  // Everything Axiom injects before the user speaks, per harness. The skill
  // listing checked above is only ~10% of it on Claude Code; agent descriptions
  // dominate. Harnesses running small-context non-Anthropic models pay this
  // total, and Claude Code's listing budget does not govern them.
  const footprints = measureFootprints(root, pluginTree);
  // A harness whose sources are missing measures 0 chars and would pass every ceiling.
  for (const f of footprints) requireExamined("footprint", `${f.harness} always-on characters`, f.total);
  for (const f of footprints) {
    const ceiling = FOOTPRINT_CEILINGS[f.harness];
    const tokens = Math.round(f.total / CHARS_PER_TOKEN).toLocaleString();
    if (ceiling === undefined) {
      warn("footprint", `${f.harness} has no tracked ceiling (${f.total} chars)`);
    } else if (f.total > ceiling) {
      error(
        "footprint",
        `${f.harness} always-on footprint ${f.total} chars exceeds ceiling ` +
          `${ceiling} — reduce the footprint; do not raise the ceiling ` +
          `(scripts/always-on-footprint.ts)`,
      );
    } else {
      console.log(`  ✓ ${f.harness}: ${f.total}/${ceiling} chars (~${tokens} tokens)`);
    }
  }
}

heading("3c. Release Surface Sync");
{
  // The plugin ships the moment a tag is pushed (the marketplace is just `main`);
  // npm needs a manual publish. A skipped Step 4 of /xpublish therefore leaves
  // plugin users ahead of MCP users with nothing detecting it — which is exactly
  // what happened to 27.0.0-beta.48. Checked here so the gap surfaces on the NEXT
  // release attempt instead of never.
  if (process.argv.slice(2).includes("--static")) {
    console.log("  ⊘ Skipped (--static: needs the npm registry)");
  } else {
    try {
      const pushedTags = execSync("git ls-remote --tags origin", { encoding: "utf8" })
        .split("\n")
        .map((l) => l.split("refs/tags/")[1])
        .filter((t): t is string => Boolean(t) && !t.endsWith("^{}"));
      const published = await fetchPublishedVersions();
      const canonical = claudeCode?.version ?? "";
      const { unresolved, superseded } = classifyReleaseSync({
        canonical,
        pushedTags,
        publishedToNpm: published,
      });
      if (unresolved.length) {
        error(
          "release-sync",
          `${unresolved.join(", ")} shipped to plugin users but is missing from ` +
            `npm ${NPM_PACKAGE}, and no pending release closes the gap — publish ` +
            `with \`cd axiom-mcp && fnox exec -- npm publish --tag latest\``,
        );
      }
      if (superseded.length) {
        console.log(
          `  ℹ ${superseded.join(", ")} never reached npm; publishing ${canonical} ` +
            `supersedes it (npm users go straight to ${canonical})`,
        );
      }
      if (!unresolved.length && !superseded.length) {
        console.log(`  ✓ Plugin and npm surfaces agree through ${canonical}`);
      }
    } catch (e: unknown) {
      // Never fail the build on a network problem — the check is about release
      // hygiene, not connectivity.
      warn("release-sync", `Could not verify npm sync: ${(e as Error).message}`);
    }
  }
}

heading("4. Manifest ↔ Filesystem Sync");
if (claudeCode) {
  const skillsDir = path.join(pluginDir, "skills");
  let missingManifestSkills = 0;
  for (const skill of claudeCode.skills || []) {
    const skillPath = path.join(skillsDir, skill.name, "SKILL.md");
    if (!fs.existsSync(skillPath)) {
      error(
        "manifest-sync",
        `Manifest skill "${skill.name}" has no SKILL.md at ${skill.name}/SKILL.md`,
      );
      missingManifestSkills++;
    }
  }
  if (requireExamined("manifest-sync", "manifest skills", (claudeCode.skills ?? []).length) && missingManifestSkills === 0)
    console.log(
      `  ✓ ${(claudeCode.skills ?? []).length} manifest skills checked against filesystem`,
    );

  let missingManifestCommands = 0;
  for (const cmdPath of claudeCode.commands || []) {
    const resolved = path.join(pluginDir, cmdPath);
    if (!fs.existsSync(resolved)) {
      error(
        "manifest-sync",
        `Manifest command path "${cmdPath}" does not exist`,
      );
      missingManifestCommands++;
    }
  }
  // Both directions: a command file on disk but absent from commands[] passed the
  // existence loop above, and the Cursor build silently dropped it (Axiom-k05u).
  const committedCommands: string[] = claudeCode.commands ?? [];
  const expectedCommands = manifestCommandsFromDisk(pluginTree, committedCommands);
  const commandsInSync = JSON.stringify(committedCommands) === JSON.stringify(expectedCommands);
  if (!commandsInSync) {
    const unlisted = expectedCommands.filter((c) => !committedCommands.includes(c));
    error(
      "manifest-sync",
      `claude-code.json commands[] doesn't match commands/*.md` +
        (unlisted.length ? ` (unlisted: ${unlisted.join(", ")})` : "") +
        `; run node scripts/build-manifest.js`,
    );
  }
  if (requireExamined("manifest-sync", "manifest commands", committedCommands.length) && commandsInSync && missingManifestCommands === 0)
    console.log(
      `  ✓ ${(claudeCode.commands ?? []).length} manifest commands checked against filesystem, both directions`,
    );

  // Existence is not parity. `skills[]` is generated from each SKILL.md's
  // frontmatter by set-version.js, and before this check the only thing that
  // compared the two texts was scripts/skill-listing.test.ts — reachable via
  // `npm run test:unit` (what CI runs) but not via `npm test` (what a
  // maintainer runs). A corrected router description therefore sat stale in the
  // manifest, and in the /axiom:ask generated from it, through a green local
  // gate and four red CI runs. Compare the text here too, so the cheap local
  // command catches what CI catches.
  const committedSkills: { name: string; description: string }[] =
    claudeCode.skills ?? [];
  const generated = manifestSkillsFromDisk(
    pluginTree,
    committedSkills.map((s) => s.name),
  );
  const expectedDescriptions: Record<string, string> = Object.fromEntries(
    generated.map((e) => [e.name, e.description]),
  );
  const drifted = committedSkills.filter(
    (skill) =>
      expectedDescriptions[skill.name] !== undefined &&
      expectedDescriptions[skill.name] !== skill.description,
  );

  // Both directions. Iterating only the committed array is blind to a skill that
  // is on disk but missing from the manifest — adding a suite and forgetting to
  // regenerate, the same mistake pointing the other way — and to an entry whose
  // skill is gone or manifest-excluded. The unit suite's deepEqual catches those;
  // this is the cheap command, so it has to as well.
  const committedNames = new Set(committedSkills.map((s) => s.name));
  const absent = generated.filter((e) => !committedNames.has(e.name)).map((e) => e.name);
  const extra = committedSkills
    .map((s) => s.name)
    .filter((name) => expectedDescriptions[name] === undefined);
  // A duplicated entry defeats all three comparisons above — a Set and a
  // name→description map both collapse it, and the text comparison sees nothing
  // wrong. The unit suite's deepEqual catches it by length; so must this.
  const duplicated = committedNames.size !== committedSkills.length;

  if (drifted.length > 0 || absent.length > 0 || extra.length > 0 || duplicated) {
    const detail = [
      drifted.length > 0
        ? `${drifted.length} description(s) drifted from SKILL.md frontmatter, starting with "${drifted[0].name}"`
        : "",
      absent.length > 0
        ? `${absent.length} skill(s) on disk are missing from the manifest, starting with "${absent[0]}"`
        : "",
      extra.length > 0
        ? `${extra.length} manifest entr(ies) have no generated counterpart — absent from disk, or excluded by MANIFEST_EXCLUDED_SKILLS — starting with "${extra[0]}"`
        : "",
      duplicated
        ? `the manifest has ${committedSkills.length} entries for ${committedNames.size} distinct skills (a duplicate name)`
        : "",
    ]
      .filter(Boolean)
      .join("; ");
    error("manifest-drift", `${detail} — regenerate with \`npm run build:manifest\``);
  } else if (requireExamined("manifest-drift", "manifest skills", committedSkills.length)) {
    console.log(
      `  ✓ ${committedSkills.length} manifest descriptions match SKILL.md frontmatter`,
    );
  }

  // /axiom:ask is generated from the manifest and the agent files. A hand edit, or
  // an agent description changed without regenerating, otherwise ships until the
  // next version bump rewrites it (Axiom-lsi0, Axiom-9uyr).
  // The plugin README's router and command tables are generated the same way. A category
  // problem would make both sides agree while a router silently leaves /axiom:ask, so the
  // category map is checked against the manifest first.
  for (const msg of validateSkillCategories(committedSkills.map((s) => s.name))) {
    error("manifest-drift", `scripts/manifest.ts: ${msg}`);
  }
  const regenerate = "regenerate with `npm run build:manifest`; a hand edit is overwritten, so edit the frontmatter, scripts/templates/ask.md.template or SKILL_CATEGORIES in scripts/manifest.ts instead";
  const normalize = (text: string) => text.replace(/\r\n/g, "\n");
  const firstDifference = (actual: string, expected: string) => {
    const a = actual.split("\n");
    const e = expected.split("\n");
    const i = a.findIndex((line, n) => line !== e[n]);
    const at = i < 0 ? Math.min(a.length, e.length) : i;
    return `line ${at + 1}: on disk ${JSON.stringify(a[at] ?? "<end>")}, generated ${JSON.stringify(e[at] ?? "<end>")}`;
  };
  const generatedPairs: [label: string, file: string, generate: (committed: string) => string][] = [
    ["commands/ask.md", "commands/ask.md", () => generateAskMd(claudeCode, pluginTree)],
    ["README.md router and command tables", "README.md", (committed) => renderPluginReadmeTables(committed, pluginTree)],
  ];
  for (const [label, file, generate] of generatedPairs) {
    const filePath = path.join(pluginDir, file);
    const committed = normalize(fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "");
    let generated: string;
    try {
      generated = normalize(generate(committed));
    } catch (e) {
      error("manifest-drift", `${label} could not be generated: ${(e as Error).message}`);
      continue;
    }
    if (committed === generated) {
      console.log(`  ✓ ${label}: generated text is current`);
    } else {
      error("manifest-drift", `${label}: the file on disk differs from the generator at ${firstDifference(committed, generated)} — ${regenerate}`);
    }
  }
}

heading("5. Skill Integrity");
// The ✓ below means this section found nothing wrong, not just that it ran.
const errorsBeforeSection5 = totalErrors;

const allSkillNames = new Set<string>();
// Child sub-skill basename → path(s) it appears at, generated auditor copies
// included, since every one installs under its basename. Multi-value entries are
// collisions (§5).
const childOccurrences = new Map<string, string[]>();
// Hand-written sub-skill basenames only: the /skill resolver's targets (§10).
// Generated auditor copies reach Codex, Cursor and MCP under other names or not at all.
const subSkillNames = new Set<string>();
let skillFilesChecked = 0;
let subSkillFilesChecked = 0; // skills/*.md files only (excludes routers); for MCP bundle fidelity

for (const suite of pluginTree.suites) {
  const name = suite.name;
  skillFilesChecked++;
  // Generated auditor copies are agents (counted in the agent total), so the tree keeps
  // them apart and the advertised skill count reflects capability, not duplication.
  // They still install under their own names, so the collision guard includes them.
  subSkillFilesChecked += suite.subSkills.length;
  for (const sub of suite.subSkills) subSkillNames.add(sub.name);
  for (const sub of allSubSkills(suite)) {
    const rel = path.relative(pluginDir, sub.path);
    const seen = childOccurrences.get(sub.name);
    if (seen) seen.push(rel);
    else childOccurrences.set(sub.name, [rel]);
  }

  const content = fs.readFileSync(suite.skillFile, "utf8");

  if (content.trim().length < 50) {
    error(
      "skill-integrity",
      `${name}/SKILL.md is effectively empty (${content.trim().length} chars)`,
    );
  }

  const fm = parseFrontmatter(content);
  if (!fm) {
    error("skill-integrity", `${name}/SKILL.md has no YAML frontmatter`);
  } else {
    if (!fm.name)
      error(
        "skill-integrity",
        `${name}/SKILL.md missing required frontmatter field: name`,
      );
    if (!fm.description)
      error(
        "skill-integrity",
        `${name}/SKILL.md missing required frontmatter field: description`,
      );
    if (!fm.license)
      warn("skill-integrity", `${name}/SKILL.md missing license field`);

    // A frontmatter name that differs from the folder is a plugin-tree problem (check 9).
  }

  allSkillNames.add(name);   // folder names, so they cannot repeat
}
if (requireExamined("skill-integrity", "SKILL.md files", skillFilesChecked, trackedCount(/^\.claude-plugin\/plugins\/axiom\/skills\/.+\/SKILL\.md$/)) && totalErrors === errorsBeforeSection5)
  console.log(
    `  ✓ ${skillFilesChecked} skill files checked (frontmatter, duplicates, emptiness)`,
  );

// Guard the flat namespace skills install into (allSkillNames ∪ childOccurrences):
// a child basename in two suites, or one equal to a top-level skill name, leaves
// two files under one name, so a reference to it is ambiguous. Zero today; warn
// (not error) so a future collision surfaces for a human without blocking
// unrelated work (axiom-n7c4).
const skillNameCollisions = findSkillNameCollisions({
  topLevelNames: allSkillNames,
  childOccurrences,
});
for (const c of skillNameCollisions) {
  if (c.kind === "duplicate-child") {
    warn(
      "skill-namespace",
      `Child sub-skill basename "${c.name}" appears in ${c.locations.length} suites (${c.locations.join(", ")}) — both install as ${c.name}, so a reference to it is ambiguous`,
    );
  } else {
    warn(
      "skill-namespace",
      `Child sub-skill "${c.name}" (${c.locations.join(", ")}) collides with the top-level skill "${c.name}" — both install as ${c.name}, so a reference to it is ambiguous`,
    );
  }
}
if (requireExamined("skill-namespace", "child sub-skill basenames", childOccurrences.size) && skillNameCollisions.length === 0) {
  console.log(
    `  ✓ skill namespace unambiguous (${childOccurrences.size} child basenames, none duplicated or shadowing a top-level skill)`,
  );
}

heading("6. Agent Integrity");
// The ✓ below means this section found nothing wrong, not just that it ran.
const errorsBeforeSection6 = totalErrors;

const agentsDir = path.join(pluginDir, "agents");
let agentFilesChecked = 0;
const allAgentNames = new Set<string>();
// Agents that opt out of the §10 "must be router-referenced" check via an
// `exempt-from-routing: true` frontmatter field — collected here, used there
// (axiom-6jea). Co-locating the exemption with the agent beats a hardcoded set
// that silently drifts as agents are added.
const agentsExemptFromRouting = new Set<string>();
// Every column-0 frontmatter key seen across agents — checked against
// AGENT_FRONTMATTER_KEYS below so the allowlist that drives
// parseAgentDescription's block-scalar terminator can't silently rot (axiom-2jf).
const seenAgentKeys = new Set<string>();

for (const { file, path: agentPath } of pluginTree.agents) {
  agentFilesChecked++;
  const content = fs.readFileSync(agentPath, "utf8");

  const fm = parseFrontmatter(content);
  if (!fm) {
    error("agent-integrity", `${file} has no YAML frontmatter`);
  } else {
    if (!fm.description && !fm.name) {
      error(
        "agent-integrity",
        `${file} missing both name and description in frontmatter`,
      );
    }
  }

  const body = content.replace(/^---[\s\S]*?---\n?/, "").trim();
  if (body.length < 20) {
    error("agent-integrity", `${file} has effectively empty body`);
  }

  const agentName = file.replace(".md", "");
  if (allAgentNames.has(agentName)) {
    error("agent-integrity", `Duplicate agent name: "${agentName}"`);
  }
  allAgentNames.add(agentName);

  // Opt-in is the literal lowercase string `true` — anything else (yes/True/
  // typo) fails safe by leaving the agent subject to the §10 discovery check.
  if (fm?.["exempt-from-routing"] === "true") {
    agentsExemptFromRouting.add(agentName);
  }

  const fmBlock = content.match(/^---\n([\s\S]*?)\n---/);
  if (fmBlock) {
    for (const line of fmBlock[1].split("\n")) {
      const k = line.match(/^([a-zA-Z][\w-]*):/);
      if (k) seenAgentKeys.add(k[1]);
    }
  }
}
if (requireExamined("agent-integrity", "agent files", agentFilesChecked, trackedCount(/^\.claude-plugin\/plugins\/axiom\/agents\/[^/]+\.md$/)) && totalErrors === errorsBeforeSection6)
  console.log(
    `  ✓ ${agentFilesChecked} agent files checked` +
      (agentsExemptFromRouting.size
        ? ` (${agentsExemptFromRouting.size} routing-exempt)`
        : ""),
  );

for (const k of seenAgentKeys) {
  if (!AGENT_FRONTMATTER_KEYS.has(k)) {
    warn(
      "agent-schema",
      `Agent frontmatter key "${k}" is not in AGENT_FRONTMATTER_KEYS (scripts/audit-parity.ts) — add it so parseAgentDescription terminates a description block at it instead of swallowing its value`,
    );
  }
}

// A missing agents/ records the shortfall too, as section 7 does for commands.
if (!fs.existsSync(agentsDir)) requireExamined("agent-integrity", "agent files", 0, trackedCount(/^\.claude-plugin\/plugins\/axiom\/agents\/[^/]+\.md$/));

heading("7. Command Integrity");
// The ✓ below means this section found nothing wrong, not just that it ran.
const errorsBeforeSection7 = totalErrors;

const commandsDir = path.join(pluginDir, "commands");
let commandFilesChecked = 0;

for (const { file, path: commandPath } of pluginTree.commands) {
  commandFilesChecked++;
  const content = fs.readFileSync(commandPath, "utf8");

  const fm = parseFrontmatter(content);
  if (!fm) {
    error("command-integrity", `${file} has no YAML frontmatter`);
  } else {
    if (!fm.description) {
      warn("command-integrity", `${file} missing description in frontmatter`);
    }
  }
}
if (requireExamined("command-integrity", "command files", commandFilesChecked, trackedCount(/^\.claude-plugin\/plugins\/axiom\/commands\/[^/]+\.md$/)) && totalErrors === errorsBeforeSection7)
  console.log(`  ✓ ${commandFilesChecked} command files checked`);

heading("8. Version Consistency");

const versions: Record<string, string> = {};

if (claudeCode) versions["claude-code.json"] = claudeCode.version;
try {
  versions[".claude-plugin/plugin.json"] = JSON.parse(
    fs.readFileSync(path.join(pluginDir, ".claude-plugin/plugin.json"), "utf8"),
  ).version;
} catch (e: unknown) {
  error("json", `.claude-plugin/plugin.json unreadable: ${(e as Error).message}`);
}

if (marketplace) {
  const plugin = marketplace.plugins?.find((p) => p.name === "axiom");
  if (plugin) versions["marketplace.json"] = plugin.version;
  else error("version", "axiom plugin not found in marketplace.json, so its version wasn't checked");
}

const metadataPath = path.join(pluginDir, "hooks/metadata.txt");
if (fs.existsSync(metadataPath)) {
  const lines = fs.readFileSync(metadataPath, "utf8").trim().split("\n");
  versions["metadata.txt"] = lines[0];
}

const configPath = path.join(root, "docs/.vitepress/config.ts");
if (fs.existsSync(configPath)) {
  const configContent = fs.readFileSync(configPath, "utf8");
  const vMatch = configContent.match(new RegExp(`• v(${VERSION_CORE})`));
  if (vMatch) versions["config.ts"] = vMatch[1];
  else error("version", "version not found in the docs/.vitepress/config.ts footer (\"• v<version>\"), so it wasn't checked");
} else {
  error("version", "docs/.vitepress/config.ts is missing, so the docs footer version wasn't checked");
}

// Every version-carrying file read by path must be listed here: the generated variant
// manifests and the two package.json files.
//
// Codex was missing until 2026-09-05 and the omission was invisible: gate 12f
// (Codex staleness) then compared skill/agent mtimes against the manifest, and a pure
// version bump touches neither, so the Codex manifest could sit at the PREVIOUS
// version through a fully green Phase 1. Confirmed by reverting it and watching
// the suite pass. Root package.json had the identical hole — it is written by
// set-version.js:448 but was only ever read here for the `pi` manifest block,
// and `pi install` resolves against it.
//
// Adding a version-carrying file? Add it to this list AND to the expected-key
// assertion in scripts/version-parity.test.ts, which fails if they diverge.
const VERSION_CARRYING_FILES: ReadonlyArray<readonly [label: string, relPath: string, rebuild: string]> = [
  ["Cursor plugin manifest", "axiom-cursor/.cursor-plugin/plugin.json", "npm run build:cursor"],
  ["Codex plugin manifest", "axiom-codex/.codex-plugin/plugin.json", "npm run build:codex"],
  ["root package.json", "package.json", "git checkout -- package.json"],
  // The version npm publishes; a missing or malformed file used to be skipped or crash the gate.
  ["axiom-mcp package.json", "axiom-mcp/package.json", "git checkout -- axiom-mcp/package.json"],
];

for (const [label, relPath, rebuild] of VERSION_CARRYING_FILES) {
  const abs = path.join(root, relPath);
  if (!fs.existsSync(abs)) {
    error("version", `${label} not found at ${relPath} — run: ${rebuild}`);
    continue;
  }
  // build-codex.ts rmSync's its output tree and rebuilds in place with no
  // staging, so a half-written manifest is a live failure mode. Report it as a
  // structured error naming the file rather than aborting the gate on a bare
  // SyntaxError: never swallow the error, and say which file and operation failed.
  try {
    const parsed = JSON.parse(fs.readFileSync(abs, "utf8"));
    if (typeof parsed.version === "string") versions[relPath] = parsed.version;
    else error("version", `${label} (${relPath}) has no string version`);
  } catch (e: unknown) {
    error("json", `${label} (${relPath}) unreadable: ${(e as Error).message}`);
  }
}

const versionValues = Object.values(versions);
const allSame = versionValues.every((v) => v === versionValues[0]);

if (allSame && versionValues.length > 0) {
  console.log(
    `  ✓ All ${versionValues.length} files report version ${versionValues[0]}`,
  );
} else {
  error("version", "Version mismatch across files:");
  for (const [file, ver] of Object.entries(versions)) {
    const mark = ver === versionValues[0] ? "  " : "→ ";
    errors.push(`    ${mark}${file}: ${ver}`);
  }
}

// docs/index.md hero name carries only the MAJOR (e.g. "Axiom 27"), tracking the
// OS-cycle major. set-version.js does NOT maintain it, so it silently drifts —
// it rode the entire 3.x line frozen at "Axiom 3". Enforce major-parity here. A
// hero without a numeric suffix (branding intentionally dropped the number) is a
// warning, not an error, so a future rebrand doesn't hard-fail the gate.
const canonicalVersion = versions["claude-code.json"] ?? versionValues[0];
const indexPath = path.join(root, "docs/index.md");
if (canonicalVersion && fs.existsSync(indexPath)) {
  const canonicalMajor = canonicalVersion.split(".")[0];
  const heroMatch = fs
    .readFileSync(indexPath, "utf8")
    .match(/^\s*name:\s*["']?Axiom\s+(\d+)\b/m);
  if (!heroMatch) {
    warn(
      "version",
      `docs/index.md hero name is not in "Axiom <major>" form — skipping major-parity check (intentional rebrand?)`,
    );
  } else if (heroMatch[1] !== canonicalMajor) {
    error(
      "version",
      `docs/index.md hero "Axiom ${heroMatch[1]}" does not match canonical major ${canonicalMajor} (version ${canonicalVersion}) — update the hero name in docs/index.md`,
    );
  } else {
    console.log(
      `  ✓ docs/index.md hero "Axiom ${canonicalMajor}" matches canonical major`,
    );
  }
}

// Rendered once for check 9 and check 12e-bis (Axiom-792k).
let skillMapCards: ReturnType<typeof renderSkillMap> | undefined;
let skillMapTotals: ReturnType<typeof skillTotals> | undefined;
let skillMapError: string | undefined;
// Counted only on a tree with no layout problems: counts from a partial tree would add
// misleading drift errors to the problems check 9 already reports.
if (pluginTree.problems.length === 0) {
  try {
    skillMapCards = renderSkillMap(pluginTree);
    skillMapTotals = skillTotals(skillMapCards);
  } catch (e) {
    skillMapError = (e as Error).message;
  }
}

heading("9. Metadata Accuracy");

// Layout problems from the shared plugin-tree scan, reported here once for every check.
// The reader's completeness is checked against git in scripts/plugin-tree.test.ts.
for (const problem of pluginTree.problems) {
  error("plugin-layout", `${problem} — every tool reads the plugin through axiom-mcp/src/loader/plugin-tree.ts`);
}
if (pluginTree.problems.length === 0) console.log("  ✓ plugin layout: every skill, agent and command is where the shared reader expects it");
else warn("metadata", "metadata.txt, stats.json and the Skill Map counts were not checked: fix the plugin layout problems first");

// The count set-version.js writes, from scripts/skill-map.ts (Axiom-792k). metadata.txt and
// every stats.json skill field must equal it. Reported whether or not metadata.txt exists,
// since 12e-bis relies on this check for render errors.
if (skillMapError) {
  error("metadata", `cannot count skills: ${skillMapError}`);
} else if (skillMapTotals) {
  const statsFile = path.join(root, "docs/.vitepress/theme/stats.json");
  const stats = fs.existsSync(statsFile) ? JSON.parse(fs.readFileSync(statsFile, "utf8")) : {};
  const statsDrift = ([
    ["disciplineSkills", skillMapTotals.discipline],
    ["referenceSkills", skillMapTotals.reference],
    ["diagnosticSkills", skillMapTotals.diagnostic],
    ["routers", skillMapTotals.routers],
  ] as const).filter(([key, value]) => stats[key] !== value);
  for (const [key, value] of statsDrift) {
    error("metadata", `stats.json ${key} is ${stats[key]}, the plugin has ${value} — run \`node scripts/set-version.js <current-version>\``);
  }
  if (statsDrift.length === 0) console.log("  ✓ stats.json skill and router counts match the plugin");
}

if (pluginTree.problems.length > 0) {
  // Counted from a partial tree, every metadata line would also read as drift; the layout
  // problems above say what to fix, and the warning that the counts were skipped is above.
} else if (fs.existsSync(metadataPath)) {
  const lines = fs.readFileSync(metadataPath, "utf8").trim().split("\n");
  const metaSkills = parseInt(lines[1], 10);
  const metaAgents = parseInt(lines[2], 10);
  const metaCommands = parseInt(lines[3], 10);

  if (skillMapTotals) {
    if (metaSkills !== skillMapTotals.skills) {
      error("metadata", `metadata.txt says ${metaSkills} skills, the plugin has ${skillMapTotals.skills} — run \`node scripts/set-version.js <current-version>\``);
    } else {
      console.log(`  ✓ Skill count matches: ${metaSkills}`);
    }
  }

  if (metaAgents !== agentFilesChecked) {
    error(
      "metadata",
      `metadata.txt says ${metaAgents} agents, filesystem has ${agentFilesChecked}`,
    );
  } else {
    console.log(`  ✓ Agent count matches: ${metaAgents}`);
  }

  if (metaCommands !== commandFilesChecked) {
    error(
      "metadata",
      `metadata.txt says ${metaCommands} commands, filesystem has ${commandFilesChecked}`,
    );
  } else {
    console.log(`  ✓ Command count matches: ${metaCommands}`);
  }
} else {
  error("metadata", "hooks/metadata.txt is missing, so the skill, agent and command counts weren't checked");
}

heading("10. Skill Invocation Cross-References");

const routerSkillNames = (claudeCode?.skills || []).map((s) => s.name);

// A `/skill <name>` invocation must resolve to a real skill — a top-level
// router (allSkillNames) OR a hand-written child sub-skill (subSkillNames).
// Scanning ALL skill bodies (routers + children), agents, and commands — not
// just routers — and accepting both `/skill axiom-X` and `/skill axiom:X`
// forms. The original ios-ml dead end (`/skill coreml` in a sub-skill, no
// axiom- prefix) slipped through the old routers-only `/skill axiom-X` scan
// (axiom-39fb). Resolution logic lives in scripts/skill-invocations.ts.
const validSkillTargets = new Set<string>([
  ...allSkillNames,
  ...subSkillNames,
]);
let crossRefChecked = 0;
let brokenRefs = 0;

for (const full of contentFiles(pluginTree)) {
  const invocations = checkSkillInvocations(fs.readFileSync(full, "utf8"), validSkillTargets);
  for (const inv of invocations) {
    crossRefChecked++;
    if (!inv.resolved) {
      error(
        "cross-ref",
        `${path.relative(pluginDir, full)}:${inv.line} invokes "/skill ${inv.raw}" but "${inv.name}" is not a known skill (router or child)`,
      );
      brokenRefs++;
    }
  }
}

if (requireExamined("skill-invocations", "/skill invocations", crossRefChecked) && brokenRefs === 0) {
  console.log(
    `  ✓ ${crossRefChecked} /skill invocations validated across skills, agents, and commands`,
  );
}

// Reverse check: every agent should be referenced by at least one router,
// except those that declared `exempt-from-routing: true` (collected in §6).
const allRouterContent = routerSkillNames
  .map((name) => {
    const p = path.join(pluginDir, "skills", name, "SKILL.md");
    return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
  })
  .join("\n");

let unreachableAgents = 0;
for (const agentName of allAgentNames) {
  if (agentsExemptFromRouting.has(agentName)) continue;
  if (!allRouterContent.includes(agentName)) {
    warn(
      "agent-routing",
      `Agent "${agentName}" is not referenced by any router skill — users can't discover it via natural language`,
    );
    unreachableAgents++;
  }
}

// Every floor is evaluated, so each shortfall is reported, not just the first.
const reachabilityChecked = [
  requireExamined("agent-routing", "router skills", routerSkillNames.length),
  // The tracked-agents floor is section 6's; repeating it would report one shortfall twice.
  requireExamined("agent-routing", "agents", allAgentNames.size),
].every(Boolean);
if (reachabilityChecked && unreachableAgents === 0) {
  console.log(
    `  ✓ ${allAgentNames.size - agentsExemptFromRouting.size} agents reachable via routers (${agentsExemptFromRouting.size} exempt)`,
  );
} else if (unreachableAgents > 0) {
  console.log(
    `  ⚠ ${unreachableAgents} agent(s) not reachable via any router`,
  );
}

heading("10b. Cross-Suite Reference Validation");

// check-cross-refs.js validates documentation cross-references across ALL skill
// files: structured `axiom-<suite> (skills/X.md)` refs, bare sibling
// `skills/X.md` paths, and bare axiom-* tokens. It complements section 10's
// `/skill axiom-X` invocation check (a different ref format — both run), and is
// the thorough sibling/child validator. It exits non-zero only on errors
// (warnings are informational), so a clean tree passes.
try {
  const refOut = execSync("node scripts/check-cross-refs.js", {
    cwd: root,
    stdio: "pipe",
    encoding: "utf8",
  });
  // No fallback text: a summary that isn't in the output would report a pass
  // nobody measured.
  const summary = refOut
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.startsWith("✓"));
  if (summary) console.log(`  ✓ ${summary.replace(/^✓\s*/, "")}`);
  else error("cross-refs", `check-cross-refs.js exited 0 without its ✓ summary line:\n${refOut.trim()}`);
} catch (e: unknown) {
  const err = e as Error & { status?: number; stderr?: string; stdout?: string };
  const detail = (
    err.stdout ||
    err.stderr ||
    err.message ||
    `exit code ${err.status}`
  ).trim();
  error(
    "cross-refs",
    `check-cross-refs.js failed (broken references, or it couldn't vouch for its scan):\n${detail}`,
  );
}

heading("11. Hook Scripts");

try {
  execSync("command -v shellcheck", { stdio: "pipe" });
  try {
    execSync(`shellcheck ${path.join(pluginDir, "hooks")}/*.sh`, {
      stdio: "pipe",
      cwd: root,
    });
    console.log("  ✓ Shell scripts pass shellcheck");
  } catch (e: unknown) {
    const err = e as { stdout?: Buffer; stderr?: Buffer };
    error(
      "hooks",
      `shellcheck failures:\n${err.stdout?.toString() || err.stderr?.toString()}`,
    );
  }
} catch {
  warn(
    "hooks",
    "shellcheck not installed (brew install shellcheck) — skipping hook lint",
  );
}

// Validate Python hook scripts (syntax + functional)
const pyHooks = fs
  .readdirSync(path.join(pluginDir, "hooks"))
  .filter((f: string) => f.endsWith(".py"));

for (const pyFile of pyHooks) {
  const pyPath = path.join(pluginDir, "hooks", pyFile);
  try {
    execSync(`python3 -m py_compile "${pyPath}"`, { stdio: "pipe", cwd: root });
    console.log(`  ✓ ${pyFile} passes syntax check`);
  } catch (e: unknown) {
    const err = e as { stdout?: Buffer; stderr?: Buffer };
    error(
      "hooks",
      `${pyFile} syntax error:\n${err.stdout?.toString() || err.stderr?.toString()}`,
    );
  }
}

// Execute hook test suites (hooks/*_test.py). py_compile above only checks
// syntax — this actually runs the unittest suites so routing/heredoc/manifest
// regressions gate CI. The runner is shared with `npm run test:hooks` so CI
// and a maintainer's machine execute the same suites. Offline-only; safe
// under --static.
const hookSuites = runHookSuites(pluginDir);
if (hookSuites.runs.length === 0 && hookSuites.failures.length === 0) {
  warn("hooks", "no hooks/*_test.py suites found — expected routing/heredoc coverage");
} else {
  for (const run of hookSuites.runs) console.log(`  ✓ ${run.file} (${run.ran})`);
  for (const failure of hookSuites.failures) error("hooks", failure.message);
}

// Functional validation: run session-start.sh and validate JSON output
const sessionStartSh = path.join(pluginDir, "hooks/session-start.sh");
if (fs.existsSync(sessionStartSh)) {
  try {
    const hookOutput = execSync(`bash "${sessionStartSh}"`, {
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 10000,
      cwd: root,
      env: { ...process.env, AXIOM_SESSION_CONTEXT: "always" },
    }).toString();
    const parsed = JSON.parse(hookOutput);
    const ctx = parsed?.hookSpecificOutput?.additionalContext;
    if (!ctx || typeof ctx !== "string") {
      error("hooks", "session-start.sh output missing hookSpecificOutput.additionalContext");
    } else if (!ctx.includes("EXTREMELY_IMPORTANT")) {
      error("hooks", "session-start.sh output missing EXTREMELY_IMPORTANT wrapper");
    } else {
      // Gate (GH #45): AXIOM_SESSION_CONTEXT=never must suppress injection.
      const skipOut = execSync(`bash "${sessionStartSh}"`, {
        stdio: ["pipe", "pipe", "pipe"],
        timeout: 10000,
        cwd: root,
        env: { ...process.env, AXIOM_SESSION_CONTEXT: "never" },
      }).toString();
      const skipCtx = JSON.parse(skipOut.trim() || "{}")?.hookSpecificOutput?.additionalContext;
      if (skipCtx) {
        error("hooks", "session-start.sh injected context despite AXIOM_SESSION_CONTEXT=never");
      } else {
        console.log("  ✓ session-start.sh injects (always) and skips (never) as gated");
      }
    }
  } catch (e: unknown) {
    const err = e as { message?: string; stdout?: Buffer; stderr?: Buffer };
    if (isExecSyncTimeout(e)) {
      error("hooks", "session-start.sh timed out (possible heredoc deadlock)");
    } else {
      error(
        "hooks",
        `session-start.sh functional test failed:\n${err.message || err.stdout?.toString() || err.stderr?.toString()}`,
      );
    }
  }
}

heading("11b. Routing Accuracy");

// The user-prompt-submit hook is unit-tested above, but unit tests cover one
// keyword at a time. test-routing.ts replays real-world prompts (the messy,
// multi-keyword kind users actually send) against the hook and asserts the
// correct *combination* of routers fires. Catches regressions where adding a
// pattern shifts the matches[:3] cap and silently drops a needed router.
try {
  execSync("node scripts/test-routing.ts", {
    cwd: root,
    stdio: "pipe",
    timeout: 60000,
  });
  console.log("  ✓ Routing-accuracy harness passes");
} catch (e: unknown) {
  const out = execSyncFailureOutput(e, 60000);
  // Surface the per-scenario failure detail so the operator can fix without re-running.
  const lines = out.split("\n");
  const detailStart = lines.findIndex((l: string) => l.includes("Failures detail:"));
  const summary = detailStart >= 0
    ? lines.slice(detailStart).join("\n")
    : out.slice(-1500);
  error("routing", `Routing harness FAILED:\n${summary}`);
}

heading("12a. Stale Skill Name References");

// Scan all skill content for ios-* references (v2.x names that should be axiom-*)
const staleIosPattern = /\bios-(build|ui|data|concurrency|performance|networking|integration|accessibility|ai|vision|testing|games|graphics|ml)\b/g;
let staleRefCount = 0;
let staleScanFiles = 0;

// Skills and agents, from the shared scan (commands are not scanned, as before).
const staleScanTargets = [
  ...pluginTree.suites.flatMap((suite) => [suite.skillFile, ...allSubSkills(suite).map((sub) => sub.path)]),
  ...pluginTree.agents.map((agent) => agent.path),
];
for (const full of staleScanTargets) {
  staleScanFiles++;
  const content = fs.readFileSync(full, "utf8");
  const relPath = path.relative(pluginDir, full);

  // Skip file path contexts (e.g. skills/ios-ml.md is a valid path)
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Find ios-* patterns not preceded by / (file path) or . (extension)
    const lineMatches = line.matchAll(staleIosPattern);
    for (const m of lineMatches) {
      // Skip if this is a file path reference (e.g., skills/ios-ml.md)
      const charBefore = m.index! > 0 ? line[m.index! - 1] : " ";
      if (charBefore === "/") continue;
      error("stale-refs", `"${m[0]}" in ${relPath}:${i + 1} — use axiom-* name instead`);
      staleRefCount++;
    }
  }
}

if (
  requireExamined("stale-refs", "skill and agent files", staleScanFiles, trackedCount(/^\.claude-plugin\/plugins\/axiom\/(skills|agents)\/.+\.md$/)) &&
  staleRefCount === 0
) {
  console.log(`  ✓ No stale ios-* references found in ${staleScanFiles} skill/agent files`);
}

// ── 12b. MCP Bundle Staleness ──

heading("12b. MCP Bundle Staleness");

// Shared content-confirmation state for the hybrid staleness checks (12b/12t):
// one git call, reused. mtime is a fast pre-filter, but git checkout/stash/
// rebase rewrite files identically with fresh mtimes — so a source that's
// "newer" than the artifact is only really stale if git also sees it changed.
const gitStatus = gitDirtySet(root);

const bundlePath = path.join(root, "axiom-mcp/dist/bundle.json");
if (fs.existsSync(bundlePath)) {
  const bundleMtime = fs.statSync(bundlePath).mtimeMs;

  // Collect source files whose mtime is newer than the built bundle.
  const newerFiles = contentFiles(pluginTree)
    .filter((full) => fs.statSync(full).mtimeMs > bundleMtime)
    .map((full) => path.relative(root, full));

  // skill-annotations.json also feeds the bundle.
  const annotationsPath = path.join(root, "axiom-mcp/skill-annotations.json");
  if (
    fs.existsSync(annotationsPath) &&
    fs.statSync(annotationsPath).mtimeMs > bundleMtime
  ) {
    newerFiles.push(path.relative(root, annotationsPath));
  }

  const dirtyFiles = newerFiles.filter((f) => gitStatus.dirty.has(f));
  const verdict = resolveStaleness({
    newerFiles,
    dirtyFiles,
    gitAvailable: gitStatus.gitAvailable,
  });
  if (verdict.stale) {
    error(
      "bundle-staleness",
      `MCP bundle is stale — ${verdict.reason}. Run: cd axiom-mcp && pnpm run build:bundle`,
    );
  } else {
    console.log(
      `  ✓ MCP bundle is up-to-date with source files${newerFiles.length ? ` (${verdict.reason})` : ""}`,
    );
  }
} else {
  warn("bundle-staleness", "MCP bundle not found at axiom-mcp/dist/bundle.json — build with: cd axiom-mcp && pnpm run build:bundle");
}

// ── 12c. Internal Planning Docs ──

heading("12c. Internal Planning Docs");

// Hard fail if internal planning content leaks into the published docs tree.
// These paths are gitignored AND VitePress-excluded (srcExclude in
// docs/.vitepress/config.ts), but that guardrail only triggers on the next
// commit — this check fails fast on any already-tracked file.
const internalPlanningDirs = [
  "docs/superpowers",
  "docs/plans",
  "docs/specs",
];

let planningLeaks = 0;
for (const rel of internalPlanningDirs) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) continue;
  const walk = (d: string) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const sub = path.join(d, entry.name);
      if (entry.isDirectory()) walk(sub);
      else if (entry.name.endsWith(".md")) {
        error(
          "internal-planning",
          `Internal planning doc leaked into published tree: ${path.relative(root, sub)} — move out of docs/ (see .gitignore for allowed paths)`,
        );
        planningLeaks++;
      }
    }
  };
  walk(full);
}

if (planningLeaks === 0) {
  console.log("  ✓ No internal planning docs under docs/superpowers, docs/plans, or docs/specs");
}

// ── 12d. /axiom:audit Source-of-Truth Parity ──
//
// /axiom:audit's list of audit areas lives in four places that must agree:
//   A — frontmatter `argument:` line in commands/audit.md (CLI dispatch)
//   B — body `## Available Audits` table column 1 (agent dispatch)
//   C — docs/commands/utility/audit.md "Available Audit Areas" code spans
//   D — docs/.vitepress/config.ts commands sidebar audit-* links
//
// Plus E — every agent name in B's column 2 must resolve to a real file
// under .claude-plugin/plugins/axiom/agents/<agent>.md.
//
// axiom-77g shipped a broken docs page because A↔C drifted silently.
// axiom-uk3 generalised to A↔B and dispatch-to-deleted-agent. Then we
// caught a sidebar count mismatch (5 in sidebar vs 8 in main page UI &
// Design) that the original 3-way check missed; D covers it.
//
// Parsing/validation logic lives in scripts/audit-parity.ts (pure
// functions, imported at the top of this file). Tests in
// scripts/audit-parity.test.ts run on every predeploy via `node --test`.

heading("12d. /axiom:audit Source-of-Truth Parity");

const auditCmdPath = path.join(pluginDir, "commands/audit.md");
const auditDocPath = path.join(root, "docs/commands/utility/audit.md");
const sidebarConfigPath = path.join(root, "docs/.vitepress/config.ts");

if (!fs.existsSync(auditCmdPath)) {
  error("audit-parity", `${auditCmdPath} not found`);
} else if (!fs.existsSync(auditDocPath)) {
  error("audit-parity", `${auditDocPath} not found`);
} else if (!fs.existsSync(sidebarConfigPath)) {
  error("audit-parity", `${sidebarConfigPath} not found`);
} else {
  const cmdContent = fs.readFileSync(auditCmdPath, "utf8");
  const docContent = fs.readFileSync(auditDocPath, "utf8");
  const cfgContent = fs.readFileSync(sidebarConfigPath, "utf8");

  // frontmatter is still parsed (not derived from the registry) so the
  // advertised-area check below validates against what the file actually
  // ships, not against what it was supposed to ship.
  const frontmatter = parseFrontmatterAreas(cmdContent);
  const bodyRows = parseBodyTable(cmdContent);

  // The frontmatter list, the body table, and the docs page are now
  // GENERATED from scripts/audit-areas.json, so they cannot disagree with
  // each other by construction — the old A↔B↔C set-parity and grouped-parity
  // checks are replaced by a single staleness check against the registry.
  // Same "generate, then diff against committed" pattern as the inlined
  // auditors (12d-bis) and the Codex variant (12f).
  const registryPath = path.join(root, "scripts/audit-areas.json");
  let auditRegistry: AuditRegistry | undefined;
  const parityErrors: string[] = [];
  try {
    auditRegistry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
  } catch (e: unknown) {
    parityErrors.push(`scripts/audit-areas.json unreadable: ${(e as Error).message}`);
  }

  if (auditRegistry) {
    for (const msg of validateRegistry(auditRegistry)) {
      parityErrors.push(`audit-areas.json: ${msg}`);
    }

    const contentByFile: Record<string, string> = { [AUDIT_COMMAND_FILE]: cmdContent, [AUDIT_DOCS_FILE]: docContent };
    for (const { file: relFile, marker, style, content: rendered } of generatedRegions(auditRegistry)) {
      const file = path.join(root, relFile);
      const content = contentByFile[relFile] ?? fs.readFileSync(file, "utf8");
      const spliced = spliceRegion(content, marker, rendered, style);
      const rel = path.relative(root, file);
      if (spliced === null) {
        parityErrors.push(`${rel}: ${marker} markers missing or malformed`);
      } else if (spliced !== content) {
        parityErrors.push(
          `${rel} region ${marker} is stale relative to scripts/audit-areas.json — run \`npm run build:audit-areas\``,
        );
      }
    }
  }
  if (auditRegistry) {
    const healthCheckPath = path.join(pluginDir, "agents/health-check.md");
    for (const msg of validateHealthCheckCoverage(auditRegistry, fs.readFileSync(healthCheckPath, "utf8"))) {
      parityErrors.push(`agents/health-check.md: ${msg}`);
    }
    for (const msg of validateSuggestionCoverage(auditRegistry, cmdContent)) {
      parityErrors.push(`commands/audit.md: ${msg}`);
    }
  }
  for (const msg of parityErrors) error("audit-parity", msg);

  // The sidebar is NOT generated — each of its groups interleaves audit
  // entries with unrelated commands, so the audit rows are not a
  // spliceable region. It stays hand-maintained and is checked against
  // the registry directly, which is what the old docs↔sidebar grouped
  // parity was approximating.
  const sidebarGroups = parseSidebarGroups(cfgContent);
  const groupedErrors = auditRegistry
    ? validateSidebarAgainstRegistry(auditRegistry, sidebarGroups)
    : [];
  for (const msg of groupedErrors) error("audit-parity", `(sidebar) ${msg}`);

  // E: agent file existence — needs filesystem access so it stays here.
  // Read agent file contents into a map so the description-parity check
  // (axiom-pop Gap 2) can reuse them without re-reading the disk.
  const agentsDirParity = path.join(pluginDir, "agents");
  const agentFileContents: Record<string, string> = {};
  let missingAgents = 0;
  for (const { area, agent } of bodyRows) {
    if (!agent) continue;
    const agentFile = path.join(agentsDirParity, `${agent}.md`);
    if (!fs.existsSync(agentFile)) {
      error(
        "audit-parity",
        `'${area}' dispatches to '${agent}' but agents/${agent}.md does not exist`,
      );
      missingAgents++;
    } else {
      agentFileContents[agent] = fs.readFileSync(agentFile, "utf8");
    }
  }

  // axiom-pop Gap 1: inline audit-area references in audit.md sections
  // beyond the canonical body table. Step 12d's main parity check covers
  // the body table and frontmatter; this catches drift in the prose
  // sections (Direct Dispatch examples, Priority Order bullets, Batch
  // Recommendations, Project Analysis triggers). A rename like
  // `core-data` → `core-data-v2` that updates the canonical list but
  // forgets the prose mentions would slip through the main check.
  const inlineSections = [
    "Direct Dispatch",
    "Batch Execution Guidance",
    "Project Analysis (No Area Specified)",
  ];
  let inlineDrifts = 0;
  for (const heading of inlineSections) {
    const refs = parseInlineAuditReferences(cmdContent, heading);
    if (refs.length === 0) continue;
    const inlineErrors = validateInlineReferences(frontmatter, refs, heading);
    for (const msg of inlineErrors) {
      error("audit-parity", `(inline) ${msg}`);
      inlineDrifts++;
    }
  }

  // axiom-pop Gap 2: body-table description ↔ agent file frontmatter
  // description drift. Both describe what the agent does; if they share
  // zero substantive vocabulary, one was likely renamed/repurposed
  // without the other being updated, leaving docs and MCP prompts
  // showing different things.
  const agentDescErrors = validateAgentDescriptionParity({
    rows: bodyRows,
    agentFiles: agentFileContents,
  });
  for (const msg of agentDescErrors) {
    error("audit-parity", `(agent-desc) ${msg}`);
  }

  // The inverse of validateParity: every `/axiom:audit <area>` an agent
  // advertises must resolve to a registered area. validateParity anchors
  // on the frontmatter list and diffs the other sources against it, so an
  // area missing from all four at once reads as a consistent world —
  // which is how `grdb-performance` and `test-failures` both shipped
  // advertising commands that dispatched nowhere, and how the generated
  // inline sub-skills silently lost their command lines.
  //
  // Reads EVERY agent, not just bodyRows — an agent with this bug is by
  // definition absent from the body table. Seeds from agentFileContents
  // so the 31 table-listed agents aren't read from disk twice.
  const allAgentFiles: Record<string, string> = { ...agentFileContents };
  if (fs.existsSync(agentsDirParity)) {
    for (const agent of pluginTree.agents) {
      if (agent.name in allAgentFiles) continue;
      allAgentFiles[agent.name] = fs.readFileSync(agent.path, "utf8");
    }
  } else {
    error("audit-parity", `${agentsDirParity} not found`);
  }

  // Exemptions are `<agent>:<area>` pairs — keying by agent alone would
  // silently bless every future unregistered area that agent advertises,
  // including typos unrelated to the reason the carve-out was granted.
  // validateAdvertisedAreas reports a stale entry, so an exemption cannot
  // outlive the violation it was granted for.
  //
  // Empty, and worth keeping that way: the two original entries were both
  // resolved rather than tolerated (Axiom-vi8). An entry here should mean
  // "decision pending", never "known-broken forever".
  const advertisedExempt: string[] = [];
  const advertisedErrors = validateAdvertisedAreas({
    registered: frontmatter,
    agentFiles: allAgentFiles,
    exempt: advertisedExempt,
  });
  for (const msg of advertisedErrors) {
    error("audit-parity", `(advertised) ${msg}`);
  }
  const advertisingAgents = Object.values(allAgentFiles).filter(
    (c) => parseAdvertisedAuditAreas(c).length > 0,
  ).length;

  // Same blind spot, one namespace over: `/axiom:audit <area>` validates
  // its argument above, but agents advertise a whole family of other
  // commands in the same "Explicit command:" convention and nothing
  // checked that the COMMAND itself exists. `/axiom:resolve-deps` and
  // `/axiom:modernize` both shipped as ghosts — promised by an agent,
  // registered nowhere, and one had already propagated into a skill that
  // told readers to type it.
  const registeredCommands = (claudeCode?.commands ?? []).map((c: string) =>
    path.basename(c, ".md"),
  );
  const advertisedCmdErrors = validateAdvertisedCommands({
    registered: registeredCommands,
    agentFiles: allAgentFiles,
  });
  for (const msg of advertisedCmdErrors) {
    error("audit-parity", `(advertised-cmd) ${msg}`);
  }

  if (
    parityErrors.length === 0 &&
    groupedErrors.length === 0 &&
    missingAgents === 0 &&
    inlineDrifts === 0 &&
    agentDescErrors.length === 0 &&
    advertisedErrors.length === 0
  ) {
    console.log(
      `  ✓ ${frontmatter.length} audit areas generated from scripts/audit-areas.json into ` +
        `${auditRegistry ? generatedRegions(auditRegistry).length : 0} regions; health-check and project-analysis coverage checked; sidebar checked against it ` +
        `(${sidebarGroups.length} groups; ${bodyRows.length} agent refs resolve; ` +
        `${inlineSections.length} prose sections + ${bodyRows.length} agent descriptions verified; ` +
        `${advertisingAgents} agents advertise a command, ${advertisedExempt.length} exempt)`,
    );
  }
}

// ── 12d-bis. Router-Inlined Auditor Parity ──
//
// axiom-6gh: `npx skills add` discovers only the router skills, so every
// harness installing via the Agent-Skills spec (44 of 45 supported agents)
// gets routers pointing at audit agents it cannot resolve. The fix inlines
// each pure-scan agent's procedure at <router>/skills/<agent>.md, which DOES
// ride along on install.
//
// Those files are generated from agents/ by scripts/build-inlined-auditors.ts
// and committed — same convention as axiom-codex/. This check regenerates in
// memory and fails on any difference, so a hand-edit or an un-rebuilt agent
// change cannot ship. It also fails when a NEW pure-scan agent has no entry in
// AUDITOR_HOMES, which would otherwise leave it silently unreachable on those
// 44 harnesses — the exact bug this mechanism exists to fix.
//
// Logic lives in scripts/inline-auditors.ts (pure functions). Tests in
// scripts/inline-auditors.test.ts run on every predeploy via `node --test`.

heading("12d-bis. Router-Inlined Auditor Parity");

const inlineAgentsDir = path.join(pluginDir, "agents");
const inlineSkillsDir = path.join(pluginDir, "skills");

if (!fs.existsSync(inlineAgentsDir)) {
  error("auditor-inline", `${inlineAgentsDir} not found`);
} else {
  const agentContents: Record<string, string> = {};
  for (const agent of pluginTree.agents) agentContents[agent.name] = fs.readFileSync(agent.path, "utf8");

  const coverageErrors = validateHomeCoverage(agentContents);
  for (const msg of coverageErrors) error("auditor-inline", `(coverage) ${msg}`);

  // The `/axiom:audit <area>` names come from the canonical table in
  // commands/audit.md — deriving them from the agent filename produced five
  // commands that do not exist.
  const auditAreas = fs.existsSync(auditCmdPath)
    ? auditAreaByAgent(parseBodyTable(fs.readFileSync(auditCmdPath, "utf8")))
    : {};

  const expected: Record<string, string> = {};
  for (const agentName of Object.keys(AUDITOR_HOMES)) {
    const content = agentContents[agentName];
    if (!content || !isScanAgent(content)) continue; // reported by coverage check
    expected[agentName] = renderInlinedAuditor(agentName, content, auditAreas);
  }

  // Walk the tree for files carrying the GENERATED marker and key them by the
  // agent each names in its own marker — NOT by AUDITOR_HOMES. Keying by the
  // map would make `actual` ⊆ `expected` by construction, so an orphan left
  // behind by a renamed or deleted agent could never be detected and would
  // ship indefinitely (invisible to the skill count too, which excludes
  // generated files).
  const actual: Record<string, string> = {};
  const suiteContents: Record<string, string[]> = {};
  const unattributable: string[] = [];
  for (const listed of pluginTree.suites) {
    const suite = listed.name;
    const files = [fs.readFileSync(listed.skillFile, "utf8")];
    for (const sub of allSubSkills(listed)) {
      const content = fs.readFileSync(sub.path, "utf8");
      files.push(content);
      if (!isGeneratedSubSkill(content)) continue;
      const source = generatedSourceAgent(content);
      if (source) actual[source] = content;
      else unattributable.push(`${suite}/skills/${sub.file}`);
    }
    suiteContents[suite] = files;
  }
  for (const rel of unattributable) {
    error(
      "auditor-inline",
      `(orphan) ${rel} carries a GENERATED marker naming no readable source agent`,
    );
  }

  const driftErrors = findInlineDrift({ expected, actual });
  for (const msg of driftErrors) error("auditor-inline", `(drift) ${msg}`);

  // The generated files are only reachable if each suite tells a non-Claude-Code
  // reader they exist, so the note is part of the fix, not decoration. Targets
  // are DERIVED from what each suite actually mentions (router + sub-skills),
  // so a reference added anywhere earns a pointer without hand-maintaining a list.
  const noteTargets = routerNoteTargets(deriveSuiteReferences(suiteContents));
  const expectedNotes: Record<string, string> = {};
  const actualNotes: Record<string, string> = {};
  for (const suite of Object.keys(suiteContents)) {
    const routerPath = path.join(inlineSkillsDir, suite, "SKILL.md");
    if (!fs.existsSync(routerPath)) continue;
    const current = fs.readFileSync(routerPath, "utf8");
    actualNotes[suite] = current;
    const target = noteTargets[suite];
    if (!target) continue;
    expectedNotes[suite] = upsertRouterNote(current, renderRouterNote(target));
  }
  const noteErrors = findRouterNoteDrift(expectedNotes, actualNotes);
  for (const msg of noteErrors) error("auditor-inline", `(router-note) ${msg}`);

  if (
    coverageErrors.length === 0 &&
    driftErrors.length === 0 &&
    noteErrors.length === 0
  ) {
    console.log(
      `  ✓ ${Object.keys(expected).length} auditor procedures inlined into router suites, ` +
        `all matching agents/; ${Object.keys(noteTargets).length} routers carry the ` +
        `harness-awareness note (reachable on non-Claude-Code harnesses)`,
    );
  }
}

// ── 12d-ter. Shared Section Parity ──
//
// Some guidance must appear word-for-word in several plugin files, because not
// every harness reaches the owning file on the same path. The axbuild capture
// section once had five hand-maintained copies, no gate, and a defect copied
// into all of them (Axiom-9fpp). Each shared section now has one source;
// scripts/shared-sections.ts writes the copies and this check fails on a
// hand-edited copy, a lost or malformed section, an unregistered file carrying
// the heading or its text, or a child-skill copy that would become the skill's
// MCP description. Tests: scripts/shared-sections.test.ts.

heading("12d-ter. Shared Section Parity");

const { errors: sharedSectionErrors, warnings: sharedSectionWarnings } = checkSharedSections(pluginDir, pluginTree);
for (const msg of sharedSectionErrors) error("shared-section", msg);
for (const msg of sharedSectionWarnings) warn("shared-section", msg);
if (sharedSectionErrors.length === 0) {
  const copies = SHARED_SECTIONS.reduce((n, spec) => n + spec.targets.length, 0);
  console.log(
    `  ✓ ${SHARED_SECTIONS.length} shared section(s), ${copies} generated copies, all matching their source`,
  );
}

// ── 12d-quater. App Schema Census ──
//
// app-schemas-ref.md is rendered from scripts/app-schemas.json, a build census of every
// App Intents schema. Fails when the reference was edited without the census (or the
// reverse), when the census still has rows its control build rejected, or when the installed
// iphoneos SDK of the census's own version lists different schemas, or the toolchain's schema
// database gives a schema a different default authenticationPolicy. A newer SDK with either
// difference warns: a new Xcode landed and `node scripts/app-schemas.ts census` has not run.
// Tests: scripts/app-schemas.test.ts.

heading("12d-quater. App Schema Census");

{
  const census: Census = JSON.parse(fs.readFileSync(CENSUS_FILE, "utf8"));
  const reference = fs.readFileSync(REFERENCE_FILE, "utf8");
  const rendered = replaceGeneratedSection(reference, renderSchemaReference(census));
  let failed = false;
  if (rendered === undefined) {
    failed = true;
    error("app-schemas", `app-schemas-ref.md lacks the generated-section markers "${GENERATED_START}" and "${GENERATED_END}"; restore them, then run node scripts/app-schemas.ts`);
  } else if (rendered !== reference) {
    failed = true;
    error("app-schemas", "app-schemas-ref.md does not match scripts/app-schemas.json; run node scripts/app-schemas.ts");
  }
  if (census.unconfirmed.length > 0) {
    failed = true;
    error("app-schemas", `${census.unconfirmed.length} census row(s) failed the control build: ${census.unconfirmed[0]}`);
  }
  let installed: ReturnType<typeof readInterface>;
  try {
    installed = readInterface();
  } catch (e) {
    // A new SDK can add a domain the parser rejects; that, like drift, waits for the census.
    let version = "";
    try {
      version = execFileSync("xcrun", ["--sdk", "iphoneos", "--show-sdk-version"], { encoding: "utf8" }).trim();
    } catch {}
    const message = `could not read the installed iphoneos ${version || "(unknown version)"} SDK's AppIntents schemas (${(e as Error).message}); update scripts/app-schemas.ts, then run node scripts/app-schemas.ts census`;
    if (census.sdk === `iphoneos ${version}`) {
      failed = true;
      error("app-schemas", message);
    } else warn("app-schemas", message);
  }
  const drift = installed ? interfaceDrift(installed.decls, census) : [];
  // Same SDK version and different schemas means the census is wrong. A different version
  // means a new Xcode landed: warn, so installing a beta does not block every commit.
  if (drift.length > 0) {
    const message = `installed iphoneos ${installed!.sdkVersion} SDK differs from the ${census.sdk} census (${drift.slice(0, 3).join("; ")}); run node scripts/app-schemas.ts census`;
    if (census.sdk === `iphoneos ${installed!.sdkVersion}`) {
      failed = true;
      error("app-schemas", message);
    } else warn("app-schemas", message);
  }
  // Default policies live in the toolchain's schema database, which the interface diff can't see.
  let policyDifferences: string[] = [];
  let policyUnchecked = !installed;
  if (installed) {
    const sameSdk = census.sdk === `iphoneos ${installed.sdkVersion}`;
    const database = readSchemaPolicies();
    if (database.error || !database.file || !fs.existsSync(database.file)) {
      const message = `could not read default authenticationPolicy from the schema database ${database.file ?? "(no appintentsmetadataprocessor)"}${database.error ? `: ${database.error.message}` : ", which does not exist"}`;
      policyUnchecked = true;
      if (sameSdk) {
        failed = true;
        error("app-schemas", message);
      } else warn("app-schemas", message);
    } else {
      policyDifferences = policyDrift(installed.decls, database.policies, census);
      if (policyDifferences.length > 0) {
        const message = `the installed toolchain's schema database gives ${policyDifferences.length} schema(s) a different default authenticationPolicy than the ${census.sdk} census (${policyDifferences.slice(0, 3).join("; ")}); run node scripts/app-schemas.ts census`;
        if (sameSdk) {
          failed = true;
          error("app-schemas", message);
        } else warn("app-schemas", message);
      }
    }
  }
  if (!failed) {
    const sdkNote = !installed ? "; installed SDK not compared" : drift.length > 0 || policyDifferences.length > 0 ? "; installed SDK drift is a warning" : policyUnchecked ? " and the installed SDK; default policies not compared" : " and the installed SDK";
    console.log(`  ✓ schema census (${census.sdk}) matches its reference${sdkNote}`);
  }
}

// ── 12e. README Stats-Block Parity ──
//
// README.md advertises skill/agent/command counts in prose. Before axiom-wz9k
// this drifted silently every release (175 vs 217, 217 vs 220, 231 vs 236)
// because scripts/set-version.js wrote 8 other files but not README. The
// auto-fix in set-version.js rewrites the marked block; this check enforces
// that no hand-edit slips drift through to a release.
//
// Source of truth: docs/.vitepress/theme/stats.json (also written by
// set-version.js from scripts/skill-map.ts's count).

heading("12e. README Stats-Block Parity");

const statsPath = path.join(root, "docs/.vitepress/theme/stats.json");
const readmePath = path.join(root, "README.md");

if (!fs.existsSync(statsPath)) {
  error("readme-parity", `stats.json not found at ${statsPath} — cannot verify README parity`);
} else if (!fs.existsSync(readmePath)) {
  error("readme-parity", `README.md not found — cannot verify stats parity`);
} else {
  const stats = JSON.parse(fs.readFileSync(statsPath, "utf8"));
  const expected = docStatValues(stats);
  const expectedSkills = expected.skills;
  const expectedAgents = expected.agents;
  const expectedCommands = expected.commands;

  const readme = fs.readFileSync(readmePath, "utf8");
  const beginIdx = readme.indexOf("<!-- AXIOM_STATS_BEGIN");
  const endIdx = readme.indexOf("<!-- AXIOM_STATS_END -->");

  if (beginIdx === -1 || endIdx === -1 || endIdx < beginIdx) {
    error(
      "readme-parity",
      `README.md missing AXIOM_STATS markers — set-version.js cannot maintain counts. ` +
        `Restore '<!-- AXIOM_STATS_BEGIN ... -->' / '<!-- AXIOM_STATS_END -->' around the counts block.`,
    );
  } else {
    const block = readme.slice(beginIdx, endIdx);
    const skillsMatch = block.match(/\*\*(\d+) skills\*\*/);
    const agentsMatch = block.match(/\*\*(\d+) agents\*\*/);
    const commandsMatch = block.match(/\*\*(\d+) commands\*\*/);

    const readmeSkills = skillsMatch ? Number(skillsMatch[1]) : NaN;
    const readmeAgents = agentsMatch ? Number(agentsMatch[1]) : NaN;
    const readmeCommands = commandsMatch ? Number(commandsMatch[1]) : NaN;

    let drifted = false;
    if (readmeSkills !== expectedSkills) {
      error(
        "readme-parity",
        `README skills count drift: README says ${readmeSkills}, stats.json says ${expectedSkills}. ` +
          `Run: node scripts/set-version.js <current-version>`,
      );
      drifted = true;
    }
    if (readmeAgents !== expectedAgents) {
      error(
        "readme-parity",
        `README agents count drift: README says ${readmeAgents}, stats.json says ${expectedAgents}. ` +
          `Run: node scripts/set-version.js <current-version>`,
      );
      drifted = true;
    }
    if (readmeCommands !== expectedCommands) {
      error(
        "readme-parity",
        `README commands count drift: README says ${readmeCommands}, stats.json says ${expectedCommands}. ` +
          `Run: node scripts/set-version.js <current-version>`,
      );
      drifted = true;
    }

    if (!drifted) {
      console.log(
        `  ✓ README counts match stats.json (${expectedSkills} skills, ${expectedAgents} agents, ${expectedCommands} commands)`,
      );
    }
  }
}

// ── 12e-bis. Skill Map Counts ──
// The Skill Map page's per-suite cards are generated from the plugin (scripts/skill-map.ts);
// they were once typed by hand and drifted (Axiom-792k). Their links are Vue :href values,
// which VitePress's dead-link check does not see, so they are checked here.
heading("12e-bis. Skill Map Counts");
{
  const skillMapPath = path.join(root, "docs/.vitepress/theme/skill-map.json");
  // A render failure is already reported by check 9.
  if (skillMapCards) {
    const rendered = skillMapJson(skillMapCards);
    const committed = fs.existsSync(skillMapPath) ? fs.readFileSync(skillMapPath, "utf8").replace(/\r\n/g, "\n") : "";
    if (committed === rendered) {
      console.log("  ✓ docs/.vitepress/theme/skill-map.json matches the plugin's suites");
    } else {
      error("skill-map", "docs/.vitepress/theme/skill-map.json is stale — run `npm run build:skill-map`");
    }
  }
  for (const missing of missingCardLinks(path.join(root, "docs"))) {
    error("skill-map", `Skill Map card links to a page that does not exist: ${missing}`);
  }
}

// ── 12f. Codex Variant Content ──
//
// Render the Codex variant into a temporary directory and compare it with what
// ships: every git-visible file in axiom-codex/ (content and executable bit) and
// every staged change under it. The previous check compared modification times, so
// a hand edit inside axiom-codex/ shipped with every gate green (Axiom-fe9f:
// reversing a safety rule in a generated build-debugging copy passed). The logic
// lives in scripts/codex-output.js, shared with the unit suite (so CI gates it too)
// and with `npm run check:codex`. A render takes under a second.

heading("12f. Codex Variant Content");
try {
  const { files, differences } = checkCodexOutput(root);
  if (differences.length > 0) {
    const shown = differences.slice(0, 10).join("; ") +
      (differences.length > 10 ? `; and ${differences.length - 10} more` : "");
    error(
      "codex-staleness",
      `axiom-codex/ does not match a fresh render (${shown}). A hand edit there is overwritten by the build: ` +
        "edit the canonical source, run npm run build:codex, then stage axiom-codex/. Check with: npm run check:codex",
    );
  } else {
    console.log(`  ✓ axiom-codex/ matches a fresh render (${files} files), including staged changes`);
  }
} catch (e: unknown) {
  error("codex-staleness", `could not check axiom-codex/ against a fresh render: ${(e as Error).message}`);
}

// ── 12g. Go Tool args.go Parity ──

heading("12g. Go Tool args.go Parity");

// The bundled Go tools are independent modules that can't share code, so each
// carries a byte-identical copy of args.go (the parseInterspersed helper). A fix
// applied to one copy can silently diverge — each module's own tests still pass
// (axiom-h34h, companion to v9in). Discover the copies dynamically (a 5th tool is
// auto-covered) and group by content: more than one group means drift. Mirrors
// the manual `diff` documented in tools/README.md.
const toolsRoot = path.join(root, "tools");
const argsGoFiles = fs.existsSync(toolsRoot)
  ? fs
      .readdirSync(toolsRoot, { withFileTypes: true })
      .filter((d: fs.Dirent) => d.isDirectory())
      .map((d: fs.Dirent) => path.join(toolsRoot, d.name, "args.go"))
      .filter((p: string) => fs.existsSync(p))
  : [];

// Floor from git: a renamed tools/ or a broken walk otherwise reads as "nothing to compare".
const trackedArgsGo = trackedCount(/^tools\/[^/]+\/args\.go$/);
if (argsGoFiles.length < 2 && trackedArgsGo < 2) {
  console.log(
    `  ✓ args.go parity: ${argsGoFiles.length} cop${argsGoFiles.length === 1 ? "y" : "ies"} — nothing to compare`,
  );
} else if (requireExamined("args-go-parity", "args.go copies", argsGoFiles.length, trackedArgsGo)) {
  const argsGoByContent = new Map<string, string[]>();
  for (const p of argsGoFiles) {
    // latin1 maps each byte 1:1 to a char (no lossy UTF-8 decode), so the
    // comparison is genuinely byte-for-byte — matching the "byte-identical"
    // contract even for hypothetical invalid-UTF-8 bytes.
    const content = fs.readFileSync(p, "latin1");
    const rel = path.relative(root, p);
    const group = argsGoByContent.get(content);
    if (group) group.push(rel);
    else argsGoByContent.set(content, [rel]);
  }
  if (argsGoByContent.size === 1) {
    console.log(
      `  ✓ ${argsGoFiles.length} tools/*/args.go copies are byte-identical`,
    );
  } else {
    const groups = [...argsGoByContent.values()];
    error(
      "args-parity",
      `tools/*/args.go has diverged into ${groups.length} versions — the copies must stay ` +
        `byte-identical (see tools/README.md). Versions: ` +
        groups.map((g) => `[${g.join(", ")}]`).join(" ≠ "),
    );
  }
}

// ── 12t. Tool Binary Staleness ──

// Files staged for THIS commit. The staleness clauses read the working tree, but a
// commit ships HEAD: staging source without the rebuilt binary lands both out of
// step while every worktree check reads green. Empty outside a commit, so the
// staged clause is vacuous during a plain `npm test`.
const stagedPaths = (() => {
  try {
    return new Set<string>(
      execSync("git -c core.quotepath=false diff --cached --name-only", { cwd: root, stdio: "pipe", encoding: "utf8" })
        .split("\n")
        .map((l: string) => l.trim())
        .filter(Boolean),
    );
  } catch {
    return new Set<string>();
  }
})();

heading("12t. Tool Binary Staleness");

// A standalone binary in plugins/axiom/tools/ is what ships. Codex includes it, while
// Cursor uses MCP wrappers or a separate checkout. None ships tools/<tool>/*.go.
// Editing Go without rebuilding its shipped binary leaves the old tool in use while the repo and the skills
// document the new behavior, and every other gate stays green: 12g compares args.go
// copies, 12h confirms the binary is present and listed, and step 15 (Phase 2 only)
// runs `go test` against the SOURCE. None of them compares source to binary.
//
// Found 2026-09-19: a session rewrote tools/xcui tap handling and rebuilt bin/xcui by
// hand; nothing would have caught skipping that step. Same hybrid rule as 12b —
// mtime pre-filters, git dirtiness confirms — so a fresh clone is not flagged.
const goToolsRoot = path.join(root, "tools");
const goBinDir = path.join(pluginDir, "tools");
if (fs.existsSync(goToolsRoot) && fs.statSync(goToolsRoot).isDirectory()) {
  // Files `go build` ignores, so an edit to one cannot make the binary stale and
  // flagging it would be unfixable: it is content, so no rebuild clears it.
  // testdata/ is excluded wholesale (Go never compiles it); leading _ or . likewise;
  // and a GOOS-suffixed file for another platform is not part of a darwin build.
  const goIgnoresFile = (name: string) =>
    name.startsWith("_") ||
    name.startsWith(".") ||
    /_(linux|windows|plan9|js|wasm|aix|android|freebsd|netbsd|openbsd|solaris)(_[a-z0-9]+)?\.go$/.test(name);

  let goModules: string[] = [];
  const goInputs: {
    tool: string;
    binaryMtimeMs: number | null;
    binaryDirty: boolean;
    binaryStaged: boolean;
    sources: { path: string; mtimeMs: number }[];
    deletedSources: string[];
    stagedSources: string[];
  }[] = [];

  // The whole block is guarded: an unreadable dir, a dangling *.go symlink, or a
  // file removed mid-walk would otherwise throw out of Phase 1, skipping every
  // later check and bypassing the error() channel entirely — a crash the hook
  // reports in the same words as a finding.
  try {
    goModules = fs
      .readdirSync(goToolsRoot, { withFileTypes: true })
      .filter((d: fs.Dirent) => d.isDirectory() && fs.existsSync(path.join(goToolsRoot, d.name, "go.mod")))
      .map((d: fs.Dirent) => d.name)
      .sort();

    for (const name of goModules) {
      const moduleDir = path.join(goToolsRoot, name);
      const binaryPath = path.join(goBinDir, name);
      const relBinary = path.relative(root, binaryPath);
      const sources: { path: string; mtimeMs: number }[] = [];
      let isCommand = false;

      const walkModule = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.name === "testdata" || goIgnoresFile(entry.name)) continue;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walkModule(full);
          } else if (entry.name.endsWith(".go") || entry.name === "go.mod" || entry.name === "go.sum") {
            sources.push({ path: path.relative(root, full), mtimeMs: fs.statSync(full).mtimeMs });
            if (!isCommand && entry.name.endsWith(".go") && !entry.name.endsWith("_test.go")) {
              isCommand = /^package main\b/m.test(fs.readFileSync(full, "utf8"));
            }
          }
        }
      };
      walkModule(moduleDir);

      if (!isCommand && !fs.existsSync(binaryPath)) continue;

      const modulePrefix = path.relative(root, moduleDir) + path.sep;
      const deletedSources = [...gitStatus.dirty].filter(
        (p) => p.startsWith(modulePrefix) && p.endsWith(".go") && !fs.existsSync(path.join(root, p)),
      );

      const binaryStat = fs.existsSync(binaryPath) ? fs.statSync(binaryPath) : null;
      goInputs.push({
        tool: name,
        binaryMtimeMs: binaryStat?.isFile() ? binaryStat.mtimeMs : null,
        binaryDirty: gitStatus.dirty.has(relBinary),
        binaryStaged: stagedPaths.has(relBinary),
        sources,
        deletedSources,
        stagedSources: [...stagedPaths].filter((p) => p.startsWith(modulePrefix) && p.endsWith(".go")),
      });
    }
  } catch (err) {
    error(
      "go-binary-staleness",
      `could not read the Go tool sources under tools/ (${(err as Error).message}) — the binary staleness check could not run`,
    );
  }

  // Floor from git: every Go module whose binary ships must have been compared.
  const tracked = new Set(trackedFiles());
  const shippedGoCommands = [...tracked]
    .filter((f) => /^tools\/[^/]+\/go\.mod$/.test(f))
    .filter((f) => tracked.has(`.claude-plugin/plugins/axiom/tools/${f.split("/")[1]}`)).length;
  if (goInputs.length === 0 && shippedGoCommands === 0) {
    console.log("  ✓ no Go command modules under tools/ — nothing to compare");
  } else if (requireExamined("go-binary-staleness", "Go command modules", goInputs.length, shippedGoCommands)) {
    const goVerdicts = resolveGoBinaryStaleness(goInputs, gitStatus.dirty, gitStatus.gitAvailable);
    let goProblems = 0;
    for (const verdict of goVerdicts) {
      if (verdict.state === "stale") {
        goProblems++;
        error(
          "go-binary-staleness",
          `plugins/axiom/tools/${verdict.tool} is stale — ${verdict.reason}. Run: cd tools/${verdict.tool} && make install`,
        );
      } else if (verdict.state === "binary-not-staged") {
        goProblems++;
        error(
          "go-binary-staleness",
          `plugins/axiom/tools/${verdict.tool} — ${verdict.reason}. Stage it too: git add .claude-plugin/plugins/axiom/tools/${verdict.tool}`,
        );
      } else if (verdict.state === "missing-binary") {
        goProblems++;
        error(
          "go-binary-staleness",
          `tools/${verdict.tool} builds a command but has no committed plugins/axiom/tools/${verdict.tool} — build it with: cd tools/${verdict.tool} && make install`,
        );
      }
    }
    if (goProblems === 0) {
      console.log(
        `  ✓ ${goVerdicts.length} Go tool binar${goVerdicts.length === 1 ? "y matches its" : "ies match their"} source (${goVerdicts.map((v) => v.tool).join(", ")})`,
      );
    }
  }
} else {
  warn("go-binary-staleness", "no tools/ directory — skipping Go binary staleness check");
}

const axuiRendererProblems = checkAxuiRendererBuild(root, stagedPaths.size > 0);
for (const problem of axuiRendererProblems) error("axui-computed-staleness", `${problem}. Repack axui with scripts/swift-tool.ts package-axui, then record-axui`);
if (axuiRendererProblems.length === 0) console.log("  ✓ axui archive matches its build record and carries every required executable");

for (const tool of swiftToolNames) {
  const swiftProblems = [...checkSwiftToolBuild(root, false, tool), ...(stagedPaths.size ? checkSwiftToolBuild(root, true, tool) : [])];
  for (const problem of swiftProblems) {
    // A checkout problem names its own fix; rebuilding there could record older source.
    error("swift-binary-staleness", problem.includes("Axiom-Private-Tools") ? problem
      : `${problem}; run ${swiftToolInstallCommand(tool)} and ${tool === "axsym" ? "stage the binary and build-info together (axsym's source is committed in Axiom-Private-Tools)" : `stage source, binary${tool === "xcproject" ? ", license" : ""} and build-info together`}`);
  }
  if (!swiftProblems.length && !swiftToolSourceChecked(root, tool)) {
    warn("swift-binary-staleness", `${tool} binary matches its build record; its source was not checked (no ${tool === "axsym" ? ".private/src/axsym" : `tools/${tool}`} checkout)`);
  } else if (!swiftProblems.length) {
    console.log(`  ✓ ${tool} source, binary${tool === "xcproject" ? " and license" : ""} hashes match the recorded build`);
  }
}
// Every shipped helper needs a source the gates above compare it with. Staleness only maps
// source to binary, so a binary whose source was deleted (a port's leftover) ships unchecked.
{
  const toolsDir = path.join(pluginDir, "tools");
  // Only axui's packed parts (or its unpacked runtime) and Finder metadata may hide behind a dot.
  const support = (name: string) => /^\.axui\.zip\.\d{4}$/.test(name) || name === ".axui" || name === ".DS_Store";
  const shipped = fs.statSync(toolsDir, { throwIfNoEntry: false })?.isDirectory()
    ? fs.readdirSync(toolsDir).filter((name: string) => !support(name))
    : [];
  if (fs.existsSync(toolsDir) && !fs.statSync(toolsDir).isDirectory()) {
    error("orphaned-tool-binary", "plugins/axiom/tools is not a directory");
  }
  const sourced = (name: string) =>
    name === "axui" || (swiftToolNames as readonly string[]).includes(name) ||
    fs.existsSync(path.join(root, "tools", name, "go.mod"));
  const orphans = shipped.filter((name: string) => !sourced(name));
  for (const name of orphans) {
    error("orphaned-tool-binary", `plugins/axiom/tools/${name} has no source (no tools/${name}/go.mod, Swift build record or axui runtime); delete it, or add its source`);
  }
  if (!orphans.length && requireExamined("orphaned-tool-binary", "shipped helpers", shipped.length)) {
    console.log(`  ✓ ${shipped.length} shipped helpers each have a source definition`);
  }
}
for (const problem of checkCodexToolArtifacts(root, stagedPaths.size > 0)) error("codex-tool-distribution", `${problem}; run npm run build:codex and stage generated artifacts`);

// ── 12h. MCP Tool Binary Coverage ──

heading("12h. MCP Tool Binary Coverage");

// The MCP bundler (axiom-mcp/src/scripts/bundle.ts) copies the binaries in
// MCP_PACKAGED_BINARIES: MCP_TOOL_BINARIES plus the workflow binaries.
// Independently of the bundle build (step 13) and the vitest coverage test
// (step 12), verify (a) MCP_TOOL_BINARIES matches the binaries the MCP tools
// resolve in the package's dist/bin/, and (b) each listed binary is a committed file in
// plugins/axiom/tools/. Imports the list directly and shares the scanner with the
// vitest test (src/scripts/binary-coverage.ts) so nothing can drift. axiom-gtqk.
const mcpToolsDir = path.join(root, "axiom-mcp/src/tools");
const mcpListed = new Set<string>(MCP_TOOL_BINARIES);
const mcpReferenced = scanReferencedToolBinaries(mcpToolsDir);
const mcpMissingFromList = [...mcpReferenced].filter((b) => !mcpListed.has(b));
const mcpUnusedInList = [...mcpListed].filter((b) => !mcpReferenced.has(b));
const mcpMissingBinaries = [...MCP_PACKAGED_BINARIES].filter((b) => !fs.existsSync(path.join(pluginDir, "tools", b)));
if (mcpMissingFromList.length) {
  error("mcp-binary-coverage", `tools resolve dist/bin/<name> not in MCP_TOOL_BINARIES (bundler won't ship them): ${mcpMissingFromList.join(", ")}`);
}
if (mcpUnusedInList.length) {
  error("mcp-binary-coverage", `MCP_TOOL_BINARIES lists binaries no tool references: ${mcpUnusedInList.join(", ")}`);
}
if (mcpMissingBinaries.length) {
  error("mcp-binary-coverage", `MCP_PACKAGED_BINARIES entries missing from committed plugins/axiom/tools/: ${mcpMissingBinaries.join(", ")}`);
}
const mcpCoverageExamined = requireExamined("mcp-binary-coverage", "tool binary references in axiom-mcp/src/tools", mcpReferenced.size);
if (mcpCoverageExamined && !mcpMissingFromList.length && !mcpUnusedInList.length && !mcpMissingBinaries.length) {
  console.log(`  ✓ MCP tool binaries consistent (${[...mcpListed].join(", ")}) — list ↔ tool refs ↔ plugins/axiom/tools/`);
}

// ── 12s. Private Data in Shipped Content ──

heading("12s. Private Data in Shipped Content");

// Axiom-1z8m: this class leaked four separate times — skill examples, the
// crash-tool and xcui fixtures, a Cursor hook fixture carrying a real session path and
// session UUID, and the bundled binaries embedding the maintainer's source
// layout. No gate saw any of it, because the pre-commit hooks match file names
// and directories only. Rules, allowances, and one test per rule live in
// scripts/leak-scan.ts; "ships" means tracked.
let leakFiles: string[] = [];
let leakFindings: LeakFinding[] = [];
let leakScanFailed = false;
try {
  leakFiles = shippedFiles(root);
  leakFindings = scanRepo(root);
} catch (e) {
  leakScanFailed = true;
  error("private-data", (e as Error).message);
}
const leakErrors = leakFindings.filter((f) => f.severity === "error");
const leakWarns = leakFindings.filter((f) => f.severity === "warn");
const leakScanExamined = !leakScanFailed && requireExamined("private-data", "shipped files", leakFiles.length, MIN_PLAUSIBLE_FILES);
for (const f of leakErrors) {
  error(
    "private-data",
    `${f.path}${f.line > 0 ? `:${f.line}` : ""} [${f.rule}] ${f.match} — ${f.hint}`,
  );
}
// The warn tier is advisory, so it does not fail the gate — but it has to be
// PRINTED or it is not advisory, it is absent. This check used to fold the count
// into a success line and tell the reader to "eyeball" findings it never showed,
// while bypassing the warn() channel that every other check uses and the Phase 1
// block renders. 89 findings went unseen on every release that way.
for (const f of leakWarns) {
  warn(
    "private-data",
    `${f.path}${f.line > 0 ? `:${f.line}` : ""} [${f.rule}] ${f.match} — ${f.hint}`,
  );
}
if (leakScanExamined && !leakErrors.length) {
  console.log(
    `  ✓ ${leakFiles.length} shipped files carry no private data` +
      (leakWarns.length
        ? ` (${leakWarns.length} shape warning(s), listed below)`
        : ""),
  );
}

heading("12i. Docs Dash Convention");

// Enforce the codified docs dash rule (.claude/rules/documentation-style.md
// §Dashes): a list-led inline-heading separator — a **bold** / [link] / `code`
// head at the start of a bullet or numbered list item, immediately followed by
// the separator — uses a spaced EN-dash " – ", NOT an EM-dash. Running prose keeps
// the spaced EM-dash, so this anchored pattern only flags the separator position
// and never touches prose. Same pattern as the one-time sweep, so once docs
// conform the check stays at zero and only future drift trips it. docs/ only —
// for-LLM skill files are exempt (not human reading material).
// Matches inline links in the `[text](url)` form only — not reference links
// (`[text][ref]`) or bare `[text]`. That's exhaustive for VitePress docs (which
// use inline links); widen the alternation if reference-link heads ever appear.
//
// The pattern + scanner live in scripts/docs-dashes.ts so they are UNIT-TESTABLE
// (scripts/docs-dashes.test.ts). They were inline and untested here, flagging only the
// em-dash — so an ASCII hyphen in the separator position passed silently and six
// violations shipped on a docs page, straight through this check. Do not re-inline them.
const dashViolations: string[] = [];
let dashPagesScanned = 0;
function scanDocsDashes(dir: string): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    // Generated output holds no authored markdown; skip it (and save ~1,263 stats).
    if (entry.name === ".vitepress") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDocsDashes(full);
    } else if (entry.name.endsWith(".md")) {
      dashPagesScanned++;
      for (const lineNo of findDashViolations(fs.readFileSync(full, "utf8"))) {
        dashViolations.push(`${path.relative(root, full)}:${lineNo}`);
      }
    }
  }
}
scanDocsDashes(path.join(root, "docs"));
if (
  requireExamined("docs-dash", "docs pages", dashPagesScanned, trackedCount(/^docs\/(?!\.vitepress\/).*\.md$/)) &&
  dashViolations.length === 0
) {
  console.log(`  ✓ ${dashPagesScanned} docs pages use en-dash " – " for list-led inline-heading separators`);
} else {
  const CAP = 25;
  for (const v of dashViolations.slice(0, CAP)) {
    error("docs-dash", `${v} uses a wrong separator (em-dash or hyphen) on a list-led inline-heading — use en-dash " – " (.claude/rules/documentation-style.md §Dashes)`);
  }
  if (dashViolations.length > CAP) {
    error("docs-dash", `…and ${dashViolations.length - CAP} more (${dashViolations.length} total) — see documentation-style.md §Dashes`);
  }
}

heading("12u. Docs Page Hygiene");

// "Claude" for the assistant, a Documentation Scope line naming a different skill,
// links repeated between Documentation Scope and Related, " -- " as a dash, and (ported
// from qa-check.sh, Axiom-a2lh) a heading ending in a colon or holding a WWDC session number.
// Each shipped on dozens of pages through every review, so the rules and their
// tests live in scripts/docs-lint.ts and this check fails on any of them.
{
  const hygiene: string[] = [];
  const routers = new Set(pluginTree.suites.map((suite) => suite.name));
  const subSkills = new Map<string, string[]>();
  for (const suite of pluginTree.suites) {
    for (const sub of allSubSkills(suite)) subSkills.set(sub.name, [...(subSkills.get(sub.name) ?? []), suite.name]);
  }
  // Counted, so a missing docs/ or an empty walk can't read as a clean pass (Axiom-ayow).
  let pagesLinted = 0;
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".vitepress") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".md")) {
        pagesLinted++;
        for (const f of lintDocPage(fs.readFileSync(full, "utf8"), routers, path.relative(root, full), subSkills))
          hygiene.push(`${path.relative(root, full)}:${f.line} [${f.rule}] ${f.message}`);
      }
    }
  };
  walk(path.join(root, "docs"));
  // Floor from git, independent of the walk: a partial walk lints fewer pages than ship.
  const shippedDocsPages = trackedCount(/^docs\/(?!\.vitepress\/).*\.md$/);
  const hygieneExamined = requireExamined("docs-hygiene", "docs pages", pagesLinted, shippedDocsPages);
  // The two READMEs that ship in packages get the prose rules too; they have no scope section.
  for (const readme of [".claude-plugin/plugins/axiom/README.md", "axiom-mcp/README.md"])
    for (const f of lintDocPage(fs.readFileSync(path.join(root, readme), "utf8")))
      hygiene.push(`${readme}:${f.line} [${f.rule}] ${f.message}`);
  if (hygieneExamined && hygiene.length === 0) console.log(`  ✓ ${pagesLinted} docs pages and the package READMEs pass the hygiene rules (assistant naming, scope line, link ownership, dashes, heading colons and WWDC session numbers)`);
  else {
    const CAP = 25;
    for (const v of hygiene.slice(0, CAP)) error("docs-hygiene", v);
    if (hygiene.length > CAP) error("docs-hygiene", `…and ${hygiene.length - CAP} more (${hygiene.length} total); see documentation-standards.md §Editorial Standards`);
  }
}

heading("12u-bis. Plugin Markdown Hygiene");
// Ported from scripts/qa-check.sh, which ran only by hand (Axiom-a2lh): the heading rules
// docs pages share (a heading ending in a colon, a WWDC session number in a heading),
// "Critical Rules" sections and xargs / sh -c in agents, and frontmatter in a sub-skill.
// A router's frontmatter is held to an allowlist by the Cursor render (12r). The rules and
// their tests are in scripts/docs-lint.ts.
{
  const files = readPluginMarkdown(pluginDir, pluginTree);
  const findings = Object.entries(files).flatMap(([rel, content]) =>
    lintPluginMarkdown(rel, content).map((f) => `${rel}:${f.line} [${f.rule}] ${f.message}`));
  for (const finding of findings) error("plugin-markdown", finding);
  const examined = requireExamined("plugin-markdown", "plugin markdown files", Object.keys(files).length, trackedCount(/^\.claude-plugin\/plugins\/axiom\/.*\.md$/));
  if (examined && findings.length === 0) console.log(`  ✓ ${Object.keys(files).length} plugin markdown files pass the hygiene rules`);
}

heading("12w. Plugin README Accuracy");
{
  const routers = new Set(pluginTree.suites.map((suite) => suite.name));
  const listDir = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);   // missing → the floors below report it
  const commands = new Set(pluginTree.commands.map((command) => command.name));
  const tools = new Set(listDir(path.join(pluginDir, "tools")).filter((f) => !f.startsWith(".")));
  // Package directories and marketplace names are axiom-* tokens that are not skills.
  const otherNames = new Set([
    ...fs.readdirSync(root).filter((d) => d.startsWith("axiom-")),
    ...[".claude-plugin/marketplace.json", ".cursor-plugin/marketplace.json", ".agents/plugins/marketplace.json"]
      .filter((f) => fs.existsSync(path.join(root, f)))
      .map((f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8")).name as string),
  ]);
  const drift = findPluginReadmeDrift(fs.readFileSync(path.join(pluginDir, "README.md"), "utf8"), routers, commands, { tools, otherNames });
  for (const d of drift) error("plugin-readme", `.claude-plugin/plugins/axiom/README.md: ${d}`);
  // Every floor is evaluated, so each shortfall is reported, not just the first.
  const readmeSetsExamined = [
    requireExamined("plugin-readme", "routers", routers.size, trackedCount(/^\.claude-plugin\/plugins\/axiom\/skills\/[^/]+\/SKILL\.md$/)),
    requireExamined("plugin-readme", "commands", commands.size, trackedCount(/^\.claude-plugin\/plugins\/axiom\/commands\/[^/]+\.md$/)),
    requireExamined("plugin-readme", "tools", tools.size, trackedCount(/^\.claude-plugin\/plugins\/axiom\/tools\/[^/.][^/]*$/)),
  ].every(Boolean);
  if (readmeSetsExamined && drift.length === 0) console.log(`  ✓ plugin README names all ${routers.size} routers, ${commands.size} commands and ${tools.size} tools, and nothing retired`);
}

heading("12x. Tool Roster Coverage");
{
  const tools = new Set(fs.readdirSync(path.join(pluginDir, "tools")).filter((f) => !f.startsWith(".")));
  let gaps = 0;
  for (const rel of TOOL_ROSTER_SURFACES) {
    const missing = findMissingTools(fs.readFileSync(path.join(root, rel), "utf8"), tools);
    for (const t of missing) error("tool-roster", `${rel} never names ${t}; list it, or say why it is unavailable there`);
    gaps += missing.length;
  }
  const rosterExamined = requireExamined("tool-roster", "tools", tools.size, trackedCount(/^\.claude-plugin\/plugins\/axiom\/tools\/[^/.][^/]*$/));
  if (rosterExamined && gaps === 0) console.log(`  ✓ ${TOOL_ROSTER_SURFACES.length} roster surfaces name all ${tools.size} tools`);
}

heading("12v. Docs Sidebar Targets");
{
  const configFile = path.join(root, "docs/.vitepress/config.ts");
  const configText = fs.readFileSync(configFile, "utf8");
  // Pages git will ship, tracked or new, matched with exact case: existsSync ignores case on
  // macOS and finds ignored files, so /Start/Install or an ignored page would pass here and 404.
  const pages = new Set(
    gitListing("docs-sidebar", ["--cached", "--others", "--exclude-standard", "--", "docs"]),
  );
  const sidebarLinkCount = sidebarLinkTargets(configText).length;
  const missing = findMissingSidebarTargets(configText, (p) => pages.has(p));
  for (const link of missing) error("docs-sidebar", `docs/.vitepress/config.ts links ${link}, but git ships no page for it (exact case)`);
  const nonLiteral = findNonLiteralSidebarLinks(configText);
  for (const link of nonLiteral) error("docs-sidebar", `docs/.vitepress/config.ts has \`${link}\`; write sidebar links as quoted absolute paths ('/start/install') so this check can resolve them`);
  if (requireExamined("docs-sidebar", "sidebar and nav links in docs/.vitepress/config.ts", sidebarLinkCount) && missing.length + nonLiteral.length === 0)
    console.log(`  ✓ every sidebar and nav link in docs/.vitepress/config.ts (${sidebarLinkCount}) has a page git ships`);
}

heading("12v-bis. Unreachable Docs Pages");
// VitePress fails a dead link, never a page nothing links to: siri-notes-reminders shipped
// through every gate with no sidebar entry and no inbound link (Axiom-lgty). Every page git
// ships must be reachable from the home page, the sidebar and nav, or a site URL that a
// shipped manifest or the repo README names (the Codex manifest's privacy and terms pages).
{
  const shipped = gitListing("docs-unreachable", ["--cached", "--others", "--exclude-standard"]);
  const pages = new Map(
    shipped
      // A tracked file deleted from the working tree is still in the index, and will not ship.
      .filter((f) => /^docs\/.*\.md$/.test(f) && !/^docs\/(?:\.vitepress|public)\//.test(f) && fs.existsSync(path.join(root, f)))
      .map((f) => [f, fs.readFileSync(path.join(root, f), "utf8")]),
  );
  const siteUrls = shipped
    .filter((f) => f === "README.md" || (/(?:^|\/)(?:plugin\.json|marketplace\.json|package\.json)$/.test(f) && !f.includes("node_modules")))
    .flatMap((f) => [...fs.readFileSync(path.join(root, f), "utf8").matchAll(/https:\/\/charleswiltgen\.github\.io\/Axiom(\/[^\s"')\]>]*)?/g)].map((m) => m[1] || "/"));
  const roots = [...sidebarLinkTargets(fs.readFileSync(path.join(root, "docs/.vitepress/config.ts"), "utf8")), ...siteUrls];
  const unreachable = findUnreachablePages(pages, roots);
  for (const page of unreachable) error("docs-unreachable", `${page}: no sidebar entry, manifest URL, or link from a reachable page leads here; link it, or delete it`);
  if (pages.size === 0) error("docs-unreachable", "found no shipped docs pages, so reachability wasn't checked");
  else if (unreachable.length === 0) console.log(`  ✓ all ${pages.size} docs pages are reachable from the home page, sidebar, or a shipped manifest`);
}

heading("12y. Nested Code Fences");
// A ``` block quoted inside a ``` block closes the outer one early under
// CommonMark, which VitePress and the MCP server's parser both follow, and an
// unclosed fence turns the rest of the file into code: ten files rendered or
// parsed wrong this way, three of them docs pages (Axiom-w4d0).
{
  const nested: string[] = [];
  let filesScanned = 0;
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".vitepress" || entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".md")) {   // a dangling editor lock is a link, not a file
        filesScanned++;
        for (const line of nestedFenceViolations(fs.readFileSync(full, "utf8")))
          nested.push(`${path.relative(root, full)}:${line}`);
      }
    }
  };
  // The plugin's markdown, read the way the shared-section check reads it: the content tree
  // from the plugin tree, the rest of the plugin by a walk that follows no link.
  for (const [rel, content] of Object.entries(readPluginMarkdown(pluginDir, pluginTree))) {
    filesScanned++;
    for (const line of nestedFenceViolations(content)) nested.push(`${path.relative(root, path.join(pluginDir, rel))}:${line}`);
  }
  const pluginFiles = filesScanned;
  walk(path.join(root, "docs"));
  const docsFiles = filesScanned - pluginFiles;
  for (const readme of ["README.md", "axiom-mcp/README.md", "axiom-pi/README.md", "tools/README.md"])
    for (const line of nestedFenceViolations(fs.readFileSync(path.join(root, readme), "utf8")))
      nested.push(`${readme}:${line}`);
  if (pluginFiles === 0 || docsFiles === 0) error("nested-fence", `scanned ${pluginFiles} plugin and ${docsFiles} docs markdown files; each must be non-zero`);
  else if (nested.length === 0) console.log(`  ✓ No code fence quotes another of the same width (${pluginFiles} plugin + ${docsFiles} docs files + 4 READMEs)`);
  else for (const v of nested) error("nested-fence", `${v}: a fenced block opens inside one no wider, or a fence is never closed; widen the outer fence (\`\`\`\` around \`\`\`) or close it`);
}

// ── 12j. Doc Count-Marker Parity ──
//
// docs/ pages embed skill/agent/command counts in prose (install.md, index.md,
// xcode-setup.md, …). They drifted for months (184 vs 254, 133 vs 254) because
// set-version.js wrote stats.json/README but never touched these pages. They are
// now auto-maintained via invisible <!--ax:KEY-->N<!--/ax--> markers
// (scripts/doc-stats.js); this gate fails the release if any marker drifts from
// stats.json. statsPath is the same module-level const declared in 12e.

heading("12j. Doc Count-Marker Parity");

if (!fs.existsSync(statsPath)) {
  error("doc-stats-parity", `stats.json not found at ${statsPath} — cannot verify doc count parity`);
} else {
  const docStats = JSON.parse(fs.readFileSync(statsPath, "utf8"));
  const expected = docStatValues(docStats);
  let docDrift = false;
  let markerCount = 0;

  for (const { file: relPath, markers: spec } of DOC_STAT_FILES) {
    const docPath = path.join(root, relPath);
    if (!fs.existsSync(docPath)) {
      error("doc-stats-parity", `${relPath} is listed in DOC_STAT_FILES but missing on disk — fix scripts/doc-stats.js`);
      docDrift = true;
      continue;
    }
    const content = fs.readFileSync(docPath, "utf8");

    // Structural: the file must carry exactly its expected marker multiset —
    // catches a single marker deleted during a reword, not just total removal.
    const problems = checkMarkerSpec(content, spec);
    if (problems.length) {
      error(
        "doc-stats-parity",
        `${relPath} markers don't match spec — ${problems.join("; ")}. Restore them, or update scripts/doc-stats.js.`,
      );
      docDrift = true;
      continue;
    }

    // Value: each marker's number must match the live stats.json.
    for (const { key, value } of extractDocStats(content)) {
      markerCount += 1;
      const want = expected[key as keyof typeof expected];
      if (value !== want) {
        error(
          "doc-stats-parity",
          `${relPath} ${key} count drift: doc says ${value}, stats.json says ${want}. Run: node scripts/set-version.js <current-version>`,
        );
        docDrift = true;
      }
    }
  }

  if (requireExamined("doc-count-markers", "doc count markers", markerCount) && !docDrift) {
    console.log(`  ✓ ${markerCount} doc count markers across ${DOC_STAT_FILES.length} pages match stats.json`);
  }
}

// ── 12k. Pi Install Manifest ──

// The root package.json `pi` manifest is what makes
// `pi install git:github.com/CharlesWiltgen/Axiom` deliver both the skills
// and the axiom-pi extension (pi.skills + pi.extensions). Nothing else
// references those paths, so a moved skills dir or a renamed extension entry
// would silently break the Pi install with no other check catching it.
// Verify each declared path resolves on disk. axiom-aofx.
heading("12k. Pi Install Manifest");
{
  // Existence-only by design: Pi resolves both file and directory entries for
  // pi.skills/pi.extensions, so the guard is "the declared path resolves", not
  // its kind. Loadability of the extension entry is covered by step 17's
  // typecheck against the real Pi types.
  let rootPkg: { pi?: { skills?: string[]; extensions?: string[] } } | undefined;
  try {
    rootPkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  } catch (e: unknown) {
    error("pi-manifest", `could not parse root package.json: ${(e as Error).message}`);
  }
  if (rootPkg) {
    const pi = rootPkg.pi;
    if (!pi || typeof pi !== "object") {
      error("pi-manifest", "root package.json has no `pi` manifest — `pi install git:` won't deliver skills or the extension");
    } else {
      const declared: Array<[kind: string, relPath: string]> = [
        ...(pi.skills ?? []).map((p) => ["pi.skills", p] as [string, string]),
        ...(pi.extensions ?? []).map((p) => ["pi.extensions", p] as [string, string]),
      ];
      if (declared.length === 0) {
        error("pi-manifest", "`pi` manifest declares no skills or extensions");
      }
      const missing = declared.filter(([, relPath]) => !fs.existsSync(path.join(root, relPath)));
      for (const [kind, relPath] of missing) {
        error("pi-manifest", `${kind} path does not resolve: ${relPath}`);
      }
      if (declared.length > 0 && missing.length === 0) {
        console.log(`  ✓ Pi manifest paths resolve (${declared.map(([, p]) => p).join(", ")})`);
      }
    }
  }
  // Every plugin command needs a Pi port (Axiom-muad).
  const pluginCommands = pluginTree.commands.map((command) => command.name);
  const piCommandErrors = validatePiCommands(pluginCommands, PI_COMMANDS.map((c) => c.name));
  for (const msg of piCommandErrors) error("pi-commands", msg);
  if (piCommandErrors.length === 0) {
    console.log(`  ✓ ${pluginCommands.length} plugin commands each have a Pi port`);
  }

  // Pi runs a bare `npm install --omit=dev` in its clone. --omit=dev skips
  // INSTALLING devDependencies but npm still RESOLVES the whole graph, so a
  // devDependency peer conflict aborts the install before Axiom — which declares
  // no runtime dependencies at all — delivers anything. That is GH #54: a
  // vitepress/vitepress-plugin-mermaid peer clash broke the documented
  // `pi install git:` command for every user while CI stayed green, because CI
  // passed --legacy-peer-deps. Same silent-Pi-breakage class as the path check
  // above, so it is gated in the same step.
  if (process.argv.slice(2).includes("--static")) {
    console.log("  ⊘ Skipped (--static: needs the npm registry)");
  } else {
    // Bounded: npm's own retry defaults mean an unreachable-but-not-refusing
    // registry never returns on its own. Measured against a black-holed address,
    // the unbounded call was still running at 100 s and had to be killed — a
    // release gate that hangs is worse than one that fails.
    const npmDryRunTimeoutMs = 120_000;
    try {
      const probe = await runNpmDryRun(root, { timeoutMs: npmDryRunTimeoutMs });
      if (probe.status === 0 && !probe.timedOut && !probe.errorCode) {
        console.log("  ✓ `npm install --omit=dev` resolves — Pi's install path is clear");
      } else {
        const launchOutput = probe.errorCode === "ENOENT"
          ? "npm: command not found"
          : probe.errorCode ? `npm error code ${probe.errorCode}` : "";
        const out = `${probe.stderr}\n${probe.stdout}\n${launchOutput}`;
        const kind = classifyNpmFailure(out, { timedOut: probe.timedOut });
        const npmCode = npmErrorCode(out);
        if (kind === "network") {
          console.log(
            probe.timedOut
              ? `  ⊘ Skipped (npm --dry-run exceeded ${npmDryRunTimeoutMs / 1000}s — registry unreachable?)`
              : `  ⊘ Skipped (could not reach the npm registry${npmCode ? `: ${npmCode}` : ""})`,
          );
        } else if (kind === "environment") {
          console.log(`  ⊘ Skipped (npm could not run here${npmCode ? `: ${npmCode}` : " — is npm on PATH?"})`);
        } else {
          error(
            "pi-manifest",
            npmCode === "ENOBUFS"
              ? "`npm install --omit=dev --dry-run` printed more than the 1 MiB this gate captures, so npm's own error code (printed last) may be lost; run it by hand to see whether the dependency graph resolves."
              : `root dependency graph does not resolve: \`npm install --omit=dev\` failed${npmCode ? ` with ${npmCode}` : ""}, so \`pi install git:\` aborts before installing anything (GH #54). For a peer conflict use a narrow \`overrides\` entry — --legacy-peer-deps only hides it from this gate.`,
          );
        }
      }
    } catch (failure: unknown) {
      error("pi-manifest", failure instanceof Error ? failure.message : "npm dry-run execution failed");
    }
  }
}

// ── 12l. Codex Hooks Fidelity ──

// The Codex variant ports Axiom's Claude Code lifecycle hooks (bd axiom-25ll).
// 12f checks that axiom-codex/ matches a fresh render, which proves the hooks were
// copied as the build copies them but not that the build is right. This gate
// independently re-derives what the Codex hooks.json
// MUST contain — event coverage from the source manifest minus the documented
// exclusions, plus schema/portability invariants — and verifies the copied scripts
// are byte-identical to source. Sibling to 12f/g/h.
heading("12l. Codex Hooks Fidelity");
{
  const srcHooksDir = path.join(pluginDir, "hooks");
  const codexHooksDir = path.join(root, "axiom-codex/hooks");
  const srcHooksPath = path.join(srcHooksDir, "hooks.json");
  const codexHooksPath = path.join(codexHooksDir, "hooks.json");

  if (!fs.existsSync(codexHooksPath)) {
    error("codex-hooks", "axiom-codex/hooks/hooks.json missing — run: npm run build:codex");
  } else {
    type HookEntry = { type?: string; command?: string };
    type HookGroup = { matcher?: string; hooks?: HookEntry[] };
    type HooksManifest = { hooks?: Record<string, HookGroup[]> };
    const src = JSON.parse(fs.readFileSync(srcHooksPath, "utf8")) as HooksManifest;
    const emitted = JSON.parse(fs.readFileSync(codexHooksPath, "utf8")) as HooksManifest;

    // (1) Event coverage. A source event survives into Codex iff at least one of
    // its groups can fire there (see codexFires). Re-derived
    // from the source manifest rather than by calling translateHooksToCodex(), so a
    // translator *logic* regression is caught. (The shared exclusion constants are the
    // one common dependency — check (2b) below backstops that vector.)
    // A group Codex gets: its matcher names a Codex tool, and at least one of its
    // commands runs a script the Codex build ships.
    const codexFires = (g: HookGroup) =>
      (g.matcher === undefined || !UNSUPPORTED_TOOL_MATCHERS.has(g.matcher)) &&
      !((g.hooks ?? []).length > 0 && (g.hooks ?? []).every((h) =>
        [...CODEX_EXCLUDED_HOOK_SCRIPTS].some((s) => (h.command ?? "").includes(`/hooks/${s}"`)),
      ));
    const expectedEvents = Object.entries(src.hooks ?? {})
      .filter(([event]) => !UNSUPPORTED_EVENTS.has(event))
      .filter(([, groups]) => groups.some(codexFires))
      .map(([event]) => event)
      .sort();
    const emittedEvents = Object.keys(emitted.hooks ?? {}).sort();
    if (JSON.stringify(expectedEvents) !== JSON.stringify(emittedEvents)) {
      error(
        "codex-hooks",
        `event coverage drift — expected [${expectedEvents.join(", ")}], emitted [${emittedEvents.join(", ")}]. Run: npm run build:codex`,
      );
    } else if (requireExamined("codex-hooks", "source hook events", expectedEvents.length)) {
      console.log(`  ✓ Codex hook events match source minus exclusions (${emittedEvents.join(", ")})`);
    }

    // (1b) Group/command survival. Event-key equality alone is vacuous: if a firable
    // group is dropped from an event that survives via another group, check (1)
    // stays green. So assert every
    // source group Codex CAN fire reappears under its event with its commands present
    // (PLUGIN_ROOT-rewritten). matcher is stripped on matcherless events.
    let groupsOk = true;
    for (const [event, groups] of Object.entries(src.hooks ?? {})) {
      if (UNSUPPORTED_EVENTS.has(event)) continue;
      for (const g of groups) {
        if (!codexFires(g)) continue;
        const wantMatcher =
          g.matcher !== undefined && !MATCHERLESS_EVENTS.has(event) ? g.matcher : undefined;
        const emittedGroup = (emitted.hooks?.[event] ?? []).find((eg) => eg.matcher === wantMatcher);
        if (!emittedGroup) {
          error("codex-hooks", `${event} group (matcher=${wantMatcher ?? "none"}) missing from emitted Codex hooks`);
          groupsOk = false;
          continue;
        }
        const emittedCmds = new Set((emittedGroup.hooks ?? []).map((h) => h.command));
        for (const h of g.hooks ?? []) {
          const want = `AXIOM_HARNESS=codex ${(h.command ?? "").replaceAll("CLAUDE_PLUGIN_ROOT", "PLUGIN_ROOT")}`;
          if (!emittedCmds.has(want)) {
            error("codex-hooks", `${event} command dropped from emitted Codex hooks: ${want}`);
            groupsOk = false;
          }
        }
      }
    }
    if (groupsOk) {
      console.log("  ✓ Every firable source hook group survives into Codex");
    }

    // (2) Schema + harness-portability invariants on every emitted entry, and
    // collect the scripts each command references for the copy check below.
    let schemaOk = true;
    const referencedScripts = new Set<string>();
    for (const [event, groups] of Object.entries(emitted.hooks ?? {})) {
      if (UNSUPPORTED_EVENTS.has(event)) {
        error("codex-hooks", `${event} is emitted but Codex firing it is unverified`);
        schemaOk = false;
      }
      for (const g of groups) {
        if (g.matcher !== undefined && MATCHERLESS_EVENTS.has(event)) {
          error("codex-hooks", `${event} carries a matcher Codex rejects on this event: ${g.matcher}`);
          schemaOk = false;
        }
        if (g.matcher !== undefined && UNSUPPORTED_TOOL_MATCHERS.has(g.matcher)) {
          error("codex-hooks", `${event} group uses a matcher with no Codex tool: ${g.matcher}`);
          schemaOk = false;
        }
        for (const h of g.hooks ?? []) {
          if (h.type !== "command" || typeof h.command !== "string") {
            error("codex-hooks", `${event} has a non-command or malformed hook entry`);
            schemaOk = false;
            continue;
          }
          if (h.command.includes("CLAUDE_PLUGIN_ROOT")) {
            error("codex-hooks", `${event} command still references CLAUDE_PLUGIN_ROOT (should be PLUGIN_ROOT)`);
            schemaOk = false;
          }
          if (h.command.includes("TOOL_INPUT_")) {
            error("codex-hooks", `${event} command reads a $TOOL_INPUT_* env var — Codex delivers tool_input on stdin only`);
            schemaOk = false;
          }
          const ref = h.command.match(/\$\{PLUGIN_ROOT\}\/hooks\/([A-Za-z0-9._-]+)/);
          if (ref) referencedScripts.add(ref[1]);
          if (ref && CODEX_EXCLUDED_HOOK_SCRIPTS.has(ref[1])) {
            error("codex-hooks", `${event} runs ${ref[1]}, which the Codex build excludes (CODEX_EXCLUDED_HOOK_SCRIPTS)`);
            schemaOk = false;
          }
        }
      }
    }
    const emittedHookCommands = Object.values(emitted.hooks ?? {}).flat().flatMap((g) => g.hooks ?? []).length;
    if (requireExamined("codex-hooks", "emitted hook commands", emittedHookCommands) && schemaOk) {
      console.log(`  ✓ ${emittedHookCommands} emitted hooks pass schema + portability invariants (PLUGIN_ROOT, stdin tool_input, valid matchers)`);
    }

    // (2b) Backstop for the shared-exclusion blind spot: checks (1) and (1b) derive their
    // expectations from the exclusion sets the translator uses, so a hook dropped by adding
    // it to CODEX_EXCLUDED_HOOK_SCRIPTS passes them. The doctor's HANDLERS list is kept
    // separately, so the emitted hooks must run exactly the scripts it expects.
    const doctorHandlers = Object.keys(CODEX_DOCTOR_HANDLERS).sort();
    const emittedHandlers = [...referencedScripts].sort();
    if (JSON.stringify(doctorHandlers) !== JSON.stringify(emittedHandlers)) {
      error("codex-hooks", `Codex hooks run [${emittedHandlers.join(", ")}] but the doctor expects [${doctorHandlers.join(", ")}] (scripts/codex-doctor.mjs HANDLERS)`);
    } else {
      console.log(`  ✓ Codex hooks run exactly the doctor's handlers (${emittedHandlers.join(", ")})`);
    }

    // (3) Script copy fidelity. Every referenced script must be present in the
    // Codex hooks dir; every source script that should ship (shouldCopyHookScript,
    // incl. transitive deps) must be byte-identical there; every excluded script
    // (e.g. crash-route, no Codex Read tool) must be absent.
    let copyOk = true;
    for (const s of referencedScripts) {
      if (!fs.existsSync(path.join(codexHooksDir, s))) {
        error("codex-hooks", `hooks.json references a script that was not copied: ${s}`);
        copyOk = false;
      }
    }
    let copiedChecked = 0;
    for (const file of fs.readdirSync(srcHooksDir)) {
      if (!shouldCopyHookScript(file)) continue;
      copiedChecked++;
      const codexScript = path.join(codexHooksDir, file);
      if (!fs.existsSync(codexScript)) {
        error("codex-hooks", `expected hook script not copied to Codex variant: ${file}. Run: npm run build:codex`);
        copyOk = false;
      } else if (
        fs.readFileSync(codexScript, "utf8") !== fs.readFileSync(path.join(srcHooksDir, file), "utf8")
      ) {
        error("codex-hooks", `copied hook script drifted from source: ${file}. Run: npm run build:codex`);
        copyOk = false;
      }
    }
    for (const s of CODEX_EXCLUDED_HOOK_SCRIPTS) {
      if (fs.existsSync(path.join(codexHooksDir, s))) {
        error("codex-hooks", `excluded hook script was copied into Codex variant: ${s}`);
        copyOk = false;
      }
    }
    if (requireExamined("codex-hooks", "copied hook scripts", copiedChecked) && copyOk) {
      console.log(`  ✓ ${copiedChecked} hook scripts copied byte-identical; ${CODEX_EXCLUDED_HOOK_SCRIPTS.size} excluded script(s) absent`);
    }
  }
}

// ── 12m. Codex Marketplace Manifest ──

// Codex installs plugins from a MARKETPLACE: `codex plugin marketplace add <repo>`
// then `codex plugin add axiom@axiom-marketplace`. That needs a manifest at the repo
// root `.agents/plugins/marketplace.json` pointing at the built plugin — Codex reads it
// at the marketplace/clone root. Without it the Codex variant ships but is
// uninstallable (bd axiom-adzg). This gate keeps the manifest present and in sync with
// the plugin it targets.
heading("12m. Codex Marketplace Manifest");
{
  const mfPath = path.join(root, ".agents/plugins/marketplace.json");
  if (!fs.existsSync(mfPath)) {
    error(
      "codex-marketplace",
      "missing .agents/plugins/marketplace.json — Codex users cannot install axiom-codex",
    );
  } else {
    type MarketplacePlugin = { name?: string; source?: { path?: string } };
    type Marketplace = { name?: string; plugins?: MarketplacePlugin[] };
    let mf: Marketplace | undefined;
    try {
      mf = JSON.parse(fs.readFileSync(mfPath, "utf8")) as Marketplace;
    } catch (e: unknown) {
      error("codex-marketplace", `.agents/plugins/marketplace.json is not valid JSON: ${(e as Error).message}`);
    }
    if (mf) {
      // The marketplace name is load-bearing: the documented install command is
      // `codex plugin add axiom@axiom-marketplace`. If it drifts, install breaks.
      if (mf.name !== "axiom-marketplace") {
        error(
          "codex-marketplace",
          `marketplace name "${mf.name}" != "axiom-marketplace" — install command would change to: codex plugin add axiom@${mf.name}`,
        );
      }
      const plugins = Array.isArray(mf.plugins) ? mf.plugins : [];
      const entry = plugins.find((p) => p?.name === "axiom");
      if (!entry) {
        const names = plugins.map((p) => p?.name).filter(Boolean).join(", ") || "none";
        error("codex-marketplace", `marketplace.json lists no plugin named "axiom" (found: ${names})`);
      } else if (typeof entry.source?.path !== "string") {
        error("codex-marketplace", "axiom plugin entry has no source.path");
      } else {
        const srcPath = entry.source.path;
        const pluginJsonPath = path.join(root, srcPath, ".codex-plugin/plugin.json");
        if (!fs.existsSync(pluginJsonPath)) {
          error(
            "codex-marketplace",
            `source.path "${srcPath}" does not resolve to a Codex plugin (no .codex-plugin/plugin.json). Run: npm run build:codex`,
          );
        } else {
          let pjName: string | undefined;
          try {
            pjName = (JSON.parse(fs.readFileSync(pluginJsonPath, "utf8")) as { name?: string }).name;
          } catch (e: unknown) {
            error("codex-marketplace", `${srcPath}/.codex-plugin/plugin.json is not valid JSON: ${(e as Error).message}`);
          }
          if (pjName !== undefined && pjName !== entry.name) {
            error(
              "codex-marketplace",
              `marketplace plugin name "${entry.name}" != plugin.json name "${pjName}" — the install selector would be wrong`,
            );
          } else if (pjName !== undefined) {
            console.log(
              `  ✓ Codex marketplace manifest points axiom → ${srcPath}; plugin.json name matches (install: codex plugin add axiom@${mf.name})`,
            );
          }
        }
      }
    }
    // The git-install path (`codex plugin marketplace add CharlesWiltgen/Axiom`)
    // clones the COMMITTED tree, so the manifest and the plugin's hooks must be
    // git-tracked — fs.existsSync above only sees the working tree. Warn (not error)
    // because committing is a release step done outside this gate.
    if (gitStatus.gitAvailable) {
      for (const rel of [".agents/plugins/marketplace.json", "axiom-codex/hooks/hooks.json"]) {
        try {
          execSync(`git ls-files --error-unmatch "${rel}"`, { cwd: root, stdio: "pipe" });
        } catch {
          warn(
            "codex-marketplace",
            `${rel} is untracked — commit it, or the GitHub install path ships without it`,
          );
        }
      }
    }
  }
}

// ── 12n. Noise-Rule Contract Parity ──

// The crash tool emits noise_flags[].{class,deprioritize_safety}, but nothing in
// the tool reads the safety back, so the only thing tying its values to the skill's
// noise-class table (which is what an LLM reads to interpret the output) was a
// maintainer remembering to edit both. Axiom-pfp changed one safety value and had
// to hand-check the table; Axiom-417 asked for this gate. It ASSERTS, never
// generates: the table's Action column is editorial guidance the tool must not own.
//
// The rules come from the SHIPPED binary (`axsym triage --noise-rules`, a hidden
// flag), not from source: axsym's source is private, and what ships is what the
// table must describe (ADR-006).
//
// Second half: the three standing notes carry the do-not-close-on-shape
// warnings. triage-analyzer.md inlines them because axiom-shipping (which owns
// production-triage.md) was excluded from the Codex build, so a cross-reference
// there dangled and dropped exactly the safety text (Axiom-dtq). Inlining trades a
// dangling pointer for a drift risk; this check pays that off.
//
// axiom-shipping SHIPS to Codex as of Axiom-ky1, so the dangling-pointer half of
// that rationale is gone — Axiom-dtq treated the symptom, and the root cause was an
// inherited suite exclusion nobody re-examined. Keep the inlining anyway: safety
// text is worth carrying at the point of use, and this gate keeps the copies honest.
heading("12n. Noise-Rule Contract Parity");
{
  const axsymPath = path.join(pluginDir, "tools/axsym");
  const triageSkillPath = path.join(
    root,
    ".claude-plugin/plugins/axiom/skills/axiom-shipping/skills/production-triage.md",
  );
  const triageAgentPath = path.join(
    root,
    ".claude-plugin/plugins/axiom/agents/triage-analyzer.md",
  );

  if (!fs.existsSync(axsymPath) || !fs.existsSync(triageSkillPath)) {
    // Both are committed; a missing one is a rename this check didn't follow.
    error("triage-noise", "plugins/axiom/tools/axsym or production-triage.md is missing, so noise-class parity wasn't checked; update the paths here");
  } else if (process.platform !== "darwin") {
    warn("triage-noise", "axsym runs only on macOS, so noise-class parity wasn't checked on this platform");
  } else {
    const skillSrc = fs.readFileSync(triageSkillPath, "utf8");

    const shippedRules = new Map<string, string>();
    let rulesRead = false;
    try {
      const listed = JSON.parse(execFileSync(axsymPath, ["triage", "--noise-rules"], {
        encoding: "utf8",
        timeout: 10_000,
        stdio: ["ignore", "pipe", "pipe"],
      }));
      for (const rule of Array.isArray(listed?.noise_rules) ? listed.noise_rules : []) {
        if (typeof rule?.class === "string" && typeof rule?.deprioritize_safety === "string") {
          shippedRules.set(rule.class, rule.deprioritize_safety);
        }
      }
      rulesRead = true;
    } catch (err) {
      const stderr = String((err as { stderr?: unknown }).stderr ?? "").trim();
      error("noise-parity", `could not read the noise rules from the shipped axsym (triage --noise-rules): ${(err as Error).message.split("\n")[0]}${stderr ? ` — ${stderr}` : ""}`);
    }

    // Table rows look like: | `class` | Meaning | deprioritize safety | Action |
    const tableRows = new Map<string, string>();
    for (const line of skillSrc.split("\n")) {
      const m = line.match(/^\|\s*`([a-z0-9_]+)`\s*\|[^|]*\|\s*([a-z]+)\s*\|/);
      if (m) tableRows.set(m[1], m[2]);
    }

    if (!rulesRead) {
      // Reported above.
    } else if (shippedRules.size === 0) {
      error("noise-parity", "the shipped axsym listed no noise rules (triage --noise-rules), so noise-class parity wasn't checked");
    } else {
      let mismatches = 0;
      for (const [cls, safety] of shippedRules) {
        const documented = tableRows.get(cls);
        if (documented === undefined) {
          error("noise-parity", `noise class "${cls}" is emitted by axsym but has no row in the production-triage.md noise-class table`);
          mismatches++;
        } else if (documented !== safety) {
          error("noise-parity", `noise class "${cls}": axsym emits deprioritize_safety "${safety}" but the noise-class table documents "${documented}"`);
          mismatches++;
        }
      }
      for (const cls of tableRows.keys()) {
        if (!shippedRules.has(cls)) {
          error("noise-parity", `the noise-class table documents "${cls}", but no axsym rule emits it`);
          mismatches++;
        }
      }
      if (requireExamined("triage-noise", "axsym noise classes", shippedRules.size) && mismatches === 0) {
        console.log(`  ✓ ${shippedRules.size} axsym noise classes match the production-triage.md table (class + deprioritize_safety)`);
      }
    }

    // Standing notes: the skill states them as **Standing note for `x`:** "…";
    // the agent inlines them as > **`x`:** "…". Compare the quoted body.
    if (!fs.existsSync(triageAgentPath)) {
      error("triage-notes", "agents/triage-analyzer.md is missing, so standing-note parity wasn't checked; update the path here");
    } else {
      const agentSrc = fs.readFileSync(triageAgentPath, "utf8");
      const quoted = (src: string, re: RegExp): string | undefined =>
        src.match(re)?.[1]?.trim();
      let noteMismatches = 0;
      let notesChecked = 0;
      for (const cls of ["third_party_or_system_only", "anr_suspension_false_positive", "fixed_in_newer_build"]) {
        const inSkill = quoted(skillSrc, new RegExp(`\\*\\*Standing note for \`${cls}\`:\\*\\*[^"]*"([\\s\\S]*?)"\\s*(?:\\n|$)`));
        const inAgent = quoted(agentSrc, new RegExp(`>\\s*\\*\\*\`${cls}\`:\\*\\*\\s*"([\\s\\S]*?)"\\s*(?:\\n|$)`));
        if (!inSkill) {
          error("noise-parity", `standing note for "${cls}" not found in production-triage.md`);
          noteMismatches++;
        } else if (!inAgent) {
          error("noise-parity", `standing note for "${cls}" is not inlined in triage-analyzer.md — Codex ships the agent without axiom-shipping, so a cross-reference there drops the warning`);
          noteMismatches++;
        } else if (inSkill !== inAgent) {
          error("noise-parity", `standing note for "${cls}" has drifted between production-triage.md and triage-analyzer.md`);
          noteMismatches++;
        } else {
          notesChecked++;
        }
      }
      if (noteMismatches === 0) {
        console.log(`  ✓ ${notesChecked} standing notes inlined in triage-analyzer.md match production-triage.md verbatim`);
      }
    }
  }
}

// ── 12o. Codex Pointer Resolution ──

// Every "see `axiom-suite (skills/file.md)`" pointer inside the EMITTED Codex tree
// must resolve to a file the build actually wrote, and every `axiom-verb-*` skill
// name it cites must be a directory that exists.
//
// This is the gate for Axiom-ky1. Suite-level exclusion had been aiming 41 pointers
// at files the build never wrote — axiom-tools' entry was inherited from a suite
// that held only discipline text and never re-examined after five tool references
// landed in it. Nothing detected that, because both halves looked locally correct:
// the source cross-reference is valid, and the exclusion list is valid; only the
// emitted tree shows the break. Check the artifact, not the inputs.
heading("12o. Codex Pointer Resolution");
{
  const codexSkills = path.join(root, "axiom-codex/skills");
  const trackedCodexMd = trackedCount(/^axiom-codex\/skills\/.+\.md$/);
  if (!fs.existsSync(codexSkills)) {
    // The Codex variant is committed, so a missing tree is broken, not unbuilt.
    if (trackedCodexMd > 0) error("codex-pointers", "axiom-codex/skills is tracked but missing, so pointers weren't checked");
    else console.log("  ⊘ axiom-codex not built — skipped");
  } else {
    const suiteDirs = new Set(fs.readdirSync(codexSkills));
    const mdFiles: string[] = [];
    (function walk(dir: string): void {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith(".md")) mdFiles.push(p);
      }
    })(codexSkills);

    let subPointers = 0;
    let namePointers = 0;
    const unresolved = new Map<string, number>();
    const bump = (k: string) => unresolved.set(k, (unresolved.get(k) ?? 0) + 1);

    for (const f of mdFiles) {
      const text = fs.readFileSync(f, "utf8");
      for (const m of text.matchAll(/(axiom-[a-z0-9-]+)\s*[(/]\s*skills\/([a-z0-9._-]+\.md)/gi)) {
        subPointers++;
        if (!fs.existsSync(path.join(codexSkills, m[1], "skills", m[2]))) {
          bump(`${m[1]}/skills/${m[2]}`);
        }
      }
      for (const m of text.matchAll(
        /`(axiom-(?:audit|analyze|scan|fix|test|run|debug|profile|validate|resolve|implement|optimize|modernize|health)[a-z0-9-]*)`/g,
      )) {
        namePointers++;
        if (!suiteDirs.has(m[1])) bump(m[1]);
      }
    }

    // Bare agent names and /axiom: commands. Neither exists on Codex, and neither
    // carries the `axiom-` prefix the pointer regexes above key on — so the original
    // 12o passed a tree whose PRIMARY invoke instructions ("Launch `build-fixer`
    // agent or `/axiom:fix-build`") all dangled, while every cross-reference
    // resolved. Check the instruction, not just the citation.
    const sourceAgents = new Set(pluginTree.agents.map((agent) => agent.name));
    for (const f of mdFiles) {
      const text = fs.readFileSync(f, "utf8");
      for (const m of text.matchAll(/Launch `([a-z0-9-]+)` agent/g)) {
        if (sourceAgents.has(m[1])) {
          bump(`Launch \`${m[1]}\` agent (no agents on Codex; use ${agentToSkillName(m[1])})`);
        }
      }
      for (const m of text.matchAll(/`\/axiom:[a-z0-9 -]+`(?! \(Claude Code only\))/g)) {
        bump(`${m[0]} (Codex ships no /axiom: commands)`);
      }
    }

    // build-codex strips every MCP-only clients note; one that survives is in a form
    // stripMcpClientNotes does not know, so nothing stripped or checked it.
    for (const f of mdFiles) {
      if (fs.readFileSync(f, "utf8").includes("MCP-only clients:")) {
        error("codex-mcp-notes", `${path.relative(root, f)} still carries an MCP-only clients note in a form stripMcpClientNotes does not recognize`);
      }
    }

    if (unresolved.size > 0) {
      for (const [target, count] of [...unresolved].sort((a, b) => b[1] - a[1])) {
        error(
          "codex-pointers",
          `${count} Codex pointer(s) target "${target}", which the build never emitted — withhold the pointer or ship the target`,
        );
      }
    } else if (requireExamined("codex-pointers", "emitted Codex markdown files", mdFiles.length, trackedCodexMd)) {
      console.log(
        `  ✓ ${subPointers} sub-skill pointers + ${namePointers} skill-name references resolve across ${mdFiles.length} emitted Codex files`,
      );
    }
  }
}

// ── 12q. Command Invocation Policy (Claude Code) ──

// Every /axiom:* command must be user-invoked only. They are escape hatches and
// actions, not routing surfaces — the 27 routers do the routing.
//
// ask.md and status.md were missing the key (found 2026-08-15). /axiom:ask is the
// worst case: 7.5 KB listing all 26 routers, so a model invocation loads the whole
// routing table to redo routing the routers already did, and competes with the very
// routers it exists to backstop. ask.md is GENERATED from
// scripts/templates/ask.md.template, so the template is checked too — fixing only
// the output would regress on the next version bump.
heading("12q. Command Invocation Policy");
{
  const cmdDir = path.join(root, ".claude-plugin/plugins/axiom/commands");
  const template = path.join(root, "scripts/templates/ask.md.template");
  let checked = 0;
  let missing = 0;

  const hasKey = (p: string): boolean => {
    const fm = fs.readFileSync(p, "utf8").split("---")[1] ?? "";
    return /^\s*disable-model-invocation:\s*true\s*$/m.test(fm);
  };

  if (!fs.existsSync(cmdDir)) {
    error("command-policy", "commands/ not found, so the invocation policy wasn't checked");
  } else {
    for (const { file: f } of pluginTree.commands) {
      if (hasKey(path.join(cmdDir, f))) {
        checked++;
      } else {
        error("command-policy", `commands/${f} lacks disable-model-invocation: true — Claude could invoke it unprompted`);
        missing++;
      }
    }
    if (fs.existsSync(template) && !hasKey(template)) {
      error("command-policy", "scripts/templates/ask.md.template lacks disable-model-invocation: true — the next version bump would regenerate ask.md without it");
      missing++;
    }
    if (requireExamined("command-policy", "commands", checked + missing, trackedCount(/^\.claude-plugin\/plugins\/axiom\/commands\/[^/]+\.md$/)) && missing === 0) {
      console.log(`  ✓ all ${checked} commands are user-invoked only (template included)`);
    }
  }
}

// ── 12r. Cursor Generated Distribution ──
//
// Cursor installs from a repository-root marketplace and a nested plugin root.
// Re-render in memory and compare every byte so a stale generated tree, a changed
// report hash, or a source-file mtime quirk cannot bypass the release gate.
heading("12r. Cursor Generated Distribution");
{
  const cursorRoot = path.join(root, "axiom-cursor");
  const cursorMarketplacePath = path.join(root, ".cursor-plugin", "marketplace.json");
  type CursorDiskFile = { content: Buffer; mode: number };
  const readTree = (directory: string): Map<string, CursorDiskFile> => {
    const files = new Map<string, CursorDiskFile>();
    const walk = (current: string, prefix: string): void => {
      const stat = fs.lstatSync(current);
      if (stat.isSymbolicLink()) throw new Error(`symlinked generated directory: ${current}`);
      if (!stat.isDirectory()) throw new Error(`generated path is not a directory: ${current}`);
      for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => compareCursorPaths(a.name, b.name))) {
        const absolute = path.join(current, entry.name);
        const relative = path.posix.join(prefix, entry.name);
        const entryStat = fs.lstatSync(absolute);
        if (entryStat.isSymbolicLink()) throw new Error(`symlinked generated file: ${relative}`);
        if (entryStat.isDirectory()) walk(absolute, relative);
        else if (entryStat.isFile()) files.set(relative, { content: fs.readFileSync(absolute), mode: entryStat.mode & 0o777 });
        else throw new Error(`unsupported generated entry: ${relative}`);
      }
    };
    walk(directory, "");
    return files;
  };
  try {
    if (!fs.existsSync(cursorMarketplacePath) || !fs.existsSync(cursorRoot)) {
      throw new Error("generated marketplace or nested plugin root is missing — run: npm run build:cursor");
    }
    const expected = renderCursorDistribution(root, { profile: "full" });
    const actual = readTree(cursorRoot);
    const expectedFiles = new Map(expected.plugin);
    const added = [...actual.keys()].filter((file) => !expectedFiles.has(file)).sort(compareCursorPaths);
    const removed = [...expectedFiles.keys()].filter((file) => !actual.has(file)).sort(compareCursorPaths);
    const changed = [...expectedFiles.keys()].filter((file) => {
      const disk = actual.get(file);
      const rendered = expectedFiles.get(file)!;
      return !disk || disk.mode !== 0o644 || !disk.content.equals(Buffer.from(rendered.content, "utf8"));
    }).sort(compareCursorPaths);
    const marketplaceStat = fs.lstatSync(cursorMarketplacePath);
    if (marketplaceStat.isSymbolicLink() || !marketplaceStat.isFile()) {
      throw new Error("generated marketplace is not a regular file");
    }
    const marketplaceMode = marketplaceStat.mode & 0o777;
    const marketplaceActual = fs.readFileSync(cursorMarketplacePath);
    if (marketplaceMode !== 0o644 || !marketplaceActual.equals(Buffer.from(expected.marketplace.content, "utf8"))) {
      changed.push("marketplace.json");
      changed.sort(compareCursorPaths);
    }
    if (added.length || removed.length || changed.length) {
      error("cursor-staleness", `generated Cursor output differs from a full render (added: ${added.join(", ") || "none"}; removed: ${removed.join(", ") || "none"}; changed: ${changed.join(", ") || "none"}). Run: npm run build:cursor`);
    } else {
      console.log(`  ✓ Cursor output matches deterministic full render (${expectedFiles.size} plugin files + marketplace)`);
    }

    const marketplace = JSON.parse(marketplaceActual.toString("utf8")) as { plugins?: Array<{ name?: string; source?: string }> };
    const entry = marketplace.plugins?.find((plugin) => plugin.name === "axiom");
    if (!entry || entry.source !== "./axiom-cursor") {
      error("cursor-marketplace", "marketplace must resolve axiom from nested source ./axiom-cursor");
    } else if (path.resolve(root, entry.source) !== cursorRoot) {
      error("cursor-marketplace", "marketplace nested source does not resolve to axiom-cursor");
    }
    const plugin = JSON.parse(actual.get(".cursor-plugin/plugin.json")!.content.toString("utf8")) as { name?: string; mcpServers?: unknown };
    if (plugin.name !== "axiom" || "mcpServers" in plugin || !actual.has("mcp.json")) {
      error("cursor-marketplace", "Cursor plugin must be named axiom, omit plugin mcpServers, and provide plugin-root mcp.json");
    }

    const count = (prefix: string, suffix: string) => [...actual.keys()].filter((file) => file.startsWith(prefix) && file.endsWith(suffix)).length;
    const canonicalManifest = JSON.parse(fs.readFileSync(path.join(pluginDir, "claude-code.json"), "utf8")) as { commands?: unknown[] };
    const canonicalRouters = pluginTree.suites.map((suite) => suite.name);
    const canonicalAgents = pluginTree.agents.map((agent) => agent.name);
    const canonicalCommands = (canonicalManifest.commands ?? [])
      .map((entry) => path.posix.basename(String(entry), ".md"));
    if (
      count("skills/", "/SKILL.md") !== canonicalRouters.length
      || count("agents/", ".md") !== canonicalAgents.length
      || count("commands/", ".md") !== canonicalCommands.length
    ) {
      error("cursor-inventory", `Cursor component totals drifted from the canonical tree (skills ${count("skills/", "/SKILL.md")}/${canonicalRouters.length}, agents ${count("agents/", ".md")}/${canonicalAgents.length}, commands ${count("commands/", ".md")}/${canonicalCommands.length})`);
    }
    const mcp = JSON.parse(actual.get("mcp.json")!.content.toString("utf8"));
    const hooks = JSON.parse(actual.get("hooks/hooks.json")!.content.toString("utf8"));
    if (mcp?.mcpServers?.axiom?.command !== "npx" || JSON.stringify(mcp?.mcpServers?.axiom?.args) !== JSON.stringify(["-y", "axiom-mcp"]) || !hooks?.hooks?.sessionStart || !hooks?.hooks?.postToolUse) {
      error("cursor-hooks-mcp", "Cursor MCP or native hook manifest no longer matches the required release contract");
    }
    const disposition = JSON.parse(actual.get("reports/capability-disposition.json")!.content.toString("utf8"));
    const exactStrings = (left: unknown, right: readonly string[]): boolean =>
      Array.isArray(left)
      && left.every((value) => typeof value === "string")
      && new Set(left).size === left.length
      && [...left].sort(compareCursorPaths).join("\0") === [...right].sort(compareCursorPaths).join("\0");
    const routerNames = [...actual.keys()]
      .filter((file) => file.startsWith("skills/") && file.endsWith("/SKILL.md"))
      .map((file) => file.split("/")[1]);
    const agentNames = [...actual.keys()]
      .filter((file) => file.startsWith("agents/") && file.endsWith(".md"))
      .map((file) => path.basename(file, ".md"));
    const commandNames = [...actual.keys()]
      .filter((file) => file.startsWith("commands/") && file.endsWith(".md"))
      .map((file) => path.basename(file, ".md"));
    const routerRows = Array.isArray(disposition.routerDispositions) ? disposition.routerDispositions : [];
    const agentRows = Array.isArray(disposition.agentDispositions) ? disposition.agentDispositions : [];
    const commandRows = Array.isArray(disposition.commandDispositions) ? disposition.commandDispositions : [];
    const hookRows = Array.isArray(disposition.hookDispositions) ? disposition.hookDispositions : [];
    const expectedGlobalHookIds = [
      "global:global:PostToolUse:Bash",
      "global:global:PostToolUseFailure:Bash",
      "global:global:PreToolUse:Read",
      "global:global:SessionStart:*",
      "global:global:SubagentStart:*",
      "global:global:UserPromptSubmit:*",
    ];
    const capabilityOkay = disposition.routers === canonicalRouters.length
      && disposition.agents === canonicalAgents.length
      && disposition.commands === canonicalCommands.length
      && Number.isSafeInteger(disposition.excludedMirrors)
      && disposition.excludedMirrors >= 0
      && Array.isArray(disposition.authorityExpansions)
      && exactStrings(routerNames, canonicalRouters)
      && exactStrings(agentNames, canonicalAgents)
      && exactStrings(commandNames, canonicalCommands.map((name) => `axiom-${name}`))
      && exactStrings(disposition.authorityExpansions.map((row: { agent?: unknown }) => row.agent), canonicalAgents)
      && Object.keys(disposition.dispositions ?? {}).length === expectedGlobalHookIds.length
      && exactStrings(routerRows.map((row: { name?: unknown }) => row.name), canonicalRouters)
      && routerRows.every((row: { disposition?: unknown; listedInCanonicalManifest?: unknown }) =>
        row.disposition === "generated-native-skill" && typeof row.listedInCanonicalManifest === "boolean")
      && exactStrings(agentRows.map((row: { name?: unknown }) => row.name), canonicalAgents)
      && agentRows.every((row: { disposition?: unknown; authority?: unknown; sourceBackground?: unknown; releasedBackground?: unknown; sourceTools?: unknown; inheritedAuthority?: unknown }) =>
        row.disposition === "generated-native-subagent"
        && (row.authority === "readonly" || row.authority === "writable")
        && typeof row.sourceBackground === "boolean"
        && typeof row.releasedBackground === "boolean"
        && Array.isArray(row.sourceTools)
        && row.sourceTools.length > 0
        && row.inheritedAuthority === "Cursor agent inherits its host tool and MCP access.")
      && agentRows.filter((row: { authority?: unknown; releasedBackground?: unknown }) => row.authority === "readonly" && row.releasedBackground === true).length === disposition.releasedReadonlyBackground
      && agentRows.filter((row: { authority?: unknown; releasedBackground?: unknown }) => row.authority === "writable" && row.releasedBackground === false).length === disposition.releasedWritableForeground
      && exactStrings(commandRows.map((row: { generatedName?: unknown }) => row.generatedName), canonicalCommands.map((name) => `axiom-${name}`))
      && exactStrings(commandRows.map((row: { canonicalName?: unknown }) => row.canonicalName), canonicalCommands)
      && commandRows.every((row: { disposition?: unknown }) => row.disposition === "generated-native-command")
      && disposition.perAgentHooks === 0
      && exactStrings(hookRows.map((row: { id?: unknown }) => row.id), expectedGlobalHookIds)
      && hookRows.every((row: { source?: unknown; owner?: unknown; warning?: unknown; advisory?: unknown }) =>
        row.source === "global" && row.owner === null && row.warning === null && row.advisory === null)
      && JSON.stringify(disposition.mcpDispositions) === JSON.stringify([{ name: "axiom", disposition: "external-runtime-mcp", command: "npx -y axiom-mcp", bundled: false }])
      && JSON.stringify(disposition.binaryDispositions) === JSON.stringify([
        { name: "axsym", disposition: "external-via-axiom-mcp" },
        { name: "xclog", disposition: "external-via-axiom-mcp" },
        { name: "xcprof", disposition: "external-via-axiom-mcp" },
        { name: "axui", disposition: "separate-checkout-no-mcp-wrapper" },
      ])
      && JSON.stringify(disposition.cloudDispositions) === JSON.stringify([{ name: "Cursor Cloud Agents", disposition: "unsupported" }]);
    if (!capabilityOkay) {
      error("cursor-capability-ledger", "Cursor capability ledger lacks required full-profile inventory, authority, or hook disposition coverage");
    }
    const inventory = JSON.parse(actual.get("reports/inventory-sha256.json")!.content.toString("utf8"));
    try {
      validateCursorInventory(inventory, actual);
    } catch (inventoryError) {
      error("cursor-report-hash", (inventoryError as Error).message);
    }

    for (const [relative, file] of actual) {
      const text = file.content.toString("utf8");
      if (file.mode !== 0o644 || file.content.includes(0) || /CLAUDE_PLUGIN_ROOT|\$ARGUMENTS|\{\{args\.|\/axiom:|TaskOutput|AskUserQuestion/.test(text)) {
        error("cursor-artifact-safety", `${relative} has an unsafe mode, binary byte, or stale Claude token`);
      }
    }
    if (marketplaceMode !== 0o644) {
      error("cursor-artifact-safety", "marketplace.json has an unsafe mode");
    }
  } catch (e: unknown) {
    error("cursor-distribution", (e as Error).message);
  }
}

// ── 12p. Codex Invocation Policy ──

// Codex decides implicit invocation from `policy.allow_implicit_invocation` in the
// agents/openai.yaml sidecar, defaulting to TRUE when absent
// (codex-rs/skills/src/model.rs — allows_implicit_invocation().unwrap_or(true)).
// The `disable-model-invocation: true` frontmatter key Axiom also emits is NOT read
// by Codex: its frontmatter struct takes name/description/metadata and carries no
// deny_unknown_fields, so serde drops it silently. For a year that left every
// auditor implicitly invocable — the routing regression the design meant to prevent
// — failing quietly in both directions (Axiom-izi). Assert the emitted artifact.
//
// Routers are deliberately the other way: they are the discovery surface, so they
// must NOT carry the policy block. A gate that only checked "auditors are false"
// would pass a build that silenced the routers too.
heading("12p. Codex Invocation Policy");
{
  const codexSkills = path.join(root, "axiom-codex/skills");

  // Derive the agent-skill set from the source agents through the SAME naming
  // function the builder uses. A name-shaped guess misclassifies both ways:
  // axiom-health and axiom-testing are routers that read verb-first, and
  // axiom-swift-simplifier is an agent-skill that does not.
  const agentSkillNames = new Set(pluginTree.agents.map((agent) => agentToSkillName(agent.name)));

  if (!fs.existsSync(codexSkills) || agentSkillNames.size === 0) {
    // The Codex variant is committed, so a missing tree is broken, not unbuilt.
    if (trackedCount(/^axiom-codex\/skills\//) > 0)
      error(
        "codex-policy",
        agentSkillNames.size === 0
          ? "no source agents were found to expect as Codex agent-skills, so the policy wasn't checked"
          : "axiom-codex/skills is tracked but missing, so the policy wasn't checked",
      );
    else console.log("  ⊘ axiom-codex not built — skipped");
  } else {
    let explicitOnly = 0;
    let discoverable = 0;
    let violations = 0;

    for (const dir of fs.readdirSync(codexSkills)) {
      const yamlPath = path.join(codexSkills, dir, "agents/openai.yaml");
      if (!fs.existsSync(yamlPath)) continue;
      const yaml = fs.readFileSync(yamlPath, "utf8");
      const isAgentSkill = agentSkillNames.has(dir);
      const isExplicit = /allow_implicit_invocation:\s*false/.test(yaml);

      if (isAgentSkill) {
        if (!isExplicit) {
          error("codex-policy", `${dir} lacks policy.allow_implicit_invocation: false — Codex defaults it to implicitly invocable`);
          violations++;
        } else if (!yaml.includes(`$${dir}`)) {
          error("codex-policy", `${dir} is explicit-invoke-only but its default_prompt does not name $${dir}, so nothing tells a user how to reach it`);
          violations++;
        } else {
          explicitOnly++;
        }
      } else if (isExplicit) {
        error("codex-policy", `router ${dir} is marked explicit-invoke-only — routers are the discovery surface and must stay implicitly invocable`);
        violations++;
      } else {
        discoverable++;
      }
    }

    // Guards the sentence-splitter: a period inside a file extension (`.ips`) used to
    // end the sentence, emitting "Use when the user has a crash log (." as the string
    // Codex routes on. An unbalanced trailing "(" is that bug's fingerprint.
    let truncated = 0;
    let descriptionsChecked = 0;
    for (const dir of fs.readdirSync(codexSkills)) {
      const skillPath = path.join(codexSkills, dir, "SKILL.md");
      if (!fs.existsSync(skillPath)) continue;
      const desc = fs.readFileSync(skillPath, "utf8").match(/^description: (.*)$/m)?.[1];
      if (!desc) continue;
      descriptionsChecked++;
      const opens = (desc.match(/\(/g) ?? []).length;
      const closes = (desc.match(/\)/g) ?? []).length;
      if (opens > closes) {
        error("codex-policy", `${dir} description ends mid-parenthetical ("${desc.slice(-40)}") — the sentence splitter cut at a file extension`);
        truncated++;
      }
    }

    // Codex's own plugin validator REJECTS this frontmatter key outright:
    //   if disable_model_invocation not in (None, False): errors.append("must be false")
    //   — codex-rs/skills/src/assets/samples/plugin-creator/scripts/validate_plugin.py
    // Emitting it failed validation on all 42 agent-skills against Codex 0.147.0.
    // The Claude Code plugin still carries it (there it is the supported mechanism);
    // this check is scoped to the emitted Codex tree only.
    let rejectedKey = 0;
    let frontmattersChecked = 0;
    for (const dir of fs.readdirSync(codexSkills)) {
      const skillPath = path.join(codexSkills, dir, "SKILL.md");
      if (!fs.existsSync(skillPath)) continue;
      frontmattersChecked++;
      const fm = fs.readFileSync(skillPath, "utf8").split("---")[1] ?? "";
      if (/disable-model-invocation/.test(fm)) {
        error("codex-policy", `${dir} carries disable-model-invocation in frontmatter — Codex's plugin validator rejects it ("must be false"); explicit-invoke-only belongs in openai.yaml's policy block`);
        rejectedKey++;
      }
    }

    // Every floor is evaluated, so each shortfall is reported, not just the first.
    const codexPolicyExamined = [
      requireExamined("codex-policy", "agent-skill policies", explicitOnly + violations, agentSkillNames.size),
      // Routers and agent-skills both carry a SKILL.md, so the floor is every emitted one.
      requireExamined("codex-policy", "emitted descriptions", descriptionsChecked, trackedCount(/^axiom-codex\/skills\/[^/]+\/SKILL\.md$/)),
      requireExamined("codex-policy", "emitted frontmatters", frontmattersChecked, trackedCount(/^axiom-codex\/skills\/[^/]+\/SKILL\.md$/)),
    ].every(Boolean);
    if (codexPolicyExamined && violations === 0 && truncated === 0 && rejectedKey === 0) {
      console.log(`  ✓ ${explicitOnly} agent-skills explicit-invoke-only with a $-named default_prompt; ${discoverable} routers left discoverable`);
      console.log(`  ✓ no emitted description truncated at a file-extension period`);
      console.log(`  ✓ no emitted skill carries the frontmatter key Codex's validator rejects`);
    }
  }
}

// ── Phase 1 Summary ──

heading("Phase 1 Summary (Static)");
console.log(
  `  Suites: ${skillFilesChecked} | Skills: ${subSkillFilesChecked} | Agents: ${agentFilesChecked} | Commands: ${commandFilesChecked}`,
);
console.log(
  `  Cross-refs: ${crossRefChecked} | Manifest routers: ${routerSkillNames.length}`,
);

if (errors.length > 0) {
  console.log(`\n  ERRORS (${totalErrors}):`);
  for (const e of errors) console.log(e);
}
if (warnings.length > 0) {
  console.log(`\n  WARNINGS (${totalWarnings}):`);
  for (const w of warnings) console.log(w);
}

if (totalErrors > 0) {
  console.log(
    `\n✗ Phase 1 FAILED with ${totalErrors} error(s). Fix before deploying.`,
  );
  process.exit(1);
}

console.log("\n✓ Phase 1 PASSED — static validation clean\n");

// ── Phase 2: Build Validation ──

heading("Phase 2: Build Validation");

if (process.argv.slice(2).includes("--static")) {
  console.log("  ⊘ Skipped (--static flag)");
  process.exit(0);
}

heading("11z. Codex Plugin Validator (upstream)");
{
  // Gate 12p asserts ONE rule that Codex's validator enforces, transcribed by hand
  // from validate_plugin.py. That catches the rule we already know about; running
  // the validator itself catches the next one. It is the sample script Codex ships
  // for plugin authors and is what a submission is checked against — a Codex the
  // user has installed carries it, so this needs no network.
  //
  // Skipped, never failed, when its inputs are absent: python3 + PyYAML + a Codex
  // install. It is defense in depth, not a hard dependency.
  const codexDir = path.join(root, "axiom-codex");
  let validator = "";
  const home = process.env.HOME ?? "";
  // Codex extracts its bundled samples here on first run, so this is the reliable
  // location — the script is otherwise embedded in the native binary as an asset.
  const extracted = path.join(home, ".codex/skills/.system/plugin-creator/scripts/validate_plugin.py");
  if (fs.existsSync(extracted)) validator = extracted;

  for (const base of validator
    ? []
    : [
        path.join(home, ".local/share/mise/installs/node"),
        "/opt/homebrew/lib/node_modules",
        "/usr/local/lib/node_modules",
      ]) {
    if (!fs.existsSync(base)) continue;
    const found = execSync(
      `find ${JSON.stringify(base)} -name validate_plugin.py -path '*plugin-creator*' 2>/dev/null | head -1`,
      { encoding: "utf8", shell: "/bin/bash" },
    ).trim();
    if (found) {
      validator = found;
      break;
    }
  }

  // Prefer a venv the maintainer already created; fall back to system python3.
  // PEP 668 blocks `pip install` into a Homebrew/mise python, so a venv is the
  // realistic way to have PyYAML available at all.
  let py = "python3";
  const venvPy = path.join(home, ".cache/axiom-validator/bin/python");
  if (fs.existsSync(venvPy)) py = venvPy;

  let hasYaml = false;
  try {
    execSync(`${JSON.stringify(py)} -c 'import yaml'`, { stdio: "pipe" });
    hasYaml = true;
  } catch {
    hasYaml = false;
  }

  if (!fs.existsSync(codexDir)) {
    if (trackedCount(/^axiom-codex\//) > 0) error("codex-validator", "axiom-codex is tracked but missing, so Codex's validator wasn't run");
    else console.log("  ⊘ axiom-codex not built — skipped");
  } else if (!validator) {
    console.log("  ⊘ Codex's validate_plugin.py not found locally — skipped (12p still asserts the known rule)");
  } else if (!hasYaml) {
    // A plain `pip install` fails under PEP 668 on a Homebrew/mise python, so name
    // the form that actually works rather than one that errors.
    console.log(
      "  ⊘ python3 has no PyYAML — skipped. Enable with:\n" +
        "      python3 -m venv ~/.cache/axiom-validator && ~/.cache/axiom-validator/bin/pip install pyyaml\n" +
        "      (then re-run; 12p still asserts the known rule meanwhile)",
    );
  } else {
    try {
      execSync(`${JSON.stringify(py)} ${JSON.stringify(validator)} ${JSON.stringify(codexDir)}`, {
        stdio: "pipe",
        timeout: 60000,
      });
      console.log("  ✓ axiom-codex passes Codex's own plugin validator");
    } catch (e: unknown) {
      const err = e as { stdout?: Buffer; stderr?: Buffer };
      const out = (err.stdout?.toString() ?? "") + (err.stderr?.toString() ?? "");
      const lines = out.split("\n").filter((l) => l.startsWith("- ")).slice(0, 8);
      error(
        "codex-validator",
        `axiom-codex fails Codex's plugin validator:\n    ${lines.join("\n    ") || out.trim().slice(0, 400)}`,
      );
    }
  }
}

heading("12. MCP Server Tests");
try {
  execSync("pnpm test", {
    cwd: path.join(root, "axiom-mcp"),
    stdio: "pipe",
    timeout: 60000,
  });
  console.log("  ✓ MCP server tests pass");
} catch (e: unknown) {
  const output = execSyncFailureOutput(e, 60000);
  const summary = output.match(/Tests\s+\d+.*|FAIL.*|✗.*/gm);
  error(
    "mcp-tests",
    `MCP server tests failed${summary ? ":\n    " + summary.join("\n    ") : ""}`,
  );
  console.log("\n✗ Phase 2 FAILED. Fix MCP tests before deploying.");
  process.exit(1);
}

heading("13. MCP Bundle Build + Validation");
try {
  execSync("pnpm run build:bundle", {
    cwd: path.join(root, "axiom-mcp"),
    stdio: "pipe",
    timeout: 120000,
  });
  const bundlePath = path.join(root, "axiom-mcp/dist/bundle.json");
  if (!fs.existsSync(bundlePath)) {
    error("mcp-bundle", "bundle.json not generated");
  } else {
    const bundleSize = fs.statSync(bundlePath).size;
    if (bundleSize < 1000) {
      error("mcp-bundle", `bundle.json suspiciously small (${bundleSize} bytes)`);
    } else {
      const bundleKB = Math.round(bundleSize / 1024);
      console.log(`  ✓ MCP bundle built (${bundleKB} KB)`);
    }

    // Validate bundle contents match source
    const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
    const bundleSkillCount = Object.keys(bundle.skills || {}).length;
    const bundleAgentCount = Object.keys(bundle.agents || {}).length;
    const bundleCommandCount = Object.keys(bundle.commands || {}).length;

    // The bundle keys one entry per skill markdown file: every router SKILL.md
    // (skillFilesChecked) plus every skills/*.md sub-skill
    // (subSkillFilesChecked). Check 9 already ties those two counts to skill-map.ts.
    const expectedBundleSkills = skillFilesChecked + subSkillFilesChecked;
    if (bundleSkillCount !== expectedBundleSkills) {
      error("mcp-fidelity", `bundle has ${bundleSkillCount} skills, source has ${expectedBundleSkills} (${skillFilesChecked} SKILL.md + ${subSkillFilesChecked} sub-skills)`);
    } else {
      console.log(`  ✓ MCP bundle skills match source (${bundleSkillCount})`);
    }
    if (bundleAgentCount !== agentFilesChecked) {
      error("mcp-fidelity", `bundle has ${bundleAgentCount} agents, source has ${agentFilesChecked}`);
    } else {
      console.log(`  ✓ MCP bundle agents match source (${bundleAgentCount})`);
    }
    if (bundleCommandCount !== commandFilesChecked) {
      error("mcp-fidelity", `bundle has ${bundleCommandCount} commands, source has ${commandFilesChecked}`);
    } else {
      console.log(`  ✓ MCP bundle commands match source (${bundleCommandCount})`);
    }

    // Validate search index
    if (bundle.searchIndex) {
      console.log(`  ✓ MCP search index present`);
    } else {
      error("mcp-fidelity", "search index missing from bundle");
    }
  }
} catch (e: unknown) {
  const err = e as { stderr?: Buffer };
  error(
    "mcp-bundle",
    `MCP bundle build failed: ${err.stderr?.toString()?.slice(0, 200) || "unknown error"}`,
  );
  console.log("\n✗ Phase 2 FAILED. Fix MCP bundle before deploying.");
  process.exit(1);
}

heading("14. Codex Plugin Build + Validation");
try {
  execSync("npm run build:codex", {
    cwd: root,
    stdio: "pipe",
    timeout: 60000,
  });

  const codexDir = path.join(root, "axiom-codex");
  const codexManifest = path.join(codexDir, ".codex-plugin/plugin.json");

  // Validate manifest
  if (!fs.existsSync(codexManifest)) {
    error("codex-manifest", ".codex-plugin/plugin.json not generated");
  } else {
    const manifest = JSON.parse(fs.readFileSync(codexManifest, "utf8"));
    if (!manifest.name || !manifest.version || !manifest.skills) {
      error("codex-manifest", "plugin.json missing required fields (name, version, skills)");
    } else {
      console.log(`  ✓ Codex manifest valid (v${manifest.version})`);
    }

    // Version must match Claude Code manifest
    const ccManifest = JSON.parse(
      fs.readFileSync(path.join(pluginDir, "claude-code.json"), "utf8"),
    );
    if (manifest.version !== ccManifest.version) {
      error("codex-version", `Codex version ${manifest.version} != Claude Code version ${ccManifest.version}`);
    }
  }

  // Codex installs from the default branch, so a pinned version names an npm
  // release that does not exist until publish (ADR-004). Same contract as Cursor.
  const codexMcp = JSON.parse(fs.readFileSync(path.join(codexDir, ".mcp.json"), "utf8"));
  if (codexMcp?.mcpServers?.axiom?.command !== "npx" || JSON.stringify(codexMcp?.mcpServers?.axiom?.args) !== JSON.stringify(["-y", "axiom-mcp"])) {
    error("codex-mcp", "Codex MCP startup must be unpinned `npx -y axiom-mcp`; a pinned version breaks installs between push and npm publish");
  }

  // Validate skill count (source minus excluded routers)
  const codexSkillsDir = path.join(codexDir, "skills");
  if (!fs.existsSync(codexSkillsDir)) {
    error("codex-skills", "skills/ directory not generated");
  } else {
    const codexSkillDirs = fs.readdirSync(codexSkillsDir, { withFileTypes: true })
      .filter((d: fs.Dirent) => d.isDirectory());
    const codexSkillCount = codexSkillDirs.length;

    // build-codex emits TWO kinds of dir under skills/: shipped router suites
    // (source routers minus CODEX_EXCLUDED_SUITES) AND one generated skill per
    // source agent. The gate must span that SAME universe — comparing all codex
    // dirs against a router-only expected count is why this check could never
    // match (65 vs 24) and silently passed. Exclude list + math are shared with
    // build-codex via scripts/codex-exclude.js so they can't drift (axiom-altb).
    const sourceRouterNames = pluginTree.suites.map((suite) => suite.name);
    // Count agents the way build-codex EMITS them — only those whose frontmatter
    // has both name and description (isEmittableAgent, shared with build-codex).
    // A raw .md count would include a description-less agent that build-codex skips,
    // failing a correct build. Note Phase 1 §6 only errors when BOTH are missing,
    // so it does not cover the name-only case — the gate must filter here too.
    const sourceAgentCount = pluginTree.agents
      .filter((agent) => isEmittableAgent(parseFrontmatter(fs.readFileSync(agent.path, "utf8"))))
      .length;
    const shippedRouters = shippedRouterCount(sourceRouterNames);
    const expectedCount = expectedCodexSkillCount(sourceRouterNames, sourceAgentCount);

    if (codexSkillCount !== expectedCount) {
      error("codex-fidelity", `Codex has ${codexSkillCount} skills, expected ${expectedCount} (${shippedRouters} shipped routers + ${sourceAgentCount} agent-skills)`);
    } else {
      console.log(`  ✓ Codex skill count matches source (${codexSkillCount} = ${shippedRouters} routers + ${sourceAgentCount} agent-skills)`);
    }

    // Validate every skill has SKILL.md and agents/openai.yaml
    let missingSkillMd = 0;
    let missingYaml = 0;
    for (const dir of codexSkillDirs) {
      if (!fs.existsSync(path.join(codexSkillsDir, dir.name, "SKILL.md"))) missingSkillMd++;
      if (!fs.existsSync(path.join(codexSkillsDir, dir.name, "agents/openai.yaml"))) missingYaml++;
    }
    if (missingSkillMd > 0) {
      error("codex-fidelity", `${missingSkillMd} Codex skill(s) missing SKILL.md`);
    } else {
      console.log(`  ✓ All ${codexSkillCount} Codex skills have SKILL.md`);
    }
    if (missingYaml > 0) {
      error("codex-fidelity", `${missingYaml} Codex skill(s) missing agents/openai.yaml`);
    } else {
      console.log(`  ✓ All ${codexSkillCount} Codex skills have agents/openai.yaml`);
    }
  }
} catch (e: unknown) {
  const err = e as { stderr?: Buffer; stdout?: Buffer };
  error(
    "codex-build",
    `Codex build failed: ${err.stderr?.toString()?.slice(0, 200) || err.stdout?.toString()?.slice(0, 200) || "unknown error"}`,
  );
}

// Step 15 tests every Go module under tools/. Staleness of those binaries is checked
// separately in Step 12t. axui ships from its own source, so its tests run there.
heading("15. Go Tool Tests (all tools/* Go modules)");
const goAvailable = (() => {
  try {
    execSync("go version", { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
})();
if (!goAvailable) {
  warn(
    "go-tests",
    "Go toolchain not found — skipping bundled-tool test step (install Go to enable this check before deploy)",
  );
} else {
  const toolsDir = path.join(root, "tools");
  // Discover modules dynamically so a future tools/* addition is picked up
  // without editing this file.
  const goModules = fs.existsSync(toolsDir)
    ? fs
        .readdirSync(toolsDir, { withFileTypes: true })
        .filter((d: fs.Dirent) => d.isDirectory())
        .map((d: fs.Dirent) => d.name)
        .filter((name: string) => fs.existsSync(path.join(toolsDir, name, "go.mod")))
    : [];
  if (goModules.length === 0) {
    warn("go-tests", "no Go modules found under tools/ — nothing to test");
  }
  for (const module of goModules) {
    const moduleDir = path.join(toolsDir, module);
    try {
      execSync("go vet ./...", { cwd: moduleDir, stdio: "pipe", timeout: 60000 });
      console.log(`  ✓ ${module}: go vet clean`);
    } catch (e: unknown) {
      const out = execSyncFailureOutput(e, 60000);
      error("go-vet", `${module} go vet failed: ${out.slice(0, 300)}`);
      console.log("\n✗ Phase 2 FAILED. Fix Go tool issues before deploying.");
      process.exit(1);
    }
    try {
      execSync("go test -count=1 -timeout 15m ./...", {
        cwd: moduleDir,
        stdio: "pipe",
        // The Go crash tool's suite (since ported to Swift as axsym) took ~550s in April 2026
        // (a312b658) and about 3.5s after 33ede822 (May 2026). The 15m Go and 1000s JS limits are kept as a margin for a
        // slow host; the JS timeout must exceed the Go one.
        timeout: 1000000,
      });
      console.log(`  ✓ ${module}: go test passes`);
    } catch (e: unknown) {
      const out = execSyncFailureOutput(e, 1000000);
      // Surface the test framework's own summary lines so the operator
      // sees which tests failed without having to re-run manually.
      const summary = out.match(/--- FAIL.*|FAIL\s+\S+.*|^\s*\S+\.go:\d+:.*$/gm);
      error(
        "go-test",
        `${module} tests failed${summary ? ":\n    " + summary.slice(0, 8).join("\n    ") : ""}`,
      );
      console.log("\n✗ Phase 2 FAILED. Fix Go tool tests before deploying.");
      process.exit(1);
    }
  }
}

heading("16. VitePress Build");
try {
  execSync("npm run docs:build", {
    cwd: root,
    stdio: "pipe",
    timeout: 120000,
  });
  console.log("  ✓ VitePress build succeeds (dead links validated)");
} catch (e: unknown) {
  const output = execSyncFailureOutput(e, 120000);
  const deadLinks = output.match(/dead link.*|404.*|DEAD_LINKS.*/gim);
  error(
    "vitepress",
    `VitePress build failed${deadLinks ? ":\n    " + deadLinks.slice(0, 5).join("\n    ") : ""}`,
  );
  console.log("\n✗ Phase 2 FAILED. Fix VitePress build before deploying.");
  process.exit(1);
}

// Step 17: the axiom-pi Pi extension (commands + hooks) ships as source that
// Pi runs directly. Its pure logic has a vitest suite and it typechecks against
// the real @earendil-works/pi-coding-agent types — neither is exercised by the
// MCP/Codex steps, so wire both into the gate here (parallels step 12 for MCP).
// axiom-aofx.
heading("17. axiom-pi Extension Tests");
{
  const axiomPiDir = path.join(root, "axiom-pi");
  const fail = (check: string, label: string, output: string): never => {
    const summary = output.match(/Tests\s+\d+.*|FAIL.*|error TS\d+.*|✗.*/gm);
    // Fall back to a tail of raw output when no summary line matches (e.g. an
    // `npm ci` failure), so the operator always gets a diagnostic, not a bare line.
    const detail = summary ? summary.slice(0, 8).join("\n    ") : output.trim().slice(-300);
    error(check, `axiom-pi ${label} failed${detail ? ":\n    " + detail : ""}`);
    console.log(`\n✗ Phase 2 FAILED. Fix axiom-pi ${label} before deploying.`);
    process.exit(1);
  };
  const run = (check: string, label: string, cmd: string, timeout: number): void => {
    try {
      execSync(cmd, { cwd: axiomPiDir, stdio: "pipe", timeout, env: npmInstallEnvironment(process.env) });
    } catch (e: unknown) {
      fail(check, label, execSyncFailureOutput(e, timeout));
    }
  };
  // Install deps when absent so a fresh CI checkout can run them (a dev tree
  // already has them, like the MCP step). The resulting axiom-pi/node_modules
  // is intentional — it's gitignored. Install/test/typecheck are reported
  // separately so a failure is attributed to the right phase, not lumped together.
  if (!fs.existsSync(path.join(axiomPiDir, "node_modules"))) {
    run("axiom-pi-install", "dependency install", "npm ci --ignore-scripts", 180000);
  }
  run("axiom-pi-tests", "tests", "npm test", 120000);
  run("axiom-pi-typecheck", "typecheck", "npm run typecheck", 120000);
  console.log("  ✓ axiom-pi tests pass + typecheck clean");
}

// ── Phase 2 Gate ──
// Phase-2 error() calls accumulate into totalErrors/errors[] but were never gated:
// the only error gate ran at the end of Phase 1 (which process.exit's before Phase 2),
// so the Final Summary printed "ALL CHECKS PASSED" even when a Phase-2 check
// (codex-fidelity, Go tests, …) failed. Gate here so any Phase-2 error blocks the
// deploy. Reaching this line means Phase 1 was clean, so totalErrors is Phase-2-only.
// axiom-altb.
if (totalErrors > 0) {
  console.log(`\n  ERRORS (${totalErrors}):`);
  for (const e of errors) console.log(e);
  console.log(
    `\n✗ Phase 2 FAILED with ${totalErrors} error(s). Fix before deploying.`,
  );
  process.exit(1);
}

// ── Final Summary ──

heading("Final Summary");
console.log(
  `  Phase 1: ✓ Static validation (${subSkillFilesChecked} skills in ${skillFilesChecked} suites, ${agentFilesChecked} agents, ${commandFilesChecked} commands)`,
);
console.log("  Phase 2: ✓ Build validation (MCP tests + bundle + Codex + Go tools + VitePress + axiom-pi)");

if (totalWarnings > 0) {
  console.log(`\n  ${totalWarnings} warning(s) — review above`);
}

console.log("\n✓ ALL CHECKS PASSED — safe to deploy\n");
