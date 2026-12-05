import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { readPluginTree } from '../loader/plugin-tree.js';
import { join } from 'path';
import {
  AnnotationsFileError,
  SkillSourceError,
  SuiteCategoryError,
  annotationCategory,
  extractTags,
  loadSkillSources,
  readExistingAnnotations,
  writeAnnotationsAtomically,
} from './generate-annotations.js';

describe('extractTags', () => {
  // Heading terms become search tags, so a bash comment in a fenced block must
  // not contribute one (Axiom-w4d0).
  it('takes heading tags from real headings only, not from # lines in code fences', () => {
    const content = '# Guide\n\n## UserDefaultsStorage\n\n```bash\n# CheckBuildLog for warnings\n```\n';
    const tags = extractTags('', 'axiom-data--guide', 'data', 'reference', content);
    expect(['userdefaultsstorage', 'checkbuildlog'].map((t) => tags.includes(t))).toEqual([true, false]);
  });
});

describe('readExistingAnnotations', () => {
  // Axiom-dfd: a parse failure used to read as "no file", so build:bundle (and
  // prepublishOnly) silently replaced every curated entry with heuristic output.
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'axiom-annotations-')); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it('returns no entries and no content when the file does not exist', async () => {
    expect(await readExistingAnnotations(join(dir, 'skill-annotations.json'))).toEqual({ entries: {}, content: null });
  });

  it('returns the curated entries and the raw content from a valid file', async () => {
    const path = join(dir, 'skill-annotations.json');
    const entries = { 'axiom-data--swiftdata': { category: 'data', tags: ['model'], related: ['axiom-data'] } };
    const content = JSON.stringify(entries);
    await writeFile(path, content, 'utf-8');
    expect(await readExistingAnnotations(path)).toEqual({ entries, content });
  });

  it('accepts a file that starts with a byte-order mark', async () => {
    const path = join(dir, 'skill-annotations.json');
    await writeFile(path, '\uFEFF{"axiom-data": {"category": "data"}}', 'utf-8');
    expect((await readExistingAnnotations(path)).entries).toEqual({ 'axiom-data': { category: 'data' } });
  });

  it.each([
    ['a number', 5],
    ['null', null],
    ['a string tags', { tags: 'model' }],
    ['a string related', { related: 'axiom-data' }],
    ['a numeric category', { category: 5 }],
    ['a tags array with a number', { tags: ['model', 3] }],
  ])('throws AnnotationsFileError naming the key for an entry that is %s', async (_label, value) => {
    const path = join(dir, 'skill-annotations.json');
    await writeFile(path, JSON.stringify({ 'axiom-data--swiftdata': value }), 'utf-8');
    await expect(readExistingAnnotations(path)).rejects.toMatchObject({
      name: 'AnnotationsFileError',
      message: expect.stringContaining('axiom-data--swiftdata'),
    });
  });

  it.each([
    ['truncated JSON', '{"axiom-data--swiftdata": {"category": "da'],
    ['a JSON array', '[]'],
    ['JSON null', 'null'],
    ['an empty file', ''],
  ])('throws AnnotationsFileError naming the path for %s', async (_label, content) => {
    const path = join(dir, 'skill-annotations.json');
    await writeFile(path, content, 'utf-8');
    await expect(readExistingAnnotations(path)).rejects.toMatchObject({
      name: 'AnnotationsFileError',
      path,
    });
  });

  it('throws AnnotationsFileError for a read failure other than a missing file', async () => {
    const path = join(dir, 'skill-annotations.json');
    await mkdir(path);
    await expect(readExistingAnnotations(path)).rejects.toBeInstanceOf(AnnotationsFileError);
  });
});

describe('writeAnnotationsAtomically', () => {
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'axiom-annotations-')); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it('rejects, leaves the target untouched, and removes its temporary file when the rename fails', async () => {
    const path = join(dir, 'skill-annotations.json');
    await mkdir(path);
    await writeFile(join(path, 'keep'), 'x', 'utf-8');
    await expect(writeAnnotationsAtomically(path, '{}\n')).rejects.toThrow();
    expect([await readdir(dir), await readdir(path)]).toEqual([['skill-annotations.json'], ['keep']]);
  });

  it('replaces the file and leaves no temporary file behind', async () => {
    const path = join(dir, 'skill-annotations.json');
    await writeFile(path, '{"old": {}}\n', 'utf-8');
    await writeAnnotationsAtomically(path, '{"new": {}}\n');
    expect([await readFile(path, 'utf-8'), await readdir(dir)]).toEqual([
      '{"new": {}}\n',
      ['skill-annotations.json'],
    ]);
  });
});

describe('loadSkillSources', () => {
  // A source that fails to parse used to be skipped, so the prune step deleted its
  // curated annotations and exited 0 (one YAML typo in a router lost 25 entries).
  // The fixture is a plugin folder, read through the plugin-tree reader.
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'axiom-skill-sources-'));
    await mkdir(join(dir, 'agents'));
    await mkdir(join(dir, 'commands'));
    // A plugin needs an agent and a command for its tree to be valid.
    await writeFile(join(dir, 'agents', 'fixture-agent.md'), '---\nname: fixture-agent\ndescription: A fixture agent.\n---\n\n# Fixture\n');
    await writeFile(join(dir, 'commands', 'fixture.md'), '---\ndescription: A fixture command.\n---\n\n# Fixture\n');
  });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });
  // main() reads the tree strictly, then loads it, so these tests do the same.
  const load = async () => loadSkillSources(await readPluginTree(dir));

  const suite = async (name: string, frontmatter: string, refs: Record<string, string> = {}) => {
    await mkdir(join(dir, 'skills', name, 'skills'), { recursive: true });
    await writeFile(join(dir, 'skills', name, 'SKILL.md'), `---\n${frontmatter}\n---\n\n# ${name}\n`, 'utf-8');
    for (const [file, body] of Object.entries(refs)) await writeFile(join(dir, 'skills', name, 'skills', file), body, 'utf-8');
  };

  it('loads suites and their sub-skills', async () => {
    await suite('axiom-a', 'name: axiom-a\ndescription: Use when A.', { 'guide.md': '# Guide\n\nA guide.\n' });
    expect([...(await load()).keys()].sort()).toEqual(['axiom-a', 'axiom-a--guide']);
  });

  it('classifies suites the way the MCP server does: a SKILL.md that routes to skills/*.md is a router', async () => {
    // Axiom-ss4m: a name rule (^axiom-ios-) outlived the router naming, so 26 of 27
    // routers were read as annotation targets.
    await suite('axiom-a', 'name: axiom-a\ndescription: Use when A.', { 'guide.md': '# Guide\n\nA guide.\n' });
    await writeFile(join(dir, 'skills', 'axiom-a', 'SKILL.md'), '---\nname: axiom-a\ndescription: Use when A.\n---\n\nSee `skills/guide.md`.\n', 'utf-8');
    const types = Object.fromEntries([...(await load())].map(([name, info]) => [name, info.skillType]));
    expect(types).toEqual({ 'axiom-a': 'router', 'axiom-a--guide': 'discipline' });
  });

  it('throws SkillSourceError naming the file when a SKILL.md frontmatter does not parse', async () => {
    await suite('axiom-a', 'name: axiom-a\ndescription: "unterminated Use when A.', { 'guide.md': '# Guide\n' });
    await expect(load()).rejects.toMatchObject({
      name: 'SkillSourceError',
      path: join(dir, 'skills', 'axiom-a', 'SKILL.md'),
    });
  });

  it('skips dot-prefixed sub-skill files: editor lock links and macOS AppleDouble copies', async () => {
    await suite('axiom-a', 'name: axiom-a\ndescription: Use when A.', { 'guide.md': '# Guide\n\nA guide.\n' });
    await writeFile(join(dir, 'skills', 'axiom-a', 'skills', '._guide.md'), Buffer.from([0, 5, 22, 7, 0, 2]));
    await symlink('user@host.123:1700000000', join(dir, 'skills', 'axiom-a', 'skills', '.#guide.md'));
    expect([...(await load()).keys()].sort()).toEqual(['axiom-a', 'axiom-a--guide']);
  });

  // A skipped source looks deleted to the prune step, so a layout the reader cannot
  // represent stops the run instead.
  it.each([
    ['a folder that is not a suite', async () => { await mkdir(join(dir, 'skills', 'not-a-skill')); },
      'skills/not-a-skill/: every folder under skills/ must be a router suite with a SKILL.md'],
    ['a folder among the sub-skills', async () => { await mkdir(join(dir, 'skills', 'axiom-a', 'skills', 'broken.md')); },
      'skills/axiom-a/skills/broken.md: sub-skills are files, not folders'],
    ['a symlinked suite', async () => { await symlink(tmpdir(), join(dir, 'skills', 'axiom-linked')); },
      'skills/axiom-linked: is a symlink; links are never followed'],
  ])('refuses %s with PluginLayoutError', async (_case, plant, problem) => {
    await suite('axiom-a', 'name: axiom-a\ndescription: Use when A.', { 'guide.md': '# Guide\n' });
    await plant();
    await expect(load()).rejects.toMatchObject({ name: 'PluginLayoutError', problems: [problem] });
  });
});

// Axiom-59x1: sub-skills take their suite's category on every run, so an entry the
// generator wrote once with a guessed "general" no longer sticks.
describe('annotationCategory', () => {
  it('takes a sub-skill category from its suite and refuses an unknown suite', () => {
    expect(annotationCategory('axiom-security--keychain', 'axiom-security')).toBe('security');
    expect(annotationCategory('axiom-watchos--complications', 'axiom-watchos')).toBe('watchos');
    expect(() => annotationCategory('axiom-new--x', 'axiom-new')).toThrow(SuiteCategoryError);
    expect(() => annotationCategory('axiom-new--x', 'axiom-new')).toThrow(/axiom-new.*SUITE_CATEGORY_SLUGS/);
  });

  it('every committed suite annotation carries its suite category', async () => {
    const committed: Record<string, { category?: string }> = JSON.parse(
      await readFile(join(import.meta.dirname, '../../skill-annotations.json'), 'utf8'));
    const wrong = Object.entries(committed)
      .filter(([name]) => name.includes('--'))
      .filter(([name, entry]) => entry.category !== annotationCategory(name, name.split('--')[0]))
      .map(([name, entry]) => `${name}: ${entry.category}`);
    expect(wrong).toEqual([]);
  });
});

describe('extractTags category echo', () => {
  // Only the skill's own category is an echo; another category's word is a real search term.
  it("drops the skill's own category slug but keeps other category words", () => {
    // axiom-location files under "integration", so that word is not also a name echo.
    const tags = extractTags('Use when "security" or "integration" checks fail.', 'axiom-location--geofence', 'integration', 'reference', '# Geofence\n');
    expect([tags.includes('security'), tags.includes('integration')]).toEqual([true, false]);
  });
});
