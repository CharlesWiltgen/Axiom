/**
 * Content scan for private or identifying data in what Axiom ships.
 *
 * Why this exists: Axiom-1z8m. The identifier class leaked four separate times —
 * skill examples, crash-tool and xcui fixtures, then a Cursor hook fixture carrying a real
 * session path and UUID, a committed crash fixture carrying a real app version and
 * build stamp, and all four bundled binaries embedding the maintainer's source
 * path. Not one round was caught by a gate; every one was found by a human or an
 * ad-hoc review. The existing pre-commit hooks only match file NAMES and
 * directories, so they cannot see any of it.
 *
 * What counts as "ships": the tracked plugin, its generated variants, the npm
 * bundle, the docs site, and the tool and script trees that carry fixtures. Files
 * are scanned as UTF-8; anything with a NUL in its first block is treated as a
 * binary and its printable runs are scanned instead, so bundled binaries are
 * covered by the same rules.
 *
 * Two tiers, matching the hook convention elsewhere in the repo: `error` fails the
 * gate, `warn` prints and passes. The fuzzy shapes — UUIDs, tracker-style ids —
 * warn, because legitimate placeholders and public issue references are common.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isAxuiArchiveMember } from "./swift-tool.ts";

export type Severity = "error" | "warn";

export interface LeakRule {
  id: string;
  severity: Severity;
  pattern: RegExp;
  hint: string;
}

export interface LeakFinding {
  path: string;
  line: number;
  rule: string;
  severity: Severity;
  match: string;
  hint: string;
}

/** A finding this file deliberately tolerates, with the reason it is tolerated. */
export interface AllowEntry {
  /** Path substring (repo-relative, POSIX separators). */
  path: string;
  rule: string;
  /** Substring the match must contain, so an exemption cannot bless a new leak. */
  contains: string;
  reason: string;
}

interface Surface {
  path: string;
  /**
   * `true` = only files git tracks. `false` = whatever is on disk, which is what
   * npm publishes for the MCP bundle: axiom-mcp/package.json ships `dist/`, and
   * everything in it except two JSON files is gitignored, so a tracked-only scan
   * never sees the JavaScript that actually gets published.
   */
  trackedOnly: boolean;
}

export const SURFACES: Surface[] = [
  { path: ".claude-plugin", trackedOnly: true },
  { path: ".cursor-plugin", trackedOnly: true },
  { path: ".agents", trackedOnly: true },
  { path: "axiom-codex", trackedOnly: true },
  { path: "axiom-cursor", trackedOnly: true },
  { path: "axiom-pi", trackedOnly: true },
  // BOTH entries are needed, and they cannot be collapsed into one.
  // `axiom-mcp` (tracked) covers src/, package.json, README.md and LICENSE — the
  // last two are published to npm. `axiom-mcp/dist` (disk) covers the build output
  // that npm actually ships and that git ignores.
  // An earlier revision replaced the first with the second, because a tracked-only
  // scan of `axiom-mcp` saw 2 of its 40 files and looked useless. That reasoning was
  // right about the problem and wrong about the fix: it left 38 tracked files in no
  // surface at all, and nothing noticed because a shrunken surface reads as clean.
  { path: "axiom-mcp", trackedOnly: true },
  { path: "axiom-mcp/dist", trackedOnly: false },
  { path: "docs", trackedOnly: true },
  { path: "tools", trackedOnly: true },
  { path: "scripts", trackedOnly: true },
  // Repo configuration ships publicly and can carry a local path (a tool config, a
  // runner path in a workflow) as easily as source can. It was in no surface until a
  // tracked-but-unscanned check found it; scripts/leak-scan.test.ts now fails when any
  // tracked file is in neither a surface nor ROOT_FILES nor SELF_EXEMPT, so the next
  // omission is caught rather than discovered.
  { path: ".github", trackedOnly: true },
];

/**
 * Root files are read from disk, not from the index: CHANGELOG.md is gitignored
 * here yet is rendered into the published site, so "tracked" is the wrong test
 * for them.
 *
 * The three dotfiles were added by the tracked-but-unscanned check. `.mise.toml`
 * and `.gitignore` both name local paths in normal use, which is exactly what the
 * absolute-home-path rule exists to catch.
 */
export const ROOT_FILES = [
  "README.md",
  "CHANGELOG.md",
  "LICENSE",
  "marketplace.json",
  "package.json",
  "package-lock.json",
  "MARKETPLACE-SUBMISSION.md",
  "CURSOR-MARKETPLACE-SUBMISSION.md",
  "SUBMISSION-STATUS.md",
  ".gitattributes",
  ".gitignore",
  ".mise.toml",
];

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".claude",
  ".beads",
  ".superpowers",
  "venv",
  ".venv",
  "__pycache__",
  "scratch",
  "notes",
]);

/**
 * This module and its test contain the patterns themselves, so they are the one
 * legitimate place for the strings to appear. Exempting them by name is narrower
 * than weakening a pattern to avoid matching its own source.
 */
export const SELF_EXEMPT = new Set(["scripts/leak-scan.ts", "scripts/leak-scan.test.ts"]);

export const RULES: LeakRule[] = [
  {
    id: "project-name",
    severity: "error",
    // The maintainer's own apps. Public libraries he also maintains (SFBAudioEngine,
    // TagLib) are legitimate references in technical content and stay out of the list.
    pattern: /\b(?:Pop{2}y|Alp{2}ca|ExampleMusicApp|ExamplePodApp|ExampleWebApp|ExampleNoteApp|ExampleTuneApp)\b/i,
    hint: "the maintainer's own project name in shipped content",
  },
  {
    id: "encoded-home-path",
    severity: "error",
    pattern: /-Users-(?!you-|me-|someone-|yourname-|example-)[A-Za-z0-9._-]+-/,
    hint: "Claude Code's encoded project path, which spells out a real home directory",
  },
  {
    id: "absolute-home-path",
    severity: "error",
    pattern: /(?:\/Users|\/home)\/(?!you\b|me\b|someone\b|yourname\b|example\b|user\b|test\b|johndoe\b|dev\b|john\b|jane\b|alice\b|bob\b|ci\b|REDACTED)[A-Za-z0-9._-]+/,
    hint: "personal home path — use /Users/you, /Users/me or another neutral placeholder",
  },
  {
    id: "claude-temp-session",
    severity: "error",
    pattern: /\/private\/tmp\/claude-[0-9]/,
    hint: "Claude Code session temp path — a real session's scratch directory",
  },
  {
    id: "timestamp-build-stamp",
    severity: "error",
    pattern: /\(20\d{10}\)/,
    hint: "build stamp shaped like a real timestamp — use an obviously synthetic value",
  },
  {
    id: "uuid-looks-real",
    severity: "warn",
    pattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
    hint: "UUID or UDID — confirm it is a patterned placeholder",
  },
  {
    id: "issue-id",
    severity: "warn",
    // Contextual on purpose: an unanchored id pattern matches hardware and format
    // tokens (ARM-64, UTF-8) and produced hundreds of warnings nobody would read.
    // This fires where a tracker is actually being quoted, which is how the leaked
    // Sentry id appeared.
    pattern: /(?:issue_id"?\s*:\s*"?|\bsentry\b[^\n]{0,30}?)([A-Z]{2,8}-[0-9]{1,6}[A-Z]?)\b/i,
    hint: "a tracker identifier is quoted here — confirm it is a public one",
  },
];

export const ALLOW: AllowEntry[] = [
  {
    path: "scripts/cursor/fixtures/cursor-3.17.8-hook-payloads.json",
    rule: "claude-temp-session",
    contains: "-Users-someone-",
    reason:
      "the fixture must be shaped like a real session path to exercise the hook; the user and UUID segments are placeholders",
  },
  {
    path: "scripts/fixtures/axsym-contract.noindex/fixtures/generated/ips/simulator.ips",
    rule: "absolute-home-path",
    contains: "/Users/fixture/Library/Developer/CoreSimulator/",
    reason: "a synthetic simulator crash; the oracle's golden was recorded from this exact path, so it can't be rewritten",
  },
];

const PLACEHOLDER_OK = /\b(?:you|me|someone|yourname|example|user|test)\b/;
const AXUI_ARCHIVE = /^((?:\.claude-plugin\/plugins\/axiom|axiom-codex)\/tools\/\.axui\.zip)(?:\.\d{4})?$/;
const IDB_CI_ROOT = "/Users/runner/work/idb/idb/";
// Original members of idb v1.8.0 idb-libraries.macos-arm64.tar.gz.
const IDB_GUEST_SHA256 = new Map([
  ["SimulatorFrameworkBridge-iOS", "6ed09ebfbd690f42d44d432f9cccae711ac6c72471cf7bbc0b6c621875105f17"],
  ["SimulatorFrameworkBridge-tvOS", "64421fecd4b8dd5043bc5770ca900caf4e1478182df3e721d72c53f2d57c7fae"],
  ["SimulatorFrameworkBridge-watchOS", "05ee55e775c97e7395a4a4ea72a59cc70e9d391d37b58492481b4d2cebf7df78"],
  ["libShimulator-iOS.dylib", "a1b9eaaccaee0618c633971d149ef481183d40f6c6e668459345fe08f7f51bdc"],
  ["libShimulator-macOS.dylib", "049bdeca87e5ca80c741d08a11d5c90196fd9f35c5d50f6491f17b3bd2720adb"],
]);

function isBinary(buf: Buffer): boolean {
  return buf.subarray(0, 8192).includes(0);
}

/** Printable runs of a binary, each with a synthetic line number. */
function printableRuns(buf: Buffer): string[] {
  return (buf.toString("latin1").match(/[\x20-\x7e]{8,}/g) ?? []).map((s) => s);
}

function walk(dir: string, root: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    // A surface that isn't built yet ships nothing; an unreadable one hides what ships.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new LeakScanReadError(path.relative(root, dir) || ".", error);
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).split(path.sep).join("/");
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, root, out);
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
}

function gitText(root: string, args: string[]): string | null {
  try {
    return execFileSync("git", ["-c", "core.quotepath=false", ...args], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

/**
 * Tracked paths, or null outside a git checkout (tests scan a temp root). Inside
 * one, an index that can't be listed fails the scan: a disk walk instead would add
 * untracked files and skip tracked ones under SKIP_DIRS.
 */
function trackedFiles(root: string): Set<string> | null {
  if (!fs.existsSync(path.join(root, ".git"))) return null;
  const ls = gitText(root, ["ls-files"]);
  if (ls === null) throw new LeakScanReadError("the git index", new Error("git ls-files failed"));
  return new Set(ls.split("\n").filter(Boolean));
}

/**
 * The staged blob of a tracked file, or null for a file that ships from disk (the
 * published dist/ files are not in the index). A tracked file whose blob can't be
 * read fails the scan rather than falling back to a disk copy that may differ.
 */
function stagedBlob(root: string, rel: string, tracked: Set<string> | null): Buffer | null {
  if (tracked && !tracked.has(rel)) return null;
  try {
    return execFileSync("git", ["-c", "core.quotepath=false", "show", `:${rel}`], {
      cwd: root,
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    if (!tracked) return null;   // no index to read
    throw new LeakScanReadError(rel, error);
  }
}

/** A scan that finds almost nothing is broken, not clean. */
export const MIN_PLAUSIBLE_FILES = 200;

/**
 * What ships. Tracked files for the source surfaces, disk for the ones npm
 * publishes out of gitignored build output, and disk for root files (CHANGELOG.md
 * is gitignored yet rendered into the published site). Falls back to a filesystem
 * walk when git is unavailable, which is how tests scan a temp root.
 */
export function shippedFiles(root: string, tracked: Set<string> | null = trackedFiles(root)): string[] {
  const found: string[] = [];
  for (const surface of SURFACES) {
    if (surface.trackedOnly && tracked) {
      for (const rel of tracked) if (rel.startsWith(surface.path + "/")) found.push(rel);
    } else {
      walk(path.join(root, surface.path), root, found);
    }
  }
  for (const file of ROOT_FILES) {
    if (fs.existsSync(path.join(root, file))) found.push(file);
  }
  return [...new Set(found)].filter((rel) => !SELF_EXEMPT.has(rel)).sort();
}

/**
 * The content a commit would ship. The staged blob wins over the working tree:
 * stage a leaking revision, restore the clean one on disk, and a working-tree
 * scan reports clean while the commit ships the leak.
 */
function readShipped(root: string, rel: string, tracked: Set<string> | null): Buffer | null {
  const staged = stagedBlob(root, rel, tracked);
  if (staged) return staged;
  try {
    return fs.readFileSync(path.join(root, rel));
  } catch (error) {
    // Only a file that no longer exists ships nothing. Any other failure means the
    // gate can't see content that may ship, so it must not report it clean.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new LeakScanReadError(rel, error);
  }
}

/** A shipped file the scanner could not read; the scan fails rather than pass unseen content. */
export class LeakScanReadError extends Error {
  override readonly name = "LeakScanReadError";
  readonly rel: string;
  constructor(rel: string, cause: unknown) {
    const reason = ((cause as Error).message ?? String(cause)).split("\n")[0];
    super(`leak-scan: can't read ${rel} (${reason}), so the scan can't vouch for what ships; fix it and rerun.`, { cause });
    this.rel = rel;
  }
}

function allowed(rel: string, rule: string, line: string): boolean {
  // Tested against the whole line rather than the matched token: an exemption for
  // "a placeholder user on this line" cannot be expressed as a token match.
  return ALLOW.some(
    (a) => rel.includes(a.path) && a.rule === rule && line.includes(a.contains),
  );
}


/**
 * Placeholder UUIDs are everywhere in fixtures on purpose (AAAA…, 0000…, the
 * 1A2B3C4D family). Warning about those would train the reader to ignore the tier,
 * so only unpatterned values — the shape that actually leaked — reach it.
 */
export function isObviousPlaceholderUuid(uuid: string): boolean {
  const hex = uuid.replace(/-/g, "").toLowerCase();

  // RFC 4122 §4.4's canonical example. The most recognisable placeholder UUID
  // there is, and it ships in storekit-ref.md — so it warned on every run.
  if (hex === "550e8400e29b41d4a716446655440000") return true;

  // Eight of the same character: AAAAAAAA-…, 99999999-…
  if (/([0-9a-f])\1{7}/.test(hex)) return true;

  // Every character doubled: AABBCCDD-EEFF-0011-2233-445566778899. That is the
  // shape a person types when writing a fixture, and not one a generator produces
  // — the genuine UUIDs this repo ships (v3/v4/v5 dylib identifiers in the xcprof
  // and crash-tool fixtures) fail it on their first pair. Verified against all 13
  // distinct values the tree produces: the three doubled shapes suppress, the
  // seven real ones do not.
  if (hex.length % 2 === 0) {
    let doubled = true;
    for (let i = 0; i < hex.length; i += 2) {
      if (hex[i] !== hex[i + 1]) {
        doubled = false;
        break;
      }
    }
    if (doubled) return true;
  }

  // The 4C4C44 marker — ASCII "LLD" read as bytes. A real UUID beginning with
  // those three bytes has probability ~1/16.7M, and the value this tree actually
  // shipped (4C4C44EF-5555-3144-A1B5-0562264D518F) was a hand-written parser sample
  // in the Go crash tool's dwarfdump tests, beside an overtly synthetic sibling
  // (ABCDEF01-2345-6789-ABCD-EF0123456789) in the same sample string.
  if (hex.startsWith("4c4c44")) return true;

  return /^(?:aaaa|0000|1111|2222|3333|4444|5555|6666|7777|8888|9999|abcd|f1e2|1a2b|a1b2|dead|beef|1234)/.test(hex);
}

export function scanText(rel: string, text: string, rules: LeakRule[] = RULES, verifiedIdbGuest = false): LeakFinding[] {
  const lines = text.split("\n");
  const findings: LeakFinding[] = [];
  for (const rule of rules) {
    for (const [i, line] of lines.entries()) {
      for (const m of line.matchAll(new RegExp(rule.pattern, rule.pattern.flags.includes("g") ? rule.pattern.flags : rule.pattern.flags + "g"))) {
        const match = m[0];
        if (rule.id === "absolute-home-path" && PLACEHOLDER_OK.test(match.split("/").pop() ?? "")) continue;
        if (rule.id === "absolute-home-path" && verifiedIdbGuest && line.startsWith(IDB_CI_ROOT, m.index)) continue;
        if (rule.id === "uuid-looks-real" && isObviousPlaceholderUuid(match)) continue;
        // Test the CAPTURED id, not m[0]. m[0] carries the `issue_id": "` prefix or
        // the sentry URL, so an anchored id pattern tested against it can never
        // match — which made this guard dead code, and warned on the ACME-*/ASC-*
        // placeholders it exists for. Executed proof: m[0] → false, m[1] → true.
        if (rule.id === "issue-id" && /^(?:ACME|EXAMPLE|TEST|DEMO|FOO|BAR|ASC)-/i.test(m[1] ?? match)) continue;
        if (allowed(rel, rule.id, line)) continue;
        findings.push({
          path: rel,
          line: i + 1,
          rule: rule.id,
          severity: rule.severity,
          match,
          hint: rule.hint,
        });
      }
    }
  }
  return findings;
}

export function scanFile(
  root: string,
  rel: string,
  rules: LeakRule[] = RULES,
  tracked: Set<string> | null = trackedFiles(root),
): LeakFinding[] {
  const buf = readShipped(root, rel, tracked);
  if (!buf) return [];
  return scanBytes(rel, buf, rules);
}

function scanBytes(rel: string, buf: Buffer, rules: LeakRule[], verifiedIdbGuest = false): LeakFinding[] {
  if (isBinary(buf)) {
    // Pack the printable runs into one blob so a rule that spans a run boundary
    // still matches; line numbers are meaningless for a binary, so report 0.
    return scanText(rel, printableRuns(buf).join("\n"), rules, verifiedIdbGuest).map((f) => ({ ...f, line: 0 }));
  }
  return scanText(rel, buf.toString("utf8"), rules, verifiedIdbGuest);
}

function storedZipMembers(archive: Buffer): Map<string, { start: number; length: number }> {
  const members = new Map<string, { start: number; length: number }>();
  const extents: Array<{ start: number; end: number }> = [];
  const eocdSize = 22;
  for (let end = archive.length - eocdSize; end >= Math.max(0, archive.length - eocdSize - 0xffff); end--) {
    if (archive.readUInt32LE(end) !== 0x06054b50 || end + eocdSize + archive.readUInt16LE(end + 20) !== archive.length) continue;
    const first = archive.readUInt32LE(end + 16);
    if (archive.readUInt32LE(end + 4) !== 0 || first + archive.readUInt32LE(end + 12) !== end) break;
    let record = first;
    const count = archive.readUInt16LE(end + 10);
    for (let i = 0; i < count; i++) {
      const nameAt = record + 46;
      if (nameAt > end || archive.readUInt32LE(record) !== 0x02014b50) return new Map();
      const method = archive.readUInt16LE(record + 10);
      const compressed = archive.readUInt32LE(record + 20);
      const length = archive.readUInt32LE(record + 24);
      const nameEnd = nameAt + archive.readUInt16LE(record + 28);
      const next = nameEnd + archive.readUInt16LE(record + 30) + archive.readUInt16LE(record + 32);
      const local = archive.readUInt32LE(record + 42);
      if (next > end || local + 30 > first || archive.readUInt32LE(local) !== 0x04034b50 ||
          archive.readUInt16LE(local + 8) !== method || archive.readUInt16LE(local + 6) & 9 ||
          archive.readUInt32LE(local + 18) !== compressed || archive.readUInt32LE(local + 22) !== length) return new Map();
      const localNameEnd = local + 30 + archive.readUInt16LE(local + 26);
      const start = localNameEnd + archive.readUInt16LE(local + 28);
      const name = archive.subarray(nameAt, nameEnd);
      if (start + compressed > first || !archive.subarray(local + 30, localNameEnd).equals(name)) return new Map();
      extents.push({ start: local, end: start + compressed });
      if (method === 0 && compressed === length) members.set(name.toString("utf8"), { start, length });
      record = next;
    }
    extents.sort((a, b) => a.start - b.start);
    return record === end && extents.every((extent, i) => i === 0 || extent.start >= extents[i - 1].end)
      ? members : new Map();
  }
  return members;
}

function scanAxuiArchive(root: string, rel: string, parts: string[], tracked: Set<string> | null, rules: LeakRule[]): LeakFinding[] {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "axui-leak-scan-"));
  try {
    const file = path.join(temp, "runtime.zip");
    for (const [i, part] of parts.entries()) {
      if (!(parts.length === 1 && part === rel) && part !== `${rel}.${String(i).padStart(4, "0")}`) {
        throw new Error(`unexpected or missing archive part at position ${i}`);
      }
      const bytes = readShipped(root, part, tracked);
      if (!bytes?.length) throw new Error(`empty or missing archive part ${part}`);
      fs.appendFileSync(file, bytes, { mode: 0o600 });
    }
    const options = { env: { LC_ALL: "C" }, timeout: 30_000, maxBuffer: 64 * 1024 * 1024 };
    const listing = execFileSync("/usr/bin/unzip", ["-Z", "-1", file], { ...options, encoding: "utf8" });
    const members = listing.replace(/\n$/, "").split("\n");
    if (new Set(members).size !== members.length || members.some((member) => !isAxuiArchiveMember(member))) {
      throw new Error("invalid or duplicate axui archive member");
    }
    const archive = fs.readFileSync(file);
    const stored = storedZipMembers(archive);
    const findings = members.flatMap((member) => {
      const label = `${rel}!/${member}`;
      const expected = member.startsWith(".axui/Resources/")
        ? IDB_GUEST_SHA256.get(member.slice(".axui/Resources/".length)) : undefined;
      const bytes = execFileSync("/usr/bin/unzip", ["-p", file, member], options);
      const verifiedIdbGuest = expected !== undefined && createHash("sha256").update(bytes).digest("hex") === expected;
      // Skip a verified stored payload in the envelope scan because its bytes
      // are scanned separately. Do not use inflated content to mask metadata.
      const range = stored.get(member);
      if (range?.length === bytes.length && archive.subarray(range.start, range.start + range.length).equals(bytes)) {
        archive.fill(0, range.start, range.start + range.length);
      }
      return [...scanText(label, member, rules), ...scanBytes(label, bytes, rules, verifiedIdbGuest)];
    });
    return findings.concat(scanBytes(rel, archive, rules));
  } catch (err) {
    throw new LeakScanReadError(rel, err);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

export function scanRepo(root: string, rules: LeakRule[] = RULES): LeakFinding[] {
  const tracked = trackedFiles(root);
  const archives = new Map<string, string[]>();
  const findings = shippedFiles(root, tracked).flatMap((rel) => {
    const archive = AXUI_ARCHIVE.exec(rel)?.[1];
    if (!archive) return scanFile(root, rel, rules, tracked);
    const parts = archives.get(archive);
    if (parts) parts.push(rel);
    else archives.set(archive, [rel]);
    return [];
  });
  for (const [archive, parts] of archives) {
    findings.push(...scanAxuiArchive(root, archive, parts, tracked, rules));
  }
  return findings;
}

export function report(findings: LeakFinding[], scannedFiles: number): string {
  const errors = findings.filter((f) => f.severity === "error");
  const warns = findings.filter((f) => f.severity === "warn");
  const lines: string[] = [];
  for (const f of [...errors, ...warns]) {
    const where = f.line > 0 ? `${f.path}:${f.line}` : `${f.path} (binary)`;
    lines.push(`  ${f.severity === "error" ? "✗" : "!"} [${f.rule}] ${where} — ${f.match}`);
    lines.push(`      ${f.hint}`);
  }
  lines.push(
    `  ${errors.length} error(s), ${warns.length} warning(s) across ${scannedFiles} shipped files`,
  );
  return lines.join("\n");
}

if (process.argv[1]?.endsWith("leak-scan.ts")) {
  // import.meta.dirname, not new URL(import.meta.url).pathname. The latter keeps
  // URL percent-encoding, so a checkout under a path containing a space resolved
  // to a directory that does not exist: every surface walked to nothing, and the
  // MIN_PLAUSIBLE_FILES guard then blocked EVERY commit with a diagnosis naming
  // the wrong cause. Every other script here uses import.meta.dirname or
  // fileURLToPath; this was the only site with the lossy idiom.
  if (process.argv[2] === "--file" && process.argv.length !== 4) {
    console.error("usage: leak-scan.ts [--file <path>]");
    process.exit(2);
  }
  if (process.argv[2] === "--file") {
    // One file's bytes, as a tool's Makefile checks the binary it is about to install.
    const file = process.argv[3];
    const findings = scanBytes(file, fs.readFileSync(file), RULES);
    console.log(report(findings, 1));
    process.exit(findings.some((f) => f.severity === "error") ? 1 : 0);
  }
  const root = path.resolve(import.meta.dirname, "..");
  let files: string[];
  let findings: LeakFinding[];
  try {
    files = shippedFiles(root);
    findings = files.length < MIN_PLAUSIBLE_FILES ? [] : scanRepo(root);
  } catch (error) {
    if (!(error instanceof LeakScanReadError)) throw error;
    // No `  ✗` prefix: the pre-commit hook reads that as a finding, and this is a scan failure.
    console.error(error.message);
    process.exit(1);
  }
  if (files.length < MIN_PLAUSIBLE_FILES) {
    console.error(
      `  ✗ only ${files.length} shipped files found — the scan is broken, not clean`,
    );
    process.exit(1);
  }
  console.log(report(findings, files.length));
  process.exit(findings.some((f) => f.severity === "error") ? 1 : 0);
}
