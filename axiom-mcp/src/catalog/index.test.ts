import { describe, it, expect } from 'vitest';
import { join } from 'path';
import { buildCatalog, SLUG_TO_LABEL, SUITE_CATEGORY_SLUGS } from './index.js';
import type { Skill, Agent } from '../loader/parser.js';
import { makeSkill, makeAgent } from '../test-helpers.js';
import { readPluginTreeSync } from '../loader/plugin-tree.js';

describe('buildCatalog', () => {
  it('categorizes skills and includes agents', () => {
    const skills = new Map<string, Skill>([
      ['axiom-memory-debugging', makeSkill({
        name: 'axiom-memory-debugging',
        description: 'Memory debugging',
      })],
    ]);
    const agents = new Map<string, Agent>([
      ['build-fixer', makeAgent({ name: 'build-fixer', description: 'Fixes builds' })],
    ]);

    const result = buildCatalog(skills, agents);

    expect(result.totalSkills).toBe(1);
    expect(result.totalAgents).toBe(1);
    expect(result.agents).toEqual([{ name: 'build-fixer', description: 'Fixes builds' }]);
  });

  it('excludes router and meta skills', () => {
    const skills = new Map<string, Skill>([
      ['axiom-build', makeSkill({ name: 'axiom-build', skillType: 'router' })],
      ['axiom-using-axiom', makeSkill({ name: 'axiom-using-axiom', skillType: 'meta' })],
      ['axiom-regular', makeSkill({ name: 'axiom-regular', skillType: 'discipline' })],
    ]);

    const result = buildCatalog(skills, new Map());

    expect(result.totalSkills).toBe(1);
  });

  it('filters by category when provided', () => {
    const skills = new Map<string, Skill>([
      ['axiom-memory-debugging', makeSkill({ name: 'axiom-memory-debugging' })],
      ['axiom-swiftui-nav', makeSkill({ name: 'axiom-swiftui-nav' })],
    ]);

    const result = buildCatalog(skills, new Map(), 'UI & Design');

    expect(result.totalSkills).toBe(1);
    expect(Object.keys(result.categories)).toEqual(['UI & Design']);
  });

  it('excludes agents when filtering by category', () => {
    const skills = new Map<string, Skill>([
      ['axiom-swiftui-nav', makeSkill({ name: 'axiom-swiftui-nav' })],
    ]);
    const agents = new Map<string, Agent>([
      ['build-fixer', makeAgent({ name: 'build-fixer', description: 'Fixes builds' })],
    ]);

    const result = buildCatalog(skills, agents, 'UI & Design');

    expect(result.agents).toEqual([]);
  });

  it('sorts skills within each category by name', () => {
    const skills = new Map<string, Skill>([
      ['axiom-swiftui-nav', makeSkill({ name: 'axiom-swiftui-nav' })],
      ['axiom-liquid-glass', makeSkill({ name: 'axiom-liquid-glass' })],
      ['axiom-auto-layout-debugging', makeSkill({ name: 'axiom-auto-layout-debugging' })],
    ]);

    const result = buildCatalog(skills, new Map());
    const uiSkills = result.categories['UI & Design']?.skills ?? [];
    const names = uiSkills.map(s => s.name);

    expect(names).toEqual([...names].sort());
  });

  it('sorts agents alphabetically', () => {
    const agents = new Map<string, Agent>([
      ['z-agent', makeAgent({ name: 'z-agent' })],
      ['a-agent', makeAgent({ name: 'a-agent' })],
    ]);

    const result = buildCatalog(new Map(), agents);

    expect(result.agents[0].name).toBe('a-agent');
    expect(result.agents[1].name).toBe('z-agent');
  });

  it('categorizes Apple docs correctly', () => {
    const skills = new Map<string, Skill>([
      ['apple-guide-swiftui-liquid-glass', makeSkill({
        name: 'apple-guide-swiftui-liquid-glass',
        source: 'apple',
        skillType: 'reference',
      })],
      ['apple-diag-actor-isolation', makeSkill({
        name: 'apple-diag-actor-isolation',
        source: 'apple',
        skillType: 'diagnostic',
      })],
    ]);

    const result = buildCatalog(skills, new Map());

    expect(result.totalSkills).toBe(2);
    // Apple guide with 'swiftui' → UI & Design
    const uiSkills = result.categories['UI & Design']?.skills ?? [];
    expect(uiSkills.some(s => s.name === 'apple-guide-swiftui-liquid-glass')).toBe(true);
    // Apple diag → Build & Environment
    const buildSkills = result.categories['Build & Environment']?.skills ?? [];
    expect(buildSkills.some(s => s.name === 'apple-diag-actor-isolation')).toBe(true);
  });

  it('uses annotation category slug over name heuristic', () => {
    // axiom-metal-migration would normally match "migration" → Data & Persistence,
    // but annotation category "graphics" should map to "Graphics & Metal"
    const skills = new Map<string, Skill>([
      ['axiom-metal-migration', makeSkill({
        name: 'axiom-metal-migration',
        category: 'graphics',
      })],
    ]);

    const result = buildCatalog(skills, new Map());

    expect(result.categories['Graphics & Metal']?.skills[0]?.name).toBe('axiom-metal-migration');
    expect(result.categories['Data & Persistence']).toBeUndefined();
  });

  it('falls back to name heuristic when no annotation category', () => {
    const skills = new Map<string, Skill>([
      ['axiom-swiftui-nav', makeSkill({ name: 'axiom-swiftui-nav' })],
    ]);

    const result = buildCatalog(skills, new Map());

    expect(result.categories['UI & Design']?.skills[0]?.name).toBe('axiom-swiftui-nav');
  });

  it('returns empty catalog for no skills and agents', () => {
    const result = buildCatalog(new Map(), new Map());

    expect(result.totalSkills).toBe(0);
    expect(result.totalAgents).toBe(0);
    expect(result.agents).toEqual([]);
    expect(Object.keys(result.categories)).toEqual([]);
  });
});

// Axiom-59x1: the router map named 15 of 26 suites and the annotation generator guessed from
// suite names, so every sub-skill of security, payments, health, macOS, watchOS, swift and
// tools landed in "General" (64 skills).
describe('SUITE_CATEGORY_SLUGS', () => {
  it('names every suite in the plugin, and each slug has a catalog label', () => {
    const suites = readPluginTreeSync(join(import.meta.dirname, '../../../.claude-plugin/plugins/axiom')).suites.map((s) => s.name);
    expect(Object.keys(SUITE_CATEGORY_SLUGS).sort()).toEqual(suites);
    expect(Object.values(SUITE_CATEGORY_SLUGS).filter((slug) => !SLUG_TO_LABEL[slug])).toEqual([]);
    expect(Object.values(SUITE_CATEGORY_SLUGS)).not.toContain('general');
  });
});

describe('buildCatalog suite fallback', () => {
  it('files a sub-skill with no annotation under its suite category, not General', () => {
    const skills = new Map<string, Skill>([
      ['axiom-watchos--complications-new', makeSkill({ name: 'axiom-watchos--complications-new', description: 'New complications' })],
    ]);
    const result = buildCatalog(skills, new Map());
    expect(Object.keys(result.categories)).toEqual(['watchOS']);
  });
});

describe('buildCatalog category filter', () => {
  it('accepts a slug as well as a label', () => {
    const skills = new Map<string, Skill>([
      ['axiom-security--keychain', makeSkill({ name: 'axiom-security--keychain', description: 'Keychain', category: 'security' })],
      ['axiom-data--swiftdata', makeSkill({ name: 'axiom-data--swiftdata', description: 'SwiftData', category: 'data' })],
    ]);
    const names = (filter: string) => Object.values(buildCatalog(skills, new Map(), filter).categories).flatMap((c) => c.skills.map((s) => s.name));
    expect([names('Security & Privacy'), names('security')]).toEqual([['axiom-security--keychain'], ['axiom-security--keychain']]);
  });
});
