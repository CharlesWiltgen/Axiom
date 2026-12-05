import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { EventEmitter } from 'events';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { classifyChange, DevLoader, stopWatchingWhenInputCloses } from './dev-loader.js';

describe('classifyChange', () => {
  it('classifies skill paths', () => {
    expect(classifyChange('skills/axiom-concurrency/SKILL.md')).toBe('skills');
    expect(classifyChange('skills/new-skill/SKILL.md')).toBe('skills');
  });

  it('classifies command paths', () => {
    expect(classifyChange('commands/fix-build.md')).toBe('commands');
    expect(classifyChange('commands/audit.md')).toBe('commands');
  });

  it('classifies agent paths', () => {
    expect(classifyChange('agents/build-fixer.md')).toBe('agents');
    expect(classifyChange('agents/accessibility-auditor.md')).toBe('agents');
  });

  it('returns null for unrelated paths', () => {
    expect(classifyChange('claude-code.json')).toBeNull();
    expect(classifyChange('hooks/session-start.sh')).toBeNull();
    expect(classifyChange('README.md')).toBeNull();
  });
});

describe('DevLoader reference file discovery', () => {
  let tmpPlugin: string;
  let loader: DevLoader;

  const noopLogger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  };

  const skillFrontmatter = `---
name: axiom-test-suite
description: Test suite for reference file loading
license: MIT
---

# Axiom Test Suite

A test discipline skill for validating reference file discovery.
`;

  const patternsContent = `# Patterns Reference

Use these patterns when implementing common test scenarios.

## Pattern A

First pattern.
`;

  const apiRefContent = `# API Reference

Complete API listing for the test suite.

## Core API

Main entry points.
`;

  beforeAll(async () => {
    tmpPlugin = await mkdtemp(join(tmpdir(), 'axiom-devloader-test-'));

    // Create minimal plugin structure
    const skillDir = join(tmpPlugin, 'skills', 'axiom-test-suite');
    const refsDir = join(skillDir, 'skills');
    await mkdir(refsDir, { recursive: true });
    await mkdir(join(tmpPlugin, 'commands'), { recursive: true });
    await mkdir(join(tmpPlugin, 'agents'), { recursive: true });
    await writeFile(join(tmpPlugin, 'commands', 'fixture.md'), '---\ndescription: A fixture command.\n---\n\n# Fixture\n', 'utf-8');

    await writeFile(join(skillDir, 'SKILL.md'), skillFrontmatter, 'utf-8');
    await writeFile(join(refsDir, 'patterns.md'), patternsContent, 'utf-8');
    await writeFile(join(refsDir, 'api-ref.md'), apiRefContent, 'utf-8');
    await writeFile(
      join(tmpPlugin, 'agents', 'build-fixer.md'),
      '---\nname: build-fixer\ndescription: Fixes builds\n---\n\n# Build Fixer\n',
      'utf-8',
    );
    // The bundler drops inlined auditor copies (MCP ships each auditor as a
    // first-class agent), so dev mode must drop them identically or dev and prod
    // disagree on the skill set, the catalog counts, and the search corpus.
    await writeFile(
      join(refsDir, 'codable-auditor.md'),
      `<!-- GENERATED from agents/codable-auditor.md by scripts/build-inlined-auditors.ts — do not edit. -->

# Codable Auditor

Generated auditor procedure.
`,
      'utf-8',
    );

    loader = new DevLoader(tmpPlugin, noopLogger as any, { mode: 'dev', logLevel: 'error', enableAppleDocs: false } as any);
    await loader.loadSkills();
  });

  afterAll(async () => {
    await rm(tmpPlugin, { recursive: true, force: true });
  });

  it('discovers suite SKILL.md and its reference files', async () => {
    const skillsMap = await loader.loadSkills();
    expect(skillsMap.has('axiom-test-suite')).toBe(true);
    expect(skillsMap.has('axiom-test-suite--patterns')).toBe(true);
    expect(skillsMap.has('axiom-test-suite--api-ref')).toBe(true);
  });

  it('excludes generated inline-auditor sub-skills, exactly as the bundler does', async () => {
    const skillsMap = await loader.loadSkills();
    expect(skillsMap.has('axiom-test-suite--codable-auditor')).toBe(false);
  });

  it('infers skill type from reference filename', async () => {
    const skillsMap = await loader.loadSkills();
    const patterns = skillsMap.get('axiom-test-suite--patterns');
    const apiRef = skillsMap.get('axiom-test-suite--api-ref');

    expect(patterns?.skillType).toBe('discipline');
    expect(apiRef?.skillType).toBe('reference');
  });

  it('extracts description from reference file content', async () => {
    const skillsMap = await loader.loadSkills();
    const patterns = skillsMap.get('axiom-test-suite--patterns');

    expect(patterns?.description).toBe('Use these patterns when implementing common test scenarios.');
  });

  it.each([
    ['a bare basename', 'patterns'],
    ['a router-relative path', 'skills/patterns.md'],
  ])('serves a sub-skill requested by %s under its qualified id', async (_label, requested) => {
    const read = await loader.getSkillSections(requested);
    expect([read?.skill.name, (await loader.getSkill(requested))?.name]).toEqual([
      'axiom-test-suite--patterns',
      'axiom-test-suite--patterns',
    ]);
  });

  it.each([
    ['build-fixer'],
    ['axiom:build-fixer'],
    ['agents/build-fixer.md'],
  ])('serves the agent requested as %s', async (requested) => {
    expect((await loader.getAgent(requested))?.name).toBe('build-fixer');
  });

  it('lists served names from the cache without rescanning the plugin', async () => {
    const rescan = vi.spyOn(loader, 'loadSkills');
    const { skills } = await loader.getNames();
    expect([skills.includes('axiom-test-suite--patterns'), rescan.mock.calls.length]).toEqual([true, 0]);
    rescan.mockRestore();
  });

  it('makes reference files searchable', async () => {
    const results = await loader.searchSkills('patterns testing');
    const names = results.map(r => r.name);

    expect(names).toContain('axiom-test-suite--patterns');
  });
});

describe('stopWatchingWhenInputCloses', () => {
  it.each(['end', 'close'])('stops the watcher on %s, and stopping twice is harmless', (event) => {
    const input = new EventEmitter();
    const loader = { stopWatching: vi.fn() };

    stopWatchingWhenInputCloses(input, loader);
    input.emit(event);
    input.emit(event === 'end' ? 'close' : 'end');

    expect(loader.stopWatching.mock.calls.length).toBe(2);
  });
});

describe('DevLoader plugin path and broken files', () => {
  it('fails on a plugin path with no skills/ folder instead of serving nothing', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'axiom-devloader-empty-'));
    try {
      const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
      const loader = new DevLoader(empty, logger as any, { mode: 'dev', logLevel: 'error', enableAppleDocs: false } as any);
      await expect(loader.loadSkills()).rejects.toThrow(/Can't read the plugin at .*skills\/: missing/);
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });

  it('serves the other agents when one agent file does not parse, and warns about it', async () => {
    const plugin = await mkdtemp(join(tmpdir(), 'axiom-devloader-agents-'));
    try {
      await mkdir(join(plugin, 'skills', 'axiom-a', 'skills'), { recursive: true });
      await mkdir(join(plugin, 'commands'));
      await mkdir(join(plugin, 'agents'));
      await writeFile(join(plugin, 'commands', 'fixture.md'), '---\ndescription: A fixture command.\n---\n\n# Fixture\n', 'utf-8');
      await writeFile(join(plugin, 'skills', 'axiom-a', 'SKILL.md'), '---\nname: axiom-a\ndescription: Use when A.\n---\n\n# A\n', 'utf-8');
      await writeFile(join(plugin, 'skills', 'axiom-a', 'skills', 'guide.md'), '# Guide\n', 'utf-8');
      await writeFile(join(plugin, 'agents', 'good.md'), '---\nname: good\ndescription: Good.\n---\n\n# Good\n', 'utf-8');
      await writeFile(join(plugin, 'agents', 'broken.md'), '---\ndescription: "unterminated\n---\n', 'utf-8');
      const warn = vi.fn();
      const logger = { debug: () => {}, info: () => {}, warn, error: () => {} };
      const loader = new DevLoader(plugin, logger as any, { mode: 'dev', logLevel: 'error', enableAppleDocs: false } as any);
      expect({
        agents: [...(await loader.loadAgents()).keys()],
        warned: warn.mock.calls.some(([message]) => String(message).includes('broken.md')),
      }).toEqual({ agents: ['good'], warned: true });
    } finally {
      await rm(plugin, { recursive: true, force: true });
    }
  });
});

describe('DevLoader layout problems', () => {
  it('serves the valid rest of the plugin and warns once for each layout problem', async () => {
    // The bundler refuses these layouts; a live dev server reports them and keeps serving,
    // so one stray link or folder never takes every skill down.
    const plugin = await mkdtemp(join(tmpdir(), 'axiom-devloader-layout-'));
    const outside = await mkdtemp(join(tmpdir(), 'axiom-devloader-outside-'));
    try {
      const real = join(plugin, 'skills', 'axiom-real');
      await mkdir(join(real, 'skills'), { recursive: true });
      await mkdir(join(plugin, 'skills', 'not-a-suite'), { recursive: true });
      await mkdir(join(plugin, 'commands'), { recursive: true });
      await mkdir(join(plugin, 'agents'), { recursive: true });
      await writeFile(join(plugin, 'commands', 'fixture.md'), '---\ndescription: A fixture command.\n---\n\n# Fixture\n', 'utf-8');
      await writeFile(join(plugin, 'agents', 'fixture-agent.md'), '---\nname: fixture-agent\ndescription: A fixture agent.\n---\n\n# Fixture\n', 'utf-8');
      await writeFile(join(real, 'SKILL.md'), '---\nname: axiom-real\ndescription: Use when real.\n---\n\n# Real\n', 'utf-8');
      await writeFile(join(real, 'skills', 'guide.md'), '# Guide\n\nA guide.\n', 'utf-8');
      await writeFile(join(plugin, 'agents', '.draft.md'), '---\nname: draft\ndescription: Draft.\n---\n', 'utf-8');
      await writeFile(join(outside, 'SKILL.md'), '---\nname: axiom-linked\ndescription: Use when linked.\n---\n\n# Linked\n', 'utf-8');
      await writeFile(join(outside, 'extra.md'), '# Extra\n\nNot a real sub-skill.\n', 'utf-8');
      await symlink(outside, join(plugin, 'skills', 'axiom-linked'));
      await symlink(join(outside, 'extra.md'), join(real, 'skills', 'extra.md'));
      const warn = vi.fn();
      const logger = { debug: () => {}, info: () => {}, warn, error: () => {} };
      const loader = new DevLoader(plugin, logger as any, { mode: 'dev', logLevel: 'error', enableAppleDocs: false } as any);
      const names = [...(await loader.loadSkills()).keys()].sort();
      const agents = [...(await loader.loadAgents()).keys()];
      await loader.loadCommands();   // a second and third scan: the same problems are not logged again
      expect({ names, agents, warnings: warn.mock.calls.map(([message]) => message) }).toEqual({
        names: ['axiom-real', 'axiom-real--guide'],
        agents: ['fixture-agent'],
        warnings: [
          'Plugin layout: skills/axiom-linked: is a symlink; links are never followed',
          'Plugin layout: skills/axiom-real/skills/extra.md: is a symlink; links are never followed',
          'Plugin layout: skills/not-a-suite/: every folder under skills/ must be a router suite with a SKILL.md',
        ],
      });
    } finally {
      await rm(plugin, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });
});
