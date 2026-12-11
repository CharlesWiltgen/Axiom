import { describe, it, expect, vi } from 'vitest';
import { DynamicToolsHandler } from './handler.js';
import { mcpToolFooter } from './mcp-notes.js';
import { AxsymTools } from './axsym.js';
import type { Loader } from '../loader/types.js';
import { Logger, type Config } from '../config.js';
import { CLI_ONLY_BINARIES } from './binaries.js';

function makeMockLoader(overrides: Partial<Loader> = {}): Loader {
  return {
    loadSkills: vi.fn().mockResolvedValue(new Map()),
    loadCommands: vi.fn().mockResolvedValue(new Map()),
    loadAgents: vi.fn().mockResolvedValue(new Map()),
    getNames: vi.fn().mockResolvedValue({ skills: [], agents: [] }),
    getSkill: vi.fn().mockResolvedValue(undefined),
    getCommand: vi.fn().mockResolvedValue(undefined),
    getAgent: vi.fn().mockResolvedValue(undefined),
    getSkillSections: vi.fn().mockResolvedValue(undefined),
    searchSkills: vi.fn().mockResolvedValue([]),
    getCatalog: vi.fn().mockResolvedValue({ categories: {}, agents: [], totalSkills: 0, totalAgents: 0 }),
    ...overrides,
  };
}

const mockLogger = new Logger({ mode: 'production', enableAppleDocs: false, logLevel: 'error' } satisfies Config);

describe('DynamicToolsHandler', () => {
  describe('handleGetAgent', () => {
    it('returns inline error for missing agent instead of throwing', async () => {
      const loader = makeMockLoader({ getAgent: vi.fn().mockResolvedValue(undefined) });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_get_agent', { agent: 'nonexistent' });

      expect(result.content[0].text).toContain('Agent not found');
      expect(result.content[0].text).toContain('nonexistent');
    });

    it('suggests the closest agents when the agent is missing', async () => {
      const loader = makeMockLoader({
        getAgent: vi.fn().mockResolvedValue(undefined),
        getNames: vi.fn().mockResolvedValue({ skills: [], agents: ['concurrency-auditor', 'build-fixer'] }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_get_agent', { agent: 'concurrency-checker' });

      expect(result.content[0].text).toBe('Agent not found: "concurrency-checker".\nClosest agents: concurrency-auditor');
    });

    it('lists the closest agents before noting that the name is a skill', async () => {
      const loader = makeMockLoader({
        getAgent: vi.fn().mockResolvedValue(undefined),
        getNames: vi.fn().mockResolvedValue({ skills: ['axiom-data--swiftdata'], agents: ['swiftdata-auditor', 'build-fixer'] }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_get_agent', { agent: 'swiftdata' });

      expect(result.content[0].text).toBe([
        'Agent not found: "swiftdata".',
        'Closest agents: swiftdata-auditor',
        'axiom-data--swiftdata is a skill. Read it with axiom_read_skill, skills: [{ name: "axiom-data--swiftdata" }].',
      ].join('\n'));
    });

    it('returns agent content when found', async () => {
      const loader = makeMockLoader({
        getAgent: vi.fn().mockResolvedValue({
          name: 'build-fixer',
          description: 'Fixes builds',
          content: 'Instructions here',
        }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_get_agent', { agent: 'build-fixer' });

      expect(result.content[0].text).toContain('build-fixer');
      expect(result.content[0].text).toContain('Instructions here');
    });
  });

  describe('handleGetCatalog', () => {
    const catalogWithSkills = {
      categories: {
        'ui-design': {
          label: 'UI & Design',
          skills: [
            { name: 'axiom-swiftui-nav', description: 'Navigation patterns', skillType: 'discipline', source: 'axiom' },
            { name: 'axiom-swiftui-nav-ref', description: 'Navigation reference', skillType: 'reference', source: 'axiom' },
          ],
        },
        'apple-docs': {
          label: 'Apple Documentation',
          skills: [
            { name: 'liquid-glass-swiftui', description: 'Liquid Glass guide', skillType: 'reference', source: 'apple' },
          ],
        },
      },
      agents: [{ name: 'build-fixer', description: 'Fixes builds' }],
      totalSkills: 3,
      totalAgents: 1,
    };

    it('returns formatted catalog with skill names', async () => {
      const loader = makeMockLoader({ getCatalog: vi.fn().mockResolvedValue(catalogWithSkills) });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_get_catalog', {});
      const text = result.content[0].text;

      expect(text).toContain('3 skills, 1 agents');
      expect(text).toContain('## UI & Design (2)');
      expect(text).toContain('- axiom-swiftui-nav');
      expect(text).toContain('- axiom-swiftui-nav-ref [reference]');
      expect(text).toContain('- liquid-glass-swiftui [reference] [Apple]');
      expect(text).toContain('## Agents (1)');
      expect(text).toContain('- build-fixer');
    });

    it('includes descriptions when includeDescriptions is true', async () => {
      const loader = makeMockLoader({ getCatalog: vi.fn().mockResolvedValue(catalogWithSkills) });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_get_catalog', { includeDescriptions: true });
      const text = result.content[0].text;

      expect(text).toContain('**axiom-swiftui-nav**: Navigation patterns');
      expect(text).toContain('**build-fixer**: Fixes builds');
    });

    it('passes category filter to loader', async () => {
      const getCatalogFn = vi.fn().mockResolvedValue({ categories: {}, agents: [], totalSkills: 0, totalAgents: 0 });
      const loader = makeMockLoader({ getCatalog: getCatalogFn });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      await handler.callTool('axiom_get_catalog', { category: 'UI & Design' });

      expect(getCatalogFn).toHaveBeenCalledWith('UI & Design');
    });
  });

  describe('handleSearchSkills', () => {
    it('clamps limit to valid range', async () => {
      const searchFn = vi.fn().mockResolvedValue([]);
      const loader = makeMockLoader({ searchSkills: searchFn });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      await handler.callTool('axiom_search_skills', { query: 'test', limit: 999 });
      expect(searchFn).toHaveBeenCalledWith('test', expect.objectContaining({ limit: 50 }));

      await handler.callTool('axiom_search_skills', { query: 'test', limit: -5 });
      expect(searchFn).toHaveBeenCalledWith('test', expect.objectContaining({ limit: 1 }));

      await handler.callTool('axiom_search_skills', { query: 'test' });
      expect(searchFn).toHaveBeenCalledWith('test', expect.objectContaining({ limit: 10 }));
    });

    it('returns formatted results with scores and sections', async () => {
      const results = [
        { name: 'axiom-concurrency', score: 12.5, skillType: 'discipline' as const, source: 'axiom' as const, category: 'Concurrency', description: 'Swift 6 concurrency', matchingSections: ['@MainActor', 'Sendable'] },
        { name: 'concurrency-guide', score: 8.2, skillType: 'reference' as const, source: 'apple' as const, category: undefined, description: 'Apple guide', matchingSections: [] },
      ];
      const loader = makeMockLoader({ searchSkills: vi.fn().mockResolvedValue(results) });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_search_skills', { query: 'concurrency' });
      const text = result.content[0].text;

      expect(text).toContain('Search Results for "concurrency"');
      expect(text).toContain('2 results');
      expect(text).toContain('### axiom-concurrency (Concurrency)');
      expect(text).toContain('Score: 12.50');
      expect(text).toContain('Matching sections: @MainActor, Sendable');
      expect(text).toContain('### concurrency-guide [reference] [Apple]');
    });

    it('returns empty message when no results found', async () => {
      const loader = makeMockLoader({ searchSkills: vi.fn().mockResolvedValue([]) });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_search_skills', { query: 'xyznonexistent' });

      expect(result.content[0].text).toContain('No skills found');
      expect(result.content[0].text).toContain('xyznonexistent');
    });

    it('throws for missing query parameter', async () => {
      const handler = new DynamicToolsHandler(makeMockLoader(), mockLogger);

      await expect(handler.callTool('axiom_search_skills', {})).rejects.toThrow('query');
    });
  });

  describe('handleReadSkill', () => {
    it('rejects more than 10 skills per request', async () => {
      const loader = makeMockLoader();
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const skills = Array.from({ length: 11 }, (_, i) => ({ name: `skill-${i}` }));
      const result = await handler.callTool('axiom_read_skill', { skills });

      expect(result.content[0].text).toContain('Too many skills');
      expect(result.content[0].text).toContain('Maximum is 10');
    });

    it('allows up to 10 skills per request', async () => {
      const loader = makeMockLoader({
        getSkillSections: vi.fn().mockResolvedValue(undefined),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const skills = Array.from({ length: 10 }, (_, i) => ({ name: `skill-${i}` }));
      const result = await handler.callTool('axiom_read_skill', { skills });

      // Should not contain the "too many" error
      expect(result.content[0].text).not.toContain('Too many skills');
    });

    it('reports not found for missing skills', async () => {
      const loader = makeMockLoader({
        getSkillSections: vi.fn().mockResolvedValue(undefined),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', { skills: [{ name: 'nope' }] });

      expect(result.content[0].text).toContain('Skill not found');
    });

    it('suggests closest skills and agents on a miss, for both read paths', async () => {
      const loader = makeMockLoader({
        getNames: vi.fn().mockResolvedValue({
          skills: ['axiom-concurrency', 'axiom-data--sqlitedata'],
          agents: ['concurrency-auditor', 'build-fixer'],
        }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);
      const expected = [
        '## axiom-audit-concurrency',
        'Skill not found. Sub-skills are named <suite>--<file>, e.g. axiom-data--sqlitedata.',
        'Closest agents (read with axiom_get_agent): concurrency-auditor',
        'Closest skills: axiom-concurrency',
        '',
      ].join('\n');

      const reads = await Promise.all([false, true].map((listSections) =>
        handler.callTool('axiom_read_skill', { skills: [{ name: 'axiom-audit-concurrency' }], listSections })));

      expect(reads.map((r) => r.content[0].text)).toEqual([expected, expected]);
    });

    it('lists skills before agents when the name does not ask for an audit', async () => {
      const loader = makeMockLoader({
        getNames: vi.fn().mockResolvedValue({ skills: ['axiom-concurrency'], agents: ['concurrency-auditor'] }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', { skills: [{ name: 'concurrency-guide' }] });

      expect(result.content[0].text).toBe([
        '## concurrency-guide',
        'Skill not found. Sub-skills are named <suite>--<file>, e.g. axiom-data--sqlitedata.',
        'Closest skills: axiom-concurrency',
        'Closest agents (read with axiom_get_agent): concurrency-auditor',
        '',
      ].join('\n'));
    });

    it('names the agent when the request is an agent file, loading names once per call', async () => {
      const getNames = vi.fn().mockResolvedValue({ skills: [], agents: ['concurrency-auditor'] });
      const loader = makeMockLoader({ getNames });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', {
        skills: [{ name: 'skills/concurrency-auditor.md' }, { name: 'concurrency-auditor' }],
      });

      expect([result.content[0].text, getNames.mock.calls.length]).toEqual([
        '## skills/concurrency-auditor.md\nconcurrency-auditor is an agent. Read it with axiom_get_agent, agent: "concurrency-auditor".\n\n'
          + '## concurrency-auditor\nconcurrency-auditor is an agent. Read it with axiom_get_agent, agent: "concurrency-auditor".\n',
        1,
      ]);
    });

    it('falls back to a plain not-found reply when listing names fails', async () => {
      const loader = makeMockLoader({ getNames: vi.fn().mockRejectedValue(new Error('agents dir gone')) });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', { skills: [{ name: 'zzz' }] });

      expect(result.content[0].text).toBe('## zzz\nSkill not found. Sub-skills are named <suite>--<file>, e.g. axiom-data--sqlitedata. Use axiom_search_skills to find it.\n');
    });

    it('points to search when nothing is close', async () => {
      const handler = new DynamicToolsHandler(makeMockLoader(), mockLogger);

      const result = await handler.callTool('axiom_read_skill', { skills: [{ name: 'zzz' }] });

      expect(result.content[0].text).toContain('## zzz\nSkill not found. Sub-skills are named <suite>--<file>, e.g. axiom-data--sqlitedata. Use axiom_search_skills to find it.\n');
    });

    it('returns section TOC when listSections is true', async () => {
      const skill = {
        name: 'axiom-concurrency',
        description: 'Concurrency patterns',
        content: 'full content here',
        skillType: 'discipline',
        source: 'axiom',
        sections: [
          { heading: 'Overview', level: 2, startLine: 1, endLine: 10, charCount: 500 },
          { heading: '@MainActor', level: 2, startLine: 11, endLine: 30, charCount: 1200 },
        ],
        tags: [],
        related: [],
      };
      const loader = makeMockLoader({ getSkill: vi.fn().mockResolvedValue(skill) });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', {
        skills: [{ name: 'axiom-concurrency' }],
        listSections: true,
      });
      const text = result.content[0].text;

      expect(text).toContain('axiom-concurrency — Sections');
      expect(text).toContain('| Overview | 500 |');
      expect(text).toContain('| @MainActor | 1200 |');
      expect(text).not.toContain('Related Skills');
    });

    it('listSections mode omits related skills even when present', async () => {
      const skill = {
        name: 'axiom-memory-debugging',
        description: 'Memory debugging',
        content: 'full content here',
        skillType: 'discipline',
        source: 'axiom',
        sections: [
          { heading: 'Overview', level: 2, startLine: 1, endLine: 10, charCount: 500 },
        ],
        tags: [],
        related: ['axiom-performance-profiling', 'axiom-objc-block-retain-cycles'],
      };
      const loader = makeMockLoader({ getSkill: vi.fn().mockResolvedValue(skill) });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', {
        skills: [{ name: 'axiom-memory-debugging' }],
        listSections: true,
      });
      const text = result.content[0].text;

      expect(text).toContain('axiom-memory-debugging — Sections');
      expect(text).not.toContain('Related Skills');
    });

    it('returns filtered content when sections specified', async () => {
      const loader = makeMockLoader({
        getSkillSections: vi.fn().mockResolvedValue({
          skill: { name: 'axiom-concurrency', skillType: 'discipline' },
          content: 'Filtered content about MainActor',
          sections: [{ heading: '@MainActor', level: 2, startLine: 11, endLine: 30, charCount: 1200 }],
        }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', {
        skills: [{ name: 'axiom-concurrency', sections: ['MainActor'] }],
      });
      const text = result.content[0].text;

      expect(text).toContain('axiom-concurrency (filtered: @MainActor)');
      expect(text).toContain('Filtered content about MainActor');
    });

    // A filter that matched nothing used to return "(filtered: )" and 0 chars.
    it('names the miss and lists the real sections when a filter matches nothing', async () => {
      const loader = makeMockLoader({
        getSkillSections: vi.fn().mockResolvedValue({
          skill: {
            name: 'axiom-concurrency', skillType: 'discipline',
            sections: [
              { heading: '_preamble', level: 0, startLine: 0, endLine: 0, charCount: 0 },
              { heading: 'Actors', level: 2, startLine: 1, endLine: 5, charCount: 100 },
              { heading: 'Sendable', level: 2, startLine: 6, endLine: 9, charCount: 80 },
            ],
          },
          content: '',
          sections: [],
        }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', { skills: [{ name: 'axiom-concurrency', sections: ['Isolation'] }] });
      const text = result.content[0].text;

      expect([text.includes('(filtered: )'), text.includes('No section matched "Isolation"'), text.includes('Actors, Sendable')]).toEqual([false, true, true]);
    });

    it('returns full content when no sections filter', async () => {
      const loader = makeMockLoader({
        getSkillSections: vi.fn().mockResolvedValue({
          skill: { name: 'axiom-concurrency', skillType: 'discipline' },
          content: 'Full skill content',
          sections: [],
        }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', {
        skills: [{ name: 'axiom-concurrency' }],
      });
      const text = result.content[0].text;

      expect(text).toContain('## axiom-concurrency');
      expect(text).not.toContain('filtered');
      expect(text).toContain('Full skill content');
    });

    it('returns the section index (not full text) for a large unscoped skill', async () => {
      const big = 'x'.repeat(21000); // > the 20000-char section-first threshold
      const skill = {
        name: 'axiom-big',
        skillType: 'discipline',
        content: big,
        related: [],
        sections: [
          { heading: 'Overview', level: 2, startLine: 1, endLine: 10, charCount: 500 },
          { heading: 'Deep Dive', level: 2, startLine: 11, endLine: 600, charCount: 20500 },
        ],
      };
      const loader = makeMockLoader({
        getSkillSections: vi.fn().mockResolvedValue({ skill, content: big, sections: skill.sections }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', { skills: [{ name: 'axiom-big' }] });
      const text = result.content[0].text;

      expect(text).toContain('axiom-big — Sections (large skill: 21000 chars > 20000 limit');
      expect(text).toContain('| Deep Dive | 20500 |');
      expect(text).toContain('full:true');
      expect(text).not.toContain(big); // the 21 KB body is NOT dumped into context
    });

    it('returns full content for a large skill when full:true', async () => {
      const big = 'y'.repeat(21000);
      const skill = {
        name: 'axiom-big',
        skillType: 'discipline',
        content: big,
        related: [],
        sections: [
          { heading: 'Overview', level: 2, startLine: 1, endLine: 10, charCount: 500 },
          { heading: 'Deep Dive', level: 2, startLine: 11, endLine: 600, charCount: 20500 },
        ],
      };
      const loader = makeMockLoader({
        getSkillSections: vi.fn().mockResolvedValue({ skill, content: big, sections: skill.sections }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', { skills: [{ name: 'axiom-big', full: true }] });
      const text = result.content[0].text;

      expect(text).toContain('## axiom-big');
      expect(text).not.toContain('— Sections');
      expect(text).toContain(big); // full body delivered on explicit opt-in
    });

    it('still filters by sections for a large skill (the lean path)', async () => {
      const loader = makeMockLoader({
        getSkillSections: vi.fn().mockResolvedValue({
          skill: { name: 'axiom-big', skillType: 'discipline', related: [] },
          content: 'Just the Overview section',
          sections: [{ heading: 'Overview', level: 2, startLine: 1, endLine: 10, charCount: 500 }],
        }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', { skills: [{ name: 'axiom-big', sections: ['Overview'] }] });
      const text = result.content[0].text;

      expect(text).toContain('axiom-big (filtered: Overview)');
      expect(text).toContain('Just the Overview section');
    });

    it('includes related skills when present', async () => {
      const loader = makeMockLoader({
        getSkillSections: vi.fn().mockResolvedValue({
          skill: {
            name: 'axiom-memory-debugging',
            skillType: 'discipline',
            related: ['axiom-performance-profiling', 'axiom-objc-block-retain-cycles'],
          },
          content: 'Memory debugging content',
          sections: [],
        }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', {
        skills: [{ name: 'axiom-memory-debugging' }],
      });
      const text = result.content[0].text;

      expect(text).toContain('**Related Skills**: axiom-performance-profiling, axiom-objc-block-retain-cycles');
    });

    it('omits related skills line when none present', async () => {
      const loader = makeMockLoader({
        getSkillSections: vi.fn().mockResolvedValue({
          skill: { name: 'axiom-concurrency', skillType: 'discipline', related: [] },
          content: 'Full skill content',
          sections: [],
        }),
      });
      const handler = new DynamicToolsHandler(loader, mockLogger);

      const result = await handler.callTool('axiom_read_skill', {
        skills: [{ name: 'axiom-concurrency' }],
      });
      const text = result.content[0].text;

      expect(text).not.toContain('Related Skills');
    });
  });

  describe('tool annotations', () => {
    it('all tools have annotations with title', async () => {
      const handler = new DynamicToolsHandler(makeMockLoader(), mockLogger);
      const { tools } = await handler.listTools();

      for (const tool of tools) {
        expect(tool.annotations, `${tool.name} missing annotations`).toBeDefined();
        expect(tool.annotations!.title, `${tool.name} missing title`).toBeDefined();
        expect(typeof tool.annotations!.title).toBe('string');
      }
    });

    it('all tools are marked read-only', async () => {
      const handler = new DynamicToolsHandler(makeMockLoader(), mockLogger);
      const { tools } = await handler.listTools();

      for (const tool of tools) {
        expect(tool.annotations!.readOnlyHint, `${tool.name} should be readOnlyHint: true`).toBe(true);
      }
    });

    it('all tools are marked closed-world', async () => {
      const handler = new DynamicToolsHandler(makeMockLoader(), mockLogger);
      const { tools } = await handler.listTools();

      for (const tool of tools) {
        expect(tool.annotations!.openWorldHint, `${tool.name} should be openWorldHint: false`).toBe(false);
      }
    });

    it('has expected titles for each tool', async () => {
      const handler = new DynamicToolsHandler(makeMockLoader(), mockLogger);
      const { tools } = await handler.listTools();

      const titles = Object.fromEntries(tools.map(t => [t.name, t.annotations!.title]));
      expect(titles).toEqual({
        axiom_get_catalog: 'Browse Axiom Skills Catalog',
        axiom_search_skills: 'Search Axiom Skills',
        axiom_read_skill: 'Read Axiom Skill Content',
        axiom_get_agent: 'Get Axiom Agent Instructions',
      });
    });
  });

  describe('unknown tool', () => {
    it('throws for unknown tool name', async () => {
      const handler = new DynamicToolsHandler(makeMockLoader(), mockLogger);

      await expect(handler.callTool('unknown_tool', {})).rejects.toThrow('Unknown tool');
    });

    // The xcsym tools were renamed without aliases; an old plugin text or allowlist that still
    // calls them gets the new name instead of an error that reads as a missing integration.
    it('names the axsym tool when a retired xcsym tool is called', async () => {
      const handler = new DynamicToolsHandler(makeMockLoader(), mockLogger);

      await expect(handler.callTool('axiom_xcsym_crash', {})).rejects.toThrow(
        'axiom_xcsym_crash was renamed axiom_axsym_crash; update the Axiom plugin or the MCP client allowlist',
      );
    });
  });
});

describe('MCP tool footer on served text', () => {
  const axsym = new AxsymTools({ binaryPath: '' });

  it('follows an agent that names a wrapped subcommand', async () => {
    const loader = makeMockLoader({
      getAgent: vi.fn().mockResolvedValue({ name: 'crash-analyzer', description: 'Crashes', content: 'Run `axsym crash <file>`.' }),
    });
    const handler = new DynamicToolsHandler(loader, mockLogger, [axsym]);

    const text = (await handler.callTool('axiom_get_agent', { agent: 'crash-analyzer' })).content[0].text;

    expect(text).toBe(`# Agent: crash-analyzer\nCrashes\n\nRun \`axsym crash <file>\`.\n\n---\n${mcpToolFooter('axsym crash', axsym.listTools().map((t) => t.name), CLI_ONLY_BINARIES)}`);
  });

  it('leaves an agent that names no wrapped subcommand unchanged', async () => {
    const loader = makeMockLoader({
      getAgent: vi.fn().mockResolvedValue({ name: 'build-fixer', description: 'Builds', content: 'Instructions here' }),
    });
    const handler = new DynamicToolsHandler(loader, mockLogger, [axsym]);

    const text = (await handler.callTool('axiom_get_agent', { agent: 'build-fixer' })).content[0].text;

    expect(text).toBe('# Agent: build-fixer\nBuilds\n\nInstructions here');
  });

  it('follows a section-filtered skill read once, however many skills name a subcommand', async () => {
    const loader = makeMockLoader({
      getSkillSections: vi.fn().mockImplementation(async (name: string) => ({
        skill: { name, skillType: 'reference', sections: [] },
        content: 'Run `axsym crash <file>`.',
        sections: [{ heading: 'Crash', level: 2, startLine: 1, endLine: 2, charCount: 30 }],
      })),
    });
    const handler = new DynamicToolsHandler(loader, mockLogger, [axsym]);

    const text = (await handler.callTool('axiom_read_skill', {
      skills: [{ name: 'a', sections: ['Crash'] }, { name: 'b', sections: ['Crash'] }],
    })).content[0].text;

    expect(text.split('**Axiom MCP tools**').length - 1).toBe(1);
  });

  it('does not follow a section index, which carries no instructions', async () => {
    const loader = makeMockLoader({
      getSkillSections: vi.fn().mockResolvedValue({
        skill: { name: 'big', skillType: 'reference', sections: [
          { heading: 'A', level: 2, startLine: 1, endLine: 2, charCount: 15000 },
          { heading: 'B', level: 2, startLine: 3, endLine: 4, charCount: 15000 },
        ] },
        content: `Run \`axsym crash <file>\`. ${'x'.repeat(30000)}`,
        sections: [],
      }),
    });
    const handler = new DynamicToolsHandler(loader, mockLogger, [axsym]);

    const text = (await handler.callTool('axiom_read_skill', { skills: [{ name: 'big' }] })).content[0].text;

    expect(text).not.toContain('**Axiom MCP tools**');
  });
});
