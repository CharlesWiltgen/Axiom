import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { chmod, mkdtemp, mkdir, writeFile, rm, symlink } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  allSubSkills,
  classifyPluginTree,
  contentFiles,
  isGeneratedSubSkill,
  readPluginTree,
  readPluginTreeSync,
  scanPluginTree,
  scanPluginTreeSync,
  PluginLayoutError,
  GENERATED_PREFIX,
} from './plugin-tree.js';
import type { Entry } from './plugin-tree.js';

const P = '/plugin';
const GENERATED = `${GENERATED_PREFIX}codable-auditor.md by scripts/build-inlined-auditors.ts — do not edit. -->\n`;

const file = (rel: string, head = '# x\n'): Entry => ({ rel, type: 'file', head });
const dir = (rel: string): Entry => ({ rel, type: 'dir' });
const link = (rel: string): Entry => ({ rel, type: 'link' });

const validEntries: Entry[] = [
  dir('skills'),
  dir('skills/axiom-data'), file('skills/axiom-data/SKILL.md'), dir('skills/axiom-data/skills'),
  file('skills/axiom-data/skills/swiftdata.md'),
  file('skills/axiom-data/skills/swiftdata-ref.md'),
  file('skills/axiom-data/skills/core-data-diag.md'),
  file('skills/axiom-data/skills/codable-auditor.md', GENERATED),
  dir('skills/axiom-build'), file('skills/axiom-build/SKILL.md'), dir('skills/axiom-build/skills'),
  file('skills/axiom-build/skills/build-diag.md'),
  dir('agents'), file('agents/memory-auditor.md'), file('agents/build-fixer.md'),
  dir('commands'), file('commands/audit.md'), dir('commands/test-fixtures'), file('commands/notes.swift'),
];

describe('classifyPluginTree', () => {
  it('lists suites, sub-skills by kind, generated copies, agents and commands, sorted, with no problems', () => {
    const sub = (suite: string, name: string, kind: string) =>
      ({ suite, name, file: `${name}.md`, path: `${P}/skills/${suite}/skills/${name}.md`, kind });
    expect(classifyPluginTree(P, [...validEntries].reverse())).toEqual({
      suites: [
        { name: 'axiom-build', dir: `${P}/skills/axiom-build`, skillFile: `${P}/skills/axiom-build/SKILL.md`, subSkills: [sub('axiom-build', 'build-diag', 'diagnostic')], generatedCopies: [] },
        {
          name: 'axiom-data',
          dir: `${P}/skills/axiom-data`,
          skillFile: `${P}/skills/axiom-data/SKILL.md`,
          subSkills: [
            sub('axiom-data', 'core-data-diag', 'diagnostic'),
            sub('axiom-data', 'swiftdata-ref', 'reference'),   // '-' sorts before '.', as readdir lists them
            sub('axiom-data', 'swiftdata', 'discipline'),
          ],
          generatedCopies: [sub('axiom-data', 'codable-auditor', 'discipline')],
        },
      ],
      agents: [
        { name: 'build-fixer', file: 'build-fixer.md', path: `${P}/agents/build-fixer.md` },
        { name: 'memory-auditor', file: 'memory-auditor.md', path: `${P}/agents/memory-auditor.md` },
      ],
      commands: [{ name: 'audit', file: 'audit.md', path: `${P}/commands/audit.md` }],
      problems: [],
    });
  });

  it('ignores non-markdown files at every level: editor backups and autosaves never fail a gate or ship', () => {
    const withFiles = [
      ...validEntries,
      file('skills/notes.txt'), file('skills/axiom-data/notes.txt'),
      file('skills/axiom-data/skills/swiftdata.md~'), file('skills/axiom-data/skills/#swiftdata.md#'),
      { rel: 'skills/axiom-data/skills/socket', type: 'other' as const },
    ];
    expect(classifyPluginTree(P, withFiles)).toEqual(classifyPluginTree(P, validEntries));
  });

  it('ignores dot entries of every type at every level', () => {
    const withDots = [
      ...validEntries,
      file('skills/.DS_Store'), dir('skills/.cache'), link('skills/.mirror'),
      file('skills/axiom-data/.notes.md'), link('skills/axiom-data/skills/.#swiftdata.md'),
      file('skills/axiom-data/skills/._swiftdata.md'), dir('skills/axiom-data/skills/.drafts'),
      file('agents/.draft.md'), link('commands/.#audit.md'),
    ];
    expect(classifyPluginTree(P, withDots)).toEqual(classifyPluginTree(P, validEntries));
  });

  it.each([
    ['a symlinked suite', [link('skills/axiom-linked')], 'skills/axiom-linked: is a symlink; links are never followed'],
    ['a symlinked SKILL.md', [dir('skills/axiom-x'), link('skills/axiom-x/SKILL.md'), dir('skills/axiom-x/skills')],
      'skills/axiom-x/SKILL.md: is a symlink; links are never followed'],
    ['a symlinked sub-skill', [link('skills/axiom-data/skills/linked.md')], 'skills/axiom-data/skills/linked.md: is a symlink; links are never followed'],
    ['a symlinked agent', [link('agents/linked.md')], 'agents/linked.md: is a symlink; links are never followed'],
    ['a file directly under skills/', [file('skills/README.md')], 'skills/README.md: only router suite folders belong directly under skills/'],
    ['a folder without SKILL.md', [dir('skills/orphan'), dir('skills/orphan/skills')], 'skills/orphan/: every folder under skills/ must be a router suite with a SKILL.md'],
    ['a suite without skills/', [dir('skills/axiom-x'), file('skills/axiom-x/SKILL.md')], 'skills/axiom-x: a router suite needs at least one sub-skill in skills/'],
    ['a suite with an empty skills/, which git drops', [dir('skills/axiom-x'), file('skills/axiom-x/SKILL.md'), dir('skills/axiom-x/skills')],
      'skills/axiom-x: a router suite needs at least one sub-skill in skills/'],
    ['a nested folder in a suite', [dir('skills/axiom-data/coreml')], 'skills/axiom-data/coreml: a suite holds only SKILL.md and skills/'],
    ['a stray markdown file in a suite', [file('skills/axiom-data/notes.md')], 'skills/axiom-data/notes.md: a suite holds only SKILL.md and skills/'],
    ['a folder among sub-skills', [dir('skills/axiom-data/skills/extra')], 'skills/axiom-data/skills/extra: sub-skills are files, not folders'],
    ['a SKILL.md among sub-skills', [file('skills/axiom-data/skills/SKILL.md')], 'skills/axiom-data/skills/SKILL.md: a SKILL.md belongs only at skills/<suite>/SKILL.md'],
    ['a stray link inside a suite', [link('skills/axiom-data/README.md')], 'skills/axiom-data/README.md: is a symlink; links are never followed'],
    ['markdown nested under commands/', [file('commands/test-fixtures/notes.md')], 'commands/test-fixtures/notes.md: commands are .md files directly in commands/'],
    ['markdown nested under agents/', [dir('agents/drafts'), file('agents/drafts/x.md')], 'agents/drafts/x.md: agents are .md files directly in agents/'],
  ])('reports %s and still lists the valid rest', (_case, extra, problem) => {
    const scan = classifyPluginTree(P, [...validEntries, ...extra]);
    const valid = classifyPluginTree(P, validEntries);
    expect({ problems: scan.problems, suites: scan.suites.map((s) => s.name), agents: scan.agents.length }).toEqual({
      problems: [problem],
      suites: valid.suites.map((s) => s.name),
      agents: valid.agents.length,
    });
  });

  it('reports each missing root folder: a moved agents/ must not publish a bundle with no agents', () => {
    expect(classifyPluginTree(P, []).problems).toEqual(['agents/: missing', 'commands/: missing', 'skills/: missing']);
  });

  it('reports a root folder that holds nothing, which a fresh clone would not have at all', () => {
    const empty = validEntries.filter((e) => !/^agents\/|^commands\//.test(e.rel));
    expect(classifyPluginTree(P, empty).problems).toEqual(['agents/: holds no agent', 'commands/: holds no command']);
  });

  it('reports a root that is a link or not a folder, and does not read it', () => {
    const entries = validEntries.filter((e) => !e.rel.startsWith('agents') && !e.rel.startsWith('commands'));
    expect(classifyPluginTree(P, [...entries, link('agents'), file('commands')]).problems).toEqual([
      'agents: is a symlink; links are never followed',
      'commands/: not a folder',
    ]);
  });

  it('reports a file it could not read, and leaves it out', () => {
    const scan = classifyPluginTree(P, [...validEntries, { rel: 'agents/locked.md', type: 'file', error: 'EACCES' }]);
    expect({ problems: scan.problems, agents: scan.agents.map((a) => a.name) }).toEqual({
      problems: ['agents/locked.md: could not be read (EACCES)'],
      agents: ['build-fixer', 'memory-auditor'],
    });
  });

  it.each([
    ['a suite', file('skills/axiom-build/SKILL.md', '---\nname: axiom-builds\n---\n'),
      'skills/axiom-build/SKILL.md: frontmatter name "axiom-builds" must match its folder, "axiom-build"'],
    ['an agent', file('agents/build-fixer.md', '---\nname: "fixer"\ndescription: x\n---\n'),
      'agents/build-fixer.md: frontmatter name "fixer" must match its file name, "build-fixer"'],
    ['a command', file('commands/audit.md', "---\nname: 'audits'\n---\n"),
      'commands/audit.md: frontmatter name "audits" must match its file name, "audit"'],
  ])('reports %s whose frontmatter name differs, so every tool names it the same way', (_case, entry, problem) => {
    const entries = validEntries.map((e) => (e.rel === entry.rel ? entry : e));
    expect(classifyPluginTree(P, entries).problems).toEqual([problem]);
  });

  it.each([
    ['a byte-order mark', '\uFEFF---\nname: axiom-build\n---\n'],
    ['a trailing comment', '---\nname: axiom-build   # the folder name\n---\n'],
    ['a quoted name with a trailing comment', '---\nname: "axiom-build" # the folder name\n---\n'],
    ['a head cut off mid-line', '---\ndescription: x\nname: axiom-bu'],
  ])('reads the frontmatter name as YAML does despite %s', (_case, head) => {
    const entries = validEntries.map((e) => (e.rel === 'skills/axiom-build/SKILL.md' ? file(e.rel, head) : e));
    expect(classifyPluginTree(P, entries).problems).toEqual([]);
  });

  it('still catches a wrong name behind a byte-order mark, before a comment, or after an opening fence with trailing space', () => {
    const withHead = (head: string) => classifyPluginTree(P, validEntries.map((e) => (e.rel === 'skills/axiom-build/SKILL.md' ? file(e.rel, head) : e))).problems;
    const wrong = ['skills/axiom-build/SKILL.md: frontmatter name "wrong" must match its folder, "axiom-build"'];
    expect([withHead('\uFEFF---\nname: wrong\n---\n'), withHead('---\nname: wrong # note\n---\n'), withHead('--- \nname: wrong\n---\n')])
      .toEqual([wrong, wrong, wrong]);
  });

  it('reports an unreadable SKILL.md once, not also as a folder without one', () => {
    const entries = validEntries.map((e) => (e.rel === 'skills/axiom-build/SKILL.md' ? { rel: e.rel, type: 'file' as const, error: 'EACCES' } : e));
    expect(classifyPluginTree(P, entries).problems).toEqual(['skills/axiom-build/SKILL.md: could not be read (EACCES)']);
  });

  it('accepts a matching or absent frontmatter name', () => {
    const entries = validEntries.map((e) =>
      e.rel === 'skills/axiom-build/SKILL.md' ? file(e.rel, '---\nname: axiom-build\ndescription: x\n---\n') : e);
    expect(classifyPluginTree(P, entries).problems).toEqual([]);
  });

  it('sorts by code unit, not by locale', () => {
    const entries = [dir('skills'), dir('agents'), file('agents/b.md'), file('agents/B.md'), file('agents/a.md')];
    expect(classifyPluginTree(P, entries).agents.map((a) => a.name)).toEqual(['B', 'a', 'b']);
  });
});

describe('allSubSkills', () => {
  it('lists a suite\'s sub-skills and generated copies together, in listing order', () => {
    const data = classifyPluginTree(P, validEntries).suites.find((s) => s.name === 'axiom-data')!;
    expect(allSubSkills(data).map((x) => x.file)).toEqual(['codable-auditor.md', 'core-data-diag.md', 'swiftdata-ref.md', 'swiftdata.md']);
  });
});

describe('isGeneratedSubSkill', () => {
  it('is true only for a file that starts with the generated marker', () => {
    expect([isGeneratedSubSkill(GENERATED), isGeneratedSubSkill(`# Title\n${GENERATED}`)]).toEqual([true, false]);
  });
});

describe('collectors', () => {
  let plugin: string;
  let outside: string;
  beforeEach(async () => {
    plugin = await mkdtemp(join(tmpdir(), 'axiom-plugin-tree-'));
    outside = await mkdtemp(join(tmpdir(), 'axiom-plugin-tree-outside-'));
    await mkdir(join(plugin, 'skills', 'axiom-data', 'skills'), { recursive: true });
    await mkdir(join(plugin, 'agents'));
    await mkdir(join(plugin, 'commands', 'test-fixtures'), { recursive: true });
    await writeFile(join(plugin, 'skills', 'axiom-data', 'SKILL.md'), '---\nname: axiom-data\n---\n');
    await writeFile(join(plugin, 'skills', 'axiom-data', 'skills', 'swiftdata.md'), '# SwiftData\n');
    await writeFile(join(plugin, 'skills', 'axiom-data', 'skills', 'codable-auditor.md'), GENERATED);
    await writeFile(join(plugin, 'agents', 'memory-auditor.md'), '# Memory\n');
    await writeFile(join(plugin, 'commands', 'audit.md'), '# Audit\n');
    await writeFile(join(outside, 'SKILL.md'), '---\nname: axiom-linked\n---\n');
    await symlink(outside, join(plugin, 'skills', 'axiom-linked'));
    await symlink('..', join(plugin, 'skills', 'axiom-data', 'skills', 'loop'));   // a loop: listed once, never entered
  });
  afterEach(async () => {
    await rm(plugin, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  it('collect the same tree synchronously and asynchronously, reporting each link once without entering it', { timeout: 5000 }, async () => {
    const sync = scanPluginTreeSync(plugin);
    expect(await scanPluginTree(plugin)).toEqual(sync);
    expect({
      suites: sync.suites.map((s) => [s.name, s.subSkills.map((x) => x.name), s.generatedCopies.map((x) => x.name)]),
      agents: sync.agents.map((a) => a.name),
      commands: sync.commands.map((c) => c.name),
      problems: sync.problems,
    }).toEqual({
      suites: [['axiom-data', ['swiftdata'], ['codable-auditor']]],
      agents: ['memory-auditor'],
      commands: ['audit'],
      problems: [
        'skills/axiom-data/skills/loop: is a symlink; links are never followed',
        'skills/axiom-linked: is a symlink; links are never followed',
      ],
    });
  });

  it('collect the same problems synchronously and asynchronously when a root is a file or a file is unreadable', { timeout: 5000 }, async () => {
    await rm(join(plugin, 'commands'), { recursive: true });
    await writeFile(join(plugin, 'commands'), 'not a folder');
    await chmod(join(plugin, 'agents', 'memory-auditor.md'), 0o000);
    try {
      const sync = scanPluginTreeSync(plugin);
      expect(await scanPluginTree(plugin)).toEqual(sync);
      expect(sync.problems.filter((p) => !p.includes('symlink'))).toEqual([
        'agents/memory-auditor.md: could not be read (EACCES)',
        'commands/: not a folder',
      ]);
    } finally {
      await chmod(join(plugin, 'agents', 'memory-auditor.md'), 0o644);
    }
  });

  it('strict readers throw PluginLayoutError listing every problem', async () => {
    const problems = scanPluginTreeSync(plugin).problems;
    expect(() => readPluginTreeSync(plugin)).toThrow(PluginLayoutError);
    await expect(readPluginTree(plugin)).rejects.toMatchObject({ name: 'PluginLayoutError', problems });
  });

  it('contentFiles lists every markdown file the tree holds', async () => {
    await rm(join(plugin, 'skills', 'axiom-linked'));
    await rm(join(plugin, 'skills', 'axiom-data', 'skills', 'loop'));
    expect(contentFiles(readPluginTreeSync(plugin)).map((f) => f.slice(plugin.length + 1)).sort()).toEqual([
      'agents/memory-auditor.md',
      'commands/audit.md',
      'skills/axiom-data/SKILL.md',
      'skills/axiom-data/skills/codable-auditor.md',
      'skills/axiom-data/skills/swiftdata.md',
    ]);
  });
});
