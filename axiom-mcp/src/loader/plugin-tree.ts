/**
 * The one reader of the plugin's content tree: skills/, agents/ and commands/.
 *
 * Every tool that lists those folders goes through here, so they all agree on what a
 * suite, a sub-skill, an agent and a command are, and on their names (Axiom-zxvh). Before
 * this, fourteen tools each decided for themselves, and every layout fix reopened in the
 * next one.
 *
 * Layout:
 *   skills/<suite>/SKILL.md         a router suite, named by its folder
 *   skills/<suite>/skills/<x>.md    its sub-skills (-ref reference, -diag diagnostic, else
 *                                   discipline; generated auditor copies are kept apart);
 *                                   at least one, since git does not keep an empty folder
 *   agents/<x>.md, commands/<x>.md  agents and commands, named by their files; other
 *                                   files there (test fixtures) are ignored
 *
 * Dot entries and non-markdown files are ignored everywhere (editor locks, backups and
 * autosaves, .DS_Store). Every other symlink, every folder or markdown file the layout
 * cannot represent, a frontmatter `name:` that differs from the folder or file name, and a
 * file that cannot be read is a problem. A link is never followed, the roots included, so
 * no tree can make this loop.
 *
 * Entry points choose how to read: tools that write or ship output call readPluginTree
 * (strict: a PluginLayoutError listing every problem); checkers that report and carry on
 * call scanPluginTree and report its problems. Helpers take the tree, never a folder.
 *
 * Runs unchanged under bare node with type stripping (root scripts), tsc (axiom-mcp) and
 * Deno (pre-deploy). So: node: imports only and no relative imports, no enums, parameter
 * properties or namespaces, and Node 18 fs APIs only.
 */
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

/** Stable prefix of every generated sub-skill's first line (scripts/inline-auditors.ts writes it). */
export const GENERATED_PREFIX = '<!-- GENERATED from agents/';

export function isGeneratedSubSkill(content: string): boolean {
  return content.startsWith(GENERATED_PREFIX);
}

export type EntryType = 'file' | 'dir' | 'link' | 'other';
/**
 * One listed entry: `rel` is relative to the plugin folder with `/` separators. `head` is
 * the first bytes of a markdown file the reader looks into; `error` is the code when that
 * file could not be read.
 */
export type Entry = { rel: string; type: EntryType; head?: string; error?: string };
export type SkillKind = 'discipline' | 'reference' | 'diagnostic';
export type SubSkill = { suite: string; name: string; file: string; path: string; kind: SkillKind };
export type Suite = { name: string; dir: string; skillFile: string; subSkills: SubSkill[]; generatedCopies: SubSkill[] };
export type ContentFile = { name: string; file: string; path: string };
export type PluginTree = { suites: Suite[]; agents: ContentFile[]; commands: ContentFile[] };
export type PluginTreeScan = PluginTree & { problems: string[] };

export class PluginLayoutError extends Error {
  problems: string[];
  constructor(problems: string[]) {
    super(`unsupported plugin layout:\n  ${problems.join('\n  ')}`);
    this.name = 'PluginLayoutError';
    this.problems = problems;
  }
}

const ROOTS = ['skills', 'agents', 'commands'];
const HEAD_BYTES = 4096;
const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const kindOf = (name: string): SkillKind =>
  name.endsWith('-ref') ? 'reference' : name.endsWith('-diag') ? 'diagnostic' : 'discipline';

/**
 * The frontmatter `name:` in a file's first bytes, read as YAML reads a plain or quoted
 * scalar; undefined when there is none. A last line cut off by the byte limit is not read.
 */
function frontmatterName(head: string): string | undefined {
  const lines = head.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (!/\n$/.test(head)) lines.pop();
  // A fence may carry trailing space, as gray-matter allows.
  const fence = /^---[ \t]*$/;
  if (!fence.test(lines[0] ?? '')) return undefined;
  for (const line of lines.slice(1)) {
    if (fence.test(line)) return undefined;
    const match = /^name:[ \t]*(.*?)[ \t]*$/.exec(line);
    if (!match) continue;
    const quoted = /^(['"])(.*?)\1(?:[ \t]+#.*)?$/.exec(match[1]);
    return quoted ? quoted[2] : match[1].replace(/[ \t]+#.*$/, '');
  }
  return undefined;
}

/** The layout rules, with no filesystem access: every reader of the tree applies these. */
export function classifyPluginTree(pluginDir: string, entries: Entry[]): PluginTreeScan {
  const problems: string[] = [];
  const at = (rel: string) => path.join(pluginDir, ...rel.split('/'));
  const checkName = (entry: Entry, expected: string, owner: string) => {
    const declared = frontmatterName(entry.head ?? '');
    if (declared !== undefined && declared !== expected) {
      problems.push(`${entry.rel}: frontmatter name "${declared}" must match its ${owner}, "${expected}"`);
    }
  };
  // `linked`: the suite's SKILL.md or skills/ is a link or unreadable, already reported.
  type Candidate = { skillFile: boolean; skillsDir: boolean; linked: boolean; subSkills: SubSkill[]; generatedCopies: SubSkill[] };
  const candidates = new Map<string, Candidate>();
  const candidate = (name: string) => {
    let c = candidates.get(name);
    if (!c) candidates.set(name, (c = { skillFile: false, skillsDir: false, linked: false, subSkills: [], generatedCopies: [] }));
    return c;
  };
  const listed = { agents: [] as ContentFile[], commands: [] as ContentFile[] };
  const roots = new Set<string>();
  const filled = new Set<string>();   // roots holding at least one content entry

  for (const entry of entries) {
    const parts = entry.rel.split('/');
    if (parts.some((part) => part.startsWith('.'))) continue;
    const [top, second, third, fourth] = parts;
    if (!ROOTS.includes(top)) continue;
    if (parts.length === 1) {
      roots.add(top);
      if (entry.type === 'link') problems.push(`${top}: is a symlink; links are never followed`);
      else if (entry.type !== 'dir') problems.push(`${top}/: not a folder`);
      continue;
    }
    if (entry.type === 'link') {
      filled.add(top);
      problems.push(`${entry.rel}: is a symlink; links are never followed`);
      // A linked SKILL.md or skills/ is that link's problem alone, not also a missing file.
      if (top === 'skills' && parts.length === 3 && (third === 'SKILL.md' || third === 'skills')) candidate(second).linked = true;
      continue;
    }
    // Only folders and markdown files are content; any other file (an editor backup or
    // autosave, .txt notes, a test fixture) is ignored like a dot entry.
    const markdown = entry.type === 'file' && parts[parts.length - 1].endsWith('.md');
    if (entry.type !== 'dir' && !markdown) continue;
    if (markdown || top === 'skills') filled.add(top);
    if (markdown && entry.error) {
      problems.push(`${entry.rel}: could not be read (${entry.error})`);
      // An unreadable SKILL.md is that problem alone, not also a folder without one.
      if (top === 'skills' && parts.length === 3 && third === 'SKILL.md') candidate(second).linked = true;
      continue;
    }
    if (top === 'agents' || top === 'commands') {
      if (!markdown) continue;
      if (parts.length > 2) {
        problems.push(`${entry.rel}: ${top} are .md files directly in ${top}/`);
        continue;
      }
      const name = second.slice(0, -3);
      checkName(entry, name, 'file name');
      listed[top].push({ name, file: second, path: at(entry.rel) });
      continue;
    }
    if (parts.length === 2) {
      if (entry.type === 'dir') candidate(second);
      else problems.push(`${entry.rel}: only router suite folders belong directly under skills/`);
    } else if (parts.length === 3) {
      if (third === 'SKILL.md' && markdown) {
        candidate(second).skillFile = true;
        checkName(entry, second, 'folder');
      } else if (third === 'skills' && entry.type === 'dir') candidate(second).skillsDir = true;
      else problems.push(`${entry.rel}: a suite holds only SKILL.md and skills/`);
    } else if (parts.length === 4 && third === 'skills') {
      if (entry.type === 'dir') problems.push(`${entry.rel}: sub-skills are files, not folders`);
      else if (fourth.toLowerCase() === 'skill.md') problems.push(`${entry.rel}: a SKILL.md belongs only at skills/<suite>/SKILL.md`);
      else {
        const name = fourth.slice(0, -3);
        const subSkill: SubSkill = { suite: second, name, file: fourth, path: at(entry.rel), kind: kindOf(name) };
        (isGeneratedSubSkill(entry.head ?? '') ? candidate(second).generatedCopies : candidate(second).subSkills).push(subSkill);
      }
    }
  }

  // Git keeps no empty folder, so a root holding nothing passes here but is missing on a fresh clone.
  const nouns: Record<string, string> = { skills: 'router suite', agents: 'agent', commands: 'command' };
  for (const root of ROOTS) {
    if (!roots.has(root)) problems.push(`${root}/: missing`);
    else if (!filled.has(root) && !problems.some((p) => p.startsWith(`${root}: `) || p.startsWith(`${root}/: `))) {
      problems.push(`${root}/: holds no ${nouns[root]}`);
    }
  }
  const suites: Suite[] = [];
  const byFile = (a: SubSkill, b: SubSkill) => byCodeUnit(a.file, b.file);
  for (const [name, c] of candidates) {
    if (c.linked) continue;
    if (!c.skillFile) problems.push(`skills/${name}/: every folder under skills/ must be a router suite with a SKILL.md`);
    else if (!c.skillsDir || c.subSkills.length + c.generatedCopies.length === 0) {
      problems.push(`skills/${name}: a router suite needs at least one sub-skill in skills/`);
    } else {
      suites.push({
        name,
        dir: at(`skills/${name}`),
        skillFile: at(`skills/${name}/SKILL.md`),
        subSkills: c.subSkills.sort(byFile),
        generatedCopies: c.generatedCopies.sort(byFile),
      });
    }
  }
  const byName = (a: { name: string }, b: { name: string }) => byCodeUnit(a.name, b.name);
  return {
    suites: suites.sort(byName),
    agents: listed.agents.sort(byName),
    commands: listed.commands.sort(byName),
    problems: problems.sort(byCodeUnit),
  };
}

// --- Collectors: the only code here that touches the filesystem ---

const typeOf = (d: { isSymbolicLink(): boolean; isDirectory(): boolean; isFile(): boolean }): EntryType =>
  d.isSymbolicLink() ? 'link' : d.isDirectory() ? 'dir' : d.isFile() ? 'file' : 'other';

/**
 * Which folders a collector lists: each root, each suite and its skills/, and every folder
 * under agents/ and commands/ (to find markdown misplaced there). A link is never listed
 * and dot folders are skipped, so a listing always ends.
 */
const listsChildren = (parts: string[]) =>
  !parts.some((part) => part.startsWith('.')) &&
  (parts[0] !== 'skills' || parts.length === 1 || parts.length === 2 || (parts.length === 3 && parts[2] === 'skills'));
const wantsHead = (parts: string[], type: EntryType) =>
  type === 'file' && parts[parts.length - 1].endsWith('.md') && !parts.some((part) => part.startsWith('.'));
const errorCode = (error: unknown) => (error as NodeJS.ErrnoException).code ?? String(error);
const isMissing = (error: unknown) => ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');

function readHeadSync(file: string): string {
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    return buffer.toString('utf8', 0, fs.readSync(fd, buffer, 0, HEAD_BYTES, 0));
  } finally {
    fs.closeSync(fd);
  }
}

async function readHead(file: string): Promise<string> {
  const handle = await fsp.open(file, 'r');
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return buffer.toString('utf8', 0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Lists the tree synchronously and classifies it; layout problems are returned, not thrown. */
export function scanPluginTreeSync(pluginDir: string): PluginTreeScan {
  const entries: Entry[] = [];
  const add = (rel: string, type: EntryType) => {
    const parts = rel.split('/');
    const full = path.join(pluginDir, ...parts);
    if (!wantsHead(parts, type)) entries.push({ rel, type });
    else {
      try {
        entries.push({ rel, type, head: readHeadSync(full) });
      } catch (error) {
        entries.push({ rel, type, error: errorCode(error) });
      }
    }
    if (type === 'dir' && listsChildren(parts)) {
      let children: fs.Dirent[] = [];
      try {
        children = fs.readdirSync(full, { withFileTypes: true });
      } catch (error) {
        if (!isMissing(error)) throw error;   // gone since its parent was listed
      }
      for (const d of children) add(`${rel}/${d.name}`, typeOf(d));
    }
  };
  for (const root of ROOTS) {
    let stat: fs.Stats | undefined;
    try {
      stat = fs.lstatSync(path.join(pluginDir, root));
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    if (stat) add(root, typeOf(stat));
  }
  return classifyPluginTree(pluginDir, entries);
}

/** Lists the tree without blocking and classifies it; layout problems are returned, not thrown. */
export async function scanPluginTree(pluginDir: string): Promise<PluginTreeScan> {
  const entries: Entry[] = [];
  const add = async (rel: string, type: EntryType): Promise<void> => {
    const parts = rel.split('/');
    const full = path.join(pluginDir, ...parts);
    if (!wantsHead(parts, type)) entries.push({ rel, type });
    else {
      try {
        entries.push({ rel, type, head: await readHead(full) });
      } catch (error) {
        entries.push({ rel, type, error: errorCode(error) });
      }
    }
    if (type === 'dir' && listsChildren(parts)) {
      let children: fs.Dirent[] = [];
      try {
        children = await fsp.readdir(full, { withFileTypes: true });
      } catch (error) {
        if (!isMissing(error)) throw error;   // gone since its parent was listed
      }
      for (const d of children) await add(`${rel}/${d.name}`, typeOf(d));
    }
  };
  for (const root of ROOTS) {
    let stat: fs.Stats | undefined;
    try {
      stat = await fsp.lstat(path.join(pluginDir, root));
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    if (stat) await add(root, typeOf(stat));
  }
  return classifyPluginTree(pluginDir, entries);
}

const strict = ({ problems, ...tree }: PluginTreeScan): PluginTree => {
  if (problems.length) throw new PluginLayoutError(problems);
  return tree;
};

/** The tree, or a PluginLayoutError listing every problem: for tools that write or ship output. */
export function readPluginTreeSync(pluginDir: string): PluginTree {
  return strict(scanPluginTreeSync(pluginDir));
}

export async function readPluginTree(pluginDir: string): Promise<PluginTree> {
  return strict(await scanPluginTree(pluginDir));
}

/** A suite's sub-skills and generated copies together, in listing order: for tools that read every file a suite holds. */
export function allSubSkills(suite: Suite): SubSkill[] {
  return [...suite.subSkills, ...suite.generatedCopies].sort((a, b) => byCodeUnit(a.file, b.file));
}

/** Every markdown file in the tree: routers, sub-skills, generated copies, agents and commands. */
export function contentFiles(tree: PluginTree): string[] {
  return [
    ...tree.suites.flatMap((s) => [s.skillFile, ...allSubSkills(s).map((x) => x.path)]),
    ...tree.agents.map((a) => a.path),
    ...tree.commands.map((c) => c.path),
  ];
}
